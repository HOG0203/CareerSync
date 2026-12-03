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
  getWeeklyActivitiesData,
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

  // 부서 추가 폼
  const [newDeptName, setNewDeptName] = React.useState('');
  const [isSavingDept, setIsSavingDept] = React.useState(false);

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
    <div className="flex flex-col gap-4 sm:gap-5 w-full pb-20 sm:pb-16">
      {/* 상단 헤더 및 컨트롤 바 */}
      <Card>
        <CardContent className="p-4 flex flex-col gap-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight">주간교육활동</h1>
              {selectedWeek && (
                <Badge variant="outline" className="font-medium">
                  작성 현황: {completedCount} / {activeDepartments.length}개 부서
                </Badge>
              )}
              {selectedWeek?.is_closed && (
                <Badge variant="secondary" className="gap-1">
                  <Lock className="h-3 w-3" /> 마감됨
                </Badge>
              )}
              {isLoadingWeek && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {data.isAdmin && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsNewWeekOpen(true)}
                    className="h-8 text-xs gap-1.5"
                  >
                    <CalendarPlus className="h-3.5 w-3.5" />
                    새 주간
                  </Button>
                  {selectedWeek && !selectedWeek.is_active && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleSetActive}
                      className="h-8 text-xs"
                    >
                      현재 주[★] 지정
                    </Button>
                  )}
                  {selectedWeek && (
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedWeek.is_closed ? 'outline' : 'secondary'}
                      onClick={handleToggleClosed}
                      className="h-8 text-xs gap-1.5"
                    >
                      {selectedWeek.is_closed ? (
                        <>
                          <LockOpen className="h-3.5 w-3.5" /> 마감 해제
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" /> 마감 처리
                        </>
                      )}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setIsDeptManageOpen(true)}
                    className="h-8 text-xs gap-1.5"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    부서 관리
                  </Button>
                </>
              )}
              {selectedWeek && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsPrintOpen(true)}
                  className="h-8 text-xs gap-1.5"
                >
                  <Printer className="h-3.5 w-3.5" />
                  인쇄 / PDF 저장
                </Button>
              )}
            </div>
          </div>

          {/* 주차 선택 & 부서 필터 */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-2 border-t">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-xs font-semibold text-muted-foreground shrink-0">
                주차 선택
              </span>
              <Select
                value={selectedWeek?.id || ''}
                onValueChange={(val) => refreshData(val)}
                disabled={data.weeks.length === 0}
              >
                <SelectTrigger className="h-9 w-full sm:w-[320px] text-xs sm:text-sm">
                  <SelectValue placeholder="등록된 주차가 없습니다" />
                </SelectTrigger>
                <SelectContent>
                  {data.weeks.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.title} {w.is_active ? '[★]' : ''} {w.is_closed ? '(마감)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-md border p-0.5 bg-muted/30">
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
                      'px-2.5 py-1 text-xs rounded-sm font-medium transition-colors',
                      filterMode === tab.key
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-48">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="부서명 검색..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground flex items-center gap-1">
            <Star className="h-3 w-3 fill-amber-400 text-amber-500 shrink-0" />
            <span>부서 앞 별표(☆)를 누르면 내 부서가 목록 상단에 고정됩니다.</span>
          </p>
        </CardContent>
      </Card>

      {!selectedWeek ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              아직 생성된 주간교육활동 주차가 없습니다.
            </p>
            {data.isAdmin && (
              <Button size="sm" onClick={() => setIsNewWeekOpen(true)} className="gap-1.5">
                <CalendarPlus className="h-4 w-4" />첫 주간 생성하기
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 주간생활목표 카드 */}
          <Card>
            <CardContent className="p-4">
              <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                <div className="sm:w-32 shrink-0">
                  <span className="text-xs font-bold text-primary">주간생활목표</span>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {lifeGoalDraft.length}자
                  </p>
                </div>
                {data.isAdmin && !selectedWeek.is_closed ? (
                  <div className="flex-1 flex flex-col sm:flex-row gap-2">
                    <Textarea
                      value={lifeGoalDraft}
                      onChange={(e) => setLifeGoalDraft(e.target.value)}
                      rows={2}
                      placeholder="이번 주 주간생활목표를 입력하세요."
                      className="text-sm min-h-[60px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSavingGoal}
                      onClick={handleSaveLifeGoal}
                      className="shrink-0 sm:self-end"
                    >
                      {isSavingGoal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '저장'}
                    </Button>
                  </div>
                ) : (
                  <div className="flex-1 text-sm whitespace-pre-wrap text-foreground/90">
                    {selectedWeek.life_goal || (
                      <span className="text-muted-foreground text-xs">
                        등록된 주간생활목표가 없습니다.
                      </span>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* 데스크톱 통합 테이블 */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-xs font-semibold text-muted-foreground">
                    <th className="w-44 px-4 py-3 text-left">부서</th>
                    <th className="px-4 py-3 text-left">전달사항</th>
                    <th className="w-24 px-4 py-3 text-center">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredDepartments.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-12 text-center text-sm text-muted-foreground">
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
                          className="hover:bg-muted/20 transition-colors align-top"
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => togglePin(dept.id)}
                                title={isPinned ? '상단 고정 해제' : '내 부서 상단 고정'}
                                className="text-muted-foreground hover:text-amber-500 transition-colors"
                              >
                                <Star
                                  className={cn(
                                    'h-3.5 w-3.5',
                                    isPinned && 'fill-amber-400 text-amber-500'
                                  )}
                                />
                              </button>
                              <span className="font-semibold text-sm">{dept.name}</span>
                              {completed && (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              )}
                            </div>
                          </td>

                          <td className="px-4 py-3.5">
                            {entry?.content_html ? (
                              <div className="space-y-2">
                                <div
                                  className="weekly-prose text-sm"
                                  dangerouslySetInnerHTML={{ __html: entry.content_html }}
                                />
                                {entry.updated_by_name && (
                                  <p className="text-[11px] text-muted-foreground">
                                    작성: {entry.updated_by_name} ·{' '}
                                    {new Date(entry.updated_at).toLocaleString('ko-KR')}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                작성된 전달사항이 없습니다.
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-center">
                            <Button
                              type="button"
                              size="sm"
                              variant={completed ? 'outline' : 'default'}
                              onClick={() => setEditingDept(dept)}
                              className="h-7 px-2.5 text-xs gap-1"
                            >
                              <Edit3 className="h-3 w-3" />
                              {selectedWeek.is_closed ? '보기' : completed ? '수정' : '작성'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* 모바일 카드 리스트 */}
          <div className="md:hidden space-y-3">
            {filteredDepartments.map((dept) => {
              const entry = entriesByDept.get(dept.id);
              const completed = isEntryCompleted(entry);
              const isPinned = pinnedIds.includes(dept.id);

              return (
                <Card key={dept.id}>
                  <CardHeader className="p-3.5 pb-2 flex flex-row items-center justify-between space-y-0">
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => togglePin(dept.id)}>
                        <Star
                          className={cn(
                            'h-4 w-4 text-muted-foreground',
                            isPinned && 'fill-amber-400 text-amber-500'
                          )}
                        />
                      </button>
                      <span className="font-bold text-sm">{dept.name}</span>
                      {completed && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                    </div>
                    <Button
                      size="sm"
                      variant={completed ? 'outline' : 'default'}
                      onClick={() => setEditingDept(dept)}
                      className="h-7 px-2.5 text-xs"
                    >
                      {selectedWeek.is_closed ? '보기' : completed ? '수정' : '작성'}
                    </Button>
                  </CardHeader>
                  <CardContent className="p-3.5 pt-1 space-y-2.5">
                    {entry?.content_html ? (
                      <div
                        className="weekly-prose text-xs"
                        dangerouslySetInnerHTML={{ __html: entry.content_html }}
                      />
                    ) : (
                      <p className="text-xs text-muted-foreground">작성된 전달사항이 없습니다.</p>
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
            {data.departments.map((d) => (
              <div key={d.id} className="flex items-center justify-between px-3 py-2 text-sm">
                <span className={cn(!d.is_active && 'line-through text-muted-foreground')}>
                  {d.name}
                </span>
                <Switch
                  checked={d.is_active}
                  onCheckedChange={() => handleToggleDeptActive(d)}
                />
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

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
