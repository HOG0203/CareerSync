import { getCurrentUserProfile } from '@/lib/data';
import { checkTeachingSupportPermission } from '@/lib/permissions';
import { createAdminClient } from '@/lib/supabase/server';
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions';
import { redirect } from 'next/navigation';
import { PatrolReportClient, TraineeOption, CompanyOption } from './patrol-report-client';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '순회지도 결과보고서 | 교수학습지원',
  description: '서식 9 현장실습 순회지도 결과보고서 자동 작성 및 2페이지 A4 공문서 출력',
};

/**
 * field-training-client.tsx와 동일한 기준의 현재 현장실습 진행중('ongoing') 판별
 * - 복교, 실습예정(start_date > today), 실습완료(end_date <= today), 채용전환 완료 제외
 */
function isOngoingFieldTraining(r: any, todayStr: string): boolean {
  if (!r || !(r.company || '').trim()) return false;
  if (r.hiring_status === '복교') return false;

  if (r.start_date && r.start_date > todayStr) {
    return false;
  }

  if (r.hiring_status === '채용전환') {
    const convDate = r.conversion_date || r.end_date;
    return Boolean(convDate && convDate > todayStr);
  }

  if (r.end_date && r.end_date <= todayStr) {
    return false;
  }

  return true;
}

export default async function PatrolReportPage() {
  const userProfile = await getCurrentUserProfile();
  if (!userProfile || userProfile.role === 'student') {
    redirect('/dashboard');
  }

  const hasAccess = await checkTeachingSupportPermission('/teaching-support/patrol-report');
  if (!hasAccess) {
    redirect('/dashboard');
  }

  const supabase = createAdminClient();
  const [settings, { data: trainingRows }, { data: companyRows }] = await Promise.all([
    getSystemSettings(),
    supabase
      .from('field_training_records')
      .select(
        'id, company, start_date, end_date, conversion_date, hiring_status, students!inner(id, student_name, graduation_year, major, class_info, student_number)'
      )
      .order('start_date', { ascending: false }),
    supabase.from('companies').select('id, name, location').order('name'),
  ]);

  const baseYear = settings?.baseYear ?? 2026;
  // 한국 시간(KST) 기준 오늘 날짜 YYYY-MM-DD
  const todayStr = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const companyLocationMap = new Map<string, string>();
  const companies: CompanyOption[] = (companyRows || []).map((c: any) => {
    const name = (c.name || '').trim();
    const location = (c.location || '').trim();
    if (name && location && !companyLocationMap.has(name)) {
      companyLocationMap.set(name, location);
    }
    return { id: c.id, name, location };
  });

  const seenKeys = new Set<string>();
  const trainees: TraineeOption[] = [];

  (trainingRows || []).forEach((row: any) => {
    if (!isOngoingFieldTraining(row, todayStr)) return;
    const s = row.students;
    if (!s) return;

    const grade = 4 - ((s.graduation_year || baseYear + 1) - baseYear);
    if (grade < 1 || grade > 3) return;

    const cleanCompany = (row.company || '').trim();
    const dedupeKey = `${s.id}::${cleanCompany}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const classNum = s.class_info ? `${s.class_info}반` : '';
    const stuNum = s.student_number ? `${s.student_number}번` : '';
    const formattedLabel = [s.major, `${grade}학년`, classNum, stuNum, s.student_name]
      .filter(Boolean)
      .join(' ');

    trainees.push({
      id: `ft-${row.id}`,
      studentId: s.id,
      studentName: s.student_name || '',
      major: s.major || '',
      grade,
      classInfo: s.class_info || '',
      studentNumber: s.student_number || '',
      companyName: cleanCompany,
      companyAddress: companyLocationMap.get(cleanCompany) || '',
      hiringStatus: row.hiring_status || '진행중',
      isFieldTraining: true,
      formattedLabel,
    });
  });

  return (
    <div className="flex flex-col gap-4 w-full h-full min-h-0 print:p-0 print:m-0 print:block">
      <PatrolReportClient
        userProfile={userProfile}
        trainees={trainees}
        companies={companies}
      />
    </div>
  );
}
