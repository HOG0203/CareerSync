import { getCurrentUserProfile } from '@/lib/data';
import { getCachedCustomPermissionsMap } from '@/lib/permissions';
import { getSystemSettings, getCachedMasterCertificates } from '@/app/(dashboard)/admin/settings/actions';
import { redirect } from 'next/navigation';
import { getCachedCertificateSummaries } from './actions';
import { CertificateSummaryClient } from './certificate-summary-client';

export const dynamic = 'force-dynamic';

export default async function CertificateSummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ grade?: string }>;
}) {
  // 1. 프로필, 시스템 설정, 마스터 자격증, 개별 메뉴 권한, 검색 파라미터 1회 완전 동시 병렬 패칭
  const [profile, settings, masterCertificates, permMap, params] = await Promise.all([
    getCurrentUserProfile(),
    getSystemSettings(),
    getCachedMasterCertificates(),
    getCachedCustomPermissionsMap(),
    searchParams,
  ]);

  // 관리자, 교직원 권한 확인 (+ 개별 메뉴 권한 확인)
  if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) {
    redirect('/dashboard');
  }

  const userPerms = permMap[profile.id];
  if (Array.isArray(userPerms) && !userPerms.includes('/admin/certification/certificates')) {
    redirect('/dashboard');
  }

  // URL 학년 정보 파싱 (담임교사인 경우 담당 학년이 기본값, 나머지는 3학년)
  let defaultGradeNum = 3;
  if (profile.role === 'teacher' && profile.assigned_grade) {
    defaultGradeNum = profile.assigned_grade;
  }
  const selectedGradeNum = params.grade ? parseInt(params.grade) : defaultGradeNum;

  // 2. 인메모리 캐싱된 자격증 현황 데이터 로드 (0ms)
  const summaries = await getCachedCertificateSummaries(selectedGradeNum);

  return (
    <CertificateSummaryClient 
      initialSummaries={summaries}
      currentGrade={selectedGradeNum}
      isAdmin={profile.role === 'admin'}
      userProfile={profile}
      masterCertificates={masterCertificates}
    />
  );
}

