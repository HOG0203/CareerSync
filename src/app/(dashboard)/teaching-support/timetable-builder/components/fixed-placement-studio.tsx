'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  Phone,
  Plus,
  Trash2,
  Undo2,
  Unlock,
  Users,
} from 'lucide-react';
import { evaluatePlacementConflicts } from '@/lib/timetable-builder/conflict-guard';
import {
  ConflictItem,
  DayKey,
  NcsUnit,
  TbAssignment,
  TbCurriculumItem,
  TbDepartment,
  TbRoom,
  TbSlot,
  TbTeacher,
  TbTerm,
} from '@/lib/timetable-builder/types';
import {
  deleteAssignmentAction,
  placeSlotsAction,
  removeSlotsAction,
  saveAssignmentAction,
  saveCoTeachingAssignmentAction,
  toggleSlotLockAction,
  updateDepartmentSubmissionAction,
} from '../phase2-actions';
import { ExceptionDraftSeed } from './exception-doc-modal';

interface CourseCard {
  key: string;
  assignments: TbAssignment[];
  curriculumItem: TbCurriculumItem | null;
  subjectName: string;
  shortName: string;
  classCode: string;
  departmentName: string;
  lessonType: string;
  teacherIds: string[];
  teacherNames: string;
  isCoTeaching: boolean;
  roomId: string | null;
  requiredSlots: number;
  placedSlots: number;
  maxConsecutive: number;
  electiveGroup: string;
  ncsUnits: NcsUnit[];
}

export function FixedPlacementStudio({
  term,
  departments,
  rooms,
  teachers,
  curriculumItems,
  assignments,
  slots,
  isAdmin,
  lockedDepartmentName,
  onSlotsChange,
  onOpenExceptionModal,
}: {
  term: TbTerm;
  departments: TbDepartment[];
  rooms: TbRoom[];
  teachers: TbTeacher[];
  curriculumItems: TbCurriculumItem[];
  assignments: TbAssignment[];
  slots: TbSlot[];
  isAdmin: boolean;
  lockedDepartmentName?: string;
  onSlotsChange?: (next: TbSlot[]) => void;
  onOpenExceptionModal: (seed: ExceptionDraftSeed) => void;
}) {
  const { toast } = useToast();
  const fixedDepts = useMemo(
    () => departments.filter((d) => d.category === 'specialized' || d.category === 'pe'),
    [departments]
  );

  const [selectedDeptState, setSelectedDeptName] = useState<string>(
    lockedDepartmentName || fixedDepts[0]?.name || '스마트전기과'
  );
  const selectedDeptName = lockedDepartmentName || selectedDeptState;
  const [boardView, setBoardView] = useState<'room' | 'teacher' | 'class'>('room');
  const [selectedCardKey, setSelectedCardKey] = useState<string | null>(null);
  const [blockLength, setBlockLength] = useState<number>(2);
  const [selectedRoomOverride, setSelectedRoomOverride] = useState<string>('auto');
  const [undoStack, setUndoStack] = useState<string[][]>([]);
  const [expandedNcsKey, setExpandedNcsKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 교사/코티칭 빠른 배정 모달 상태
  const [assignModalItem, setAssignModalItem] = useState<TbCurriculumItem | null>(null);
  const [assignClassCode, setAssignClassCode] = useState('');
  const [assignTeacherIds, setAssignTeacherIds] = useState<string[]>([]);
  const [assignRoomId, setAssignRoomId] = useState<string>('none');
  const [assignHours, setAssignHours] = useState<number>(3);

  // NCS 수정 상태
  const [ncsEditCard, setNcsEditCard] = useState<CourseCard | null>(null);
  const [ncsDraftName, setNcsDraftName] = useState('');
  const [ncsDraftCode, setNcsDraftCode] = useState('');

  // 단일 공유 셀 상세/충돌 인스펙터 상태 (수백 개 Popover 마운트 제거)
  const [inspectedCell, setInspectedCell] = useState<{
    type: 'slot' | 'conflict';
    cellSlots?: TbSlot[];
    conflicts?: ConflictItem[];
  } | null>(null);

  // 요일-교시 사전 인덱싱 (O(1) 조회)
  const slotsByTimeMap = useMemo(() => {
    const map = new Map<string, TbSlot[]>();
    slots.forEach((s) => {
      const k = `${s.day_of_week}-${s.period}`;
      const arr = map.get(k);
      if (arr) arr.push(s);
      else map.set(k, [s]);
    });
    return map;
  }, [slots]);

  const fixedBlockMap = useMemo(() => {
    const map = new Map<string, (typeof term.fixed_blocks)[number]>();
    term.fixed_blocks.forEach((fb) => {
      if (fb.period) {
        map.set(`${fb.day}-${fb.period}`, fb);
      }
      if (fb.periods) {
        fb.periods.forEach((p) => map.set(`${fb.day}-${p}`, fb));
      }
    });
    return map;
  }, [term.fixed_blocks]);

  const currentDept = fixedDepts.find((d) => d.name === selectedDeptName);
  const isDeptLocked =
    !isAdmin &&
    (currentDept?.submission_status === 'submitted' ||
      currentDept?.submission_status === 'locked');

  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const currMap = useMemo(() => new Map(curriculumItems.map((c) => [c.id, c])), [curriculumItems]);

  // 현재 학과의 수업 카드 목록 구성 (코티칭 그룹은 1개 카드로 통합)
  const courseCards = useMemo<CourseCard[]>(() => {
    const deptAssignments = assignments.filter((a) => a.department_name === selectedDeptName);
    const grouped = new Map<string, TbAssignment[]>();

    deptAssignments.forEach((a) => {
      const key = a.co_teaching_group_id ? `co:${a.co_teaching_group_id}` : `single:${a.id}`;
      const list = grouped.get(key) || [];
      list.push(a);
      grouped.set(key, list);
    });

    const cards: CourseCard[] = [];
    grouped.forEach((list, key) => {
      const first = list[0];
      const curr = first.curriculum_item_id ? currMap.get(first.curriculum_item_id) || null : null;
      const placedCount = slots.filter((s) => s.assignment_id === first.id).length;

      cards.push({
        key,
        assignments: list,
        curriculumItem: curr,
        subjectName: first.subject_name,
        shortName: first.short_name,
        classCode: first.class_code,
        departmentName: first.department_name,
        lessonType: first.lesson_type,
        teacherIds: list.map((a) => a.teacher_id),
        teacherNames: list.map((a) => teacherMap.get(a.teacher_id)?.name || '미정').join('·'),
        isCoTeaching: list.length > 1,
        roomId: first.room_id,
        requiredSlots: first.weekly_slots,
        placedSlots: placedCount,
        maxConsecutive: curr?.max_consecutive_hours ?? 4,
        electiveGroup: curr?.elective_group || '',
        ncsUnits: first.ncs_units || [],
      });
    });

    return cards;
  }, [assignments, selectedDeptName, currMap, slots, teacherMap]);

  const selectedCard = useMemo(
    () => courseCards.find((c) => c.key === selectedCardKey) || null,
    [courseCards, selectedCardKey]
  );

  // 선택된 카드가 바뀌면 남은 시수에 맞춰 기본 연강 길이 자동 세팅
  useEffect(() => {
    if (selectedCard) {
      const remaining = Math.max(1, selectedCard.requiredSlots - selectedCard.placedSlots);
      const maxAllow =
        selectedCard.lessonType === '이론'
          ? 1
          : selectedCard.lessonType === '이론+실습'
            ? 2
            : selectedCard.maxConsecutive;
      setBlockLength(Math.min(remaining, maxAllow));
      setSelectedRoomOverride(selectedCard.roomId || 'auto');
    }
  }, [selectedCardKey]);

  // Ctrl+Z 실행취소
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoStack]);

  const handleUndo = async () => {
    if (undoStack.length === 0 || busy) return;
    const lastIds = undoStack[undoStack.length - 1];
    const prevSlots = slots;
    setUndoStack((prev) => prev.slice(0, -1));
    onSlotsChange?.(slots.filter((s) => !lastIds.includes(s.id)));
    const res = await removeSlotsAction(lastIds);
    if (res.success) {
      toast({ title: '방금 배치한 수업을 되돌렸습니다.' });
    } else {
      onSlotsChange?.(prevSlots);
      setUndoStack((prev) => [...prev, lastIds]);
      toast({ title: '실행취소 실패', description: res.error, variant: 'destructive' });
    }
  };

  // 현재 학과의 미배정 교육과정 항목
  const deptCurriculum = useMemo(
    () => curriculumItems.filter((c) => c.department_name === selectedDeptName),
    [curriculumItems, selectedDeptName]
  );

  // 보드 행(Rows) 계산
  const boardRows = useMemo(() => {
    if (boardView === 'room') {
      const deptRooms = rooms.filter(
        (r) =>
          r.department_id === currentDept?.id ||
          r.is_shared ||
          (currentDept?.category === 'pe' && r.room_type === 'pe_space')
      );
      return deptRooms.map((r) => ({ id: r.id, label: r.name, sub: `수용 ${r.capacity}반`, room: r }));
    }
    if (boardView === 'teacher') {
      // 해당 학과 소속 교사 + 해당 학과 수업을 맡은 타과 지원 교사
      const involvedIds = new Set(courseCards.flatMap((c) => c.teacherIds));
      const list = teachers.filter(
        (t) => t.affiliation === selectedDeptName || involvedIds.has(t.id)
      );
      return list.map((t) => ({
        id: t.id,
        label: t.name,
        sub: t.affiliation !== selectedDeptName ? `${t.affiliation} 지원` : t.position_title || '',
        teacher: t,
      }));
    }
    // class view
    const classSet = new Set<string>();
    courseCards.forEach((c) => classSet.add(c.classCode));
    deptCurriculum.forEach((c) => c.target_classes.forEach((tc) => classSet.add(tc)));
    return Array.from(classSet)
      .sort()
      .map((cls) => ({ id: cls, label: cls, sub: '' }));
  }, [boardView, rooms, currentDept, courseCards, teachers, selectedDeptName, deptCurriculum]);

  const effectiveRoomId = useMemo(() => {
    if (!selectedCard) return null;
    if (selectedRoomOverride !== 'auto') {
      return selectedRoomOverride === 'none' ? null : selectedRoomOverride;
    }
    return selectedCard.roomId;
  }, [selectedCard, selectedRoomOverride]);

  const handleCellClick = async (rowId: string, day: DayKey, startPeriod: number) => {
    if (!selectedCard || isDeptLocked || busy) return;

    const dayConfig = term.period_config.find((d) => d.key === day);
    const maxPeriod = dayConfig?.periods || 6;
    const periods = Array.from({ length: blockLength }, (_, i) => startPeriod + i).filter(
      (p) => p <= maxPeriod
    );

    if (periods.length < blockLength) {
      toast({ title: `${day}요일은 ${maxPeriod}교시까지만 있습니다.`, variant: 'destructive' });
      return;
    }

    const roomIdToUse =
      boardView === 'room' ? rowId : effectiveRoomId;

    // 0ms 즉시 낙관적 배치
    const prevSlots = slots;
    const nowIso = new Date().toISOString();
    const optimisticSlots: TbSlot[] = [];
    for (const a of selectedCard.assignments) {
      for (const p of periods) {
        optimisticSlots.push({
          id: `temp-${Date.now()}-${a.id}-${p}`,
          term_id: term.id,
          day_of_week: day,
          period: p,
          assignment_id: a.id,
          teacher_id: a.teacher_id,
          department_name: a.department_name,
          class_code: a.class_code,
          subject_name: a.subject_name,
          short_name: a.short_name,
          lesson_type: a.lesson_type,
          room_id: roomIdToUse,
          co_teaching_group_id: a.co_teaching_group_id,
          elective_group: selectedCard.electiveGroup || '',
          is_locked: false,
          locked_by: null,
          updated_by: null,
          updated_at: nowIso,
        });
      }
    }
    const tempIds = new Set(optimisticSlots.map((s) => s.id));
    onSlotsChange?.([...prevSlots, ...optimisticSlots]);

    const res = await placeSlotsAction({
      termId: term.id,
      day,
      periods,
      assignmentIds: selectedCard.assignments.map((a) => a.id),
      roomId: roomIdToUse,
      electiveGroup: selectedCard.electiveGroup,
    });

    if (res.success && res.insertedSlots) {
      const inserted = res.insertedSlots as TbSlot[];
      setUndoStack((prev) => [...prev, inserted.map((s) => s.id)]);
      // 임시 ID를 실제 DB 슬롯으로 교체
      onSlotsChange?.([
        ...prevSlots.filter((s) => !tempIds.has(s.id)),
        ...inserted,
      ]);
      if (res.warnings && res.warnings.length > 0) {
        toast({
          title: '배치 완료 (주의사항 확인)',
          description: res.warnings[0].message,
        });
      }
    } else {
      onSlotsChange?.(prevSlots);
      toast({ title: '배치 불가', description: res.error, variant: 'destructive' });
    }
  };

  const handleDeleteSlot = async (slot: TbSlot) => {
    if (busy) return;
    // 같은 날, 같은 과목, 같은 학반의 연속 블록 또는 코티칭 그룹 찾기
    const relatedIds = slots
      .filter(
        (s) =>
          s.day_of_week === slot.day_of_week &&
          s.class_code === slot.class_code &&
          s.subject_name === slot.subject_name &&
          (slot.co_teaching_group_id
            ? s.co_teaching_group_id === slot.co_teaching_group_id
            : s.teacher_id === slot.teacher_id)
      )
      .map((s) => s.id);

    const idsToDelete = relatedIds.length > 0 ? relatedIds : [slot.id];
    const prevSlots = slots;
    onSlotsChange?.(slots.filter((s) => !idsToDelete.includes(s.id)));
    const res = await removeSlotsAction(idsToDelete);
    if (!res.success) {
      onSlotsChange?.(prevSlots);
      toast({ title: '삭제 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleSaveAssignModal = async () => {
    if (!assignModalItem || !assignClassCode || assignTeacherIds.length === 0) return;
    setBusy(true);
    const res = await saveCoTeachingAssignmentAction({
      termId: term.id,
      curriculumItemId: assignModalItem.id,
      departmentName: assignModalItem.department_name,
      classCode: assignClassCode,
      teacherIds: assignTeacherIds,
      subjectName: assignModalItem.subject_name,
      shortName: assignModalItem.short_name,
      lessonType: assignModalItem.lesson_type,
      weeklyHours: assignHours,
      weeklySlots: Math.round(assignHours),
      roomId: assignRoomId === 'none' ? null : assignRoomId,
      ncsUnits: assignModalItem.ncs_units,
    });
    setBusy(false);
    if (res.success) {
      toast({ title: '수업 카드가 생성되었습니다. 오른쪽 시간표에 클릭하여 배치하세요.' });
      setAssignModalItem(null);
    } else {
      toast({ title: '배정 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleAddNcsToCard = async () => {
    if (!ncsEditCard || !ncsDraftName.trim()) return;
    const updatedUnits = [...ncsEditCard.ncsUnits, { name: ncsDraftName.trim(), code: ncsDraftCode.trim() }];
    setBusy(true);
    for (const a of ncsEditCard.assignments) {
      await saveAssignmentAction({
        id: a.id,
        termId: term.id,
        curriculumItemId: a.curriculum_item_id,
        departmentName: a.department_name,
        classCode: a.class_code,
        teacherId: a.teacher_id,
        coTeachingGroupId: a.co_teaching_group_id,
        subjectName: a.subject_name,
        shortName: a.short_name,
        lessonType: a.lesson_type,
        weeklyHours: a.weekly_hours,
        weeklySlots: a.weekly_slots,
        roomId: a.room_id,
        ncsUnits: updatedUnits,
        notes: a.notes,
      });
    }
    setBusy(false);
    setNcsDraftName('');
    setNcsDraftCode('');
    setNcsEditCard(null);
    toast({ title: 'NCS 능력단위가 수정되었습니다.' });
  };

  return (
    <div className="space-y-3">
      {/* 상단 학과 선택 및 작업 컨트롤 바 */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border rounded-lg p-3">
        <div className="flex flex-wrap items-center gap-2">
          {lockedDepartmentName ? (
            <span className="font-bold text-base text-slate-900 px-2">
              {lockedDepartmentName}
            </span>
          ) : (
            <Select value={selectedDeptName} onValueChange={setSelectedDeptName}>
              <SelectTrigger className="w-48 font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {fixedDepts.map((d) => (
                  <SelectItem key={d.id} value={d.name}>
                    {d.name} {d.category === 'pe' ? '(체육고정)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {currentDept && (
            <Badge
              variant={currentDept.submission_status === 'draft' ? 'outline' : 'default'}
              className="text-xs"
            >
              {currentDept.submission_status === 'draft'
                ? '작성중'
                : currentDept.submission_status === 'submitted'
                  ? '제출완료(잠금)'
                  : '수업계 잠금'}
            </Badge>
          )}

          {currentDept?.head_teacher_name && (
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Phone className="w-3.5 h-3.5" />
              부장: {currentDept.head_teacher_name} ({currentDept.head_teacher_phone || '연락처 미등록'})
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleUndo}
            disabled={undoStack.length === 0 || busy}
          >
            <Undo2 className="w-4 h-4 mr-1" />실행취소 (Ctrl+Z)
          </Button>

          {currentDept && currentDept.submission_status === 'draft' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => updateDepartmentSubmissionAction(currentDept.id, 'submitted')}
            >
              <CheckCircle2 className="w-4 h-4 mr-1" />작성 완료(제출)
            </Button>
          )}
          {currentDept && currentDept.submission_status !== 'draft' && isAdmin && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => updateDepartmentSubmissionAction(currentDept.id, 'draft')}
            >
              <Unlock className="w-4 h-4 mr-1" />제출 잠금 해제
            </Button>
          )}
        </div>
      </div>

      {/* 좌우 2단 분할 스튜디오 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* 좌측 패널: 미배정 교육과정 + 수업 카드 목록 */}
        <div className="lg:col-span-4 space-y-3 bg-white border rounded-lg p-3 max-h-[75vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-800">1. 수업 배정 및 배치 카드</h3>
            <span className="text-[11px] text-slate-500">카드 클릭 → 우측 초록 칸 클릭</span>
          </div>

          {/* 교육과정에서 빠른 교사 연결 */}
          {deptCurriculum.length > 0 && (
            <div className="border rounded-md p-2.5 bg-slate-50 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700">
                교육과정 과목 → 교사(코티칭) 연결
              </div>
              <div className="flex flex-wrap gap-1.5">
                {deptCurriculum.map((ci) => (
                  <button
                    key={ci.id}
                    type="button"
                    disabled={isDeptLocked}
                    onClick={() => {
                      setAssignModalItem(ci);
                      setAssignClassCode(ci.target_classes[0] || '');
                      setAssignTeacherIds([]);
                      setAssignHours(Number(ci.weekly_hours));
                      setAssignRoomId(ci.default_room_id || 'none');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-white hover:bg-blue-50 text-xs text-slate-700"
                  >
                    <Plus className="w-3 h-3 text-blue-600" />
                    <span>
                      {ci.grade}학년 {ci.subject_name} ({ci.weekly_hours}h)
                    </span>
                    {ci.is_co_teaching && (
                      <Badge variant="secondary" className="text-[10px] px-1 py-0">
                        코티칭
                      </Badge>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 생성된 수업 카드 목록 */}
          <div className="space-y-2">
            {courseCards.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-8 border rounded border-dashed">
                위 교육과정 과목을 눌러 담당교사를 연결해 주세요.
              </div>
            ) : (
              courseCards.map((card) => {
                const isSelected = card.key === selectedCardKey;
                const isDone = card.placedSlots >= card.requiredSlots;
                const room = card.roomId ? roomMap.get(card.roomId) : undefined;
                const isExpanded = expandedNcsKey === card.key;

                return (
                  <div
                    key={card.key}
                    onClick={() => setSelectedCardKey(isSelected ? null : card.key)}
                    className={`rounded-lg border p-2.5 cursor-pointer transition space-y-1.5 ${
                      isSelected
                        ? 'ring-2 ring-blue-500 border-blue-500 bg-blue-50/40'
                        : isDone
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : 'bg-white hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm text-slate-900">
                            {card.subjectName}
                          </span>
                          <Badge variant="outline" className="text-[11px]">
                            {card.classCode}
                          </Badge>
                          {card.isCoTeaching && (
                            <Badge className="bg-purple-600 text-[10px]">
                              <Users className="w-3 h-3 mr-0.5" />코티칭
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          담당: <strong>{card.teacherNames}</strong> · {card.lessonType}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <Badge variant={isDone ? 'default' : 'secondary'} className="font-mono text-xs">
                          {card.placedSlots}/{card.requiredSlots}h
                        </Badge>
                        {!isDeptLocked && (
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              for (const a of card.assignments) {
                                await deleteAssignmentAction(a.id);
                              }
                            }}
                            className="p-1 text-slate-400 hover:text-rose-500"
                            title="배정 삭제"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {room && (
                          <span
                            className="px-1.5 py-0.5 rounded border font-medium"
                            style={{
                              backgroundColor: room.color_bg,
                              color: room.color_text,
                              borderColor: room.color_border,
                            }}
                          >
                            {room.name}
                          </span>
                        )}
                        <span className="text-slate-500">
                          {card.maxConsecutive > 4
                            ? `수업계 승인: 최대 ${card.maxConsecutive}연강`
                            : `최대 ${card.maxConsecutive}연강`}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedNcsKey(isExpanded ? null : card.key);
                          }}
                          className="inline-flex items-center text-slate-500 hover:text-slate-800"
                        >
                          NCS {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                        {card.requiredSlots >= 5 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenExceptionModal({
                                termId: term.id,
                                curriculumItem: card.curriculumItem,
                                departmentName: card.departmentName,
                                teacherIds: card.teacherIds,
                                teacherNames: card.teacherNames,
                                subjectName: card.subjectName,
                                targetClasses: card.classCode,
                                weeklyHours: card.requiredSlots,
                                ncsUnits: card.ncsUnits,
                              });
                            }}
                            className="inline-flex items-center gap-0.5 text-blue-600 hover:underline font-medium"
                          >
                            <FileText className="w-3 h-3" />연강사유서
                          </button>
                        )}
                      </div>
                    </div>

                    {/* NCS 능력단위 확인 및 수정 */}
                    {isExpanded && (
                      <div
                        className="mt-1 pt-1.5 border-t text-[11px] text-slate-600 space-y-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {card.ncsUnits.length === 0 ? (
                          <div className="text-slate-400">등록된 NCS 능력단위가 없습니다.</div>
                        ) : (
                          card.ncsUnits.map((u, idx) => (
                            <div key={idx}>
                              • {u.name} <span className="font-mono text-slate-400">({u.code})</span>
                            </div>
                          ))
                        )}
                        <button
                          type="button"
                          onClick={() => setNcsEditCard(card)}
                          className="text-blue-600 hover:underline font-medium"
                        >
                          + NCS 능력단위 추가/수정
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 우측 메인 보드: 실습실별 / 교사별 / 학반별 시간표 그리드 */}
        <div className="lg:col-span-8 space-y-3 bg-white border rounded-lg p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
              <Button
                size="sm"
                variant={boardView === 'room' ? 'default' : 'ghost'}
                onClick={() => setBoardView('room')}
              >
                실습실별 보기
              </Button>
              <Button
                size="sm"
                variant={boardView === 'teacher' ? 'default' : 'ghost'}
                onClick={() => setBoardView('teacher')}
              >
                교사별 보기
              </Button>
              <Button
                size="sm"
                variant={boardView === 'class' ? 'default' : 'ghost'}
                onClick={() => setBoardView('class')}
              >
                학반별 보기
              </Button>
            </div>

            {selectedCard && (
              <div className="flex flex-wrap items-center gap-2 text-xs bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md">
                <span className="font-semibold text-blue-900">
                  배치 선택됨: {selectedCard.subjectName} ({selectedCard.classCode})
                </span>
                <Select value={String(blockLength)} onValueChange={(v) => setBlockLength(Number(v))}>
                  <SelectTrigger className="h-7 w-24 bg-white text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: selectedCard.maxConsecutive }, (_, i) => i + 1).map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}시간 연강
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {boardView !== 'room' && (
                  <Select value={selectedRoomOverride} onValueChange={setSelectedRoomOverride}>
                    <SelectTrigger className="h-7 w-36 bg-white text-xs">
                      <SelectValue placeholder="실습실 선택" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">기본 실습실 사용</SelectItem>
                      <SelectItem value="none">실습실 없음(교실)</SelectItem>
                      {rooms.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}
          </div>

          {/* 시간표 매트릭스 */}
          <div className="overflow-x-auto border rounded-md">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border p-2 min-w-[120px] sticky left-0 bg-slate-100 z-10">
                    {boardView === 'room' ? '실습실/공간' : boardView === 'teacher' ? '교사' : '학반'}
                  </th>
                  {term.period_config.map((day) => (
                    <th key={day.key} colSpan={day.periods} className="border p-1.5 text-center font-bold">
                      {day.key}요일
                    </th>
                  ))}
                </tr>
                <tr className="bg-slate-50 text-slate-500">
                  <th className="border p-1 sticky left-0 bg-slate-50 z-10">교시</th>
                  {term.period_config.flatMap((day) =>
                    Array.from({ length: day.periods }, (_, i) => i + 1).map((p) => (
                      <th key={`${day.key}-${p}`} className="border p-1 w-12 text-center font-mono">
                        {p}
                      </th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody>
                {boardRows.length === 0 ? (
                  <tr>
                    <td colSpan={33} className="py-10 text-center text-slate-400">
                      표시할 {boardView === 'room' ? '실습실' : boardView === 'teacher' ? '교사' : '학반'}이 없습니다. Phase 1에서 먼저 등록해 주세요.
                    </td>
                  </tr>
                ) : (
                  boardRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/50">
                      <td className="border p-2 font-semibold text-slate-800 sticky left-0 bg-white z-10">
                        <div>{row.label}</div>
                        {row.sub && <div className="text-[10px] text-slate-400 font-normal">{row.sub}</div>}
                      </td>

                      {term.period_config.flatMap((day) =>
                        Array.from({ length: day.periods }, (_, i) => i + 1).map((p) => {
                          const timeKey = `${day.key}-${p}`;
                          const timeSlots = slotsByTimeMap.get(timeKey) || [];
                          const cellSlots = timeSlots.filter((s) => {
                            if (boardView === 'room') return s.room_id === row.id;
                            if (boardView === 'teacher') return s.teacher_id === row.id;
                            return s.class_code === row.id;
                          });

                          const primarySlot = cellSlots[0];
                          const slotRoom = primarySlot?.room_id ? roomMap.get(primarySlot.room_id) : undefined;
                          const fixedBlock = fixedBlockMap.get(timeKey);

                          // 스마트 하이라이트 (선택된 카드가 있고 빈 칸일 때)
                          let conflicts: ConflictItem[] = [];
                          let canPlace = false;
                          if (selectedCard && !primarySlot) {
                            conflicts = evaluatePlacementConflicts(
                              {
                                day: day.key,
                                periods: [p],
                                teacherIds: selectedCard.teacherIds,
                                classCode: selectedCard.classCode,
                                subjectName: selectedCard.subjectName,
                                lessonType: selectedCard.lessonType,
                                roomId: boardView === 'room' ? row.id : effectiveRoomId,
                                coTeachingGroupId:
                                  selectedCard.assignments[0]?.co_teaching_group_id || null,
                                electiveGroup: selectedCard.electiveGroup,
                                maxConsecutiveHours: selectedCard.maxConsecutive,
                              },
                              {
                                slots,
                                teachers,
                                departments,
                                rooms,
                                fixedBlocks: term.fixed_blocks,
                              }
                            );
                            canPlace = !conflicts.some((c) => c.severity === 'error');
                          }

                          const blockingConflicts = conflicts.filter((c) => c.severity === 'error');

                          return (
                            <td
                              key={`${row.id}-${day.key}-${p}`}
                              className={`border p-0.5 h-12 align-middle text-center relative transition ${
                                selectedCard && !primarySlot
                                  ? canPlace
                                    ? 'bg-emerald-50/80 hover:bg-emerald-100 cursor-pointer ring-inset ring-1 ring-emerald-300'
                                    : 'bg-rose-50/60'
                                  : ''
                              }`}
                              onClick={() => {
                                if (!primarySlot && canPlace) {
                                  handleCellClick(row.id, day.key, p);
                                }
                              }}
                            >
                              {primarySlot ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectedCell({ type: 'slot', cellSlots });
                                  }}
                                  className="w-full h-full rounded px-1 py-0.5 text-[10px] leading-tight font-semibold border flex flex-col items-center justify-center relative"
                                  style={
                                    slotRoom
                                      ? {
                                          backgroundColor: slotRoom.color_bg,
                                          color: slotRoom.color_text,
                                          borderColor: slotRoom.color_border,
                                        }
                                      : {
                                          backgroundColor: '#F1F5F9',
                                          color: '#334155',
                                          borderColor: '#CBD5E1',
                                        }
                                  }
                                >
                                  {primarySlot.is_locked && (
                                    <Lock className="w-2.5 h-2.5 absolute top-0.5 right-0.5 opacity-70" />
                                  )}
                                  <span className="truncate max-w-[44px]">{primarySlot.short_name}</span>
                                  <span className="text-[9px] opacity-80 truncate max-w-[44px]">
                                    {primarySlot.class_code}
                                  </span>
                                </button>
                              ) : blockingConflicts.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setInspectedCell({ type: 'conflict', conflicts: blockingConflicts });
                                  }}
                                  className="w-full h-full flex items-center justify-center text-rose-500 hover:text-rose-700"
                                  title={blockingConflicts[0].message}
                                >
                                  <AlertCircle className="w-3.5 h-3.5" />
                                </button>
                              ) : fixedBlock ? (
                                <span className="text-[9px] text-slate-400">{fixedBlock.label.slice(0, 3)}</span>
                              ) : null}
                            </td>
                          );
                        })
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 교사/코티칭 빠른 연결 모달 */}
      <Dialog open={Boolean(assignModalItem)} onOpenChange={(v) => !v && setAssignModalItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>담당교사 및 기본 실습실 연결</DialogTitle>
          </DialogHeader>
          {assignModalItem && (
            <div className="space-y-3 text-sm">
              <div className="font-semibold text-slate-800">
                {assignModalItem.subject_name} ({assignModalItem.lesson_type})
              </div>
              <div>
                <label className="text-xs text-slate-600">대상 학반</label>
                <Select value={assignClassCode} onValueChange={setAssignClassCode}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {assignModalItem.target_classes.map((tc) => (
                      <SelectItem key={tc} value={tc}>
                        {tc}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-slate-600">주당 시수</label>
                <Input
                  type="number"
                  step="0.5"
                  value={assignHours}
                  onChange={(e) => setAssignHours(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="text-xs text-slate-600">기본 실습실</label>
                <Select value={assignRoomId} onValueChange={setAssignRoomId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">미지정(교실)</SelectItem>
                    {rooms.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-slate-600 block mb-1">
                  담당교사 선택 (2명 이상 체크 시 자동 코티칭)
                </label>
                <div className="border rounded-md max-h-44 overflow-y-auto p-2 space-y-1">
                  {teachers.map((t) => {
                    const checked = assignTeacherIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className="flex items-center gap-2 text-xs py-1 px-1.5 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAssignTeacherIds((prev) => [...prev, t.id]);
                            } else {
                              setAssignTeacherIds((prev) => prev.filter((id) => id !== t.id));
                            }
                          }}
                        />
                        <span className="font-medium">{t.name}</span>
                        <span className="text-slate-400">({t.affiliation})</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <Button onClick={handleSaveAssignModal} disabled={busy} className="w-full">
                수업 카드 생성
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 단일 공유 셀 상세 / 충돌 안내 모달 */}
      <Dialog open={Boolean(inspectedCell)} onOpenChange={(v) => !v && setInspectedCell(null)}>
        <DialogContent className="max-w-sm">
          {inspectedCell?.type === 'slot' && inspectedCell.cellSlots && inspectedCell.cellSlots[0] && (
            (() => {
              const cellSlots = inspectedCell.cellSlots!;
              const primarySlot = cellSlots[0];
              const slotRoom = primarySlot.room_id ? roomMap.get(primarySlot.room_id) : undefined;
              const isOtherDept = primarySlot.department_name !== selectedDeptName;
              return (
                <>
                  <DialogHeader>
                    <DialogTitle>{primarySlot.subject_name}</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-2 text-xs text-slate-600">
                    <div>시간: {primarySlot.day_of_week}요일 {primarySlot.period}교시</div>
                    <div>학과: {primarySlot.department_name}</div>
                    <div>학반: {primarySlot.class_code}</div>
                    <div>담당: {cellSlots.map((cs) => teacherMap.get(cs.teacher_id)?.name).join('·')}</div>
                    {slotRoom && <div>공간: {slotRoom.name}</div>}
                    <div className="flex items-center gap-2 pt-2">
                      {!isOtherDept && !isDeptLocked && (
                        <Button
                          size="sm"
                          variant="destructive"
                          className="flex-1"
                          onClick={async () => {
                            await handleDeleteSlot(primarySlot);
                            setInspectedCell(null);
                          }}
                        >
                          삭제
                        </Button>
                      )}
                      {isAdmin && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={async () => {
                            await toggleSlotLockAction(
                              cellSlots.map((cs) => cs.id),
                              !primarySlot.is_locked
                            );
                            setInspectedCell(null);
                          }}
                        >
                          {primarySlot.is_locked ? '잠금해제' : '수업계고정'}
                        </Button>
                      )}
                    </div>
                  </div>
                </>
              );
            })()
          )}
          {inspectedCell?.type === 'conflict' && inspectedCell.conflicts && (
            <>
              <DialogHeader>
                <DialogTitle className="text-rose-700 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" />배치 충돌 안내
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-2 text-xs">
                {inspectedCell.conflicts.map((c, idx) => (
                  <div key={idx} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0">
                    <p className="text-slate-700">{c.message}</p>
                    {(c.ownerDept || c.ownerPhone) && (
                      <div className="bg-slate-50 p-2 rounded text-[11px] text-slate-600">
                        선점: <strong>{c.ownerDept}</strong> ({c.ownerTeacher})
                        {c.ownerPhone && (
                          <div className="flex items-center gap-1 text-blue-700 mt-0.5">
                            <Phone className="w-3 h-3" />협의 연락처: {c.ownerPhone}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* NCS 능력단위 추가/수정 모달 */}
      <Dialog open={Boolean(ncsEditCard)} onOpenChange={(v) => !v && setNcsEditCard(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>NCS 능력단위 추가</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <Input
              placeholder="능력단위명 (세분류)"
              value={ncsDraftName}
              onChange={(e) => setNcsDraftName(e.target.value)}
            />
            <Input
              placeholder="능력단위코드 (예: 1901070115_16v3)"
              value={ncsDraftCode}
              onChange={(e) => setNcsDraftCode(e.target.value)}
            />
            <Button onClick={handleAddNcsToCard} disabled={busy} className="w-full">
              저장
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
