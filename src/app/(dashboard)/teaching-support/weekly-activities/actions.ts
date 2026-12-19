'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/data';
import { checkTeachingSupportPermission } from '@/lib/permissions';
import { logAuditAction } from '@/lib/audit-logger';
import {
  AttachmentKind,
  DOC_EXTENSIONS,
  MAX_ATTACHMENTS_PER_KIND,
  MAX_FILE_SIZE_BYTES,
  PHOTO_EXTENSIONS,
  WeeklyActivitiesPayload,
  WeeklyActivityAttachment,
  WeeklyActivityDepartment,
  WeeklyActivityEntry,
  WeeklyActivityWeek,
} from './types';

const PAGE_PATH = '/teaching-support/weekly-activities';
const STORAGE_BUCKET = 'weekly-activity-files';

async function requireStaffAccess() {
  const allowed = await checkTeachingSupportPermission(PAGE_PATH);
  if (!allowed) {
    throw new Error('접근 권한이 없습니다.');
  }
  const profile = await getCurrentUserProfile();
  if (!profile || !['admin', 'teacher', 'staff'].includes(profile.role)) {
    throw new Error('교직원 전용 기능입니다.');
  }
  return {
    profile,
    isAdmin: profile.role === 'admin',
    userName: profile.full_name || profile.username || '교직원',
  };
}

const ALLOWED_WEEKLY_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'span',
  'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'colgroup', 'col',
  'img',
]);

const ALLOWED_WEEKLY_ATTRS = new Set([
  'style', 'class', 'colspan', 'rowspan', 'src', 'alt', 'width', 'height',
]);

/**
 * Vercel Serverless 환경에서 jsdom(isomorphic-dompurify) 번들 오류(500)를 방지하기 위한
 * 순수 서버측 HTML Allowlist Sanitizer
 */
function sanitizeWeeklyHtml(rawHtml: string): string {
  if (!rawHtml) return '';

  // 1. 위험 태그(내용 포함) 우선 제거
  let html = rawHtml
    .replace(/<\s*(script|iframe|object|embed|style|noscript)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|style|noscript)[^>]*\/?\s*>/gi, '');

  // 2. 허용된 태그 및 속성만 유지
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)([^>]*)>/g, (_full, slash: string, tagRaw: string, attrsRaw: string) => {
    const tag = tagRaw.toLowerCase();
    if (!ALLOWED_WEEKLY_TAGS.has(tag)) {
      return '';
    }
    if (slash) {
      return `</${tag}>`;
    }

    const selfClosing = /\/\s*$/.test(attrsRaw) || tag === 'br' || tag === 'img' || tag === 'col';
    const cleanAttrs: string[] = [];
    const attrRegex = /([a-zA-Z0-9_-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let match: RegExpExecArray | null;

    while ((match = attrRegex.exec(attrsRaw)) !== null) {
      const attrName = match[1].toLowerCase();
      if (attrName.startsWith('on') || !ALLOWED_WEEKLY_ATTRS.has(attrName)) {
        continue;
      }
      const attrVal = match[2] ?? match[3] ?? match[4] ?? '';
      const normalizedVal = attrVal.replace(/[\u0000-\u001F\u007F\s]+/g, '').toLowerCase();
      if (
        attrName === 'src' &&
        (normalizedVal.startsWith('javascript:') ||
          normalizedVal.startsWith('vbscript:') ||
          normalizedVal.startsWith('data:text/html'))
      ) {
        continue;
      }
      if (
        attrName === 'style' &&
        (normalizedVal.includes('expression(') || normalizedVal.includes('javascript:'))
      ) {
        continue;
      }
      const escapedVal = attrVal.replace(/"/g, '&quot;');
      cleanAttrs.push(`${attrName}="${escapedVal}"`);
    }

    const attrStr = cleanAttrs.length > 0 ? ` ${cleanAttrs.join(' ')}` : '';
    return selfClosing && tag !== 'br' ? `<${tag}${attrStr} />` : `<${tag}${attrStr}>`;
  });

  return html.trim();
}

export async function isWeeklyHtmlEmpty(html: string): Promise<boolean> {
  if (!html) return true;
  if (/<(table|img)\b/i.test(html)) return false;
  const textOnly = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  return textOnly.length === 0;
}

export async function getWeeklyActivitiesData(weekId?: string): Promise<WeeklyActivitiesPayload> {
  const { isAdmin, userName } = await requireStaffAccess();
  const supabase = createAdminClient();

  const [weeksRes, deptsRes] = await Promise.all([
    supabase
      .from('weekly_activity_weeks')
      .select('*')
      .order('start_date', { ascending: false }),
    supabase
      .from('weekly_activity_departments')
      .select('id, name, sort_order, is_active')
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
  ]);

  if (weeksRes.error) {
    if (weeksRes.error.code === '42P01' || weeksRes.error.message?.includes('does not exist')) {
      return {
        weeks: [],
        selectedWeek: null,
        departments: [],
        entries: [],
        isAdmin,
        currentUserName: userName,
        migrationMissing: true,
      };
    }
    throw new Error(`주차 목록 조회 실패: ${weeksRes.error.message}`);
  }

  if (deptsRes.error) {
    throw new Error(`부서 목록 조회 실패: ${deptsRes.error.message}`);
  }

  const weeks = (weeksRes.data || []) as WeeklyActivityWeek[];
  const departments = (deptsRes.data || []) as WeeklyActivityDepartment[];
  const selectedWeek =
    (weekId ? weeks.find((w) => w.id === weekId) : undefined) ||
    weeks.find((w) => w.is_active) ||
    weeks[0] ||
    null;

  if (!selectedWeek) {
    return {
      weeks,
      selectedWeek: null,
      departments,
      entries: [],
      isAdmin,
      currentUserName: userName,
    };
  }

  const { data: entriesData, error: entriesError } = await supabase
    .from('weekly_activity_entries')
    .select('*')
    .eq('week_id', selectedWeek.id);

  if (entriesError) {
    throw new Error(`전달사항 조회 실패: ${entriesError.message}`);
  }

  const entryIds = (entriesData || []).map((e) => e.id);
  let attachments: WeeklyActivityAttachment[] = [];

  if (entryIds.length > 0) {
    const { data: attData, error: attError } = await supabase
      .from('weekly_activity_attachments')
      .select('*')
      .in('entry_id', entryIds)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (attError) {
      throw new Error(`첨부파일 조회 실패: ${attError.message}`);
    }
    attachments = (attData || []) as WeeklyActivityAttachment[];
  }

  // Signed URL 일괄 생성 (1시간 유효)
  if (attachments.length > 0) {
    const paths = attachments.map((a) => a.storage_path);
    const { data: signedList } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrls(paths, 3600);

    if (signedList) {
      const urlMap = new Map<string, string>();
      signedList.forEach((item, idx) => {
        if (item.signedUrl) {
          urlMap.set(paths[idx], item.signedUrl);
        }
      });
      attachments = attachments.map((att) => ({
        ...att,
        signed_url: urlMap.get(att.storage_path),
      }));
    }
  }

  const attByEntry = new Map<string, WeeklyActivityAttachment[]>();
  for (const att of attachments) {
    const list = attByEntry.get(att.entry_id) || [];
    list.push(att);
    attByEntry.set(att.entry_id, list);
  }

  const entries: WeeklyActivityEntry[] = (entriesData || []).map((e) => ({
    ...(e as Omit<WeeklyActivityEntry, 'attachments'>),
    attachments: attByEntry.get(e.id) || [],
  }));

  return {
    weeks,
    selectedWeek,
    departments,
    entries,
    isAdmin,
    currentUserName: userName,
  };
}

export async function createWeeklyWeek(input: {
  title: string;
  start_date: string;
  end_date: string;
  set_active?: boolean;
}) {
  const { profile, isAdmin, userName } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 주차를 생성할 수 있습니다.');

  const title = input.title.trim();
  if (!title || !input.start_date || !input.end_date) {
    throw new Error('주차 제목과 시작/종료일을 모두 입력해주세요.');
  }

  const supabase = createAdminClient();
  if (input.set_active) {
    await supabase
      .from('weekly_activity_weeks')
      .update({ is_active: false })
      .eq('is_active', true);
  }

  const { data, error } = await supabase
    .from('weekly_activity_weeks')
    .insert({
      title,
      start_date: input.start_date,
      end_date: input.end_date,
      is_active: Boolean(input.set_active),
      is_closed: false,
      created_by: profile.id,
    })
    .select('*')
    .single();

  if (error) throw new Error(`주차 생성 실패: ${error.message}`);
  try {
    await logAuditAction({
      actor_name: userName,
      action_type: 'SYSTEM_SETTING_UPDATE',
      target_name: `[주간교육활동] 주차 생성: ${title}`,
      details: { weekId: data.id, start_date: input.start_date, end_date: input.end_date },
    });
  } catch (e) {
    console.error('Audit log error (createWeeklyWeek):', e);
  }
  revalidatePath(PAGE_PATH);
  return data as WeeklyActivityWeek;
}

export async function setActiveWeek(weekId: string) {
  const { isAdmin } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 현재 주차를 변경할 수 있습니다.');

  const supabase = createAdminClient();
  await supabase
    .from('weekly_activity_weeks')
    .update({ is_active: false })
    .eq('is_active', true);

  const { error } = await supabase
    .from('weekly_activity_weeks')
    .update({ is_active: true, updated_at: new Date().toISOString() })
    .eq('id', weekId);

  if (error) throw new Error(`활성 주차 변경 실패: ${error.message}`);
  revalidatePath(PAGE_PATH);
}

export async function deleteWeeklyWeek(weekId: string): Promise<{ nextWeekId: string | null }> {
  const { isAdmin, userName } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 주차를 삭제할 수 있습니다.');

  const supabase = createAdminClient();

  const { data: targetWeek, error: weekErr } = await supabase
    .from('weekly_activity_weeks')
    .select('id, title, is_active')
    .eq('id', weekId)
    .single();

  if (weekErr || !targetWeek) {
    throw new Error('삭제할 주차를 찾을 수 없습니다.');
  }

  // 1. 해당 주차의 모든 부서 작성 내역 조회
  const { data: entries } = await supabase
    .from('weekly_activity_entries')
    .select('id')
    .eq('week_id', weekId);

  const entryIds = (entries || []).map((e) => e.id);

  // 2. 연결된 첨부파일 조회 및 Storage 파일 일괄 삭제
  if (entryIds.length > 0) {
    const { data: attachments } = await supabase
      .from('weekly_activity_attachments')
      .select('id, storage_path')
      .in('entry_id', entryIds);

    const storagePaths = (attachments || [])
      .map((a) => a.storage_path)
      .filter((p): p is string => Boolean(p));

    if (storagePaths.length > 0) {
      await supabase.storage.from(STORAGE_BUCKET).remove(storagePaths);
    }

    await supabase
      .from('weekly_activity_attachments')
      .delete()
      .in('entry_id', entryIds);

    await supabase
      .from('weekly_activity_entries')
      .delete()
      .eq('week_id', weekId);
  }

  // 3. 주차 레코드 삭제
  const { error: delErr } = await supabase
    .from('weekly_activity_weeks')
    .delete()
    .eq('id', weekId);

  if (delErr) throw new Error(`주차 삭제 실패: ${delErr.message}`);

  // 4. 삭제된 주차가 현재 주(is_active)였다면 가장 최근 주차를 자동으로 현재 주로 승격
  let nextWeekId: string | null = null;
  const { data: latestRemaining } = await supabase
    .from('weekly_activity_weeks')
    .select('id')
    .order('start_date', { ascending: false })
    .limit(1);

  if (latestRemaining && latestRemaining.length > 0) {
    nextWeekId = latestRemaining[0].id;
    if (targetWeek.is_active) {
      await supabase
        .from('weekly_activity_weeks')
        .update({ is_active: true, updated_at: new Date().toISOString() })
        .eq('id', nextWeekId);
    }
  }

  try {
    await logAuditAction({
      actor_name: userName,
      action_type: 'SYSTEM_SETTING_UPDATE',
      target_name: `[주간교육활동] 주차 삭제: ${targetWeek.title || weekId}`,
      details: { weekId },
    });
  } catch (e) {
    console.error('Audit log error (deleteWeeklyWeek):', e);
  }

  revalidatePath(PAGE_PATH);
  return { nextWeekId };
}

export async function toggleWeekClosed(weekId: string, isClosed: boolean) {
  const { isAdmin, userName } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 마감 상태를 변경할 수 있습니다.');

  const supabase = createAdminClient();
  const { error } = await supabase
    .from('weekly_activity_weeks')
    .update({ is_closed: isClosed, updated_at: new Date().toISOString() })
    .eq('id', weekId);

  if (error) throw new Error(`마감 상태 변경 실패: ${error.message}`);
  try {
    await logAuditAction({
      actor_name: userName,
      action_type: 'SYSTEM_SETTING_UPDATE',
      target_name: `[주간교육활동] 주차 ${isClosed ? '마감' : '마감 해제'}`,
      details: { weekId, isClosed },
    });
  } catch (e) {
    console.error('Audit log error (toggleWeekClosed):', e);
  }
  revalidatePath(PAGE_PATH);
}

export async function updateWeekLifeGoal(weekId: string, lifeGoal: string) {
  const { isAdmin } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 주간생활목표를 수정할 수 있습니다.');

  const supabase = createAdminClient();
  const { data: week } = await supabase
    .from('weekly_activity_weeks')
    .select('is_closed')
    .eq('id', weekId)
    .single();

  if (week?.is_closed) {
    throw new Error('마감된 주차의 생활목표는 수정할 수 없습니다.');
  }

  const { error } = await supabase
    .from('weekly_activity_weeks')
    .update({ life_goal: lifeGoal.trim(), updated_at: new Date().toISOString() })
    .eq('id', weekId);

  if (error) throw new Error(`주간생활목표 저장 실패: ${error.message}`);
  revalidatePath(PAGE_PATH);
}

export async function upsertDepartmentEntry(input: {
  weekId: string;
  departmentId: string;
  contentHtml: string;
  expectedUpdatedAt?: string | null;
  forceOverwrite?: boolean;
}): Promise<{
  success: boolean;
  conflict?: boolean;
  serverUpdatedByName?: string;
  serverUpdatedAt?: string;
  entry?: WeeklyActivityEntry;
}> {
  const { profile, userName } = await requireStaffAccess();
  const supabase = createAdminClient();

  const { data: week, error: weekErr } = await supabase
    .from('weekly_activity_weeks')
    .select('id, is_closed')
    .eq('id', input.weekId)
    .single();

  if (weekErr || !week) throw new Error('해당 주차를 찾을 수 없습니다.');
  if (week.is_closed) throw new Error('마감된 주차는 수정할 수 없습니다.');

  const { data: existing } = await supabase
    .from('weekly_activity_entries')
    .select('*')
    .eq('week_id', input.weekId)
    .eq('department_id', input.departmentId)
    .maybeSingle();

  if (
    existing &&
    input.expectedUpdatedAt &&
    !input.forceOverwrite &&
    existing.updated_at !== input.expectedUpdatedAt
  ) {
    return {
      success: false,
      conflict: true,
      serverUpdatedByName: existing.updated_by_name,
      serverUpdatedAt: existing.updated_at,
    };
  }

  const sanitized = sanitizeWeeklyHtml(input.contentHtml);
  const empty = await isWeeklyHtmlEmpty(sanitized);
  const finalHtml = empty ? '' : sanitized;

  const now = new Date().toISOString();
  const { data: saved, error: saveErr } = await supabase
    .from('weekly_activity_entries')
    .upsert(
      {
        week_id: input.weekId,
        department_id: input.departmentId,
        content_html: finalHtml,
        updated_by: profile.id,
        updated_by_name: userName,
        updated_at: now,
      },
      { onConflict: 'week_id,department_id' }
    )
    .select('*')
    .single();

  if (saveErr) throw new Error(`전달사항 저장 실패: ${saveErr.message}`);

  try {
    await logAuditAction({
      actor_name: userName,
      action_type: 'SYSTEM_SETTING_UPDATE',
      target_name: `[주간교육활동] 부서 전달사항 저장`,
      details: { weekId: input.weekId, departmentId: input.departmentId, isEmpty: empty },
    });
  } catch (e) {
    console.error('Audit log error (upsertDepartmentEntry):', e);
  }

  revalidatePath(PAGE_PATH);
  return {
    success: true,
    entry: {
      ...(saved as Omit<WeeklyActivityEntry, 'attachments'>),
      attachments: [],
    },
  };
}

export async function copyFromPreviousWeek(weekId: string, departmentId: string) {
  await requireStaffAccess();
  const supabase = createAdminClient();

  const { data: currentWeek } = await supabase
    .from('weekly_activity_weeks')
    .select('start_date')
    .eq('id', weekId)
    .single();

  if (!currentWeek) throw new Error('현재 주차를 찾을 수 없습니다.');

  const { data: prevEntries } = await supabase
    .from('weekly_activity_entries')
    .select('content_html, weekly_activity_weeks!inner(start_date, title)')
    .eq('department_id', departmentId)
    .lt('weekly_activity_weeks.start_date', currentWeek.start_date)
    .neq('content_html', '')
    .order('start_date', { referencedTable: 'weekly_activity_weeks', ascending: false })
    .limit(1);

  if (!prevEntries || prevEntries.length === 0) {
    return { found: false, contentHtml: '', sourceTitle: '' };
  }

  const first = prevEntries[0] as unknown as {
    content_html: string;
    weekly_activity_weeks: { title: string };
  };

  return {
    found: true,
    contentHtml: first.content_html,
    sourceTitle: first.weekly_activity_weeks?.title || '이전 주차',
  };
}

export async function createInlineImageUploadUrl(input: {
  weekId: string;
  departmentId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}) {
  await requireStaffAccess();

  if (input.fileSize <= 0 || input.fileSize > MAX_FILE_SIZE_BYTES) {
    throw new Error('이미지 크기는 최대 10MB까지 허용됩니다.');
  }

  const ext = input.fileName.split('.').pop()?.toLowerCase() || 'png';
  if (!(PHOTO_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new Error(`허용되지 않는 이미지 형식입니다. (${PHOTO_EXTENSIONS.join(', ')})`);
  }

  const supabase = createAdminClient();
  const { data: week } = await supabase
    .from('weekly_activity_weeks')
    .select('is_closed')
    .eq('id', input.weekId)
    .single();

  if (!week) throw new Error('주차를 찾을 수 없습니다.');
  if (week.is_closed) throw new Error('마감된 주차에는 이미지를 업로드할 수 없습니다.');

  const storagePath = `${input.weekId}/${input.departmentId}/inline/${crypto.randomUUID()}.${ext}`;
  const { data: signed, error: signErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (signErr || !signed) {
    throw new Error(`이미지 업로드 URL 발급 실패: ${signErr?.message}`);
  }

  return {
    signedUrl: signed.signedUrl,
    imageUrl: `/api/weekly-activities/image?path=${encodeURIComponent(storagePath)}`,
  };
}

export async function createAttachmentUploadUrl(input: {
  weekId: string;
  departmentId: string;
  kind: AttachmentKind;
  fileName: string;
  fileSize: number;
  mimeType: string;
}) {
  const { profile, userName } = await requireStaffAccess();

  if (input.fileSize <= 0 || input.fileSize > MAX_FILE_SIZE_BYTES) {
    throw new Error('파일 크기는 최대 10MB까지 허용됩니다.');
  }

  const ext = input.fileName.split('.').pop()?.toLowerCase() || '';
  const allowedExts: readonly string[] = input.kind === 'photo' ? PHOTO_EXTENSIONS : DOC_EXTENSIONS;
  if (!allowedExts.includes(ext)) {
    throw new Error(
      input.kind === 'photo'
        ? `허용되지 않는 이미지 형식입니다. (${PHOTO_EXTENSIONS.join(', ')})`
        : `허용되지 않는 문서 형식입니다. (${DOC_EXTENSIONS.join(', ')})`
    );
  }

  const supabase = createAdminClient();

  const { data: week } = await supabase
    .from('weekly_activity_weeks')
    .select('is_closed')
    .eq('id', input.weekId)
    .single();

  if (!week) throw new Error('주차를 찾을 수 없습니다.');
  if (week.is_closed) throw new Error('마감된 주차에는 파일을 첨부할 수 없습니다.');

  // 엔트리가 없으면 먼저 생성
  let { data: entry } = await supabase
    .from('weekly_activity_entries')
    .select('id')
    .eq('week_id', input.weekId)
    .eq('department_id', input.departmentId)
    .maybeSingle();

  if (!entry) {
    const { data: created, error: createErr } = await supabase
      .from('weekly_activity_entries')
      .insert({
        week_id: input.weekId,
        department_id: input.departmentId,
        content_html: '',
        updated_by: profile.id,
        updated_by_name: userName,
      })
      .select('id')
      .single();

    if (createErr || !created) {
      throw new Error(`엔트리 초기화 실패: ${createErr?.message}`);
    }
    entry = created;
  }

  const { count } = await supabase
    .from('weekly_activity_attachments')
    .select('*', { count: 'exact', head: true })
    .eq('entry_id', entry.id)
    .eq('kind', input.kind);

  if ((count || 0) >= MAX_ATTACHMENTS_PER_KIND) {
    throw new Error(`최대 ${MAX_ATTACHMENTS_PER_KIND}개까지만 첨부할 수 있습니다.`);
  }

  const storagePath = `${input.weekId}/${input.departmentId}/${input.kind}/${crypto.randomUUID()}.${ext}`;
  const { data: signed, error: signErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (signErr || !signed) {
    throw new Error(`업로드 URL 발급 실패: ${signErr?.message}`);
  }

  return {
    entryId: entry.id,
    storagePath,
    signedUrl: signed.signedUrl,
    token: signed.token,
  };
}

export async function confirmAttachmentUpload(input: {
  entryId: string;
  kind: AttachmentKind;
  fileName: string;
  storagePath: string;
  fileSize: number;
  mimeType: string;
}): Promise<WeeklyActivityAttachment> {
  await requireStaffAccess();
  const supabase = createAdminClient();

  const { count } = await supabase
    .from('weekly_activity_attachments')
    .select('*', { count: 'exact', head: true })
    .eq('entry_id', input.entryId)
    .eq('kind', input.kind);

  const { data: inserted, error } = await supabase
    .from('weekly_activity_attachments')
    .insert({
      entry_id: input.entryId,
      kind: input.kind,
      file_name: input.fileName,
      storage_path: input.storagePath,
      file_size: input.fileSize,
      mime_type: input.mimeType || 'application/octet-stream',
      sort_order: count || 0,
    })
    .select('*')
    .single();

  if (error || !inserted) {
    throw new Error(`첨부파일 등록 실패: ${error?.message}`);
  }

  const { data: signedRead } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(input.storagePath, 3600);

  revalidatePath(PAGE_PATH);
  return {
    ...(inserted as WeeklyActivityAttachment),
    signed_url: signedRead?.signedUrl,
  };
}

export async function deleteAttachment(attachmentId: string) {
  await requireStaffAccess();
  const supabase = createAdminClient();

  const { data: att } = await supabase
    .from('weekly_activity_attachments')
    .select('id, storage_path, entry_id, weekly_activity_entries!inner(week_id, weekly_activity_weeks!inner(is_closed))')
    .eq('id', attachmentId)
    .single();

  if (!att) throw new Error('첨부파일을 찾을 수 없습니다.');
  const joined = att as unknown as {
    storage_path: string;
    weekly_activity_entries: { weekly_activity_weeks: { is_closed: boolean } };
  };
  if (joined.weekly_activity_entries?.weekly_activity_weeks?.is_closed) {
    throw new Error('마감된 주차의 첨부파일은 삭제할 수 없습니다.');
  }

  await supabase.storage.from(STORAGE_BUCKET).remove([att.storage_path]);
  const { error } = await supabase
    .from('weekly_activity_attachments')
    .delete()
    .eq('id', attachmentId);

  if (error) throw new Error(`첨부파일 삭제 실패: ${error.message}`);
  revalidatePath(PAGE_PATH);
}

export async function upsertDepartment(input: {
  id?: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}) {
  const { isAdmin } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 부서를 관리할 수 있습니다.');

  const name = input.name.trim();
  if (!name) throw new Error('부서명을 입력해주세요.');

  const supabase = createAdminClient();
  if (input.id) {
    const { error } = await supabase
      .from('weekly_activity_departments')
      .update({ name, sort_order: input.sort_order, is_active: input.is_active })
      .eq('id', input.id);
    if (error) throw new Error(`부서 수정 실패: ${error.message}`);
  } else {
    const { error } = await supabase
      .from('weekly_activity_departments')
      .insert({ name, sort_order: input.sort_order, is_active: input.is_active });
    if (error) throw new Error(`부서 추가 실패: ${error.message}`);
  }

  revalidatePath(PAGE_PATH);
}

export async function deleteDepartment(departmentId: string) {
  const { isAdmin } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 부서를 삭제할 수 있습니다.');

  const supabase = createAdminClient();

  const { data: entries } = await supabase
    .from('weekly_activity_entries')
    .select('id')
    .eq('department_id', departmentId);

  const entryIds = (entries || []).map((e) => e.id);
  if (entryIds.length > 0) {
    const { data: attachments } = await supabase
      .from('weekly_activity_attachments')
      .select('storage_path')
      .in('entry_id', entryIds);

    const storagePaths = (attachments || [])
      .map((a) => a.storage_path)
      .filter((p): p is string => Boolean(p));

    if (storagePaths.length > 0) {
      await supabase.storage.from(STORAGE_BUCKET).remove(storagePaths);
    }

    await supabase
      .from('weekly_activity_attachments')
      .delete()
      .in('entry_id', entryIds);

    await supabase
      .from('weekly_activity_entries')
      .delete()
      .eq('department_id', departmentId);
  }

  const { error } = await supabase
    .from('weekly_activity_departments')
    .delete()
    .eq('id', departmentId);

  if (error) throw new Error(`부서 삭제 실패: ${error.message}`);
  revalidatePath(PAGE_PATH);
}

export async function reorderDepartments(orderedIds: string[]) {
  const { isAdmin } = await requireStaffAccess();
  if (!isAdmin) throw new Error('관리자만 부서 순서를 변경할 수 있습니다.');
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;

  const supabase = createAdminClient();
  const updates = orderedIds.map((id, idx) =>
    supabase
      .from('weekly_activity_departments')
      .update({ sort_order: (idx + 1) * 10 })
      .eq('id', id)
  );

  const results = await Promise.all(updates);
  const failed = results.find((r) => r.error);
  if (failed?.error) {
    throw new Error(`부서 순서 저장 실패: ${failed.error.message}`);
  }

  revalidatePath(PAGE_PATH);
}
