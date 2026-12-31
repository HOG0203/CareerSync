'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Layers,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Split,
  Trash2,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { DEFAULT_TERM_RULES, parseElectiveGroup } from '@/lib/timetable-builder/conflict-guard';
import {
  DayKey,
  DepartmentCategory,
  FixedBlockConfig,
  StudioBootstrapData,
  TbCurriculumItem,
  TbDepartment,
  TbTeacher,
  TeacherType,
  TermRulesConfig,
} from '@/lib/timetable-builder/types';
import { DEFAULT_MOCK_FIXED_BLOCKS, DEFAULT_MOCK_ROLE_CREDITS } from './mock-data';
import { V2CurriculumImportModal } from './v2-curriculum-import-modal';
import { V2SpecializedStudio } from './v2-specialized-studio';

interface V2AdminViewProps {
  data: StudioBootstrapData;
  onUpdateData: (updater: (prev: StudioBootstrapData) => StudioBootstrapData) => void;
  onOpenRoomModal: () => void;
}

const TEACHER_TYPE_LABELS: Record<TeacherType, string> = {
  regular: '교사',
  contract: '교사',
  lecturer: '시간강사',
  industry: '산학겸임',
  placeholder: '가배정',
};

export function V2AdminView({ data, onUpdateData, onOpenRoomModal }: V2AdminViewProps) {
  const { toast } = useToast();
  const term = data.term!;
  const rules: TermRulesConfig = { ...DEFAULT_TERM_RULES, ...(term.rules || {}) };

  const [adminTab, setAdminTab] = useState<'overview' | 'allocate' | 'audit' | 'adjust'>('overview');
  const [summaryAccordionOpen, setSummaryAccordionOpen] = useState(true);

  // 모달 상태
  const [termConfigOpen, setTermConfigOpen] = useState(false);
  const [configTab, setConfigTab] = useState<'periods' | 'blocks' | 'credits'>('periods');
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [curriculumImportOpen, setCurriculumImportOpen] = useState(false);

  // 학반·코스 설정 입력
  const [newClassDept, setNewClassDept] = useState(
    data.departments.find((d) => d.category === 'specialized')?.name || '자동화기계과'
  );
  const [newClassGrade, setNewClassGrade] = useState(2);
  const [newClassNums, setNewClassNums] = useState('2, 3');
  const [newClassCourse, setNewClassCourse] = useState('스마트제조');
  const [checkedClassIds, setCheckedClassIds] = useState<Set<string>>(new Set());
  const [bulkCourseValue, setBulkCourseValue] = useState('스마트제조');

  // 기초설정 - 새 고정 블록 입력
  const [newFbLabel, setNewFbLabel] = useState('');
  const [newFbDay, setNewFbDay] = useState<DayKey>('수');
  const [newFbPeriods, setNewFbPeriods] = useState<number[]>([5, 6]);
  const [newFbGrades, setNewFbGrades] = useState<number[]>([2]);
  const [newFbType, setNewFbType] = useState<'common' | 'homeroom' | 'elective'>('elective');
  const [newFbDepts, setNewFbDepts] = useState<string[]>([]);

  // 기초설정 - 새 보직 입력
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleCredit, setNewRoleCredit] = useState(12);

  // 학과 추가 입력
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCat, setNewDeptCat] = useState<DepartmentCategory>('general');
  const [newDeptHead, setNewDeptHead] = useState('');
  const [newDeptPhone, setNewDeptPhone] = useState('');

  // 교사 추가 입력
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherAff, setNewTeacherAff] = useState(data.departments[0]?.name || '스마트전기과');
  const [newTeacherType, setNewTeacherType] = useState<TeacherType>('regular');

  // 협의 조정 대상 학과
  const [adjustDeptId, setAdjustDeptId] = useState(
    data.departments.find((d) => d.category !== 'general')?.id || data.departments[0]?.id || ''
  );

  // 새 과목 추가 모달 & 선택과목 그룹 묶기
  const [addSubjectOpen, setAddSubjectOpen] = useState(false);
  const [newSubjGrade, setNewSubjGrade] = useState<number>(1);
  const [newSubjClasses, setNewSubjClasses] = useState<string[]>([]);
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjHours, setNewSubjHours] = useState<number>(2);
  const [newSubjLessonType, setNewSubjLessonType] = useState<'이론' | '실습' | '이론+실습'>('이론');
  const [newSubjDept, setNewSubjDept] = useState<string>(data.departments[0]?.name || '');
  const [allocateSubTab, setAllocateSubTab] = useState<'subjects' | 'creative'>('subjects');
  const [allocateGradeFilter, setAllocateGradeFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [allocateDeptFilter, setAllocateDeptFilter] = useState<string>('all');
  const [allocateOnlyUnassigned, setAllocateOnlyUnassigned] = useState(false);
  const [allocateSearch, setAllocateSearch] = useState('');
  const [selectedCiIds, setSelectedCiIds] = useState<Set<string>>(new Set());
  const [electiveGroupInput, setElectiveGroupInput] = useState('3학년선택A');
  const [expandedAuditDeptId, setExpandedAuditDeptId] = useState<string | null>(null);

  const totalWeeklyPeriods = term.period_config.reduce((s, d) => s + d.periods, 0);

  // 선택과목 그룹 최댓값 보정 포함 학반별 배당 시수 검증 (고정블록 임의 가산 없이 실제 배당 시수만 합산)
  const classAuditRows = useMemo(() => {
    const homeroomMap = new Map<string, TbTeacher>();
    for (const t of data.teachers) {
      if (t.homeroom_class) homeroomMap.set(t.homeroom_class, t);
    }

    return data.classes.map((cls) => {
      const items = data.curriculumItems.filter((ci) => ci.target_classes.includes(cls.class_code));
      // 선택군::트랙 단위로 먼저 트랙 내부 합계를 구한 뒤, 각 선택군별 최댓값만 합산
      const groupTrackSums = new Map<string, Map<string, number>>();
      let nonElectiveSum = 0;
      let creativeAssignedHours = 0;
      for (const ci of items) {
        if (!ci.department_name || ci.department_name.trim() === '') continue;
        if (ci.subject_category === '창체' || ci.lesson_type === '고정블록') {
          creativeAssignedHours += ci.weekly_hours;
          continue;
        }
        const { baseGroup, track } = parseElectiveGroup(ci.elective_group);
        if (baseGroup) {
          if (!groupTrackSums.has(baseGroup)) groupTrackSums.set(baseGroup, new Map());
          const trackMap = groupTrackSums.get(baseGroup)!;
          const trackKey = track || ci.id;
          trackMap.set(trackKey, (trackMap.get(trackKey) || 0) + ci.weekly_hours);
        } else {
          nonElectiveSum += ci.weekly_hours;
        }
      }
      const electiveSum = Array.from(groupTrackSums.values()).reduce(
        (sum, trackMap) => sum + Math.max(0, ...Array.from(trackMap.values())),
        0
      );

      const subjectHours = nonElectiveSum + electiveSum;
      const curriculumSum = subjectHours + creativeAssignedHours;
      const placedSum = data.slots.filter((s) => s.class_code === cls.class_code).length;
      const homeroomTeacher = homeroomMap.get(cls.class_code) || null;
      return {
        cls,
        curriculumSum,
        subjectHours,
        creativeAssignedHours,
        fixedBlockHours: 0,
        placedSum,
        homeroomTeacher,
      };
    });
  }, [data.classes, data.curriculumItems, data.slots, data.teachers]);

  // 교과(학과)별 시수 배당 종합 검증 (교과 + 진로 + 동아리 vs 소속 교사 가용 시수)
  const deptAuditSummary = useMemo(() => {
    const isCareerItem = (ci: TbCurriculumItem) =>
      ci.subject_category === '창체' || ci.subject_name.includes('진로');
    const homeroomDeduction = Number(term.role_credits?.['담임'] ?? 1.5);
    const clubUnitHours = Number(term.role_credits?.['동아리'] ?? 0.5);

    const rows = data.departments.map((dept) => {
      const teachersInDept = data.teachers.filter((t) => t.affiliation === dept.name);
      const availableHours = Number(
        teachersInDept
          .reduce(
            (sum, t) =>
              sum + Math.max(0, (t.base_credit_limit ?? 18) - (t.homeroom_class ? homeroomDeduction : 0)),
            0
          )
          .toFixed(1)
      );

      const subjectItemsInDept = data.curriculumItems.filter(
        (ci) => ci.lesson_type !== '고정블록' && !isCareerItem(ci) && ci.department_name === dept.name
      );
      const subjectHours = Number(
        subjectItemsInDept
          .reduce((sum, ci) => sum + ci.weekly_hours * ci.target_classes.length, 0)
          .toFixed(1)
      );

      const careerItemsInDept = data.curriculumItems.filter(
        (ci) => isCareerItem(ci) && ci.department_name === dept.name
      );
      const careerHours = Number(
        careerItemsInDept
          .reduce((sum, ci) => sum + ci.weekly_hours * ci.target_classes.length, 0)
          .toFixed(1)
      );

      const clubQuota = dept.club_quota ?? 0;
      const clubHours = Number((clubQuota * clubUnitHours).toFixed(1));
      const totalAssignedHours = Number((subjectHours + careerHours + clubHours).toFixed(1));
      const diffHours = Number((availableHours - totalAssignedHours).toFixed(1));

      return {
        dept,
        teacherCount: teachersInDept.length,
        availableHours,
        subjectHours,
        careerHours,
        clubQuota,
        clubHours,
        totalAssignedHours,
        diffHours,
        subjectItemsInDept,
        careerItemsInDept,
      };
    });

    const unassignedSubjectCount = data.curriculumItems.filter(
      (ci) => ci.lesson_type !== '고정블록' && !isCareerItem(ci) && (!ci.department_name || !ci.department_name.trim())
    ).length;

    const unassignedCareerClasses = Array.from(
      new Set(
        data.curriculumItems
          .filter((ci) => isCareerItem(ci) && (!ci.department_name || !ci.department_name.trim()))
          .flatMap((ci) => ci.target_classes)
      )
    );

    const overloadedDeptCount = rows.filter((r) => r.diffHours < 0).length;

    return {
      rows,
      unassignedSubjectCount,
      unassignedCareerClasses,
      overloadedDeptCount,
      clubUnitHours,
    };
  }, [data.departments, data.teachers, data.curriculumItems, term.role_credits]);

  const missingHomeroomCount = classAuditRows.filter((r) => !r.homeroomTeacher).length;
  const mismatchClassCount = classAuditRows.filter((r) => r.curriculumSum !== totalWeeklyPeriods).length;
  const matchedClassCount = classAuditRows.length - mismatchClassCount;
  const pendingExceptionCount = data.exceptionDocs.filter((d) => d.status === 'submitted').length;
  const submittedDeptCount = data.departments.filter((d) => d.submission_status === 'submitted').length;

  // 담임 수동 지정 핸들러
  const assignHomeroom = (classCode: string, teacherId: string) => {
    onUpdateData((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => {
        if (t.id === teacherId) return { ...t, homeroom_class: classCode };
        if (t.homeroom_class === classCode) return { ...t, homeroom_class: '' };
        return t;
      }),
    }));
    toast({ title: `${classCode} 담임이 변경되었습니다.` });
  };

  // 학과 제출 상태 토글
  const toggleDeptSubmit = (deptId: string) => {
    onUpdateData((prev) => ({
      ...prev,
      departments: prev.departments.map((d) =>
        d.id === deptId
          ? { ...d, submission_status: d.submission_status === 'submitted' ? 'draft' : 'submitted' }
          : d
      ),
    }));
  };

  // 다교과 분담: 반별 나누기
  const handleSplitItemByClass = (ciId: string) => {
    const ci = data.curriculumItems.find((x) => x.id === ciId);
    if (!ci || ci.target_classes.length <= 1) {
      toast({ title: '2개 이상의 반이 묶여 있을 때 반별로 나눌 수 있습니다.' });
      return;
    }
    const splitItems = ci.target_classes.map((cls, idx) => ({
      ...ci,
      id: `${ci.id}-cls-${idx}-${Date.now()}`,
      target_classes: [cls],
    }));
    onUpdateData((prev) => ({
      ...prev,
      curriculumItems: prev.curriculumItems.flatMap((x) => (x.id === ciId ? splitItems : [x])),
    }));
    toast({ title: `'${ci.subject_name}'을(를) ${ci.target_classes.length}개 반별로 분리했습니다.` });
  };

  // 다교과 분담: 1개 반 내 시수 쪼개기
  const handleSplitItemHours = (ciId: string) => {
    const ci = data.curriculumItems.find((x) => x.id === ciId);
    if (!ci || ci.weekly_hours < 2) {
      toast({ title: '2시간 이상 과목만 시수를 쪼갤 수 있습니다.' });
      return;
    }
    const half = Math.floor(ci.weekly_hours / 2);
    const rest = ci.weekly_hours - half;
    const itemA = { ...ci, weekly_hours: half, weekly_slots: half };
    const itemB = {
      ...ci,
      id: `${ci.id}-split-${Date.now()}`,
      department_name: ci.department_name === '국어' ? '스마트전기과' : '국어',
      weekly_hours: rest,
      weekly_slots: rest,
    };
    onUpdateData((prev) => ({
      ...prev,
      curriculumItems: prev.curriculumItems.flatMap((x) => (x.id === ciId ? [itemA, itemB] : [x])),
    }));
    toast({ title: `'${ci.subject_name}' 시수를 ${half}h / ${rest}h로 쪼개었습니다.` });
  };

  // 시수 쪼개기 다시 합치기 (동일 학년·과목명·개설반)
  const handleMergeSplitHours = (ciId: string) => {
    const ci = data.curriculumItems.find((x) => x.id === ciId);
    if (!ci) return;
    const classSig = [...ci.target_classes].sort().join(',');
    const siblings = data.curriculumItems.filter(
      (x) =>
        x.grade === ci.grade &&
        x.subject_name === ci.subject_name &&
        x.lesson_type !== '고정블록' &&
        [...x.target_classes].sort().join(',') === classSig
    );
    if (siblings.length <= 1) return;
    const totalHours = siblings.reduce((s, x) => s + x.weekly_hours, 0);
    const totalSlots = siblings.reduce((s, x) => s + x.weekly_slots, 0);
    const merged = {
      ...ci,
      weekly_hours: totalHours,
      weekly_slots: totalSlots,
    };
    const siblingIds = new Set(siblings.map((s) => s.id));
    let inserted = false;
    onUpdateData((prev) => ({
      ...prev,
      curriculumItems: prev.curriculumItems.flatMap((x) => {
        if (!siblingIds.has(x.id)) return [x];
        if (!inserted) {
          inserted = true;
          return [merged];
        }
        return [];
      }),
    }));
    toast({ title: `'${ci.subject_name}' 시수를 ${totalHours}h로 다시 합쳤습니다.` });
  };

  // 반별 나누기 다시 합치기 (동일 학년·과목명·담당교과·시수)
  const handleMergeSplitClasses = (ciId: string) => {
    const ci = data.curriculumItems.find((x) => x.id === ciId);
    if (!ci) return;
    const siblings = data.curriculumItems.filter(
      (x) =>
        x.grade === ci.grade &&
        x.subject_name === ci.subject_name &&
        x.department_name === ci.department_name &&
        x.weekly_hours === ci.weekly_hours &&
        x.lesson_type !== '고정블록'
    );
    if (siblings.length <= 1) return;
    const mergedClasses = Array.from(new Set(siblings.flatMap((s) => s.target_classes))).sort((a, b) =>
      a.localeCompare(b, 'ko')
    );
    const merged = { ...ci, target_classes: mergedClasses };
    const siblingIds = new Set(siblings.map((s) => s.id));
    let inserted = false;
    onUpdateData((prev) => ({
      ...prev,
      curriculumItems: prev.curriculumItems.flatMap((x) => {
        if (!siblingIds.has(x.id)) return [x];
        if (!inserted) {
          inserted = true;
          return [merged];
        }
        return [];
      }),
    }));
    toast({ title: `'${ci.subject_name}' ${mergedClasses.length}개 반을 하나로 합쳤습니다.` });
  };

  const [expandedClassCode, setExpandedClassCode] = useState<string | null>(null);
  const [onlyMismatchClasses, setOnlyMismatchClasses] = useState(false);

  // 창체·진로활동 학반을 특정 교과/학과에 배정 (또는 미배정으로 회수)
  const assignCareerClassToDept = (classCode: string, targetDeptName: string) => {
    const isCareerItem = (ci: TbCurriculumItem) =>
      ci.subject_category === '창체' || ci.subject_name.includes('진로');
    const sourceItem = data.curriculumItems.find(
      (ci) => isCareerItem(ci) && ci.target_classes.includes(classCode)
    );
    const clsObj = data.classes.find((c) => c.class_code === classCode);
    const grade = clsObj?.grade ?? 1;

    onUpdateData((prev) => {
      let nextItems = prev.curriculumItems.flatMap((ci) => {
        if (!sourceItem || ci.id !== sourceItem.id) return [ci];
        if (ci.target_classes.length === 1) {
          return [{ ...ci, department_name: targetDeptName }];
        }
        const rest = ci.target_classes.filter((c) => c !== classCode);
        return [{ ...ci, target_classes: rest }];
      });

      if (!sourceItem || sourceItem.target_classes.length > 1) {
        const existingTarget = nextItems.find(
          (ci) =>
            isCareerItem(ci) &&
            ci.department_name === targetDeptName &&
            ci.grade === grade &&
            ci.weekly_hours === (sourceItem?.weekly_hours ?? 1)
        );
        if (existingTarget) {
          nextItems = nextItems.map((ci) =>
            ci.id === existingTarget.id
              ? { ...ci, target_classes: Array.from(new Set([...ci.target_classes, classCode])) }
              : ci
          );
        } else {
          nextItems = [
            ...nextItems,
            {
              id: `ci-career-${classCode}-${Date.now()}`,
              term_id: term.id,
              grade,
              department_name: targetDeptName,
              course_type: clsObj?.course_type || '일반',
              target_classes: [classCode],
              subject_category: '창체',
              lesson_type: '이론',
              subject_name: sourceItem?.subject_name || '진로활동',
              short_name: sourceItem?.short_name || '진로',
              ncs_units: [],
              weekly_hours: sourceItem?.weekly_hours ?? 1,
              weekly_slots: sourceItem?.weekly_slots ?? 1,
              elective_group: '',
              is_co_teaching: false,
              max_consecutive_hours: 1,
              consecutive_override_reason: '',
              default_room_id: null,
            },
          ];
        }
      }
      return { ...prev, curriculumItems: nextItems };
    });
  };

  // 교육과정 항목 안전 삭제 (배치된 슬롯 있으면 차단)
  const deleteCurriculumItems = (ids: string[]) => {
    const idSet = new Set(ids);
    const linkedAsgIds = new Set(
      data.assignments.filter((a) => a.curriculum_item_id && idSet.has(a.curriculum_item_id)).map((a) => a.id)
    );
    const hasPlacedSlots = data.slots.some((s) => s.assignment_id && linkedAsgIds.has(s.assignment_id));
    if (hasPlacedSlots) {
      toast({
        title: '삭제할 수 없습니다',
        description: '이미 시간표에 배치된 수업이 있는 과목입니다. 먼저 시간표 배치를 해제해 주세요.',
        variant: 'destructive',
      });
      return;
    }
    onUpdateData((p) => ({
      ...p,
      curriculumItems: p.curriculumItems.filter((ci) => !idSet.has(ci.id)),
      assignments: p.assignments.filter((a) => !a.curriculum_item_id || !idSet.has(a.curriculum_item_id)),
    }));
    toast({ title: `${ids.length}개 과목이 삭제되었습니다.` });
  };

  const adjustDept = data.departments.find((d) => d.id === adjustDeptId) || data.departments[0];

  return (
    <div className="space-y-4">
      {/* 상단 툴바 & 탭 */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border rounded-xl p-3 shadow-sm">
        <div className="flex flex-wrap gap-1 bg-slate-100 p-1 rounded-lg text-xs">
          {[
            { id: 'overview', label: '① 한눈에 보기 · 기초설정', icon: Layers },
            { id: 'allocate', label: '② 교육과정 통합 배분', icon: Split },
            { id: 'audit', label: `③ 종합 점검 센터${missingHomeroomCount + pendingExceptionCount > 0 ? ` (${missingHomeroomCount + pendingExceptionCount})` : ''}`, icon: ClipboardCheck },
            { id: 'adjust', label: '④ 전교 시간표 협의 조정', icon: SlidersHorizontal },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setAdminTab(t.id as typeof adminTab)}
                className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition ${
                  adminTab === t.id ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setTermConfigOpen(true)}>
            <Settings className="w-3.5 h-3.5 mr-1.5" />기초 설정 (3단 탭)
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setDeptModalOpen(true)}>
            학과/교과 ({data.departments.length})
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setClassModalOpen(true)}>
            학반·코스 ({data.classes.length})
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setTeacherModalOpen(true)}>
            <Users className="w-3.5 h-3.5 mr-1.5" />교사 풀 ({data.teachers.length})
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onOpenRoomModal}>
            <Building2 className="w-3.5 h-3.5 mr-1.5" />실습실 ({data.rooms.length})
          </Button>
        </div>
      </div>

      {/* ================================================================== */}
      {/* ① 한눈에 보기 (아코디언)                                           */}
      {/* ================================================================== */}
      {adminTab === 'overview' && (
        <div className="space-y-4">
          <div className="border rounded-xl bg-white shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setSummaryAccordionOpen((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between bg-slate-50 border-b text-left"
            >
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-bold text-slate-800 text-sm">
                  학과별 진행 현황 · 고정 시간표 · 기준 시수 한눈에 보기
                </span>
                <Badge variant="outline">주당 {totalWeeklyPeriods}교시</Badge>
                <Badge variant="outline">최대 {rules.maxConsecutiveHours}연강</Badge>
                <Badge variant="secondary">
                  제출 {submittedDeptCount}/{data.departments.length}
                </Badge>
              </div>
              {summaryAccordionOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {summaryAccordionOpen && (
              <div className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-3 rounded-lg border bg-slate-50/70 space-y-1.5">
                  <div className="font-bold text-slate-800 mb-1">고정 시간표 블록 ({term.fixed_blocks.length}건)</div>
                  {term.fixed_blocks.map((fb) => (
                    <div key={fb.id} className="flex items-center justify-between gap-2 bg-white px-2 py-1 rounded border">
                      <span>
                        <b>{fb.day} {(fb.periods || [fb.period]).join(',')}교시</b> : {fb.label}
                      </span>
                      <Badge variant="outline" className="text-[10px]">{fb.grades.join(',')}학년</Badge>
                    </div>
                  ))}
                </div>

                <div className="p-3 rounded-lg border bg-slate-50/70 space-y-1.5">
                  <div className="font-bold text-slate-800 mb-1">보직 · 기준 시수 (권장 가이드)</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.entries(term.role_credits).map(([k, v]) => (
                      <div key={k} className="flex justify-between bg-white px-2 py-1 rounded border">
                        <span className="text-slate-600">{k}</span>
                        <span className="font-bold">{v}h</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-3 rounded-lg border bg-slate-50/70 space-y-1.5">
                  <div className="font-bold text-slate-800 mb-1">학과/교과 제출 현황 (클릭해 전환)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {data.departments.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => toggleDeptSubmit(d.id)}
                        className={`px-2 py-1 rounded border text-[11px] font-medium transition ${
                          d.submission_status === 'submitted'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        {d.name} {d.submission_status === 'submitted' ? '✓' : ''}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* ② 교육과정 한 화면 통합 배분                                       */}
      {/* ================================================================== */}
      {adminTab === 'allocate' && (() => {
        const subjectItems = data.curriculumItems.filter((ci) => ci.lesson_type !== '고정블록');
        const unassignedSubjectCount = subjectItems.filter((ci) => !ci.department_name).length;

        const isCareerItem = (ci: TbCurriculumItem) =>
          ci.subject_category === '창체' || ci.subject_name.includes('진로');
        const careerItems = data.curriculumItems.filter(isCareerItem);
        const assignedCareerClasses = new Set(
          careerItems.filter((ci) => ci.department_name).flatMap((ci) => ci.target_classes)
        );
        const unallocatedCareerClasses = Array.from(
          new Set(careerItems.filter((ci) => !ci.department_name).flatMap((ci) => ci.target_classes))
        );

        // 교과별 배분 시수 집계
        const deptHoursMap = new Map<string, { hours: number; count: number }>();
        subjectItems.forEach((ci) => {
          const key = ci.department_name || '__unassigned__';
          const prev = deptHoursMap.get(key) || { hours: 0, count: 0 };
          deptHoursMap.set(key, {
            hours: prev.hours + ci.weekly_hours * ci.target_classes.length,
            count: prev.count + 1,
          });
        });

        const filteredSubjects = subjectItems.filter((ci) => {
          if (allocateGradeFilter !== 'all' && ci.grade !== allocateGradeFilter) return false;
          if (allocateOnlyUnassigned && ci.department_name) return false;
          if (allocateDeptFilter === '__unassigned__' && ci.department_name) return false;
          if (
            allocateDeptFilter !== 'all' &&
            allocateDeptFilter !== '__unassigned__' &&
            ci.department_name !== allocateDeptFilter
          ) {
            return false;
          }
          const q = allocateSearch.trim().toLowerCase();
          if (q) {
            const hay = [
              ci.subject_name,
              ci.department_name,
              ci.elective_group,
              ...ci.target_classes,
              ...ci.ncs_units.map((u) => u.name),
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const allFilteredSelected =
          filteredSubjects.length > 0 && filteredSubjects.every((ci) => selectedCiIds.has(ci.id));

        return (
          <div className="border rounded-xl bg-white p-4 shadow-sm space-y-3">
            {/* 상단 헤더 & 하위 탭 전환 */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setAllocateSubTab('subjects')}
                    className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                      allocateSubTab === 'subjects'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>교과 배분</span>
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4">
                      {subjectItems.length}
                    </Badge>
                    {unassignedSubjectCount > 0 && (
                      <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-4">
                        미배정 {unassignedSubjectCount}
                      </Badge>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocateSubTab('creative')}
                    className={`px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                      allocateSubTab === 'creative'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>창체 (동아리·진로)</span>
                    {unallocatedCareerClasses.length > 0 && (
                      <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-4">
                        미배정 {unallocatedCareerClasses.length}반
                      </Badge>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => {
                    const gradeClasses = data.classes
                      .filter((c) => c.grade === newSubjGrade)
                      .map((c) => c.class_code);
                    setNewSubjClasses(gradeClasses.slice(0, 1));
                    setNewSubjName('');
                    setAddSubjectOpen(true);
                  }}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />새 과목 추가
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700"
                  onClick={() => setCurriculumImportOpen(true)}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />엑셀 일괄 입력
                </Button>
              </div>
            </div>

            {allocateSubTab === 'creative' ? (
              /* 창체(동아리 · 진로활동) 집중 배분 화면 */
              (() => {
                const clubUnitHours = Number(term.role_credits?.['동아리'] ?? 0.5);
                const uniqueCareerHours = Array.from(
                  new Set(careerItems.map((ci) => Number(ci.weekly_hours)).filter((h) => h > 0))
                );
                const careerUnitLabel =
                  uniqueCareerHours.length === 1
                    ? `${uniqueCareerHours[0]}h/반`
                    : uniqueCareerHours.length > 1
                      ? `${Math.min(...uniqueCareerHours)}~${Math.max(...uniqueCareerHours)}h/반`
                      : '1h/반';
                const totalClubQuota = data.departments.reduce((s, d) => s + (d.club_quota ?? 0), 0);
                const totalClubHours = Number((totalClubQuota * clubUnitHours).toFixed(1));
                const totalCareerHours = careerItems
                  .filter((ci) => ci.department_name)
                  .reduce((s, ci) => s + ci.weekly_hours * ci.target_classes.length, 0);

                return (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/60 border border-emerald-200 rounded-xl px-3 py-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="outline" className="text-[11px] bg-white border-emerald-300 text-emerald-800">
                          동아리 총 {totalClubQuota}명 ({totalClubHours}h)
                        </Badge>
                        <Badge variant="outline" className="text-[11px] bg-white border-teal-300 text-teal-800">
                          진로활동 배분 {totalCareerHours}h ({assignedCareerClasses.size}개 반)
                        </Badge>
                        {unallocatedCareerClasses.length > 0 && (
                          <Badge variant="destructive" className="text-[10px]">
                            미배정 {unallocatedCareerClasses.length}반: {unallocatedCareerClasses.join(', ')}
                          </Badge>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-600">
                        * 동아리({clubUnitHours}h/명)와 진로활동({careerUnitLabel})을 교과·학과별로 배당합니다.
                      </span>
                    </div>

                    <div className="border rounded-lg bg-white overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b text-slate-600">
                          <tr>
                            <th className="p-2.5 text-left w-36">학과 / 교과</th>
                            <th className="p-2.5 text-left w-60">동아리 시수 배분 ({clubUnitHours}h/명)</th>
                            <th className="p-2.5 text-left">진로활동 시수 배분 ({careerUnitLabel})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {data.departments.map((d) => {
                            const clubQuota = d.club_quota ?? 0;
                            const assignedClubs = data.teachers.filter(
                              (t) => t.affiliation === d.name && t.club_credit > 0
                            ).length;
                            const deptCareerItems = careerItems.filter((ci) => ci.department_name === d.name);
                            const deptCareerClasses = deptCareerItems.flatMap((ci) =>
                              ci.target_classes.map((cc) => ({ cc, hours: ci.weekly_hours }))
                            );
                            const deptCareerHours = deptCareerClasses.reduce((s, x) => s + x.hours, 0);
                            const addableClasses =
                              unallocatedCareerClasses.length > 0
                                ? unallocatedCareerClasses
                                : data.classes
                                    .map((c) => c.class_code)
                                    .filter((cc) => !assignedCareerClasses.has(cc));

                            return (
                              <tr key={d.id} className="hover:bg-slate-50/60">
                                <td className="p-2.5 font-semibold text-slate-800">{d.name}</td>
                                <td className="p-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="h-6 w-6"
                                      disabled={clubQuota <= 0}
                                      onClick={() =>
                                        onUpdateData((p) => ({
                                          ...p,
                                          departments: p.departments.map((x) =>
                                            x.id === d.id ? { ...x, club_quota: Math.max(0, clubQuota - 1) } : x
                                          ),
                                        }))
                                      }
                                    >
                                      -
                                    </Button>
                                    <Input
                                      type="number"
                                      min={0}
                                      max={15}
                                      className="h-6 w-12 text-center text-xs px-1"
                                      value={clubQuota}
                                      onChange={(e) => {
                                        const val = Math.max(0, Number(e.target.value) || 0);
                                        onUpdateData((p) => ({
                                          ...p,
                                          departments: p.departments.map((x) =>
                                            x.id === d.id ? { ...x, club_quota: val } : x
                                          ),
                                        }));
                                      }}
                                    />
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="h-6 w-6"
                                      onClick={() =>
                                        onUpdateData((p) => ({
                                          ...p,
                                          departments: p.departments.map((x) =>
                                            x.id === d.id ? { ...x, club_quota: clubQuota + 1 } : x
                                          ),
                                        }))
                                      }
                                    >
                                      +
                                    </Button>
                                    <span className="text-[11px] text-slate-600 ml-1">
                                      명 ({Number((clubQuota * clubUnitHours).toFixed(1))}h · 교사 {assignedClubs}/{clubQuota})
                                    </span>
                                  </div>
                                </td>
                                <td className="p-2.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-teal-700 mr-1">{deptCareerHours}h</span>
                                    {deptCareerClasses.map(({ cc, hours }) => (
                                      <Badge
                                        key={cc}
                                        variant="secondary"
                                        className="text-[10px] bg-teal-50 text-teal-800 border border-teal-200 flex items-center gap-1"
                                      >
                                        {cc} ({hours}h)
                                        <button
                                          type="button"
                                          className="hover:text-rose-600 font-bold"
                                          onClick={() => assignCareerClassToDept(cc, '')}
                                          title="미배정으로 회수"
                                        >
                                          ×
                                        </button>
                                      </Badge>
                                    ))}
                                    {addableClasses.length > 0 && (
                                      <Select
                                        value=""
                                        onValueChange={(cc) => {
                                          if (cc) assignCareerClassToDept(cc, d.name);
                                        }}
                                      >
                                        <SelectTrigger className="h-6 w-28 text-[11px] bg-white">
                                          <SelectValue placeholder="+ 학반 배정" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {addableClasses.map((cc) => (
                                            <SelectItem key={cc} value={cc}>
                                              {cc}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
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
                );
              })()
            ) : (
              /* 일반·전공 교과 배분 (단순 검토형) */
              <div className="space-y-2.5">
                {/* 1줄: 학년 + 미배정만 + 검색 */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 1, 2, 3] as const).map((g) => (
                      <button
                        key={String(g)}
                        type="button"
                        onClick={() => setAllocateGradeFilter(g)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                          allocateGradeFilter === g
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {g === 'all' ? '전체 학년' : `${g}학년`}
                      </button>
                    ))}
                    <span className="text-slate-200 px-0.5">|</span>
                    <button
                      type="button"
                      onClick={() => setAllocateOnlyUnassigned((v) => !v)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                        allocateOnlyUnassigned
                          ? 'bg-amber-600 text-white border-amber-600'
                          : unassignedSubjectCount > 0
                            ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                            : 'bg-white text-slate-500 border-slate-200'
                      }`}
                    >
                      미배정만 ({unassignedSubjectCount})
                    </button>
                  </div>

                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <Input
                      className="h-8 pl-8 text-xs"
                      placeholder="과목명, 반, NCS 검색..."
                      value={allocateSearch}
                      onChange={(e) => setAllocateSearch(e.target.value)}
                    />
                  </div>
                </div>

                {/* 2줄: 교과별 배분 시수 요약 알약 (클릭 시 해당 교과 필터) */}
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/80 border border-slate-200/80 rounded-xl p-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAllocateDeptFilter('all')}
                    className={`px-2 py-0.5 rounded-full font-bold border cursor-pointer transition-colors ${
                      allocateDeptFilter === 'all'
                        ? 'bg-slate-800 text-white border-slate-800'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    전체 ({subjectItems.length}건)
                  </button>
                  {data.departments.map((d) => {
                    const info = deptHoursMap.get(d.name);
                    if (!info) return null;
                    const active = allocateDeptFilter === d.name;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setAllocateDeptFilter(active ? 'all' : d.name)}
                        className={`px-2 py-0.5 rounded-full font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        {d.name} {info.hours}h
                      </button>
                    );
                  })}
                  {unassignedSubjectCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAllocateDeptFilter(
                          allocateDeptFilter === '__unassigned__' ? 'all' : '__unassigned__'
                        )
                      }
                      className={`px-2 py-0.5 rounded-full font-bold border cursor-pointer transition-colors ${
                        allocateDeptFilter === '__unassigned__'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      미지정 {unassignedSubjectCount}건
                    </button>
                  )}
                </div>

                {/* 선택 시에만 나타나는 일괄 작업 바 */}
                {selectedCiIds.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2 bg-indigo-50/90 border border-indigo-200 rounded-xl px-3 py-2 text-xs animate-in fade-in">
                    <span className="font-bold text-indigo-900">
                      선택 {selectedCiIds.size}건:
                    </span>
                    <Select
                      value=""
                      onValueChange={(deptName) => {
                        if (!deptName) return;
                        onUpdateData((p) => ({
                          ...p,
                          curriculumItems: p.curriculumItems.map((x) =>
                            selectedCiIds.has(x.id) ? { ...x, department_name: deptName } : x
                          ),
                        }));
                        toast({
                          title: `선택한 ${selectedCiIds.size}개 과목을 '${deptName}'(으)로 일괄 배정했습니다.`,
                        });
                        setSelectedCiIds(new Set());
                      }}
                    >
                      <SelectTrigger className="h-7 w-36 bg-white text-xs font-semibold">
                        <SelectValue placeholder="담당 교과 일괄 지정" />
                      </SelectTrigger>
                      <SelectContent>
                        {data.departments.map((d) => (
                          <SelectItem key={d.id} value={d.name}>
                            {d.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <span className="text-indigo-200">|</span>

                    <Input
                      className="h-7 w-36 bg-white text-xs"
                      placeholder="동시수업 그룹명..."
                      value={electiveGroupInput}
                      onChange={(e) => setElectiveGroupInput(e.target.value)}
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs bg-violet-600 hover:bg-violet-700"
                      disabled={!electiveGroupInput.trim()}
                      onClick={() => {
                        onUpdateData((p) => ({
                          ...p,
                          curriculumItems: p.curriculumItems.map((x) =>
                            selectedCiIds.has(x.id) ? { ...x, elective_group: electiveGroupInput.trim() } : x
                          ),
                        }));
                        toast({
                          title: `${selectedCiIds.size}개 과목을 동시수업 '${electiveGroupInput.trim()}'(으)로 묶었습니다.`,
                        });
                        setSelectedCiIds(new Set());
                      }}
                    >
                      동시수업 묶기
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs bg-white"
                      onClick={() => {
                        onUpdateData((p) => ({
                          ...p,
                          curriculumItems: p.curriculumItems.map((x) =>
                            selectedCiIds.has(x.id) ? { ...x, elective_group: '' } : x
                          ),
                        }));
                        setSelectedCiIds(new Set());
                      }}
                    >
                      그룹 해제
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="h-7 text-xs ml-auto"
                      onClick={() => {
                        deleteCurriculumItems(Array.from(selectedCiIds));
                        setSelectedCiIds(new Set());
                      }}
                    >
                      <Trash2 className="w-3 h-3 mr-1" />삭제
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setSelectedCiIds(new Set())}
                    >
                      선택 해제
                    </Button>
                  </div>
                )}

                {/* 심플 교과 배분 테이블 */}
                <div className="border rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="p-2 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={allFilteredSelected}
                            onChange={(e) => {
                              const next = new Set(selectedCiIds);
                              if (e.target.checked) {
                                filteredSubjects.forEach((ci) => next.add(ci.id));
                              } else {
                                filteredSubjects.forEach((ci) => next.delete(ci.id));
                              }
                              setSelectedCiIds(next);
                            }}
                          />
                        </th>
                        <th className="p-2 text-center w-14">학년</th>
                        <th className="p-2 text-left w-40">개설 반</th>
                        <th className="p-2 text-left">과목명</th>
                        <th className="p-2 text-center w-20">시수</th>
                        <th className="p-2 text-left w-44">담당 교과</th>
                        <th className="p-2 text-center w-12">관리</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {filteredSubjects.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-slate-400">
                            조건에 해당하는 교과가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        filteredSubjects.map((ci) => {
                          const classSig = [...ci.target_classes].sort().join(',');
                          const canMergeHours =
                            subjectItems.filter(
                              (x) =>
                                x.grade === ci.grade &&
                                x.subject_name === ci.subject_name &&
                                [...x.target_classes].sort().join(',') === classSig
                            ).length > 1;
                          const canMergeClasses =
                            subjectItems.filter(
                              (x) =>
                                x.grade === ci.grade &&
                                x.subject_name === ci.subject_name &&
                                x.department_name === ci.department_name &&
                                x.weekly_hours === ci.weekly_hours
                            ).length > 1;
                          const isUnassigned = !ci.department_name;

                          return (
                            <tr
                              key={ci.id}
                              className={
                                isUnassigned
                                  ? 'bg-amber-50/70 hover:bg-amber-50'
                                  : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="p-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={selectedCiIds.has(ci.id)}
                                  onChange={(e) => {
                                    const next = new Set(selectedCiIds);
                                    if (e.target.checked) next.add(ci.id);
                                    else next.delete(ci.id);
                                    setSelectedCiIds(next);
                                  }}
                                />
                              </td>
                              <td className="p-2 text-center font-bold text-slate-600">
                                {ci.grade}학년
                              </td>
                              <td className="p-2 font-semibold text-slate-800">
                                {ci.target_classes.join(', ')}
                              </td>
                              <td className="p-2">
                                <div className="font-semibold text-slate-900 flex items-center flex-wrap gap-1">
                                  <span>{ci.subject_name}</span>
                                  <Badge variant="outline" className="text-[10px] font-medium">
                                    {ci.lesson_type}
                                  </Badge>
                                  {ci.elective_group && (
                                    <Badge className="text-[10px] bg-violet-600">
                                      선택:{ci.elective_group}
                                    </Badge>
                                  )}
                                </div>
                                {ci.ncs_units.length > 0 && (
                                  <div className="text-[10px] text-slate-500 mt-0.5 truncate max-w-md">
                                    NCS: {ci.ncs_units.map((u) => u.name).join(' · ')}
                                  </div>
                                )}
                              </td>
                              <td className="p-2 text-center">
                                <Input
                                  type="number"
                                  min={0.5}
                                  max={20}
                                  step={0.5}
                                  className="h-7 w-14 text-center mx-auto font-bold"
                                  value={ci.weekly_hours}
                                  onChange={(e) => {
                                    const v = Math.max(0.5, Number(e.target.value) || 0.5);
                                    onUpdateData((p) => ({
                                      ...p,
                                      curriculumItems: p.curriculumItems.map((x) =>
                                        x.id === ci.id
                                          ? { ...x, weekly_hours: v, weekly_slots: Math.ceil(v) }
                                          : x
                                      ),
                                    }));
                                  }}
                                />
                              </td>
                              <td className="p-2">
                                <Select
                                  value={ci.department_name || ''}
                                  onValueChange={(v) =>
                                    onUpdateData((p) => ({
                                      ...p,
                                      curriculumItems: p.curriculumItems.map((x) =>
                                        x.id === ci.id ? { ...x, department_name: v } : x
                                      ),
                                    }))
                                  }
                                >
                                  <SelectTrigger
                                    className={`h-7 text-xs ${
                                      isUnassigned ? 'border-amber-400 bg-white text-amber-800 font-bold' : ''
                                    }`}
                                  >
                                    <SelectValue placeholder="미지정 (선택)" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {data.departments.map((d) => (
                                      <SelectItem key={d.id} value={d.name}>
                                        {d.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </td>
                              <td className="p-2 text-center">
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7 text-slate-500 hover:text-slate-900"
                                      title="분담·합치기·삭제"
                                    >
                                      <MoreHorizontal className="w-4 h-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-40 text-xs">
                                    {ci.target_classes.length > 1 && (
                                      <DropdownMenuItem onSelect={() => handleSplitItemByClass(ci.id)}>
                                        반별 나누기
                                      </DropdownMenuItem>
                                    )}
                                    {ci.weekly_hours >= 2 && (
                                      <DropdownMenuItem onSelect={() => handleSplitItemHours(ci.id)}>
                                        교과 분배 (시수 쪼개기)
                                      </DropdownMenuItem>
                                    )}
                                    {canMergeHours && (
                                      <DropdownMenuItem
                                        className="text-indigo-700"
                                        onSelect={() => handleMergeSplitHours(ci.id)}
                                      >
                                        쪼갠 시수 합치기
                                      </DropdownMenuItem>
                                    )}
                                    {canMergeClasses && (
                                      <DropdownMenuItem
                                        className="text-emerald-700"
                                        onSelect={() => handleMergeSplitClasses(ci.id)}
                                      >
                                        나눈 반 합치기
                                      </DropdownMenuItem>
                                    )}
                                    {(ci.target_classes.length > 1 ||
                                      ci.weekly_hours >= 2 ||
                                      canMergeHours ||
                                      canMergeClasses) && <DropdownMenuSeparator />}
                                    <DropdownMenuItem
                                      className="text-rose-600 focus:text-rose-700"
                                      onSelect={() => deleteCurriculumItems([ci.id])}
                                    >
                                      과목 삭제
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* ================================================================== */}
      {/* ③ 종합 점검 · 재검토 센터                                        */}
      {/* ================================================================== */}
      {adminTab === 'audit' && (
        <div className="space-y-4">
          {/* 상단 3종 누락/초과 즉시 점검 배너 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAdminTab('allocate');
                setAllocateSubTab('subjects');
                setAllocateOnlyUnassigned(true);
              }}
              className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                deptAuditSummary.unassignedSubjectCount > 0
                  ? 'bg-amber-50/80 border-amber-300 hover:bg-amber-100/70'
                  : 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-50'
              }`}
            >
              <div className="text-[11px] font-bold text-slate-600">교과 미지정 과목</div>
              <div className="text-lg font-black mt-0.5 text-slate-900">
                {deptAuditSummary.unassignedSubjectCount}건
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminTab('allocate');
                setAllocateSubTab('creative');
              }}
              className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                deptAuditSummary.unassignedCareerClasses.length > 0
                  ? 'bg-amber-50/80 border-amber-300 hover:bg-amber-100/70'
                  : 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-50'
              }`}
            >
              <div className="text-[11px] font-bold text-slate-600">진로활동 미배정 학반</div>
              <div className="text-lg font-black mt-0.5 text-slate-900">
                {deptAuditSummary.unassignedCareerClasses.length}반
              </div>
            </button>
            <div
              className={`rounded-xl border p-3 ${
                deptAuditSummary.overloadedDeptCount > 0
                  ? 'bg-rose-50/80 border-rose-300'
                  : 'bg-emerald-50/60 border-emerald-200'
              }`}
            >
              <div className="text-[11px] font-bold text-slate-600">교사 가용 시수 초과 교과</div>
              <div className="text-lg font-black mt-0.5 text-slate-900">
                {deptAuditSummary.overloadedDeptCount}곳
              </div>
            </div>
          </div>

          {/* 1. 교과별 시수 배당 종합 검증표 (교과 + 진로 + 동아리 vs 가용 시수) */}
          <div className="border rounded-xl bg-white p-4 shadow-sm space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-slate-800">
                  1. 교과별 시수 배당 종합 검증표 (교과 + 진로 + 동아리)
                </h3>
                <p className="text-[11px] text-slate-500">
                  각 교과에 배당된 일반·전공 교과, 진로활동, 동아리({deptAuditSummary.clubUnitHours}h/명) 시수 합계와 소속 교사 가용 시수를 비교합니다. (행 클릭 시 세부 내역 확인)
                </p>
              </div>
            </div>

            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-slate-600">
                  <tr>
                    <th className="p-2 text-left">교과 / 학과</th>
                    <th className="p-2 text-center">소속 교사</th>
                    <th className="p-2 text-center">가용 시수</th>
                    <th className="p-2 text-center">교과 배당</th>
                    <th className="p-2 text-center">진로 배분</th>
                    <th className="p-2 text-center">동아리 배분</th>
                    <th className="p-2 text-center">총 배당 시수</th>
                    <th className="p-2 text-center">여유 / 부족</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {deptAuditSummary.rows.map((row) => {
                    const isExpanded = expandedAuditDeptId === row.dept.id;
                    const isOver = row.diffHours < 0;
                    const isTight = row.diffHours >= 0 && row.diffHours <= 2;
                    return (
                      <React.Fragment key={row.dept.id}>
                        <tr
                          onClick={() =>
                            setExpandedAuditDeptId(isExpanded ? null : row.dept.id)
                          }
                          className={`cursor-pointer transition-colors ${
                            isOver ? 'bg-rose-50/50 hover:bg-rose-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-2 font-bold text-slate-800 flex items-center gap-1">
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                            )}
                            <span>{row.dept.name}</span>
                          </td>
                          <td className="p-2 text-center text-slate-600">{row.teacherCount}명</td>
                          <td className="p-2 text-center font-bold text-slate-800">
                            {row.availableHours}h
                          </td>
                          <td className="p-2 text-center font-medium">{row.subjectHours}h</td>
                          <td className="p-2 text-center text-teal-700 font-medium">
                            {row.careerHours}h
                          </td>
                          <td className="p-2 text-center text-emerald-700 font-medium">
                            {row.clubHours}h
                            <span className="text-[10px] text-slate-400 ml-0.5">
                              ({row.clubQuota}명)
                            </span>
                          </td>
                          <td className="p-2 text-center font-black text-indigo-700">
                            {row.totalAssignedHours}h
                          </td>
                          <td className="p-2 text-center">
                            <Badge
                              variant={isOver ? 'destructive' : isTight ? 'default' : 'secondary'}
                              className={
                                isOver
                                  ? ''
                                  : isTight
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                              }
                            >
                              {row.diffHours > 0
                                ? `+${row.diffHours}h 여유`
                                : row.diffHours === 0
                                  ? '0h 적정'
                                  : `${row.diffHours}h 부족`}
                            </Badge>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={8} className="p-3 space-y-2">
                              <div className="text-[11px] font-bold text-slate-700">
                                {row.dept.name} 배당 내역 ({row.subjectItemsInDept.length}개 교과목 · 진로 {row.careerItemsInDept.reduce((s, x) => s + x.target_classes.length, 0)}반 · 동아리 {row.clubQuota}명)
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {row.subjectItemsInDept.map((ci) => (
                                  <Badge
                                    key={ci.id}
                                    variant="outline"
                                    className="bg-white text-[11px] font-medium"
                                  >
                                    {ci.subject_name} ({ci.target_classes.join(',')}) ·{' '}
                                    {ci.weekly_hours * ci.target_classes.length}h
                                  </Badge>
                                ))}
                                {row.careerItemsInDept.map((ci) => (
                                  <Badge
                                    key={ci.id}
                                    variant="secondary"
                                    className="bg-teal-50 text-teal-800 border border-teal-200 text-[11px]"
                                  >
                                    진로 ({ci.target_classes.join(',')}) ·{' '}
                                    {ci.weekly_hours * ci.target_classes.length}h
                                  </Badge>
                                ))}
                                {row.clubQuota > 0 && (
                                  <Badge
                                    variant="secondary"
                                    className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px]"
                                  >
                                    동아리 {row.clubQuota}명 · {row.clubHours}h
                                  </Badge>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. 학반별 담임 · 교육과정 시수 점검표 */}
          <div className="border rounded-xl bg-white p-4 shadow-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-800">
                2. 학반별 담임 · 교육과정 시수 점검표 (실제 배당 시수 · 선택과목 보정)
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {mismatchClassCount === 0 ? (
                  <Badge className="bg-emerald-600 text-white">
                    전 학반 {totalWeeklyPeriods}학점(시수) 일치 ({matchedClassCount}/{classAuditRows.length}반 ✓)
                  </Badge>
                ) : (
                  <>
                    <Badge variant="destructive">
                      {totalWeeklyPeriods}학점 불일치 {mismatchClassCount}반 (일치 {matchedClassCount}/{classAuditRows.length}반)
                    </Badge>
                    <Button
                      type="button"
                      variant={onlyMismatchClasses ? 'default' : 'outline'}
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setOnlyMismatchClasses((v) => !v)}
                    >
                      {onlyMismatchClasses ? '전체 반 보기' : '불일치 반만 보기'}
                    </Button>
                  </>
                )}
                {missingHomeroomCount > 0 && (
                  <Badge variant="destructive">담임 미지정 {missingHomeroomCount}반</Badge>
                )}
              </div>
            </div>
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="p-2 text-left">학반</th>
                    <th className="p-2 text-left">코스(과정)</th>
                    <th className="p-2 text-left">담임교사 (미지정 시 즉시 지정)</th>
                    <th className="p-2 text-center">교육과정 시수</th>
                    <th className="p-2 text-center">배치 완료</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {classAuditRows
                    .filter((r) => !onlyMismatchClasses || r.curriculumSum !== totalWeeklyPeriods)
                    .map(({ cls, curriculumSum, subjectHours, creativeAssignedHours, fixedBlockHours, placedSum, homeroomTeacher }) => {
                    const isExpanded = expandedClassCode === cls.class_code;
                    const classItems = data.curriculumItems.filter((ci) =>
                      ci.target_classes.includes(cls.class_code)
                    );
                    const diff = curriculumSum - totalWeeklyPeriods;
                    return (
                    <React.Fragment key={cls.id}>
                    <tr className="hover:bg-slate-50">
                      <td className="p-2 font-bold">
                        <button
                          type="button"
                          className="flex items-center gap-1 text-indigo-700 hover:underline"
                          onClick={() => setExpandedClassCode(isExpanded ? null : cls.class_code)}
                        >
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          {cls.class_code}
                        </button>
                      </td>
                      <td className="p-2">
                        <Select
                          value={cls.course_type || '일반'}
                          onValueChange={(v) =>
                            onUpdateData((p) => ({
                              ...p,
                              classes: p.classes.map((c) => (c.id === cls.id ? { ...c, course_type: v } : c)),
                            }))
                          }
                        >
                          <SelectTrigger className="h-7 w-32 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {['일반', '도제', '스마트제조', '스마트제어', '자동차정비', '군수송정비'].map((ct) => (
                              <SelectItem key={ct} value={ct}>{ct}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="p-2">
                        <div className="flex items-center gap-2">
                          <Select
                            value={homeroomTeacher?.id || 'none'}
                            onValueChange={(v) => v !== 'none' && assignHomeroom(cls.class_code, v)}
                          >
                            <SelectTrigger className={`h-7 w-44 text-xs ${!homeroomTeacher ? 'border-rose-400 bg-rose-50' : ''}`}>
                              <SelectValue placeholder="담임 미지정" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">미지정</SelectItem>
                              {data.teachers.map((t) => (
                                <SelectItem key={t.id} value={t.id}>{t.name} ({t.affiliation})</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {!homeroomTeacher && <AlertCircle className="w-4 h-4 text-rose-500" />}
                        </div>
                      </td>
                      <td className="p-2 text-center font-semibold">
                        <Badge variant={diff === 0 ? 'default' : 'destructive'} className={diff === 0 ? 'bg-emerald-600' : ''}>
                          {curriculumSum}/{totalWeeklyPeriods}h {diff === 0 ? '✓' : diff > 0 ? `(+${diff}h)` : `(${diff}h)`}
                        </Badge>
                        <div className="text-[10px] font-normal text-slate-400 mt-0.5">
                          교과{subjectHours} · 진로{creativeAssignedHours}
                        </div>
                      </td>
                      <td className="p-2 text-center">{placedSum}h</td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={5} className="p-3">
                          <div className="text-[11px] font-bold text-slate-700 mb-1.5">
                            {cls.class_code} 편성 과목 전체 ({classItems.length}개 · 클릭해 바로 수정/삭제)
                          </div>
                          <div className="border rounded bg-white divide-y">
                            {classItems.map((item) => (
                              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold">{item.subject_name}</span>
                                  <Badge variant="outline" className="text-[10px]">{item.lesson_type}</Badge>
                                  {item.elective_group && (
                                    <Badge className="text-[10px] bg-violet-600">{item.elective_group}</Badge>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  <Select
                                    value={item.department_name}
                                    onValueChange={(v) =>
                                      onUpdateData((p) => ({
                                        ...p,
                                        curriculumItems: p.curriculumItems.map((x) =>
                                          x.id === item.id ? { ...x, department_name: v } : x
                                        ),
                                      }))
                                    }
                                  >
                                    <SelectTrigger className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                      {data.departments.map((d) => (
                                        <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                  <span className="font-bold w-10 text-center">{item.weekly_hours}h</span>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => deleteCurriculumItems([item.id])}
                                  >
                                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. 연강 예외 승인 현황 */}
          <div className="border rounded-xl bg-white p-4 shadow-sm space-y-2">
            <h3 className="font-bold text-sm text-slate-800">3. 연강 예외 사유서 승인 요청 ({pendingExceptionCount}건 대기)</h3>
            {data.exceptionDocs.map((doc) => (
              <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border bg-slate-50 text-xs">
                <div>
                  <span className="font-bold">{doc.department_name} · {doc.target_classes} · {doc.subject_name}</span>
                  <span className="text-slate-500 ml-2">({doc.teacher_names} / 요청 {doc.requested_consecutive_hours}연강) — {doc.reason_detail}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={doc.status === 'approved' ? 'default' : 'secondary'}>
                    {doc.status === 'approved' ? '승인됨' : '대기중'}
                  </Badge>
                  {doc.status === 'submitted' && (
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        onUpdateData((p) => ({
                          ...p,
                          exceptionDocs: p.exceptionDocs.map((x) =>
                            x.id === doc.id ? { ...x, status: 'approved', approved_by: '수업계' } : x
                          ),
                        }));
                        toast({ title: '연강 예외가 1클릭 승인되었습니다.' });
                      }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />1클릭 승인
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* ④ 전교 시간표 협의 조정 모드                                        */}
      {/* ================================================================== */}
      {adminTab === 'adjust' && adjustDept && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs">
            <span className="font-bold text-amber-900">조정할 학과/교과 선택:</span>
            <Select value={adjustDept.id} onValueChange={setAdjustDeptId}>
              <SelectTrigger className="h-8 w-52 bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {data.departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name} ({d.submission_status === 'submitted' ? '제출완료' : '작성중'})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-amber-800">
              * 수업계 권한으로 제출완료 여부와 무관하게 고정된 전공·체육 수업을 직접 이동·수정할 수 있습니다.
            </span>
          </div>

          <V2SpecializedStudio
            term={term}
            department={adjustDept}
            allDepartments={data.departments}
            rooms={data.rooms}
            teachers={data.teachers}
            classes={data.classes}
            curriculumItems={data.curriculumItems}
            assignments={data.assignments}
            slots={data.slots}
            isAdmin={true}
            onAssignmentsChange={(next) => onUpdateData((p) => ({ ...p, assignments: next }))}
            onSlotsChange={(next) => onUpdateData((p) => ({ ...p, slots: next }))}
            onTeachersChange={(next) => onUpdateData((p) => ({ ...p, teachers: next }))}
            onOpenRoomModal={onOpenRoomModal}
            onToggleSubmit={toggleDeptSubmit}
            onAddExceptionDoc={(doc) => onUpdateData((p) => ({ ...p, exceptionDocs: [...p.exceptionDocs, doc] }))}
          />
        </div>
      )}

      {/* ================================================================== */}
      {/* 기초 설정 3단 탭 모달                                               */}
      {/* ================================================================== */}
      <Dialog open={termConfigOpen} onOpenChange={setTermConfigOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between pr-6">
              <div>
                <DialogTitle>수업계 기초 환경 설정 (3단 탭)</DialogTitle>
                <DialogDescription>교시·연강 규칙, 고정 시간표 블록, 보직 기준 시수를 설정합니다.</DialogDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onUpdateData((p) => ({
                    ...p,
                    term: {
                      ...p.term!,
                      period_config: [
                        { key: '월', periods: 7 },
                        { key: '화', periods: 7 },
                        { key: '수', periods: 6 },
                        { key: '목', periods: 6 },
                        { key: '금', periods: 6 },
                      ],
                      fixed_blocks: DEFAULT_MOCK_FIXED_BLOCKS,
                      role_credits: DEFAULT_MOCK_ROLE_CREDITS,
                      rules: DEFAULT_TERM_RULES,
                    },
                  }));
                  toast({ title: '학교 기본값으로 초기화되었습니다.' });
                }}
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1" />기본값 초기화
              </Button>
            </div>
          </DialogHeader>

          <div className="flex bg-slate-100 p-1 rounded-lg text-xs">
            {[
              { id: 'periods', label: '탭 1: 교시 & 연강 규칙' },
              { id: 'blocks', label: '탭 2: 유연한 고정 블록' },
              { id: 'credits', label: '탭 3: 보직 · 기준 시수' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setConfigTab(t.id as typeof configTab)}
                className={`flex-1 py-1.5 rounded-md font-semibold ${configTab === t.id ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {configTab === 'periods' && (
            <div className="space-y-4 text-sm pt-2">
              <div className="grid grid-cols-5 gap-2">
                {term.period_config.map((d) => (
                  <div key={d.key} className="p-2.5 border rounded-lg text-center space-y-1.5 bg-slate-50">
                    <div className="font-bold">{d.key}요일</div>
                    <div className="flex items-center justify-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() =>
                          onUpdateData((p) => ({
                            ...p,
                            term: {
                              ...p.term!,
                              period_config: p.term!.period_config.map((x) =>
                                x.key === d.key ? { ...x, periods: Math.max(4, x.periods - 1) } : x
                              ),
                            },
                          }))
                        }
                      >
                        -
                      </Button>
                      <span className="font-bold text-base">{d.periods}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() =>
                          onUpdateData((p) => ({
                            ...p,
                            term: {
                              ...p.term!,
                              period_config: p.term!.period_config.map((x) =>
                                x.key === d.key ? { ...x, periods: Math.min(8, x.periods + 1) } : x
                              ),
                            },
                          }))
                        }
                      >
                        +
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-lg border bg-slate-50 space-y-3 text-xs">
                <div className="font-bold text-slate-800">연강 허용 규칙 설정 (수업계 제어)</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs">최대 허용 연강 시수</Label>
                    <Select
                      value={String(rules.maxConsecutiveHours)}
                      onValueChange={(v) =>
                        onUpdateData((p) => ({
                          ...p,
                          term: { ...p.term!, rules: { ...rules, maxConsecutiveHours: Number(v) } },
                        }))
                      }
                    >
                      <SelectTrigger className="h-8 bg-white mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {[2, 3, 4, 5, 6, 7].map((n) => (
                          <SelectItem key={n} value={String(n)}>최대 {n}연강 허용</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">이론 과목 연강</Label>
                    <Select
                      value={rules.theoryConsecutiveRule}
                      onValueChange={(v) =>
                        onUpdateData((p) => ({
                          ...p,
                          term: {
                            ...p.term!,
                            rules: { ...rules, theoryConsecutiveRule: v as TermRulesConfig['theoryConsecutiveRule'] },
                          },
                        }))
                      }
                    >
                      <SelectTrigger className="h-8 bg-white mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="block">차단 (예외사유서 필요)</SelectItem>
                        <SelectItem value="warn">주의 경고</SelectItem>
                        <SelectItem value="allow">허용</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">점심 경계 (4↔5교시)</Label>
                    <Select
                      value={rules.lunchBoundaryRule}
                      onValueChange={(v) =>
                        onUpdateData((p) => ({
                          ...p,
                          term: {
                            ...p.term!,
                            rules: { ...rules, lunchBoundaryRule: v as TermRulesConfig['lunchBoundaryRule'] },
                          },
                        }))
                      }
                    >
                      <SelectTrigger className="h-8 bg-white mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="warn">주의 경고</SelectItem>
                        <SelectItem value="block">완전 차단</SelectItem>
                        <SelectItem value="allow">자유 허용</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {configTab === 'blocks' && (
            <div className="space-y-3 text-xs pt-2">
              <div className="p-3 border rounded-lg bg-slate-50 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input placeholder="블록명 (예: 2학년 선택과목)" value={newFbLabel} onChange={(e) => setNewFbLabel(e.target.value)} />
                  <Select value={newFbType} onValueChange={(v) => setNewFbType(v as typeof newFbType)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="common">공통 고정 (창체 등)</SelectItem>
                      <SelectItem value="homeroom">담임 전담 고정 (자율)</SelectItem>
                      <SelectItem value="elective">선택과목 전용 고정</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={newFbDay} onValueChange={(v) => setNewFbDay(v as DayKey)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {(['월', '화', '수', '목', '금'] as DayKey[]).map((d) => (
                        <SelectItem key={d} value={d}>{d}요일</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span>교시:</span>
                  {[1, 2, 3, 4, 5, 6, 7].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() =>
                        setNewFbPeriods((prev) =>
                          prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort()
                        )
                      }
                      className={`px-2 py-0.5 rounded border ${newFbPeriods.includes(p) ? 'bg-indigo-600 text-white' : 'bg-white'}`}
                    >
                      {p}
                    </button>
                  ))}
                  <span className="ml-2">학년:</span>
                  {[1, 2, 3].map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setNewFbGrades((prev) =>
                          prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g].sort()
                        )
                      }
                      className={`px-2 py-0.5 rounded border ${newFbGrades.includes(g) ? 'bg-slate-800 text-white' : 'bg-white'}`}
                    >
                      {g}학년
                    </button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    className="ml-auto h-7"
                    onClick={() => {
                      if (!newFbLabel.trim() || newFbPeriods.length === 0 || newFbGrades.length === 0) return;
                      const created: FixedBlockConfig = {
                        id: `fb-${Date.now()}`,
                        day: newFbDay,
                        periods: newFbPeriods,
                        label: newFbLabel.trim(),
                        grades: newFbGrades,
                        blockType: newFbType,
                        departments: newFbDepts,
                      };
                      onUpdateData((p) => ({
                        ...p,
                        term: { ...p.term!, fixed_blocks: [...p.term!.fixed_blocks, created] },
                      }));
                      setNewFbLabel('');
                    }}
                  >
                    + 블록 추가
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                {term.fixed_blocks.map((fb) => (
                  <div key={fb.id} className="flex items-center justify-between p-2 border rounded-lg bg-white">
                    <span>
                      <b>{fb.day} {(fb.periods || [fb.period]).join(',')}교시</b> · {fb.label} ({fb.grades.join(',')}학년)
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() =>
                        onUpdateData((p) => ({
                          ...p,
                          term: { ...p.term!, fixed_blocks: p.term!.fixed_blocks.filter((x) => x.id !== fb.id) },
                        }))
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {configTab === 'credits' && (
            <div className="space-y-3 text-xs pt-2">
              <div className="flex gap-2">
                <Input placeholder="보직명 (예: 연구부장)" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} />
                <Input type="number" step="0.5" className="w-28" value={newRoleCredit} onChange={(e) => setNewRoleCredit(Number(e.target.value))} />
                <Button
                  type="button"
                  onClick={() => {
                    if (!newRoleName.trim()) return;
                    onUpdateData((p) => ({
                      ...p,
                      term: { ...p.term!, role_credits: { ...p.term!.role_credits, [newRoleName.trim()]: newRoleCredit } },
                    }));
                    setNewRoleName('');
                  }}
                >
                  추가
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(term.role_credits).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-2 p-2 border rounded-lg bg-slate-50">
                    <span className="font-semibold">{k}</span>
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        step="0.5"
                        className="h-7 w-20 bg-white"
                        value={v}
                        onChange={(e) =>
                          onUpdateData((p) => ({
                            ...p,
                            term: { ...p.term!, role_credits: { ...p.term!.role_credits, [k]: Number(e.target.value) } },
                          }))
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => {
                          const next = { ...term.role_credits };
                          delete next[k];
                          onUpdateData((p) => ({ ...p, term: { ...p.term!, role_credits: next } }));
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 학과/교과 관리 모달 */}
      <Dialog open={deptModalOpen} onOpenChange={setDeptModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>학과 / 교과 관리 (순서 변경 · 부장명 자동 권한)</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-lg border text-xs">
            <Input placeholder="학과/교과명" value={newDeptName} onChange={(e) => setNewDeptName(e.target.value)} />
            <Select value={newDeptCat} onValueChange={(v) => setNewDeptCat(v as DepartmentCategory)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="specialized">전공</SelectItem>
                <SelectItem value="pe">체육</SelectItem>
                <SelectItem value="general">보통교과</SelectItem>
              </SelectContent>
            </Select>
            <Input placeholder="부장교사명" value={newDeptHead} onChange={(e) => setNewDeptHead(e.target.value)} />
            <Input placeholder="연락처" value={newDeptPhone} onChange={(e) => setNewDeptPhone(e.target.value)} />
            <Button
              type="button"
              onClick={() => {
                if (!newDeptName.trim()) return;
                onUpdateData((p) => ({
                  ...p,
                  departments: [
                    ...p.departments,
                    {
                      id: `dept-${Date.now()}`,
                      term_id: term.id,
                      name: newDeptName.trim(),
                      category: newDeptCat,
                      head_teacher_name: newDeptHead.trim(),
                      head_teacher_phone: newDeptPhone.trim(),
                      submission_status: 'draft',
                      notes: '',
                      sort_order: p.departments.length + 1,
                    },
                  ],
                }));
                setNewDeptName('');
                setNewDeptHead('');
                setNewDeptPhone('');
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />추가
            </Button>
          </div>
          <div className="space-y-1.5 text-xs">
            {data.departments.map((d, idx) => {
              const assignedClubs = data.teachers.filter(
                (t) => t.affiliation === d.name && t.club_credit > 0
              ).length;
              return (
              <div key={d.id} className="flex items-center justify-between gap-2 p-2 border rounded-lg bg-white">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold">{d.name}</span>
                  <Badge variant="outline">{d.category === 'specialized' ? '전공' : d.category === 'pe' ? '체육' : '보통'}</Badge>
                  <span className="text-slate-500">부장: {d.head_teacher_name || '미지정'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-500">동아리 TO({assignedClubs}/):</span>
                  <Input
                    type="number"
                    min={0}
                    max={15}
                    className="h-7 w-14 text-center text-xs"
                    value={d.club_quota ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      onUpdateData((p) => ({
                        ...p,
                        departments: p.departments.map((x) =>
                          x.id === d.id ? { ...x, club_quota: val } : x
                        ),
                      }));
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={idx === 0}
                    onClick={() => {
                      const next = [...data.departments];
                      const [m] = next.splice(idx, 1);
                      next.splice(idx - 1, 0, m);
                      onUpdateData((p) => ({ ...p, departments: next }));
                    }}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={idx === data.departments.length - 1}
                    onClick={() => {
                      const next = [...data.departments];
                      const [m] = next.splice(idx, 1);
                      next.splice(idx + 1, 0, m);
                      onUpdateData((p) => ({ ...p, departments: next }));
                    }}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() =>
                      onUpdateData((p) => ({
                        ...p,
                        departments: p.departments.filter((x) => x.id !== d.id),
                      }))
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  </Button>
                </div>
              </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* 교사 풀 모달 */}
      <Dialog open={teacherModalOpen} onOpenChange={setTeacherModalOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>수업 참여 교사 풀 관리 (이메일 없음 · 4종 구분)</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-lg border text-xs">
            <Input placeholder="교사명 (예: 홍길동)" value={newTeacherName} onChange={(e) => setNewTeacherName(e.target.value)} />
            <Select value={newTeacherAff} onValueChange={setNewTeacherAff}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {data.departments.map((d) => <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={newTeacherType} onValueChange={(v) => setNewTeacherType(v as TeacherType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="regular">교사</SelectItem>
                <SelectItem value="lecturer">시간강사</SelectItem>
                <SelectItem value="industry">산학겸임</SelectItem>
                <SelectItem value="placeholder">가배정</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              onClick={() => {
                if (!newTeacherName.trim()) return;
                onUpdateData((p) => ({
                  ...p,
                  teachers: [
                    ...p.teachers,
                    {
                      id: `t-${Date.now()}`,
                      term_id: term.id,
                      profile_id: null,
                      name: newTeacherName.trim(),
                      affiliation: newTeacherAff,
                      teacher_type: newTeacherType,
                      position_title: '',
                      base_credit_limit: 18,
                      homeroom_class: '',
                      club_credit: 0,
                      phone: '',
                      match_status: newTeacherType === 'placeholder' ? 'placeholder' : 'unlinked',
                      available_slots: null,
                    },
                  ],
                }));
                setNewTeacherName('');
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />추가
            </Button>
          </div>

          <div className="space-y-1.5 text-xs">
            {data.teachers.map((t) => {
              const placedCount = data.slots.filter((s) => s.teacher_id === t.id).length;
              const positionOptions = Object.keys(term.role_credits).filter(
                (k) => k !== '담임' && k !== '동아리'
              );
              return (
                <div key={t.id} className="flex items-center justify-between gap-2 p-2 border rounded-lg bg-white">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold">{t.name}</span>
                    <Badge variant="outline">{t.affiliation}</Badge>
                    <Badge variant="secondary">{TEACHER_TYPE_LABELS[t.teacher_type]}</Badge>
                    {t.homeroom_class && <span className="text-indigo-700">담임: {t.homeroom_class}</span>}
                    {placedCount > 0 && <span className="text-slate-500">배치 {placedCount}h</span>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Select
                      value={t.position_title || '__none__'}
                      onValueChange={(v) => {
                        const pos = v === '__none__' ? '' : v;
                        const nextLimit = pos ? (term.role_credits[pos] ?? 18) : 18;
                        onUpdateData((p) => ({
                          ...p,
                          teachers: p.teachers.map((x) =>
                            x.id === t.id ? { ...x, position_title: pos, base_credit_limit: nextLimit } : x
                          ),
                        }));
                      }}
                    >
                      <SelectTrigger className="h-7 w-28 text-[11px]">
                        <SelectValue placeholder="보직 선택" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">일반교사</SelectItem>
                        {positionOptions.map((pos) => (
                          <SelectItem key={pos} value={pos}>
                            {pos}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex items-center gap-1">
                      <span className="text-[11px] text-slate-500">기준</span>
                      <Input
                        type="number"
                        min={0}
                        max={30}
                        step={0.5}
                        value={t.base_credit_limit ?? 18}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          onUpdateData((p) => ({
                            ...p,
                            teachers: p.teachers.map((x) =>
                              x.id === t.id ? { ...x, base_credit_limit: val } : x
                            ),
                          }));
                        }}
                        className="h-7 w-14 text-center text-[11px] px-1"
                        title="교사별 기준 시수 (보직 변경 시 자동 세팅, 수동 수정 가능)"
                      />
                      <span className="text-[11px] text-slate-500">h</span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => {
                        if (placedCount > 0) {
                          toast({
                            title: '삭제할 수 없습니다',
                            description: `${t.name} 선생님에게 이미 배치된 수업이 ${placedCount}시간 있습니다.`,
                            variant: 'destructive',
                          });
                          return;
                        }
                        onUpdateData((p) => ({
                          ...p,
                          teachers: p.teachers.filter((x) => x.id !== t.id),
                        }));
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* 학반 · 코스 미리 설정 모달 */}
      <Dialog open={classModalOpen} onOpenChange={setClassModalOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>학반 · 코스(과정) 미리 설정</DialogTitle>
            <DialogDescription>
              교육과정 엑셀을 올리기 전에 학과별 학반과 소속 코스(일반·도제·스마트제조·스마트제어 등)를 미리 지정해 두면,
              업로드 시 코스별로 자동 배정됩니다.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-lg border text-xs items-end">
            <div>
              <Label className="text-xs">학과</Label>
              <Select value={newClassDept} onValueChange={setNewClassDept}>
                <SelectTrigger className="h-8 bg-white mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {data.departments
                    .filter((d) => d.category === 'specialized')
                    .map((d) => (
                      <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">학년</Label>
              <Select value={String(newClassGrade)} onValueChange={(v) => setNewClassGrade(Number(v))}>
                <SelectTrigger className="h-8 bg-white mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[1, 2, 3].map((g) => <SelectItem key={g} value={String(g)}>{g}학년</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">반 번호 (쉼표로 다중 추가)</Label>
              <Input
                className="h-8 bg-white mt-1"
                placeholder="예: 2, 3"
                value={newClassNums}
                onChange={(e) => setNewClassNums(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">코스명</Label>
              <Input
                className="h-8 bg-white mt-1"
                placeholder="예: 스마트제조"
                value={newClassCourse}
                onChange={(e) => setNewClassCourse(e.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              className="h-8"
              onClick={() => {
                const nums = newClassNums
                  .split(',')
                  .map((s) => Number(s.trim()))
                  .filter((n) => Number.isFinite(n) && n >= 1 && n <= 15);
                if (nums.length === 0) return;
                const prefixMap: Record<string, string> = {
                  자동화기계과: '기계',
                  친환경자동차과: '자동차',
                  스마트공간과: '공간',
                  스마트전기과: '전기',
                  바이오화학과: '화공',
                  스마트융합섬유과: '섬유',
                };
                const prefix =
                  prefixMap[newClassDept] ||
                  newClassDept.replace(/스마트|자동화|친환경|바이오|융합|과/g, '').slice(0, 2) ||
                  newClassDept.slice(0, 2);
                const existingCodes = new Set(data.classes.map((c) => c.class_code));
                const created = nums
                  .map((num) => {
                    const code = `${prefix}${newClassGrade}-${num}`;
                    if (existingCodes.has(code)) return null;
                    return {
                      id: `c-${Date.now()}-${num}`,
                      term_id: term.id,
                      class_code: code,
                      normalized_code: code,
                      grade: newClassGrade,
                      class_num: num,
                      department_name: newClassDept,
                      course_type: newClassCourse.trim() || '일반',
                    };
                  })
                  .filter((x): x is NonNullable<typeof x> => Boolean(x));
                if (created.length === 0) {
                  toast({ title: '이미 등록된 학반입니다.' });
                  return;
                }
                onUpdateData((p) => ({ ...p, classes: [...p.classes, ...created] }));
                toast({ title: `${created.map((c) => c.class_code).join(', ')} 학반이 추가되었습니다.` });
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />학반 추가
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 bg-indigo-50/70 border border-indigo-200 rounded-lg px-3 py-2 text-xs">
            <span className="font-semibold text-indigo-900">선택 {checkedClassIds.size}개 반 코스 일괄 지정:</span>
            <Input
              className="h-7 w-40 bg-white text-xs"
              placeholder="코스명 입력"
              value={bulkCourseValue}
              onChange={(e) => setBulkCourseValue(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs"
              disabled={checkedClassIds.size === 0 || !bulkCourseValue.trim()}
              onClick={() => {
                onUpdateData((p) => ({
                  ...p,
                  classes: p.classes.map((c) =>
                    checkedClassIds.has(c.id) ? { ...c, course_type: bulkCourseValue.trim() } : c
                  ),
                }));
                setCheckedClassIds(new Set());
                toast({ title: '선택한 반의 코스가 변경되었습니다.' });
              }}
            >
              일괄 적용
            </Button>
          </div>

          <div className="space-y-1.5 text-xs">
            {data.classes.map((c) => {
              const slotCount = data.slots.filter((s) => s.class_code === c.class_code).length;
              return (
                <div key={c.id} className="flex items-center justify-between gap-2 p-2 border rounded-lg bg-white">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checkedClassIds.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(checkedClassIds);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setCheckedClassIds(next);
                      }}
                    />
                    <span className="font-bold w-16">{c.class_code}</span>
                    <Badge variant="outline">{c.department_name}</Badge>
                    <Input
                      className="h-7 w-32 text-xs"
                      value={c.course_type || '일반'}
                      onChange={(e) =>
                        onUpdateData((p) => ({
                          ...p,
                          classes: p.classes.map((x) => (x.id === c.id ? { ...x, course_type: e.target.value } : x)),
                        }))
                      }
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => {
                      if (slotCount > 0) {
                        toast({
                          title: '삭제할 수 없습니다',
                          description: `${c.class_code} 반에 이미 배치된 수업이 ${slotCount}시간 있습니다.`,
                          variant: 'destructive',
                        });
                        return;
                      }
                      onUpdateData((p) => ({ ...p, classes: p.classes.filter((x) => x.id !== c.id) }));
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  </Button>
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* 새 과목 개별 추가 모달 */}
      <Dialog open={addSubjectOpen} onOpenChange={setAddSubjectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>새 과목 추가</DialogTitle>
            <DialogDescription>
              교육과정 배분 목록에 새 과목을 추가합니다. (교과/학과 자체 추가는 기초 설정 &gt; 학과·교과 관리에서 설정하세요.)
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">학년</Label>
                <Select
                  value={String(newSubjGrade)}
                  onValueChange={(v) => {
                    const g = Number(v);
                    setNewSubjGrade(g);
                    setNewSubjClasses(
                      data.classes.filter((c) => c.grade === g).map((c) => c.class_code).slice(0, 1)
                    );
                  }}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1학년</SelectItem>
                    <SelectItem value="2">2학년</SelectItem>
                    <SelectItem value="3">3학년</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">주당 시수</Label>
                <Input
                  type="number"
                  min={0.5}
                  max={20}
                  step={0.5}
                  className="h-8 text-xs"
                  value={newSubjHours}
                  onChange={(e) => setNewSubjHours(Math.max(0.5, Number(e.target.value) || 0.5))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">과목명</Label>
              <Input
                className="h-8 text-xs"
                placeholder="예: 일본어, 전기설비, 진로활동..."
                value={newSubjName}
                onChange={(e) => setNewSubjName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">수업 유형</Label>
                <Select
                  value={newSubjLessonType}
                  onValueChange={(v) => setNewSubjLessonType(v as '이론' | '실습' | '이론+실습')}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="이론">이론</SelectItem>
                    <SelectItem value="실습">실습</SelectItem>
                    <SelectItem value="이론+실습">이론+실습</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">담당 교과 (선택)</Label>
                <Select value={newSubjDept || '__none__'} onValueChange={(v) => setNewSubjDept(v === '__none__' ? '' : v)}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="미지정" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">미지정 (나중에 배정)</SelectItem>
                    {data.departments.map((d) => (
                      <SelectItem key={d.id} value={d.name}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs">개설 반 선택 ({newSubjClasses.length}개)</Label>
                <button
                  type="button"
                  className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                  onClick={() => {
                    const gradeClasses = data.classes
                      .filter((c) => c.grade === newSubjGrade)
                      .map((c) => c.class_code);
                    setNewSubjClasses(
                      newSubjClasses.length === gradeClasses.length ? [] : gradeClasses
                    );
                  }}
                >
                  {newSubjGrade}학년 전체 선택/해제
                </button>
              </div>
              <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1 border rounded-lg p-2 bg-slate-50/70">
                {data.classes
                  .filter((c) => c.grade === newSubjGrade)
                  .map((c) => {
                    const active = newSubjClasses.includes(c.class_code);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setNewSubjClasses((prev) =>
                            active ? prev.filter((x) => x !== c.class_code) : [...prev, c.class_code]
                          )
                        }
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        {c.class_code}
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAddSubjectOpen(false)}>
                취소
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-indigo-600 hover:bg-indigo-700"
                disabled={!newSubjName.trim() || newSubjClasses.length === 0}
                onClick={() => {
                  const deptObj = data.departments.find((d) => d.name === newSubjDept);
                  const newItem: TbCurriculumItem = {
                    id: `ci-man-${Date.now()}`,
                    term_id: term.id,
                    grade: newSubjGrade,
                    department_name: newSubjDept,
                    course_type: '일반',
                    target_classes: newSubjClasses,
                    subject_category:
                      newSubjName.includes('진로')
                        ? '창체'
                        : deptObj?.category === 'specialized'
                          ? '전공실무'
                          : '보통',
                    lesson_type: newSubjLessonType,
                    subject_name: newSubjName.trim(),
                    short_name: newSubjName.trim().slice(0, 4),
                    ncs_units: [],
                    weekly_hours: newSubjHours,
                    weekly_slots: Math.ceil(newSubjHours),
                    elective_group: '',
                    is_co_teaching: false,
                    max_consecutive_hours: newSubjLessonType === '이론' ? 1 : 4,
                    consecutive_override_reason: '',
                    default_room_id: null,
                  };
                  onUpdateData((p) => ({
                    ...p,
                    curriculumItems: [newItem, ...p.curriculumItems],
                  }));
                  toast({ title: `'${newItem.subject_name}' 과목이 추가되었습니다.` });
                  setAddSubjectOpen(false);
                }}
              >
                과목 추가
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 교육과정 초간단 일괄 입력 모달 */}
      <V2CurriculumImportModal
        open={curriculumImportOpen}
        onOpenChange={setCurriculumImportOpen}
        termId={term.id}
        departments={data.departments}
        classes={data.classes}
        existingItems={data.curriculumItems}
        onImportItems={(newItems) =>
          onUpdateData((p) => ({
            ...p,
            curriculumItems: [...p.curriculumItems, ...newItems],
          }))
        }
      />
    </div>
  );
}
