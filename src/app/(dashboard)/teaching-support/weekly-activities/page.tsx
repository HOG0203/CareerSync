import { redirect } from 'next/navigation';
import { checkTeachingSupportPermission } from '@/lib/permissions';
import { getWeeklyActivitiesData } from './actions';
import { WeeklyActivitiesClient } from './weekly-activities-client';

export const dynamic = 'force-dynamic';

export default async function WeeklyActivitiesPage() {
  const hasPermission = await checkTeachingSupportPermission(
    '/teaching-support/weekly-activities'
  );
  if (!hasPermission) {
    redirect('/dashboard');
  }

  const initialData = await getWeeklyActivitiesData();
  return <WeeklyActivitiesClient initialData={initialData} />;
}
