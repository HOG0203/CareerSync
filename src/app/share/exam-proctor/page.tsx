import { getSharedTodayProctorData } from '@/app/(dashboard)/teaching-support/exam-proctor/actions';
import { SharedExamProctorClient } from './shared-exam-proctor-client';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: '[읽기전용] 오늘의 시험감독 시간표 | CareerSync',
  description: '당일 시험감독 시간표 및 출제 대기 현황 (외부 공유용)',
};

export default async function SharedExamProctorPage() {
  const payload = await getSharedTodayProctorData();

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div className="max-w-[1600px] mx-auto">
        <SharedExamProctorClient payload={payload} />
      </div>
    </div>
  );
}
