'use server';

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions';
import { matchStudent5Steps } from '@/lib/student-matcher';
import * as XLSX from 'xlsx';

// 자격증 현황 학생 데이터 타입
export interface StudentCertificateSummary {
  id: string;
  name: string;
  number: string;
  major: string;
  classInfo: string;
  certificates: string[];
}

// 자격증 현황 서버 인메모리 캐시 (0ms 초고속 응답용, 5분 TTL)
const certSummariesMemoryCache: Record<number, { data: StudentCertificateSummary[]; timestamp: number }> = {};
const CACHE_TTL_MS = 5 * 60 * 1000;

export async function clearCertificateSummariesCache(gradeNum?: number) {
  if (gradeNum) {
    delete certSummariesMemoryCache[gradeNum];
  } else {
    Object.keys(certSummariesMemoryCache).forEach(k => delete certSummariesMemoryCache[Number(k)]);
  }
}

/**
 * 특정 학년의 학생 자격증 현황 목록 조회 (초고속 인메모리 캐시 적용)
 */
export async function getCertificateSummaries(gradeNum: number): Promise<StudentCertificateSummary[]> {
  const now = Date.now();
  const cached = certSummariesMemoryCache[gradeNum];
  if (cached && (now - cached.timestamp < CACHE_TTL_MS)) {
    return cached.data;
  }

  const supabase = createAdminClient();

  const settings = await getSystemSettings();
  const baseYear = settings.baseYear;
  
  // 학년에 따른 졸업학년도 계산
  const targetGradYear = baseYear + (4 - gradeNum);

  const { data: students, error } = await supabase
    .from('students')
    .select('id, student_name, student_number, major, class_info, certificates')
    .eq('graduation_year', targetGradYear)
    .order('major', { ascending: true })
    .order('class_info', { ascending: true })
    .order('student_number', { ascending: true });

  if (error) {
    console.error('Error fetching certificates:', error);
    return [];
  }

  const results = (students || []).map((s: any) => ({
    id: s.id,
    name: s.student_name,
    number: s.student_number || '',
    major: s.major || '',
    classInfo: s.class_info || '',
    certificates: s.certificates || [],
  })) as StudentCertificateSummary[];

  // 메모리 캐시에 보관
  certSummariesMemoryCache[gradeNum] = { data: results, timestamp: now };

  return results;
}

/**
 * [캐싱 최적화] 학년별 자격증 현황 목록 Next.js 글로벌 영구 캐시 조회 (Vercel 전역 0.01초 공유)
 */
const certSummariesCacheMap = new Map<number, ReturnType<typeof unstable_cache>>();

export async function getCachedCertificateSummaries(gradeNum: number): Promise<StudentCertificateSummary[]> {
  if (!certSummariesCacheMap.has(gradeNum)) {
    const cachedFn = unstable_cache(
      async () => getCertificateSummaries(gradeNum),
      [`cert-summaries-grade-${gradeNum}`],
      {
        revalidate: 86400,
        tags: [`cert-certificates-grade-${gradeNum}`, 'cert-certificates', 'students']
      }
    );
    certSummariesCacheMap.set(gradeNum, cachedFn);
  }
  return certSummariesCacheMap.get(gradeNum)!();
}


/**
 * 개별 학생의 자격증 정보 직접 업데이트 (스프레드시트 셀 수정용)
 */
export async function updateStudentCertificates(studentId: string, certificates: string[]) {
  const supabase = await createClient();
  const { error } = await supabase
    .from('students')
    .update({ 
      certificates,
      updated_at: new Date().toISOString()
    })
    .eq('id', studentId);

  if (error) {
    return { success: false, error: error.message };
  }

  await clearCertificateSummariesCache();
  [1, 2, 3].forEach(g => revalidateTag(`cert-certificates-grade-${g}`));
  revalidateTag('cert-certificates');
  revalidateTag('cert-eval');
  revalidateTag('students');
  revalidatePath('/admin/certification/certificates');
  revalidatePath('/admin/certification');
  revalidatePath('/employment-status');
  revalidatePath('/students');

  try {
    const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
    await clearCertificationSummaryCache();
  } catch (e) {}

  // 감사 로그 기록 (STUDENT_UPDATE)
  try {
    const { logAuditAction } = await import('@/lib/audit-logger');
    const { data: st } = await supabase.from('students').select('student_name, student_number, class_info').eq('id', studentId).single();
    await logAuditAction({
      action_type: 'STUDENT_UPDATE',
      target_name: `[자격증 수정] ${st?.student_name || '학생'} (${st?.class_info || ''} ${st?.student_number || ''}번)`,
      details: {
        student_id: studentId,
        student_name: st?.student_name,
        certificates_count: certificates.length,
        certificates
      }
    });
  } catch (auditErr) {
    console.error('Failed to log audit for updateStudentCertificates:', auditErr);
  }

  return { success: true };
}




interface ParsedStudentCertEntry {
  studentNumber: string;
  studentName: string;
  certs: string[];
}

/**
 * 파싱된 자격증 데이터 레코드를 DB에 일괄 저장하는 공통 로직
 */
async function saveParsedCertificatesToDb(
  supabase: any,
  targetGradYear: number,
  majorName: string,
  className: string,
  parsedStudents: ParsedStudentCertEntry[],
  grade?: number,
  baseYear?: number
) {
  let successCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  const { data: dbStudents, error: dbError } = await supabase
    .from('students')
    .select('id, student_name, student_number, major, class_info, graduation_year, certificates')
    .eq('graduation_year', targetGradYear);

  if (dbError) {
    throw new Error(`학생 데이터 로딩 실패: ${dbError.message}`);
  }

  // 매칭 로직 실행 및 업데이트 (통합 5단 정밀 매칭)
  for (const entry of parsedStudents) {
    const { studentNumber, studentName, certs } = entry;
    const matchRes = matchStudent5Steps(
      {
        grade: grade || null,
        major: majorName,
        classInfo: className,
        studentNumber: studentNumber || null,
        studentName: studentName
      },
      dbStudents as any[],
      baseYear
    );

    const matched = matchRes.status === 'matched' ? matchRes.matchedStudent : null;

    if (!matched) {
      const gradeStr = grade ? `${grade}학년 ` : '';
      const numStr = studentNumber ? ` ${studentNumber}번` : '';
      errors.push(`${studentName} (${gradeStr}${className}${numStr} - ${matchRes.reason})`);
      skippedCount++;
      continue;
    }

    // 기존 자격증 정보와 병합 (중복 제거)
    const existingCerts = matched.certificates || [];
    const mergedCerts = Array.from(new Set([...existingCerts, ...certs])).filter(Boolean);

    const { error: updateError } = await supabase
      .from('students')
      .update({
        certificates: mergedCerts,
        updated_at: new Date().toISOString()
      })
      .eq('id', matched.id);

    if (updateError) {
      errors.push(`[오류] ${studentName} 업데이트 실패: ${updateError.message}`);
      skippedCount++;
    } else {
      successCount++;
    }
  }

  return { successCount, skippedCount, errors };
}

function parseNeisCertificates(rawRows: any[][]) {
  // 1. 학과/학년/반 감지 (모든 행 탐색)
  let major = '';
  let grade = 0;
  let classInfo = '';
  let classRowIndex = -1;

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row) continue;
    
    const classStr = row.find((cell: any) => typeof cell === 'string' && cell.includes('학년')) || '';
    const classMatch = classStr.match(/(?:공업계\s+)?([가-힣]+)\s+(\d)학년?\s+(\d+)반?/);
    if (classMatch) {
      major = classMatch[1].trim();
      grade = parseInt(classMatch[2]);
      classInfo = classMatch[3] + '반';
      classRowIndex = i;
      break;
    }
  }

  if (classRowIndex === -1) {
    throw new Error('엑셀 파일에서 학과 및 학년 반 정보를 감지할 수 없습니다. (예: 스마트전기과 3학년 1반)');
  }

  // 2. 헤더 행 감지 (번호/성명 헤더가 있는 행 찾기)
  let headerRowIndex = -1;
  for (let i = classRowIndex + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row) continue;
    const hasNumberHeader = row.some((cell: any) => typeof cell === 'string' && cell.replace(/\s+/g, '') === '번호');
    const hasNameHeader = row.some((cell: any) => typeof cell === 'string' && cell.replace(/\s+/g, '') === '성명');
    if (hasNumberHeader || hasNameHeader) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) {
    headerRowIndex = classRowIndex + 1; // 폴백
  }

  // 3. 학생별 자격증 정보 수집 (헤더 행 다음부터 시작)
  const studentCertMap = new Map<string, ParsedStudentCertEntry>();
  let currentNum = '';
  let currentName = '';

  for (let i = headerRowIndex + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row || row.length === 0) continue;

    const num = row[0];
    const name = row[1];
    const type = row[2]?.toString().trim();
    const certName = row[3]?.toString().trim();

    // 구분(row[2])이 '자격증'인 행만 처리하여 페이지 푸터나 구분행 필터링
    if (type !== '자격증') continue;

    // 번호가 명시되어 있고 숫자 형태이면 새 학생 시작
    const hasValidNumber = num !== null && num !== undefined && num !== '' && !isNaN(Number(num));
    if (hasValidNumber) {
      currentNum = num.toString().trim();
      currentName = name ? name.toString().trim() : '';
    }

    if (currentName && certName && certName !== '') {
      const entryKey = `${currentNum}__${currentName}`;
      let entry = studentCertMap.get(entryKey);
      if (!entry) {
        entry = {
          studentNumber: currentNum,
          studentName: currentName,
          certs: [],
        };
        studentCertMap.set(entryKey, entry);
      }
      
      // 중복 방지하며 자격증 이름 등록
      if (!entry.certs.includes(certName)) {
        entry.certs.push(certName);
      }
    }
  }

  return { major, grade, classInfo, studentCerts: Array.from(studentCertMap.values()) };
}



/**
 * 클라이언트에서 업로드하여 파싱한 엑셀 로우 데이터를 받아 저장
 */
export async function importUploadedCertificates(rawRows: any[][]) {
  const supabase = await createClient();
  const settings = await getSystemSettings();
  const baseYear = settings.baseYear;

  try {
    const { major, grade, classInfo, studentCerts } = parseNeisCertificates(rawRows);
    
    // 졸업학년도 계산
    const targetGradYear = baseYear + (4 - grade);

    const res = await saveParsedCertificatesToDb(
      supabase,
      targetGradYear,
      major,
      classInfo,
      studentCerts,
      grade,
      baseYear
    );

    await clearCertificateSummariesCache();
    revalidateTag(`cert-certificates-grade-${grade}`);
    revalidateTag('cert-certificates');
    revalidateTag('cert-eval');
    revalidateTag('students');
    revalidatePath('/admin/certification/certificates');
    revalidatePath('/admin/certification');

    try {
      const { clearCertificationSummaryCache } = await import('@/app/(dashboard)/admin/certification/actions');
      await clearCertificationSummaryCache();
    } catch (e) {}

    // 감사 로그 기록 (STUDENT_BULK_UPDATE)
    try {
      const { logAuditAction } = await import('@/lib/audit-logger');
      await logAuditAction({
        action_type: 'STUDENT_BULK_UPDATE',
        target_name: `[자격증 일괄 등록] ${major} ${grade}학년 ${classInfo} (${res.successCount}명 반영${res.skippedCount > 0 ? `, ${res.skippedCount}명 미매칭 보류` : ''})`,
        details: {
          major,
          grade,
          classInfo,
          successCount: res.successCount,
          skippedCount: res.skippedCount,
          skippedStudents: res.errors
        }
      });
    } catch (auditErr) {
      console.error('Failed to log audit for importUploadedCertificates:', auditErr);
    }
    revalidatePath('/employment-status');
    revalidatePath('/students');

    return {
      success: true,
      major,
      grade,
      classInfo,
      successCount: res.successCount,
      skippedCount: res.skippedCount,
      skippedStudents: res.errors,
      errors: res.errors.length > 0 ? res.errors : null
    };

  } catch (e: any) {
    return {
      success: false,
      error: e.message
    };
  }
}
