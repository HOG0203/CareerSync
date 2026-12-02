export type AttachmentKind = 'photo' | 'doc';

export interface WeeklyActivityWeek {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  life_goal: string;
  is_active: boolean;
  is_closed: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WeeklyActivityDepartment {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface WeeklyActivityAttachment {
  id: string;
  entry_id: string;
  kind: AttachmentKind;
  file_name: string;
  storage_path: string;
  file_size: number;
  mime_type: string;
  sort_order: number;
  created_at: string;
  signed_url?: string;
}

export interface WeeklyActivityEntry {
  id: string;
  week_id: string;
  department_id: string;
  content_html: string;
  updated_by: string | null;
  updated_by_name: string;
  updated_at: string;
  attachments: WeeklyActivityAttachment[];
}

export interface WeeklyActivitiesPayload {
  weeks: WeeklyActivityWeek[];
  selectedWeek: WeeklyActivityWeek | null;
  departments: WeeklyActivityDepartment[];
  entries: WeeklyActivityEntry[];
  isAdmin: boolean;
  currentUserName: string;
  migrationMissing?: boolean;
}

export const PHOTO_EXTENSIONS = ['jpg', 'jpeg', 'gif', 'png', 'webp'] as const;
export const DOC_EXTENSIONS = ['hwp', 'hwpx', 'pdf', 'ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx'] as const;
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
export const MAX_ATTACHMENTS_PER_KIND = 3;
