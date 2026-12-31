import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/data';
import { checkTeachingSupportPermission } from '@/lib/permissions';
import { getTimetableBuilderBootstrap } from './actions';
import { TimetableBuilderClient } from './timetable-builder-client';

export const metadata: Metadata = {
  title: '시간표 작성 스튜디오 | 교수학습지원 | CareerSync',
  description: '교육과정 기반 시수배정, 실습/체육 사전 고정, 실시간 충돌 감지 및 연강 예외 결재 서류 작성 시스템',
};

export default async function TimetableBuilderPage() {
  const [userProfile, hasPermission] = await Promise.all([
    getCurrentUserProfile(),
    checkTeachingSupportPermission('/teaching-support/timetable-builder'),
  ]);

  if (!userProfile || userProfile.role === 'student' || !hasPermission) {
    redirect('/dashboard');
  }

  const isAdmin = userProfile.role === 'admin';
  const bootstrapData = await getTimetableBuilderBootstrap();

  return (
    <div className="flex flex-col gap-4 w-full pb-16 min-h-full">
      <TimetableBuilderClient
        initialData={bootstrapData}
        isAdmin={isAdmin}
        currentUserProfileId={userProfile.id}
        currentUserName={userProfile.full_name || ''}
      />
    </div>
  );
}
