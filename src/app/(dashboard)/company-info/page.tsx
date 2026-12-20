import { getCompanies, getUnregisteredCompanies } from './actions';
import { getCurrentUserProfile } from '@/lib/data';
import { getCachedCustomPermissionsMap } from '@/lib/permissions';
import { CompanyInfoClient } from './company-info-client';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function CompanyInfoPage() {
  // 1. 서버 컴포넌트에서 병렬로 사용자 프로필, 개별 권한 및 기업 목록 1회 즉시 로드
  const [userProfile, permMap, initialCompanies, initialUnregisteredCompanies] = await Promise.all([
    getCurrentUserProfile(),
    getCachedCustomPermissionsMap(),
    getCompanies(),
    getUnregisteredCompanies(),
  ]);

  if (!userProfile) {
    redirect('/login');
  }

  if (userProfile.role !== 'admin' && userProfile.role !== 'teacher') {
    redirect('/dashboard');
  }

  const userPerms = permMap[userProfile.id];
  if (Array.isArray(userPerms) && !userPerms.includes('/company-info')) {
    redirect('/dashboard');
  }

  const isAdmin = userProfile.role === 'admin';
  const isTeacher = userProfile.role === 'teacher';

  return (
    <CompanyInfoClient
      initialCompanies={initialCompanies}
      initialUnregisteredCompanies={initialUnregisteredCompanies}
      userProfile={userProfile}
      isAdmin={isAdmin}
      isTeacher={isTeacher}
    />
  );
}
