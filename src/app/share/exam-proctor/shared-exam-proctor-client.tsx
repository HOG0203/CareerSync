'use client';

import * as React from 'react';
import {
  ClipboardList,
  Search,
  CalendarDays,
  UserCheck,
  AlertCircle,
  LayoutGrid,
  Table as TableIcon,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { DailyProctorSharePayload, ExamProctorConfig, FloorHallConfig } from '@/lib/exam-proctor/types';
import { formatRoomDisplayParts } from '@/lib/exam-proctor/scheduler';
import { BuildingFloorPlanView } from '@/components/exam-proctor/building-floor-plan-view';

export function SharedExamProctorClient({
  payload,
}: {
  payload: DailyProctorSharePayload;
}) {
  const [teacherQuery, setTeacherQuery] = React.useState('');
  const [viewMode, setViewMode] = React.useState<'floorplan' | 'table'>('floorplan');

  const periods = React.useMemo(
    () =>
      payload.daySchedule?.activePeriods
        ? [...payload.daySchedule.activePeriods].sort((a, b) => a - b)
        : [],
    [payload.daySchedule]
  );

  const [selectedPeriod, setSelectedPeriod] = React.useState<number>(() => periods[0] || 1);

  React.useEffect(() => {
    if (periods.length > 0 && !periods.includes(selectedPeriod)) {
      setSelectedPeriod(periods[0]);
    }
  }, [periods, selectedPeriod]);

  const floors = React.useMemo<FloorHallConfig[]>(() => {
    if (payload.floors && payload.floors.length > 0) return payload.floors;
    const map = new Map<string, string>();
    payload.hallAssignments.forEach((h) => map.set(h.floorId, h.floorName));
    return Array.from(map.entries()).map(([id, floorName]) => ({
      id,
      floorName,
      proctorCount: 1,
    }));
  }, [payload.floors, payload.hallAssignments]);

  const rooms = React.useMemo(() => {
    if (payload.roomLayouts && payload.roomLayouts.length > 0) {
      return payload.roomLayouts;
    }
    const map = new Map<string, { classCode: string; grade: number; floorId: string; physicalRoom?: string }>();
    payload.roomAssignments.forEach((r) =>
      map.set(r.classCode, {
        classCode: r.classCode,
        grade: r.grade,
        floorId: r.floorId || floors[0]?.id || '',
        physicalRoom: r.physicalRoom,
      })
    );
    return Array.from(map.values()).map((x) => ({
      id: `room-${x.classCode}`,
      ...x,
    }));
  }, [payload.roomLayouts, payload.roomAssignments, floors]);

  const trimmedQuery = teacherQuery.trim();

  const mySchedule = React.useMemo(() => {
    if (!trimmedQuery) return [];
    const items: { period: number; time: string; role: string; location: string; badgeColor: string }[] = [];

    periods.forEach((period) => {
      const time = payload.daySchedule?.periodTimes?.[period] || '';

      const authorMatches = (payload.authorWaitingByPeriod[period] || []).filter((a) =>
        a.teachers.some((t) => t.includes(trimmedQuery))
      );
      authorMatches.forEach((a) => {
        items.push({
          period,
          time,
          role: '출제 대기',
          location: a.subjectName,
          badgeColor: 'bg-violet-100 text-violet-800 border-violet-200',
        });
      });

      payload.hallAssignments
        .filter(
          (h) => h.period === period && h.proctors.some((p) => p && p.includes(trimmedQuery))
        )
        .forEach((h) => {
          const floorCfg = floors.find((f) => f.id === h.floorId);
          const matchedPositions = h.proctors
            .map((p, idx) =>
              p && p.includes(trimmedQuery)
                ? floorCfg?.positionLabels?.[idx] || h.floorName
                : null
            )
            .filter(Boolean);
          items.push({
            period,
            time,
            role: '복도감독',
            location: matchedPositions.join(', ') || h.floorName,
            badgeColor: 'bg-amber-100 text-amber-900 border-amber-200',
          });
        });

      payload.roomAssignments
        .filter(
          (r) =>
            r.period === period &&
            r.mode !== 'none' &&
            ((r.mainProctor && r.mainProctor.includes(trimmedQuery)) ||
              (r.subProctor && r.subProctor.includes(trimmedQuery)))
        )
        .forEach((r) => {
          const isMain = Boolean(r.mainProctor && r.mainProctor.includes(trimmedQuery));
          const displayCode = formatRoomDisplayParts(r.classCode, r.deptName).fullLabel;
          const displayPhys = formatRoomDisplayParts(r.physicalRoom, r.deptName).fullLabel;
          const roomLabel =
            r.physicalRoom && r.physicalRoom !== r.classCode
              ? `${displayCode} (실제: ${displayPhys})`
              : displayCode;
          items.push({
            period,
            time,
            role: isMain ? '정감독' : '부감독',
            location: `${roomLabel} · ${r.mode === 'self_study' ? '자율학습' : r.subjectName || '시험'}`,
            badgeColor: 'bg-blue-100 text-blue-800 border-blue-200',
          });
        });
    });

    return items;
  }, [trimmedQuery, periods, payload, floors]);

  return (
    <div className="space-y-4">
      {/* 상단 공유 헤더 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
            <ClipboardList className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                오늘의 시험감독 시간표
              </h1>
              <span className="text-[11px] bg-blue-600 text-white px-2.5 py-0.5 rounded-full font-black">
                {payload.date} ({payload.dayOfWeek})
              </span>
              {payload.examName && (
                <Badge variant="outline" className="bg-white font-bold text-xs">
                  {payload.examName}
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              보안 및 혼선 방지를 위해 오늘 날짜에 해당하는 감독 일정만 공개됩니다.
            </p>
          </div>
        </div>

        {payload.isPublished && (
          <div className="flex items-center rounded-xl border border-slate-200 p-0.5 bg-slate-100 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setViewMode('floorplan')}
              className={cn(
                'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all',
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
                'px-2.5 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition-all',
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800'
              )}
            >
              <TableIcon className="h-3.5 w-3.5" /> 전체 표
            </button>
          </div>
        )}
      </div>

      {!payload.isPublished ? (
        <Card className="rounded-2xl border-slate-200/80 bg-white shadow-2xs">
          <CardContent className="py-16 text-center space-y-2">
            <CalendarDays className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              오늘({payload.date}) 예정되어 있거나 공개된 시험감독 일정이 없습니다.
            </p>
            <p className="text-xs text-slate-400">
              미리 작성된 다른 날짜의 시험감독 시간표는 해당일 당일에 자동으로 열립니다.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 내 이름 빠른 검색 */}
          <Card className="rounded-2xl border-blue-200/70 bg-gradient-to-r from-blue-50/50 to-white shadow-2xs">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-blue-600" />
                  <span className="text-xs sm:text-sm font-extrabold text-slate-800">
                    내 오늘 감독 일정 빠르게 찾기
                  </span>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={teacherQuery}
                    onChange={(e) => setTeacherQuery(e.target.value)}
                    placeholder="선생님 성함 입력..."
                    className="h-9 pl-8 text-xs bg-white rounded-xl"
                  />
                </div>
              </div>

              {trimmedQuery && (
                mySchedule.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs text-slate-500 bg-white rounded-xl p-3 border border-slate-200/70">
                    <AlertCircle className="h-4 w-4 text-slate-400 shrink-0" />
                    <span>
                      <strong>{trimmedQuery}</strong> 선생님은 오늘 배정된 감독·출제대기 일정이 없습니다.
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {mySchedule.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-white border border-blue-200/80 shadow-2xs flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-xs font-black text-slate-900">
                            {item.period}교시{' '}
                            {item.time && (
                              <span className="text-[10.5px] font-medium text-slate-400">
                                ({item.time})
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-700 mt-0.5">
                            {item.location}
                          </div>
                        </div>
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[10.5px] font-extrabold border shrink-0',
                            item.badgeColor
                          )}
                        >
                          {item.role}
                        </span>
                      </div>
                    ))}
                  </div>
                )
              )}
            </CardContent>
          </Card>

          {viewMode === 'floorplan' ? (
            /* 당일 시험실 배치도 뷰 */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200/80 shadow-2xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {periods.map((p) => {
                    const time = payload.daySchedule?.periodTimes?.[p];
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setSelectedPeriod(p)}
                        className={cn(
                          'px-3 py-1.5 rounded-xl text-xs font-bold border transition-all',
                          selectedPeriod === p
                            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {p}교시{time ? ` (${time})` : ''}
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const authors = (payload.authorWaitingByPeriod[selectedPeriod] || []).flatMap(
                    (a) => a.teachers
                  );
                  return (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-bold text-violet-900">📝 출제 대기:</span>
                      {authors.length > 0 ? (
                        authors.map((a) => (
                          <span
                            key={a}
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-100 text-violet-800',
                              trimmedQuery &&
                                a.includes(trimmedQuery) &&
                                'ring-2 ring-blue-600 bg-blue-600 text-white'
                            )}
                          >
                            {a}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400 text-[11px]">없음</span>
                      )}
                    </div>
                  );
                })()}
              </div>

              <BuildingFloorPlanView
                date={payload.date}
                period={selectedPeriod}
                config={
                  {
                    examId: 'shared',
                    examName: payload.examName || '',
                    startDate: payload.date,
                    endDate: payload.date,
                    targetGrades: [1, 2, 3],
                    daySchedules: payload.daySchedule ? [payload.daySchedule] : [],
                    proctorsPerRoom: payload.roomAssignments.some((r) => r.subProctor !== undefined)
                      ? 2
                      : 1,
                    selfStudyProctorsPerRoom: 1,
                    selfStudyAssignHall: false,
                    leftDirectionLabel: payload.leftDirectionLabel,
                    rightDirectionLabel: payload.rightDirectionLabel,
                    floors,
                    avoidHomeroom: false,
                    avoidConsecutive: false,
                    maxProctoringPerDay: null,
                    excludedTeachers: [],
                    extraTeachers: [],
                    dailyAbsentTeachers: {},
                    slotAbsentTeachers: {},
                    slotSubjects: {},
                  } as ExamProctorConfig
                }
                floors={floors}
                roomAssignments={payload.roomAssignments}
                hallAssignments={payload.hallAssignments}
                highlightedTeacher={trimmedQuery || null}
                readOnly={true}
              />
            </div>
          ) : (
            /* 당일 전체 총괄표 */
            <Card className="rounded-2xl border-slate-200/80 shadow-2xs overflow-hidden bg-white">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs text-center">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                      <th className="px-2.5 py-2.5 border-r border-slate-200 w-24">교시</th>
                      <th className="px-2.5 py-2.5 border-r border-slate-200 min-w-[95px] bg-violet-50/40 text-violet-900">
                        출제 대기
                      </th>
                      {floors
                        .filter((f) => f.proctorCount > 0)
                        .map((f) => (
                          <th
                            key={f.id}
                            className="px-2.5 py-2.5 border-r border-slate-200 min-w-[95px] bg-amber-50/40 text-amber-900"
                          >
                            {f.floorName} 복도
                          </th>
                        ))}
                      {rooms.map((r) => (
                        <th
                          key={r.classCode}
                          className="px-2.5 py-2.5 border-r last:border-r-0 border-slate-200 min-w-[85px]"
                        >
                          {r.classCode}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {periods.map((period) => {
                      const authors = (payload.authorWaitingByPeriod[period] || []).flatMap(
                        (a) => a.teachers
                      );
                      const uniqueAuthors = Array.from(new Set(authors));
                      const time = payload.daySchedule?.periodTimes?.[period] || '';

                      return (
                        <tr key={period} className="align-middle">
                          <td className="px-2 py-2.5 border-r border-slate-200 font-bold text-slate-800">
                            <div>{period}교시</div>
                            {time && (
                              <div className="text-[10px] font-normal text-slate-400">{time}</div>
                            )}
                          </td>

                          <td className="px-2 py-2.5 border-r border-slate-200 bg-violet-50/20">
                            {uniqueAuthors.length > 0 ? (
                              <div className="flex flex-wrap justify-center gap-1">
                                {uniqueAuthors.map((t) => (
                                  <span
                                    key={t}
                                    className={cn(
                                      'px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 font-bold text-[10.5px]',
                                      trimmedQuery &&
                                        t.includes(trimmedQuery) &&
                                        'bg-blue-600 text-white ring-2 ring-blue-300'
                                    )}
                                  >
                                    {t}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>

                          {floors
                            .filter((f) => f.proctorCount > 0)
                            .map((f) => {
                              const hall = payload.hallAssignments.find(
                                (h) => h.period === period && h.floorId === f.id
                              );
                              return (
                                <td
                                  key={f.id}
                                  className="px-2 py-2.5 border-r border-slate-200 bg-amber-50/15"
                                >
                                  {hall && hall.proctors.length > 0 ? (
                                    <div className="flex flex-col gap-1 items-center">
                                      {hall.proctors.map((p, idx) => (
                                        <span
                                          key={idx}
                                          className={cn(
                                            'px-2 py-0.5 rounded-md font-bold text-[11px] bg-white border border-amber-200 text-amber-900',
                                            trimmedQuery &&
                                              p.includes(trimmedQuery) &&
                                              'bg-blue-600 text-white border-blue-600'
                                          )}
                                        >
                                          {p || '-'}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">-</span>
                                  )}
                                </td>
                              );
                            })}

                          {rooms.map((r) => {
                            const room = payload.roomAssignments.find(
                              (a) => a.period === period && a.classCode === r.classCode
                            );
                            if (!room || room.mode === 'none') {
                              return (
                                <td
                                  key={r.classCode}
                                  className="px-2 py-2.5 border-r last:border-r-0 border-slate-200 bg-slate-50/60 text-slate-400 text-[10.5px]"
                                >
                                  미응시
                                </td>
                              );
                            }
                            return (
                              <td
                                key={r.classCode}
                                className={cn(
                                  'px-2 py-2 border-r last:border-r-0 border-slate-200',
                                  room.mode === 'self_study' && 'bg-amber-50/30'
                                )}
                              >
                                <div className="text-[9.5px] text-slate-400 mb-0.5">
                                  {room.mode === 'self_study'
                                    ? '자율학습'
                                    : room.subjectName || '시험'}
                                </div>
                                <div className="flex flex-col gap-0.5 items-center">
                                  <span
                                    className={cn(
                                      'px-1.5 py-0.5 rounded font-bold text-[11px] text-slate-800',
                                      trimmedQuery &&
                                        room.mainProctor?.includes(trimmedQuery) &&
                                        'bg-blue-600 text-white'
                                    )}
                                  >
                                    {room.mainProctor || '-'}
                                  </span>
                                  {room.subProctor && (
                                    <span
                                      className={cn(
                                        'px-1.5 py-0.5 rounded font-semibold text-[10.5px] text-slate-500',
                                        trimmedQuery &&
                                          room.subProctor.includes(trimmedQuery) &&
                                          'bg-blue-600 text-white'
                                      )}
                                    >
                                      {room.subProctor}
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
          )}
        </>
      )}
    </div>
  );
}
