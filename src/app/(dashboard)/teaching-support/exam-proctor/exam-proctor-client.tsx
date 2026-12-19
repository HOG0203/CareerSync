'use client';

import * as React from 'react';
import {
  ClipboardList,
  Settings2,
  Zap,
  Save,
  Share2,
  Printer,
  Download,
  Lock,
  Unlock,
  Plus,
  Search,
  Check,
  AlertTriangle,
  Loader2,
  Eye,
  Trash2,
  Copy,
  LayoutGrid,
  Table as TableIcon,
  Pencil,
  ArrowLeftRight,
  RotateCcw,
  RefreshCw,
  X,
  ChevronDown,
  ChevronUp,
  UserX,
  Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import type { ParsedTimetableResult } from '@/lib/timetable/parser';
import type { AcademicCalendarConfig, ExamPeriod } from '@/lib/substitute/event-types';
import type { SubstituteApplication } from '@/lib/substitute/types';
import { getDayOfWeekFromDate } from '@/lib/substitute/validator';
import {
  ExamProctorConfig,
  ExamProctorPlan,
  HallProctorAssignment,
  RoomProctorAssignment,
} from '@/lib/exam-proctor/types';
import {
  buildDefaultFloors,
  buildInitialProctorConfig,
  applyDefaultPeriodTimesToDays,
  computeTeacherAvailableDetails,
  computeTeacherProctorStats,
  formatRoomDisplayParts,
  generateAutoProctorSchedule,
  getAllAuthorsAtSlot,
  getDepartmentsForGrade,
  getEffectiveProctorPool,
  getFloorsForDate,
  getNonExamGradeClassReason,
  getProctorCandidatesForSlot,
  getRoomLayoutsForDate,
  getScheduleConflictSummary,
  getSlotSubjectSetting,
  getTargetRooms,
  isSlotActiveExamRoom,
  isSlotDeptSplit,
  normalizeClassKey,
  sortDepartments,
  toggleSlotDeptSplit,
} from '@/lib/exam-proctor/scheduler';
import { BuildingFloorPlanView } from '@/components/exam-proctor/building-floor-plan-view';
import {
  deleteExamProctorPlanAction,
  exportExamProctorExcelAction,
  saveExamProctorPlanAction,
} from './actions';
import { ProctorSettingsDialog } from './proctor-settings-dialog';

interface ExamProctorClientProps {
  academicYear: number;
  isAdmin: boolean;
  timetableData: ParsedTimetableResult;
  calendarConfig: AcademicCalendarConfig;
  applications: SubstituteApplication[];
  initialPlans: ExamProctorPlan[];
  staffNames: string[];
}

type PickerTarget =
  | {
      kind: 'room';
      role: 'room-main' | 'room-sub';
      date: string;
      period: number;
      classCode: string;
      currentTeacher: string | null;
    }
  | {
      kind: 'hall';
      date: string;
      period: number;
      floorId: string;
      floorName: string;
      positionLabel: string;
      slotIndex: number;
      currentTeacher: string | null;
    };

export function ExamProctorClient({
  academicYear,
  timetableData,
  calendarConfig,
  applications,
  initialPlans,
  staffNames,
}: ExamProctorClientProps) {
  const { toast } = useToast();
  const [plans, setPlans] = React.useState<ExamProctorPlan[]>(initialPlans);

  const calendarExams: ExamPeriod[] = React.useMemo(
    () => calendarConfig.examPeriods || [],
    [calendarConfig.examPeriods]
  );

  const examOptions = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string; startDate: string; hasSaved: boolean }>();
    plans.forEach((p) => {
      map.set(p.examId, {
        id: p.examId,
        name: p.config.examName,
        startDate: p.config.startDate,
        hasSaved: true,
      });
    });
    calendarExams.forEach((e) => {
      if (!map.has(e.id)) {
        map.set(e.id, {
          id: e.id,
          name: e.name,
          startDate: e.startDate,
          hasSaved: false,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [plans, calendarExams]);

  const [selectedExamId, setSelectedExamId] = React.useState<string>(
    () => plans[0]?.examId || calendarExams[0]?.id || ''
  );

  const buildPlanForExam = React.useCallback(
    (examId: string, currentPlans: ExamProctorPlan[]): ExamProctorPlan | null => {
      const saved = currentPlans.find((p) => p.examId === examId);
      if (saved) return JSON.parse(JSON.stringify(saved));

      const calExam = calendarExams.find((e) => e.id === examId);
      if (!calExam) return null;

      const latestPrevPlan =
        currentPlans.length > 0 ? currentPlans[currentPlans.length - 1] : null;
      const cfg = buildInitialProctorConfig({
        exam: calExam,
        timetableData,
        calendarConfig,
        previousPlan: latestPrevPlan,
      });

      return {
        examId: calExam.id,
        academicYear,
        config: cfg,
        roomAssignments: [],
        hallAssignments: [],
        isPublishedToShare: false,
        updatedAt: new Date().toISOString(),
      };
    },
    [academicYear, calendarConfig, calendarExams, timetableData]
  );

  const [activePlan, setActivePlan] = React.useState<ExamProctorPlan | null>(() =>
    selectedExamId ? buildPlanForExam(selectedExamId, initialPlans) : null
  );

  // 뷰 모드: 기본은 층별 시험실 배치도 ('floorplan'), 보조로 전체 표 ('table')
  const [viewMode, setViewMode] = React.useState<'floorplan' | 'table'>('floorplan');
  const [mapDate, setMapDate] = React.useState<string>(
    () => activePlan?.config.daySchedules[0]?.date || ''
  );
  const [mapPeriod, setMapPeriod] = React.useState<number>(
    () => activePlan?.config.daySchedules[0]?.activePeriods[0] || 1
  );

  const [selectedDateFilter, setSelectedDateFilter] = React.useState<string>('all');
  const [highlightedTeacher, setHighlightedTeacher] = React.useState<string | null>(null);
  const [teacherSearch, setTeacherSearch] = React.useState('');
  const [teacherSort, setTeacherSort] = React.useState<'asc' | 'desc' | 'name'>('asc');

  const [isSettingsOpen, setIsSettingsOpen] = React.useState(false);
  const [settingsTab, setSettingsTab] = React.useState<'schedule' | 'rules' | 'pool'>('schedule');
  const [isSaving, setIsSaving] = React.useState(false);
  const [isExporting, setIsExporting] = React.useState(false);

  // WYSIWYG 도면 직접 편집 상태
  const [isEditingLayout, setIsEditingLayout] = React.useState(false);
  const [layoutScope, setLayoutScope] = React.useState<'common' | string>('common');
  const [isSwapMode, setIsSwapMode] = React.useState(false);
  const [swapSourceClassCode, setSwapSourceClassCode] = React.useState<string | null>(null);
  const [quickAddFloorId, setQuickAddFloorId] = React.useState<string>('');
  const [customSpecialRoomName, setCustomSpecialRoomName] = React.useState('');

  const [pickerTarget, setPickerTarget] = React.useState<PickerTarget | null>(null);
  const [pickerSearch, setPickerSearch] = React.useState('');

  // 배치도 인라인 설정 & 교사별 개별 복무 UI 상태
  const [expandedLeaveTeacher, setExpandedLeaveTeacher] = React.useState<string | null>(null);
  const [showInlineAbsentPicker, setShowInlineAbsentPicker] = React.useState(false);
  const [inlineAbsentSearch, setInlineAbsentSearch] = React.useState('');
  const [authorPickerTarget, setAuthorPickerTarget] = React.useState<{
    grade: number;
    deptName?: string;
  } | null>(null);
  const [inlineAuthorSearch, setInlineAuthorSearch] = React.useState('');
  const [showInlinePeriodTimeBar, setShowInlinePeriodTimeBar] = React.useState(false);
  const [selectedInlineDept, setSelectedInlineDept] = React.useState<string>('__common__');
  const [showNonTimetableStaff, setShowNonTimetableStaff] = React.useState(false);
  const [newExtraStaffName, setNewExtraStaffName] = React.useState('');
  const [newExtraStaffSubOnly, setNewExtraStaffSubOnly] = React.useState(true);
  const [showHallPoolPicker, setShowHallPoolPicker] = React.useState(false);

  // 미저장 변경사항(Dirty) 추적
  const [savedSnapshot, setSavedSnapshot] = React.useState<string>(() =>
    activePlan ? JSON.stringify(activePlan) : ''
  );
  const isDirty = React.useMemo(() => {
    if (!activePlan) return false;
    return JSON.stringify(activePlan) !== savedSnapshot;
  }, [activePlan, savedSnapshot]);

  React.useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  React.useEffect(() => {
    if (!activePlan) return;
    const days = activePlan.config.daySchedules;
    if (days.length === 0) return;
    const curDay = days.find((d) => d.date === mapDate) || days[0];
    if (curDay.date !== mapDate) setMapDate(curDay.date);
    if (!curDay.activePeriods.includes(mapPeriod)) {
      setMapPeriod(curDay.activePeriods[0] || 1);
    }
  }, [activePlan, mapDate, mapPeriod]);

  const handleSelectExam = (examId: string) => {
    if (examId === selectedExamId) return;
    if (
      isDirty &&
      !confirm('저장하지 않은 변경사항이 있습니다. 저장하지 않고 다른 시험으로 이동할까요?')
    ) {
      return;
    }
    setSelectedExamId(examId);
    setSelectedDateFilter('all');
    setHighlightedTeacher(null);
    const next = buildPlanForExam(examId, plans);
    setActivePlan(next);
    setSavedSnapshot(next ? JSON.stringify(next) : '');
    if (next?.config.daySchedules[0]) {
      setMapDate(next.config.daySchedules[0].date);
      setMapPeriod(next.config.daySchedules[0].activePeriods[0] || 1);
    }
  };

  const handleCreateCustomExam = () => {
    if (
      isDirty &&
      !confirm('저장하지 않은 변경사항이 있습니다. 저장하지 않고 새 시험 일정을 만들까요?')
    ) {
      return;
    }
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const today = `${y}-${m}-${d}`;
    const customId = `custom-exam-${Date.now()}`;
    const latestPrev = plans.length > 0 ? plans[plans.length - 1] : null;

    const cfg = buildInitialProctorConfig({
      exam: {
        id: customId,
        name: '새 지필평가',
        startDate: today,
        endDate: today,
        targetGrades: [1, 2, 3],
        examPeriods: [1, 2, 3],
        afternoonType: 'dismiss',
      },
      timetableData,
      calendarConfig,
      previousPlan: latestPrev,
    });

    const newPlan: ExamProctorPlan = {
      examId: customId,
      academicYear,
      config: cfg,
      roomAssignments: [],
      hallAssignments: [],
      isPublishedToShare: false,
      updatedAt: new Date().toISOString(),
    };

    setSelectedExamId(customId);
    setActivePlan(newPlan);
    setMapDate(today);
    setMapPeriod(1);
    setSettingsTab('schedule');
    setIsSettingsOpen(true);
  };

  const handleRunAutoSchedule = (targetPlan?: ExamProctorPlan) => {
    const plan = targetPlan || activePlan;
    if (!plan) return;

    const result = generateAutoProctorSchedule({
      config: plan.config,
      timetableData,
      calendarConfig,
      applications,
      existingRoomAssignments: plan.roomAssignments,
      existingHallAssignments: plan.hallAssignments,
    });

    setActivePlan({
      ...plan,
      roomAssignments: result.roomAssignments,
      hallAssignments: result.hallAssignments,
    });

    const postStats = computeTeacherProctorStats(
      poolTeachers,
      plan.config,
      result.roomAssignments,
      result.hallAssignments
    );
    const allCounts = poolTeachers.map((t) => postStats[t]?.totalCount || 0);
    const minC = allCounts.length > 0 ? Math.min(...allCounts) : 0;
    const maxC = allCounts.length > 0 ? Math.max(...allCounts) : 0;
    const freeTeacherCounts = poolTeachers
      .filter((t) => (availableDetails[t]?.available ?? 999) >= maxC)
      .map((t) => postStats[t]?.totalCount || 0);
    const fMin = freeTeacherCounts.length > 0 ? Math.min(...freeTeacherCounts) : minC;
    const fMax = freeTeacherCounts.length > 0 ? Math.max(...freeTeacherCounts) : maxC;

    if (result.unassignedCount > 0) {
      toast({
        variant: 'destructive',
        title: `자동 배정 완료 (미배정 ${result.unassignedCount}건)`,
        description: `배정 범위 ${minC}~${maxC}회 (가용 교시 충분 교사 기준 ${fMin}~${fMax}회)`,
      });
    } else {
      toast({
        title: `시험감독 자동 배정 완료 (${minC}~${maxC}회)`,
        description:
          minC < fMin
            ? `가용 교시 충분 교사는 ${fMin}~${fMax}회로 균등 배정되었습니다. (3학년 수업·출제·복무 교사 제외)`
            : '전 교사 횟수가 균등하게 배정되었습니다. 저장 버튼을 눌러 반영하세요.',
      });
    }
  };

  // 현재 규칙에 맞게 잠금되지 않은 배정(및 규칙과 충돌하는 배정)을 초기화 후 처음부터 균등 재배정
  const handleReassignByRules = (includeLocked = false) => {
    if (!activePlan) return;
    const plan = activePlan;
    const result = generateAutoProctorSchedule({
      config: plan.config,
      timetableData,
      calendarConfig,
      applications,
      existingRoomAssignments: includeLocked ? [] : plan.roomAssignments,
      existingHallAssignments: includeLocked ? [] : plan.hallAssignments,
    });

    // 잠금 유지 시에도 새 규칙과 충돌하는 배정은 비운 뒤 다시 채움
    const { conflictItems } = getScheduleConflictSummary({
      config: plan.config,
      timetableData,
      calendarConfig,
      applications,
      roomAssignments: result.roomAssignments,
      hallAssignments: result.hallAssignments,
    });

    let finalResult = result;
    if (conflictItems.length > 0 && !includeLocked) {
      const conflictDates = new Set(conflictItems.map((c) => `${c.date}_${c.period}_${c.teacherName}`));
      const cleanedRooms = result.roomAssignments.map((r) => {
        const mainBad = r.mainProctor && conflictDates.has(`${r.date}_${r.period}_${r.mainProctor}`);
        const subBad = r.subProctor && conflictDates.has(`${r.date}_${r.period}_${r.subProctor}`);
        if (!mainBad && !subBad) return r;
        return {
          ...r,
          mainProctor: mainBad ? null : r.mainProctor,
          subProctor: subBad ? null : r.subProctor,
          locked: false,
        };
      });
      const cleanedHalls = result.hallAssignments.map((h) => {
        const hasBad = h.proctors.some((p) => p && conflictDates.has(`${h.date}_${h.period}_${p}`));
        if (!hasBad) return h;
        return {
          ...h,
          proctors: h.proctors.map((p) =>
            p && conflictDates.has(`${h.date}_${h.period}_${p}`) ? '' : p
          ),
          locked: false,
        };
      });
      finalResult = generateAutoProctorSchedule({
        config: plan.config,
        timetableData,
        calendarConfig,
        applications,
        existingRoomAssignments: cleanedRooms,
        existingHallAssignments: cleanedHalls,
      });
    }

    setActivePlan({
      ...plan,
      roomAssignments: finalResult.roomAssignments,
      hallAssignments: finalResult.hallAssignments,
    });

    const postStats = computeTeacherProctorStats(
      poolTeachers,
      plan.config,
      finalResult.roomAssignments,
      finalResult.hallAssignments
    );
    const allCounts = poolTeachers.map((t) => postStats[t]?.totalCount || 0);
    const minC = allCounts.length > 0 ? Math.min(...allCounts) : 0;
    const maxC = allCounts.length > 0 ? Math.max(...allCounts) : 0;
    const freeTeacherCounts = poolTeachers
      .filter((t) => (availableDetails[t]?.available ?? 999) >= maxC)
      .map((t) => postStats[t]?.totalCount || 0);
    const fMin = freeTeacherCounts.length > 0 ? Math.min(...freeTeacherCounts) : minC;
    const fMax = freeTeacherCounts.length > 0 ? Math.max(...freeTeacherCounts) : maxC;

    if (finalResult.unassignedCount > 0) {
      toast({
        variant: 'destructive',
        title: `규칙 기반 재배정 완료 (미배정 ${finalResult.unassignedCount}건)`,
        description: `배정 범위 ${minC}~${maxC}회 (가용 교시 충분 교사 기준 ${fMin}~${fMax}회)`,
      });
    } else {
      toast({
        title: `규칙 기반 재배정 완료 (${minC}~${maxC}회)`,
        description:
          minC < fMin
            ? `가용 교시 충분 교사는 ${fMin}~${fMax}회로 균등 배정되었습니다.`
            : '전 교사 횟수가 균등하게 배정되었습니다. 저장 버튼을 눌러 반영하세요.',
      });
    }
  };

  // 공유링크 옆 휴지통: 도면·과목·복무 설정은 유지하고 배정된 감독 데이터만 초기화
  const handleClearAssignmentsOnly = () => {
    if (!activePlan) return;
    if (
      !confirm(
        '자동·수동으로 배정된 감독 데이터(정·부·복도감독)만 초기화할까요?\n편집한 도면과 과목·복무 설정은 그대로 유지됩니다.'
      )
    ) {
      return;
    }
    setActivePlan({
      ...activePlan,
      roomAssignments: [],
      hallAssignments: [],
    });
    toast({
      title: '배정된 감독 데이터만 초기화했습니다.',
      description: '도면·과목·복무 설정은 유지되었습니다. 저장 버튼으로 반영할 수 있습니다.',
    });
  };

  const handleSavePlan = async (overridePlan?: ExamProctorPlan, forceOverwrite = false) => {
    const target = overridePlan || activePlan;
    if (!target) return;
    setIsSaving(true);
    try {
      const res = await saveExamProctorPlanAction(target, { forceOverwrite });
      if (!res.success || !res.data) {
        if (res.conflict) {
          if (confirm(`${res.error}\n\n현재 화면의 내용으로 덮어쓰시겠습니까?`)) {
            await handleSavePlan(target, true);
            return;
          }
        }
        toast({
          variant: 'destructive',
          title: '저장 실패',
          description: res.error,
        });
        return;
      }
      setPlans(res.data);
      const refreshed = res.data.find((p) => p.examId === target.examId);
      if (refreshed) {
        setActivePlan(refreshed);
        setSavedSnapshot(JSON.stringify(refreshed));
      } else {
        setSavedSnapshot(JSON.stringify(target));
      }
      toast({ title: '시험감독 시간표가 저장되었습니다.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeletePlan = async () => {
    if (!activePlan) return;
    if (!confirm(`'${activePlan.config.examName}' 배정표를 삭제하시겠습니까?`)) return;
    const res = await deleteExamProctorPlanAction(academicYear, activePlan.examId);
    if (res.success && res.data) {
      setPlans(res.data);
      const nextId = res.data[0]?.examId || calendarExams[0]?.id || '';
      setSelectedExamId(nextId);
      const nextPlan = nextId ? buildPlanForExam(nextId, res.data) : null;
      setActivePlan(nextPlan);
      setSavedSnapshot(nextPlan ? JSON.stringify(nextPlan) : '');
      toast({ title: '삭제되었습니다.' });
    }
  };

  const handleToggleShare = async (checked: boolean) => {
    if (!activePlan) return;
    const nextPlan: ExamProctorPlan = {
      ...activePlan,
      isPublishedToShare: checked,
    };
    setActivePlan(nextPlan);
    await handleSavePlan(nextPlan);
  };

  const handleCopyShareLink = async () => {
    const url = `${window.location.origin}/share/exam-proctor`;
    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: '외부 공유 링크가 복사되었습니다.',
        description: '접속 시 오늘 날짜에 해당하는 시험 시간표만 공개됩니다.',
      });
    } catch {
      prompt('아래 공유 링크를 복사하세요:', url);
    }
  };

  const handleExportExcel = async () => {
    if (!activePlan) return;
    setIsExporting(true);
    try {
      const res = await exportExamProctorExcelAction(activePlan, timetableData);
      if (!res.success || !res.data) {
        toast({
          variant: 'destructive',
          title: '엑셀 다운로드 실패',
          description: res.error,
        });
        return;
      }
      const byteChars = atob(res.data);
      const byteNums = new Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteNums[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([new Uint8Array(byteNums)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.fileName || '시험감독배정표.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  const poolTeachers = React.useMemo(
    () => (activePlan ? getEffectiveProctorPool(timetableData, activePlan.config) : []),
    [activePlan, timetableData]
  );

  const activeFloors = React.useMemo(
    () => (activePlan?.config.floors || []).filter((f) => f.proctorCount > 0),
    [activePlan]
  );

  const allDisplayTeachers = React.useMemo(() => {
    if (!activePlan) return [];
    return Array.from(
      new Set([...poolTeachers, ...(activePlan.config.excludedTeachers || [])])
    ).sort((a, b) => a.localeCompare(b, 'ko-KR'));
  }, [activePlan, poolTeachers]);

  const statsMap = React.useMemo(() => {
    if (!activePlan) return {};
    return computeTeacherProctorStats(
      allDisplayTeachers,
      activePlan.config,
      activePlan.roomAssignments,
      activePlan.hallAssignments
    );
  }, [activePlan, allDisplayTeachers]);

  const sortedStatsList = React.useMemo(() => {
    const list = Object.values(statsMap).filter(
      (s) => !teacherSearch.trim() || s.teacherName.includes(teacherSearch.trim())
    );
    return list.sort((a, b) => {
      if (teacherSort === 'asc') {
        if (a.totalCount !== b.totalCount) return a.totalCount - b.totalCount;
      } else if (teacherSort === 'desc') {
        if (a.totalCount !== b.totalCount) return b.totalCount - a.totalCount;
      }
      return a.teacherName.localeCompare(b.teacherName, 'ko-KR');
    });
  }, [statsMap, teacherSearch, teacherSort]);

  const availableDetails = React.useMemo(() => {
    if (!activePlan) return {};
    return computeTeacherAvailableDetails({
      poolTeachers,
      config: activePlan.config,
      timetableData,
      calendarConfig,
      applications,
    });
  }, [activePlan, poolTeachers, timetableData, calendarConfig, applications]);

  const conflictSummary = React.useMemo(() => {
    if (
      !activePlan ||
      (activePlan.roomAssignments.length === 0 && activePlan.hallAssignments.length === 0)
    ) {
      return { conflictCount: 0, conflictItems: [] };
    }
    return getScheduleConflictSummary({
      config: activePlan.config,
      timetableData,
      calendarConfig,
      applications,
      roomAssignments: activePlan.roomAssignments,
      hallAssignments: activePlan.hallAssignments,
    });
  }, [activePlan, timetableData, calendarConfig, applications]);

  const excludedTeachersInStats = React.useMemo(() => {
    if (!activePlan) return [];
    const q = teacherSearch.trim();
    return [...(activePlan.config.excludedTeachers || [])]
      .filter((t) => !q || t.includes(q))
      .sort((a, b) => a.localeCompare(b, 'ko-KR'));
  }, [activePlan, teacherSearch]);

  const updateConfigInline = (updater: (cfg: ExamProctorConfig) => ExamProctorConfig) => {
    setActivePlan((prev) => (prev ? { ...prev, config: updater(prev.config) } : prev));
  };

  const allInlineDepartments = React.useMemo(() => {
    if (!activePlan) return [];
    const set = new Set<string>();
    activePlan.config.targetGrades.forEach((g) => {
      getDepartmentsForGrade(timetableData, activePlan.config, g).forEach((d) => set.add(d));
    });
    return sortDepartments(set);
  }, [activePlan, timetableData]);

  const updateInlineSlotSubject = (
    grade: number,
    patch: Partial<{ mode: 'exam' | 'self_study' | 'none'; subjectName: string; authorTeachers: string[]; noExamClasses: string[] }>,
    deptName?: string
  ) => {
    updateConfigInline((cfg) => {
      const key = deptName ? `${mapDate}_${mapPeriod}_${grade}_${deptName}` : `${mapDate}_${mapPeriod}_${grade}`;
      const cur = getSlotSubjectSetting(mapDate, mapPeriod, grade, cfg, deptName);
      const nextSubjects = {
        ...(cfg.slotSubjects || {}),
        [key]: { ...cur, ...patch },
      };
      if (!deptName) {
        const prefix = `${mapDate}_${mapPeriod}_${grade}_`;
        Object.keys(nextSubjects).forEach((k) => {
          if (k.startsWith(prefix)) delete nextSubjects[k];
        });
      }
      return {
        ...cfg,
        slotSubjects: nextSubjects,
      };
    });
  };

  const handleToggleInlineAuthor = (grade: number, teacherName: string, deptName?: string) => {
    if (!activePlan) return;
    const cur = getSlotSubjectSetting(mapDate, mapPeriod, grade, activePlan.config, deptName);
    const exists = cur.authorTeachers.includes(teacherName);
    const nextAuthors = exists
      ? cur.authorTeachers.filter((t) => t !== teacherName)
      : [...cur.authorTeachers, teacherName];
    updateInlineSlotSubject(grade, { authorTeachers: nextAuthors }, deptName);
  };

  const handleToggleRoomNoExam = (classCode: string, grade: number, deptName?: string) => {
    if (!activePlan) return;
    const cur = getSlotSubjectSetting(mapDate, mapPeriod, grade, activePlan.config, deptName);
    if (cur.mode === 'none') return;
    const exists = cur.noExamClasses.includes(classCode);
    const nextNoExam = exists
      ? cur.noExamClasses.filter((c) => c !== classCode)
      : [...cur.noExamClasses, classCode];
    updateInlineSlotSubject(grade, { noExamClasses: nextNoExam }, deptName);
  };

  const handleToggleTeacherExcluded = (teacherName: string) => {
    updateConfigInline((cfg) => {
      const list = cfg.excludedTeachers || [];
      const exists = list.includes(teacherName);
      return {
        ...cfg,
        excludedTeachers: exists ? list.filter((t) => t !== teacherName) : [...list, teacherName],
      };
    });
  };

  const handleToggleTeacherDailyAbsent = (teacherName: string, date: string) => {
    updateConfigInline((cfg) => {
      const cur = cfg.dailyAbsentTeachers?.[date] || [];
      const exists = cur.includes(teacherName);
      return {
        ...cfg,
        dailyAbsentTeachers: {
          ...(cfg.dailyAbsentTeachers || {}),
          [date]: exists ? cur.filter((t) => t !== teacherName) : [...cur, teacherName],
        },
      };
    });
  };

  const handleCyclePeriodLeaveState = (
    teacherName: string,
    date: string,
    period: number,
    hasNonExamClass: boolean
  ) => {
    if (!hasNonExamClass) {
      handleToggleTeacherSlotAbsent(teacherName, date, period);
      return;
    }

    updateConfigInline((cfg) => {
      const key = `${date}_${period}`;
      const curAbs = cfg.slotAbsentTeachers?.[key] || [];
      const curOv = cfg.overrideNonExamSlots?.[key] || [];
      const isAbs = curAbs.includes(teacherName);
      const isOv = curOv.includes(teacherName);

      // 1) 타학년 자동부재 -> 2) 체험·감독가능
      if (!isOv && !isAbs) {
        return {
          ...cfg,
          overrideNonExamSlots: {
            ...(cfg.overrideNonExamSlots || {}),
            [key]: [...curOv, teacherName],
          },
        };
      }
      // 2) 체험·감독가능 -> 3) 수동 부재
      if (isOv && !isAbs) {
        return {
          ...cfg,
          overrideNonExamSlots: {
            ...(cfg.overrideNonExamSlots || {}),
            [key]: curOv.filter((t) => t !== teacherName),
          },
          slotAbsentTeachers: {
            ...(cfg.slotAbsentTeachers || {}),
            [key]: [...curAbs, teacherName],
          },
        };
      }
      // 3) 수동 부재 -> 1) 타학년 자동부재
      return {
        ...cfg,
        slotAbsentTeachers: {
          ...(cfg.slotAbsentTeachers || {}),
          [key]: curAbs.filter((t) => t !== teacherName),
        },
      };
    });
  };

  const unaddedNonTimetableStaff = React.useMemo(() => {
    if (!activePlan) return [];
    const ttSet = new Set(timetableData.teachers.map((t) => t.teacherName));
    const extraSet = new Set(activePlan.config.extraTeachers || []);
    return staffNames
      .filter((n) => !ttSet.has(n) && !extraSet.has(n))
      .sort((a, b) => a.localeCompare(b, 'ko-KR'));
  }, [activePlan, timetableData.teachers, staffNames]);

  const handleToggleSubOnlyTeacher = (teacherName: string) => {
    updateConfigInline((cfg) => {
      const list = cfg.subOnlyTeachers || [];
      const exists = list.includes(teacherName);
      return {
        ...cfg,
        subOnlyTeachers: exists ? list.filter((t) => t !== teacherName) : [...list, teacherName],
      };
    });
  };

  const handleToggleHallPoolTeacher = (teacherName: string) => {
    updateConfigInline((cfg) => {
      const list = cfg.hallProctorPool || [];
      const exists = list.includes(teacherName);
      return {
        ...cfg,
        hallProctorPool: exists ? list.filter((t) => t !== teacherName) : [...list, teacherName],
      };
    });
  };

  const handleClearHallPool = () => {
    updateConfigInline((cfg) => ({
      ...cfg,
      hallProctorPool: [],
    }));
  };

  const handleAddExtraStaff = (teacherName: string, subOnly = true) => {
    updateConfigInline((cfg) => {
      const extras = cfg.extraTeachers || [];
      const subs = cfg.subOnlyTeachers || [];
      return {
        ...cfg,
        extraTeachers: extras.includes(teacherName) ? extras : [...extras, teacherName],
        subOnlyTeachers:
          subOnly && !subs.includes(teacherName) ? [...subs, teacherName] : subs,
      };
    });
  };

  const handleRemoveExtraStaff = (teacherName: string) => {
    updateConfigInline((cfg) => ({
      ...cfg,
      extraTeachers: (cfg.extraTeachers || []).filter((t) => t !== teacherName),
      subOnlyTeachers: (cfg.subOnlyTeachers || []).filter((t) => t !== teacherName),
    }));
  };

  const handleToggleTeacherSlotAbsent = (teacherName: string, date: string, period: number) => {
    updateConfigInline((cfg) => {
      const key = `${date}_${period}`;
      const cur = cfg.slotAbsentTeachers?.[key] || [];
      const exists = cur.includes(teacherName);
      return {
        ...cfg,
        slotAbsentTeachers: {
          ...(cfg.slotAbsentTeachers || {}),
          [key]: exists ? cur.filter((t) => t !== teacherName) : [...cur, teacherName],
        },
      };
    });
  };

  const summaryMetrics = React.useMemo(() => {
    if (!activePlan) return { totalSlots: 0, filledSlots: 0, minCount: 0, maxCount: 0 };
    let totalSlots = 0;
    let filledSlots = 0;

    activePlan.roomAssignments.forEach((r) => {
      if (r.mode === 'none') return;
      const dayRooms = getRoomLayoutsForDate(timetableData, activePlan.config, r.date);
      const roomCfg = dayRooms.find((x) => x.classCode === r.classCode);
      const setting = getSlotSubjectSetting(
        r.date,
        r.period,
        r.grade,
        activePlan.config,
        r.deptName
      );
      const need =
        roomCfg?.proctorCountOverride ??
        (setting.mode === 'self_study'
          ? activePlan.config.selfStudyProctorsPerRoom
          : activePlan.config.proctorsPerRoom);
      if (need >= 1) {
        totalSlots += 1;
        if (r.mainProctor) filledSlots += 1;
      }
      if (need >= 2) {
        totalSlots += 1;
        if (r.subProctor) filledSlots += 1;
      }
    });

    activePlan.hallAssignments.forEach((h) => {
      const cfgFloor = activePlan.config.floors.find((f) => f.id === h.floorId);
      const need = cfgFloor?.proctorCount || 0;
      totalSlots += need;
      filledSlots += h.proctors.filter(Boolean).length;
    });

    const counts = poolTeachers.map((t) => statsMap[t]?.totalCount || 0);
    const minCount = counts.length > 0 ? Math.min(...counts) : 0;
    const maxCount = counts.length > 0 ? Math.max(...counts) : 0;

    return { totalSlots, filledSlots, minCount, maxCount };
  }, [activePlan, poolTeachers, statsMap, timetableData]);

  const pickerCandidates = React.useMemo(() => {
    if (!activePlan || !pickerTarget) return [];
    const role = pickerTarget.kind === 'room' ? pickerTarget.role : 'hall';
    const id =
      pickerTarget.kind === 'room'
        ? `${pickerTarget.date}_${pickerTarget.period}_${pickerTarget.classCode}`
        : `${pickerTarget.date}_${pickerTarget.period}_${pickerTarget.floorId}`;

    return getProctorCandidatesForSlot({
      role,
      date: pickerTarget.date,
      period: pickerTarget.period,
      classCode: pickerTarget.kind === 'room' ? pickerTarget.classCode : undefined,
      ignoreTarget: {
        type: role,
        id,
        slotIndex: pickerTarget.kind === 'hall' ? pickerTarget.slotIndex : undefined,
      },
      config: activePlan.config,
      timetableData,
      calendarConfig,
      applications,
      roomAssignments: activePlan.roomAssignments,
      hallAssignments: activePlan.hallAssignments,
    }).filter((c) => !pickerSearch.trim() || c.teacherName.includes(pickerSearch.trim()));
  }, [activePlan, pickerTarget, timetableData, calendarConfig, applications, pickerSearch]);

  const handleAssignFromPicker = (teacherName: string | null) => {
    if (!activePlan || !pickerTarget) return;

    if (pickerTarget.kind === 'room') {
      const nextRooms: RoomProctorAssignment[] = activePlan.roomAssignments.map((r) => {
        if (
          r.date === pickerTarget.date &&
          r.period === pickerTarget.period &&
          r.classCode === pickerTarget.classCode
        ) {
          if (pickerTarget.role === 'room-main') {
            return { ...r, mainProctor: teacherName, locked: true };
          }
          return { ...r, subProctor: teacherName, locked: true };
        }
        return r;
      });
      setActivePlan({ ...activePlan, roomAssignments: nextRooms });
    } else {
      const exists = activePlan.hallAssignments.some(
        (h) =>
          h.date === pickerTarget.date &&
          h.period === pickerTarget.period &&
          h.floorId === pickerTarget.floorId
      );
      const nextHalls: HallProctorAssignment[] = exists
        ? activePlan.hallAssignments.map((h) => {
            if (
              h.date === pickerTarget.date &&
              h.period === pickerTarget.period &&
              h.floorId === pickerTarget.floorId
            ) {
              const nextProctors = [...h.proctors];
              nextProctors[pickerTarget.slotIndex] = teacherName || '';
              return { ...h, proctors: nextProctors, locked: true };
            }
            return h;
          })
        : [
            ...activePlan.hallAssignments,
            (() => {
              const proctors: string[] = [];
              proctors[pickerTarget.slotIndex] = teacherName || '';
              return {
                date: pickerTarget.date,
                period: pickerTarget.period,
                floorId: pickerTarget.floorId,
                floorName: pickerTarget.floorName,
                proctors: proctors.map((p) => p || ''),
                locked: true,
              };
            })(),
          ];

      if (isEditingLayout) {
        updateEditingFloors((floors) =>
          floors.map((f) => {
            if (f.id !== pickerTarget.floorId) return f;
            const nextPresets = [...(f.presetProctors || [])];
            nextPresets[pickerTarget.slotIndex] = teacherName || null;
            return { ...f, presetProctors: nextPresets };
          })
        );
      }

      setActivePlan((prev) => (prev ? { ...prev, hallAssignments: nextHalls } : prev));
    }

    setPickerTarget(null);
    setPickerSearch('');
  };

  const handleToggleRoomLock = (date: string, period: number, classCode: string) => {
    if (!activePlan) return;
    setActivePlan({
      ...activePlan,
      roomAssignments: activePlan.roomAssignments.map((r) =>
        r.date === date && r.period === period && r.classCode === classCode
          ? { ...r, locked: !r.locked }
          : r
      ),
    });
  };

  const handleToggleHallLock = (date: string, period: number, floorId: string) => {
    if (!activePlan) return;
    setActivePlan({
      ...activePlan,
      hallAssignments: activePlan.hallAssignments.map((h) =>
        h.date === date && h.period === period && h.floorId === floorId
          ? { ...h, locked: !h.locked }
          : h
      ),
    });
  };

  const visibleDays = React.useMemo(() => {
    if (!activePlan) return [];
    const sorted = [...activePlan.config.daySchedules].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    if (selectedDateFilter === 'all') return sorted;
    return sorted.filter((d) => d.date === selectedDateFilter);
  }, [activePlan, selectedDateFilter]);

  const currentMapDaySchedule = activePlan?.config.daySchedules.find((d) => d.date === mapDate);
  const currentMapFloors = React.useMemo(
    () =>
      activePlan
        ? getFloorsForDate(
            timetableData,
            activePlan.config,
            isEditingLayout && layoutScope !== 'common' ? layoutScope : mapDate
          )
        : [],
    [activePlan, timetableData, mapDate, isEditingLayout, layoutScope]
  );

  // WYSIWYG 도면 편집 헬퍼
  const updateEditingFloors = React.useCallback(
    (updater: (floors: typeof currentMapFloors) => typeof currentMapFloors) => {
      setActivePlan((prev) => {
        if (!prev) return prev;
        const targetScope = isEditingLayout ? layoutScope : 'common';
        if (targetScope === 'common') {
          const base = getFloorsForDate(timetableData, prev.config);
          const nextFloors = updater(JSON.parse(JSON.stringify(base)));
          return { ...prev, config: { ...prev.config, floors: nextFloors } };
        }
        const base = getFloorsForDate(timetableData, prev.config, targetScope);
        const nextFloors = updater(JSON.parse(JSON.stringify(base)));
        return {
          ...prev,
          config: {
            ...prev.config,
            dailyFloorLayouts: {
              ...(prev.config.dailyFloorLayouts || {}),
              [targetScope]: nextFloors,
            },
          },
        };
      });
    },
    [isEditingLayout, layoutScope, timetableData]
  );

  const handleMoveSlot = (
    fromFloorId: string,
    fromSlotId: string,
    toFloorId: string,
    toSlotId?: string
  ) => {
    updateEditingFloors((floors) => {
      const fromFloor = floors.find((f) => f.id === fromFloorId);
      const toFloor = floors.find((f) => f.id === toFloorId);
      if (!fromFloor || !toFloor) return floors;

      const fromSlots = [...(fromFloor.slots || [])];
      const fromIdx = fromSlots.findIndex((s) => s.id === fromSlotId);
      if (fromIdx === -1) return floors;
      const [moved] = fromSlots.splice(fromIdx, 1);
      fromFloor.slots = fromSlots;

      const toSlots = fromFloorId === toFloorId ? fromSlots : [...(toFloor.slots || [])];
      if (toSlotId) {
        const toIdx = toSlots.findIndex((s) => s.id === toSlotId);
        if (toIdx !== -1) {
          toSlots.splice(toIdx, 0, moved);
        } else {
          toSlots.push(moved);
        }
      } else {
        toSlots.push(moved);
      }
      toFloor.slots = toSlots;
      return floors;
    });
  };

  const handleSwapRoomClick = (classCode: string) => {
    if (!swapSourceClassCode) {
      setSwapSourceClassCode(classCode);
      return;
    }
    if (swapSourceClassCode === classCode) {
      setSwapSourceClassCode(null);
      return;
    }
    updateEditingFloors((floors) => {
      let physA = swapSourceClassCode;
      let physB = classCode;
      floors.forEach((f) =>
        (f.slots || []).forEach((s) => {
          if (s.kind === 'exam_room' && s.classCode === swapSourceClassCode) {
            physA = s.physicalRoom || s.classCode;
          }
          if (s.kind === 'exam_room' && s.classCode === classCode) {
            physB = s.physicalRoom || s.classCode;
          }
        })
      );
      return floors.map((f) => ({
        ...f,
        slots: (f.slots || []).map((s) => {
          if (s.kind !== 'exam_room') return s;
          if (s.classCode === swapSourceClassCode) return { ...s, physicalRoom: physB };
          if (s.classCode === classCode) return { ...s, physicalRoom: physA };
          return s;
        }),
      }));
    });
    toast({
      title: '1:1 교실 교환 완료',
      description: `${formatRoomDisplayParts(swapSourceClassCode).fullLabel} ↔ ${formatRoomDisplayParts(classCode).fullLabel}`,
    });
    setSwapSourceClassCode(null);
  };

  const handleToggleHallPin = (floorId: string, slotId: string) => {
    updateEditingFloors((floors) =>
      floors.map((f) => {
        if (f.id !== floorId) return f;
        const slots = [...(f.slots || [])];
        const target = slots.find((s) => s.id === slotId);
        if (!target) return f;

        if (target.hallPinIndex !== null && target.hallPinIndex !== undefined) {
          const removedIdx = target.hallPinIndex;
          const nextSlots = slots.map((s) => {
            if (s.id === slotId) return { ...s, hallPinIndex: null };
            if (
              s.hallPinIndex !== null &&
              s.hallPinIndex !== undefined &&
              s.hallPinIndex > removedIdx
            ) {
              return { ...s, hallPinIndex: s.hallPinIndex - 1 };
            }
            return s;
          });
          const nextCount = Math.max(0, (f.proctorCount || 1) - 1);
          const nextLabels = [...(f.positionLabels || [])];
          nextLabels.splice(removedIdx, 1);
          const nextPresets = [...(f.presetProctors || [])];
          nextPresets.splice(removedIdx, 1);
          return {
            ...f,
            proctorCount: nextCount,
            positionLabels: nextLabels,
            presetProctors: nextPresets,
            slots: nextSlots,
          };
        }

        const nextIdx = f.proctorCount || 0;
        const roomLabel = formatRoomDisplayParts(target.classCode, target.deptName).fullLabel;
        return {
          ...f,
          proctorCount: nextIdx + 1,
          positionLabels: [...(f.positionLabels || []), `${f.floorName}(${roomLabel})`],
          presetProctors: [...(f.presetProctors || []), null],
          slots: slots.map((s) => (s.id === slotId ? { ...s, hallPinIndex: nextIdx } : s)),
        };
      })
    );
  };

  const handleChangeSlotSpan = (floorId: string, slotId: string, delta: -1 | 1) => {
    updateEditingFloors((floors) =>
      floors.map((f) =>
        f.id !== floorId
          ? f
          : {
              ...f,
              slots: (f.slots || []).map((s) =>
                s.id === slotId
                  ? { ...s, span: Math.max(1, Math.min(8, (s.span || 1) + delta)) }
                  : s
              ),
            }
      )
    );
  };

  const handleToggleRoomCountOverride = (floorId: string, slotId: string) => {
    updateEditingFloors((floors) =>
      floors.map((f) =>
        f.id !== floorId
          ? f
          : {
              ...f,
              slots: (f.slots || []).map((s) => {
                if (s.id !== slotId) return s;
                const next =
                  s.proctorCountOverride === undefined
                    ? 1
                    : s.proctorCountOverride === 1
                      ? 2
                      : undefined;
                return { ...s, proctorCountOverride: next };
              }),
            }
      )
    );
  };

  const handleDeleteSlot = (floorId: string, slotId: string) => {
    updateEditingFloors((floors) =>
      floors.map((f) => {
        if (f.id !== floorId) return f;
        const slots = f.slots || [];
        const target = slots.find((s) => s.id === slotId);
        const remaining = slots.filter((s) => s.id !== slotId);

        if (target && target.hallPinIndex !== null && target.hallPinIndex !== undefined) {
          const removedIdx = target.hallPinIndex;
          const nextSlots = remaining.map((s) =>
            s.hallPinIndex !== null && s.hallPinIndex !== undefined && s.hallPinIndex > removedIdx
              ? { ...s, hallPinIndex: s.hallPinIndex - 1 }
              : s
          );
          const nextLabels = [...(f.positionLabels || [])];
          nextLabels.splice(removedIdx, 1);
          const nextPresets = [...(f.presetProctors || [])];
          nextPresets.splice(removedIdx, 1);
          return {
            ...f,
            proctorCount: Math.max(0, (f.proctorCount || 1) - 1),
            positionLabels: nextLabels,
            presetProctors: nextPresets,
            slots: nextSlots,
          };
        }

        return { ...f, slots: remaining };
      })
    );
  };

  const handleUpdateFacilityLabel = (floorId: string, slotId: string, label: string) => {
    updateEditingFloors((floors) =>
      floors.map((f) =>
        f.id !== floorId
          ? f
          : {
              ...f,
              slots: (f.slots || []).map((s) =>
                s.id === slotId ? { ...s, facilityLabel: label } : s
              ),
            }
      )
    );
  };

  const handleSwapSlotClass = (floorId: string, slotId: string, targetClassCode: string) => {
    let swappedSourceLabel = '';
    let swappedTargetLabel = '';

    updateEditingFloors((floors) => {
      let sourceSlot: NonNullable<typeof floors[number]['slots']>[number] | undefined;
      let targetSlot: NonNullable<typeof floors[number]['slots']>[number] | undefined;

      floors.forEach((f) => {
        (f.slots || []).forEach((s) => {
          if (f.id === floorId && s.id === slotId) sourceSlot = s;
          if (s.kind === 'exam_room' && s.classCode === targetClassCode) targetSlot = s;
        });
      });

      if (!sourceSlot || !targetSlot || sourceSlot.id === targetSlot.id) return floors;

      swappedSourceLabel = formatRoomDisplayParts(
        sourceSlot.classCode,
        sourceSlot.deptName
      ).fullLabel;
      swappedTargetLabel = formatRoomDisplayParts(
        targetSlot.classCode,
        targetSlot.deptName
      ).fullLabel;

      const srcMeta = {
        classCode: sourceSlot.classCode,
        deptName: sourceSlot.deptName,
        grade: sourceSlot.grade,
        useAsExamRoom: sourceSlot.useAsExamRoom,
      };
      const tgtMeta = {
        classCode: targetSlot.classCode,
        deptName: targetSlot.deptName,
        grade: targetSlot.grade,
        useAsExamRoom: targetSlot.useAsExamRoom,
      };

      return floors.map((f) => ({
        ...f,
        slots: (f.slots || []).map((s) => {
          if (s.id === sourceSlot!.id) {
            return { ...s, ...tgtMeta };
          }
          if (s.id === targetSlot!.id) {
            return { ...s, ...srcMeta };
          }
          return s;
        }),
      }));
    });

    if (swappedSourceLabel && swappedTargetLabel) {
      toast({
        title: '학반 위치 맞교환 완료',
        description: `${swappedSourceLabel} ↔ ${swappedTargetLabel}`,
      });
    }
  };

  const handleToggleUseAsExamRoom = (floorId: string, slotId: string) => {
    updateEditingFloors((floors) =>
      floors.map((f) => {
        if (f.id !== floorId) return f;
        const slots = f.slots || [];
        const target = slots.find((s) => s.id === slotId);
        if (!target) return f;

        const nextActive = !isSlotActiveExamRoom(target);
        let removedIdx: number | null = null;
        if (!nextActive && target.hallPinIndex !== null && target.hallPinIndex !== undefined) {
          removedIdx = target.hallPinIndex;
        }

        const nextSlots = slots.map((s) => {
          if (s.id === slotId) {
            return {
              ...s,
              useAsExamRoom: nextActive,
              hallPinIndex: nextActive ? s.hallPinIndex : null,
            };
          }
          if (
            removedIdx !== null &&
            s.hallPinIndex !== null &&
            s.hallPinIndex !== undefined &&
            s.hallPinIndex > removedIdx
          ) {
            return { ...s, hallPinIndex: s.hallPinIndex - 1 };
          }
          return s;
        });

        if (removedIdx !== null) {
          const nextLabels = [...(f.positionLabels || [])];
          nextLabels.splice(removedIdx, 1);
          const nextPresets = [...(f.presetProctors || [])];
          nextPresets.splice(removedIdx, 1);
          return {
            ...f,
            proctorCount: Math.max(0, (f.proctorCount || 1) - 1),
            positionLabels: nextLabels,
            presetProctors: nextPresets,
            slots: nextSlots,
          };
        }

        return { ...f, slots: nextSlots };
      })
    );
  };

  const handleBulkToggleGradeExamRooms = (grade: number, active: boolean) => {
    updateEditingFloors((floors) =>
      floors.map((f) => {
        const nextSlots = (f.slots || []).map((s) =>
          s.kind === 'exam_room' && s.grade === grade
            ? {
                ...s,
                useAsExamRoom: active,
                hallPinIndex: active ? s.hallPinIndex : null,
              }
            : s
        );

        // 남은 핀 인덱스 재정렬
        const remainingPins = nextSlots
          .map((s) => s.hallPinIndex)
          .filter((v): v is number => v !== null && v !== undefined)
          .sort((a, b) => a - b);

        if (remainingPins.length === 0) {
          return {
            ...f,
            proctorCount: 0,
            positionLabels: [],
            presetProctors: [],
            slots: nextSlots,
          };
        }

        const indexMap = new Map<number, number>();
        remainingPins.forEach((oldIdx, newIdx) => indexMap.set(oldIdx, newIdx));

        return {
          ...f,
          proctorCount: remainingPins.length,
          positionLabels: remainingPins.map(
            (oldIdx, newIdx) => f.positionLabels?.[oldIdx] || `${f.floorName} ${newIdx + 1}`
          ),
          presetProctors: remainingPins.map((oldIdx) => f.presetProctors?.[oldIdx] ?? null),
          slots: nextSlots.map((s) =>
            s.hallPinIndex !== null && s.hallPinIndex !== undefined
              ? { ...s, hallPinIndex: indexMap.get(s.hallPinIndex) ?? null }
              : s
          ),
        };
      })
    );
  };

  const handleAddQuickSlot = (
    kind: 'exam_room' | 'facility',
    label: string,
    grade = 0,
    deptName = ''
  ) => {
    const targetFloorId = quickAddFloorId || currentMapFloors[0]?.id || 'floor-2';
    updateEditingFloors((floors) =>
      floors.map((f) => {
        if (f.id !== targetFloorId) return f;
        const newSlot =
          kind === 'facility'
            ? {
                id: `slot-fac-${Date.now()}`,
                kind: 'facility' as const,
                span: label.includes('교무실') || label.includes('3학년') ? 3 : 1,
                facilityLabel: label,
              }
            : {
                id: `slot-${label}-${Date.now()}`,
                kind: 'exam_room' as const,
                span: 1,
                classCode: label,
                physicalRoom: label,
                grade,
                deptName,
                proctorCountOverride: label.includes('별도') ? (1 as const) : undefined,
              };
        return { ...f, slots: [...(f.slots || []), newSlot] };
      })
    );
  };

  const unplacedTimetableClasses = React.useMemo(() => {
    if (!activePlan) return [];
    const placed = new Set<string>();
    currentMapFloors.forEach((f) =>
      (f.slots || []).forEach((s) => {
        if (s.kind === 'exam_room' && s.classCode) {
          placed.add(normalizeClassKey(s.classCode));
        }
      })
    );
    const gradeSet = new Set(activePlan.config.targetGrades);
    const seen = new Set<string>();
    return timetableData.classes.filter((c) => {
      if (!gradeSet.has(c.grade)) return false;
      const key = normalizeClassKey(c.classCode);
      if (!key || placed.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [activePlan, currentMapFloors, timetableData.classes]);

  return (
    <div className="flex flex-col gap-4 sm:gap-5 w-full pt-1 pb-20 sm:pb-16 print:p-0 print:m-0 print:pt-0 print:pb-0">
      {/* 1. 상단 표준 헤더 (인쇄 시 숨김) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between shrink-0 px-1 gap-3 print:hidden">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl bg-blue-50 flex items-center justify-center border border-blue-100 shrink-0">
              <ClipboardList className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600" />
            </div>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight text-slate-900 leading-tight">
              시험감독 시간표
            </h2>
            <span className="text-[10px] sm:text-[11px] bg-blue-600 text-white px-2.5 py-0.5 rounded-full font-black whitespace-nowrap">
              {academicYear}학년도
            </span>
            {activePlan?.isPublishedToShare && (
              <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] bg-emerald-600 text-white px-2.5 py-0.5 rounded-full font-bold whitespace-nowrap">
                <Eye className="h-3 w-3" /> 당일 외부공유 ON
              </span>
            )}
          </div>
          <p className="text-slate-500 text-[11px] sm:text-xs font-medium">
            층별 시험실 배치도 위에서 정·부·복도감독을 직관적으로 배정하고 오늘 일정만 외부로 공유합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
          <Select value={selectedExamId} onValueChange={handleSelectExam}>
            <SelectTrigger className="h-8 sm:h-9 w-48 rounded-xl bg-white border-slate-200 text-xs font-bold">
              <SelectValue placeholder="고사 선택" />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {examOptions.map((opt) => (
                <SelectItem key={opt.id} value={opt.id} className="text-xs">
                  {opt.name} {opt.hasSaved ? '✓' : '(미배정)'}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCreateCustomExam}
            className="h-8 sm:h-9 px-2.5 rounded-xl border-slate-200/80 text-xs font-bold gap-1"
          >
            <Plus className="h-3.5 w-3.5" /> 새 시험
          </Button>

          {activePlan && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSettingsTab('schedule');
                  setIsSettingsOpen(true);
                }}
                className="h-8 sm:h-9 px-3 rounded-xl border-slate-200/80 text-xs font-bold gap-1.5"
              >
                <Settings2 className="h-3.5 w-3.5" /> 설정
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => handleRunAutoSchedule()}
                className="h-8 sm:h-9 px-3 rounded-xl text-xs font-bold gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                title="수동/잠금 배정은 유지하고 미잠금·빈 자리를 현재 규칙에 맞춰 자동 배정"
              >
                <Zap className="h-3.5 w-3.5" /> 자동 배정
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isSaving}
                onClick={() => handleSavePlan()}
                className={cn(
                  "h-8 sm:h-9 px-3 rounded-xl text-xs font-bold gap-1.5 text-white",
                  isDirty ? "bg-indigo-600 hover:bg-indigo-700" : "bg-slate-900 hover:bg-slate-800"
                )}
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>저장</span>
                {isDirty && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-300 text-slate-900 font-black">
                    미저장
                  </span>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isExporting}
                onClick={handleExportExcel}
                className="h-8 sm:h-9 px-2.5 rounded-xl border-slate-200/80 text-xs font-bold gap-1"
              >
                <Download className="h-3.5 w-3.5" /> 엑셀
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => window.print()}
                className="h-8 sm:h-9 px-2.5 rounded-xl border-slate-200/80 text-xs font-bold gap-1"
              >
                <Printer className="h-3.5 w-3.5" /> 인쇄
              </Button>
            </>
          )}
        </div>
      </div>

      {!activePlan ? (
        <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-white">
          <CardContent className="py-16 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-600">
              등록된 시험이 없습니다. 새 시험을 추가하거나 결보강 학사일정에서 지필평가를 등록해 주세요.
            </p>
            <Button onClick={handleCreateCustomExam} className="rounded-xl gap-1.5 font-bold">
              <Plus className="h-4 w-4" /> 새 시험 추가하기
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 2. 요약 스트립 & 뷰 전환 + 외부공유 제어 */}
          <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-white print:hidden">
            <CardContent className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* 뷰 전환 토글 */}
                <div className="flex items-center rounded-xl border border-slate-200 p-0.5 bg-slate-100">
                  <button
                    type="button"
                    onClick={() => setViewMode('floorplan')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer',
                      viewMode === 'floorplan'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" /> 시험실 배치도
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer',
                      viewMode === 'table'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    <TableIcon className="h-3.5 w-3.5" /> 전체 표
                  </button>
                </div>

                <Badge variant="outline" className="rounded-full text-xs font-bold px-2.5 py-0.5 bg-slate-50">
                  배정 {summaryMetrics.filledSlots} / {summaryMetrics.totalSlots}칸
                </Badge>
                <Badge
                  variant="outline"
                  className={cn(
                    'rounded-full text-xs font-bold px-2.5 py-0.5',
                    summaryMetrics.maxCount - summaryMetrics.minCount <= 1
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  )}
                >
                  횟수 편차: {summaryMetrics.minCount}~{summaryMetrics.maxCount}회
                  {summaryMetrics.maxCount - summaryMetrics.minCount <= 1 ? ' (균등 ✓)' : ''}
                </Badge>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  size="sm"
                  variant={isEditingLayout ? 'default' : 'outline'}
                  onClick={() => {
                    const next = !isEditingLayout;
                    setIsEditingLayout(next);
                    setIsSwapMode(false);
                    setSwapSourceClassCode(null);
                    if (next) {
                      setViewMode('floorplan');
                      if (!quickAddFloorId && currentMapFloors[0]?.id) {
                        setQuickAddFloorId(currentMapFloors[0].id);
                      }
                    }
                  }}
                  className={cn(
                    'h-8 rounded-xl text-xs font-bold gap-1',
                    isEditingLayout && 'bg-blue-600 hover:bg-blue-700 text-white'
                  )}
                >
                  {isEditingLayout ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> 배치도 편집 완료
                    </>
                  ) : (
                    <>
                      <Pencil className="h-3.5 w-3.5" /> 배치도 편집
                    </>
                  )}
                </Button>
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <Share2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-xs font-bold text-slate-700">당일 외부공유</span>
                  <Switch
                    checked={activePlan.isPublishedToShare}
                    onCheckedChange={handleToggleShare}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopyShareLink}
                  className="h-8 rounded-xl text-xs font-bold gap-1"
                >
                  <Copy className="h-3.5 w-3.5" /> 공유링크
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleClearAssignmentsOnly}
                  className="h-8 px-2 rounded-xl text-xs text-slate-400 hover:text-destructive"
                  title="배정된 감독 데이터만 초기화 (도면·과목·복무 설정 유지)"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="hidden print:block text-center mb-3">
            <h1 className="text-xl font-black text-black">
              {activePlan.config.examName} 시험감독 배정표
            </h1>
          </div>

          {/* 3. 메인 2-패널 작업대 */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start print:block">
            <div className="xl:col-span-9 space-y-4 print:w-full">
              {viewMode === 'floorplan' ? (
                /* ========================================================== */
                /* VIEW A: 층별 시험실 배치도 (편집 모드 + 배정 모드 통합)     */
                /* ========================================================== */
                <div className="space-y-3">
                  {/* WYSIWYG 도면 편집 툴바 */}
                  {isEditingLayout && (
                    <Card className="rounded-2xl border-blue-300 bg-blue-50/40 shadow-2xs print:hidden">
                      <CardContent className="p-3 space-y-2">
                        {/* 1행: 편집 대상 & 주요 도구 */}
                        <div className="flex items-center justify-between gap-3 overflow-x-auto pb-0.5">
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] font-extrabold text-blue-950 whitespace-nowrap shrink-0">
                              편집 대상
                            </span>
                            <button
                              type="button"
                              onClick={() => setLayoutScope('common')}
                              className={cn(
                                'px-2.5 py-1 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 cursor-pointer',
                                layoutScope === 'common'
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              )}
                            >
                              공통 도면
                            </button>
                            {activePlan.config.daySchedules.map((d, idx) => {
                              const hasCustom = Boolean(
                                activePlan.config.dailyFloorLayouts?.[d.date]?.length
                              );
                              return (
                                <button
                                  key={d.date}
                                  type="button"
                                  onClick={() => {
                                    setLayoutScope(d.date);
                                    setMapDate(d.date);
                                  }}
                                  className={cn(
                                    'px-2.5 py-1 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 cursor-pointer',
                                    layoutScope === d.date
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                  )}
                                >
                                  {idx + 1}일차({d.date.slice(5)}) {hasCustom ? '★' : ''}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant={isSwapMode ? 'default' : 'outline'}
                              onClick={() => {
                                setIsSwapMode(!isSwapMode);
                                setSwapSourceClassCode(null);
                              }}
                              className={cn(
                                'h-7 px-2.5 rounded-lg text-xs font-bold gap-1 whitespace-nowrap shrink-0',
                                isSwapMode
                                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                  : 'bg-white'
                              )}
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                              {isSwapMode
                                ? swapSourceClassCode
                                  ? `대상 선택 (${formatRoomDisplayParts(swapSourceClassCode).fullLabel})`
                                  : '교실 맞교환 중'
                                : '교실 맞교환'}
                            </Button>

                            {layoutScope !== 'common' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const firstDate = activePlan.config.daySchedules[0]?.date;
                                  const firstFloors = getFloorsForDate(
                                    timetableData,
                                    activePlan.config,
                                    firstDate
                                  );
                                  setActivePlan((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          config: {
                                            ...prev.config,
                                            dailyFloorLayouts: {
                                              ...(prev.config.dailyFloorLayouts || {}),
                                              [layoutScope]: JSON.parse(JSON.stringify(firstFloors)),
                                            },
                                          },
                                        }
                                      : prev
                                  );
                                  toast({ title: '첫날 시험실 배치도를 가져왔습니다.' });
                                }}
                                className="h-7 px-2.5 rounded-lg text-xs font-bold gap-1 bg-white whitespace-nowrap shrink-0"
                              >
                                <Copy className="h-3.5 w-3.5 shrink-0" /> 첫날 가져오기
                              </Button>
                            )}

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const defaults = buildDefaultFloors(
                                  timetableData,
                                  activePlan.config.targetGrades
                                );
                                setActivePlan((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        config:
                                          layoutScope === 'common'
                                            ? { ...prev.config, floors: defaults }
                                            : {
                                                ...prev.config,
                                                dailyFloorLayouts: {
                                                  ...(prev.config.dailyFloorLayouts || {}),
                                                  [layoutScope]: defaults,
                                                },
                                              },
                                      }
                                    : prev
                                );
                                toast({ title: '기본 도면으로 초기화되었습니다.' });
                              }}
                              className="h-7 px-2.5 rounded-lg text-xs font-bold gap-1 bg-white whitespace-nowrap shrink-0"
                            >
                              <RotateCcw className="h-3.5 w-3.5 shrink-0" /> 기본값
                            </Button>
                          </div>
                        </div>

                        {/* 2행: 학년별 시험실 ON/OFF & 미배치 반 */}
                        <div className="flex items-center gap-1.5 pt-2 border-t border-blue-200/70 overflow-x-auto pb-0.5">
                          <span className="text-[11px] font-extrabold text-slate-700 whitespace-nowrap shrink-0">
                            학년별 시험실
                          </span>
                          {[1, 2, 3].map((g) => {
                            const gradeSlots = currentMapFloors.flatMap((f) =>
                              (f.slots || []).filter(
                                (s) => s.kind === 'exam_room' && s.grade === g
                              )
                            );
                            if (gradeSlots.length === 0) return null;
                            const hasActive = gradeSlots.some((s) => isSlotActiveExamRoom(s));
                            return (
                              <Button
                                key={g}
                                type="button"
                                size="sm"
                                variant={hasActive ? 'default' : 'outline'}
                                onClick={() => handleBulkToggleGradeExamRooms(g, !hasActive)}
                                className={cn(
                                  'h-7 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0',
                                  hasActive
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    : 'bg-white text-slate-600'
                                )}
                                title={`${g}학년 전체 시험실 ${hasActive ? '해제' : '사용'}`}
                              >
                                {g}학년 {hasActive ? 'ON' : 'OFF'}
                              </Button>
                            );
                          })}

                          {unplacedTimetableClasses.length > 0 && (
                            <>
                              <span className="text-slate-300 px-1 shrink-0">|</span>
                              <span className="text-[11px] font-bold text-emerald-700 whitespace-nowrap shrink-0">
                                미배치 반
                              </span>
                              {unplacedTimetableClasses.map((c) => (
                                <button
                                  key={c.classCode}
                                  type="button"
                                  onClick={() =>
                                    handleAddQuickSlot(
                                      'exam_room',
                                      c.classCode,
                                      c.grade,
                                      c.deptName
                                    )
                                  }
                                  className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 whitespace-nowrap shrink-0 cursor-pointer"
                                >
                                  + {formatRoomDisplayParts(c.classCode, c.deptName).fullLabel}
                                </button>
                              ))}
                            </>
                          )}
                        </div>

                        {/* 3행: 칸 빠른 추가 */}
                        <div className="flex items-center gap-1.5 pt-2 border-t border-blue-200/70 overflow-x-auto pb-0.5">
                          <span className="text-[11px] font-extrabold text-slate-700 whitespace-nowrap shrink-0">
                            칸 추가
                          </span>
                          <Select
                            value={quickAddFloorId || currentMapFloors[0]?.id || ''}
                            onValueChange={setQuickAddFloorId}
                          >
                            <SelectTrigger className="h-7 w-[72px] text-xs bg-white rounded-lg shrink-0">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {currentMapFloors.map((f) => (
                                <SelectItem key={f.id} value={f.id} className="text-xs">
                                  {f.floorName}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>

                          {['계단', '교무실', '생활안전부', '3학년 교실'].map((fac) => (
                            <Button
                              key={fac}
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleAddQuickSlot('facility', fac)}
                              className="h-7 px-2 rounded-lg text-[11px] font-bold bg-white whitespace-nowrap shrink-0"
                            >
                              + {fac}
                            </Button>
                          ))}

                          <div className="flex items-center gap-1 ml-1 shrink-0">
                            <Input
                              value={customSpecialRoomName}
                              onChange={(e) => setCustomSpecialRoomName(e.target.value)}
                              placeholder="별도시험실 등..."
                              className="h-7 w-28 text-[11px] bg-white rounded-lg shrink-0"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const v = customSpecialRoomName.trim();
                                if (!v) return;
                                handleAddQuickSlot('exam_room', v);
                                setCustomSpecialRoomName('');
                              }}
                              className="h-7 px-2 rounded-lg text-[11px] font-bold bg-white whitespace-nowrap shrink-0"
                            >
                              + 시험실
                            </Button>
                          </div>
                        </div>

                        <p className="text-[10.5px] text-blue-800 font-medium">
                          💡 방을 드래그하거나 학반 드롭다운을 바꿔 바로 <strong>맞교환</strong>하고, <strong>ON/OFF</strong>로 시험실 사용 여부를 전환하며, 위쪽 <strong>+ 복도</strong>로 복도감독 위치를 추가하세요.
                        </p>
                      </CardContent>
                    </Card>
                  )}

                  {activePlan.roomAssignments.length === 0 && !isEditingLayout && (
                    <Card className="rounded-2xl border-amber-200 bg-amber-50/40 shadow-2xs print:hidden">
                      <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-900">
                          아직 감독 배정 전입니다. <strong>배치도 편집</strong>으로 배치도를 다듬거나{' '}
                          <strong>⚡ 자동 배정</strong>을 눌러 바로 배정하세요.
                        </span>
                        <Button
                          size="sm"
                          onClick={() => handleRunAutoSchedule()}
                          className="h-7 rounded-xl text-xs font-bold gap-1 bg-blue-600 hover:bg-blue-700 text-white"
                        >
                          <Zap className="h-3 w-3" /> 바로 자동 배정
                        </Button>
                      </CardContent>
                    </Card>
                  )}

                  {/* 규칙/복무 충돌 경고 배너 */}
                  {conflictSummary.conflictCount > 0 && (
                    <Card className="rounded-2xl border-rose-300 bg-rose-50/70 shadow-2xs print:hidden">
                      <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                          <div className="text-xs text-rose-950 font-bold">
                            현재 규칙·복무 설정과 충돌하는 배정이{' '}
                            <span className="text-rose-700 font-black">
                              {conflictSummary.conflictCount}건
                            </span>{' '}
                            있습니다.{' '}
                            <span className="font-medium text-rose-800">
                              (예: {conflictSummary.conflictItems[0]?.date.slice(5)}{' '}
                              {conflictSummary.conflictItems[0]?.period}교시{' '}
                              {conflictSummary.conflictItems[0]?.teacherName} -{' '}
                              {conflictSummary.conflictItems[0]?.reasons.join(', ')})
                            </span>
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleReassignByRules(false)}
                          className="h-7 px-2.5 rounded-xl text-xs font-bold gap-1 bg-rose-600 hover:bg-rose-700 text-white shrink-0"
                        >
                          <RefreshCw className="h-3 w-3" /> 규칙에 따라 재배정
                        </Button>
                      </CardContent>
                    </Card>
                  )}

                  {/* 배치도 상단 인라인 규칙 바 (기능별 그룹) */}
                  <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-slate-50/70 print:hidden">
                    <CardContent className="px-3 py-2 flex flex-wrap items-center gap-2 text-[11px]">
                      {/* 그룹 1: 일반 시험 감독 */}
                      <div className="inline-flex items-center gap-1 bg-white border border-slate-200/80 rounded-xl px-2 py-1">
                        <span className="font-extrabold text-blue-900 whitespace-nowrap mr-0.5">
                          일반 시험
                        </span>
                        {([1, 2] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() =>
                              updateConfigInline((cfg) => ({ ...cfg, proctorsPerRoom: cnt }))
                            }
                            className={cn(
                              'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                              activePlan.config.proctorsPerRoom === cnt
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            )}
                          >
                            {cnt}명
                          </button>
                        ))}
                      </div>

                      {/* 그룹 2: 자율학습 감독 */}
                      <div className="inline-flex items-center gap-1 bg-white border border-amber-200/80 rounded-xl px-2 py-1">
                        <span className="font-extrabold text-amber-900 whitespace-nowrap mr-0.5">
                          자율학습
                        </span>
                        {([0, 1, 2] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() =>
                              updateConfigInline((cfg) => ({
                                ...cfg,
                                selfStudyProctorsPerRoom: cnt,
                              }))
                            }
                            className={cn(
                              'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                              activePlan.config.selfStudyProctorsPerRoom === cnt
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            )}
                          >
                            {cnt === 0 ? '없음' : `${cnt}명`}
                          </button>
                        ))}
                        <span className="text-slate-200 px-0.5">|</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateConfigInline((cfg) => ({
                              ...cfg,
                              selfStudyAssignHall: !cfg.selfStudyAssignHall,
                            }))
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                            activePlan.config.selfStudyAssignHall
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-slate-50 text-slate-400 border-slate-200'
                          )}
                          title="자율학습 교시에도 복도감독을 배치할지 여부 (일반 시험 복도감독은 항상 배치)"
                        >
                          자율복도 {activePlan.config.selfStudyAssignHall ? 'ON' : 'OFF'}
                        </button>
                      </div>

                      {/* 그룹 3: 배정 제한 */}
                      <div className="inline-flex flex-wrap items-center gap-1 bg-white border border-slate-200/80 rounded-xl px-2 py-1">
                        <span className="font-extrabold text-slate-700 whitespace-nowrap mr-0.5">
                          배정 제한
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateConfigInline((cfg) => ({
                              ...cfg,
                              avoidConsecutive: !cfg.avoidConsecutive,
                            }))
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                            activePlan.config.avoidConsecutive
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-500 border-slate-200'
                          )}
                        >
                          연속 금지 {activePlan.config.avoidConsecutive ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateConfigInline((cfg) => ({
                              ...cfg,
                              avoidHomeroom: !cfg.avoidHomeroom,
                            }))
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                            activePlan.config.avoidHomeroom
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-500 border-slate-200'
                          )}
                        >
                          담임 배제 {activePlan.config.avoidHomeroom ? 'ON' : 'OFF'}
                        </button>
                        <span className="text-slate-200 px-0.5">|</span>
                        <span className="font-bold text-slate-600 whitespace-nowrap">1일 최대</span>
                        {[null, 1, 2, 3, 4].map((lim) => (
                          <button
                            key={String(lim)}
                            type="button"
                            onClick={() =>
                              updateConfigInline((cfg) => ({ ...cfg, maxProctoringPerDay: lim }))
                            }
                            className={cn(
                              'px-1.5 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                              activePlan.config.maxProctoringPerDay === lim
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            )}
                          >
                            {lim === null ? '무제한' : `${lim}`}
                          </button>
                        ))}
                      </div>

                      {/* 그룹 4: 교사 역할 · 복도 풀 */}
                      <div className="inline-flex flex-wrap items-center gap-1 bg-white border border-slate-200/80 rounded-xl px-2 py-1">
                        <span className="font-extrabold text-slate-700 whitespace-nowrap mr-0.5">
                          역할·풀
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateConfigInline((cfg) => ({
                              ...cfg,
                              subOnlyAllowSelfStudy: !(cfg.subOnlyAllowSelfStudy !== false),
                            }))
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                            activePlan.config.subOnlyAllowSelfStudy !== false
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          )}
                          title="정감독 제외 교사에게 자율학습 감독을 포함할지 여부"
                        >
                          정감독제외:{' '}
                          {activePlan.config.subOnlyAllowSelfStudy !== false ? '자율포함' : '부감독만'}
                        </button>
                        <span className="text-slate-200 px-0.5">|</span>
                        <button
                          type="button"
                          onClick={() => setShowHallPoolPicker((v) => !v)}
                          className={cn(
                            'px-2 py-0.5 rounded-lg font-bold border cursor-pointer whitespace-nowrap',
                            (activePlan.config.hallProctorPool?.length || 0) > 0
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : showHallPoolPicker
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                          )}
                          title="복도감독으로 배정할 교사 풀을 지정합니다 (미지정 시 전체 교사 순환 배정)"
                        >
                          복도감독 풀:{' '}
                          {(activePlan.config.hallProctorPool?.length || 0) === 0
                            ? '전체'
                            : `${activePlan.config.hallProctorPool?.length}명`}
                        </button>
                        {(activePlan.config.hallProctorPool?.length || 0) > 0 && (
                          <button
                            type="button"
                            onClick={handleClearHallPool}
                            className="px-1.5 py-0.5 rounded-lg font-bold border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                            title="복도감독 풀 지정을 초기화하여 전체 교사 대상으로 되돌립니다"
                          >
                            전체해제
                          </button>
                        )}
                      </div>

                      {showHallPoolPicker && (
                        <div className="w-full rounded-xl bg-white border border-indigo-200/80 px-2.5 py-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10.5px] font-semibold text-slate-600">
                              선택한 교사만 복도감독에 배정됩니다. (아무도 선택하지 않으면 전체 교사 대상)
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowHallPoolPicker(false)}
                              className="px-2 py-0.5 rounded-lg text-[10px] font-bold border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer shrink-0"
                            >
                              닫기
                            </button>
                          </div>
                          <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1">
                            {poolTeachers
                              .filter((t) => !(activePlan.config.excludedTeachers || []).includes(t))
                              .map((t) => {
                                const selected = (activePlan.config.hallProctorPool || []).includes(t);
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => handleToggleHallPoolTeacher(t)}
                                    className={cn(
                                      'px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer',
                                      selected
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                                    )}
                                  >
                                    {t}
                                  </button>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* 일자 & 교시 선택 바 */}
                  <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-white print:hidden">
                    <CardContent className="p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activePlan.config.daySchedules.map((d, idx) => {
                            const dow = getDayOfWeekFromDate(d.date);
                            const isSel = mapDate === d.date;
                            return (
                              <button
                                key={d.date}
                                type="button"
                                onClick={() => {
                                  setMapDate(d.date);
                                  setMapPeriod(d.activePeriods[0] || 1);
                                }}
                                className={cn(
                                  'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer',
                                  isSel
                                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                )}
                              >
                                {idx + 1}일차 · {d.date.slice(5)}({dow})
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {(currentMapDaySchedule?.activePeriods || []).map((p) => {
                            const isSel = mapPeriod === p;
                            const time = currentMapDaySchedule?.periodTimes?.[p];
                            return (
                              <button
                                key={p}
                                type="button"
                                onClick={() => setMapPeriod(p)}
                                className={cn(
                                  'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer',
                                  isSel
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                )}
                              >
                                {p}교시{time ? ` (${time})` : ''}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => setShowInlinePeriodTimeBar(!showInlinePeriodTimeBar)}
                            className={cn(
                              'px-2.5 py-1.5 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1 cursor-pointer',
                              showInlinePeriodTimeBar
                                ? 'bg-blue-50 text-blue-700 border-blue-300'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            )}
                            title="교시별 시간 일괄 설정 및 개별 수정"
                          >
                            <Clock className="h-3 w-3" /> 시간 설정
                          </button>
                        </div>
                      </div>

                      {showInlinePeriodTimeBar && (
                        <div className="p-2.5 rounded-xl bg-blue-50/50 border border-blue-200/80 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-blue-950 flex items-center gap-1">
                              <Clock className="h-3 w-3 text-blue-600" />
                              교시별 시간 설정 ({mapDate.slice(5)} 또는 전 일자 일괄)
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  const times =
                                    currentMapDaySchedule?.periodTimes ||
                                    activePlan.config.defaultPeriodTimes ||
                                    {};
                                  updateConfigInline((cfg) =>
                                    applyDefaultPeriodTimesToDays(cfg, times)
                                  );
                                  toast({ title: '모든 시험일에 교시 시간이 일괄 적용되었습니다.' });
                                }}
                                className="h-6.5 px-2 rounded-lg text-[10.5px] font-bold bg-blue-600 hover:bg-blue-700 text-white"
                              >
                                전 일자 일괄 적용
                              </Button>
                              <button
                                type="button"
                                onClick={() => setShowInlinePeriodTimeBar(false)}
                                className="text-slate-400 hover:text-slate-700"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(currentMapDaySchedule?.activePeriods || []).map((p) => (
                              <div
                                key={p}
                                className="flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200"
                              >
                                <span className="text-[11px] font-extrabold text-slate-700">
                                  {p}교시
                                </span>
                                <input
                                  type="text"
                                  value={currentMapDaySchedule?.periodTimes?.[p] || ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateConfigInline((cfg) => ({
                                      ...cfg,
                                      daySchedules: cfg.daySchedules.map((d) =>
                                        d.date !== mapDate
                                          ? d
                                          : {
                                              ...d,
                                              periodTimes: { ...(d.periodTimes || {}), [p]: val },
                                            }
                                      ),
                                    }));
                                  }}
                                  placeholder="08:50~09:40"
                                  className="w-24 text-[11px] font-semibold text-slate-700 focus:outline-none"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 현재 교시 학년별 과목·출제 & 해당일 부재 인라인 바 */}
                      {(() => {
                        const absentToday = activePlan.config.dailyAbsentTeachers?.[mapDate] || [];
                        const absentCandidates = poolTeachers.filter(
                          (t) =>
                            !absentToday.includes(t) &&
                            (!inlineAbsentSearch.trim() || t.includes(inlineAbsentSearch.trim()))
                        );
                        return (
                          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-extrabold text-slate-700 text-[11px] whitespace-nowrap">
                                  📝 {mapPeriod}교시 학년 설정:
                                </span>
                                {allInlineDepartments.length > 1 && (
                                  <Select
                                    value={selectedInlineDept}
                                    onValueChange={(v) => {
                                      setSelectedInlineDept(v);
                                      setAuthorPickerTarget(null);
                                    }}
                                  >
                                    <SelectTrigger className="h-7 w-36 text-[11px] font-bold bg-white rounded-lg">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="__common__" className="text-xs font-bold">
                                        전 학과 공통
                                      </SelectItem>
                                      {allInlineDepartments.map((d) => {
                                        const hasCustom = activePlan.config.targetGrades.some((g) =>
                                          Boolean(
                                            activePlan.config.slotSubjects?.[
                                              `${mapDate}_${mapPeriod}_${g}_${d}`
                                            ]
                                          )
                                        );
                                        return (
                                          <SelectItem key={d} value={d} className="text-xs">
                                            {d} {hasCustom ? '★' : ''}
                                          </SelectItem>
                                        );
                                      })}
                                    </SelectContent>
                                  </Select>
                                )}
                                {activePlan.config.targetGrades.map((g) => {
                                  const depts = getDepartmentsForGrade(
                                    timetableData,
                                    activePlan.config,
                                    g
                                  );
                                  const deptName =
                                    selectedInlineDept === '__common__'
                                      ? undefined
                                      : selectedInlineDept;
                                  if (deptName && !depts.includes(deptName)) {
                                    return null;
                                  }

                                  const st = getSlotSubjectSetting(
                                    mapDate,
                                    mapPeriod,
                                    g,
                                    activePlan.config,
                                    deptName
                                  );
                                  const nextMode =
                                    st.mode === 'exam'
                                      ? 'self_study'
                                      : st.mode === 'self_study'
                                        ? 'none'
                                        : 'exam';

                                  return (
                                    <div
                                      key={g}
                                      className="inline-flex flex-wrap items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1"
                                    >
                                      <span className="font-black text-slate-800 text-[11px] whitespace-nowrap">
                                        {g}학년
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateInlineSlotSubject(g, { mode: nextMode }, deptName)
                                        }
                                        className={cn(
                                          'px-1.5 py-0.5 rounded-md text-[10px] font-extrabold border cursor-pointer whitespace-nowrap',
                                          st.mode === 'exam'
                                            ? 'bg-blue-600 text-white border-blue-600'
                                            : st.mode === 'self_study'
                                              ? 'bg-amber-500 text-white border-amber-500'
                                              : 'bg-slate-200 text-slate-600 border-slate-300'
                                        )}
                                        title="클릭하여 시험 / 자율학습 / 미응시 전환"
                                      >
                                        {st.mode === 'exam'
                                          ? '시험'
                                          : st.mode === 'self_study'
                                            ? '자율'
                                            : '미응시'}
                                      </button>
                                      {st.mode === 'exam' && (
                                        <>
                                          <input
                                            type="text"
                                            value={st.subjectName}
                                            onChange={(e) =>
                                              updateInlineSlotSubject(
                                                g,
                                                { subjectName: e.target.value },
                                                deptName
                                              )
                                            }
                                            placeholder="과목명"
                                            className="w-20 h-6 px-1.5 text-[11px] font-bold bg-white border border-slate-200 rounded-md"
                                          />
                                          {st.authorTeachers.map((a) => (
                                            <button
                                              key={a}
                                              type="button"
                                              onClick={() =>
                                                handleToggleInlineAuthor(g, a, deptName)
                                              }
                                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-violet-100 text-violet-800 hover:bg-rose-100 hover:text-rose-700 cursor-pointer"
                                              title="클릭하여 출제 대기 해제"
                                            >
                                              {a} ×
                                            </button>
                                          ))}
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const isSame =
                                                authorPickerTarget?.grade === g &&
                                                authorPickerTarget?.deptName === deptName;
                                              setAuthorPickerTarget(
                                                isSame ? null : { grade: g, deptName }
                                              );
                                              setInlineAuthorSearch('');
                                            }}
                                            className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-white border border-dashed border-violet-300 text-violet-700 hover:bg-violet-50 cursor-pointer whitespace-nowrap"
                                          >
                                            + 출제
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {authorPickerTarget !== null && (
                              <div className="p-2 rounded-xl bg-violet-50/70 border border-violet-200 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-extrabold text-violet-900">
                                    {authorPickerTarget.grade}학년{' '}
                                    {authorPickerTarget.deptName
                                      ? `(${authorPickerTarget.deptName}) `
                                      : ''}
                                    {mapPeriod}교시 출제교사 선택
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={inlineAuthorSearch}
                                      onChange={(e) => setInlineAuthorSearch(e.target.value)}
                                      placeholder="교사 검색..."
                                      className="h-6 w-32 text-[11px] bg-white rounded-lg"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setAuthorPickerTarget(null)}
                                      className="text-slate-400 hover:text-slate-700"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                                  {poolTeachers
                                    .filter(
                                      (t) =>
                                        !inlineAuthorSearch.trim() ||
                                        t.includes(inlineAuthorSearch.trim())
                                    )
                                    .map((t) => {
                                      const cur = getSlotSubjectSetting(
                                        mapDate,
                                        mapPeriod,
                                        authorPickerTarget.grade,
                                        activePlan.config,
                                        authorPickerTarget.deptName
                                      );
                                      const isSel = cur.authorTeachers.includes(t);
                                      return (
                                        <button
                                          key={t}
                                          type="button"
                                          onClick={() =>
                                            handleToggleInlineAuthor(
                                              authorPickerTarget.grade,
                                              t,
                                              authorPickerTarget.deptName
                                            )
                                          }
                                          className={cn(
                                            'px-2 py-0.5 rounded-md text-[10.5px] font-bold border cursor-pointer',
                                            isSel
                                              ? 'bg-violet-600 text-white border-violet-600'
                                              : 'bg-white text-slate-700 border-slate-200 hover:bg-violet-100'
                                          )}
                                        >
                                          {t}
                                        </button>
                                      );
                                    })}
                                </div>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-amber-800 text-[11px]">
                                  🚫 {mapDate.slice(5)} 종일 부재(출장·연가):
                                </span>
                                {absentToday.map((t) => (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => handleToggleTeacherDailyAbsent(t, mapDate)}
                                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 text-amber-900 hover:bg-rose-100 hover:text-rose-800 cursor-pointer"
                                    title="클릭하여 부재 해제"
                                  >
                                    {t} ×
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowInlineAbsentPicker(!showInlineAbsentPicker);
                                    setInlineAbsentSearch('');
                                  }}
                                  className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-white border border-dashed border-amber-300 text-amber-800 hover:bg-amber-50 cursor-pointer"
                                >
                                  + 부재 추가
                                </button>
                              </div>
                            </div>

                            {showInlineAbsentPicker && (
                              <div className="p-2 rounded-xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-extrabold text-amber-900">
                                    {mapDate.slice(5)} 부재 교사 추가
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={inlineAbsentSearch}
                                      onChange={(e) => setInlineAbsentSearch(e.target.value)}
                                      placeholder="교사 검색..."
                                      className="h-6 w-32 text-[11px] bg-white rounded-lg"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setShowInlineAbsentPicker(false)}
                                      className="text-slate-400 hover:text-slate-700"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                                  {absentCandidates.map((t) => (
                                    <button
                                      key={t}
                                      type="button"
                                      onClick={() => handleToggleTeacherDailyAbsent(t, mapDate)}
                                      className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-white text-slate-700 border border-slate-200 hover:bg-amber-100 cursor-pointer"
                                    >
                                      + {t}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </CardContent>
                  </Card>

                  {/* 건물 도면형 층별 가로 배치도 */}
                  <BuildingFloorPlanView
                    date={mapDate}
                    period={mapPeriod}
                    config={activePlan.config}
                    floors={currentMapFloors}
                    roomAssignments={activePlan.roomAssignments}
                    hallAssignments={activePlan.hallAssignments}
                    highlightedTeacher={highlightedTeacher}
                    isEditingLayout={isEditingLayout}
                    isSwapMode={isSwapMode}
                    swapSourceClassCode={swapSourceClassCode}
                    onMoveSlot={handleMoveSlot}
                    onSwapRoomClick={handleSwapRoomClick}
                    onToggleHallPin={handleToggleHallPin}
                    onChangeSlotSpan={handleChangeSlotSpan}
                    onToggleRoomCountOverride={handleToggleRoomCountOverride}
                    onDeleteSlot={handleDeleteSlot}
                    onToggleUseAsExamRoom={handleToggleUseAsExamRoom}
                    onSwapSlotClass={handleSwapSlotClass}
                    onChangeDirectionLabel={(side, val) =>
                      setActivePlan((prev) =>
                        prev
                          ? {
                              ...prev,
                              config: {
                                ...prev.config,
                                ...(side === 'left'
                                  ? { leftDirectionLabel: val }
                                  : { rightDirectionLabel: val }),
                              },
                            }
                          : prev
                      )
                    }
                    onUpdateFacilityLabel={handleUpdateFacilityLabel}
                    onPickRoomProctor={({ role, classCode, currentTeacher }) =>
                      setPickerTarget({
                        kind: 'room',
                        role,
                        date: mapDate,
                        period: mapPeriod,
                        classCode,
                        currentTeacher,
                      })
                    }
                    onPickHallProctor={({
                      floorId,
                      floorName,
                      positionLabel,
                      slotIndex,
                      currentTeacher,
                    }) =>
                      setPickerTarget({
                        kind: 'hall',
                        date: mapDate,
                        period: mapPeriod,
                        floorId,
                        floorName,
                        positionLabel,
                        slotIndex,
                        currentTeacher,
                      })
                    }
                    onToggleRoomLock={(classCode) =>
                      handleToggleRoomLock(mapDate, mapPeriod, classCode)
                    }
                    onToggleRoomNoExam={handleToggleRoomNoExam}
                  />
                </div>
              ) : (
                /* ========================================================== */
                /* VIEW B: 전체 일자·교시 통합 표                             */
                /* ========================================================== */
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1 print:hidden">
                    <button
                      type="button"
                      onClick={() => setSelectedDateFilter('all')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-bold border',
                        selectedDateFilter === 'all'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200'
                      )}
                    >
                      전체 일자
                    </button>
                    {activePlan.config.daySchedules.map((d, idx) => {
                      const dow = getDayOfWeekFromDate(d.date);
                      return (
                        <button
                          key={d.date}
                          type="button"
                          onClick={() => setSelectedDateFilter(d.date)}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-xs font-bold border',
                            selectedDateFilter === d.date
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          )}
                        >
                          {idx + 1}일차 {d.date.slice(5)}({dow})
                        </button>
                      );
                    })}
                  </div>

                  {visibleDays.map((day) => {
                    const dow = getDayOfWeekFromDate(day.date);
                    const periods = [...day.activePeriods].sort((a, b) => a - b);
                    const dayRooms = getTargetRooms(timetableData, activePlan.config, day.date);

                    return (
                      <Card
                        key={day.date}
                        className="rounded-2xl border-slate-200/80 shadow-2xs overflow-hidden bg-white print:rounded-none print:shadow-none print:border-black"
                      >
                        <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between print:bg-white print:border-black">
                          <span className="text-xs sm:text-sm font-extrabold text-slate-800">
                            📅 {day.date} ({dow})
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-xs text-center">
                            <thead>
                              <tr className="bg-slate-50/60 border-b border-slate-200 text-[11px] font-bold text-slate-600 print:border-black">
                                <th className="px-2 py-2 border-r border-slate-200 w-20">교시</th>
                                <th className="px-2 py-2 border-r border-slate-200 min-w-[90px] bg-violet-50/40 text-violet-900">
                                  출제 대기
                                </th>
                                {activeFloors.map((f) => (
                                  <th
                                    key={f.id}
                                    className="px-2 py-2 border-r border-slate-200 min-w-[95px] bg-amber-50/40 text-amber-900"
                                  >
                                    {f.floorName} 복도({f.proctorCount})
                                  </th>
                                ))}
                                {dayRooms.map((r) => {
                                  const parts = formatRoomDisplayParts(r.classCode, r.deptName);
                                  const physParts = formatRoomDisplayParts(r.physicalRoom, r.deptName);
                                  return (
                                    <th
                                      key={r.classCode}
                                      className="px-2 py-2 border-r last:border-r-0 border-slate-200 min-w-[82px]"
                                    >
                                      <div>{parts.fullLabel}</div>
                                      {r.physicalRoom && r.physicalRoom !== r.classCode && (
                                        <div className="text-[9px] font-normal text-slate-400">
                                          ({physParts.fullLabel})
                                        </div>
                                      )}
                                    </th>
                                  );
                                })}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 print:divide-black">
                              {periods.map((period) => {
                                const authors = getAllAuthorsAtSlot(
                                  day.date,
                                  period,
                                  activePlan.config
                                );

                                return (
                                  <tr key={period} className="align-middle hover:bg-slate-50/40">
                                    <td className="px-2 py-2 border-r border-slate-200 font-bold text-slate-800">
                                      <div>{period}교시</div>
                                      {day.periodTimes?.[period] && (
                                        <div className="text-[9.5px] font-normal text-slate-400">
                                          {day.periodTimes[period]}
                                        </div>
                                      )}
                                    </td>

                                    <td className="px-1.5 py-2 border-r border-slate-200 bg-violet-50/20">
                                      {authors.length > 0 ? (
                                        <div className="flex flex-wrap justify-center gap-1">
                                          {authors.map((a) => (
                                            <span
                                              key={a}
                                              className={cn(
                                                'px-1.5 py-0.5 rounded-md text-[10.5px] font-bold bg-violet-100 text-violet-800',
                                                highlightedTeacher === a &&
                                                  'ring-2 ring-blue-600 bg-blue-600 text-white'
                                              )}
                                            >
                                              {a}
                                            </span>
                                          ))}
                                        </div>
                                      ) : (
                                        <span className="text-slate-300">-</span>
                                      )}
                                    </td>

                                    {activeFloors.map((f) => {
                                      const hall = activePlan.hallAssignments.find(
                                        (h) =>
                                          h.date === day.date &&
                                          h.period === period &&
                                          h.floorId === f.id
                                      );
                                      return (
                                        <td
                                          key={f.id}
                                          className="px-1.5 py-1.5 border-r border-slate-200 bg-amber-50/15"
                                        >
                                          {hall ? (
                                            <div className="flex flex-col gap-1">
                                              {Array.from({ length: f.proctorCount }).map(
                                                (_, idx) => {
                                                  const name = hall.proctors[idx] || null;
                                                  const posLabel =
                                                    f.positionLabels?.[idx] || `${f.floorName} ${idx + 1}`;
                                                  return (
                                                    <button
                                                      key={idx}
                                                      type="button"
                                                      onClick={() =>
                                                        setPickerTarget({
                                                          kind: 'hall',
                                                          date: day.date,
                                                          period,
                                                          floorId: f.id,
                                                          floorName: f.floorName,
                                                          positionLabel: posLabel,
                                                          slotIndex: idx,
                                                          currentTeacher: name,
                                                        })
                                                      }
                                                      className={cn(
                                                        'px-1.5 py-0.5 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer',
                                                        name
                                                          ? highlightedTeacher === name
                                                            ? 'bg-blue-600 text-white border-blue-600'
                                                            : 'bg-white text-amber-900 border-amber-200'
                                                          : 'bg-rose-50 text-rose-600 border-rose-200 border-dashed'
                                                      )}
                                                    >
                                                      {name || '미배정'}
                                                    </button>
                                                  );
                                                }
                                              )}
                                            </div>
                                          ) : (
                                            <span className="text-slate-300">-</span>
                                          )}
                                        </td>
                                      );
                                    })}

                                    {dayRooms.map((r) => {
                                      const room = activePlan.roomAssignments.find(
                                        (a) =>
                                          a.date === day.date &&
                                          a.period === period &&
                                          a.classCode === r.classCode
                                      );
                                      if (!room || room.mode === 'none') {
                                        return (
                                          <td
                                            key={r.classCode}
                                            className="px-1.5 py-2 border-r last:border-r-0 border-slate-200 bg-slate-50/60 text-slate-400 text-[10.5px]"
                                          >
                                            미응시
                                          </td>
                                        );
                                      }
                                      return (
                                        <td
                                          key={r.classCode}
                                          className="px-1.5 py-1.5 border-r last:border-r-0 border-slate-200"
                                        >
                                          <div className="flex flex-col gap-0.5">
                                            <span
                                              className={cn(
                                                'font-bold text-[11px]',
                                                highlightedTeacher === room.mainProctor &&
                                                  'bg-blue-600 text-white rounded px-1'
                                              )}
                                            >
                                              {room.mainProctor || '-'}
                                            </span>
                                            {room.subProctor !== undefined && (
                                              <span
                                                className={cn(
                                                  'text-[10.5px] text-slate-500',
                                                  highlightedTeacher === room.subProctor &&
                                                    'bg-blue-600 text-white rounded px-1'
                                                )}
                                              >
                                                {room.subProctor || '-'}
                                              </span>
                                            )}
                                          </div>
                                        </td>
                                      );
                                    })}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 우측 (sticky): 교사별 실시간 감독 횟수 보드 */}
            <div className="xl:col-span-3 xl:sticky xl:top-4 print:hidden">
              <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-white overflow-hidden">
                <div className="p-3.5 border-b border-slate-100 space-y-2.5 bg-slate-50/70">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-extrabold text-slate-800">
                      교사별 실시간 감독 횟수 ({poolTeachers.length}명)
                    </h3>
                    {highlightedTeacher && (
                      <button
                        type="button"
                        onClick={() => setHighlightedTeacher(null)}
                        className="text-[10.5px] font-bold text-blue-600 hover:underline"
                      >
                        강조 해제
                      </button>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-500">
                    교사 클릭 시 배치도에서 정·부·복도감독 위치가 강조됩니다.
                  </p>
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <Search className="h-3 w-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <Input
                        value={teacherSearch}
                        onChange={(e) => setTeacherSearch(e.target.value)}
                        placeholder="교사 검색..."
                        className="h-7.5 pl-7 text-xs bg-white rounded-xl"
                      />
                    </div>
                    <Select
                      value={teacherSort}
                      onValueChange={(v: 'asc' | 'desc' | 'name') => setTeacherSort(v)}
                    >
                      <SelectTrigger className="h-7.5 w-24 text-[11px] bg-white rounded-xl">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="asc">적은순</SelectItem>
                        <SelectItem value="desc">많은순</SelectItem>
                        <SelectItem value="name">이름순</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="rounded-xl border border-slate-200/80 bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowNonTimetableStaff(!showNonTimetableStaff)}
                      className="w-full px-2.5 py-1.5 flex items-center justify-between text-[11px] font-extrabold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <span>
                        새 교직원 추가
                        {unaddedNonTimetableStaff.length > 0
                          ? ` (${unaddedNonTimetableStaff.length}명)`
                          : ''}
                      </span>
                      {showNonTimetableStaff ? (
                        <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                    {showNonTimetableStaff && (
                      <div className="px-2.5 pb-2.5 pt-1 border-t border-slate-100 space-y-2">
                        <div className="flex items-center gap-1">
                          <Input
                            value={newExtraStaffName}
                            onChange={(e) => setNewExtraStaffName(e.target.value)}
                            placeholder="새 교직원 이름..."
                            className="h-7 text-[11px] bg-white rounded-lg flex-1"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const trimmed = newExtraStaffName.trim();
                                if (!trimmed) return;
                                handleAddExtraStaff(trimmed, newExtraStaffSubOnly);
                                setNewExtraStaffName('');
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setNewExtraStaffSubOnly(!newExtraStaffSubOnly)}
                            className={cn(
                              'h-7 px-1.5 rounded-lg text-[10px] font-extrabold border whitespace-nowrap cursor-pointer',
                              newExtraStaffSubOnly
                                ? 'bg-teal-600 text-white border-teal-600'
                                : 'bg-white text-slate-500 border-slate-200'
                            )}
                            title="새 교직원을 정감독 제외로 추가할지 여부"
                          >
                            {newExtraStaffSubOnly ? '정감독제외' : '전체역할'}
                          </button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              const trimmed = newExtraStaffName.trim();
                              if (!trimmed) return;
                              handleAddExtraStaff(trimmed, newExtraStaffSubOnly);
                              setNewExtraStaffName('');
                            }}
                            className="h-7 px-2 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            + 추가
                          </Button>
                        </div>

                        {unaddedNonTimetableStaff.length > 0 && (
                          <div className="space-y-1 max-h-36 overflow-y-auto pt-1 border-t border-slate-100">
                            <p className="text-[10px] text-slate-500">
                              미등록 교원 (클릭 시{' '}
                              <strong>{newExtraStaffSubOnly ? '정감독 제외' : '전체 역할'}</strong>
                              으로 추가):
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {unaddedNonTimetableStaff.map((name) => (
                                <button
                                  key={name}
                                  type="button"
                                  onClick={() => handleAddExtraStaff(name, newExtraStaffSubOnly)}
                                  className="px-2 py-0.5 rounded-lg text-[10.5px] font-bold bg-slate-50 border border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-300 hover:text-teal-800 cursor-pointer"
                                >
                                  + {name}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="max-h-[580px] overflow-y-auto divide-y divide-slate-100">
                  {sortedStatsList.map((st) => {
                    const isHi = highlightedTeacher === st.teacherName;
                    const isLeaveOpen = expandedLeaveTeacher === st.teacherName;
                    const isExcluded = (activePlan.config.excludedTeachers || []).includes(
                      st.teacherName
                    );
                    const isExtraStaff = (activePlan.config.extraTeachers || []).includes(
                      st.teacherName
                    );
                    const isSubOnly = (activePlan.config.subOnlyTeachers || []).includes(
                      st.teacherName
                    );
                    const isInHallPool = (activePlan.config.hallProctorPool || []).includes(
                      st.teacherName
                    );
                    const teacherObj = timetableData.teachers.find(
                      (t) => t.teacherName === st.teacherName
                    );
                    const availDetail = availableDetails[st.teacherName];
                    const availCount = availDetail?.available ?? 0;
                    const isTodayAbsent = (
                      activePlan.config.dailyAbsentTeachers?.[mapDate] || []
                    ).includes(st.teacherName);
                    const totalAbsentDays = activePlan.config.daySchedules.filter((d) =>
                      (activePlan.config.dailyAbsentTeachers?.[d.date] || []).includes(
                        st.teacherName
                      )
                    ).length;
                    const partialLeaveCount = activePlan.config.daySchedules.reduce((acc, d) => {
                      if (
                        (activePlan.config.dailyAbsentTeachers?.[d.date] || []).includes(
                          st.teacherName
                        )
                      ) {
                        return acc;
                      }
                      return (
                        acc +
                        d.activePeriods.filter((p) =>
                          (
                            activePlan.config.slotAbsentTeachers?.[`${d.date}_${p}`] || []
                          ).includes(st.teacherName)
                        ).length
                      );
                    }, 0);
                    const hasManualLeave = totalAbsentDays > 0 || partialLeaveCount > 0;
                    const hasNonExam = (availDetail?.nonExamClass || 0) > 0;

                    return (
                      <div
                        key={st.teacherName}
                        className={cn(
                          'transition-colors',
                          isExcluded
                            ? 'bg-rose-50/40'
                            : isHi
                              ? 'bg-blue-50/90'
                              : 'hover:bg-slate-50/70'
                        )}
                      >
                        <div className="px-3 py-2 flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => setHighlightedTeacher(isHi ? null : st.teacherName)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                            title={activePlan.config.daySchedules
                              .map((d) => {
                                const proctorCnt = st.dailyCounts[d.date] || 0;
                                const classCnt = d.activePeriods.filter((p) => {
                                  const ov = (
                                    activePlan.config.overrideNonExamSlots?.[`${d.date}_${p}`] || []
                                  ).includes(st.teacherName);
                                  return (
                                    !ov &&
                                    Boolean(
                                      getNonExamGradeClassReason(
                                        teacherObj,
                                        d.date,
                                        p,
                                        activePlan.config.targetGrades,
                                        calendarConfig
                                      )
                                    )
                                  );
                                }).length;
                                return `${d.date.slice(5)}: 감독${proctorCnt}${classCnt > 0 ? `+수업${classCnt}` : ''}`;
                              })
                              .join(' / ')}
                          >
                            <div className="flex items-center gap-1 flex-wrap">
                              <span
                                className={cn(
                                  'text-xs font-bold truncate',
                                  isExcluded ? 'text-slate-400 line-through' : 'text-slate-800'
                                )}
                              >
                                {st.teacherName}
                              </span>
                              {isExcluded && (
                                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                  전체제외
                                </span>
                              )}
                              {!isExcluded && isSubOnly && (
                                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-teal-50 text-teal-700 border border-teal-200">
                                  정감독제외
                                </span>
                              )}
                              {!isExcluded && isInHallPool && (
                                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  복도풀
                                </span>
                              )}
                              {!isExcluded && isTodayAbsent && (
                                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                  오늘부재
                                </span>
                              )}
                              {!isExcluded && !isTodayAbsent && hasManualLeave && (
                                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  복무
                                </span>
                              )}
                              {!isExcluded && hasNonExam && (
                                <span
                                  className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200"
                                  title="비시험 학년 수업이 있어 해당 교시는 자동 부재 처리됩니다. 복무 버튼에서 체험학습 등으로 감독 허용 전환 가능"
                                >
                                  수업{availDetail?.nonExamClass}
                                </span>
                              )}
                              {!isExcluded &&
                                availDetail &&
                                (availCount < st.totalCount + 2 ||
                                  st.totalCount < summaryMetrics.maxCount - 1) && (
                                  <span
                                    className="px-1 py-0.2 rounded text-[9px] font-semibold bg-slate-100 text-slate-600"
                                    title={`전체 ${availDetail.totalPeriods}교시 중 가용 ${availCount}교시 (비시험학년수업 ${availDetail.nonExamClass}, 부재 ${availDetail.absent}, 출제 ${availDetail.author})`}
                                  >
                                    가용{availCount}
                                  </span>
                                )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              정{st.mainCount}회 · 부{st.subCount}회 · 자{st.selfStudyCount || 0}회 · 복{st.hallCount}회
                              {st.authorCount > 0 ? ` · 출제${st.authorCount}회` : ''}
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLeaveTeacher(isLeaveOpen ? null : st.teacherName)
                              }
                              className={cn(
                                'px-1.5 py-0.5 rounded-lg text-[10px] font-bold border cursor-pointer flex items-center gap-0.5',
                                isExcluded
                                  ? 'bg-rose-100 text-rose-700 border-rose-300'
                                  : isLeaveOpen || hasManualLeave
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : hasNonExam
                                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                              )}
                              title="이 교사의 복무(출장·연가·타학년수업 예외·제외) 개별 설정"
                            >
                              복무
                              {isLeaveOpen ? (
                                <ChevronUp className="h-2.5 w-2.5" />
                              ) : (
                                <ChevronDown className="h-2.5 w-2.5" />
                              )}
                            </button>
                            <Badge
                              variant="secondary"
                              className={cn(
                                'rounded-full text-xs font-extrabold px-2 py-0.5 shrink-0',
                                isHi ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-800'
                              )}
                              title={
                                activePlan.config.countNonExamClassInLoad !== false &&
                                (availDetail?.nonExamClass || 0) > 0
                                  ? `감독 ${st.totalCount}회 + 수업 ${availDetail?.nonExamClass}회 = 총 ${st.totalCount + (availDetail?.nonExamClass || 0)}회`
                                  : undefined
                              }
                            >
                              {st.totalCount}회
                              {activePlan.config.countNonExamClassInLoad !== false &&
                              (availDetail?.nonExamClass || 0) > 0
                                ? `(+${availDetail?.nonExamClass})`
                                : ''}
                            </Badge>
                          </div>
                        </div>

                        {isLeaveOpen && (
                          <div className="px-3 pb-2.5 pt-1 bg-slate-50/90 border-t border-slate-200/80 space-y-2 text-[10.5px]">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-700 flex items-center gap-1">
                                <UserX className="h-3 w-3 text-rose-500" />
                                전체 시험 감독에서 제외
                              </span>
                              <Switch
                                checked={isExcluded}
                                onCheckedChange={() => handleToggleTeacherExcluded(st.teacherName)}
                              />
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-teal-800">
                                정감독 제외
                              </span>
                              <Switch
                                checked={isSubOnly}
                                onCheckedChange={() => handleToggleSubOnlyTeacher(st.teacherName)}
                              />
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-indigo-800">
                                복도감독 풀 포함
                              </span>
                              <Switch
                                checked={isInHallPool}
                                onCheckedChange={() => handleToggleHallPoolTeacher(st.teacherName)}
                              />
                            </div>
                            {isExtraStaff && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleRemoveExtraStaff(st.teacherName);
                                    setExpandedLeaveTeacher(null);
                                  }}
                                  className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                >
                                  명단에서 빼기
                                </button>
                              </div>
                            )}
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-600">
                                  날짜·교시별 복무/수업
                                </span>
                                <div className="flex items-center gap-2 text-[9.5px] font-semibold text-slate-600">
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                                    복무
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-indigo-400 inline-block" />
                                    수업
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                                    감독가능
                                  </span>
                                </div>
                              </div>
                              {activePlan.config.daySchedules.map((d, idx) => {
                                const dayAbs =
                                  isExcluded ||
                                  (
                                    activePlan.config.dailyAbsentTeachers?.[d.date] || []
                                  ).includes(st.teacherName);
                                return (
                                  <div
                                    key={d.date}
                                    className="flex items-center justify-between gap-1 bg-white rounded-lg px-2 py-1 border border-slate-200/80"
                                  >
                                    <button
                                      type="button"
                                      disabled={isExcluded}
                                      onClick={() =>
                                        handleToggleTeacherDailyAbsent(st.teacherName, d.date)
                                      }
                                      className={cn(
                                        'px-1.5 py-0.5 rounded font-bold border whitespace-nowrap',
                                        isExcluded
                                          ? 'bg-rose-500 text-white border-rose-500 opacity-75 cursor-not-allowed'
                                          : dayAbs
                                            ? 'bg-amber-500 text-white border-amber-500 cursor-pointer'
                                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-amber-50 cursor-pointer'
                                      )}
                                      title="클릭하여 종일 부재 토글"
                                    >
                                      {idx + 1}일({d.date.slice(5)}) {isExcluded ? '제외' : dayAbs ? '종일' : ''}
                                    </button>
                                    <div className="flex items-center gap-1 flex-wrap justify-end">
                                      {d.activePeriods.map((p) => {
                                        const key = `${d.date}_${p}`;
                                        const isManualSlotAbs = (
                                          activePlan.config.slotAbsentTeachers?.[key] || []
                                        ).includes(st.teacherName);
                                        const nonExamReason = getNonExamGradeClassReason(
                                          teacherObj,
                                          d.date,
                                          p,
                                          activePlan.config.targetGrades,
                                          calendarConfig
                                        );
                                        const hasNonExamClass = Boolean(nonExamReason);
                                        const isOverridden = (
                                          activePlan.config.overrideNonExamSlots?.[key] || []
                                        ).includes(st.teacherName);

                                        const slotAbs = isExcluded || dayAbs || isManualSlotAbs;

                                        // 색상으로만 상태 분류 (라벨은 항상 N교시 유지)
                                        let chipClass =
                                          'bg-white text-slate-600 border-slate-200 hover:bg-rose-50';
                                        let chipTitle = '클릭하여 수동 부재 토글';

                                        if (slotAbs) {
                                          chipClass = 'bg-rose-500 text-white border-rose-500';
                                          chipTitle = isExcluded
                                            ? '전체 제외됨'
                                            : dayAbs
                                              ? '종일 부재'
                                              : hasNonExamClass
                                                ? '수동 부재 (클릭 시 타학년 자동부재로 복귀)'
                                                : '수동 부재 (클릭 시 해제)';
                                        } else if (hasNonExamClass && !isOverridden) {
                                          chipClass =
                                            'bg-indigo-100 text-indigo-800 border-indigo-300 hover:bg-emerald-50 hover:border-emerald-300';
                                          chipTitle = `${nonExamReason} 자동 부재 (클릭 시 체험학습 등 감독 가능으로 전환)`;
                                        } else if (hasNonExamClass && isOverridden) {
                                          chipClass =
                                            'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-rose-50';
                                          chipTitle = `${nonExamReason} → 감독 가능으로 예외 허용됨 (클릭 시 수동 부재)`;
                                        }

                                        return (
                                          <button
                                            key={p}
                                            type="button"
                                            disabled={isExcluded || dayAbs}
                                            onClick={() =>
                                              handleCyclePeriodLeaveState(
                                                st.teacherName,
                                                d.date,
                                                p,
                                                hasNonExamClass
                                              )
                                            }
                                            title={chipTitle}
                                            className={cn(
                                              'px-1.5 py-0.5 rounded font-bold border transition-colors',
                                              chipClass,
                                              isExcluded || dayAbs
                                                ? 'opacity-65 cursor-not-allowed'
                                                : 'cursor-pointer'
                                            )}
                                          >
                                            {p}교시
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          </div>
        </>
      )}

      {activePlan && (
        <ProctorSettingsDialog
          open={isSettingsOpen}
          onOpenChange={setIsSettingsOpen}
          config={activePlan.config}
          initialTab={settingsTab}
          timetableData={timetableData}
          calendarConfig={calendarConfig}
          staffNames={staffNames}
          onSaveConfig={(nextConfig: ExamProctorConfig) => {
            setActivePlan((prev) => (prev ? { ...prev, config: nextConfig } : prev));
            toast({
              title: '설정이 적용되었습니다.',
              description: '자동 배정을 다시 실행하면 새 설정이 반영됩니다.',
            });
          }}
        />
      )}

      {/* 스마트 교체 피커 */}
      <Dialog
        open={Boolean(pickerTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setPickerTarget(null);
            setPickerSearch('');
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[80vh] flex flex-col rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm sm:text-base font-black">
              {pickerTarget?.kind === 'room'
                ? `${pickerTarget.date} ${pickerTarget.period}교시 · ${pickerTarget.classCode} (${
                    pickerTarget.role === 'room-main' ? '정감독' : '부감독'
                  })`
                : pickerTarget
                  ? `${pickerTarget.date} ${pickerTarget.period}교시 · ${pickerTarget.positionLabel} 복도감독`
                  : '감독 교사 선택'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              누적 감독 횟수가 적은 추천 교사가 상단에 표시되며, 충돌 사유가 자동으로 안내됩니다.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-2">
            <Input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="교사 이름 검색..."
              className="h-8.5 text-xs rounded-xl flex-1"
              autoFocus
            />
            {pickerTarget?.currentTeacher && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleAssignFromPicker(null)}
                className="h-8.5 rounded-xl text-xs font-bold text-rose-600 border-rose-200 hover:bg-rose-50"
              >
                배정 비우기
              </Button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y border rounded-xl">
            {pickerCandidates.map((cand) => {
              const isCurrent = cand.teacherName === pickerTarget?.currentTeacher;
              return (
                <button
                  key={cand.teacherName}
                  type="button"
                  onClick={() => handleAssignFromPicker(cand.teacherName)}
                  className={cn(
                    'w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer',
                    isCurrent
                      ? 'bg-blue-50'
                      : cand.isAvailable
                        ? 'hover:bg-emerald-50/50'
                        : 'bg-slate-50/70 opacity-75 hover:opacity-100'
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {cand.isAvailable ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                    )}
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {cand.teacherName}
                    </span>
                    {cand.reasons.length > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold truncate">
                        {cand.reasons.join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-bold text-slate-600 shrink-0">
                    총 {cand.totalCount}회
                  </div>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
