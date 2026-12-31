'use client';

import React, { useState } from 'react';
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
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Upload,
  Plus,
  Trash2,
  Link2,
  Copy,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  generateCurriculumTemplateBuffer,
  generateTeacherPoolTemplateBuffer,
  parseCurriculumExcelBuffer,
  parseTeacherPoolExcelBuffer,
} from '@/lib/timetable-builder/excel-templates';
import { TEACHER_TYPE_LABELS } from '@/lib/timetable-builder/constants';
import {
  DepartmentCategory,
  RoomType,
  TbDepartment,
  TbRoom,
  TbTeacher,
  TbTerm,
  TeacherType,
} from '@/lib/timetable-builder/types';
import {
  copyTeachersFromPreviousTermAction,
  createRoomAction,
  createTermAction,
  deleteDepartmentAction,
  deleteRoomAction,
  deleteTeacherAction,
  importCurriculumAction,
  importTeacherPoolAction,
  rematchUnlinkedTeachersAction,
  reorderDepartmentAction,
  seedCommonGeneralDeptsAction,
  upsertDepartmentAction,
  upsertTeacherAction,
} from '../actions';

function downloadBufferAsExcel(buffer: ArrayBuffer, filename: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ------------------------------------------------------------------------------
// 1. 새 학기 생성 & 학과 연락처 관리 모달
// ------------------------------------------------------------------------------
export function TermAndDeptModal({
  open,
  onOpenChange,
  term,
  departments,
  isAdmin,
  onDepartmentsChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  term: TbTerm | null;
  departments: TbDepartment[];
  isAdmin: boolean;
  onDepartmentsChange?: (next: TbDepartment[]) => void;
}) {
  const { toast } = useToast();
  const [year, setYear] = useState(new Date().getFullYear() + (new Date().getMonth() >= 10 ? 1 : 0));
  const [semester, setSemester] = useState<number>(1);
  const [title, setTitle] = useState(`${year}학년도 ${semester}학기 시간표`);
  const [saving, setSaving] = useState(false);

  // 학과 추가/수정용
  const [deptName, setDeptName] = useState('');
  const [deptCat, setDeptCat] = useState<DepartmentCategory>('specialized');
  const [headName, setHeadName] = useState('');
  const [headPhone, setHeadPhone] = useState('');

  const handleCreateTerm = async () => {
    setSaving(true);
    const res = await createTermAction({ academicYear: year, semester, title });
    setSaving(false);
    if (res.success) {
      toast({ title: '새 학기가 생성되었습니다.' });
      onOpenChange(false);
    } else {
      toast({ title: '생성 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!term || !deptName.trim()) return;
    const nextName = deptName.trim();
    const prevList = departments;
    if (onDepartmentsChange) {
      const existing = departments.find((d) => d.name === nextName);
      if (existing) {
        onDepartmentsChange(
          departments.map((d) =>
            d.id === existing.id
              ? { ...d, category: deptCat, head_teacher_name: headName.trim(), head_teacher_phone: headPhone.trim() }
              : d
          )
        );
      } else {
        onDepartmentsChange([
          ...departments,
          {
            id: `temp-${Date.now()}`,
            term_id: term.id,
            name: nextName,
            category: deptCat,
            head_teacher_name: headName.trim(),
            head_teacher_phone: headPhone.trim(),
            submission_status: 'draft',
            notes: '',
            sort_order: (departments[departments.length - 1]?.sort_order ?? 100) + 10,
          },
        ]);
      }
    }
    setDeptName('');
    setHeadName('');
    setHeadPhone('');
    const res = await upsertDepartmentAction({
      termId: term.id,
      name: nextName,
      category: deptCat,
      headTeacherName: headName,
      headTeacherPhone: headPhone,
    });
    if (res.success) {
      toast({ title: '학과/교과부장 정보가 저장되었습니다.' });
    } else {
      if (onDepartmentsChange) onDepartmentsChange(prevList);
      toast({ title: '저장 실패', description: res.error, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>학기 및 학과(부장교사 연락처) 설정</DialogTitle>
          <DialogDescription>
            새 학기를 생성하거나 충돌 시 유선 협의를 위한 학과·교과 부장교사 연락처를 관리합니다.
          </DialogDescription>
        </DialogHeader>

        {isAdmin && (
          <div className="rounded-lg border bg-slate-50 p-4 space-y-3">
            <div className="font-semibold text-sm text-slate-800">새 학기 시간표 작업 공간 생성</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <Label className="text-xs">학년도</Label>
                <Input
                  type="number"
                  value={year}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    setYear(y);
                    setTitle(`${y}학년도 ${semester}학기 시간표`);
                  }}
                />
              </div>
              <div>
                <Label className="text-xs">학기</Label>
                <Select
                  value={String(semester)}
                  onValueChange={(v) => {
                    const s = Number(v);
                    setSemester(s);
                    setTitle(`${year}학년도 ${s}학기 시간표`);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1학기</SelectItem>
                    <SelectItem value="2">2학기</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">작업명</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
            </div>
            <Button onClick={handleCreateTerm} disabled={saving} size="sm">
              <Plus className="w-4 h-4 mr-1" />새 학기 생성 및 활성화
            </Button>
          </div>
        )}

        {term && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-sm text-slate-800">
                학과/교과별 교과부장 및 연락처 등록 (부장교사명 입력 시 동일 이름 교직원에게 전용 화면 권한 자동 부여)
              </div>
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    const res = await seedCommonGeneralDeptsAction(term.id);
                    setSaving(false);
                    if (res.success) {
                      toast({ title: '공통 보통교과(국어·수학·영어·통합사회·통합과학·한국사)가 추가되었습니다.' });
                    } else {
                      toast({ title: '추가 실패', description: res.error, variant: 'destructive' });
                    }
                  }}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />공통과목(국·수·영·사·과·한) 추가
                </Button>
              )}
            </div>
            <form onSubmit={handleSaveDept} className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-end">
              <div>
                <Label className="text-xs">학과/교과명</Label>
                <Input
                  placeholder="예: 음악, 미술, 정보"
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-xs">구분</Label>
                <Select value={deptCat} onValueChange={(v) => setDeptCat(v as DepartmentCategory)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="specialized">전공교과</SelectItem>
                    <SelectItem value="pe">체육(고정)</SelectItem>
                    <SelectItem value="general">보통교과</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs">부장교사명</Label>
                <Input placeholder="성명 (예: 한지영)" value={headName} onChange={(e) => setHeadName(e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">연락처</Label>
                <Input placeholder="010-0000-0000" value={headPhone} onChange={(e) => setHeadPhone(e.target.value)} />
              </div>
              <Button type="submit" disabled={saving} size="sm">
                저장
              </Button>
            </form>

            <div className="border rounded-md divide-y max-h-56 overflow-y-auto text-sm">
              {departments.map((d, idx) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between px-3 py-2 hover:bg-slate-50 cursor-pointer"
                  onClick={() => {
                    setDeptName(d.name);
                    setDeptCat(d.category);
                    setHeadName(d.head_teacher_name);
                    setHeadPhone(d.head_teacher_phone);
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{d.name}</span>
                    <Badge variant="outline" className="text-[11px]">
                      {d.category === 'specialized' ? '전공' : d.category === 'pe' ? '체육고정' : '보통'}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-600 mr-1">
                      {d.head_teacher_name ? `${d.head_teacher_name} (${d.head_teacher_phone || '연락처 미입력'})` : '부장 미지정'}
                    </span>
                    {isAdmin && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={idx === 0}
                          onClick={async (e) => {
                            e.stopPropagation();
                            const prevList = departments;
                            const next = [...departments];
                            const [moved] = next.splice(idx, 1);
                            next.splice(idx - 1, 0, moved);
                            onDepartmentsChange?.(next);
                            const res = await reorderDepartmentAction(term.id, d.id, 'up');
                            if (!res.success) {
                              onDepartmentsChange?.(prevList);
                              toast({ title: '순서 변경 실패', description: res.error, variant: 'destructive' });
                            }
                          }}
                        >
                          <ArrowUp className="w-3.5 h-3.5 text-slate-500" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          disabled={idx === departments.length - 1}
                          onClick={async (e) => {
                            e.stopPropagation();
                            const prevList = departments;
                            const next = [...departments];
                            const [moved] = next.splice(idx, 1);
                            next.splice(idx + 1, 0, moved);
                            onDepartmentsChange?.(next);
                            const res = await reorderDepartmentAction(term.id, d.id, 'down');
                            if (!res.success) {
                              onDepartmentsChange?.(prevList);
                              toast({ title: '순서 변경 실패', description: res.error, variant: 'destructive' });
                            }
                          }}
                        >
                          <ArrowDown className="w-3.5 h-3.5 text-slate-500" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const prevList = departments;
                            onDepartmentsChange?.(departments.filter((item) => item.id !== d.id));
                            const res = await deleteDepartmentAction(d.id);
                            if (res.success) {
                              toast({ title: `'${d.name}'이(가) 삭제되었습니다.` });
                            } else {
                              onDepartmentsChange?.(prevList);
                              toast({ title: '삭제 실패', description: res.error, variant: 'destructive' });
                            }
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------
// 2. 실습실 · 체육 공간 마스터 모달 (고대비 색상 자동 배정)
// ------------------------------------------------------------------------------
export function RoomManagerModal({
  open,
  onOpenChange,
  termId,
  departments,
  rooms,
  lockedDepartmentId,
  onRoomsChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termId: string;
  departments: TbDepartment[];
  rooms: TbRoom[];
  lockedDepartmentId?: string;
  onRoomsChange?: (next: TbRoom[]) => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState<string>(lockedDepartmentId || departments[0]?.id || 'none');
  const [roomType, setRoomType] = useState<RoomType>('lab');
  const [capacity, setCapacity] = useState(1);
  const [isShared, setIsShared] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    const res = await createRoomAction({
      termId,
      departmentId: departmentId === 'none' ? null : departmentId,
      name,
      roomType,
      capacity,
      isShared,
    });
    setSaving(false);
    if (res.success) {
      toast({ title: '실습실이 등록되었습니다 (고대비 색상 자동 배정).' });
      setName('');
    } else {
      toast({ title: '등록 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleDelete = async (id: string) => {
    const prev = rooms;
    onRoomsChange?.(rooms.filter((r) => r.id !== id));
    const res = await deleteRoomAction(id);
    if (res.success) {
      toast({ title: '삭제되었습니다.' });
    } else {
      onRoomsChange?.(prev);
      toast({ title: '삭제 실패', description: res.error, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>실습실 마스터</DialogTitle>
          <DialogDescription>
            등록 시 시인성이 높은 고대비 팔레트 색상이 자동 배정됩니다. 체육관 등 복수 반 수업 공간은 수용 학반 수를 2 이상으로 설정하세요.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end bg-slate-50 p-3 rounded-lg border">
          <div className="sm:col-span-2">
            <Label className="text-xs">공간명</Label>
            <Input placeholder="예: 에너지변환실습실 / 체육관" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">소속 학과</Label>
            <Select
              value={lockedDepartmentId || departmentId}
              onValueChange={setDepartmentId}
              disabled={Boolean(lockedDepartmentId)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">공용</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">유형</Label>
            <Select value={roomType} onValueChange={(v) => setRoomType(v as RoomType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lab">실습실</SelectItem>
                <SelectItem value="pe_space">체육 공간</SelectItem>
                <SelectItem value="special">특별실</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">수용(반)</Label>
            <Input
              type="number"
              min={1}
              max={10}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
            />
          </div>
          <Button type="submit" disabled={saving}>
            <Plus className="w-4 h-4 mr-1" />추가
          </Button>
          <div className="sm:col-span-6 flex items-center gap-2 pt-1">
            <input
              id="room-shared"
              type="checkbox"
              checked={isShared}
              onChange={(e) => setIsShared(e.target.checked)}
              className="rounded border-slate-300"
            />
            <label htmlFor="room-shared" className="text-xs text-slate-600 cursor-pointer">
              타 학과 공용 실습실/공간으로 표시
            </label>
          </div>
        </form>

        <div className="border rounded-md divide-y max-h-64 overflow-y-auto">
          {rooms.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">등록된 실습실이 없습니다.</div>
          ) : (
            rooms.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <div className="flex items-center gap-2.5">
                  <span
                    className="inline-block px-2.5 py-0.5 rounded text-xs font-semibold border"
                    style={{
                      backgroundColor: r.color_bg,
                      color: r.color_text,
                      borderColor: r.color_border,
                    }}
                  >
                    {r.name}
                  </span>
                  <span className="text-xs text-slate-500">
                    수용 {r.capacity}반 {r.is_shared ? '· 공용' : ''}
                  </span>
                </div>
                <Button variant="ghost" size="icon" onClick={() => handleDelete(r.id)}>
                  <Trash2 className="w-4 h-4 text-rose-500" />
                </Button>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------
// 3. 수업 참여 교사 풀(Pool) 관리 모달 (엑셀 일괄 업로드 + 지연 연동)
// ------------------------------------------------------------------------------
export function TeacherPoolModal({
  open,
  onOpenChange,
  termId,
  terms,
  teachers,
  profiles,
  isAdmin,
  onTeachersChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termId: string;
  terms: TbTerm[];
  teachers: TbTeacher[];
  profiles: { id: string; full_name: string; role: string; username: string }[];
  isAdmin: boolean;
  onTeachersChange?: (next: TbTeacher[]) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAff, setNewAff] = useState('');
  const [newType, setNewType] = useState<TeacherType>('regular');

  const prevTerms = terms.filter((t) => t.id !== termId);

  const handleDownloadTemplate = async () => {
    const buf = await generateTeacherPoolTemplateBuffer();
    downloadBufferAsExcel(buf, '수업참여교사_표준양식.xlsx');
  };

  const handleUploadExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const rows = await parseTeacherPoolExcelBuffer(buf);
      if (rows.length === 0) {
        toast({ title: '업로드할 교사 데이터가 없습니다.', variant: 'destructive' });
      } else {
        const res = await importTeacherPoolAction(termId, rows);
        if (res.success) {
          toast({
            title: `교사 ${res.total}명 등록 완료`,
            description: `자동 연결 ${res.linked}명 · 미연결/가배정 ${res.unlinked}명`,
          });
        } else {
          toast({ title: '업로드 실패', description: res.error, variant: 'destructive' });
        }
      }
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleCopyPrev = async (sourceId: string) => {
    setBusy(true);
    const res = await copyTeachersFromPreviousTermAction(termId, sourceId);
    setBusy(false);
    if (res.success) {
      toast({ title: `직전 학기 교사 ${res.count}명을 불러왔습니다.` });
    } else {
      toast({ title: '불러오기 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    const key = newName.trim();
    const byUsername = profiles.filter((p) => p.username?.trim() === key);
    const byFullName = profiles.filter((p) => p.full_name?.trim() === key);
    const matchedId =
      newType === 'placeholder'
        ? null
        : byUsername.length === 1
          ? byUsername[0].id
          : byFullName.length === 1
            ? byFullName[0].id
            : null;

    const res = await upsertTeacherAction({
      termId,
      name: newName,
      affiliation: newAff,
      teacherType: newType,
      profileId: matchedId,
    });
    setBusy(false);
    if (res.success) {
      toast({ title: '교사가 추가되었습니다.' });
      setNewName('');
      setNewAff('');
    } else {
      toast({ title: '추가 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleLinkProfile = async (t: TbTeacher, profileId: string) => {
    const prev = teachers;
    const nextPid = profileId === 'none' ? null : profileId;
    onTeachersChange?.(
      teachers.map((item) =>
        item.id === t.id
          ? {
              ...item,
              profile_id: nextPid,
              match_status: nextPid ? 'linked' : item.teacher_type === 'placeholder' ? 'placeholder' : 'unlinked',
            }
          : item
      )
    );
    const res = await upsertTeacherAction({
      termId,
      id: t.id,
      name: t.name,
      affiliation: t.affiliation,
      teacherType: t.teacher_type,
      profileId: nextPid,
      positionTitle: t.position_title,
      homeroomClass: t.homeroom_class,
      clubCredit: t.club_credit,
      phone: t.phone,
    });
    if (res.success) {
      toast({ title: `${t.name} 선생님 계정이 연결되었습니다.` });
    } else {
      onTeachersChange?.(prev);
      toast({ title: '연결 실패', description: res.error, variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>수업 참여 교사 풀 관리 (실무원 제외 · 이름 기반 자동 매칭)</DialogTitle>
          <DialogDescription>
            엑셀 일괄 업로드 또는 직전 학기 명단 복사로 빠르게 등록하며, 가배정/미가입 교사는 추후 가입 시 원클릭으로 연결할 수 있습니다.
          </DialogDescription>
        </DialogHeader>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 p-3 rounded-lg border">
            <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
              <Download className="w-4 h-4 mr-1.5" />양식 다운로드
            </Button>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs font-medium cursor-pointer hover:bg-blue-700">
              <Upload className="w-4 h-4" />
              {busy ? '처리 중...' : '교사 풀 엑셀 업로드'}
              <input type="file" accept=".xlsx" className="hidden" onChange={handleUploadExcel} disabled={busy} />
            </label>
            {prevTerms.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleCopyPrev(prevTerms[0].id)}
                disabled={busy}
              >
                <Copy className="w-4 h-4 mr-1.5" />
                직전 학기({prevTerms[0].title}) 복사
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const res = await rematchUnlinkedTeachersAction(termId);
                setBusy(false);
                if (res.success) {
                  toast({ title: `미연결 교사 ${res.linkedCount}명이 자동 연결되었습니다.` });
                } else {
                  toast({ title: '재매칭 실패', description: res.error, variant: 'destructive' });
                }
              }}
            >
              <Link2 className="w-4 h-4 mr-1.5" />미연결 자동 재매칭
            </Button>
          </div>
        )}

        {isAdmin && (
          <form onSubmit={handleAddSingle} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <div>
              <Label className="text-xs">교사명 (동명이인 A/B 구분)</Label>
              <Input placeholder="예: 김미경A / 전입예정1" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">소속(학과/교과)</Label>
              <Input placeholder="예: 스마트전기과" value={newAff} onChange={(e) => setNewAff(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">구분</Label>
              <Select value={newType} onValueChange={(v) => setNewType(v as TeacherType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="regular">교사</SelectItem>
                  <SelectItem value="lecturer">시간강사</SelectItem>
                  <SelectItem value="industry">산학겸임</SelectItem>
                  <SelectItem value="placeholder">가배정</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={busy} size="sm">
              <Plus className="w-4 h-4 mr-1" />개별 추가
            </Button>
          </form>
        )}

        <div className="border rounded-md divide-y max-h-72 overflow-y-auto">
          {teachers.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              등록된 수업 참여 교사가 없습니다. 양식을 업로드하거나 개별 추가해 주세요.
            </div>
          ) : (
            teachers.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{t.name}</span>
                  <Badge variant="outline" className="text-[11px]">
                    {t.affiliation || '미지정'}
                  </Badge>
                  <Badge variant="secondary" className="text-[11px]">
                    {TEACHER_TYPE_LABELS[t.teacher_type] || t.teacher_type}
                  </Badge>
                  {t.match_status === 'linked' ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />계정연결됨
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-600 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {(() => {
                        if (t.match_status === 'placeholder') return '가배정';
                        const key = t.name.trim();
                        const baseName = key.replace(/[A-Za-z0-9]+$/, '').trim();
                        const dupes = profiles.filter(
                          (p) =>
                            p.username?.trim() === key ||
                            p.full_name?.trim() === key ||
                            (baseName && p.full_name?.trim() === baseName)
                        );
                        if (dupes.length >= 2) {
                          return `미연결 (동명이인 ${dupes.length}명 · 우측에서 선택)`;
                        }
                        if (dupes.length === 1) {
                          return `미연결 (후보: ${dupes[0].full_name}(${dupes[0].username}))`;
                        }
                        return '미연결 (일치 회원 없음)';
                      })()}
                    </span>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-slate-400" />
                    <Select
                      value={t.profile_id || 'none'}
                      onValueChange={(v) => handleLinkProfile(t, v)}
                    >
                      <SelectTrigger className="h-7 w-44 text-xs">
                        <SelectValue placeholder="포털 계정 연결" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">미연결 (가배정 유지)</SelectItem>
                        {profiles.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.full_name} ({p.username})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      title="교사 삭제"
                      onClick={async () => {
                        const prev = teachers;
                        onTeachersChange?.(teachers.filter((item) => item.id !== t.id));
                        const res = await deleteTeacherAction(t.id);
                        if (res.success) {
                          toast({ title: `${t.name} 선생님이 삭제되었습니다.` });
                        } else {
                          onTeachersChange?.(prev);
                          toast({ title: '삭제 실패', description: res.error, variant: 'destructive' });
                        }
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------
// 4. 표준 교육과정 업로드 모달
// ------------------------------------------------------------------------------
export function CurriculumUploadModal({
  open,
  onOpenChange,
  termId,
  isAdmin,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termId: string;
  isAdmin: boolean;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleDownload = async () => {
    const buf = await generateCurriculumTemplateBuffer();
    downloadBufferAsExcel(buf, '표준_교육과정_업로드양식.xlsx');
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const rows = await parseCurriculumExcelBuffer(buf);
      if (rows.length === 0) {
        toast({ title: '인식된 교육과정 행이 없습니다.', variant: 'destructive' });
      } else {
        const res = await importCurriculumAction(termId, rows);
        if (res.success) {
          toast({
            title: '교육과정 업로드 완료',
            description: `과목 ${res.itemsCount}건 · 학반 ${res.classesCount}개 자동 생성`,
          });
          onOpenChange(false);
        } else {
          toast({ title: '업로드 실패', description: res.error, variant: 'destructive' });
        }
      }
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>표준 교육과정 양식(Excel) 업로드</DialogTitle>
          <DialogDescription>
            매년 형태가 바뀌는 원본 편제표 대신 표준 양식을 작성해 업로드하면 학반별 필요 시수와 NCS 능력단위가 자동 생성됩니다.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-lg border bg-blue-50/70 p-3 text-xs text-blue-900 space-y-1">
            <div className="font-semibold">업로드 안내</div>
            <p>• 코티칭 과목은 &apos;코티칭여부&apos;에 Y를 입력하면 학반 시수 검증 시 중복 합산되지 않습니다.</p>
            <p>• 3학년 선택과목은 &apos;선택과목그룹&apos;(예: 3학년_선택)을 입력하면 동시 배치가 허용됩니다.</p>
          </div>

          <div className="flex items-center justify-between gap-3">
            <Button variant="outline" onClick={handleDownload} className="flex-1">
              <Download className="w-4 h-4 mr-1.5" />표준 양식 다운로드
            </Button>
            {isAdmin && (
              <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-medium cursor-pointer hover:bg-blue-700">
                <Upload className="w-4 h-4" />
                {busy ? '업로드 중...' : '양식 업로드'}
                <input type="file" accept=".xlsx" className="hidden" onChange={handleUpload} disabled={busy} />
              </label>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
