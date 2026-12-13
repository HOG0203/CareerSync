import { redirect } from 'next/navigation';
import { checkTeachingSupportPermission } from '@/lib/permissions';
import { getExamProctorPageData } from './actions';
import { ExamProctorClient } from './exam-proctor-client';
import type { ParsedTimetableResult } from '@/lib/timetable/parser';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '시험감독 시간표 | 교수학습지원',
  description: '고사실·층별 복도감독·출제대기·자율학습을 통합한 시험감독 자동 균등 배정 및 당일 외부 공유',
};

const fallbackTimetable: ParsedTimetableResult = {
  title: '전체교사시간표',
  academicYear: new Date().getFullYear(),
  semester: 2,
  effectiveDate: '',
  teachers: [],
  classes: [],
  totalTeachers: 0,
  totalClasses: 0,
  totalSlots: 0,
  allSlots: [],
};

export default async function ExamProctorPage() {
  const allowed = await checkTeachingSupportPermission('/teaching-support/exam-proctor');
  if (!allowed) {
    redirect('/dashboard');
  }

  const data = await getExamProctorPageData();

  return (
    <ExamProctorClient
      academicYear={data.academicYear}
      isAdmin={data.isAdmin}
      timetableData={data.timetableData || fallbackTimetable}
      calendarConfig={data.calendarConfig}
      applications={data.applications}
      initialPlans={data.storedPlans}
      staffNames={data.staffNames}
    />
  );
}
