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
  const [settings, { data: trainingRows }, { data: studentRows }, { data: companyRows }] =
    await Promise.all([
      getSystemSettings(),
      supabase
        .from('field_training_records')
        .select(
          'id, company, start_date, end_date, hiring_status, students!inner(id, student_name, graduation_year, major, class_info, student_number)'
        )
        .order('start_date', { ascending: false }),
      supabase
        .from('students')
        .select(
          'id, student_name, graduation_year, major, class_info, student_number, student_employments(company, employment_status, business_type)'
        )
        .order('student_name'),
      supabase.from('companies').select('id, name, location').order('name'),
    ]);

  const baseYear = settings?.baseYear ?? 2026;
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

  const pushStudentOption = (
    id: string,
    s: any,
    companyName: string,
    statusLabel: string,
    isFieldTraining: boolean
  ) => {
    if (!s) return;
    const grade = 4 - ((s.graduation_year || baseYear + 1) - baseYear);
    if (grade < 1 || grade > 3) return;
    const cleanCompany = (companyName || '').trim();
    const dedupeKey = `${s.id}::${cleanCompany}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const classNum = s.class_info ? `${s.class_info}반` : '';
    const stuNum = s.student_number ? `${s.student_number}번` : '';
    const formattedLabel = [s.major, `${grade}학년`, classNum, stuNum, s.student_name]
      .filter(Boolean)
      .join(' ');

    trainees.push({
      id,
      studentId: s.id,
      studentName: s.student_name || '',
      major: s.major || '',
      grade,
      classInfo: s.class_info || '',
      studentNumber: s.student_number || '',
      companyName: cleanCompany,
      companyAddress: companyLocationMap.get(cleanCompany) || '',
      hiringStatus: statusLabel,
      isFieldTraining,
      formattedLabel,
    });
  };

  // 1) 현장실습 기록(field_training_records) 중 '진행중' / '채용전환'만 포함 ('복교' 제외)
  (trainingRows || []).forEach((row: any) => {
    const status = (row.hiring_status || '').trim();
    if ((row.company || '').trim() && (status === '진행중' || status === '채용전환' || status === '현장실습')) {
      pushStudentOption(
        `ft-${row.id}`,
        row.students,
        row.company,
        status,
        true
      );
    }
  });

  // 2) 학생 취업 현황(student_employments) 중 '취업' 확정 학생만 포함 ('채용진행중', '퇴사/포기' 등 제외)
  (studentRows || []).forEach((s: any) => {
    const emp = Array.isArray(s.student_employments)
      ? s.student_employments[0]
      : s.student_employments;
    const empCompany = (emp?.company || '').trim();
    const businessType = (emp?.business_type || '').trim();
    if (empCompany && businessType === '취업') {
      pushStudentOption(
        `emp-${s.id}`,
        s,
        empCompany,
        businessType,
        false
      );
    }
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
