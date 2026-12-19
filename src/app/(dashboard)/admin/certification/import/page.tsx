import { getCurrentUserProfile } from '@/lib/data';
import { getCachedCustomPermissionsMap } from '@/lib/permissions';
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions';
import { redirect } from 'next/navigation';
import { CertificationImportClient } from './certification-import-client';

export const metadata = {
  title: '옥저인재인증제 엑셀 일괄 등록 | CareerSync',
};

const VALID_TABS = new Set(['volunteer', 'vocal', 'employment', 'contest']);

export default async function CertificationImportPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const [profile, settings, permMap, params] = await Promise.all([
    getCurrentUserProfile(),
    getSystemSettings(),
    getCachedCustomPermissionsMap(),
    searchParams,
  ]);

  if (!profile) {
    redirect('/login');
  }

  if (profile.role !== 'admin' && profile.role !== 'teacher') {
    redirect('/dashboard');
  }

  const userPerms = permMap[profile.id];
  if (Array.isArray(userPerms) && !userPerms.includes('/admin/certification/import')) {
    redirect('/dashboard');
  }

  const baseYear = settings.baseYear;
  const initialTab = params.tab && VALID_TABS.has(params.tab) ? params.tab : 'volunteer';

  return (
    <CertificationImportClient
      isAdmin={profile?.role === 'admin'}
      userProfile={profile}
      baseYear={baseYear}
      initialTab={initialTab}
    />
  );
}
