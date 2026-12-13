'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  CalendarDays,
  Building2,
  Users,
  Plus,
  Minus,
  Trash2,
  Search,
  UserPlus,
  UserMinus,
  Check,
  Clock,
  LayoutGrid,
  ArrowLeftRight,
  Copy,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  MapPin,
} from 'lucide-react';
import type { ParsedTimetableResult } from '@/lib/timetable/parser';
import type { AcademicCalendarConfig } from '@/lib/substitute/event-types';
import { getDayOfWeekFromDate } from '@/lib/substitute/validator';
import {
  BuildingFloorSlot,
  ExamProctorConfig,
  FloorHallConfig,
  ProctorSlotMode,
} from '@/lib/exam-proctor/types';
import {
  applyDefaultPeriodTimesToDays,
  buildDefaultFloors,
  buildWeekdayDates,
  formatRoomDisplayParts,
  getDepartmentsForGrade,
  getFloorsForDate,
  getSlotSubjectSetting,
  isSlotDeptSplit,
  sortDepartments,
  toggleSlotDeptSplit,
} from '@/lib/exam-proctor/scheduler';

interface ProctorSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: ExamProctorConfig;
  onSaveConfig: (nextConfig: ExamProctorConfig) => void;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  staffNames: string[];
  initialTab?: 'schedule' | 'rules' | 'pool';
}

export function ProctorSettingsDialog({
  open,
  onOpenChange,
  config,
  onSaveConfig,
  timetableData,
  calendarConfig,
  staffNames,
  initialTab = 'schedule',
}: ProctorSettingsDialogProps) {
  const [tab, setTab] = React.useState<'schedule' | 'rules' | 'pool'>(initialTab);
  const [draft, setDraft] = React.useState<ExamProctorConfig>(config);

  const [selectedDate, setSelectedDate] = React.useState<string>('');
  const [selectedDept, setSelectedDept] = React.useState<string>('__common__');
  const [deptSplitByGrade, setDeptSplitByGrade] = React.useState<Record<number, boolean>>({});
  const [authorPickerTarget, setAuthorPickerTarget] = React.useState<{
    date: string;
    period: number;
    grade: number;
    deptName?: string;
  } | null>(null);
  const [authorSearch, setAuthorSearch] = React.useState('');

  // 시험실 배치도 편집 상태
  const [layoutDateScope, setLayoutDateScope] = React.useState<string>('common'); // 'common' | YYYY-MM-DD
  const [swapRoomA, setSwapRoomA] = React.useState<string>('');
  const [swapRoomB, setSwapRoomB] = React.useState<string>('');
  const [newSpecialRoom, setNewSpecialRoom] = React.useState('');
  const [newSpecialRoomFloor, setNewSpecialRoomFloor] = React.useState('');
  const [newFacilityLabel, setNewFacilityLabel] = React.useState('계단');
  const [newFacilityFloor, setNewFacilityFloor] = React.useState('');

  // 교사 풀 검색 & 추가
  const [poolSearch, setPoolSearch] = React.useState('');
  const [newExtraTeacher, setNewExtraTeacher] = React.useState('');
  const [absentDate, setAbsentDate] = React.useState('');
  const [absentSearch, setAbsentSearch] = React.useState('');

  // 층 추가
  const [newFloorName, setNewFloorName] = React.useState('');

  React.useEffect(() => {
    if (open) {
      const cloned: ExamProctorConfig = JSON.parse(JSON.stringify(config));
      cloned.floors = getFloorsForDate(timetableData, cloned);
      setDraft(cloned);
      setTab(initialTab);
      const firstDate = cloned.daySchedules[0]?.date || '';
      setSelectedDate(firstDate);
      setSelectedDept('__common__');
      setAbsentDate(firstDate);
      setLayoutDateScope('common');
      setAuthorPickerTarget(null);
      setNewSpecialRoomFloor(cloned.floors[0]?.id || '');
      setNewFacilityFloor(cloned.floors[0]?.id || '');

      const splitMap: Record<number, boolean> = {};
      Object.keys(cloned.slotSubjects || {}).forEach((k) => {
        const parts = k.split('_');
        if (parts.length >= 4) {
          const g = parseInt(parts[2], 10);
          if (g >= 1 && g <= 3) splitMap[g] = true;
        }
      });
      setDeptSplitByGrade(splitMap);
    }
  }, [open, config, initialTab, timetableData]);

  const syncDatesFromRange = (start: string, end: string) => {
    const weekdays = buildWeekdayDates(start, end);
    if (weekdays.length === 0) return;
    setDraft((prev) => {
      const existingMap = new Map(prev.daySchedules.map((d) => [d.date, d]));
      const nextSchedules = weekdays.map((date) => {
        const ex = existingMap.get(date);
        return (
          ex || {
            date,
            activePeriods: [1, 2, 3],
            periodTimes: prev.defaultPeriodTimes ? { ...prev.defaultPeriodTimes } : undefined,
          }
        );
      });
      return {
        ...prev,
        startDate: start,
        endDate: end,
        daySchedules: nextSchedules,
      };
    });
    if (!weekdays.includes(selectedDate)) setSelectedDate(weekdays[0]);
    if (!weekdays.includes(absentDate)) setAbsentDate(weekdays[0]);
  };

  const allTimetableTeachers = React.useMemo(
    () =>
      timetableData.teachers
        .map((t) => t.teacherName)
        .sort((a, b) => a.localeCompare(b, 'ko-KR')),
    [timetableData.teachers]
  );

  const hourlyInstructors = React.useMemo(() => {
    const set = new Set<string>();
    calendarConfig?.teacherInstructorAssignments?.forEach((a) => {
      if (a.instructorType === 'hourly' && a.instructorName) {
        set.add(a.instructorName);
      }
    });
    return set;
  }, [calendarConfig]);

  const unaddedStaffNames = React.useMemo(() => {
    const ttSet = new Set(allTimetableTeachers);
    const extraSet = new Set(draft.extraTeachers);
    return staffNames.filter((n) => !ttSet.has(n) && !extraSet.has(n));
  }, [allTimetableTeachers, draft.extraTeachers, staffNames]);

  const allPoolCandidates = React.useMemo(() => {
    const excluded = new Set(draft.excludedTeachers);
    return Array.from(new Set([...allTimetableTeachers, ...draft.extraTeachers]))
      .filter((n) => !excluded.has(n))
      .sort((a, b) => a.localeCompare(b, 'ko-KR'));
  }, [allTimetableTeachers, draft.extraTeachers, draft.excludedTeachers]);

  const allDepartments = React.useMemo(() => {
    const set = new Set<string>();
    draft.targetGrades.forEach((g) => {
      getDepartmentsForGrade(timetableData, draft, g).forEach((d) => set.add(d));
    });
    return sortDepartments(set);
  }, [timetableData, draft]);

  const activeDaySchedule =
    draft.daySchedules.find((d) => d.date === selectedDate) || draft.daySchedules[0];

  // 현재 편집 중인 층별 도면 (공통 vs 특정 날짜)
  const currentEditingFloors: FloorHallConfig[] = React.useMemo(() => {
    if (layoutDateScope === 'common') {
      return draft.floors || [];
    }
    return draft.dailyFloorLayouts?.[layoutDateScope] || draft.floors || [];
  }, [draft.floors, draft.dailyFloorLayouts, layoutDateScope]);

  const allRoomsInCurrentFloors = React.useMemo(() => {
    const rooms: { classCode: string; deptName?: string; physicalRoom?: string }[] = [];
    currentEditingFloors.forEach((f) => {
      (f.slots || []).forEach((s) => {
        if (s.kind === 'exam_room' && s.classCode) {
          rooms.push({
            classCode: s.classCode,
            deptName: s.deptName,
            physicalRoom: s.physicalRoom,
          });
        }
      });
    });
    return rooms;
  }, [currentEditingFloors]);

  const updateCurrentFloors = (updater: (floors: FloorHallConfig[]) => FloorHallConfig[]) => {
    setDraft((prev) => {
      if (layoutDateScope === 'common') {
        return { ...prev, floors: updater(prev.floors || []) };
      }
      const base = prev.dailyFloorLayouts?.[layoutDateScope] || prev.floors || [];
      return {
        ...prev,
        dailyFloorLayouts: {
          ...(prev.dailyFloorLayouts || {}),
          [layoutDateScope]: updater(JSON.parse(JSON.stringify(base))),
        },
      };
    });
  };

  const handleCopyFirstDayLayout = () => {
    if (layoutDateScope === 'common') return;
    const firstDate = draft.daySchedules[0]?.date;
    const firstDayFloors =
      (firstDate && draft.dailyFloorLayouts?.[firstDate]) || draft.floors || [];
    setDraft((prev) => ({
      ...prev,
      dailyFloorLayouts: {
        ...(prev.dailyFloorLayouts || {}),
        [layoutDateScope]: JSON.parse(JSON.stringify(firstDayFloors)),
      },
    }));
  };

  const handleResetDefaultLayouts = () => {
    const defaults = buildDefaultFloors(timetableData, draft.targetGrades);
    if (layoutDateScope === 'common') {
      setDraft((prev) => ({ ...prev, floors: defaults }));
    } else {
      setDraft((prev) => {
        const nextDaily = { ...(prev.dailyFloorLayouts || {}) };
        delete nextDaily[layoutDateScope];
        return { ...prev, dailyFloorLayouts: nextDaily };
      });
    }
  };

  const handleSwapTwoRooms = () => {
    if (!swapRoomA || !swapRoomB || swapRoomA === swapRoomB) return;
    updateCurrentFloors((floors) => {
      let physA = swapRoomA;
      let physB = swapRoomB;
      floors.forEach((f) =>
        (f.slots || []).forEach((s) => {
          if (s.kind === 'exam_room' && s.classCode === swapRoomA) {
            physA = s.physicalRoom || s.classCode;
          }
          if (s.kind === 'exam_room' && s.classCode === swapRoomB) {
            physB = s.physicalRoom || s.classCode;
          }
        })
      );
      return floors.map((f) => ({
        ...f,
        slots: (f.slots || []).map((s) => {
          if (s.kind !== 'exam_room') return s;
          if (s.classCode === swapRoomA) return { ...s, physicalRoom: physB };
          if (s.classCode === swapRoomB) return { ...s, physicalRoom: physA };
          return s;
        }),
      }));
    });
    setSwapRoomA('');
    setSwapRoomB('');
  };

  const handleMoveFloorSlot = (floorId: string, index: number, dir: -1 | 1) => {
    updateCurrentFloors((floors) =>
      floors.map((f) => {
        if (f.id !== floorId) return f;
        const slots = [...(f.slots || [])];
        const targetIdx = index + dir;
        if (targetIdx < 0 || targetIdx >= slots.length) return f;
        const [moved] = slots.splice(index, 1);
        slots.splice(targetIdx, 0, moved);
        return { ...f, slots };
      })
    );
  };

  const handleUpdateFloorSlot = (
    floorId: string,
    slotId: string,
    patch: Partial<BuildingFloorSlot>
  ) => {
    updateCurrentFloors((floors) =>
      floors.map((f) => {
        if (f.id !== floorId) return f;
        return {
          ...f,
          slots: (f.slots || []).map((s) => (s.id === slotId ? { ...s, ...patch } : s)),
        };
      })
    );
  };

  const handleRemoveFloorSlot = (floorId: string, slotId: string) => {
    updateCurrentFloors((floors) =>
      floors.map((f) => {
        if (f.id !== floorId) return f;
        return { ...f, slots: (f.slots || []).filter((s) => s.id !== slotId) };
      })
    );
  };

  const handleToggleDayPeriod = (date: string, period: number) => {
    setDraft((prev) => ({
      ...prev,
      daySchedules: prev.daySchedules.map((d) => {
        if (d.date !== date) return d;
        const exists = d.activePeriods.includes(period);
        const nextPeriods = exists
          ? d.activePeriods.filter((p) => p !== period)
          : [...d.activePeriods, period].sort((a, b) => a - b);
        return { ...d, activePeriods: nextPeriods };
      }),
    }));
  };

  const handleChangePeriodTime = (date: string, period: number, timeStr: string) => {
    setDraft((prev) => ({
      ...prev,
      daySchedules: prev.daySchedules.map((d) => {
        if (d.date !== date) return d;
        return {
          ...d,
          periodTimes: { ...(d.periodTimes || {}), [period]: timeStr },
        };
      }),
    }));
  };

  const updateSlotSubject = (
    date: string,
    period: number,
    grade: number,
    patch: Partial<{ mode: ProctorSlotMode; subjectName: string; authorTeachers: string[] }>,
    deptName?: string
  ) => {
    const key = deptName ? `${date}_${period}_${grade}_${deptName}` : `${date}_${period}_${grade}`;
    setDraft((prev) => {
      const current = getSlotSubjectSetting(date, period, grade, prev, deptName);
      const nextSubjects = { ...prev.slotSubjects };
      nextSubjects[key] = {
        ...current,
        ...patch,
      };
      // 전 학과 공통 편집 시 해당 교시·학년의 기존 학과별 예외를 정리하여 모든 학과에 공통 적용
      if (!deptName) {
        const prefix = `${date}_${period}_${grade}_`;
        Object.keys(nextSubjects).forEach((k) => {
          if (k.startsWith(prefix)) delete nextSubjects[k];
        });
      }
      return {
        ...prev,
        slotSubjects: nextSubjects,
      };
    });
  };

  const handleChangeFloorCount = (floorId: string, delta: number) => {
    setDraft((prev) => ({
      ...prev,
      floors: prev.floors.map((f) => {
        if (f.id !== floorId) return f;
        const nextCount = Math.max(0, Math.min(10, (f.proctorCount || 0) + delta));
        const nextLabels = Array.from({ length: nextCount }).map(
          (_, idx) => f.positionLabels?.[idx] || `${f.floorName} ${idx + 1}`
        );
        const nextPresets = Array.from({ length: nextCount }).map(
          (_, idx) => f.presetProctors?.[idx] || null
        );
        return {
          ...f,
          proctorCount: nextCount,
          positionLabels: nextLabels,
          presetProctors: nextPresets,
        };
      }),
    }));
  };

  const handleAddFloor = () => {
    const name = newFloorName.trim();
    if (!name) return;
    setDraft((prev) => ({
      ...prev,
      floors: [
        ...prev.floors,
        {
          id: `floor-${Date.now()}`,
          floorName: name,
          proctorCount: 1,
          positionLabels: [name],
          presetProctors: [null],
        },
      ],
    }));
    setNewFloorName('');
  };

  const handleToggleExcludedTeacher = (name: string) => {
    setDraft((prev) => {
      const exists = prev.excludedTeachers.includes(name);
      return {
        ...prev,
        excludedTeachers: exists
          ? prev.excludedTeachers.filter((t) => t !== name)
          : [...prev.excludedTeachers, name],
      };
    });
  };

  const handleAddExtraTeacher = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setDraft((prev) => ({
      ...prev,
      extraTeachers: prev.extraTeachers.includes(trimmed)
        ? prev.extraTeachers
        : [...prev.extraTeachers, trimmed],
      excludedTeachers: prev.excludedTeachers.filter((t) => t !== trimmed),
    }));
    setNewExtraTeacher('');
  };

  const handleToggleDailyAbsent = (date: string, name: string) => {
    setDraft((prev) => {
      const list = prev.dailyAbsentTeachers?.[date] || [];
      const exists = list.includes(name);
      return {
        ...prev,
        dailyAbsentTeachers: {
          ...(prev.dailyAbsentTeachers || {}),
          [date]: exists ? list.filter((t) => t !== name) : [...list, name],
        },
      };
    });
  };

  const handleApplySave = () => {
    if (!draft.examName.trim()) {
      alert('고사 명칭을 입력해주세요.');
      return;
    }
    if (draft.daySchedules.length === 0) {
      alert('최소 1일 이상의 평일 시험 일자가 필요합니다.');
      return;
    }

    // 응시 학년(targetGrades) 변경 시 도면의 해당 학년 교실 useAsExamRoom 동기화
    const prevSet = new Set(config.targetGrades || []);
    const nextSet = new Set(draft.targetGrades || []);
    const addedGrades = draft.targetGrades.filter((g) => !prevSet.has(g));
    const removedGrades = (config.targetGrades || []).filter((g) => !nextSet.has(g));

    let nextDraft = draft;
    if (addedGrades.length > 0 || removedGrades.length > 0) {
      const syncFloors = (floors: FloorHallConfig[]): FloorHallConfig[] =>
        floors.map((f) => ({
          ...f,
          slots: (f.slots || []).map((s) => {
            if (s.kind !== 'exam_room' || !s.grade) return s;
            if (addedGrades.includes(s.grade)) return { ...s, useAsExamRoom: true };
            if (removedGrades.includes(s.grade)) {
              return { ...s, useAsExamRoom: false, hallPinIndex: null };
            }
            return s;
          }),
        }));

      const nextDaily: Record<string, FloorHallConfig[]> = {};
      Object.entries(draft.dailyFloorLayouts || {}).forEach(([d, fl]) => {
        nextDaily[d] = syncFloors(fl);
      });
      nextDraft = {
        ...draft,
        floors: syncFloors(draft.floors || []),
        dailyFloorLayouts: nextDaily,
      };
    }

    onSaveConfig(nextDraft);
    onOpenChange(false);
  };

  const renderSubjectCellEditor = (
    date: string,
    period: number,
    grade: number,
    deptName?: string
  ) => {
    const s = getSlotSubjectSetting(date, period, grade, draft, deptName);
    const isPickerOpen =
      authorPickerTarget?.date === date &&
      authorPickerTarget?.period === period &&
      authorPickerTarget?.grade === grade &&
      authorPickerTarget?.deptName === deptName;

    return (
      <div className="space-y-1.5">
        {deptName && (
          <div className="text-[10.5px] font-extrabold text-blue-700">{deptName}</div>
        )}
        <div className="flex items-center gap-1">
          {(
            [
              { key: 'exam', label: '시험' },
              { key: 'self_study', label: '자율학습' },
              { key: 'none', label: '없음' },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => updateSlotSubject(date, period, grade, { mode: m.key }, deptName)}
              className={cn(
                'px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-colors',
                s.mode === m.key
                  ? m.key === 'exam'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : m.key === 'self_study'
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-slate-600 text-white border-slate-600'
                  : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {s.mode === 'exam' && (
          <>
            <Input
              value={s.subjectName}
              onChange={(e) =>
                updateSlotSubject(date, period, grade, { subjectName: e.target.value }, deptName)
              }
              placeholder="과목명 (예: 국어, 전기이론)"
              className="h-7 text-xs rounded-lg"
            />
            <div className="flex flex-wrap items-center gap-1">
              {s.authorTeachers.map((t) => (
                <Badge
                  key={t}
                  variant="secondary"
                  className="text-[10px] px-1.5 py-0 bg-violet-50 text-violet-800 border-violet-200 cursor-pointer hover:bg-violet-100"
                  onClick={() =>
                    updateSlotSubject(
                      date,
                      period,
                      grade,
                      { authorTeachers: s.authorTeachers.filter((x) => x !== t) },
                      deptName
                    )
                  }
                >
                  출제:{t} ×
                </Badge>
              ))}
              <button
                type="button"
                onClick={() => {
                  setAuthorSearch('');
                  setAuthorPickerTarget(
                    isPickerOpen ? null : { date, period, grade, deptName }
                  );
                }}
                className="text-[10.5px] text-violet-700 font-bold hover:underline"
              >
                + 출제자 지정
              </button>
            </div>

            {isPickerOpen && (
              <div className="p-2 rounded-xl border border-violet-200 bg-violet-50/40 space-y-1.5">
                <Input
                  value={authorSearch}
                  onChange={(e) => setAuthorSearch(e.target.value)}
                  placeholder="출제 교사 검색..."
                  className="h-7 text-[11px] bg-white rounded-lg"
                />
                <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1">
                  {allPoolCandidates
                    .filter((n) => !authorSearch.trim() || n.includes(authorSearch.trim()))
                    .map((name) => {
                      const picked = s.authorTeachers.includes(name);
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() =>
                            updateSlotSubject(
                              date,
                              period,
                              grade,
                              {
                                authorTeachers: picked
                                  ? s.authorTeachers.filter((x) => x !== name)
                                  : [...s.authorTeachers, name],
                              },
                              deptName
                            )
                          }
                          className={cn(
                            'px-2 py-0.5 rounded-md text-[10.5px] font-bold border',
                            picked
                              ? 'bg-violet-600 text-white border-violet-600'
                              : 'bg-white text-slate-700 border-slate-200'
                          )}
                        >
                          {name}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl">
        <DialogHeader className="px-5 pt-5 pb-3 border-b bg-slate-50/70">
          <DialogTitle className="text-base sm:text-lg font-black text-slate-900">
            시험감독 시정 · 시험실 배치도 · 복도 · 교사풀 설정
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            층별 시험실 배치, 2명 초과 복도감독 사전 지정, 학과별 시험/자율학습 분기를 코드 수정 없이 직접 설정합니다.
          </DialogDescription>

          {/* 3-탭 스위처 (도면 편집은 메인 화면에서 직접 수행) */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-200/70 p-1 rounded-xl mt-2">
            {[
              { key: 'schedule' as const, label: '① 시정 · 학과별 과목', icon: CalendarDays },
              { key: 'rules' as const, label: '② 복도 · 인원 · 규칙', icon: Building2 },
              { key: 'pool' as const, label: `③ 교사 풀 (${allPoolCandidates.length}명) · 부재`, icon: Users },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={cn(
                    'py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer',
                    active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* ========================================================== */}
          {/* TAB 1: 시정 · 과목 · 학과별 분기 · 출제자                  */}
          {/* ========================================================== */}
          {tab === 'schedule' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50">
                <div className="sm:col-span-4 space-y-1">
                  <Label className="text-[11px] font-bold text-slate-600">고사 명칭</Label>
                  <Input
                    value={draft.examName}
                    onChange={(e) => setDraft({ ...draft, examName: e.target.value })}
                    className="h-8.5 text-xs bg-white rounded-xl"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <Label className="text-[11px] font-bold text-slate-600">시작일</Label>
                  <Input
                    type="date"
                    value={draft.startDate}
                    onChange={(e) => syncDatesFromRange(e.target.value, draft.endDate)}
                    className="h-8.5 text-xs bg-white rounded-xl"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <Label className="text-[11px] font-bold text-slate-600">종료일 (주말 제외)</Label>
                  <Input
                    type="date"
                    value={draft.endDate}
                    min={draft.startDate}
                    onChange={(e) => syncDatesFromRange(draft.startDate, e.target.value)}
                    className="h-8.5 text-xs bg-white rounded-xl"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <Label className="text-[11px] font-bold text-slate-600">대상 학년</Label>
                  <div className="flex gap-1 h-8.5 items-center">
                    {[1, 2, 3].map((g) => {
                      const active = draft.targetGrades.includes(g);
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => {
                            setDraft((prev) => {
                              const next = active
                                ? prev.targetGrades.filter((x) => x !== g)
                                : [...prev.targetGrades, g].sort((a, b) => a - b);
                              return { ...prev, targetGrades: next.length > 0 ? next : [g] };
                            });
                          }}
                          className={cn(
                            'flex-1 h-8 rounded-lg text-xs font-bold border transition-colors',
                            active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-600 border-slate-200'
                          )}
                        >
                          {g}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 전 일자 교시 시간 일괄 설정 */}
              <div className="p-3 rounded-2xl border border-blue-200/80 bg-blue-50/40 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-blue-600" />
                      교시별 시간 일괄 설정
                    </h4>
                    <p className="text-[10.5px] text-slate-500">
                      기본 교시 시간을 입력하고 일괄 적용하면 모든 시험일에 한 번에 반영됩니다. (특정 날만 다르면 아래 표에서 개별 수정)
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      setDraft((prev) =>
                        applyDefaultPeriodTimesToDays(prev, prev.defaultPeriodTimes || {})
                      )
                    }
                    className="h-7 px-2.5 rounded-lg text-[11px] font-bold bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    전 일자 일괄 적용
                  </Button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[...(activeDaySchedule?.activePeriods || [])]
                    .sort((a, b) => a - b)
                    .map((p) => (
                      <div key={p} className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-xl border border-slate-200">
                        <span className="text-[11px] font-extrabold text-slate-700 whitespace-nowrap">
                          {p}교시
                        </span>
                        <Input
                          value={
                            draft.defaultPeriodTimes?.[p] ??
                            draft.daySchedules[0]?.periodTimes?.[p] ??
                            ''
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              defaultPeriodTimes: {
                                ...(prev.defaultPeriodTimes || {}),
                                [p]: val,
                              },
                            }));
                          }}
                          placeholder="08:50~09:40"
                          className="h-6.5 text-[11px] border-0 px-1 focus-visible:ring-0"
                        />
                      </div>
                    ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-slate-600 mr-1">일자 선택:</span>
                {draft.daySchedules.map((d, idx) => {
                  const dow = getDayOfWeekFromDate(d.date);
                  const isSel = activeDaySchedule?.date === d.date;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      onClick={() => {
                        setSelectedDate(d.date);
                        setAuthorPickerTarget(null);
                      }}
                      className={cn(
                        'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all',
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

              {activeDaySchedule && (
                <div className="space-y-3 p-3.5 rounded-2xl border border-slate-200/80 bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-700">운영 교시:</span>
                      {[1, 2, 3, 4, 5, 6, 7].map((p) => {
                        const active = activeDaySchedule.activePeriods.includes(p);
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => handleToggleDayPeriod(activeDaySchedule.date, p)}
                            className={cn(
                              'px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors',
                              active
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                            )}
                          >
                            {p}교시
                          </button>
                        );
                      })}
                    </div>

                    {allDepartments.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-700">대상 학과:</span>
                        <Select value={selectedDept} onValueChange={setSelectedDept}>
                          <SelectTrigger className="h-8 w-44 text-xs font-bold bg-slate-50 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__common__" className="text-xs font-bold">
                              전 학과 공통 (모두 적용)
                            </SelectItem>
                            {allDepartments.map((dept) => {
                              const hasCustom = activeDaySchedule.activePeriods.some((p) =>
                                draft.targetGrades.some((g) =>
                                  Boolean(
                                    draft.slotSubjects?.[
                                      `${activeDaySchedule.date}_${p}_${g}_${dept}`
                                    ]
                                  )
                                )
                              );
                              return (
                                <SelectItem key={dept} value={dept} className="text-xs">
                                  {dept} {hasCustom ? '★' : ''}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b text-slate-600 font-bold">
                          <th className="w-28 px-2.5 py-2 text-left">교시 / 시간</th>
                          {draft.targetGrades.map((g) => (
                            <th key={g} className="px-2.5 py-2 text-left min-w-[220px]">
                              <div className="flex items-center justify-between gap-2">
                                <span>
                                  {g}학년{' '}
                                  {selectedDept !== '__common__' ? (
                                    <span className="text-indigo-700 font-extrabold">
                                      ({selectedDept})
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 font-medium text-[11px]">
                                      (공통)
                                    </span>
                                  )}
                                </span>
                              </div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeDaySchedule.activePeriods.map((period) => (
                          <tr key={period} className="align-top">
                            <td className="px-2.5 py-2.5 space-y-1">
                              <div className="font-extrabold text-slate-800">{period}교시</div>
                              <div className="relative">
                                <Clock className="h-3 w-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                                <Input
                                  value={activeDaySchedule.periodTimes?.[period] || ''}
                                  onChange={(e) =>
                                    handleChangePeriodTime(
                                      activeDaySchedule.date,
                                      period,
                                      e.target.value
                                    )
                                  }
                                  placeholder="09:00~09:50"
                                  className="h-7 pl-6 text-[11px] rounded-lg"
                                />
                              </div>
                            </td>
                            {draft.targetGrades.map((grade) => {
                              const depts = getDepartmentsForGrade(timetableData, draft, grade);
                              const deptArg =
                                selectedDept === '__common__' ? undefined : selectedDept;
                              const deptMissing =
                                Boolean(deptArg) && !depts.includes(deptArg as string);
                              return (
                                <td key={grade} className="px-2.5 py-2.5 space-y-2">
                                  {deptMissing ? (
                                    <div className="text-[11px] text-slate-400 py-2">
                                      해당 학년 학과 없음
                                    </div>
                                  ) : (
                                    renderSubjectCellEditor(
                                      activeDaySchedule.date,
                                      period,
                                      grade,
                                      deptArg
                                    )
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}


          {/* ========================================================== */}
          {/* TAB 3: 복도감독(2명 초과·사전지정) · 인원 · 제한 규칙       */}
          {/* ========================================================== */}
          {tab === 'rules' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5">
                  <h3 className="text-xs font-extrabold text-slate-800">교실 감독 인원 (기본)</h3>
                  <div className="space-y-2">
                    <div>
                      <Label className="text-[11px] text-slate-600 block mb-1">일반 시험 교시</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {([1, 2] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setDraft({ ...draft, proctorsPerRoom: cnt })}
                            className={cn(
                              'py-2 rounded-xl text-xs font-bold border transition-colors',
                              draft.proctorsPerRoom === cnt
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-200'
                            )}
                          >
                            {cnt === 1 ? '정감독 1명' : '정·부감독 2명'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <Label className="text-[11px] text-slate-600 block mb-1">자율학습 교시</Label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([0, 1, 2] as const).map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setDraft({ ...draft, selfStudyProctorsPerRoom: cnt })}
                            className={cn(
                              'py-1.5 rounded-xl text-xs font-bold border transition-colors',
                              draft.selfStudyProctorsPerRoom === cnt
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-white text-slate-700 border-slate-200'
                            )}
                          >
                            {cnt === 0 ? '감독 없음' : cnt === 1 ? '1명' : '2명'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <Label className="text-xs text-slate-700">자율학습 교시 복도감독 배치</Label>
                      <Switch
                        checked={draft.selfStudyAssignHall}
                        onCheckedChange={(v) => setDraft({ ...draft, selfStudyAssignHall: v })}
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl border border-slate-200/80 space-y-3">
                  <h3 className="text-xs font-extrabold text-slate-800">배정 제한 규칙 (매뉴얼)</h3>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-slate-700">연속 교시 감독 금지</div>
                      <div className="text-[10.5px] text-slate-400">직전/직후 교시 연속 배정 방지</div>
                    </div>
                    <Switch
                      checked={draft.avoidConsecutive}
                      onCheckedChange={(v) => setDraft({ ...draft, avoidConsecutive: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-slate-700">본인 담임 반 배제</div>
                      <div className="text-[10.5px] text-slate-400">끄면 담임 학반에도 감독 배정 가능</div>
                    </div>
                    <Switch
                      checked={draft.avoidHomeroom}
                      onCheckedChange={(v) => setDraft({ ...draft, avoidHomeroom: v })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-slate-700">1일 최대 감독 교시 수</Label>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[null, 1, 2, 3, 4].map((lim) => (
                        <button
                          key={String(lim)}
                          type="button"
                          onClick={() => setDraft({ ...draft, maxProctoringPerDay: lim })}
                          className={cn(
                            'py-1.5 rounded-xl text-xs font-bold border',
                            draft.maxProctoringPerDay === lim
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200'
                          )}
                        >
                          {lim === null ? '무제한' : `${lim}교시`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* 층별 복도감독 사전 고정 (위치는 도면 편집 '+ 복도' 핀과 일원화) */}
              <div className="p-3.5 rounded-2xl border border-slate-200/80 space-y-3">
                <div>
                  <h3 className="text-xs font-extrabold text-slate-800">
                    층별 복도감독 사전 고정 (도면 &apos;+ 복도&apos; 핀 연동)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    복도감독 위치·인원 추가/삭제는 메인 화면 <strong>도면 편집 → + 복도</strong>에서 설정하며, 여기서는 꽂힌 핀에 고정 교사를 미리 지정할 수 있습니다. (미지정 시 자동 배정)
                  </p>
                </div>

                <div className="space-y-2">
                  {draft.floors.map((floor) => (
                    <div
                      key={floor.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-slate-800">
                            {floor.floorName}
                          </span>
                          <Badge variant="outline" className="text-[10.5px] bg-white">
                            복도감독 {floor.proctorCount || 0}명
                          </Badge>
                        </div>
                        {(floor.proctorCount || 0) === 0 && (
                          <span className="text-[11px] text-slate-400">
                            도면 편집에서 &apos;+ 복도&apos;를 눌러 위치를 추가하세요.
                          </span>
                        )}
                      </div>

                      {floor.proctorCount > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                          {Array.from({ length: floor.proctorCount }).map((_, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-1.5 bg-white p-1.5 rounded-lg border border-slate-200/80"
                            >
                              <Input
                                value={floor.positionLabels?.[idx] ?? `${floor.floorName} ${idx + 1}`}
                                onChange={(e) =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    floors: prev.floors.map((f) => {
                                      if (f.id !== floor.id) return f;
                                      const nextLabels = Array.from({ length: f.proctorCount }).map(
                                        (__, i) =>
                                          i === idx
                                            ? e.target.value
                                            : f.positionLabels?.[i] || `${f.floorName} ${i + 1}`
                                      );
                                      return { ...f, positionLabels: nextLabels };
                                    }),
                                  }))
                                }
                                placeholder={`위치 ${idx + 1}`}
                                className="h-7 text-[11px] rounded-md flex-1"
                              />
                              <Select
                                value={floor.presetProctors?.[idx] || '__auto__'}
                                onValueChange={(val) =>
                                  setDraft((prev) => {
                                    const updatePresets = (fl: FloorHallConfig[]) =>
                                      fl.map((f) => {
                                        if (f.id !== floor.id) return f;
                                        const nextPresets = Array.from({
                                          length: f.proctorCount,
                                        }).map((__, i) =>
                                          i === idx
                                            ? val === '__auto__'
                                              ? null
                                              : val
                                            : f.presetProctors?.[i] || null
                                        );
                                        return { ...f, presetProctors: nextPresets };
                                      });
                                    const nextDaily: Record<string, FloorHallConfig[]> = {};
                                    Object.entries(prev.dailyFloorLayouts || {}).forEach(
                                      ([d, fl]) => {
                                        nextDaily[d] = updatePresets(fl);
                                      }
                                    );
                                    return {
                                      ...prev,
                                      floors: updatePresets(prev.floors),
                                      dailyFloorLayouts: nextDaily,
                                    };
                                  })
                                }
                              >
                                <SelectTrigger className="h-7 w-24 text-[11px] rounded-md">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="max-h-56">
                                  <SelectItem value="__auto__" className="text-xs">
                                    자동 배정
                                  </SelectItem>
                                  {allPoolCandidates.map((t) => (
                                    <SelectItem key={t} value={t} className="text-xs">
                                      {t}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================== */}
          {/* TAB 4: 교사 풀 · 일자별 수동 부재                          */}
          {/* ========================================================== */}
          {tab === 'pool' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-slate-800">
                      감독 참여 교사 선택 (체크 = 참여)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      시간표 교사 전체가 기본 로드됩니다. 교감·시간강사·파견 등 제외할 교사는 체크를 해제하세요.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDraft((prev) => ({ ...prev, excludedTeachers: [] }))}
                      className="h-7 text-[11px] rounded-lg"
                    >
                      전체 포함
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          excludedTeachers: Array.from(
                            new Set([...prev.excludedTeachers, ...Array.from(hourlyInstructors)])
                          ),
                        }))
                      }
                      className="h-7 text-[11px] rounded-lg"
                    >
                      시간강사 제외
                    </Button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={poolSearch}
                    onChange={(e) => setPoolSearch(e.target.value)}
                    placeholder="교사 이름 검색..."
                    className="h-8 pl-8 text-xs rounded-xl"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1">
                  {allTimetableTeachers
                    .filter((n) => !poolSearch.trim() || n.includes(poolSearch.trim()))
                    .map((name) => {
                      const included = !draft.excludedTeachers.includes(name);
                      const isHourly = hourlyInstructors.has(name);
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => handleToggleExcludedTeacher(name)}
                          className={cn(
                            'flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-bold border text-left transition-colors',
                            included
                              ? 'bg-emerald-50/70 border-emerald-300 text-emerald-900'
                              : 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                          )}
                        >
                          <span className="truncate">
                            {name}
                            {isHourly ? ' (강사)' : ''}
                          </span>
                          {included && <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <UserPlus className="h-3.5 w-3.5 text-blue-600" />
                    시간표 외 교사 직접 추가 (보건·상담·비교과 등)
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={newExtraTeacher}
                      onChange={(e) => setNewExtraTeacher(e.target.value)}
                      placeholder="교사 성명 입력"
                      className="h-8 w-36 text-xs rounded-xl"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddExtraTeacher(newExtraTeacher);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleAddExtraTeacher(newExtraTeacher)}
                      className="h-8 rounded-xl text-xs font-bold"
                    >
                      추가
                    </Button>
                  </div>
                </div>

                {draft.extraTeachers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {draft.extraTeachers.map((name) => {
                      const isSubOnly = (draft.subOnlyTeachers || []).includes(name);
                      return (
                        <div
                          key={name}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-xs font-bold text-blue-900"
                        >
                          <span>{name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => {
                                const list = prev.subOnlyTeachers || [];
                                return {
                                  ...prev,
                                  subOnlyTeachers: isSubOnly
                                    ? list.filter((t) => t !== name)
                                    : [...list, name],
                                };
                              })
                            }
                            className={cn(
                              'px-1.5 py-0.2 rounded-full text-[10px] font-extrabold border cursor-pointer',
                              isSubOnly
                                ? 'bg-teal-600 text-white border-teal-600'
                                : 'bg-white text-slate-500 border-slate-300 hover:bg-teal-50'
                            )}
                            title="정감독·복도감독을 빼고 부감독·자율학습 감독만 배정"
                          >
                            {isSubOnly ? '정감독제외' : '전체역할'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                extraTeachers: prev.extraTeachers.filter((t) => t !== name),
                                subOnlyTeachers: (prev.subOnlyTeachers || []).filter(
                                  (t) => t !== name
                                ),
                              }))
                            }
                            className="text-blue-500 hover:text-rose-600 cursor-pointer"
                            title="제거"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {unaddedStaffNames.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-slate-100">
                    <span className="text-[10.5px] font-bold text-slate-500">
                      시스템 등록 교직원 중 시간표 미포함 인원 (클릭 시 추가 — 위에서 정감독제외 전환 가능):
                    </span>
                    <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                      {unaddedStaffNames.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => handleAddExtraTeacher(n)}
                          className="text-[11px] px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-medium"
                        >
                          + {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl border border-amber-200/80 bg-amber-50/30 space-y-2.5">
                <div>
                  <h3 className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                    <UserMinus className="h-3.5 w-3.5 text-amber-600" />
                    일자별 수동 출장 · 연가 제외 (결보강 미등록 부재)
                  </h3>
                  <p className="text-[11px] text-amber-800/80">
                    결보강 시스템에 등록된 출장·결강은 자동 제외되며, 등록되지 않은 출장·연가는 여기서 날짜별로 체크해 제외할 수 있습니다.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {draft.daySchedules.map((d) => {
                    const dow = getDayOfWeekFromDate(d.date);
                    const count = (draft.dailyAbsentTeachers?.[d.date] || []).length;
                    const active = absentDate === d.date;
                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => setAbsentDate(d.date)}
                        className={cn(
                          'px-2.5 py-1 rounded-xl text-xs font-bold border',
                          active
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-700 border-amber-200'
                        )}
                      >
                        {d.date.slice(5)}({dow}) {count > 0 ? `(${count}명 제외)` : ''}
                      </button>
                    );
                  })}
                </div>

                {absentDate && (
                  <>
                    <Input
                      value={absentSearch}
                      onChange={(e) => setAbsentSearch(e.target.value)}
                      placeholder="해당일 제외할 교사 검색..."
                      className="h-8 text-xs bg-white rounded-xl"
                    />
                    <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5">
                      {allPoolCandidates
                        .filter((n) => !absentSearch.trim() || n.includes(absentSearch.trim()))
                        .map((name) => {
                          const isAbsent = (draft.dailyAbsentTeachers?.[absentDate] || []).includes(
                            name
                          );
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => handleToggleDailyAbsent(absentDate, name)}
                              className={cn(
                                'px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors',
                                isAbsent
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50'
                              )}
                            >
                              {isAbsent ? `✕ ${name} (부재)` : name}
                            </button>
                          );
                        })}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="px-5 py-3 border-t bg-slate-50/70">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="rounded-xl text-xs font-bold"
          >
            취소
          </Button>
          <Button type="button" onClick={handleApplySave} className="rounded-xl text-xs font-bold">
            설정 적용
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
