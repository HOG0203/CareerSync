'use client';

import * as React from 'react';
import { Lock, Unlock, Plus, Minus, X, ArrowLeftRight, GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import type {
  ExamProctorConfig,
  FloorHallConfig,
  HallProctorAssignment,
  RoomProctorAssignment,
} from '@/lib/exam-proctor/types';
import {
  formatRoomDisplayParts,
  getSlotSubjectSetting,
  isSlotActiveExamRoom,
} from '@/lib/exam-proctor/scheduler';

const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

interface BuildingFloorPlanViewProps {
  date: string;
  period: number;
  config: ExamProctorConfig;
  floors: FloorHallConfig[];
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
  highlightedTeacher?: string | null;
  readOnly?: boolean;
  // WYSIWYG 도면 편집 모드 props
  isEditingLayout?: boolean;
  isSwapMode?: boolean;
  swapSourceClassCode?: string | null;
  onMoveSlot?: (
    fromFloorId: string,
    fromSlotId: string,
    toFloorId: string,
    toSlotId?: string
  ) => void;
  onSwapRoomClick?: (classCode: string) => void;
  onToggleHallPin?: (floorId: string, slotId: string) => void;
  onChangeSlotSpan?: (floorId: string, slotId: string, delta: -1 | 1) => void;
  onToggleRoomCountOverride?: (floorId: string, slotId: string) => void;
  onDeleteSlot?: (floorId: string, slotId: string) => void;
  onToggleUseAsExamRoom?: (floorId: string, slotId: string) => void;
  onSwapSlotClass?: (floorId: string, slotId: string, targetClassCode: string) => void;
  onChangeDirectionLabel?: (side: 'left' | 'right', value: string) => void;
  onUpdateFacilityLabel?: (floorId: string, slotId: string, label: string) => void;
  // 배정 모드 콜백
  onPickRoomProctor?: (params: {
    role: 'room-main' | 'room-sub';
    classCode: string;
    currentTeacher: string | null;
  }) => void;
  onPickHallProctor?: (params: {
    floorId: string;
    floorName: string;
    positionLabel: string;
    slotIndex: number;
    currentTeacher: string | null;
  }) => void;
  onToggleRoomLock?: (classCode: string) => void;
  onToggleRoomNoExam?: (classCode: string, grade: number, deptName?: string) => void;
}

export function BuildingFloorPlanView({
  date,
  period,
  config,
  floors,
  roomAssignments,
  hallAssignments,
  highlightedTeacher,
  readOnly = false,
  isEditingLayout = false,
  isSwapMode = false,
  swapSourceClassCode = null,
  onMoveSlot,
  onSwapRoomClick,
  onToggleHallPin,
  onChangeSlotSpan,
  onToggleRoomCountOverride,
  onDeleteSlot,
  onToggleUseAsExamRoom,
  onSwapSlotClass,
  onChangeDirectionLabel,
  onUpdateFacilityLabel,
  onPickRoomProctor,
  onPickHallProctor,
  onToggleRoomLock,
  onToggleRoomNoExam,
}: BuildingFloorPlanViewProps) {
  const [dragInfo, setDragInfo] = React.useState<{
    floorId: string;
    slotId: string;
  } | null>(null);
  const [dragOverSlotId, setDragOverSlotId] = React.useState<string | null>(null);

  const maxCols = React.useMemo(() => {
    const counts = floors.map((f) =>
      (f.slots || []).reduce((acc, s) => acc + Math.max(1, s.span || 1), 0)
    );
    return Math.max(1, ...counts);
  }, [floors]);

  // 섬유2-1과 자동차1-1 사이 층간 계단 X위치(%) 계산
  const centerStairPct = React.useMemo(() => {
    for (const f of floors) {
      const slots = f.slots || [];
      const totalSpan = slots.reduce((acc, s) => acc + Math.max(1, s.span || 1), 0);
      if (totalSpan <= 0) continue;
      let acc = 0;
      for (let i = 0; i < slots.length - 1; i++) {
        const curSpan = Math.max(1, slots[i].span || 1);
        acc += curSpan;
        const curCode = slots[i].classCode || '';
        const nextCode = slots[i + 1].classCode || '';
        if (curCode.includes('섬21') && nextCode.includes('차11')) {
          return (acc / totalSpan) * 100;
        }
        if (
          curCode.includes('섬21') &&
          slots[i + 1].facilityLabel === '계단' &&
          (slots[i + 2]?.classCode || '').includes('차11')
        ) {
          const stairSpan = Math.max(1, slots[i + 1].span || 1);
          return ((acc + stairSpan / 2) / totalSpan) * 100;
        }
      }
    }
    return null;
  }, [floors]);

  // 드롭다운 맞교환용 전체 학반 목록 (현재 도면의 모든 교실 슬롯 기준)
  const allExamRoomOptions = React.useMemo(() => {
    const seen = new Set<string>();
    const list: { classCode: string; label: string; grade: number }[] = [];
    floors.forEach((f) => {
      (f.slots || []).forEach((s) => {
        if (s.kind === 'exam_room' && s.classCode && !seen.has(s.classCode)) {
          seen.add(s.classCode);
          list.push({
            classCode: s.classCode,
            label: formatRoomDisplayParts(s.classCode, s.deptName).fullLabel,
            grade: s.grade || 0,
          });
        }
      });
    });
    return list.sort(
      (a, b) => a.grade - b.grade || a.label.localeCompare(b.label, 'ko')
    );
  }, [floors]);

  // 실제로 도면에 꽂혀 있는 핀만 아래층→위층, 좌→우 순으로 ①, ②, ③... 번호 부여
  const pinNumberMap = React.useMemo(() => {
    const map = new Map<string, number>();
    let seq = 0;
    [...floors].reverse().forEach((f) => {
      const count = f.proctorCount || 0;
      const pinnedOrder: number[] = [];
      (f.slots || []).forEach((s) => {
        if (
          s.hallPinIndex !== null &&
          s.hallPinIndex !== undefined &&
          s.hallPinIndex < count &&
          !pinnedOrder.includes(s.hallPinIndex)
        ) {
          pinnedOrder.push(s.hallPinIndex);
        }
      });
      pinnedOrder.forEach((idx) => {
        seq += 1;
        map.set(`${f.id}_${idx}`, seq);
      });
      // 혹시 핀이 안 꽂힌 잔여 복도감독이 있으면 그 뒤에 번호 부여
      for (let idx = 0; idx < count; idx++) {
        if (!pinnedOrder.includes(idx)) {
          seq += 1;
          map.set(`${f.id}_${idx}`, seq);
        }
      }
    });
    return map;
  }, [floors]);

  return (
    <div
      className={cn(
        'bg-white rounded-2xl border shadow-2xs p-3 sm:p-4 overflow-x-auto transition-colors',
        isEditingLayout ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200/80'
      )}
    >
      <div className="min-w-[1220px] space-y-3">
        {/* 상단 좌/우 방향 안내 */}
        <div className="flex items-center justify-between text-xs font-extrabold text-slate-600 pl-20 sm:pl-24 pr-1 gap-4">
          {isEditingLayout ? (
            <>
              <input
                type="text"
                value={config.leftDirectionLabel || ''}
                onChange={(e) => onChangeDirectionLabel?.('left', e.target.value)}
                placeholder="← 음악실 방향"
                className="px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold w-44"
              />
              <input
                type="text"
                value={config.rightDirectionLabel || ''}
                onChange={(e) => onChangeDirectionLabel?.('right', e.target.value)}
                placeholder="축구장 방향 →"
                className="px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-bold text-right w-44"
              />
            </>
          ) : (
            <>
              <span>{config.leftDirectionLabel || '← 음악실 방향'}</span>
              <span>{config.rightDirectionLabel || '축구장 방향 →'}</span>
            </>
          )}
        </div>

        {/* 층별 가로 도면 */}
        <div className="space-y-2">
          {floors.map((floor, floorIdx) => {
            const slots = floor.slots || [];
            const hall = hallAssignments.find(
              (h) => h.date === date && h.period === period && h.floorId === floor.id
            );
            const hallCount = floor.proctorCount || 0;
            const pinnedIndices = new Set(
              slots
                .map((s) => s.hallPinIndex)
                .filter((v): v is number => v !== null && v !== undefined && v < hallCount)
            );

            const showPinRow = isEditingLayout || (pinnedIndices.size > 0 && hallCount > 0);

            return (
              <div
                key={floor.id}
                className="space-y-1"
                onDragOver={(e) => {
                  if (isEditingLayout && dragInfo) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!isEditingLayout || !dragInfo) return;
                  e.preventDefault();
                  if (dragInfo.floorId !== floor.id) {
                    onMoveSlot?.(dragInfo.floorId, dragInfo.slotId, floor.id);
                  }
                  setDragInfo(null);
                  setDragOverSlotId(null);
                }}
              >
                <div className="flex items-stretch gap-2.5">
                  {/* 좌측 층 라벨 */}
                  <div className="w-16 sm:w-20 shrink-0 flex flex-col">
                    {showPinRow && <div className="h-9 shrink-0" />}
                    <div className="flex-1 rounded-xl bg-[#11243E] text-white font-black text-base sm:text-lg flex items-center justify-center shadow-2xs min-h-[108px] whitespace-nowrap">
                      {floor.floorName}
                    </div>
                  </div>

                  {/* 우측 가로 슬롯 그리드 */}
                  <div
                    className="flex-1 grid gap-1.5 items-stretch"
                    style={{
                      gridTemplateColumns: `repeat(${maxCols}, minmax(62px, 1fr))`,
                    }}
                  >
                    {slots.map((slot) => {
                      const span = Math.max(1, slot.span || 1);
                      const hasPin =
                        slot.hallPinIndex !== null &&
                        slot.hallPinIndex !== undefined &&
                        slot.hallPinIndex < hallCount;
                      const pinIdx = hasPin ? (slot.hallPinIndex as number) : -1;
                      const pinNum = hasPin ? pinNumberMap.get(`${floor.id}_${pinIdx}`) || pinIdx + 1 : 0;
                      const pinCircle = CIRCLED_NUMBERS[pinNum - 1] || `${pinNum}`;
                      const hallName = hasPin ? hall?.proctors[pinIdx] || floor.presetProctors?.[pinIdx] || null : null;
                      const hallLabel = hasPin
                        ? floor.positionLabels?.[pinIdx] || `${floor.floorName} ${pinIdx + 1}`
                        : '';
                      const isHallHi = Boolean(
                        highlightedTeacher && hallName?.includes(highlightedTeacher)
                      );

                      const isDragging = dragInfo?.slotId === slot.id;
                      const isDragOver = dragOverSlotId === slot.id && dragInfo?.slotId !== slot.id;

                      const isActiveExamRoom = isSlotActiveExamRoom(slot);

                      // 비시험실(계단, 교무실, 미응시 학년 교실, 비활성 특별실 등)
                      if (!isActiveExamRoom) {
                        const inactiveParts =
                          slot.kind === 'exam_room' && slot.classCode
                            ? formatRoomDisplayParts(slot.classCode, slot.deptName)
                            : null;
                        return (
                          <div
                            key={slot.id}
                            draggable={isEditingLayout && !isSwapMode}
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDragInfo({ floorId: floor.id, slotId: slot.id });
                            }}
                            onDragOver={(e) => {
                              if (!isEditingLayout || !dragInfo) return;
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverSlotId(slot.id);
                            }}
                            onDrop={(e) => {
                              if (!isEditingLayout || !dragInfo) return;
                              e.preventDefault();
                              e.stopPropagation();
                              onMoveSlot?.(dragInfo.floorId, dragInfo.slotId, floor.id, slot.id);
                              setDragInfo(null);
                              setDragOverSlotId(null);
                            }}
                            onDragEnd={() => {
                              setDragInfo(null);
                              setDragOverSlotId(null);
                            }}
                            style={{ gridColumn: `span ${span} / span ${span}` }}
                            className={cn(
                              'flex flex-col transition-all',
                              isDragging && 'opacity-40',
                              isDragOver && 'ring-2 ring-blue-500 rounded-xl'
                            )}
                          >
                            {showPinRow && <div className="h-9 shrink-0" />}
                            <div
                              className={cn(
                                'flex-1 rounded-xl border border-slate-200 bg-slate-100/90 flex flex-col items-center justify-center text-center px-1.5 py-1.5 text-[11px] font-semibold text-slate-500 min-h-[108px] relative gap-1',
                                isEditingLayout && !isSwapMode && 'cursor-grab active:cursor-grabbing border-dashed border-slate-400'
                              )}
                            >
                              {isEditingLayout ? (
                                <>
                                  <div className="w-full flex items-center justify-between gap-0.5">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleUseAsExamRoom?.(floor.id, slot.id);
                                      }}
                                      className="px-1.5 py-0.5 rounded text-[9px] font-extrabold border bg-white text-slate-500 border-slate-300 hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                      title="클릭하여 시험실로 활성화"
                                    >
                                      OFF
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onDeleteSlot?.(floor.id, slot.id)}
                                      className="text-slate-400 hover:text-rose-600"
                                      title="슬롯 삭제"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                  {inactiveParts && slot.classCode ? (
                                    <select
                                      value={slot.classCode}
                                      onMouseDown={(e) => e.stopPropagation()}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => {
                                        e.stopPropagation();
                                        onSwapSlotClass?.(floor.id, slot.id, e.target.value);
                                      }}
                                      aria-label="학반 선택 (맞교환)"
                                      className="w-full text-center bg-white rounded-md px-0.5 py-1 text-[11px] font-extrabold text-slate-700 border border-slate-300 cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500"
                                      title="다른 학반을 선택하면 두 교실의 위치가 맞교환됩니다"
                                    >
                                      {allExamRoomOptions.map((opt) => (
                                        <option key={opt.classCode} value={opt.classCode}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      value={slot.facilityLabel || ''}
                                      onChange={(e) =>
                                        onUpdateFacilityLabel?.(floor.id, slot.id, e.target.value)
                                      }
                                      className="w-full text-center bg-white/80 rounded px-1 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200"
                                    />
                                  )}
                                  <div className="flex items-center gap-1 bg-white rounded-md border border-slate-200 px-1 py-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onChangeSlotSpan?.(floor.id, slot.id, -1)}
                                      className="p-0.5 hover:text-slate-900"
                                      title="너비 줄이기"
                                    >
                                      <Minus className="h-2.5 w-2.5" />
                                    </button>
                                    <span className="text-[10px] font-bold text-slate-700 whitespace-nowrap">
                                      {span}칸
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onChangeSlotSpan?.(floor.id, slot.id, 1)}
                                      className="p-0.5 hover:text-slate-900"
                                      title="너비 늘리기"
                                    >
                                      <Plus className="h-2.5 w-2.5" />
                                    </button>
                                  </div>
                                </>
                              ) : inactiveParts ? (
                                <div className="leading-tight opacity-75">
                                  {inactiveParts.deptShort && (
                                    <div className="text-[10px] font-bold text-slate-400">
                                      {inactiveParts.deptShort}
                                    </div>
                                  )}
                                  <div className="text-sm font-extrabold text-slate-500">
                                    {inactiveParts.gradeClass}
                                  </div>
                                </div>
                              ) : (
                                <span>{slot.facilityLabel || '시설'}</span>
                              )}
                            </div>
                          </div>
                        );
                      }

                      // 시험실 카드 (활성화된 교실 또는 별도시험실)
                      const classCode = slot.classCode || slot.facilityLabel || slot.id;
                      const parts = slot.classCode
                        ? formatRoomDisplayParts(classCode, slot.deptName)
                        : {
                            deptShort: '',
                            gradeClass: slot.facilityLabel || '별도시험실',
                            fullLabel: slot.facilityLabel || '별도시험실',
                          };
                      const assign = roomAssignments.find(
                        (a) =>
                          a.date === date && a.period === period && a.classCode === classCode
                      );
                      const grade = slot.grade ?? 0;
                      const setting = getSlotSubjectSetting(
                        date,
                        period,
                        grade,
                        config,
                        slot.deptName
                      );
                      const effectiveMode = assign?.mode ?? setting.mode;
                      const isNoExam =
                        effectiveMode === 'none' || setting.noExamClasses.includes(classCode);
                      const rawNeedCount =
                        slot.proctorCountOverride ??
                        (effectiveMode === 'self_study'
                          ? config.selfStudyProctorsPerRoom
                          : config.proctorsPerRoom);
                      const needCount =
                        effectiveMode === 'self_study' && config.selfStudyProctorsPerRoom === 0
                          ? 0
                          : rawNeedCount;

                      const gradeStyle =
                        grade === 1
                          ? 'bg-emerald-50/75 border-emerald-200'
                          : grade === 2
                            ? 'bg-indigo-50/70 border-indigo-200'
                            : grade === 3
                              ? 'bg-violet-50/70 border-violet-200'
                              : 'bg-slate-50 border-slate-300';

                      const isSwapSelected = isSwapMode && swapSourceClassCode === classCode;

                      return (
                        <div
                          key={slot.id}
                          draggable={isEditingLayout && !isSwapMode}
                          onDragStart={(e) => {
                            e.stopPropagation();
                            setDragInfo({ floorId: floor.id, slotId: slot.id });
                          }}
                          onDragOver={(e) => {
                            if (!isEditingLayout || !dragInfo) return;
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverSlotId(slot.id);
                          }}
                          onDrop={(e) => {
                            if (!isEditingLayout || !dragInfo) return;
                            e.preventDefault();
                            e.stopPropagation();
                            onMoveSlot?.(dragInfo.floorId, dragInfo.slotId, floor.id, slot.id);
                            setDragInfo(null);
                            setDragOverSlotId(null);
                          }}
                          onDragEnd={() => {
                            setDragInfo(null);
                            setDragOverSlotId(null);
                          }}
                          style={{ gridColumn: `span ${span} / span ${span}` }}
                          className={cn(
                            'flex flex-col transition-all',
                            isDragging && 'opacity-40',
                            isDragOver && 'ring-2 ring-blue-500 rounded-xl'
                          )}
                        >
                          {/* 복도감독 핀 영역 */}
                          {showPinRow && (
                            <div className="h-9 shrink-0 flex flex-col items-center justify-end">
                              {hasPin ? (
                                <>
                                  <div className="inline-flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      disabled={readOnly}
                                      onClick={() => {
                                        if (isEditingLayout) {
                                          onPickHallProctor?.({
                                            floorId: floor.id,
                                            floorName: floor.floorName,
                                            positionLabel: hallLabel,
                                            slotIndex: pinIdx,
                                            currentTeacher: hallName,
                                          });
                                        } else {
                                          onPickHallProctor?.({
                                            floorId: floor.id,
                                            floorName: floor.floorName,
                                            positionLabel: hallLabel,
                                            slotIndex: pinIdx,
                                            currentTeacher: hallName,
                                          });
                                        }
                                      }}
                                      className={cn(
                                        'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold border shadow-2xs transition-all max-w-full',
                                        !readOnly && 'cursor-pointer',
                                        hallName
                                          ? isHallHi
                                            ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300'
                                            : 'bg-rose-800 text-white border-rose-900 hover:bg-rose-700'
                                          : 'bg-rose-50 text-rose-700 border-rose-300 border-dashed'
                                      )}
                                      title={`${hallLabel} 복도감독`}
                                    >
                                      <span>{pinCircle}</span>
                                      <span className="truncate">
                                        {hallName || (isEditingLayout ? '복도' : '미배정')}
                                      </span>
                                    </button>
                                    {isEditingLayout && (
                                      <button
                                        type="button"
                                        onClick={() => onToggleHallPin?.(floor.id, slot.id)}
                                        className="w-4 h-4 rounded-full bg-slate-200 hover:bg-rose-600 hover:text-white text-slate-600 flex items-center justify-center text-[9px]"
                                        title="복도감독 핀 제거"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </div>
                                  <div className="w-0.5 h-1.5 bg-rose-800" />
                                </>
                              ) : (
                                isEditingLayout && (
                                  <button
                                    type="button"
                                    onClick={() => onToggleHallPin?.(floor.id, slot.id)}
                                    className="mb-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border border-dashed border-slate-300 text-slate-400 hover:border-rose-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer whitespace-nowrap"
                                    title="이 위치에 복도감독 추가"
                                  >
                                    + 복도
                                  </button>
                                )
                              )}
                            </div>
                          )}

                          {/* 시험실 본체 */}
                          <div
                            onClick={() => {
                              if (isEditingLayout && isSwapMode) {
                                onSwapRoomClick?.(classCode);
                              }
                            }}
                            className={cn(
                              'flex-1 rounded-xl border p-1.5 flex flex-col justify-between gap-1 min-h-[108px] relative transition-all',
                              isNoExam && !isEditingLayout
                                ? 'bg-slate-50 border-slate-200 opacity-65'
                                : gradeStyle,
                              isEditingLayout && !isSwapMode && 'cursor-grab active:cursor-grabbing',
                              isEditingLayout && isSwapMode && 'cursor-pointer hover:ring-2 hover:ring-blue-400',
                              isSwapSelected && 'ring-2 ring-blue-600 bg-blue-100/70'
                            )}
                          >
                            {/* 편집 모드 상단 도구 / 배정 모드 잠금 */}
                            {isEditingLayout ? (
                              <div className="flex items-center justify-between gap-0.5">
                                <div className="flex items-center gap-0.5">
                                  {isSwapMode ? (
                                    <ArrowLeftRight className="h-3 w-3 text-blue-600 shrink-0" />
                                  ) : (
                                    <GripVertical className="h-3 w-3 text-slate-400 shrink-0" />
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleUseAsExamRoom?.(floor.id, slot.id);
                                    }}
                                    className="px-1.5 py-0.2 rounded text-[9px] font-extrabold border bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 cursor-pointer whitespace-nowrap shrink-0"
                                    title="클릭하여 시험실에서 제외"
                                  >
                                    ON
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteSlot?.(floor.id, slot.id);
                                  }}
                                  className="text-slate-400 hover:text-rose-600 shrink-0"
                                  title="도면에서 빼기"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ) : (
                              !readOnly &&
                              assign &&
                              !isNoExam && (
                                <button
                                  type="button"
                                  onClick={() => onToggleRoomLock?.(classCode)}
                                  className="absolute top-1 right-1 text-slate-400 hover:text-slate-700 print:hidden"
                                  title={assign.locked ? '잠금 해제' : '잠금'}
                                >
                                  {assign.locked ? (
                                    <Lock className="h-2.5 w-2.5 text-blue-600" />
                                  ) : (
                                    <Unlock className="h-2.5 w-2.5 opacity-40 hover:opacity-100" />
                                  )}
                                </button>
                              )
                            )}

                            {/* 응시 학반 (도면 편집 시 드롭다운 맞교환 지원) */}
                            {isEditingLayout && slot.kind === 'exam_room' && slot.classCode ? (
                              <div className="px-0.5 pt-0.5">
                                <select
                                  value={slot.classCode}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    onSwapSlotClass?.(floor.id, slot.id, e.target.value);
                                  }}
                                  aria-label="학반 선택 (맞교환)"
                                  className="w-full text-center bg-white/95 rounded-md px-0.5 py-1 text-[11px] font-extrabold text-[#11243E] border border-slate-300 cursor-pointer focus:outline-none focus:ring-1 focus:ring-blue-500"
                                  title="다른 학반을 선택하면 두 교실의 위치가 맞교환됩니다"
                                >
                                  {allExamRoomOptions.map((opt) => (
                                    <option key={opt.classCode} value={opt.classCode}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : (
                              <div className="text-center leading-tight pt-0.5">
                                {parts.deptShort && (
                                  <div className="text-[10.5px] font-bold text-[#11243E]">
                                    {parts.deptShort}
                                  </div>
                                )}
                                <div className="text-sm font-black text-[#11243E] tracking-tight">
                                  {parts.gradeClass}
                                </div>
                              </div>
                            )}

                            {/* 편집 모드 하단: 감독 인원 수 */}
                            {isEditingLayout && (
                              <div className="flex justify-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleRoomCountOverride?.(floor.id, slot.id);
                                  }}
                                  className={cn(
                                    'px-2 py-0.5 rounded-md text-[10px] font-extrabold border whitespace-nowrap shrink-0 cursor-pointer',
                                    slot.proctorCountOverride
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                                  )}
                                  title="클릭하여 방별 감독 인원 변경 (기본/1인/2인)"
                                >
                                  {slot.proctorCountOverride
                                    ? `${slot.proctorCountOverride}인`
                                    : `${config.proctorsPerRoom}인`}
                                </button>
                              </div>
                            )}

                            {/* 배정 모드: 과목 + 정/부감독 이름 */}
                            {!isEditingLayout && (
                              <>
                                <div className="text-center">
                                  {isNoExam ? (
                                    <button
                                      type="button"
                                      disabled={readOnly || !onToggleRoomNoExam || setting.mode === 'none'}
                                      onClick={() => onToggleRoomNoExam?.(classCode, grade, slot.deptName)}
                                      className={cn(
                                        'text-[9.5px] text-slate-400 font-bold',
                                        !readOnly && onToggleRoomNoExam && setting.mode !== 'none' && 'hover:text-slate-700 cursor-pointer underline decoration-dotted'
                                      )}
                                      title={
                                        !readOnly && onToggleRoomNoExam && setting.mode !== 'none'
                                          ? '클릭하여 응시로 전환'
                                          : undefined
                                      }
                                    >
                                      미응시
                                    </button>
                                  ) : effectiveMode === 'self_study' ? (
                                    <span className="inline-block px-1 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                      자율학습
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={readOnly || !onToggleRoomNoExam}
                                      onClick={() => onToggleRoomNoExam?.(classCode, grade, slot.deptName)}
                                      className={cn(
                                        'inline-block px-1 py-0.2 rounded bg-white/80 text-slate-600 text-[9px] font-bold truncate max-w-full',
                                        !readOnly && onToggleRoomNoExam && 'hover:bg-rose-50 hover:text-rose-700 cursor-pointer'
                                      )}
                                      title={
                                        !readOnly && onToggleRoomNoExam
                                          ? '클릭하여 이 교시만 미응시로 예외 처리'
                                          : undefined
                                      }
                                    >
                                      {setting.subjectName || assign?.subjectName || '시험'}
                                    </button>
                                  )}
                                </div>

                                {!isNoExam && needCount > 0 && assign && (
                                  <div className="space-y-0.5">
                                    <button
                                      type="button"
                                      disabled={readOnly}
                                      onClick={() =>
                                        onPickRoomProctor?.({
                                          role: 'room-main',
                                          classCode,
                                          currentTeacher: assign.mainProctor,
                                        })
                                      }
                                      className={cn(
                                        'w-full px-1 py-0.5 rounded text-[10.5px] font-extrabold border flex items-center justify-between transition-all',
                                        !readOnly && 'cursor-pointer',
                                        assign.mainProctor
                                          ? highlightedTeacher &&
                                            assign.mainProctor.includes(highlightedTeacher)
                                            ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300'
                                            : 'bg-white text-slate-900 border-slate-200/90 hover:border-blue-400'
                                          : 'bg-rose-50 text-rose-600 border-rose-200 border-dashed'
                                      )}
                                    >
                                      <span className="text-[8.5px] opacity-60">정</span>
                                      <span className="truncate">
                                        {assign.mainProctor || '미배정'}
                                      </span>
                                    </button>

                                    {needCount >= 2 && (
                                      <button
                                        type="button"
                                        disabled={readOnly}
                                        onClick={() =>
                                          onPickRoomProctor?.({
                                            role: 'room-sub',
                                            classCode,
                                            currentTeacher: assign.subProctor || null,
                                          })
                                        }
                                        className={cn(
                                          'w-full px-1 py-0.5 rounded text-[10px] font-bold border flex items-center justify-between transition-all',
                                          !readOnly && 'cursor-pointer',
                                          assign.subProctor
                                            ? highlightedTeacher &&
                                              assign.subProctor.includes(highlightedTeacher)
                                              ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300'
                                              : 'bg-white/80 text-slate-700 border-slate-200/80 hover:border-blue-400'
                                            : 'bg-rose-50 text-rose-600 border-rose-200 border-dashed'
                                        )}
                                      >
                                        <span className="text-[8.5px] opacity-60">부</span>
                                        <span className="truncate">
                                          {assign.subProctor || '미배정'}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 층간 중앙 계단 표시 (4층↔3층, 3층↔2층 사이 섬유2-1/자동차1-1 경계) */}
                {floorIdx < floors.length - 1 && centerStairPct !== null && (
                  <div className="flex items-center gap-2.5 pt-1">
                    <div className="w-16 sm:w-20 shrink-0" />
                    <div className="flex-1 relative h-5 flex items-center">
                      <div className="w-full border-t border-dashed border-slate-200" />
                      <div
                        style={{ left: `${centerStairPct}%` }}
                        className="absolute -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-[10px] font-extrabold text-slate-600 shadow-2xs whitespace-nowrap"
                      >
                        ↕ 계단
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
