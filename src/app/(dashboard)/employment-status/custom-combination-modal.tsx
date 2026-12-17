'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Plus,
  Trash2,
  SlidersHorizontal,
  BookmarkPlus,
  Check,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  MainCategory,
  ConditionOperator,
  ConditionItem,
  CustomRule,
  PresetItem,
} from '@/types/custom-rule';
import { StudentEmploymentData } from '@/lib/data';
import { evaluateCustomRuleMatch } from '@/lib/custom-rule-evaluator';
export type { MainCategory, ConditionOperator, ConditionItem, CustomRule, PresetItem };

const PRESET_STORAGE_KEY = 'careersync_combination_presets_v2';

const DEFAULT_PRESETS: PresetItem[] = [
  {
    id: 'preset_not_employed_hope',
    name: '취업희망 중 미취업 (취업이 아닌 경우)',
    rule: {
      operator: 'AND',
      conditions: [
        { id: 'p1_1', mainCategory: 'aspiration', subType: 'select', operator: 'in', value: '취업' },
        { id: 'p1_2', mainCategory: 'status', subType: 'main', operator: 'not_in', value: '취업,진학,제외인정자' },
      ],
    },
  },
  {
    id: 'preset_ready_for_job',
    name: '자격증 1개+ & 미인정 0건 & 미취업',
    rule: {
      operator: 'AND',
      conditions: [
        { id: 'p2_1', mainCategory: 'cert_count', subType: 'count', operator: 'gte', value: '1' },
        { id: 'p2_2', mainCategory: 'attendance', subType: 'unexcused', operator: 'eq', value: '0' },
        { id: 'p2_3', mainCategory: 'status', subType: 'main', operator: 'not_in', value: '취업,진학,제외인정자' },
      ],
    },
  },
  {
    id: 'preset_no_final_course',
    name: '최종진로코스 미지정(공백) 학생',
    rule: {
      operator: 'AND',
      conditions: [
        { id: 'p3_1', mainCategory: 'current_course', subType: 'select', operator: 'is_empty', value: '' },
      ],
    },
  },
  {
    id: 'preset_returned',
    name: '현장실습 복교 이력 또는 퇴사/포기',
    rule: {
      operator: 'OR',
      conditions: [
        { id: 'p4_1', mainCategory: 'training', subType: 'training', operator: 'in', value: 'has_return' },
        { id: 'p4_2', mainCategory: 'status', subType: 'main', operator: 'in', value: '퇴사/포기' },
      ],
    },
  },
];

const DEFAULT_MAJORS = [
  '자동화기계과',
  '친환경자동차과',
  '건설과',
  '스마트공간건축과',
  '스마트공간과',
  '스마트전기과',
  '바이오화학과',
  '스마트융합섬유과',
];

const DEFAULT_COURSES = [
  '청솔반',
  '취업맞춤반',
  '중견기업반',
  '반도체아카데미반',
  '혁신인재반',
  '부사관반',
  '일학습병행',
  '계약학과',
  '도제반',
  '일반취업',
  '진학',
  '입대',
  '기타',
];

const STATUS_OPTIONS = ['취업', '채용진행중', '현장실습중', '도제OJT', '미취업', '제외인정자', '퇴사/포기'];
const ASPIRATION_OPTIONS = ['취업', '진학', '제외인정자', '기타', '미정'];
const COMPANY_TYPE_OPTIONS = ['대기업', '공기업', '공무원', '중견기업', '강소기업', '기타'];
const MILITARY_OPTIONS = ['산업기능요원', '부사관', '일반입대', '면제/해당없음', '미정'];
const TRAINING_OPTIONS = [
  { value: 'has_training', label: '현장실습 경험 있음' },
  { value: 'no_training', label: '현장실습 경험 없음' },
  { value: 'has_hired', label: '채용전환 완료' },
  { value: 'has_return', label: '복교 이력 있음' },
];

type CategoryKind = 'select' | 'text' | 'numeric' | 'cert' | 'training' | 'attendance';

const CATEGORY_META: Record<MainCategory, { label: string; kind: CategoryKind; defaultOp: ConditionOperator; defaultVal: string }> = {
  major: { label: '학과', kind: 'select', defaultOp: 'in', defaultVal: '' },
  class_info: { label: '학반', kind: 'select', defaultOp: 'in', defaultVal: '' },
  course: { label: '희망진로코스', kind: 'select', defaultOp: 'in', defaultVal: '' },
  current_course: { label: '최종진로코스', kind: 'select', defaultOp: 'in', defaultVal: '' },
  aspiration: { label: '진로희망', kind: 'select', defaultOp: 'in', defaultVal: '' },
  status: { label: '취업상태', kind: 'select', defaultOp: 'not_in', defaultVal: '취업' },
  company: { label: '회사명', kind: 'text', defaultOp: 'contains', defaultVal: '' },
  company_type: { label: '기업유형', kind: 'select', defaultOp: 'in', defaultVal: '' },
  training: { label: '현장실습·복교', kind: 'training', defaultOp: 'in', defaultVal: 'has_training' },
  cert: { label: '보유 자격증', kind: 'cert', defaultOp: 'any', defaultVal: '' },
  cert_count: { label: '자격증 개수', kind: 'numeric', defaultOp: 'gte', defaultVal: '1' },
  rank: { label: '내신 석차(%)', kind: 'numeric', defaultOp: 'lte', defaultVal: '30' },
  attendance: { label: '출결(개근·결석)', kind: 'attendance', defaultOp: 'lte', defaultVal: '0' },
  military: { label: '병역희망', kind: 'select', defaultOp: 'in', defaultVal: '' },
  region: { label: '희망지역', kind: 'text', defaultOp: 'contains', defaultVal: '' },
  middle_school: { label: '출신중학교', kind: 'text', defaultOp: 'contains', defaultVal: '' },
  remarks: { label: '비고·메모', kind: 'text', defaultOp: 'is_not_empty', defaultVal: '' },
};

const OPERATORS_BY_KIND: Record<CategoryKind, { value: ConditionOperator; label: string }[]> = {
  select: [
    { value: 'in', label: '포함' },
    { value: 'not_in', label: '아님(제외)' },
    { value: 'is_empty', label: '비어있음' },
    { value: 'is_not_empty', label: '입력됨' },
  ],
  text: [
    { value: 'contains', label: '포함' },
    { value: 'not_contains', label: '미포함' },
    { value: 'is_empty', label: '비어있음' },
    { value: 'is_not_empty', label: '입력됨' },
  ],
  numeric: [
    { value: 'gte', label: '이상 (≥)' },
    { value: 'lte', label: '이하 (≤)' },
    { value: 'gt', label: '초과 (>)' },
    { value: 'lt', label: '미만 (<)' },
    { value: 'eq', label: '같음 (=)' },
    { value: 'between', label: '범위 (~)' },
  ],
  cert: [
    { value: 'any', label: '하나라도 보유' },
    { value: 'all', label: '모두 보유' },
    { value: 'none', label: '모두 미보유' },
    { value: 'is_empty', label: '자격증 없음(0개)' },
  ],
  training: [
    { value: 'in', label: '해당함' },
    { value: 'not_in', label: '아님(제외)' },
  ],
  attendance: [
    { value: 'lte', label: '이하 (≤)' },
    { value: 'gte', label: '이상 (≥)' },
    { value: 'eq', label: '같음 (=)' },
    { value: 'between', label: '범위 (~)' },
  ],
};

interface CustomCombinationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (rule: CustomRule | null) => void;
  currentRule: CustomRule | null;
  allCertificates?: string[];
  allMajors?: string[];
  allCourses?: string[];
  allStudents?: StudentEmploymentData[];
  rankingMap?: Record<string, any>;
}

export function CustomCombinationModal({
  isOpen,
  onClose,
  onApply,
  currentRule,
  allCertificates = [],
  allMajors = [],
  allCourses = [],
  allStudents = [],
  rankingMap = {},
}: CustomCombinationModalProps) {
  const [operator, setOperator] = React.useState<'AND' | 'OR'>('AND');
  const [conditions, setConditions] = React.useState<ConditionItem[]>([]);
  const [presets, setPresets] = React.useState<PresetItem[]>([]);
  const [selectedPresetId, setSelectedPresetId] = React.useState<string>('');
  const [newPresetName, setNewPresetName] = React.useState('');
  const [isSavingPreset, setIsSavingPreset] = React.useState(false);
  const [openPickerId, setOpenPickerId] = React.useState<string | null>(null);
  const [certSearch, setCertSearch] = React.useState('');
  const [showPreviewList, setShowPreviewList] = React.useState(false);

  const effectiveMajors = React.useMemo(
    () => (allMajors.length > 0 ? allMajors : DEFAULT_MAJORS),
    [allMajors]
  );
  const effectiveCourses = React.useMemo(
    () => (allCourses.length > 0 ? allCourses : DEFAULT_COURSES),
    [allCourses]
  );
  const effectiveClasses = React.useMemo(() => {
    const set = new Set<string>();
    allStudents.forEach((s) => {
      if (s.class_info) set.add(String(s.class_info).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ko'));
  }, [allStudents]);

  const effectiveMilitaries = React.useMemo(() => {
    const set = new Set<string>(MILITARY_OPTIONS);
    allStudents.forEach((s: any) => {
      if (s.military_status) set.add(String(s.military_status).trim());
    });
    return Array.from(set);
  }, [allStudents]);

  const validConditions = React.useMemo(
    () =>
      conditions.filter((c) => {
        const op = c.operator || 'in';
        if (op === 'is_empty' || op === 'is_not_empty') return true;
        if (c.mainCategory === 'attendance' && c.subType === 'perfect') return true;
        return Boolean(c.value && String(c.value).trim() !== '');
      }),
    [conditions]
  );

  const previewMatchedStudents = React.useMemo(() => {
    if (!isOpen || allStudents.length === 0 || validConditions.length === 0) return [];
    const tempRule: CustomRule = { operator, conditions: validConditions };
    return allStudents.filter((student) =>
      evaluateCustomRuleMatch(student, tempRule, rankingMap[student.id])
    );
  }, [isOpen, allStudents, rankingMap, operator, validConditions]);

  React.useEffect(() => {
    if (!isOpen) return;
    setOpenPickerId(null);
    setShowPreviewList(false);
    setSelectedPresetId(currentRule?.presetName ? '' : '');

    if (currentRule && currentRule.conditions.length > 0) {
      setOperator(currentRule.operator);
      setConditions(currentRule.conditions);
    } else {
      setOperator('AND');
      setConditions([
        {
          id: `c_${Date.now()}_1`,
          mainCategory: 'status',
          subType: 'main',
          operator: 'not_in',
          value: '취업',
        },
      ]);
    }

    try {
      const stored = localStorage.getItem(PRESET_STORAGE_KEY);
      if (stored) {
        setPresets(JSON.parse(stored));
      } else {
        setPresets(DEFAULT_PRESETS);
        localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(DEFAULT_PRESETS));
      }
    } catch {
      setPresets(DEFAULT_PRESETS);
    }
  }, [isOpen, currentRule]);

  const handleAddCondition = () => {
    setConditions((prev) => [
      ...prev,
      {
        id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        mainCategory: 'cert_count',
        subType: 'count',
        operator: 'gte',
        value: '1',
      },
    ]);
  };

  const handleRemoveCondition = (id: string) => {
    setConditions((prev) => prev.filter((c) => c.id !== id));
    if (openPickerId === id) setOpenPickerId(null);
  };

  const handleCategoryChange = (id: string, nextCat: MainCategory) => {
    const meta = CATEGORY_META[nextCat];
    setConditions((prev) =>
      prev.map((c) =>
        c.id === id
          ? {
              ...c,
              mainCategory: nextCat,
              subType: nextCat === 'attendance' ? 'unexcused' : nextCat === 'cert_count' ? 'count' : nextCat,
              operator: meta.defaultOp,
              value: meta.defaultVal,
              valueTo: '',
            }
          : c
      )
    );
    setOpenPickerId(null);
  };

  const handleUpdateCondition = (id: string, patch: Partial<ConditionItem>) => {
    setConditions((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleToggleMultiValue = (id: string, itemVal: string) => {
    setConditions((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const arr = (c.value || '')
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
        const exists = arr.includes(itemVal);
        const next = exists ? arr.filter((v) => v !== itemVal) : [...arr, itemVal];
        return { ...c, value: next.join(',') };
      })
    );
  };

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const p = presets.find((item) => item.id === presetId);
    if (!p) return;
    setOperator(p.rule.operator);
    setConditions(
      p.rule.conditions.map((c, idx) => ({
        ...c,
        id: `c_${Date.now()}_${idx}`,
      }))
    );
    setOpenPickerId(null);
  };

  const handleSavePreset = () => {
    const name = newPresetName.trim();
    if (!name || validConditions.length === 0) return;
    const newPreset: PresetItem = {
      id: `preset_${Date.now()}`,
      name,
      rule: { operator, conditions: validConditions, presetName: name },
    };
    const next = [newPreset, ...presets];
    setPresets(next);
    setSelectedPresetId(newPreset.id);
    try {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setNewPresetName('');
    setIsSavingPreset(false);
  };

  const handleDeleteSelectedPreset = () => {
    if (!selectedPresetId) return;
    const next = presets.filter((p) => p.id !== selectedPresetId);
    setPresets(next);
    setSelectedPresetId('');
    try {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const getSelectOptionsForCategory = (cat: MainCategory): string[] => {
    if (cat === 'major') return effectiveMajors;
    if (cat === 'class_info') return effectiveClasses;
    if (cat === 'course' || cat === 'current_course') return effectiveCourses;
    if (cat === 'aspiration') return ASPIRATION_OPTIONS;
    if (cat === 'status') return STATUS_OPTIONS;
    if (cat === 'company_type') return COMPANY_TYPE_OPTIONS;
    if (cat === 'military') return effectiveMilitaries;
    if (cat === 'cert') return allCertificates;
    return [];
  };

  const handleApply = () => {
    if (validConditions.length === 0) {
      onApply(null);
    } else {
      onApply({ operator, conditions: validConditions });
    }
    onClose();
  };

  const handleReset = () => {
    onApply(null);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[95vw] sm:max-w-[680px] max-h-[88vh] p-0 flex flex-col overflow-hidden rounded-2xl bg-white border border-slate-200 shadow-2xl">
        <DialogHeader className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 shrink-0">
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-indigo-600" />
              조건 조합 검색
            </DialogTitle>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setOperator('AND')}
                className={cn(
                  'px-2.5 py-1 rounded-md transition-colors cursor-pointer',
                  operator === 'AND' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                )}
              >
                모두 만족 (AND)
              </button>
              <button
                type="button"
                onClick={() => setOperator('OR')}
                className={cn(
                  'px-2.5 py-1 rounded-md transition-colors cursor-pointer',
                  operator === 'OR' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                )}
              >
                하나라도 (OR)
              </button>
            </div>
          </div>
        </DialogHeader>

        {/* 상단 바: 프리셋 1줄 */}
        <div className="px-5 py-2.5 border-b border-slate-100 bg-white flex flex-wrap items-center gap-2 shrink-0">
          <Select value={selectedPresetId} onValueChange={handleSelectPreset}>
            <SelectTrigger className="h-8 flex-1 min-w-[200px] text-xs font-bold rounded-lg border-slate-200 bg-slate-50/60">
              <SelectValue placeholder="자주 쓰는 조건(프리셋) 불러오기..." />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {presets.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-medium">
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {selectedPresetId && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDeleteSelectedPreset}
              className="h-8 px-2 text-xs text-rose-600 hover:bg-rose-50 rounded-lg"
              title="선택한 프리셋 삭제"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}

          {isSavingPreset ? (
            <div className="flex items-center gap-1">
              <Input
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                placeholder="프리셋 이름..."
                className="h-8 w-36 text-xs rounded-lg"
                onKeyDown={(e) => e.key === 'Enter' && handleSavePreset()}
              />
              <Button type="button" size="sm" onClick={handleSavePreset} className="h-8 px-2.5 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white">
                저장
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setIsSavingPreset(false)} className="h-8 px-1.5 rounded-lg">
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsSavingPreset(true)}
              className="h-8 px-2.5 text-xs font-bold rounded-lg border-slate-200 gap-1 shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-indigo-600" />
              현재 조건 저장
            </Button>
          )}
        </div>

        {/* 중앙: 1줄 3칸 조건 목록 */}
        <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-2 bg-slate-50/40">
          {conditions.map((cond) => {
            const meta = CATEGORY_META[cond.mainCategory] || CATEGORY_META.status;
            const op: ConditionOperator = cond.operator || meta.defaultOp;
            const isPerfectAttendance = cond.mainCategory === 'attendance' && cond.subType === 'perfect';
            const opList = isPerfectAttendance
              ? OPERATORS_BY_KIND.training
              : OPERATORS_BY_KIND[meta.kind];
            const hideValueSlot = op === 'is_empty' || op === 'is_not_empty' || isPerfectAttendance;
            const isMultiSelectKind = meta.kind === 'select' || meta.kind === 'cert';
            const selectedArr = (cond.value || '')
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean);
            const isPickerOpen = openPickerId === cond.id;

            return (
              <div key={cond.id} className="rounded-xl border border-slate-200/90 bg-white p-2 space-y-2 shadow-2xs">
                <div className="flex items-center gap-1.5">
                  {/* 1. 항목 선택 */}
                  <Select
                    value={cond.mainCategory}
                    onValueChange={(v) => handleCategoryChange(cond.id, v as MainCategory)}
                  >
                    <SelectTrigger className="h-8 w-[132px] shrink-0 text-xs font-bold rounded-lg border-slate-200 bg-slate-50/70">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl max-h-72">
                      <SelectGroup>
                        <SelectLabel className="text-[10px] font-bold text-slate-400">학적 · 진로</SelectLabel>
                        <SelectItem value="major" className="text-xs">학과</SelectItem>
                        <SelectItem value="class_info" className="text-xs">학반</SelectItem>
                        <SelectItem value="course" className="text-xs">희망진로코스</SelectItem>
                        <SelectItem value="current_course" className="text-xs">최종진로코스</SelectItem>
                        <SelectItem value="aspiration" className="text-xs">진로희망</SelectItem>
                        <SelectItem value="middle_school" className="text-xs">출신중학교</SelectItem>
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel className="text-[10px] font-bold text-slate-400">취업 · 실습</SelectLabel>
                        <SelectItem value="status" className="text-xs">취업상태</SelectItem>
                        <SelectItem value="company" className="text-xs">회사명</SelectItem>
                        <SelectItem value="company_type" className="text-xs">기업유형</SelectItem>
                        <SelectItem value="training" className="text-xs">현장실습·복교</SelectItem>
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel className="text-[10px] font-bold text-slate-400">자격 · 성적 · 출결</SelectLabel>
                        <SelectItem value="cert" className="text-xs">보유 자격증</SelectItem>
                        <SelectItem value="cert_count" className="text-xs">자격증 개수</SelectItem>
                        <SelectItem value="rank" className="text-xs">내신 석차(%)</SelectItem>
                        <SelectItem value="attendance" className="text-xs">출결(개근·결석)</SelectItem>
                      </SelectGroup>
                      <SelectGroup>
                        <SelectLabel className="text-[10px] font-bold text-slate-400">기타</SelectLabel>
                        <SelectItem value="military" className="text-xs">병역희망</SelectItem>
                        <SelectItem value="region" className="text-xs">희망지역</SelectItem>
                        <SelectItem value="remarks" className="text-xs">비고·메모</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>

                  {/* 출결 세부항목 (출결일 때만 표시) */}
                  {cond.mainCategory === 'attendance' && (
                    <Select
                      value={cond.subType || 'unexcused'}
                      onValueChange={(v) =>
                        handleUpdateCondition(cond.id, {
                          subType: v,
                          operator: v === 'perfect' ? 'in' : 'lte',
                          value: '0',
                          valueTo: '',
                        })
                      }
                    >
                      <SelectTrigger className="h-8 w-[88px] shrink-0 text-xs font-semibold rounded-lg border-slate-200">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        <SelectItem value="perfect" className="text-xs">개근</SelectItem>
                        <SelectItem value="unexcused" className="text-xs">미인정</SelectItem>
                        <SelectItem value="disease" className="text-xs">질병</SelectItem>
                      </SelectContent>
                    </Select>
                  )}

                  {/* 2. 연산자 선택 */}
                  <Select
                    value={op}
                    onValueChange={(v) =>
                      handleUpdateCondition(cond.id, { operator: v as ConditionOperator })
                    }
                  >
                    <SelectTrigger
                      className={cn(
                        'h-8 w-[112px] shrink-0 text-xs font-bold rounded-lg border-slate-200',
                        (op === 'not_in' || op === 'not_contains' || op === 'none') &&
                          'text-rose-700 bg-rose-50/70 border-rose-200'
                      )}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {opList.map((o) => (
                        <SelectItem key={o.value} value={o.value} className="text-xs font-medium">
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* 3. 값 입력 / 선택 */}
                  {!hideValueSlot ? (
                    <div className="flex-1 min-w-0">
                      {isMultiSelectKind ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCertSearch('');
                            setOpenPickerId(isPickerOpen ? null : cond.id);
                          }}
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-left text-xs flex items-center justify-between gap-1 cursor-pointer"
                        >
                          <span className={cn('truncate', selectedArr.length === 0 ? 'text-slate-400' : 'font-semibold text-slate-800')}>
                            {selectedArr.length === 0
                              ? '항목 선택...'
                              : selectedArr.length <= 2
                                ? selectedArr.join(', ')
                                : `${selectedArr[0]} 외 ${selectedArr.length - 1}개`}
                          </span>
                          {isPickerOpen ? (
                            <ChevronUp className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          )}
                        </button>
                      ) : meta.kind === 'training' ? (
                        <Select
                          value={cond.value || 'has_training'}
                          onValueChange={(v) => handleUpdateCondition(cond.id, { value: v })}
                        >
                          <SelectTrigger className="h-8 text-xs font-semibold rounded-lg border-slate-200">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="rounded-xl">
                            {TRAINING_OPTIONS.map((t) => (
                              <SelectItem key={t.value} value={t.value} className="text-xs">
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : meta.kind === 'numeric' || cond.mainCategory === 'attendance' ? (
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            value={cond.value}
                            onChange={(e) => handleUpdateCondition(cond.id, { value: e.target.value })}
                            placeholder={cond.mainCategory === 'rank' ? '예: 30' : '0'}
                            className="h-8 text-xs rounded-lg"
                          />
                          {op === 'between' && (
                            <>
                              <span className="text-xs text-slate-400 font-bold">~</span>
                              <Input
                                type="number"
                                value={cond.valueTo || ''}
                                onChange={(e) => handleUpdateCondition(cond.id, { valueTo: e.target.value })}
                                placeholder="끝값"
                                className="h-8 text-xs rounded-lg"
                              />
                            </>
                          )}
                        </div>
                      ) : (
                        <Input
                          value={cond.value}
                          onChange={(e) => handleUpdateCondition(cond.id, { value: e.target.value })}
                          placeholder="검색어 입력 (쉼표로 구분)"
                          className="h-8 text-xs rounded-lg"
                        />
                      )}
                    </div>
                  ) : (
                    <div className="flex-1 text-[11px] font-medium text-slate-400 px-1 truncate">
                      {isPerfectAttendance
                        ? op === 'not_in'
                          ? '개근이 아닌 학생'
                          : '미인정·질병·기타 0건'
                        : op === 'is_empty'
                          ? '값이 비어있는 학생'
                          : '값이 입력된 학생'}
                    </div>
                  )}

                  {/* 삭제 버튼 */}
                  <button
                    type="button"
                    onClick={() => handleRemoveCondition(cond.id)}
                    className="h-8 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                    title="조건 삭제"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* 다중 칩 선택 펼침 영역 */}
                {isMultiSelectKind && isPickerOpen && !hideValueSlot && (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    {cond.mainCategory === 'cert' && (
                      <Input
                        value={certSearch}
                        onChange={(e) => setCertSearch(e.target.value)}
                        placeholder="자격증 검색 또는 직접 입력 후 Enter..."
                        className="h-7 text-xs rounded-lg"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && certSearch.trim()) {
                            e.preventDefault();
                            handleToggleMultiValue(cond.id, certSearch.trim());
                            setCertSearch('');
                          }
                        }}
                      />
                    )}
                    <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1">
                      {getSelectOptionsForCategory(cond.mainCategory)
                        .filter((opt) =>
                          cond.mainCategory === 'cert' && certSearch.trim()
                            ? opt.toLowerCase().includes(certSearch.trim().toLowerCase())
                            : true
                        )
                        .map((opt) => {
                          const active = selectedArr.includes(opt);
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleToggleMultiValue(cond.id, opt)}
                              className={cn(
                                'px-2 py-0.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1',
                                active
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300'
                              )}
                            >
                              {active && <Check className="h-2.5 w-2.5" />}
                              {opt}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddCondition}
            className="w-full h-8 rounded-xl border-dashed border-slate-300 text-xs font-bold text-slate-600 hover:text-indigo-600 hover:border-indigo-300 hover:bg-indigo-50/40 gap-1"
          >
            <Plus className="h-3.5 w-3.5" /> 조건 추가
          </Button>
        </div>

        {/* 실시간 매칭 학생 미리보기 (선택 시에만 펼침) */}
        {showPreviewList && (
          <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50 max-h-40 overflow-y-auto space-y-1 shrink-0">
            <div className="text-[11px] font-bold text-slate-600 mb-1">
              일치 학생 미리보기 ({previewMatchedStudents.length}명)
            </div>
            {previewMatchedStudents.length === 0 ? (
              <div className="text-xs text-slate-400 py-2">조건과 일치하는 학생이 없습니다.</div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {previewMatchedStudents.slice(0, 60).map((s) => (
                  <span
                    key={s.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700"
                  >
                    <span className="text-slate-400">{s.major?.slice(0, 2)} {s.class_info}-{s.student_number}</span>
                    <span>{s.student_name}</span>
                  </span>
                ))}
                {previewMatchedStudents.length > 60 && (
                  <span className="text-[11px] text-slate-500 font-semibold self-center">
                    외 {previewMatchedStudents.length - 60}명
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="px-5 py-3 border-t border-slate-100 bg-white flex items-center justify-between sm:justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPreviewList((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-extrabold cursor-pointer transition-colors"
            title="일치하는 학생 명단 미리보기"
          >
            <span>일치 {previewMatchedStudents.length}명</span>
            {showPreviewList ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="h-8 px-2.5 rounded-lg text-xs font-bold text-slate-500 gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" /> 초기화
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="h-8 px-3 rounded-lg text-xs font-bold"
            >
              취소
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleApply}
              className="h-8 px-4 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              적용하기
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
