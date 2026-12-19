'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Copy, Eraser, Loader2, Lock, Save, AlertTriangle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { RichTextEditor } from './rich-text-editor';
import {
  WeeklyActivityDepartment,
  WeeklyActivityEntry,
  WeeklyActivityWeek,
} from './types';
import {
  copyFromPreviousWeek,
  createInlineImageUploadUrl,
  upsertDepartmentEntry,
} from './actions';

interface DepartmentEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  week: WeeklyActivityWeek;
  department: WeeklyActivityDepartment | null;
  entry: WeeklyActivityEntry | null;
  onSaved: () => void;
}

export function DepartmentEditorDialog({
  open,
  onOpenChange,
  week,
  department,
  entry,
  onSaved,
}: DepartmentEditorDialogProps) {
  const { toast } = useToast();
  const [contentHtml, setContentHtml] = React.useState('');
  const [isSaving, setIsSaving] = React.useState(false);
  const [isCopying, setIsCopying] = React.useState(false);
  const [conflictInfo, setConflictInfo] = React.useState<{
    serverUpdatedByName?: string;
    serverUpdatedAt?: string;
  } | null>(null);

  React.useEffect(() => {
    if (open) {
      setContentHtml(entry?.content_html || '');
      setConflictInfo(null);
    }
  }, [open, entry, department?.id]);

  if (!department) return null;

  const isClosed = week.is_closed;

  const handleUploadImage = async (file: File): Promise<string> => {
    try {
      const processedFile = await compressImageForUpload(file);
      const { signedUrl, imageUrl } = await createInlineImageUploadUrl({
        weekId: week.id,
        departmentId: department.id,
        fileName: processedFile.name || 'image.webp',
        fileSize: processedFile.size,
        mimeType: processedFile.type || 'image/webp',
      });

      const uploadRes = await fetch(signedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': processedFile.type || 'image/webp',
        },
        body: processedFile,
      });

      if (!uploadRes.ok) {
        throw new Error('이미지 업로드에 실패했습니다.');
      }

      return imageUrl;
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '사진 삽입 실패',
        description: err?.message || '이미지 업로드 중 오류가 발생했습니다.',
      });
      throw err;
    }
  };

  const handleCopyPrevious = async () => {
    if (isClosed) return;
    try {
      setIsCopying(true);
      const res = await copyFromPreviousWeek(week.id, department.id);
      if (!res.found) {
        toast({
          title: '이전 내역 없음',
          description: '이전 주차에 작성된 전달사항이 없습니다.',
        });
        return;
      }
      setContentHtml(res.contentHtml);
      toast({
        title: '지난주 내용 불러오기 완료',
        description: `'${res.sourceTitle}' 내용을 불러왔습니다. 확인 후 저장해주세요.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '불러오기 실패',
        description: err?.message || '이전 내용을 불러오는 중 오류가 발생했습니다.',
      });
    } finally {
      setIsCopying(false);
    }
  };

  const handleSave = async (forceOverwrite = false) => {
    if (isClosed) return;
    try {
      setIsSaving(true);
      const res = await upsertDepartmentEntry({
        weekId: week.id,
        departmentId: department.id,
        contentHtml,
        expectedUpdatedAt: entry?.updated_at || null,
        forceOverwrite,
      });

      if (res.conflict) {
        setConflictInfo({
          serverUpdatedByName: res.serverUpdatedByName,
          serverUpdatedAt: res.serverUpdatedAt,
        });
        return;
      }

      toast({
        title: '저장 완료',
        description: `${department.name} 전달사항이 저장되었습니다.`,
      });
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '저장 실패',
        description: err?.message || '저장 중 오류가 발생했습니다.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const isDirty = !isClosed && contentHtml !== (entry?.content_html || '');

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (
      !nextOpen &&
      isDirty &&
      !confirm('저장하지 않은 변경사항이 있습니다. 저장하지 않고 닫으시겠습니까?')
    ) {
      return;
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-5 py-4 border-b shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-lg flex items-center gap-2">
                <span>{department.name}</span>
                {isClosed && (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    <Lock className="h-3 w-3" /> 마감됨
                  </Badge>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs mt-0.5">
                {week.title}
                {entry?.updated_by_name && (
                  <span className="ml-2 text-muted-foreground">
                    · 최근 작성: {entry.updated_by_name} (
                    {new Date(entry.updated_at).toLocaleString('ko-KR')})
                  </span>
                )}
              </DialogDescription>
            </div>

            {!isClosed && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCopying}
                onClick={handleCopyPrevious}
                className="h-8 text-xs gap-1.5"
              >
                {isCopying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                지난주 내용 불러오기
              </Button>
            )}
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {conflictInfo && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">동시 수정 충돌이 감지되었습니다.</p>
                  <p className="text-amber-800">
                    {conflictInfo.serverUpdatedByName || '다른 교직원'}님이 방금 내용을 수정했습니다.
                    현재 작성 중인 내용으로 덮어쓰시겠습니까?
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => handleSave(true)}
                disabled={isSaving}
                className="h-7 text-xs shrink-0"
              >
                현재 내용으로 덮어쓰기
              </Button>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                사진은 툴바의 [사진] 버튼이나 복사·붙여넣기/드래그로 삽입하고, 클릭 후 모서리를 끌어 크기를 조절할 수 있습니다.
              </span>
              {!isClosed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setContentHtml('')}
                  className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive gap-1 shrink-0"
                >
                  <Eraser className="h-3 w-3" />
                  내용 비우기
                </Button>
              )}
            </div>
            <RichTextEditor
              value={contentHtml}
              onChange={setContentHtml}
              disabled={isClosed}
              onUploadImage={handleUploadImage}
            />
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t bg-muted/20 shrink-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {isClosed ? '닫기' : '취소'}
          </Button>
          {!isClosed && (
            <Button
              type="button"
              disabled={isSaving}
              onClick={() => handleSave(false)}
              className="gap-1.5"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              저장
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const MAX_IMAGE_DIMENSION = 1600;
const WEBP_QUALITY = 0.82;

async function compressImageForUpload(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;

    let targetW = width;
    let targetH = height;
    if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
      const ratio = Math.min(MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height);
      targetW = Math.round(width * ratio);
      targetH = Math.round(height * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY)
    );

    if (!blob || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.webp`, { type: 'image/webp' });
  } catch {
    return file;
  }
}
