'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  MoreHorizontal,
  Plus,
  Minus,
  Undo2,
  Unlock,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  DEFAULT_TERM_RULES,
  evaluatePlacementConflicts,
  getPlacementStatus,
} from '@/lib/timetable-builder/conflict-guard';
import { extractGradeFromClassCode } from '@/lib/timetable-builder/constants';
import {
  ConflictItem,
  DayKey,
  TbAssignment,
  TbClass,
  TbCurriculumItem,
  TbDepartment,
  TbExceptionDoc,
  TbRoom,
  TbSlot,
  TbTeacher,
  TbTerm,
} from '@/lib/timetable-builder/types';

interface V2SpecializedStudioProps {
  term: TbTerm;
  department: TbDepartment;
  allDepartments: TbDepartment[];
  rooms: TbRoom[];
  teachers: TbTeacher[];
  classes: TbClass[];
  curriculumItems: TbCurriculumItem[];
  assignments: TbAssignment[];
  slots: TbSlot[];
  isAdmin: boolean;
  onAssignmentsChange: (next: TbAssignment[]) => void;
  onSlotsChange: (next: TbSlot[]) => void;
  onTeachersChange: (next: TbTeacher[]) => void;
  onOpenRoomModal: () => void;
  onToggleSubmit: (deptId: string) => void;
  onAddExceptionDoc: (doc: TbExceptionDoc) => void;
}

interface ChipItem {
  key: string;
  curriculumItem: TbCurriculumItem;
  classCode: string;
  assignment: TbAssignment | null;
  coAssignments?: TbAssignment[];
  coTeachingGroupId?: string | null;
  teacherId: string;
  teacherIds?: string[];
  teacherName: string;
  roomId: string | null;
  weeklyHours: number;
  placedHours: number;
  remainingHours: number;
}

export function V2SpecializedStudio({
  term,
  department,
  allDepartments,
  rooms,
  teachers,
  classes,
  curriculumItems,
  assignments,
  slots,
  isAdmin,
  onAssignmentsChange,
  onSlotsChange,
  onTeachersChange,
  onOpenRoomModal,
  onToggleSubmit,
  onAddExceptionDoc,
}: V2SpecializedStudioProps) {
  const { toast } = useToast();
  const isLocked = !isAdmin && (department.submission_status === 'submitted' || department.submission_status === 'locked');
  const rules = { ...DEFAULT_TERM_RULES, ...(term.rules || {}) };

  const [subTab, setSubTab] = useState<'assign' | 'board'>('board');
  const [leftTab, setLeftTab] = useState<'chips' | 'credits'>('chips');
  const [chipFilterMode, setChipFilterMode] = useState<'unplaced' | 'all'>('unplaced');
  const [chipGradeFilter, setChipGradeFilter] = useState<number | 'all'>('all');
  const [chipTeacherFilter, setChipTeacherFilter] = useState<string>('all');

  const [boardView, setBoardView] = useState<'room' | 'teacher' | 'class'>('teacher');
  const [selectedChipKey, setSelectedChipKey] = useState<string | null>(null);
  const [dragChipKey, setDragChipKey] = useState<string | null>(null);
  const [selectedSpan, setSelectedSpan] = useState<number>(2);
  const [hoverCell, setHoverCell] = useState<{ rowId: string; day: DayKey; period: number } | null>(null);
  const [undoStack, setUndoStack] = useState<TbSlot[][]>([]);

  // Split Peek 나란히 보기 패널
  const [peekTarget, setPeekTarget] = useState<{ type: 'teacher' | 'class'; id: string } | null>(null);

  // 탭1 일괄 지정
  const [checkedAssignKeys, setCheckedAssignKeys] = useState<Set<string>>(new Set());
  const [bulkTeacherId, setBulkTeacherId] = useState<string>('');

  // 더보기(...) / 충돌 상세 / 예외 사유서 모달
  const [moreChipKey, setMoreChipKey] = useState<string | null>(null);
  const [inspectedConflict, setInspectedConflict] = useState<{
    day: DayKey;
    period: number;
    conflicts: ConflictItem[];
  } | null>(null);
  const [exceptionTarget, setExceptionTarget] = useState<ChipItem | null>(null);
  const [exceptionReason, setExceptionReason] = useState('국가기술자격 실기 대비 연속 실습');

  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const deptTeachers = useMemo(
    () => teachers.filter((t) => t.affiliation === department.name),
    [teachers, department.name]
  );
  const selectableTeachers = useMemo(() => {
    if (!isAdmin) return deptTeachers;
    const others = teachers.filter((t) => t.affiliation !== department.name);
    return [...deptTeachers, ...others];
  }, [isAdmin, deptTeachers, teachers, department.name]);

  const deptRooms = useMemo(
    () =>
      rooms.filter(
        (r) =>
          r.department_id === department.id ||
          r.is_shared ||
          r.department_id === null ||
          (department.category === 'pe' && r.room_type === 'pe_space')
      ),
    [rooms, department.id, department.category]
  );
  const selectableRooms = isAdmin ? rooms : deptRooms;

  const deptItems = useMemo(
    () =>
      curriculumItems.filter(
        (ci) => ci.department_name === department.name && ci.lesson_type !== '고정블록'
      ),
    [curriculumItems, department.name]
  );

  // 반별 칩/배정 목록 생성
  const allChips: ChipItem[] = useMemo(() => {
    const list: ChipItem[] = [];
    for (const ci of deptItems) {
      for (const cls of ci.target_classes) {
        const asgs = assignments.filter(
          (a) => a.curriculum_item_id === ci.id && a.class_code === cls
        );
        if (asgs.length === 0) {
          const placed = slots.filter(
            (s) => s.department_name === department.name && s.class_code === cls && s.subject_name === ci.subject_name
          ).length;
          list.push({
            key: `${ci.id}::${cls}::0`,
            curriculumItem: ci,
            classCode: cls,
            assignment: null,
            teacherId: '',
            teacherName: '미지정',
            roomId: ci.default_room_id,
            weeklyHours: ci.weekly_hours,
            placedHours: placed,
            remainingHours: Math.max(0, ci.weekly_hours - placed),
          });
        } else {
          asgs.forEach((a, idx) => {
            const placed = slots.filter((s) => s.assignment_id === a.id).length;
            const t = teacherMap.get(a.teacher_id);
            list.push({
              key: `${ci.id}::${cls}::${a.id}::${idx}`,
              curriculumItem: ci,
              classCode: cls,
              assignment: a,
              teacherId: a.teacher_id,
              teacherName: t?.name || '미지정',
              roomId: a.room_id ?? ci.default_room_id,
              weeklyHours: a.weekly_hours,
              placedHours: placed,
              remainingHours: Math.max(0, a.weekly_hours - placed),
            });
          });
        }
      }
    }
    return list;
  }, [deptItems, assignments, slots, department.name, teacherMap]);

  // 탭 ② 좌측 칩: 같은 co_teaching_group_id를 가진 배정은 1개의 코티칭 통합 칩으로 묶음
  const boardChips: ChipItem[] = useMemo(() => {
    const out: ChipItem[] = [];
    const seenCoGroups = new Set<string>();
    for (const chip of allChips) {
      const coId = chip.assignment?.co_teaching_group_id;
      if (coId) {
        if (seenCoGroups.has(coId)) continue;
        seenCoGroups.add(coId);
        const groupAsgs = assignments.filter((a) => a.co_teaching_group_id === coId);
        const tIds = groupAsgs.map((a) => a.teacher_id).filter(Boolean);
        const tNames = tIds.map((id) => teacherMap.get(id)?.name || '미지정').join(' + ');
        const placed = slots.filter((s) => s.assignment_id === groupAsgs[0]?.id).length;
        const hrs = groupAsgs[0]?.weekly_hours || chip.weeklyHours;
        out.push({
          ...chip,
          key: `co::${coId}`,
          coAssignments: groupAsgs,
          coTeachingGroupId: coId,
          teacherIds: tIds,
          teacherName: `${tNames} (코티칭)`,
          weeklyHours: hrs,
          placedHours: placed,
          remainingHours: Math.max(0, hrs - placed),
        });
      } else {
        out.push({
          ...chip,
          teacherIds: chip.teacherId ? [chip.teacherId] : [],
        });
      }
    }
    return out;
  }, [allChips, assignments, slots, teacherMap]);

  const activeChip = useMemo(
    () => boardChips.find((c) => c.key === (dragChipKey || selectedChipKey)) || null,
    [boardChips, dragChipKey, selectedChipKey]
  );

  // 스마트 기본 연강 단위 + 키보드 1~7 단축키
  useEffect(() => {
    if (!activeChip) return;
    if (activeChip.curriculumItem.lesson_type === '이론' && rules.theoryConsecutiveRule === 'block') {
      setSelectedSpan(1);
      return;
    }
    const rem = activeChip.remainingHours;
    if (rem <= 1) setSelectedSpan(1);
    else if (rem === 2 || rem === 4) setSelectedSpan(2);
    else setSelectedSpan(Math.min(3, rules.maxConsecutiveHours, rem));
  }, [
    activeChip?.key,
    activeChip?.remainingHours,
    activeChip?.curriculumItem.lesson_type,
    rules.maxConsecutiveHours,
    rules.theoryConsecutiveRule,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (undoStack.length > 0 && !isLocked) {
          e.preventDefault();
          const prev = undoStack[undoStack.length - 1];
          setUndoStack((s) => s.slice(0, -1));
          onSlotsChange(prev);
          toast({ title: '방금 작업을 실행취소했습니다.' });
        }
        return;
      }
      if (subTab === 'board' && activeChip && /^[1-7]$/.test(e.key)) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        const n = Number(e.key);
        if (n <= rules.maxConsecutiveHours && n <= Math.max(1, activeChip.remainingHours)) {
          setSelectedSpan(n);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoStack, isLocked, subTab, activeChip, rules.maxConsecutiveHours, onSlotsChange, toast]);

  // 우리 과 교사 시수표 집계
  const teacherCredits = useMemo(() => {
    const homeroomCredit = term.role_credits['담임'] ?? 1.5;
    const clubDefault = term.role_credits['동아리'] ?? 0.5;
    return deptTeachers.map((t) => {
      const assignedH = assignments
        .filter((a) => a.teacher_id === t.id)
        .reduce((sum, a) => sum + a.weekly_hours, 0);
      const hr = t.homeroom_class ? homeroomCredit : 0;
      const club = t.club_credit > 0 ? clubDefault : 0;
      const total = assignedH + hr + club;
      const limit = t.base_credit_limit ?? (t.position_title ? term.role_credits[t.position_title] ?? 18 : 18);
      return { teacher: t, assignedH, total, limit, diff: total - limit };
    });
  }, [deptTeachers, assignments, term.role_credits]);

  // 우리 과 진행률 (이론 과목은 교사 배정만 되어도 완료로 간주 가능)
  const progressStats = useMemo(() => {
    const total = allChips.reduce((s, c) => s + c.weeklyHours, 0);
    const done = allChips.reduce((s, c) => {
      if (c.curriculumItem.lesson_type === '이론') {
        return s + (c.teacherId ? c.weeklyHours : c.placedHours);
      }
      return s + Math.min(c.weeklyHours, c.placedHours);
    }, 0);
    return { total, done, pct: total > 0 ? Math.round((done / total) * 100) : 0 };
  }, [allChips]);

  // 필터된 칩 목록 (완료 칩은 자동으로 아래로 이동)
  const filteredChips = useMemo(() => {
    return boardChips
      .filter((c) => {
        if (chipFilterMode === 'unplaced' && c.remainingHours === 0) return false;
        if (chipGradeFilter !== 'all' && extractGradeFromClassCode(c.classCode) !== chipGradeFilter) return false;
        if (
          chipTeacherFilter !== 'all' &&
          c.teacherId !== chipTeacherFilter &&
          !(c.teacherIds || []).includes(chipTeacherFilter)
        )
          return false;
        return true;
      })
      .sort((a, b) => {
        if (a.remainingHours === 0 && b.remainingHours > 0) return 1;
        if (a.remainingHours > 0 && b.remainingHours === 0) return -1;
        return a.classCode.localeCompare(b.classCode, 'ko');
      });
  }, [boardChips, chipFilterMode, chipGradeFilter, chipTeacherFilter]);

  // 보드 행 목록
  const boardRows = useMemo(() => {
    if (boardView === 'room') {
      const deptRooms = rooms.filter(
        (r) =>
          r.department_id === department.id ||
          r.is_shared ||
          r.department_id === null ||
          (department.category === 'pe' && r.room_type === 'pe_space')
      );
      return [
        ...deptRooms.map((r) => ({ id: r.id, label: r.name, sub: `수용 ${r.capacity}반`, room: r })),
        { id: '__GENERAL_ROOM__', label: '일반 교실', sub: '실습실 미사용(이론)', room: undefined },
      ];
    }
    if (boardView === 'teacher') {
      return deptTeachers.map((t) => ({
        id: t.id,
        label: t.name,
        sub: t.homeroom_class ? `담임 ${t.homeroom_class}` : t.position_title || '교과',
        room: undefined,
      }));
    }
    const deptClasses = classes.filter(
      (c) =>
        c.department_name === department.name ||
        allChips.some((ch) => ch.classCode === c.class_code)
    );
    return deptClasses.map((c) => ({
      id: c.class_code,
      label: c.class_code,
      sub: `${c.grade}학년`,
      room: undefined,
    }));
  }, [boardView, rooms, department, deptTeachers, classes, allChips]);

  // O(1) 슬롯 조회 맵
  const slotsByTimeMap = useMemo(() => {
    const map = new Map<string, TbSlot[]>();
    for (const s of slots) {
      const k = `${s.day_of_week}-${s.period}`;
      const arr = map.get(k) || [];
      arr.push(s);
      map.set(k, arr);
    }
    return map;
  }, [slots]);

  // 교사 배정 함수 (탭 1, 2 공용)
  const assignTeacherToChip = (chip: ChipItem, teacherId: string, applyAllClassesForSubject = false) => {
    if (isLocked) return;
    let next = [...assignments];
    const targets = applyAllClassesForSubject
      ? allChips.filter((c) => c.curriculumItem.id === chip.curriculumItem.id)
      : [chip];

    for (const target of targets) {
      if (target.assignment) {
        if (!teacherId || teacherId === 'none') {
          next = next.filter((a) => a.id !== target.assignment!.id);
        } else {
          next = next.map((a) => (a.id === target.assignment!.id ? { ...a, teacher_id: teacherId } : a));
        }
      } else if (teacherId && teacherId !== 'none') {
        next.push({
          id: `asg-${Date.now()}-${target.classCode}-${Math.random().toString(36).slice(2, 5)}`,
          term_id: term.id,
          curriculum_item_id: target.curriculumItem.id,
          department_name: department.name,
          class_code: target.classCode,
          teacher_id: teacherId,
          co_teaching_group_id: null,
          subject_name: target.curriculumItem.subject_name,
          short_name: target.curriculumItem.short_name,
          lesson_type: target.curriculumItem.lesson_type,
          weekly_hours: target.curriculumItem.weekly_hours,
          weekly_slots: target.curriculumItem.weekly_slots,
          room_id: target.roomId,
          ncs_units: target.curriculumItem.ncs_units,
          notes: '',
        });
      }
    }
    onAssignmentsChange(next);
    if (applyAllClassesForSubject) {
      toast({ title: `'${chip.curriculumItem.subject_name}' 전체 반에 일괄 적용했습니다.` });
    }
  };

  // 학과부장: 1과목 시수 쪼개기 (2개, 3개, 4개... 다수 교사 분담) & 다시 합치기
  const handleSplitAssignment = (chip: ChipItem) => {
    if (isLocked) return;
    const existing = assignments.filter(
      (a) => a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode
    );
    if (existing.length <= 1) {
      if (chip.weeklyHours < 2) {
        toast({ title: '2시간 이상 과목만 시수를 쪼갤 수 있습니다.', variant: 'destructive' });
        return;
      }
      const firstTeacherId = existing[0]?.teacher_id || selectableTeachers[0]?.id || '';
      const secondTeacherId = selectableTeachers.find((t) => t.id !== firstTeacherId)?.id || firstTeacherId;
      if (!firstTeacherId) {
        toast({ title: '배정 가능한 교사가 없습니다.', variant: 'destructive' });
        return;
      }
      const half = Math.floor(chip.weeklyHours / 2);
      const rest = chip.weeklyHours - half;
      const filtered = assignments.filter(
        (a) => !(a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode)
      );
      onAssignmentsChange([
        ...filtered,
        {
          id: `asg-sp1-${Date.now()}`,
          term_id: term.id,
          curriculum_item_id: chip.curriculumItem.id,
          department_name: department.name,
          class_code: chip.classCode,
          teacher_id: firstTeacherId,
          co_teaching_group_id: null,
          subject_name: chip.curriculumItem.subject_name,
          short_name: chip.curriculumItem.short_name,
          lesson_type: chip.curriculumItem.lesson_type,
          weekly_hours: half,
          weekly_slots: half,
          room_id: chip.roomId,
          ncs_units: chip.curriculumItem.ncs_units,
          notes: '교사분담',
        },
        {
          id: `asg-sp2-${Date.now()}`,
          term_id: term.id,
          curriculum_item_id: chip.curriculumItem.id,
          department_name: department.name,
          class_code: chip.classCode,
          teacher_id: secondTeacherId,
          co_teaching_group_id: null,
          subject_name: chip.curriculumItem.subject_name,
          short_name: chip.curriculumItem.short_name,
          lesson_type: chip.curriculumItem.lesson_type,
          weekly_hours: rest,
          weekly_slots: rest,
          room_id: chip.roomId,
          ncs_units: chip.curriculumItem.ncs_units,
          notes: '교사분담',
        },
      ]);
      toast({ title: `${chip.classCode} ${chip.curriculumItem.subject_name} 시수를 ${half}h / ${rest}h로 쪼개었습니다.` });
      return;
    }

    // 이미 2개 이상으로 쪼개진 상태에서 추가 분할 (3개, 4개...)
    const donor =
      (chip.assignment && chip.assignment.weekly_hours >= 2 ? chip.assignment : null) ||
      [...existing].sort((a, b) => b.weekly_hours - a.weekly_hours).find((a) => a.weekly_hours >= 2);
    if (!donor) {
      toast({ title: '더 이상 쪼갤 수 있는 시수(2h 이상)가 없습니다.', variant: 'destructive' });
      return;
    }
    const giveHours = donor.weekly_hours >= 4 ? Math.floor(donor.weekly_hours / 2) : 1;
    const keepHours = donor.weekly_hours - giveHours;
    const usedTeacherIds = new Set(existing.map((a) => a.teacher_id));
    const nextTeacherId =
      selectableTeachers.find((t) => !usedTeacherIds.has(t.id))?.id || donor.teacher_id;

    onAssignmentsChange([
      ...assignments.map((a) =>
        a.id === donor.id ? { ...a, weekly_hours: keepHours, weekly_slots: keepHours } : a
      ),
      {
        ...donor,
        id: `asg-sp-${Date.now()}-${existing.length + 1}`,
        teacher_id: nextTeacherId,
        weekly_hours: giveHours,
        weekly_slots: giveHours,
        notes: '교사분담',
      },
    ]);
    toast({ title: `${chip.classCode} ${chip.curriculumItem.subject_name} 분담이 ${existing.length + 1}개로 추가되었습니다.` });
  };

  const handleMergeAssignments = (chip: ChipItem) => {
    if (isLocked) return;
    const siblings = assignments.filter(
      (a) => a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode
    );
    if (siblings.length <= 1) return;
    const siblingIds = new Set(siblings.map((s) => s.id));
    const placedOnSiblings = slots.some((s) => s.assignment_id && siblingIds.has(s.assignment_id));
    if (placedOnSiblings) {
      toast({
        title: '먼저 시간표 배치를 해제해 주세요',
        description: '이미 시간표에 배치된 블록을 클릭해 해제한 뒤 합칠 수 있습니다.',
        variant: 'destructive',
      });
      return;
    }
    const primary = siblings[0];
    const filtered = assignments.filter(
      (a) => !(a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode)
    );
    onAssignmentsChange([
      ...filtered,
      {
        ...primary,
        weekly_hours: chip.curriculumItem.weekly_hours,
        weekly_slots: chip.curriculumItem.weekly_slots,
        notes: '',
      },
    ]);
    toast({ title: `${chip.classCode} ${chip.curriculumItem.subject_name} 시수를 ${chip.curriculumItem.weekly_hours}h로 다시 합쳤습니다.` });
  };

  // 학과부장: 공동교사(코티칭) 추가 & 해제
  const handleAddCoTeacher = (chip: ChipItem) => {
    if (isLocked) return;
    const firstTeacherId = chip.teacherId || selectableTeachers[0]?.id || '';
    const secondTeacherId = selectableTeachers.find((t) => t.id !== firstTeacherId)?.id || firstTeacherId;
    if (!firstTeacherId) {
      toast({ title: '배정 가능한 교사가 없습니다.', variant: 'destructive' });
      return;
    }
    const coGroupId = `co-${Date.now()}`;
    const filtered = assignments.filter(
      (a) => !(a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode)
    );
    onAssignmentsChange([
      ...filtered,
      {
        id: `asg-co1-${Date.now()}`,
        term_id: term.id,
        curriculum_item_id: chip.curriculumItem.id,
        department_name: department.name,
        class_code: chip.classCode,
        teacher_id: firstTeacherId,
        co_teaching_group_id: coGroupId,
        subject_name: chip.curriculumItem.subject_name,
        short_name: chip.curriculumItem.short_name,
        lesson_type: chip.curriculumItem.lesson_type,
        weekly_hours: chip.curriculumItem.weekly_hours,
        weekly_slots: chip.curriculumItem.weekly_slots,
        room_id: chip.roomId,
        ncs_units: chip.curriculumItem.ncs_units,
        notes: '코티칭',
      },
      {
        id: `asg-co2-${Date.now()}`,
        term_id: term.id,
        curriculum_item_id: chip.curriculumItem.id,
        department_name: department.name,
        class_code: chip.classCode,
        teacher_id: secondTeacherId,
        co_teaching_group_id: coGroupId,
        subject_name: chip.curriculumItem.subject_name,
        short_name: chip.curriculumItem.short_name,
        lesson_type: chip.curriculumItem.lesson_type,
        weekly_hours: chip.curriculumItem.weekly_hours,
        weekly_slots: chip.curriculumItem.weekly_slots,
        room_id: chip.roomId,
        ncs_units: chip.curriculumItem.ncs_units,
        notes: '코티칭',
      },
    ]);
    toast({ title: `${chip.classCode} ${chip.curriculumItem.subject_name}에 공동교사(코티칭)가 추가되었습니다.` });
  };

  const handleRemoveCoTeaching = (chip: ChipItem) => {
    if (isLocked) return;
    const siblings = assignments.filter(
      (a) => a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode
    );
    const siblingIds = new Set(siblings.map((s) => s.id));
    if (slots.some((s) => s.assignment_id && siblingIds.has(s.assignment_id))) {
      toast({
        title: '먼저 시간표 배치를 해제해 주세요',
        description: '이미 시간표에 배치된 코티칭 수업을 클릭해 해제한 뒤 코티칭을 풀 수 있습니다.',
        variant: 'destructive',
      });
      return;
    }
    const primary = siblings[0];
    const filtered = assignments.filter(
      (a) => !(a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode)
    );
    onAssignmentsChange([
      ...filtered,
      {
        ...primary,
        co_teaching_group_id: null,
        notes: '',
      },
    ]);
    toast({ title: '코티칭이 해제되었습니다.' });
  };

  // 배치 가능 여부 평가 (연속 span 지원)
  const evaluateCellForActiveChip = (rowId: string, day: DayKey, startPeriod: number, span: number) => {
    const tIds = activeChip?.teacherIds && activeChip.teacherIds.length > 0
      ? activeChip.teacherIds
      : activeChip?.teacherId
        ? [activeChip.teacherId]
        : [];
    if (!activeChip || tIds.length === 0) return { status: 'blocked' as const, badge: '교사미정', conflicts: [] as ConflictItem[], periods: [] as number[] };
    if (boardView === 'teacher' && !tIds.includes(rowId)) {
      return {
        status: 'blocked' as const,
        badge: '타교사',
        conflicts: [{ type: 'teacher', severity: 'error', message: `이 수업은 ${activeChip.teacherName} 담당입니다.` } as ConflictItem],
        periods: [] as number[],
      };
    }
    if (boardView === 'class' && rowId !== activeChip.classCode) {
      return {
        status: 'blocked' as const,
        badge: '타학반',
        conflicts: [{ type: 'class', severity: 'error', message: `이 수업은 ${activeChip.classCode} 반 수업입니다.` } as ConflictItem],
        periods: [] as number[],
      };
    }
    const dayCfg = term.period_config.find((d) => d.key === day);
    const maxP = dayCfg?.periods || 6;
    if (startPeriod + span - 1 > maxP) {
      return {
        status: 'blocked' as const,
        badge: '교시초과',
        conflicts: [{ type: 'consecutive_limit', severity: 'error', message: `${day}요일은 ${maxP}교시까지입니다.` } as ConflictItem],
        periods: [] as number[],
      };
    }
    const periods = Array.from({ length: span }, (_, i) => startPeriod + i);
    const roomId =
      boardView === 'room'
        ? rowId === '__GENERAL_ROOM__'
          ? null
          : rowId
        : activeChip.roomId;

    const conflicts = evaluatePlacementConflicts(
      {
        day,
        periods,
        teacherIds: tIds,
        classCode: activeChip.classCode,
        departmentName: department.name,
        subjectName: activeChip.curriculumItem.subject_name,
        lessonType: activeChip.curriculumItem.lesson_type,
        roomId,
        coTeachingGroupId: activeChip.coTeachingGroupId || activeChip.assignment?.co_teaching_group_id || null,
        electiveGroup: activeChip.curriculumItem.elective_group,
        maxConsecutiveHours: activeChip.curriculumItem.max_consecutive_hours,
      },
      {
        slots,
        teachers,
        departments: allDepartments,
        rooms,
        fixedBlocks: term.fixed_blocks,
        classes,
        curriculumItems,
        rules,
      }
    );
    const st = getPlacementStatus(conflicts);
    return { ...st, conflicts, periods, roomId };
  };

  // 특정 셀(targetPeriod)을 포함하는 유효한 연속 span 구간 찾기 (통으로 녹색 표시 + 자동 스냅)
  const resolveWindowForCell = (rowId: string, day: DayKey, targetPeriod: number, span: number) => {
    const dayCfg = term.period_config.find((d) => d.key === day);
    const maxP = dayCfg?.periods || 6;
    if (!activeChip || !activeChip.teacherId) {
      return {
        snapStart: null as number | null,
        status: 'blocked' as const,
        badge: '교사미정',
        conflicts: [] as ConflictItem[],
      };
    }

    const coveringWindows: { start: number; status: 'ok' | 'warn'; badge?: string; conflicts: ConflictItem[] }[] = [];
    for (let s = 1; s <= maxP - span + 1; s++) {
      if (targetPeriod < s || targetPeriod > s + span - 1) continue;
      const res = evaluateCellForActiveChip(rowId, day, s, span);
      if (res.status === 'ok' || res.status === 'warn') {
        coveringWindows.push({ start: s, status: res.status, badge: res.badge, conflicts: res.conflicts });
      }
    }

    if (coveringWindows.length > 0) {
      const exact = coveringWindows.find((w) => w.start === targetPeriod);
      const okOne = coveringWindows.find((w) => w.status === 'ok');
      const chosen = exact && exact.status === 'ok' ? exact : okOne || exact || coveringWindows[0];
      return {
        snapStart: chosen.start,
        status: chosen.status,
        badge: chosen.badge || '',
        conflicts: chosen.conflicts,
      };
    }

    // 어떤 유효 구간에도 포함되지 않으면 해당 1교시 자체의 원인을 우선 표시
    const singleEval = evaluateCellForActiveChip(rowId, day, targetPeriod, 1);
    if (singleEval.status === 'blocked') {
      return {
        snapStart: null,
        status: 'blocked' as const,
        badge: singleEval.badge || '',
        conflicts: singleEval.conflicts,
      };
    }

    const spanEval = evaluateCellForActiveChip(rowId, day, targetPeriod, span);
    return {
      snapStart: null,
      status: 'blocked' as const,
      badge: span > 1 ? `${span}연강불가` : spanEval.badge || '',
      conflicts: spanEval.conflicts,
    };
  };

  // 칩별 배치 가능 0칸 감지 (선택된 칩 또는 필터된 칩)
  const hasAnyAvailableSlot = (chip: ChipItem): boolean => {
    if (!chip.teacherId || chip.remainingHours === 0) return true;
    for (const dayCfg of term.period_config) {
      for (let p = 1; p <= dayCfg.periods; p++) {
        const roomId = chip.roomId;
        const conflicts = evaluatePlacementConflicts(
          {
            day: dayCfg.key,
            periods: [p],
            teacherIds: [chip.teacherId],
            classCode: chip.classCode,
            departmentName: department.name,
            subjectName: chip.curriculumItem.subject_name,
            lessonType: chip.curriculumItem.lesson_type,
            roomId,
            electiveGroup: chip.curriculumItem.elective_group,
            maxConsecutiveHours: chip.curriculumItem.max_consecutive_hours,
          },
          {
            slots,
            teachers,
            departments: allDepartments,
            rooms,
            fixedBlocks: term.fixed_blocks,
            classes,
            rules,
          }
        );
        if (!conflicts.some((c) => c.severity === 'error')) return true;
      }
    }
    return false;
  };

  // 실제 배치 실행
  const handlePlace = (rowId: string, day: DayKey, startPeriod: number) => {
    if (isLocked || !activeChip) return;
    if (!activeChip.teacherId) {
      toast({ title: '담당 교사를 먼저 지정해 주세요.', variant: 'destructive' });
      return;
    }
    const span = Math.min(selectedSpan, activeChip.remainingHours);
    if (span <= 0) {
      toast({ title: '남은 시수가 없습니다.' });
      return;
    }
    const win = resolveWindowForCell(rowId, day, startPeriod, span);
    const effectiveStart = win.snapStart ?? startPeriod;
    const res = evaluateCellForActiveChip(rowId, day, effectiveStart, span);
    if (res.status === 'blocked') {
      setInspectedConflict({ day, period: startPeriod, conflicts: win.conflicts.length > 0 ? win.conflicts : res.conflicts });
      return;
    }

    // Assignment가 아직 없었으면 보장
    let assignmentId = activeChip.assignment?.id || null;
    if (!assignmentId) {
      assignmentId = `asg-${Date.now()}`;
      onAssignmentsChange([
        ...assignments,
        {
          id: assignmentId,
          term_id: term.id,
          curriculum_item_id: activeChip.curriculumItem.id,
          department_name: department.name,
          class_code: activeChip.classCode,
          teacher_id: activeChip.teacherId,
          co_teaching_group_id: null,
          subject_name: activeChip.curriculumItem.subject_name,
          short_name: activeChip.curriculumItem.short_name,
          lesson_type: activeChip.curriculumItem.lesson_type,
          weekly_hours: activeChip.curriculumItem.weekly_hours,
          weekly_slots: activeChip.curriculumItem.weekly_slots,
          room_id: res.roomId ?? null,
          ncs_units: activeChip.curriculumItem.ncs_units,
          notes: '',
        },
      ]);
    }

    setUndoStack((u) => [...u.slice(-19), slots]);
    const targets =
      activeChip.coAssignments && activeChip.coAssignments.length > 0
        ? activeChip.coAssignments
        : [
            {
              id: assignmentId!,
              teacher_id: activeChip.teacherId,
              room_id: res.roomId ?? null,
              co_teaching_group_id: activeChip.assignment?.co_teaching_group_id || null,
            },
          ];

    const newSlots: TbSlot[] = targets.flatMap((tAsg, tIdx) =>
      res.periods.map((p) => ({
        id: `slot-${Date.now()}-${day}-${p}-${tIdx}-${Math.random().toString(36).slice(2, 5)}`,
        term_id: term.id,
        day_of_week: day,
        period: p,
        assignment_id: tAsg.id,
        teacher_id: tAsg.teacher_id,
        department_name: department.name,
        class_code: activeChip.classCode,
        subject_name: activeChip.curriculumItem.subject_name,
        short_name: activeChip.curriculumItem.short_name,
        lesson_type: activeChip.curriculumItem.lesson_type,
        room_id: boardView === 'room' ? (res.roomId ?? null) : (tAsg.room_id ?? res.roomId ?? null),
        co_teaching_group_id: tAsg.co_teaching_group_id || null,
        elective_group: activeChip.curriculumItem.elective_group,
        is_locked: false,
        locked_by: null,
        updated_by: department.head_teacher_name || '부장',
        updated_at: new Date().toISOString(),
      }))
    );
    onSlotsChange([...slots, ...newSlots]);
    if (res.status === 'warn' && res.primaryConflict) {
      toast({ title: '주의 안내', description: res.primaryConflict.message });
    }
  };

  // Contiguous Run 계산 (같은 row, 같은 과목/학반/교사의 연속 교시)
  const getContiguousRun = (slot: TbSlot, rowId: string): TbSlot[] => {
    const sameRowDay = slots
      .filter((s) => {
        if (s.day_of_week !== slot.day_of_week) return false;
        if (s.class_code !== slot.class_code || s.subject_name !== slot.subject_name || s.teacher_id !== slot.teacher_id)
          return false;
        if (boardView === 'room') {
          return rowId === '__GENERAL_ROOM__' ? s.room_id === null : s.room_id === rowId;
        }
        return true;
      })
      .sort((a, b) => a.period - b.period);

    const idx = sameRowDay.findIndex((s) => s.id === slot.id);
    if (idx === -1) return [slot];
    let start = idx;
    let end = idx;
    while (start > 0 && sameRowDay[start - 1].period === sameRowDay[start].period - 1) start--;
    while (end < sameRowDay.length - 1 && sameRowDay[end + 1].period === sameRowDay[end].period + 1) end++;
    return sameRowDay.slice(start, end + 1);
  };

  const handleRemoveRun = (run: TbSlot[]) => {
    if (isLocked) return;
    if (run.some((s) => s.is_locked) && !isAdmin) {
      toast({ title: '수업계가 고정한 시간표는 수정할 수 없습니다.', variant: 'destructive' });
      return;
    }
    const coId = run[0]?.co_teaching_group_id;
    const runPeriodKeys = new Set(run.map((s) => `${s.day_of_week}-${s.period}`));
    const ids = new Set(run.map((s) => s.id));
    setUndoStack((u) => [...u.slice(-19), slots]);
    onSlotsChange(
      slots.filter((s) => {
        if (ids.has(s.id)) return false;
        if (coId && s.co_teaching_group_id === coId && runPeriodKeys.has(`${s.day_of_week}-${s.period}`)) {
          return false;
        }
        return true;
      })
    );
  };

  // 블록 끝 +1h / -1h 길이 조절
  const handleResizeRun = (run: TbSlot[], delta: 1 | -1) => {
    if (isLocked || run.length === 0) return;
    const last = run[run.length - 1];
    if (delta === -1) {
      if (run.length <= 1) {
        handleRemoveRun(run);
        return;
      }
      setUndoStack((u) => [...u.slice(-19), slots]);
      onSlotsChange(slots.filter((s) => s.id !== last.id));
      return;
    }
    // +1h: 다음 교시 추가 가능 여부 확인
    const nextPeriod = last.period + 1;
    const dayCfg = term.period_config.find((d) => d.key === last.day_of_week);
    if (!dayCfg || nextPeriod > dayCfg.periods) {
      toast({ title: '해당 요일의 마지막 교시입니다.', variant: 'destructive' });
      return;
    }
    // 남은 시수 확인
    const chip = allChips.find((c) => c.assignment?.id === last.assignment_id);
    if (chip && chip.remainingHours < 1) {
      toast({ title: '남은 시수가 없습니다.', variant: 'destructive' });
      return;
    }
    const conflicts = evaluatePlacementConflicts(
      {
        day: last.day_of_week,
        periods: [nextPeriod],
        teacherIds: [last.teacher_id],
        classCode: last.class_code,
        departmentName: last.department_name,
        subjectName: last.subject_name,
        lessonType: last.lesson_type,
        roomId: last.room_id,
        coTeachingGroupId: last.co_teaching_group_id,
        electiveGroup: last.elective_group,
      },
      { slots, teachers, departments: allDepartments, rooms, fixedBlocks: term.fixed_blocks, classes, rules }
    );
    const err = conflicts.find((c) => c.severity === 'error');
    if (err) {
      toast({ title: '연강 연장 불가', description: err.message, variant: 'destructive' });
      return;
    }
    setUndoStack((u) => [...u.slice(-19), slots]);
    onSlotsChange([
      ...slots,
      {
        ...last,
        id: `slot-${Date.now()}-${nextPeriod}`,
        period: nextPeriod,
        updated_at: new Date().toISOString(),
      },
    ]);
  };

  const maxSpanAllowed = activeChip
    ? Math.min(
        7,
        Math.max(1, activeChip.remainingHours),
        activeChip.curriculumItem.lesson_type === '이론' && rules.theoryConsecutiveRule === 'block'
          ? 1
          : Math.max(rules.maxConsecutiveHours, activeChip.curriculumItem.max_consecutive_hours ?? 0)
      )
    : 1;
  const spanChoices = Array.from({ length: maxSpanAllowed }, (_, i) => i + 1);
  const moreChip = allChips.find((c) => c.key === moreChipKey) || null;

  return (
    <div className="space-y-3">
      {/* 상단 1줄 슬림 바 */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border rounded-xl px-3.5 py-2.5 shadow-sm">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex bg-slate-100 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setSubTab('assign')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                subTab === 'assign' ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'
              }`}
            >
              ① 담당 교사·시수 배정
            </button>
            <button
              type="button"
              onClick={() => setSubTab('board')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                subTab === 'board' ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'
              }`}
            >
              ② 시간표 배치 스튜디오
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-bold text-slate-800">{department.name}</span>
            <div className="w-28 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${progressStats.pct}%` }} />
            </div>
            <span className="text-slate-600 font-medium">
              {progressStats.done}/{progressStats.total}h ({progressStats.pct}%)
            </span>
          </div>

          {isLocked && (
            <Badge className="bg-emerald-600 text-white text-xs">
              <Lock className="w-3 h-3 mr-1" /> 제출완료 (읽기 전용)
            </Badge>
          )}
          {isAdmin && (
            <Badge variant="outline" className="border-amber-400 bg-amber-50 text-amber-800 text-xs">
              수업계 협의 조정 모드 (잠금 무시 · 직접 이동 가능)
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'board' && undoStack.length > 0 && !isLocked && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                const prev = undoStack[undoStack.length - 1];
                setUndoStack((s) => s.slice(0, -1));
                onSlotsChange(prev);
              }}
            >
              <Undo2 className="w-3.5 h-3.5 mr-1" />실행취소 (Ctrl+Z)
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={onOpenRoomModal}>
            <Building2 className="w-3.5 h-3.5 mr-1" />실습실 마스터
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 text-xs"
            variant={department.submission_status === 'submitted' ? 'outline' : 'default'}
            disabled={!isAdmin && department.submission_status === 'submitted'}
            onClick={() => onToggleSubmit(department.id)}
          >
            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
            {department.submission_status === 'submitted'
              ? isAdmin
                ? '작성중으로 반려'
                : '제출완료'
              : '제출 완료'}
          </Button>
        </div>
      </div>

      {/* ================================================================== */}
      {/* 탭 ①: 담당 교사 · 시수 배정 (자유 전환)                              */}
      {/* ================================================================== */}
      {subTab === 'assign' && (
        <div className="space-y-3">
          {/* Sticky 교사 시수 요약 바 */}
          <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border rounded-xl p-3 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-indigo-600" />
                  우리 과 교사별 실시간 시수 (수업 + 담임 1.5 + 동아리 0.5 / 기준 시수)
                </span>
                <Badge variant="outline" className="text-[11px] border-emerald-300 bg-emerald-50 text-emerald-800">
                  동아리 담당 배정: {teachers.filter((t) => t.affiliation === department.name && t.club_credit > 0).length} / {department.club_quota ?? 0}명
                </Badge>
              </div>
              <span className="text-[11px] text-slate-500">
                * 시수 균형을 맞춘 뒤 ② 시간표 배치 탭으로 이동하세요 (언제든 왕복 수정 가능)
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {teacherCredits.map(({ teacher, assignedH, total, limit, diff }) => (
                <div key={teacher.id} className="px-2.5 py-1 rounded-lg border bg-slate-50 text-xs flex items-center gap-2">
                  <span className="font-semibold">{teacher.name}</span>
                  <span className="text-slate-500">수업 {assignedH}h</span>
                  <span className={`font-bold ${diff > 0 ? 'text-amber-600' : diff < 0 ? 'text-sky-600' : 'text-emerald-600'}`}>
                    총 {total}/{limit}h ({diff >= 0 ? `+${diff}` : diff}h)
                  </span>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onTeachersChange(
                        teachers.map((t) =>
                          t.id === teacher.id
                            ? { ...t, club_credit: t.club_credit > 0 ? 0 : term.role_credits['동아리'] ?? 0.5 }
                            : t
                        )
                      )
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                      teacher.club_credit > 0
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-500 hover:border-emerald-400'
                    }`}
                    title="클릭 시 동아리 담당(+0.5h · 금 6교시 자동할당) 토글"
                  >
                    동아리{teacher.club_credit > 0 ? '✓' : ''}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {!isLocked && (
            <div className="flex flex-wrap items-center gap-2 bg-indigo-50/60 border border-indigo-200 rounded-lg px-3 py-2">
              <span className="text-xs font-medium text-indigo-900">선택 {checkedAssignKeys.size}개 반</span>
              <Select value={bulkTeacherId} onValueChange={setBulkTeacherId}>
                <SelectTrigger className="h-8 w-44 bg-white">
                  <SelectValue placeholder="선생님 선택" />
                </SelectTrigger>
                <SelectContent>
                  {selectableTeachers.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.name} ({t.affiliation})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                className="h-8"
                disabled={checkedAssignKeys.size === 0 || !bulkTeacherId}
                onClick={() => {
                  allChips
                    .filter((c) => checkedAssignKeys.has(c.key))
                    .forEach((c) => assignTeacherToChip(c, bulkTeacherId));
                  setCheckedAssignKeys(new Set());
                }}
              >
                선택 반 일괄 지정
              </Button>
            </div>
          )}

          <div className="border rounded-xl overflow-hidden bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b text-xs text-slate-600">
                <tr>
                  <th className="p-2.5 w-10 text-center">선택</th>
                  <th className="p-2.5 text-left">개설 반</th>
                  <th className="p-2.5 text-left">과목명 / 유형</th>
                  <th className="p-2.5 text-center w-20">시수</th>
                  <th className="p-2.5 text-left">담당 교사</th>
                  <th className="p-2.5 text-left">기본 실습실</th>
                  <th className="p-2.5 text-center w-28">빠른 적용</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {allChips.map((chip) => {
                  const classAsgs = assignments.filter(
                    (a) => a.curriculum_item_id === chip.curriculumItem.id && a.class_code === chip.classCode
                  );
                  const isCoTeach = Boolean(chip.assignment?.co_teaching_group_id) || classAsgs.some((a) => a.co_teaching_group_id);
                  const isSplit = !isCoTeach && classAsgs.length > 1;
                  const splitSum = isSplit ? classAsgs.reduce((s, a) => s + a.weekly_hours, 0) : chip.weeklyHours;
                  const canAddMoreSplit =
                    !isLocked &&
                    !isCoTeach &&
                    classAsgs.some((a) => a.weekly_hours >= 2) &&
                    classAsgs.length < chip.curriculumItem.weekly_hours;
                  return (
                  <tr key={chip.key} className="hover:bg-slate-50/70">
                    <td className="p-2.5 text-center">
                      <input
                        type="checkbox"
                        disabled={isLocked}
                        checked={checkedAssignKeys.has(chip.key)}
                        onChange={(e) => {
                          const next = new Set(checkedAssignKeys);
                          if (e.target.checked) next.add(chip.key);
                          else next.delete(chip.key);
                          setCheckedAssignKeys(next);
                        }}
                      />
                    </td>
                    <td className="p-2.5 font-semibold">{chip.classCode}</td>
                    <td className="p-2.5">
                      <span className="font-medium">{chip.curriculumItem.subject_name}</span>
                      <Badge variant="outline" className="ml-2 text-[10px]">
                        {chip.curriculumItem.lesson_type}
                      </Badge>
                      {isCoTeach && (
                        <Badge className="ml-1 text-[10px] bg-teal-600">코티칭</Badge>
                      )}
                      {isSplit && (
                        <Badge className={`ml-1 text-[10px] ${splitSum === chip.curriculumItem.weekly_hours ? 'bg-indigo-600' : 'bg-rose-600'}`}>
                          분담 {splitSum}/{chip.curriculumItem.weekly_hours}h
                        </Badge>
                      )}
                    </td>
                    <td className="p-2.5 text-center font-semibold">
                      {isSplit && !isLocked && chip.assignment ? (
                        <Input
                          type="number"
                          min={1}
                          max={chip.curriculumItem.weekly_hours - 1}
                          className="h-7 w-14 text-center mx-auto"
                          value={chip.weeklyHours}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(chip.curriculumItem.weekly_hours - 1, Number(e.target.value)));
                            onAssignmentsChange(
                              assignments.map((a) =>
                                a.id === chip.assignment!.id ? { ...a, weekly_hours: val, weekly_slots: val } : a
                              )
                            );
                          }}
                        />
                      ) : (
                        `${chip.weeklyHours}h`
                      )}
                    </td>
                    <td className="p-2.5">
                      <Select
                        disabled={isLocked}
                        value={chip.teacherId || 'none'}
                        onValueChange={(v) => assignTeacherToChip(chip, v)}
                      >
                        <SelectTrigger className="h-8 w-44">
                          <SelectValue placeholder="미지정" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">미지정</SelectItem>
                          {selectableTeachers.map((t) => (
                            <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="p-2.5">
                      <Select
                        disabled={isLocked || !chip.assignment}
                        value={chip.roomId || 'none'}
                        onValueChange={(v) => {
                          if (!chip.assignment) return;
                          onAssignmentsChange(
                            assignments.map((a) =>
                              a.id === chip.assignment!.id ? { ...a, room_id: v === 'none' ? null : v } : a
                            )
                          );
                        }}
                      >
                        <SelectTrigger className="h-8 w-40">
                          <SelectValue placeholder="일반 교실" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">일반 교실(없음)</SelectItem>
                          {selectableRooms.map((r) => (
                            <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="p-2.5 text-center">
                      <div className="flex items-center justify-center gap-1 flex-wrap">
                        {!isLocked && !isCoTeach && (isSplit ? canAddMoreSplit : chip.weeklyHours >= 2) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-[11px] px-2"
                            onClick={() => handleSplitAssignment(chip)}
                          >
                            {isSplit ? '+ 쪼개기' : '시수 쪼개기'}
                          </Button>
                        )}
                        {!isLocked && !isSplit && !isCoTeach && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-[11px] px-2 text-teal-700 border-teal-300"
                            onClick={() => handleAddCoTeacher(chip)}
                          >
                            + 코티칭
                          </Button>
                        )}
                        {!isLocked && isCoTeach && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 text-[11px] px-2 text-teal-800"
                            onClick={() => handleRemoveCoTeaching(chip)}
                          >
                            코티칭 해제
                          </Button>
                        )}
                        {!isLocked && isSplit && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 text-[11px] px-2 text-indigo-700"
                            onClick={() => handleMergeAssignments(chip)}
                          >
                            다시 합치기
                          </Button>
                        )}
                        {!isLocked && !isSplit && !isCoTeach && chip.teacherId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[11px] text-indigo-600 px-2"
                            onClick={() => assignTeacherToChip(chip, chip.teacherId, true)}
                          >
                            전체반
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 탭 ②: 시간표 배치 스튜디오 (1스크린 2단 보드)                         */}
      {/* ================================================================== */}
      {subTab === 'board' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
          {/* 좌측 패널 (320px 급: col-span-3) */}
          <div className="lg:col-span-3 border rounded-xl bg-white p-2.5 space-y-2.5 shadow-sm">
            <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setLeftTab('chips')}
                className={`flex-1 py-1 rounded-md font-semibold ${leftTab === 'chips' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}
              >
                수업 칩 ({filteredChips.length})
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('credits')}
                className={`flex-1 py-1 rounded-md font-semibold ${leftTab === 'credits' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'}`}
              >
                우리 과 시수표
              </button>
            </div>

            {leftTab === 'credits' ? (
              <div className="space-y-1.5 max-h-[68vh] overflow-y-auto">
                {teacherCredits.map(({ teacher, assignedH, total, limit, diff }) => (
                  <div key={teacher.id} className="p-2 rounded-lg border bg-slate-50 text-xs flex justify-between items-center">
                    <div>
                      <div className="font-bold text-slate-800">{teacher.name}</div>
                      <div className="text-[11px] text-slate-500">
                        수업 {assignedH}h {teacher.homeroom_class ? `· 담임(${teacher.homeroom_class})` : ''}
                      </div>
                    </div>
                    <Badge variant={diff > 0 ? 'destructive' : 'outline'}>
                      {total}/{limit}h ({diff >= 0 ? `+${diff}` : diff})
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <>
                {/* 칩 필터: 미배치만 기본 + 학년 + 교사별 */}
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setChipFilterMode('unplaced')}
                      className={`px-2 py-0.5 rounded border font-medium ${chipFilterMode === 'unplaced' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600'}`}
                    >
                      미배치만
                    </button>
                    <button
                      type="button"
                      onClick={() => setChipFilterMode('all')}
                      className={`px-2 py-0.5 rounded border font-medium ${chipFilterMode === 'all' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600'}`}
                    >
                      전체
                    </button>
                    {[1, 2, 3].map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setChipGradeFilter(chipGradeFilter === g ? 'all' : g)}
                        className={`px-1.5 py-0.5 rounded border font-medium ${chipGradeFilter === g ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600'}`}
                      >
                        {g}학년
                      </button>
                    ))}
                  </div>
                  <Select value={chipTeacherFilter} onValueChange={setChipTeacherFilter}>
                    <SelectTrigger className="h-7 text-xs">
                      <SelectValue placeholder="교사별 모아보기" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">교사 전체 보기</SelectItem>
                      {deptTeachers.map((t) => (
                        <SelectItem key={t.id} value={t.id}>{t.name} 선생님 수업만</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* 원클릭 연강 단위 선택 바 */}
                {activeChip && (
                  <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-900">
                      <span>연강 배치 단위 (단축키 1~{spanChoices.length})</span>
                      <span>잔여 {activeChip.remainingHours}h</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {spanChoices.map((n) => (
                        <button
                          key={n}
                          type="button"
                          disabled={n > Math.max(1, activeChip.remainingHours)}
                          onClick={() => setSelectedSpan(n)}
                          className={`px-2 py-0.5 rounded text-xs font-bold border transition ${
                            selectedSpan === n
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-700 disabled:opacity-40'
                          }`}
                        >
                          {n}h
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 칩 리스트 */}
                <div className="space-y-1.5 max-h-[56vh] overflow-y-auto pr-0.5">
                  {filteredChips.map((chip) => {
                    const isSelected = selectedChipKey === chip.key;
                    const noTeacher = !chip.teacherId;
                    const deadlocked = !noTeacher && chip.remainingHours > 0 && !hasAnyAvailableSlot(chip);
                    const room = chip.roomId ? roomMap.get(chip.roomId) : undefined;
                    return (
                      <div
                        key={chip.key}
                        draggable={!isLocked && !noTeacher && chip.remainingHours > 0}
                        onDragStart={() => {
                          setDragChipKey(chip.key);
                          setSelectedChipKey(chip.key);
                        }}
                        onDragEnd={() => {
                          setDragChipKey(null);
                          setHoverCell(null);
                        }}
                        onClick={() => setSelectedChipKey(isSelected ? null : chip.key)}
                        className={`p-2 rounded-lg border text-xs cursor-pointer transition space-y-1 ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-200'
                            : chip.remainingHours === 0
                              ? 'bg-slate-50 opacity-60'
                              : 'bg-white hover:border-slate-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="font-bold text-slate-800 truncate">
                            {chip.classCode} · {chip.curriculumItem.short_name || chip.curriculumItem.subject_name}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Badge variant={chip.remainingHours === 0 ? 'secondary' : 'default'} className="text-[10px] px-1.5">
                              {chip.placedHours}/{chip.weeklyHours}h
                            </Badge>
                            <button
                              type="button"
                              className="p-0.5 rounded hover:bg-slate-200"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMoreChipKey(chip.key);
                              }}
                              title="고급 설정"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5 text-slate-500" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-1">
                          {chip.coTeachingGroupId ? (
                            <span className="text-[11px] font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded flex-1 truncate">
                              {chip.teacherName}
                            </span>
                          ) : (
                            <div onClick={(e) => e.stopPropagation()} className="flex-1">
                              <Select
                                disabled={isLocked}
                                value={chip.teacherId || 'none'}
                                onValueChange={(v) => assignTeacherToChip(chip, v)}
                              >
                                <SelectTrigger className="h-6 text-[11px] bg-white">
                                  <SelectValue placeholder="선생님 선택" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">미지정</SelectItem>
                                  {selectableTeachers.map((t) => (
                                    <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                          {room && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded border shrink-0"
                              style={{ backgroundColor: room.color_bg, color: room.color_text, borderColor: room.color_border }}
                            >
                              {room.name.slice(0, 5)}
                            </span>
                          )}
                        </div>

                        {(noTeacher || deadlocked || chip.curriculumItem.lesson_type === '이론') && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {noTeacher && (
                              <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.2 rounded font-medium">
                                교사 미지정
                              </span>
                            )}
                            {deadlocked && (
                              <span className="text-[10px] text-rose-700 bg-rose-100 px-1.5 py-0.2 rounded font-medium">
                                배치 가능 0칸(충돌)
                              </span>
                            )}
                            {chip.curriculumItem.lesson_type === '이론' && chip.remainingHours > 0 && (
                              <span className="text-[10px] text-sky-700 bg-sky-100 px-1.5 py-0.2 rounded">
                                이론(미고정 가능)
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* 우측 메인 보드 (col-span-9) */}
          <div className="lg:col-span-9 space-y-2.5">
            <div className="border rounded-xl bg-white p-2.5 shadow-sm">
              {/* 뷰 전환 & 범례 */}
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs">
                  {(['teacher', 'room', 'class'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setBoardView(v)}
                      className={`px-2.5 py-1 rounded-md font-semibold ${
                        boardView === v ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'
                      }`}
                    >
                      {v === 'teacher' ? '교사별 (기본)' : v === 'room' ? '실습실별' : '학반별'}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-emerald-400 inline-block" />가능</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-400 inline-block" />주의</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-rose-400 inline-block" />불가(사유표시)</span>
                  <Button
                    type="button"
                    variant={peekTarget ? 'default' : 'outline'}
                    size="sm"
                    className="h-7 text-xs ml-1"
                    onClick={() =>
                      setPeekTarget(
                        peekTarget
                          ? null
                          : { type: 'class', id: classes[0]?.class_code || '전기1-1' }
                      )
                    }
                  >
                    <Eye className="w-3.5 h-3.5 mr-1" />나란히 보기(Split Peek)
                  </Button>
                </div>
              </div>

              {/* 실습실별 색상 범례 */}
              <div className="flex flex-wrap items-center gap-1.5 mb-2 pb-2 border-b text-[11px]">
                <span className="font-semibold text-slate-500 mr-1">실습실 범례:</span>
                {deptRooms.map((r) => (
                  <span
                    key={r.id}
                    className="px-2 py-0.5 rounded border font-bold"
                    style={{ backgroundColor: r.color_bg, color: r.color_text, borderColor: r.color_border }}
                  >
                    {r.name}{r.capacity > 1 ? `(${r.capacity}반)` : ''}
                  </span>
                ))}
                <span
                  className="px-2 py-0.5 rounded border border-dashed font-semibold"
                  style={{ backgroundColor: '#F8FAFC', color: '#334155', borderColor: '#94A3B8' }}
                >
                  일반 교실(이론)
                </span>
              </div>

              {/* 컴팩트 월~금 32교시 그리드 */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[11px] table-fixed min-w-[920px]">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="border p-1.5 w-24 text-left sticky left-0 bg-slate-50 z-10">
                        {boardView === 'room' ? '실습실/교실' : boardView === 'teacher' ? '교사' : '학반'}
                      </th>
                      {term.period_config.map((d) => (
                        <th key={d.key} colSpan={d.periods} className="border-x-2 border-t border-b p-1 text-center font-bold text-slate-700">
                          {d.key}요일
                        </th>
                      ))}
                    </tr>
                    <tr className="bg-slate-50/70">
                      <th className="border p-1 sticky left-0 bg-slate-50 z-10" />
                      {term.period_config.flatMap((d) =>
                        Array.from({ length: d.periods }, (_, i) => i + 1).map((p) => (
                          <th key={`${d.key}-${p}`} className={`border p-0.5 text-center font-normal text-slate-500 ${p === 1 ? 'border-l-2 border-l-slate-300' : ''}`}>
                            {p}
                          </th>
                        ))
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {boardRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/40">
                        <td className="border p-1.5 font-semibold text-slate-800 sticky left-0 bg-white z-10 truncate">
                          <div className="truncate">{row.label}</div>
                          {row.sub && <div className="text-[10px] text-slate-400 font-normal truncate">{row.sub}</div>}
                        </td>

                        {term.period_config.flatMap((day) => {
                          const cells: React.ReactNode[] = [];
                          let p = 1;
                          while (p <= day.periods) {
                            const currentPeriod = p;
                            const timeKey = `${day.key}-${currentPeriod}`;
                            const timeSlots = slotsByTimeMap.get(timeKey) || [];
                            const cellSlots = timeSlots.filter((s) => {
                              if (boardView === 'room') {
                                return row.id === '__GENERAL_ROOM__' ? s.room_id === null : s.room_id === row.id;
                              }
                              if (boardView === 'teacher') return s.teacher_id === row.id;
                              return s.class_code === row.id;
                            });

                            // 연강 통합 블록 처리 (단, 실습실/교사/학반 보드에서 같은 연속 수업이면 colSpan으로 합침)
                            if (cellSlots.length > 0) {
                              const primary = cellSlots[0];
                              const run = getContiguousRun(primary, row.id);
                              const isRunStart = run[0].id === primary.id;
                              if (isRunStart) {
                                const slotRoom = primary.room_id ? roomMap.get(primary.room_id) : undefined;
                                const t = teacherMap.get(primary.teacher_id);
                                const spanLen = run.length;
                                cells.push(
                                  <td
                                    key={`${row.id}-${day.key}-${currentPeriod}`}
                                    colSpan={spanLen}
                                    className={`border p-0.5 min-h-[54px] align-middle ${currentPeriod === 1 ? 'border-l-2 border-l-slate-300' : ''}`}
                                  >
                                    <div
                                      className="w-full min-h-[48px] rounded px-1 py-0.5 flex flex-col justify-between border relative group cursor-pointer"
                                      style={
                                        slotRoom
                                          ? { backgroundColor: slotRoom.color_bg, color: slotRoom.color_text, borderColor: slotRoom.color_border }
                                          : { backgroundColor: '#F8FAFC', color: '#334155', borderColor: '#94A3B8', borderStyle: 'dashed' }
                                      }
                                      onClick={() => handleRemoveRun(run)}
                                      title={`${primary.class_code} ${primary.subject_name} (${t?.name || ''}, ${spanLen}h) — 클릭 시 해제`}
                                    >
                                      <div className="text-[10px] leading-tight font-semibold opacity-90 whitespace-nowrap">
                                        {boardView === 'class' ? (t?.name || '') : primary.class_code}
                                      </div>
                                      <div className="font-bold text-[10px] leading-tight break-keep">
                                        {primary.short_name || primary.subject_name}
                                      </div>
                                      <div className="flex items-center justify-between text-[9px] leading-tight opacity-85">
                                        <span>
                                          {boardView === 'teacher'
                                            ? slotRoom
                                              ? slotRoom.name.slice(0, 6)
                                              : '교실'
                                            : t?.name || ''}
                                        </span>
                                        {!isLocked && (
                                          <div
                                            className="hidden group-hover:flex items-center gap-0.5 bg-white/90 rounded px-0.5"
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <button
                                              type="button"
                                              className="hover:text-rose-600 p-0.5"
                                              onClick={() => handleResizeRun(run, -1)}
                                              title="1시간 줄이기"
                                            >
                                              <Minus className="w-2.5 h-2.5" />
                                            </button>
                                            <button
                                              type="button"
                                              className="hover:text-emerald-600 p-0.5"
                                              onClick={() => handleResizeRun(run, 1)}
                                              title="1시간 늘리기"
                                            >
                                              <Plus className="w-2.5 h-2.5" />
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                );
                                p += spanLen;
                                continue;
                              }
                            }

                            // 빈 칸: 4단계 신호등 & 연속 범위 통째로 표시
                            const activeSpan = activeChip ? Math.min(selectedSpan, activeChip.remainingHours || 1) : 1;
                            let cellStatus: 'idle' | 'ok' | 'warn' | 'blocked' = 'idle';
                            let badgeText = '';
                            let cellConflicts: ConflictItem[] = [];
                            let hoverSnapStart: number | null = null;
                            if (activeChip && activeChip.remainingHours > 0) {
                              const win = resolveWindowForCell(row.id, day.key, currentPeriod, activeSpan);
                              cellStatus = win.status;
                              badgeText = win.badge || '';
                              cellConflicts = win.conflicts;
                            }

                            if (
                              hoverCell &&
                              hoverCell.rowId === row.id &&
                              hoverCell.day === day.key &&
                              activeChip &&
                              activeChip.remainingHours > 0
                            ) {
                              const hoverWin = resolveWindowForCell(row.id, day.key, hoverCell.period, activeSpan);
                              hoverSnapStart = hoverWin.snapStart ?? hoverCell.period;
                            }

                            const inHoverRange =
                              hoverSnapStart !== null &&
                              currentPeriod >= hoverSnapStart &&
                              currentPeriod < hoverSnapStart + activeSpan;

                            // 고정 블록 시각 표시 (칩 미선택 시에도) + 교사별 자율·동아리 자동 배정 표시
                            const fixedHere = term.fixed_blocks.find(
                              (fb) =>
                                fb.day === day.key &&
                                (fb.period === currentPeriod || (fb.periods && fb.periods.includes(currentPeriod))) &&
                                (boardView === 'class' ? fb.grades.includes(extractGradeFromClassCode(row.id)) : fb.grades.length === 3)
                            );
                            const teacherRow = boardView === 'teacher' ? teacherMap.get(row.id) : undefined;
                            const autoHomeroom = Boolean(fixedHere?.blockType === 'homeroom' && teacherRow?.homeroom_class);
                            const autoClub = Boolean(fixedHere?.label.includes('동아리') && (teacherRow?.club_credit || 0) > 0);

                            cells.push(
                              <td
                                key={`${row.id}-${day.key}-${currentPeriod}`}
                                className={`border p-0.5 h-12 align-middle text-center relative transition ${
                                  currentPeriod === 1 ? 'border-l-2 border-l-slate-300' : ''
                                } ${
                                  inHoverRange ? 'ring-2 ring-inset ring-indigo-600 z-10' : ''
                                } ${
                                  cellStatus === 'ok'
                                    ? 'bg-emerald-50/80 hover:bg-emerald-100 cursor-pointer'
                                    : cellStatus === 'warn'
                                      ? 'bg-amber-50/90 hover:bg-amber-100 cursor-pointer'
                                      : cellStatus === 'blocked'
                                        ? 'bg-rose-50/70 bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgba(244,63,94,0.08)_4px,rgba(244,63,94,0.08)_8px)] cursor-not-allowed'
                                        : autoHomeroom
                                          ? 'bg-indigo-50/80 text-indigo-700'
                                          : autoClub
                                            ? 'bg-emerald-50/80 text-emerald-700'
                                            : fixedHere
                                              ? 'bg-slate-100 text-slate-400'
                                              : ''
                                }`}
                                onMouseEnter={() => activeChip && setHoverCell({ rowId: row.id, day: day.key, period: currentPeriod })}
                                onMouseLeave={() => setHoverCell(null)}
                                onDragOver={(e) => {
                                  if (!isLocked && activeChip) {
                                    e.preventDefault();
                                    setHoverCell({ rowId: row.id, day: day.key, period: currentPeriod });
                                  }
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  handlePlace(row.id, day.key, currentPeriod);
                                  setDragChipKey(null);
                                  setHoverCell(null);
                                }}
                                onClick={() => {
                                  if (activeChip && !isLocked) {
                                    handlePlace(row.id, day.key, currentPeriod);
                                  } else if (cellConflicts.length > 0) {
                                    setInspectedConflict({ day: day.key, period: currentPeriod, conflicts: cellConflicts });
                                  }
                                }}
                                title={
                                  cellConflicts[0]?.message ||
                                  (autoHomeroom
                                    ? `담임 자율활동 자동배정 (${teacherRow?.homeroom_class})`
                                    : autoClub
                                      ? '동아리 담당 자동배정'
                                      : fixedHere?.label || '')
                                }
                              >
                                {cellStatus === 'blocked' && badgeText ? (
                                  <span className="text-[9px] font-bold text-rose-700 bg-rose-100/90 px-1 rounded">
                                    {badgeText}
                                  </span>
                                ) : cellStatus === 'warn' ? (
                                  <span className="text-[9px] font-bold text-amber-700">! {badgeText}</span>
                                ) : autoHomeroom && cellStatus === 'idle' ? (
                                  <div className="text-[9px] font-bold leading-tight text-indigo-700 px-0.5">
                                    <div>자율</div>
                                    <div className="text-[8px] font-normal truncate">{teacherRow?.homeroom_class}</div>
                                  </div>
                                ) : autoClub && cellStatus === 'idle' ? (
                                  <span className="text-[9px] font-bold text-emerald-700">동아리</span>
                                ) : fixedHere && cellStatus === 'idle' ? (
                                  <span className="text-[9px] text-slate-400">{fixedHere.label.slice(0, 3)}</span>
                                ) : null}
                              </td>
                            );
                            p += 1;
                          }
                          return cells;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Split Peek 나란히 보기 패널 */}
            {peekTarget && (
              <div className="border rounded-xl bg-slate-50 p-3 shadow-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Eye className="w-4 h-4 text-indigo-600" />
                    나란히 보기 (Split Peek) — 실습실 보드를 보면서 교차 확인
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      value={peekTarget.type}
                      onValueChange={(v) =>
                        setPeekTarget({
                          type: v as 'teacher' | 'class',
                          id: v === 'teacher' ? deptTeachers[0]?.id || '' : classes[0]?.class_code || '',
                        })
                      }
                    >
                      <SelectTrigger className="h-7 w-24 bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="class">학반별</SelectItem>
                        <SelectItem value="teacher">교사별</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={peekTarget.id}
                      onValueChange={(v) => setPeekTarget({ ...peekTarget, id: v })}
                    >
                      <SelectTrigger className="h-7 w-36 bg-white text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {peekTarget.type === 'class'
                          ? classes.map((c) => <SelectItem key={c.id} value={c.class_code}>{c.class_code}</SelectItem>)
                          : deptTeachers.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setPeekTarget(null)}>
                      닫기
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-5 gap-1.5 text-[10px]">
                  {term.period_config.map((d) => (
                    <div key={d.key} className="bg-white border rounded p-1.5">
                      <div className="font-bold text-center border-b pb-0.5 mb-1">{d.key}</div>
                      {Array.from({ length: d.periods }, (_, i) => i + 1).map((p) => {
                        const s = slots.find(
                          (sl) =>
                            sl.day_of_week === d.key &&
                            sl.period === p &&
                            (peekTarget.type === 'class' ? sl.class_code === peekTarget.id : sl.teacher_id === peekTarget.id)
                        );
                        return (
                          <div key={p} className="flex items-center justify-between py-0.5 border-b last:border-b-0">
                            <span className="text-slate-400 w-4">{p}</span>
                            <span className="truncate font-medium text-slate-700">
                              {s ? `${s.class_code} ${s.short_name}` : '-'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 칩 더보기(...) 고급 설정 모달 */}
      <Dialog open={Boolean(moreChip)} onOpenChange={(o) => !o && setMoreChipKey(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {moreChip ? `${moreChip.classCode} · ${moreChip.curriculumItem.subject_name}` : ''}
            </DialogTitle>
            <DialogDescription>기본 실습실 변경 및 연강 예외 사유서를 작성합니다.</DialogDescription>
          </DialogHeader>
          {moreChip && (
            <div className="space-y-3 text-sm">
              <div>
                <div className="text-xs font-medium text-slate-600 mb-1">기본 실습실 변경</div>
                <Select
                  disabled={isLocked || !moreChip.assignment}
                  value={moreChip.roomId || 'none'}
                  onValueChange={(v) => {
                    if (!moreChip.assignment) return;
                    onAssignmentsChange(
                      assignments.map((a) =>
                        a.id === moreChip.assignment!.id ? { ...a, room_id: v === 'none' ? null : v } : a
                      )
                    );
                    toast({ title: '기본 실습실이 변경되었습니다.' });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">일반 교실(없음)</SelectItem>
                    {selectableRooms.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {moreChip.curriculumItem.ncs_units.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-slate-600 mb-1">연결된 NCS 능력단위</div>
                  <div className="flex flex-wrap gap-1">
                    {moreChip.curriculumItem.ncs_units.map((u, idx) => (
                      <Badge key={idx} variant="secondary" className="text-xs">
                        {u.name} ({u.code})
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => {
                  setExceptionTarget(moreChip);
                  setMoreChipKey(null);
                }}
              >
                <FileText className="w-4 h-4 mr-1.5" />연강 예외 사유서 작성 (수업계 승인 요청)
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 충돌/선점자 연락처 상세 모달 */}
      <Dialog open={Boolean(inspectedConflict)} onOpenChange={(o) => !o && setInspectedConflict(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="w-5 h-5" />
              {inspectedConflict?.day}요일 {inspectedConflict?.period}교시 배치 불가 사유
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {inspectedConflict?.conflicts.map((c, idx) => (
              <div key={idx} className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs space-y-1">
                <div className="font-semibold text-rose-900">{c.message}</div>
                {(c.ownerDept || c.ownerPhone) && (
                  <div className="text-rose-700">
                    선점 정보: {c.ownerDept} · {c.ownerTeacher} ({c.ownerPhone || '연락처 미등록'})
                  </div>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* 연강 예외 사유서 작성 모달 */}
      <Dialog open={Boolean(exceptionTarget)} onOpenChange={(o) => !o && setExceptionTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>연강 예외 사유서 요청</DialogTitle>
            <DialogDescription>
              {exceptionTarget?.classCode} · {exceptionTarget?.curriculumItem.subject_name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={exceptionReason} onChange={(e) => setExceptionReason(e.target.value)} />
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                if (!exceptionTarget) return;
                onAddExceptionDoc({
                  id: `ex-${Date.now()}`,
                  term_id: term.id,
                  curriculum_item_id: exceptionTarget.curriculumItem.id,
                  department_name: department.name,
                  teacher_ids: exceptionTarget.teacherId ? [exceptionTarget.teacherId] : [],
                  teacher_names: exceptionTarget.teacherName,
                  subject_name: exceptionTarget.curriculumItem.subject_name,
                  target_classes: exceptionTarget.classCode,
                  weekly_hours: exceptionTarget.weeklyHours,
                  requested_consecutive_hours: 5,
                  reason_template: exceptionReason,
                  reason_detail: exceptionReason,
                  safety_measures: '안전수칙 준수',
                  ncs_units: exceptionTarget.curriculumItem.ncs_units,
                  status: 'submitted',
                  approved_by: null,
                  approved_at: null,
                  created_at: new Date().toISOString(),
                });
                setExceptionTarget(null);
                toast({ title: '수업계에 연강 예외 승인을 요청했습니다.' });
              }}
            >
              수업계 승인 요청
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
