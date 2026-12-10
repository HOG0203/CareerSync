'use client';

import * as React from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Edit3,
  Lock,
  LockOpen,
  Printer,
  Search,
  Settings2,
  Star,
  AlertCircle,
  Loader2,
  Plus,
  Trash2,
  Zap,
  ChevronDown,
  Check,
  X,
  GripVertical,
  ClipboardList,
  Target,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  WeeklyActivitiesPayload,
  WeeklyActivityDepartment,
  WeeklyActivityEntry,
} from './types';
import dynamic from 'next/dynamic';
import {
  createWeeklyWeek,
  deleteDepartment,
  deleteWeeklyWeek,
  getWeeklyActivitiesData,
  reorderDepartments,
  setActiveWeek,
  toggleWeekClosed,
  updateWeekLifeGoal,
  upsertDepartment,
} from './actions';

const DepartmentEditorDialog = dynamic(
  () => import('./department-editor-dialog').then((m) => m.DepartmentEditorDialog),
  { ssr: false }
);
const PrintPreviewDialog = dynamic(
  () => import('./print-preview-dialog').then((m) => m.PrintPreviewDialog),
  { ssr: false }
);

const PINNED_STORAGE_KEY = 'weekly_activities_pinned_depts';

type FilterMode = 'all' | 'completed' | 'empty';

export function WeeklyActivitiesClient({
  initialData,
}: {
  initialData: WeeklyActivitiesPayload;
}) {
  const { toast } = useToast();
  const [data, setData] = React.useState<WeeklyActivitiesPayload>(initialData);
  const [isLoadingWeek, setIsLoadingWeek] = React.useState(false);

  // 필터 및 즐겨찾기
  const [filterMode, setFilterMode] = React.useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [pinnedIds, setPinnedIds] = React.useState<string[]>([]);

  // 생활목표 편집
  const [lifeGoalDraft, setLifeGoalDraft] = React.useState(
    initialData.selectedWeek?.life_goal || ''
  );
  const [isSavingGoal, setIsSavingGoal] = React.useState(false);

  // 모달 상태
  const [editingDept, setEditingDept] = React.useState<WeeklyActivityDepartment | null>(null);
  const [isPrintOpen, setIsPrintOpen] = React.useState(false);
  const [isNewWeekOpen, setIsNewWeekOpen] = React.useState(false);
  const [isDeptManageOpen, setIsDeptManageOpen] = React.useState(false);

  // 새 주차 폼
  const defaultRange = React.useMemo(() => getCurrentWeekRange(), []);
  const [newWeekStart, setNewWeekStart] = React.useState(defaultRange.start);
  const [newWeekEnd, setNewWeekEnd] = React.useState(defaultRange.end);
  const [newWeekTitle, setNewWeekTitle] = React.useState(defaultRange.title);
  const [newWeekActive, setNewWeekActive] = React.useState(true);
  const [isCreatingWeek, setIsCreatingWeek] = React.useState(false);
  const [isQuickCreatingNext, setIsQuickCreatingNext] = React.useState(false);
  const [isDeleteWeekOpen, setIsDeleteWeekOpen] = React.useState(false);
  const [isDeletingWeek, setIsDeletingWeek] = React.useState(false);

  // 부서 추가/수정/삭제 폼
  const [newDeptName, setNewDeptName] = React.useState('');
  const [isSavingDept, setIsSavingDept] = React.useState(false);
  const [editingDeptId, setEditingDeptId] = React.useState<string | null>(null);
  const [editingDeptName, setEditingDeptName] = React.useState('');
  const [deletingDept, setDeletingDept] = React.useState<WeeklyActivityDepartment | null>(null);
  const [isDeletingDept, setIsDeletingDept] = React.useState(false);
  const [isReorderingDepts, setIsReorderingDepts] = React.useState(false);
  const [draggedDeptId, setDraggedDeptId] = React.useState<string | null>(null);
  const [dragOverDeptId, setDragOverDeptId] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(PINNED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setPinnedIds(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    setLifeGoalDraft(data.selectedWeek?.life_goal || '');
  }, [data.selectedWeek?.id, data.selectedWeek?.life_goal]);

  const togglePin = (deptId: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(deptId)
        ? prev.filter((id) => id !== deptId)
        : [...prev, deptId];
      try {
        localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const refreshData = async (targetWeekId?: string) => {
    try {
      setIsLoadingWeek(true);
      const next = await getWeeklyActivitiesData(targetWeekId ?? data.selectedWeek?.id);
      setData(next);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '데이터 조회 실패',
        description: err?.message || '주간교육활동 데이터를 불러오지 못했습니다.',
      });
    } finally {
      setIsLoadingWeek(false);
    }
  };

  const entriesByDept = React.useMemo(() => {
    const map = new Map<string, WeeklyActivityEntry>();
    for (const entry of data.entries) {
      map.set(entry.department_id, entry);
    }
    return map;
  }, [data.entries]);

  const activeDepartments = React.useMemo(
    () => data.departments.filter((d) => d.is_active),
    [data.departments]
  );

  const isEntryCompleted = React.useCallback((entry?: WeeklyActivityEntry) => {
    if (!entry) return false;
    return Boolean(entry.content_html?.trim());
  }, []);

  const completedCount = React.useMemo(() => {
    return activeDepartments.filter((d) => isEntryCompleted(entriesByDept.get(d.id))).length;
  }, [activeDepartments, entriesByDept, isEntryCompleted]);

  const filteredDepartments = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeDepartments.filter((dept) => {
      if (q && !dept.name.toLowerCase().includes(q)) return false;
      const completed = isEntryCompleted(entriesByDept.get(dept.id));
      if (filterMode === 'completed' && !completed) return false;
      if (filterMode === 'empty' && completed) return false;
      return true;
    });

    // 즐겨찾기 부서 상단 고정
    return [...list].sort((a, b) => {
      const aPin = pinnedIds.includes(a.id) ? 0 : 1;
      const bPin = pinnedIds.includes(b.id) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;
      return a.sort_order - b.sort_order;
    });
  }, [activeDepartments, entriesByDept, filterMode, isEntryCompleted, pinnedIds, searchQuery]);

  const handleSaveLifeGoal = async () => {
    if (!data.selectedWeek) return;
    try {
      setIsSavingGoal(true);
      await updateWeekLifeGoal(data.selectedWeek.id, lifeGoalDraft);
      toast({ title: '주간생활목표가 저장되었습니다.' });
      await refreshData(data.selectedWeek.id);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '저장 실패',
        description: err?.message,
      });
    } finally {
      setIsSavingGoal(false);
    }
  };

  const handleCreateWeek = async () => {
    try {
      setIsCreatingWeek(true);
      const created = await createWeeklyWeek({
        title: newWeekTitle,
        start_date: newWeekStart,
        end_date: newWeekEnd,
        set_active: newWeekActive,
      });
      toast({ title: '새 주간이 생성되었습니다.' });
      setIsNewWeekOpen(false);
      await refreshData(created.id);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '주차 생성 실패',
        description: err?.message,
      });
    } finally {
      setIsCreatingWeek(false);
    }
  };

  const handleOpenNewWeekModal = () => {
    const suggested = getNextWeekRange(data.weeks);
    setNewWeekStart(suggested.start);
    setNewWeekEnd(suggested.end);
    setNewWeekTitle(suggested.title);
    setNewWeekActive(true);
    setIsNewWeekOpen(true);
  };

  const handleQuickCreateNextWeek = async () => {
    const nextRange = getNextWeekRange(data.weeks);
    const duplicate = data.weeks.find(
      (w) => w.start_date === nextRange.start && w.end_date === nextRange.end
    );
    if (duplicate) {
      toast({
        title: '이미 해당 주차가 존재합니다.',
        description: `${duplicate.title} 주차로 이동합니다.`,
      });
      await refreshData(duplicate.id);
      return;
    }

    try {
      setIsQuickCreatingNext(true);
      const created = await createWeeklyWeek({
        title: nextRange.title,
        start_date: nextRange.start,
        end_date: nextRange.end,
        set_active: true,
      });
      toast({
        title: '다음 주가 생성되었습니다.',
        description: `${nextRange.title} (현재 주[★]로 자동 지정됨)`,
      });
      await refreshData(created.id);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '다음 주 생성 실패',
        description: err?.message,
      });
    } finally {
      setIsQuickCreatingNext(false);
    }
  };

  const handleDeleteSelectedWeek = async () => {
    if (!data.selectedWeek) return;
    const targetTitle = data.selectedWeek.title;
    try {
      setIsDeletingWeek(true);
      const res = await deleteWeeklyWeek(data.selectedWeek.id);
      setIsDeleteWeekOpen(false);
      toast({
        title: '주차가 삭제되었습니다.',
        description: targetTitle,
      });
      await refreshData(res.nextWeekId || undefined);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '주차 삭제 실패',
        description: err?.message,
      });
    } finally {
      setIsDeletingWeek(false);
    }
  };

  const handleToggleClosed = async () => {
    if (!data.selectedWeek) return;
    const nextClosed = !data.selectedWeek.is_closed;
    try {
      await toggleWeekClosed(data.selectedWeek.id, nextClosed);
      toast({
        title: nextClosed ? '주간교육활동이 마감되었습니다.' : '마감이 해제되었습니다.',
      });
      await refreshData(data.selectedWeek.id);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '상태 변경 실패',
        description: err?.message,
      });
    }
  };

  const handleSetActive = async () => {
    if (!data.selectedWeek) return;
    try {
      await setActiveWeek(data.selectedWeek.id);
      toast({ title: '현재 활성 주간[★]으로 지정되었습니다.' });
      await refreshData(data.selectedWeek.id);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '변경 실패',
        description: err?.message,
      });
    }
  };

  const handleAddDepartment = async () => {
    if (!newDeptName.trim()) return;
    try {
      setIsSavingDept(true);
      const maxSort = data.departments.reduce((m, d) => Math.max(m, d.sort_order), 0);
      await upsertDepartment({
        name: newDeptName.trim(),
        sort_order: maxSort + 10,
        is_active: true,
      });
      setNewDeptName('');
      toast({ title: '부서가 추가되었습니다.' });
      await refreshData();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '부서 추가 실패',
        description: err?.message,
      });
    } finally {
      setIsSavingDept(false);
    }
  };

  const handleToggleDeptActive = async (dept: WeeklyActivityDepartment) => {
    try {
      await upsertDepartment({
        id: dept.id,
        name: dept.name,
        sort_order: dept.sort_order,
        is_active: !dept.is_active,
      });
      await refreshData();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '변경 실패',
        description: err?.message,
      });
    }
  };

  const handleSaveDeptName = async (dept: WeeklyActivityDepartment) => {
    const trimmed = editingDeptName.trim();
    if (!trimmed) {
      toast({ variant: 'destructive', title: '부서명을 입력해주세요.' });
      return;
    }
    if (trimmed === dept.name) {
      setEditingDeptId(null);
      return;
    }
    try {
      setIsSavingDept(true);
      await upsertDepartment({
        id: dept.id,
        name: trimmed,
        sort_order: dept.sort_order,
        is_active: dept.is_active,
      });
      setEditingDeptId(null);
      toast({ title: '부서명이 수정되었습니다.' });
      await refreshData();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '부서 수정 실패',
        description: err?.message,
      });
    } finally {
      setIsSavingDept(false);
    }
  };

  const handleConfirmDeleteDept = async () => {
    if (!deletingDept) return;
    const targetName = deletingDept.name;
    try {
      setIsDeletingDept(true);
      await deleteDepartment(deletingDept.id);
      setDeletingDept(null);
      toast({ title: '부서가 삭제되었습니다.', description: targetName });
      await refreshData();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '부서 삭제 실패',
        description: err?.message,
      });
    } finally {
      setIsDeletingDept(false);
    }
  };

  const handleDropDept = async (targetDeptId: string) => {
    if (!draggedDeptId || draggedDeptId === targetDeptId || isReorderingDepts) {
      setDraggedDeptId(null);
      setDragOverDeptId(null);
      return;
    }

    const fromIndex = data.departments.findIndex((d) => d.id === draggedDeptId);
    const toIndex = data.departments.findIndex((d) => d.id === targetDeptId);
    setDraggedDeptId(null);
    setDragOverDeptId(null);

    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...data.departments];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    const updatedWithOrder = reordered.map((d, idx) => ({
      ...d,
      sort_order: (idx + 1) * 10,
    }));

    const prevDepartments = data.departments;
    setData((prev) => ({ ...prev, departments: updatedWithOrder }));

    try {
      setIsReorderingDepts(true);
      await reorderDepartments(updatedWithOrder.map((d) => d.id));
    } catch (err: any) {
      setData((prev) => ({ ...prev, departments: prevDepartments }));
      toast({
        variant: 'destructive',
        title: '부서 순서 변경 실패',
        description: err?.message,
      });
    } finally {
      setIsReorderingDepts(false);
    }
  };

  if (data.migrationMissing) {
    return (
      <div className="flex flex-col gap-4 w-full pb-20 sm:pb-16">
        <Card className="border-amber-300 bg-amber-50/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-900 text-base">
              <AlertCircle className="h-5 w-5 text-amber-600" />
              데이터베이스 테이블 초기화가 필요합니다
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-amber-900 space-y-2">
            <p>
              Supabase SQL Editor에서{' '}
              <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
                supabase/migrations/create_weekly_activities_tables.sql
              </code>{' '}
              파일을 실행한 뒤 페이지를 새로고침해주세요.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const selectedWeek = data.selectedWeek;

  return (
    <div className="flex flex-col gap-4 sm:gap-5 w-full pt-1 pb-20 sm:pb-16">
      {/* 1. 상단 타이틀 헤더 (다른 교수학습지원 페이지와 동일한 카드 밖 독립 헤더) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between shrink-0 px-1 gap-2.5">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl bg-blue-50 flex items-center justify-center border border-blue-100 shrink-0">
              <ClipboardList className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600" />
            </div>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight text-slate-900 leading-tight">
              주간교육활동
            </h2>
            {selectedWeek && (
              <span className="text-[10px] sm:text-[11px] bg-blue-600 text-white px-2 sm:px-2.5 py-0.5 rounded-full font-black whitespace-nowrap">
                작성 {completedCount} / {activeDepartments.length}
              </span>
            )}
            {selectedWeek?.is_closed && (
              <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] bg-slate-700 text-white px-2 sm:px-2.5 py-0.5 rounded-full font-bold whitespace-nowrap">
                <Lock className="h-3 w-3" /> 마감됨
              </span>
            )}
            {isLoadingWeek && <Loader2 className="h-4 w-4 animate-spin text-blue-600" />}
          </div>
          <p className="text-slate-500 text-[11px] sm:text-xs font-medium">
            부서별 주간 전달사항 및 생활목표를 취합하고 규격 인쇄물(A4)로 즉시 출력합니다.
          </p>
        </div>

        {/* 상단 우측 컴팩트 액션 버튼군 */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          {data.isAdmin && (
            <>
              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={isQuickCreatingNext}
                onClick={handleQuickCreateNextWeek}
                className="h-8 sm:h-9 px-3 rounded-xl text-xs font-bold gap-1.5 shadow-2xs"
                title="마지막 주차 다음 주(월~일)를 원클릭으로 생성하고 현재 주로 지정합니다."
              >
                {isQuickCreatingNext ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5" />
                )}
                다음 주 생성
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 sm:h-9 px-3 rounded-xl border-slate-200/80 text-xs font-bold gap-1.5 text-slate-700 hover:bg-slate-50 shadow-2xs"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    관리
                    <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 rounded-xl">
                  <DropdownMenuItem onClick={handleOpenNewWeekModal}>
                    <CalendarPlus className="h-3.5 w-3.5 mr-2" />
                    날짜 직접 지정해 생성
                  </DropdownMenuItem>
                  {selectedWeek && !selectedWeek.is_active && (
                    <DropdownMenuItem onClick={handleSetActive}>
                      <Star className="h-3.5 w-3.5 mr-2" />
                      현재 주[★]로 지정
                    </DropdownMenuItem>
                  )}
                  {selectedWeek && (
                    <DropdownMenuItem onClick={handleToggleClosed}>
                      {selectedWeek.is_closed ? (
                        <>
                          <LockOpen className="h-3.5 w-3.5 mr-2" />
                          마감 해제
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5 mr-2" />
                          마감 처리
                        </>
                      )}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => setIsDeptManageOpen(true)}>
                    <Settings2 className="h-3.5 w-3.5 mr-2" />
                    부서 관리
                  </DropdownMenuItem>
                  {selectedWeek && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setIsDeleteWeekOpen(true)}
                        className="text-destructive focus:text-destructive focus:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-2" />
                        현재 주차 삭제
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
          {selectedWeek && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setIsPrintOpen(true)}
              className="h-8 sm:h-9 px-3 rounded-xl border-slate-200/80 text-xs font-bold gap-1.5 text-slate-700 hover:text-blue-700 hover:bg-blue-50/50 shadow-2xs"
            >
              <Printer className="h-3.5 w-3.5" />
              인쇄 / PDF
            </Button>
          )}
        </div>
      </div>

      {/* 2. 주차 선택 및 부서 필터 바 */}
      <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-white">
        <CardContent className="p-3.5 sm:p-4 flex flex-col gap-2.5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <span className="text-xs font-bold text-slate-600 shrink-0">
                주차 선택
              </span>
              <Select
                value={selectedWeek?.id || ''}
                onValueChange={(val) => refreshData(val)}
                disabled={data.weeks.length === 0}
              >
                <SelectTrigger className="h-9 w-full sm:w-[340px] rounded-xl bg-slate-50/80 border-slate-200 text-xs sm:text-sm font-semibold text-slate-800">
                  <SelectValue placeholder="등록된 주차가 없습니다" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {data.weeks.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.title} {w.is_active ? '[★]' : ''} {w.is_closed ? '(마감)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-xl border border-slate-200/80 p-0.5 bg-slate-100/80">
                {(
                  [
                    { key: 'all', label: `전체 (${activeDepartments.length})` },
                    { key: 'completed', label: `작성완료 (${completedCount})` },
                    {
                      key: 'empty',
                      label: `미작성 (${activeDepartments.length - completedCount})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterMode(tab.key)}
                    className={cn(
                      'px-2.5 py-1 text-xs rounded-lg font-bold transition-all',
                      filterMode === tab.key
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-48">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="부서명 검색..."
                  className="h-8 pl-8 rounded-xl border-slate-200 bg-slate-50/60 text-xs"
                />
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Star className="h-3 w-3 fill-amber-400 text-amber-500 shrink-0" />
            <span>부서 앞 별표(☆)를 누르면 내 부서가 목록 상단에 고정됩니다.</span>
          </p>
        </CardContent>
      </Card>

      {!selectedWeek ? (
        <Card className="rounded-2xl border-slate-200/80 shadow-2xs bg-white">
          <CardContent className="py-14 text-center space-y-3">
            <p className="text-sm font-medium text-slate-500">
              아직 생성된 주간교육활동 주차가 없습니다.
            </p>
            {data.isAdmin && (
              <Button size="sm" onClick={handleOpenNewWeekModal} className="rounded-xl gap-1.5 font-bold">
                <CalendarPlus className="h-4 w-4" />첫 주간 생성하기
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 3. 주간생활목표 카드 */}
          <Card className="rounded-2xl border-blue-200/70 bg-gradient-to-r from-blue-50/50 to-slate-50/60 shadow-2xs">
            <CardContent className="p-4">
              <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                <div className="sm:w-36 shrink-0 flex sm:flex-col items-center sm:items-start gap-2 sm:gap-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-700">
                    <Target className="h-3.5 w-3.5" />
                    <span>주간생활목표</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {lifeGoalDraft.length}자 입력
                  </span>
                </div>
                {data.isAdmin && !selectedWeek.is_closed ? (
                  <div className="flex-1 flex flex-col sm:flex-row gap-2">
                    <Textarea
                      value={lifeGoalDraft}
                      onChange={(e) => setLifeGoalDraft(e.target.value)}
                      rows={2}
                      placeholder="이번 주 주간생활목표를 입력하세요."
                      className="text-sm min-h-[60px] rounded-xl bg-white border-slate-200/80"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSavingGoal}
                      onClick={handleSaveLifeGoal}
                      className="shrink-0 sm:self-end h-9 px-4 rounded-xl font-bold"
                    >
                      {isSavingGoal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '저장'}
                    </Button>
                  </div>
                ) : (
                  <div className="flex-1 text-sm whitespace-pre-wrap text-slate-800 font-medium bg-white/70 rounded-xl p-3 border border-blue-100/80">
                    {selectedWeek.life_goal || (
                      <span className="text-slate-400 text-xs font-normal">
                        등록된 주간생활목표가 없습니다.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* 4. 데스크톱 통합 테이블 */}
          <Card className="hidden md:block rounded-2xl border-slate-200/80 shadow-2xs overflow-hidden bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-50/90 text-xs font-bold text-slate-600">
                    <th className="w-48 px-4 py-3 text-left">부서</th>
                    <th className="px-4 py-3 text-left">전달사항</th>
                    <th className="w-28 px-4 py-3 text-center">상태 / 관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDepartments.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-12 text-center text-sm text-slate-500">
                        조건에 해당하는 부서가 없습니다.
                      </td>
                    </tr>
                  ) : (
                    filteredDepartments.map((dept) => {
                      const entry = entriesByDept.get(dept.id);
                      const completed = isEntryCompleted(entry);
                      const isPinned = pinnedIds.includes(dept.id);

                      return (
                        <tr
                          key={dept.id}
                          className="hover:bg-slate-50/70 transition-colors align-top"
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => togglePin(dept.id)}
                                title={isPinned ? '상단 고정 해제' : '내 부서 상단 고정'}
                                className="text-slate-300 hover:text-amber-500 transition-colors"
                              >
                                <Star
                                  className={cn(
                                    'h-4 w-4',
                                    isPinned && 'fill-amber-400 text-amber-500'
                                  )}
                                />
                              </button>
                              <span className="font-bold text-sm text-slate-800">{dept.name}</span>
                            </div>
                          </td>

                          <td className="px-4 py-3.5">
                            {entry?.content_html ? (
                              <div className="space-y-2">
                                <div
                                  className="weekly-prose text-sm text-slate-800"
                                  dangerouslySetInnerHTML={{ __html: entry.content_html }}
                                />
                                {entry.updated_by_name && (
                                  <p className="text-[11px] text-slate-400 font-medium">
                                    작성: {entry.updated_by_name} ·{' '}
                                    {new Date(entry.updated_at).toLocaleString('ko-KR')}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">
                                작성된 전달사항이 없습니다.
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-center">
                            <div className="flex flex-col items-center gap-1.5">
                              {completed ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  <CheckCircle2 className="h-3 w-3" /> 작성완료
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">
                                  미작성
                                </span>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant={completed ? 'outline' : 'default'}
                                onClick={() => setEditingDept(dept)}
                                className="h-7 px-3 rounded-xl text-xs font-bold gap-1"
                              >
                                <Edit3 className="h-3 w-3" />
                                {selectedWeek.is_closed ? '보기' : completed ? '수정' : '작성'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* 5. 모바일 카드 리스트 */}
          <div className="md:hidden space-y-3">
            {filteredDepartments.map((dept) => {
              const entry = entriesByDept.get(dept.id);
              const completed = isEntryCompleted(entry);
              const isPinned = pinnedIds.includes(dept.id);

              return (
                <Card key={dept.id} className="rounded-2xl border-slate-200/80 shadow-2xs bg-white">
                  <CardHeader className="p-3.5 pb-2 flex flex-row items-center justify-between space-y-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button type="button" onClick={() => togglePin(dept.id)}>
                        <Star
                          className={cn(
                            'h-4 w-4 text-slate-300',
                            isPinned && 'fill-amber-400 text-amber-500'
                          )}
                        />
                      </button>
                      <span className="font-bold text-sm text-slate-900 truncate">{dept.name}</span>
                      {completed ? (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                          <CheckCircle2 className="h-2.5 w-2.5" /> 완료
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500 shrink-0">
                          미작성
                        </span>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant={completed ? 'outline' : 'default'}
                      onClick={() => setEditingDept(dept)}
                      className="h-7 px-3 rounded-xl text-xs font-bold shrink-0"
                    >
                      {selectedWeek.is_closed ? '보기' : completed ? '수정' : '작성'}
                    </Button>
                  </CardHeader>
                  <CardContent className="p-3.5 pt-1 space-y-2.5">
                    {entry?.content_html ? (
                      <div
                        className="weekly-prose text-xs text-slate-800"
                        dangerouslySetInnerHTML={{ __html: entry.content_html }}
                      />
                    ) : (
                      <p className="text-xs text-slate-400">작성된 전달사항이 없습니다.</p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* 부서 작성/수정 모달 */}
      {selectedWeek && (
        <DepartmentEditorDialog
          open={Boolean(editingDept)}
          onOpenChange={(open) => !open && setEditingDept(null)}
          week={selectedWeek}
          department={editingDept}
          entry={editingDept ? entriesByDept.get(editingDept.id) || null : null}
          onSaved={() => refreshData(selectedWeek.id)}
        />
      )}

      {/* 인쇄 / PDF 모달 */}
      {selectedWeek && (
        <PrintPreviewDialog
          open={isPrintOpen}
          onOpenChange={setIsPrintOpen}
          week={selectedWeek}
          departments={data.departments}
          entriesByDept={entriesByDept}
        />
      )}

      {/* 주차 삭제 확인 다이얼로그 */}
      <AlertDialog open={isDeleteWeekOpen} onOpenChange={setIsDeleteWeekOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>주간교육활동 주차 삭제</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2.5 text-sm">
                <p>
                  <strong className="text-foreground">{selectedWeek?.title}</strong> 주차를
                  삭제하시겠습니까?
                </p>
                {(() => {
                  const totalAttachments = data.entries.reduce(
                    (sum, entry) => sum + entry.attachments.length,
                    0
                  );
                  if (completedCount > 0 || totalAttachments > 0) {
                    return (
                      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium leading-relaxed">
                        ⚠️ 현재 이 주차에는 <strong>{completedCount}개 부서</strong>의 작성
                        내용과 <strong>{totalAttachments}개의 첨부파일</strong>이 등록되어
                        있습니다. 삭제 시 모든 내용과 첨부파일이 영구 삭제되며 복구할 수
                        없습니다.
                      </div>
                    );
                  }
                  return (
                    <div className="rounded-lg border bg-muted/50 p-2.5 text-xs text-muted-foreground">
                      작성된 부서 내용이나 첨부파일이 없는 빈 주차입니다.
                    </div>
                  );
                })()}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingWeek}>취소</AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeletingWeek}
              onClick={(e) => {
                e.preventDefault();
                handleDeleteSelectedWeek();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeletingWeek ? <Loader2 className="h-4 w-4 animate-spin" /> : '영구 삭제'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 새 주간 생성 모달 */}
      <Dialog open={isNewWeekOpen} onOpenChange={setIsNewWeekOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>새 주간교육활동 주차 생성</DialogTitle>
            <DialogDescription>
              시작일과 종료일을 입력하면 주차 제목이 자동으로 구성됩니다.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">시작일</Label>
                <Input
                  type="date"
                  value={newWeekStart}
                  onChange={(e) => {
                    const s = e.target.value;
                    setNewWeekStart(s);
                    setNewWeekTitle(formatWeekTitle(s, newWeekEnd));
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">종료일</Label>
                <Input
                  type="date"
                  value={newWeekEnd}
                  onChange={(e) => {
                    const end = e.target.value;
                    setNewWeekEnd(end);
                    setNewWeekTitle(formatWeekTitle(newWeekStart, end));
                  }}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">표시 제목</Label>
              <Input value={newWeekTitle} onChange={(e) => setNewWeekTitle(e.target.value)} />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Label className="text-xs">생성 즉시 현재 주간[★]으로 지정</Label>
              <Switch checked={newWeekActive} onCheckedChange={setNewWeekActive} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsNewWeekOpen(false)}>
              취소
            </Button>
            <Button disabled={isCreatingWeek} onClick={handleCreateWeek}>
              {isCreatingWeek ? <Loader2 className="h-4 w-4 animate-spin" /> : '생성'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 부서 관리 모달 */}
      <Dialog open={isDeptManageOpen} onOpenChange={setIsDeptManageOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>부서 마스터 관리</DialogTitle>
            <DialogDescription>
              과거 주차 기록 보존을 위해 사용하지 않는 부서는 비활성화 처리됩니다.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 py-2">
            <Input
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              placeholder="새 부서/학과명 입력"
              className="h-9 text-sm"
            />
            <Button
              size="sm"
              disabled={isSavingDept || !newDeptName.trim()}
              onClick={handleAddDepartment}
              className="gap-1 shrink-0"
            >
              <Plus className="h-4 w-4" /> 추가
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto divide-y border rounded-md">
            {data.departments.map((d) => {
              const isEditing = editingDeptId === d.id;
              const isDragging = draggedDeptId === d.id;
              const isDragOver = dragOverDeptId === d.id && draggedDeptId !== d.id;
              return (
                <div
                  key={d.id}
                  draggable={!isEditing && !isReorderingDepts}
                  onDragStart={(e) => {
                    setDraggedDeptId(d.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', d.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverDeptId !== d.id) {
                      setDragOverDeptId(d.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverDeptId === d.id) {
                      setDragOverDeptId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropDept(d.id);
                  }}
                  onDragEnd={() => {
                    setDraggedDeptId(null);
                    setDragOverDeptId(null);
                  }}
                  className={cn(
                    'flex items-center justify-between gap-2 px-3 py-2 text-sm transition-colors',
                    !isEditing && 'cursor-grab active:cursor-grabbing',
                    isDragging && 'opacity-40 bg-muted/50',
                    isDragOver && 'bg-primary/10 ring-1 ring-inset ring-primary/40'
                  )}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <Input
                        value={editingDeptName}
                        onChange={(e) => setEditingDeptName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveDeptName(d);
                          if (e.key === 'Escape') setEditingDeptId(null);
                        }}
                        className="h-7 text-xs flex-1"
                        autoFocus
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={isSavingDept}
                        onClick={() => handleSaveDeptName(d)}
                        className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                        title="저장"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => setEditingDeptId(null)}
                        className="h-7 w-7 text-muted-foreground"
                        title="취소"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <GripVertical className="h-4 w-4 text-muted-foreground/60 shrink-0" />
                        <span className={cn('truncate', !d.is_active && 'line-through text-muted-foreground')}>
                          {d.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Switch
                          checked={d.is_active}
                          onCheckedChange={() => handleToggleDeptActive(d)}
                          className="mr-1.5"
                          title={d.is_active ? '활성 (클릭 시 비활성화)' : '비활성 (클릭 시 활성화)'}
                        />
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => {
                            setEditingDeptId(d.id);
                            setEditingDeptName(d.name);
                          }}
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          title="부서명 수정"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => setDeletingDept(d)}
                          className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          title="부서 영구 삭제"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* 부서 삭제 확인 다이얼로그 */}
      <AlertDialog open={Boolean(deletingDept)} onOpenChange={(open) => !open && setDeletingDept(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>부서 영구 삭제</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2.5 text-sm">
                <p>
                  <strong className="text-foreground">{deletingDept?.name}</strong> 부서를
                  영구 삭제하시겠습니까?
                </p>
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium leading-relaxed">
                  ⚠️ 과거 주차에 작성된 해당 부서의 모든 기록과 첨부파일도 함께 삭제되며
                  복구할 수 없습니다. 과거 기록을 보존하려면 삭제 대신 활성 스위치를
                  꺼주세요.
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingDept}>취소</AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeletingDept}
              onClick={(e) => {
                e.preventDefault();
                handleConfirmDeleteDept();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeletingDept ? <Loader2 className="h-4 w-4 animate-spin" /> : '영구 삭제'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 읽기 뷰 테이블/프로즈 스타일 */}
      <style jsx global>{`
        .weekly-prose img {
          max-width: 100%;
          height: auto;
          border-radius: 0.25rem;
          margin: 0.35rem 0;
          display: block;
        }
        .weekly-prose p {
          margin: 0.2rem 0;
        }
        .weekly-prose ul {
          list-style-type: disc;
          padding-left: 1.25rem;
          margin: 0.2rem 0;
        }
        .weekly-prose ol {
          list-style-type: decimal;
          padding-left: 1.25rem;
          margin: 0.2rem 0;
        }
        .weekly-prose table {
          border-collapse: collapse;
          width: 100%;
          margin: 0.4rem 0;
        }
        .weekly-prose th,
        .weekly-prose td {
          border: 1px solid #cbd5e1;
          padding: 0.3rem 0.45rem;
          font-size: 0.8rem;
          vertical-align: top;
        }
        .weekly-prose th {
          background-color: #f1f5f9;
          font-weight: 600;
          text-align: center;
        }
      `}</style>
    </div>
  );
}

function formatWeekTitle(startStr: string, endStr: string): string {
  if (!startStr || !endStr) return '';
  const fmt = (s: string) => {
    const [y, m, d] = s.split('-');
    if (!y || !m || !d) return s;
    return `${y}년 ${m}월 ${d}일`;
  };
  return `${fmt(startStr)} ~ ${fmt(endStr)}`;
}

function getCurrentWeekRange() {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(now);
  mon.setDate(now.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);

  const toISO = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
  };

  const start = toISO(mon);
  const end = toISO(sun);
  return { start, end, title: formatWeekTitle(start, end) };
}

function getNextWeekRange(weeks: { start_date: string }[]) {
  if (!weeks || weeks.length === 0) {
    return getCurrentWeekRange();
  }

  const latestStart = [...weeks]
    .map((w) => w.start_date)
    .sort((a, b) => b.localeCompare(a))[0];

  const [y, m, d] = latestStart.split('-').map(Number);
  if (!y || !m || !d) return getCurrentWeekRange();

  const base = new Date(y, m - 1, d);
  const day = base.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const nextMon = new Date(base);
  nextMon.setDate(base.getDate() + diffToMon + 7);
  const nextSun = new Date(nextMon);
  nextSun.setDate(nextMon.getDate() + 6);

  const toISO = (dt: Date) => {
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  };

  const start = toISO(nextMon);
  const end = toISO(nextSun);
  return { start, end, title: formatWeekTitle(start, end) };
}
