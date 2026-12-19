import { getCurrentUserProfile } from '@/lib/data';
import { getCachedCustomPermissionsMap } from '@/lib/permissions';
import { getSystemSettings, getCachedMasterCertificates } from '@/app/(dashboard)/admin/settings/actions';
import { redirect } from 'next/navigation';
import { getCachedCertificationSummaryList, getCertificationPrizeConfig } from './actions';
import { CertificationSummaryClient } from './certification-summary-client';

export const metadata = {
  title: '옥저인재인증제 종합 평가 | CareerSync',
};

export const dynamic = 'force-dynamic';

export default async function CertificationMainPage({
  searchParams,
}: {
  searchParams: Promise<{ grade?: string }>;
}) {
  // 1. 프로필, 시스템 설정, 마스터 자격증, 상품 설정, 개별 메뉴 권한, searchParams 1회 완전 동시 병렬 패칭
  const [profile, settings, masterCertificates, prizeConfig, permMap, params] = await Promise.all([
    getCurrentUserProfile(),
    getSystemSettings(),
    getCachedMasterCertificates(),
    getCertificationPrizeConfig(),
    getCachedCustomPermissionsMap(),
    searchParams,
  ]);

  if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) {
    redirect('/dashboard');
  }

  const userPerms = permMap[profile.id];
  if (Array.isArray(userPerms) && !userPerms.includes('/admin/certification')) {
    redirect('/dashboard');
  }

  const baseYear = settings.baseYear;

  let defaultGradeNum = 3;
  if (profile.role === 'teacher' && profile.assigned_grade) {
    defaultGradeNum = profile.assigned_grade;
  }
  const selectedGradeNum = params.grade ? parseInt(params.grade) : defaultGradeNum;

  // 2. 인메모리 캐싱된 평가 목록 즉시 로드 (중복 설정 쿼리 방지)
  const evaluations = await getCachedCertificationSummaryList(selectedGradeNum, baseYear);

  return (
    <CertificationSummaryClient
      initialEvaluations={evaluations}
      currentGrade={selectedGradeNum}
      baseYear={baseYear}
      isAdmin={profile.role === 'admin'}
      userProfile={profile}
      masterCertificates={masterCertificates}
      initialPrizeConfig={prizeConfig}
    />
  );
}


