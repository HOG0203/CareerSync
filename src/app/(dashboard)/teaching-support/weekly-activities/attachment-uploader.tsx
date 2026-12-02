'use client';

import * as React from 'react';
import { Upload, X, FileText, Image as ImageIcon, Loader2, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  AttachmentKind,
  DOC_EXTENSIONS,
  MAX_ATTACHMENTS_PER_KIND,
  MAX_FILE_SIZE_BYTES,
  PHOTO_EXTENSIONS,
  WeeklyActivityAttachment,
} from './types';
import {
  confirmAttachmentUpload,
  createAttachmentUploadUrl,
  deleteAttachment,
} from './actions';

interface AttachmentUploaderProps {
  weekId: string;
  departmentId: string;
  kind: AttachmentKind;
  items: WeeklyActivityAttachment[];
  disabled?: boolean;
  onChange: (nextItems: WeeklyActivityAttachment[]) => void;
}

export function AttachmentUploader({
  weekId,
  departmentId,
  kind,
  items,
  disabled = false,
  onChange,
}: AttachmentUploaderProps) {
  const { toast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [uploadingCount, setUploadingCount] = React.useState(0);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const isPhoto = kind === 'photo';
  const allowedExts: readonly string[] = isPhoto ? PHOTO_EXTENSIONS : DOC_EXTENSIONS;
  const acceptAttr = allowedExts.map((e) => `.${e}`).join(',');
  const remaining = MAX_ATTACHMENTS_PER_KIND - items.length;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;

    const files = Array.from(fileList).slice(0, remaining);
    if (fileList.length > remaining) {
      toast({
        variant: 'destructive',
        title: '첨부 개수 초과',
        description: `최대 ${MAX_ATTACHMENTS_PER_KIND}개까지만 첨부할 수 있습니다.`,
      });
    }

    let currentList = [...items];
    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!allowedExts.includes(ext)) {
        toast({
          variant: 'destructive',
          title: '지원하지 않는 파일 형식',
          description: `${file.name} (${allowedExts.join(', ')}만 가능)`,
        });
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        toast({
          variant: 'destructive',
          title: '파일 용량 초과',
          description: `${file.name}은(는) 10MB를 초과합니다.`,
        });
        continue;
      }

      try {
        setUploadingCount((c) => c + 1);
        const { entryId, storagePath, signedUrl } = await createAttachmentUploadUrl({
          weekId,
          departmentId,
          kind,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
        });

        const uploadRes = await fetch(signedUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
          },
          body: file,
        });

        if (!uploadRes.ok) {
          throw new Error('스토리지 업로드에 실패했습니다.');
        }

        const saved = await confirmAttachmentUpload({
          entryId,
          kind,
          fileName: file.name,
          storagePath,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
        });

        currentList = [...currentList, saved];
        onChange(currentList);
      } catch (err: any) {
        toast({
          variant: 'destructive',
          title: '업로드 실패',
          description: err?.message || '파일 업로드 중 오류가 발생했습니다.',
        });
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }

    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleDelete = async (attId: string) => {
    if (disabled) return;
    try {
      setDeletingId(attId);
      await deleteAttachment(attId);
      onChange(items.filter((a) => a.id !== attId));
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '삭제 실패',
        description: err?.message || '첨부파일 삭제 중 오류가 발생했습니다.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold flex items-center gap-1.5">
          {isPhoto ? (
            <ImageIcon className="h-3.5 w-3.5 text-blue-600" />
          ) : (
            <FileText className="h-3.5 w-3.5 text-amber-600" />
          )}
          {isPhoto ? '전달사진' : '전달자료'} ({items.length}/{MAX_ATTACHMENTS_PER_KIND})
        </span>
        <span className="text-[11px] text-muted-foreground">
          {allowedExts.join(', ')} · 최대 10MB
        </span>
      </div>

      {/* 드롭존 */}
      {remaining > 0 && !disabled && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            'flex items-center justify-center gap-2 rounded-md border border-dashed px-3 py-3 text-xs text-muted-foreground cursor-pointer transition-colors',
            isDragging ? 'border-primary bg-primary/5 text-primary' : 'hover:bg-muted/40'
          )}
        >
          {uploadingCount > 0 ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>업로드 중...</span>
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" />
              <span>클릭하거나 파일을 끌어다 놓으세요 (남은 슬롯 {remaining}개)</span>
            </>
          )}
          <input
            ref={inputRef}
            type="file"
            accept={acceptAttr}
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
      )}

      {/* 첨부 목록 */}
      {items.length > 0 && (
        <div className={cn(isPhoto ? 'grid grid-cols-3 gap-2' : 'space-y-1.5')}>
          {items.map((att) =>
            isPhoto ? (
              <div
                key={att.id}
                className="relative group rounded-md border bg-muted/20 overflow-hidden aspect-video flex items-center justify-center"
              >
                {att.signed_url ? (
                  <img
                    src={att.signed_url}
                    alt={att.file_name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ImageIcon className="h-5 w-5 text-muted-foreground" />
                )}
                <div className="absolute inset-x-0 bottom-0 bg-black/55 px-1.5 py-0.5 text-[10px] text-white truncate">
                  {att.file_name}
                </div>
                {!disabled && (
                  <button
                    type="button"
                    disabled={deletingId === att.id}
                    onClick={() => handleDelete(att.id)}
                    className="absolute top-1 right-1 rounded-full bg-black/70 p-1 text-white hover:bg-destructive transition-colors"
                    title="삭제"
                  >
                    {deletingId === att.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <X className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>
            ) : (
              <div
                key={att.id}
                className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-2.5 py-1.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span className="truncate font-medium">{att.file_name}</span>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {formatBytes(att.file_size)}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {att.signed_url && (
                    <a
                      href={att.signed_url}
                      download={att.file_name}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1 text-muted-foreground hover:text-primary"
                      title="다운로드"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {!disabled && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={deletingId === att.id}
                      onClick={() => handleDelete(att.id)}
                      className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                      title="삭제"
                    >
                      {deletingId === att.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <X className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
