import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { checkTeachingSupportPermission } from '@/lib/permissions';

const STORAGE_BUCKET = 'weekly-activity-files';

export async function GET(request: NextRequest) {
  const allowed = await checkTeachingSupportPermission('/teaching-support/weekly-activities');
  if (!allowed) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const path = request.nextUrl.searchParams.get('path');
  if (!path || path.includes('..')) {
    return new NextResponse('Invalid path', { status: 400 });
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(path, 300);

  if (error || !data?.signedUrl) {
    return new NextResponse('Not found', { status: 404 });
  }

  return NextResponse.redirect(data.signedUrl, {
    headers: {
      'Cache-Control': 'private, max-age=240',
    },
  });
}
