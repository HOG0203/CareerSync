'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { CheckCircle2, Copy, Download, FileText } from 'lucide-react';
import { EXCEPTION_REASON_TEMPLATES } from '@/lib/timetable-builder/constants';
import { generateExceptionDocExcelBuffer } from '@/lib/timetable-builder/excel-templates';
import {
  NcsUnit,
  TbCurriculumItem,
  TbExceptionDoc,
} from '@/lib/timetable-builder/types';
import { approveExceptionDocAction, saveExceptionDocAction } from '../phase2-actions';

export interface ExceptionDraftSeed {
  termId: string;
  curriculumItem: TbCurriculumItem | null;
  departmentName: string;
  teacherIds: string[];
  teacherNames: string;
  subjectName: string;
  targetClasses: string;
  weeklyHours: number;
  ncsUnits: NcsUnit[];
}

export function ExceptionDocModal({
  open,
  onOpenChange,
  seed,
  existingDocs,
  isAdmin,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  seed: ExceptionDraftSeed | null;
  existingDocs: TbExceptionDoc[];
  isAdmin: boolean;
}) {
  const { toast } = useToast();
  const [requestedHours, setRequestedHours] = useState(5);
  const [reasonTemplate, setReasonTemplate] = useState(EXCEPTION_REASON_TEMPLATES[0]);
  const [reasonDetail, setReasonDetail] = useState('');
  const [safetyMeasures, setSafetyMeasures] = useState(
    '매 교시 중간 휴식시간(10분) 준수 및 실습실 안전 수칙 사전 교육 실시'
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setRequestedHours(5);
      setReasonDetail('');
    }
  }, [open, seed?.subjectName]);

  const handleSave = async () => {
    if (!seed) return;
    setBusy(true);
    const res = await saveExceptionDocAction({
      termId: seed.termId,
      curriculumItemId: seed.curriculumItem?.id || null,
      departmentName: seed.departmentName,
      teacherIds: seed.teacherIds,
      teacherNames: seed.teacherNames || '미지정',
      subjectName: seed.subjectName,
      targetClasses: seed.targetClasses,
      weeklyHours: seed.weeklyHours,
      requestedConsecutiveHours: requestedHours,
      reasonTemplate,
      reasonDetail,
      safetyMeasures,
      ncsUnits: seed.ncsUnits,
    });
    setBusy(false);
    if (res.success) {
      toast({
        title: '연강 예외 사유서가 저장되었습니다.',
        description: '결재용 엑셀을 출력하거나 수업계 승인을 요청하세요.',
      });
    } else {
      toast({ title: '저장 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleDownloadExcel = async (doc: TbExceptionDoc) => {
    const buf = await generateExceptionDocExcelBuffer(doc);
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `연강예외사유서_${doc.department_name}_${doc.subject_name}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyDraftText = () => {
    if (!seed) return;
    const text = `[전문교과 연강 제한 예외 신청]
1. 학과 / 과목명: ${seed.departmentName} / ${seed.subjectName} (주당 ${seed.weeklyHours}시간)
2. 담당교사: ${seed.teacherNames || '미지정'}
3. 대상 학반: ${seed.targetClasses}
4. 희망 연강 시간: 최대 ${requestedHours}시간 연속 편성
5. 신청 사유: ${reasonTemplate}${reasonDetail ? ` - ${reasonDetail}` : ''}
6. 안전 및 학습 피로도 관리 대책: ${safetyMeasures}`;

    navigator.clipboard.writeText(text);
    toast({ title: '에듀파인 기안문 본문이 클립보드에 복사되었습니다.' });
  };

  const handleApprove = async (docId: string) => {
    setBusy(true);
    const res = await approveExceptionDocAction(docId);
    setBusy(false);
    if (res.success) {
      toast({ title: '연강 제한이 해제되었습니다. 이제 해당 과목을 배치할 수 있습니다.' });
    } else {
      toast({ title: '승인 실패', description: res.error, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-600" />
            전문교과 연강 제한 예외(연장) 결재 서류 작성 보조
          </DialogTitle>
          <DialogDescription>
            교과부장·교감·교장 결재용 사유서를 자동 작성·출력하고, 수업계 승인을 통해 최대 4시간 연강 제한을 해제합니다.
          </DialogDescription>
        </DialogHeader>

        {seed && (
          <div className="space-y-4 border rounded-lg p-4 bg-slate-50/70">
            <div className="grid grid-cols-2 gap-3 text-xs bg-white p-3 rounded border">
              <div>
                <span className="text-slate-500">학과 / 과목:</span>{' '}
                <strong className="text-slate-900">
                  {seed.departmentName} · {seed.subjectName}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">담당교사:</span>{' '}
                <strong className="text-slate-900">{seed.teacherNames || '미지정'}</strong>
              </div>
              <div>
                <span className="text-slate-500">대상 학반:</span>{' '}
                <strong className="text-slate-900">{seed.targetClasses}</strong>
              </div>
              <div>
                <span className="text-slate-500">주당 시수:</span>{' '}
                <strong className="text-slate-900">{seed.weeklyHours}시간</strong>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs">희망 최대 연강 시간</Label>
                <Select
                  value={String(requestedHours)}
                  onValueChange={(v) => setRequestedHours(Number(v))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">최대 5시간 연강</SelectItem>
                    <SelectItem value="6">최대 6시간 연강</SelectItem>
                    <SelectItem value="7">최대 7시간 연강</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">사유 템플릿 선택</Label>
                <Select value={reasonTemplate} onValueChange={setReasonTemplate}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXCEPTION_REASON_TEMPLATES.map((tpl) => (
                      <SelectItem key={tpl} value={tpl}>
                        {tpl}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label className="text-xs">세부 신청 사유</Label>
              <Textarea
                rows={2}
                placeholder="구체적인 시간표 편성 사유를 입력하세요."
                value={reasonDetail}
                onChange={(e) => setReasonDetail(e.target.value)}
              />
            </div>

            <div>
              <Label className="text-xs">학생 피로도 및 안전 관리 대책</Label>
              <Input value={safetyMeasures} onChange={(e) => setSafetyMeasures(e.target.value)} />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={handleSave} disabled={busy} size="sm">
                사유서 저장 및 제출
              </Button>
              <Button variant="outline" size="sm" onClick={handleCopyDraftText}>
                <Copy className="w-4 h-4 mr-1.5" />기안문 본문 복사
              </Button>
            </div>
          </div>
        )}

        {/* 기존 제출된 사유서 목록 & 출력 / 수업계 1클릭 승인 */}
        <div className="space-y-2 pt-2">
          <div className="text-sm font-semibold text-slate-800">
            신청 내역 및 결재 양식 출력 (결재란: 교과부장 - 교감 - 교장)
          </div>
          {existingDocs.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center border rounded">
              아직 작성된 연강 예외 사유서가 없습니다.
            </div>
          ) : (
            <div className="divide-y border rounded-md max-h-60 overflow-y-auto">
              {existingDocs.map((doc) => (
                <div key={doc.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {doc.department_name} · {doc.subject_name}
                      </span>
                      <Badge variant={doc.status === 'approved' ? 'default' : 'secondary'}>
                        {doc.status === 'approved' ? '수업계 승인됨' : '승인 대기'}
                      </Badge>
                      <Badge variant="outline">최대 {doc.requested_consecutive_hours}연강</Badge>
                    </div>
                    <div className="text-slate-600">
                      담당: {doc.teacher_names} · 대상: {doc.target_classes} · 사유: {doc.reason_template}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => handleDownloadExcel(doc)}>
                      <Download className="w-3.5 h-3.5 mr-1" />결재양식(Excel)
                    </Button>
                    {isAdmin && doc.status !== 'approved' && (
                      <Button size="sm" onClick={() => handleApprove(doc.id)} disabled={busy}>
                        <CheckCircle2 className="w-3.5 h-3.5 mr-1" />연강 상한 해제
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
