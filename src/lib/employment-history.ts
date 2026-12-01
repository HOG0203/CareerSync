export interface EmploymentHistoryItem {
  id?: string;
  order: number;
  company: string;
  company_type: string;
  business_type: string;
  is_primary?: boolean;
}

/**
 * PostgREST / Postgres에서 테이블 미존재 오류인지 판별합니다.
 * (마이그레이션 SQL 적용 전 과도기 안전 폴백용)
 */
export function isMissingEmploymentHistoryTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('student_employment_histories') &&
      (msg.includes('does not exist') || msg.includes('could not find')))
  );
}

/**
 * 다중 취업 이력 중 대표 취업처를 결정합니다.
 * 우선순위: is_primary=true -> '취업' 상태인 마지막 레코드 -> 마지막 레코드
 */
export function pickPrimaryEmploymentRecord<T extends EmploymentHistoryItem>(
  records: T[]
): T | null {
  if (!records || records.length === 0) return null;
  return (
    records.find((r) => Boolean(r.is_primary)) ||
    [...records].reverse().find((r) => r.business_type === '취업') ||
    records[records.length - 1] ||
    null
  );
}

/**
 * 입력된 이력 목록을 정규화합니다.
 * - 회사명이 있는 유효 항목만 남김
 * - order를 1..N으로 재정렬
 * - is_primary가 정확히 1건만 true가 되도록 보장
 */
export function normalizeEmploymentHistoryRecords(
  records: EmploymentHistoryItem[]
): EmploymentHistoryItem[] {
  const valid = (records || [])
    .filter((r) => r && (r.company || '').trim() !== '')
    .map((r, idx) => ({
      order: idx + 1,
      company: (r.company || '').trim(),
      company_type: (r.company_type || '').trim() || '미지정',
      business_type: r.business_type === undefined ? '채용진행중' : (r.business_type || '').trim(),
      is_primary: Boolean(r.is_primary),
    }));

  if (valid.length === 0) return [];

  const primary = pickPrimaryEmploymentRecord(valid);
  let primaryAssigned = false;
  return valid.map((item) => {
    const shouldBePrimary = !primaryAssigned && item === primary;
    if (shouldBePrimary) primaryAssigned = true;
    return {
      ...item,
      is_primary: shouldBePrimary,
    };
  });
}

/**
 * 레거시 student_employments.remarks / 단일 컬럼에서 이력 목록을 파싱합니다.
 */
export function parseLegacyEmploymentHistory(emp: {
  company?: string | null;
  company_type?: string | null;
  business_type?: string | null;
  remarks?: string | null;
}): EmploymentHistoryItem[] {
  if (emp?.remarks && typeof emp.remarks === 'string' && emp.remarks.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(emp.remarks);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizeEmploymentHistoryRecords(
          parsed.map((item: any, idx: number) => ({
            order: item.order || idx + 1,
            company: item.company || '',
            company_type: item.company_type || '미지정',
            business_type: item.business_type || '채용진행중',
            is_primary: Boolean(item.is_primary),
          }))
        );
      }
    } catch {
      // JSON 파싱 실패 시 단일 컬럼 폴백
    }
  }

  if (emp?.company && emp.company.trim() !== '') {
    return [
      {
        order: 1,
        company: emp.company.trim(),
        company_type: emp.company_type || '미지정',
        business_type:
          emp.business_type && emp.business_type !== '미취업'
            ? emp.business_type
            : '채용진행중',
        is_primary: true,
      },
    ];
  }

  return [];
}

/**
 * student_employments 요약 컬럼(company, company_type, business_type)을 대표 취업처 기준으로 동기화합니다.
 */
export async function syncStudentEmploymentSummary(
  supabase: any,
  studentId: string,
  records: EmploymentHistoryItem[],
  options?: { clearLegacyJsonRemarks?: boolean }
) {
  const primary = pickPrimaryEmploymentRecord(records);
  const payload: Record<string, any> = {
    id: studentId,
    updated_at: new Date().toISOString(),
  };

  if (primary) {
    payload.company = primary.company;
    payload.company_type =
      primary.company_type && primary.company_type !== '미지정'
        ? primary.company_type
        : null;
    payload.business_type = primary.business_type ? primary.business_type : null;
  } else {
    payload.company = null;
    payload.company_type = null;
    payload.business_type = '미취업';
  }

  if (options?.clearLegacyJsonRemarks) {
    // 기존 remarks가 JSON 배열이었던 경우에만 정리하고 일반 텍스트 비고는 유지
    const { data: existingEmp } = await supabase
      .from('student_employments')
      .select('remarks')
      .eq('id', studentId)
      .maybeSingle();

    if (
      existingEmp?.remarks &&
      typeof existingEmp.remarks === 'string' &&
      existingEmp.remarks.trim().startsWith('[')
    ) {
      payload.remarks = null;
    }
  }

  const { error } = await supabase
    .from('student_employments')
    .upsert(payload, { onConflict: 'id' });

  return { error, primary };
}

/**
 * 특정 학생의 취업 이력을 정규화 테이블에서 조회합니다.
 * (테이블 미존재 시 레거시 student_employments 폴백)
 */
export async function fetchStudentEmploymentHistories(
  supabase: any,
  studentId: string
): Promise<EmploymentHistoryItem[]> {
  const { data, error } = await supabase
    .from('student_employment_histories')
    .select('id, employment_order, company, company_type, business_type, is_primary')
    .eq('student_id', studentId)
    .order('employment_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (!error) {
    if (data && data.length > 0) {
      return data.map((row: any, idx: number) => ({
        id: row.id,
        order: row.employment_order || idx + 1,
        company: row.company || '',
        company_type: row.company_type || '미지정',
        business_type: row.business_type || '',
        is_primary: Boolean(row.is_primary),
      }));
    }

    // 정규화 테이블에 행이 없을 경우, 아직 이관되지 않은 단일 company 데이터 확인
    const { data: empData } = await supabase
      .from('student_employments')
      .select('company, company_type, business_type, remarks')
      .eq('id', studentId)
      .maybeSingle();

    return empData ? parseLegacyEmploymentHistory(empData) : [];
  }

  if (!isMissingEmploymentHistoryTableError(error)) {
    console.error('Failed to fetch student_employment_histories:', error);
    return [];
  }

  const { data: empData } = await supabase
    .from('student_employments')
    .select('company, company_type, business_type, remarks')
    .eq('id', studentId)
    .maybeSingle();

  return empData ? parseLegacyEmploymentHistory(empData) : [];
}

/**
 * 특정 학생의 다중 취업 이력을 정규화 테이블에 저장하고 student_employments 요약을 동기화합니다.
 */
export async function replaceStudentEmploymentHistories(
  supabase: any,
  studentId: string,
  records: EmploymentHistoryItem[]
): Promise<{
  success: boolean;
  error?: string;
  records: EmploymentHistoryItem[];
  primary: EmploymentHistoryItem | null;
}> {
  const normalized = normalizeEmploymentHistoryRecords(records);

  const { error: deleteError } = await supabase
    .from('student_employment_histories')
    .delete()
    .eq('student_id', studentId);

  if (deleteError) {
    if (isMissingEmploymentHistoryTableError(deleteError)) {
      // 테이블 미생성 과도기 폴백
      const { error: legacyErr, primary } = await syncStudentEmploymentSummary(
        supabase,
        studentId,
        normalized
      );
      if (legacyErr) {
        return { success: false, error: legacyErr.message, records: normalized, primary };
      }
      await supabase
        .from('student_employments')
        .upsert(
          {
            id: studentId,
            remarks: normalized.length > 0 ? JSON.stringify(normalized) : null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
      return { success: true, records: normalized, primary };
    }
    return { success: false, error: deleteError.message, records: normalized, primary: null };
  }

  if (normalized.length > 0) {
    const rowsToInsert = normalized.map((item) => ({
      student_id: studentId,
      employment_order: item.order,
      company: item.company,
      company_type:
        item.company_type && item.company_type !== '미지정' ? item.company_type : null,
      business_type: item.business_type ? item.business_type : null,
      is_primary: Boolean(item.is_primary),
      updated_at: new Date().toISOString(),
    }));

    const { error: insertError } = await supabase
      .from('student_employment_histories')
      .insert(rowsToInsert);

    if (insertError) {
      return { success: false, error: insertError.message, records: normalized, primary: null };
    }
  }

  const { error: summaryError, primary } = await syncStudentEmploymentSummary(
    supabase,
    studentId,
    normalized,
    { clearLegacyJsonRemarks: true }
  );

  if (summaryError) {
    return { success: false, error: summaryError.message, records: normalized, primary };
  }

  return { success: true, records: normalized, primary };
}

/**
 * 팝업/일괄수정 등 단일 취업 필드(company, company_type, business_type) 변경 시
 * 대표 취업 이력(student_employment_histories)과 요약 컬럼을 함께 동기화합니다.
 */
export async function syncSingleEmploymentFieldToHistory(
  supabase: any,
  studentId: string,
  field: 'company' | 'company_type' | 'business_type',
  rawValue: string | null
): Promise<{
  success: boolean;
  error?: string;
  records?: EmploymentHistoryItem[];
  primary?: EmploymentHistoryItem | null;
}> {
  const existing = await fetchStudentEmploymentHistories(supabase, studentId);
  const trimmed = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();

  if (existing.length > 0) {
    const primary = pickPrimaryEmploymentRecord(existing);
    const updated = existing
      .map((item) => {
        if (item !== primary) return item;
        if (field === 'company') {
          return { ...item, company: trimmed };
        }
        if (field === 'company_type') {
          return { ...item, company_type: trimmed || '미지정' };
        }
        return { ...item, business_type: trimmed };
      })
      .filter((item) => item.company.trim() !== '');

    const res = await replaceStudentEmploymentHistories(supabase, studentId, updated);
    return res;
  }

  // 기존 이력이 0건인 상태에서 company가 새로 입력된 경우 1차 이력 생성
  if (field === 'company' && trimmed !== '') {
    const { data: currentEmp } = await supabase
      .from('student_employments')
      .select('company_type, business_type')
      .eq('id', studentId)
      .maybeSingle();

    const initialRecord: EmploymentHistoryItem = {
      order: 1,
      company: trimmed,
      company_type: currentEmp?.company_type || '미지정',
      business_type:
        currentEmp?.business_type && currentEmp.business_type !== '미취업'
          ? currentEmp.business_type
          : '채용진행중',
      is_primary: true,
    };
    return await replaceStudentEmploymentHistories(supabase, studentId, [initialRecord]);
  }

  // 이력이 없고 company가 아닌 필드만 바뀐 경우 요약 컬럼만 갱신
  const { error } = await supabase
    .from('student_employments')
    .upsert(
      {
        id: studentId,
        [field]: trimmed || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

  if (error) return { success: false, error: error.message };
  return { success: true };
}
