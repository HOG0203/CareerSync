// ==============================================================================
// src/lib/exam-proctor/scheduler.ts
// 시험감독 자동 균등 배정 엔진, 건물 도면 기본값 생성, 학반 포맷팅 및 스마트 교체 추천
// ==============================================================================

import type { ParsedTimetableResult, TeacherTimetableSummary } from '@/lib/timetable/parser';
import { parseClassCode } from '@/lib/timetable/constants';
import type { AcademicCalendarConfig, ExamPeriod } from '@/lib/substitute/event-types';
import type { SubstituteApplication } from '@/lib/substitute/types';
import { getSpecialDaySchedule, isWeekendDate } from '@/lib/substitute/event-helper';
import { getDayOfWeekFromDate } from '@/lib/substitute/validator';
import {
  BuildingFloorSlot,
  ExamProctorConfig,
  ExamProctorDaySchedule,
  ExamProctorPlan,
  ExamRoomLayoutItem,
  FloorHallConfig,
  HallProctorAssignment,
  ProctorCandidateInfo,
  ProctorSlotMode,
  RoomProctorAssignment,
  TeacherProctorStats,
} from './types';

function extractGradeFromClassCode(classCode?: string): number {
  if (!classCode) return 0;
  const m = classCode.match(/\d/);
  if (!m) return 0;
  const g = parseInt(m[0], 10);
  return g >= 1 && g <= 3 ? g : 0;
}

const SHORT_DEPT_MAP: Record<string, string> = {
  기: '기계',
  차: '자동차',
  공: '공간',
  축: '건축',
  건: '건설',
  전: '전기',
  화: '화학',
  섬: '섬유',
  도: '도제',
};

export function normalizeClassKey(classCode?: string): string {
  if (!classCode) return '';
  const clean = classCode.trim();
  if (!clean) return '';
  const parsed = parseClassCode(clean);
  if (parsed.grade > 0 && parsed.classNum > 0 && parsed.deptKey) {
    return `${parsed.deptKey}_${parsed.grade}_${parsed.classNum}`;
  }
  return clean;
}

export function isSlotActiveExamRoom(slot: BuildingFloorSlot): boolean {
  if (slot.kind === 'exam_room') {
    return slot.useAsExamRoom !== false;
  }
  return slot.useAsExamRoom === true;
}

/**
 * 학반 코드('공11', '기23' 등)를 도면 표시용 파트('공간', '1-1')로 변환
 */
export function formatRoomDisplayParts(
  classCode?: string,
  deptName?: string
): { deptShort: string; gradeClass: string; fullLabel: string } {
  if (!classCode) return { deptShort: '', gradeClass: '', fullLabel: '' };
  const trimmed = classCode.trim();
  if (!trimmed) return { deptShort: '', gradeClass: '', fullLabel: '' };

  const parsed = parseClassCode(trimmed);
  if (parsed.grade > 0 && parsed.classNum > 0) {
    let deptShort = SHORT_DEPT_MAP[parsed.deptKey] || '';
    if (!deptShort && (deptName || parsed.deptName)) {
      deptShort = (deptName || parsed.deptName)
        .replace(/^(스마트|친환경|자동화|바이오|융합)+/g, '')
        .replace(/과$/, '')
        .trim();
    }
    if (!deptShort && parsed.deptKey) {
      deptShort = parsed.deptKey;
    }
    const gradeClass = `${parsed.grade}-${parsed.classNum}`;
    return {
      deptShort,
      gradeClass,
      fullLabel: deptShort ? `${deptShort} ${gradeClass}` : gradeClass,
    };
  }

  return { deptShort: '', gradeClass: trimmed, fullLabel: trimmed };
}

export function buildWeekdayDates(startDate: string, endDate: string): string[] {
  if (!startDate || !endDate) return [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [];

  const cur = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  const dates: string[] = [];

  while (cur <= end) {
    const dow = cur.getDay();
    if (dow !== 0 && dow !== 6) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      dates.push(`${y}-${m}-${d}`);
    }
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

export function buildDefaultDaySchedules(
  startDate: string,
  endDate: string,
  defaultPeriods: number[] = [1, 2, 3],
  examPeriod?: ExamPeriod
): ExamProctorDaySchedule[] {
  const dates = buildWeekdayDates(startDate, endDate);
  return dates.map((date) => {
    const daily = examPeriod?.dailySchedules?.find((d) => d.date === date);
    return {
      date,
      activePeriods: daily?.examPeriods?.length
        ? [...daily.examPeriods].sort((a, b) => a - b)
        : [...defaultPeriods].sort((a, b) => a - b),
    };
  });
}

export function buildDefaultFloors(
  timetableData?: ParsedTimetableResult,
  targetGrades: number[] = [1, 2, 3]
): FloorHallConfig[] {
  const gradeSet = new Set(targetGrades);
  const classes = timetableData?.classes || [];

  const roomSlot = (
    classCode: string,
    grade: number,
    deptName = ''
  ): BuildingFloorSlot => ({
    id: `slot-${classCode}`,
    kind: 'exam_room',
    span: 1,
    useAsExamRoom: gradeSet.has(grade),
    classCode,
    physicalRoom: classCode,
    grade,
    deptName,
    hallPinIndex: null,
  });

  const facSlot = (
    id: string,
    facilityLabel: string,
    span = 1,
    classCode?: string
  ): BuildingFloorSlot => ({
    id,
    kind: 'facility',
    span,
    useAsExamRoom: false,
    facilityLabel,
    classCode: classCode || facilityLabel,
    physicalRoom: facilityLabel,
    grade: 0,
    hallPinIndex: null,
  });

  // 2026학년도 본관교실배치도(18열)와 호환되는 시간표인지 확인
  const classCodes = new Set(classes.map((c) => c.classCode));
  const isMainBuildingTimetable =
    classes.length === 0 ||
    classCodes.has('기11') ||
    classCodes.has('공21') ||
    classCodes.has('기21');

  if (isMainBuildingTimetable) {
    const deptOf = (code: string) =>
      classes.find((c) => c.classCode === code)?.deptName || '';

    return [
      {
        id: 'floor-4',
        floorName: '4층',
        proctorCount: 0,
        positionLabels: [],
        slots: [
          roomSlot('기31', 3, deptOf('기31')),
          roomSlot('기32', 3, deptOf('기32')),
          roomSlot('기33', 3, deptOf('기33')),
          roomSlot('기34', 3, deptOf('기34')),
          facSlot('slot-f4-stair-l', '계단', 1),
          roomSlot('기35', 3, deptOf('기35')),
          roomSlot('차31', 3, deptOf('차31')),
          roomSlot('차32', 3, deptOf('차32')),
          roomSlot('섬31', 3, deptOf('섬31')),
          roomSlot('공21', 2, deptOf('공21')),
          roomSlot('공22', 2, deptOf('공22')),
          roomSlot('건31', 3, deptOf('건31')),
          roomSlot('축31', 3, deptOf('축31')),
          roomSlot('화31', 3, deptOf('화31')),
          roomSlot('화32', 3, deptOf('화32')),
          roomSlot('전31', 3, deptOf('전31')),
          roomSlot('전32', 3, deptOf('전32')),
          facSlot('slot-f4-stair-r', '계단', 1),
        ],
      },
      {
        id: 'floor-3',
        floorName: '3층',
        proctorCount: 0,
        positionLabels: [],
        slots: [
          roomSlot('기21', 2, deptOf('기21')),
          roomSlot('기22', 2, deptOf('기22')),
          roomSlot('기23', 2, deptOf('기23')),
          roomSlot('기24', 2, deptOf('기24')),
          facSlot('slot-f3-stair-l', '계단', 1),
          roomSlot('기25', 2, deptOf('기25')),
          roomSlot('차21', 2, deptOf('차21')),
          roomSlot('차22', 2, deptOf('차22')),
          roomSlot('섬21', 2, deptOf('섬21')),
          roomSlot('차11', 1, deptOf('차11')),
          roomSlot('차12', 1, deptOf('차12')),
          roomSlot('전11', 1, deptOf('전11')),
          roomSlot('전12', 1, deptOf('전12')),
          roomSlot('화21', 2, deptOf('화21')),
          roomSlot('화22', 2, deptOf('화22')),
          roomSlot('전21', 2, deptOf('전21')),
          roomSlot('전22', 2, deptOf('전22')),
          facSlot('slot-f3-stair-r', '계단', 1),
        ],
      },
      {
        id: 'floor-2',
        floorName: '2층',
        proctorCount: 0,
        positionLabels: [],
        slots: [
          roomSlot('공11', 1, deptOf('공11')),
          roomSlot('공12', 1, deptOf('공12')),
          roomSlot('화11', 1, deptOf('화11')),
          roomSlot('화12', 1, deptOf('화12')),
          facSlot('slot-f2-stair-l', '계단', 1),
          facSlot('slot-f2-special', '별도시험실', 1, '별도시험실'),
          facSlot('slot-f2-care', '관계회복실', 1),
          facSlot('slot-f2-safety', '생활안전부', 1),
          facSlot('slot-f2-office', '교무실', 3),
          roomSlot('섬11', 1, deptOf('섬11')),
          roomSlot('기11', 1, deptOf('기11')),
          roomSlot('기12', 1, deptOf('기12')),
          roomSlot('기13', 1, deptOf('기13')),
          roomSlot('기14', 1, deptOf('기14')),
          roomSlot('기15', 1, deptOf('기15')),
          facSlot('slot-f2-stair-r', '계단', 1),
        ],
      },
    ];
  }

  // 타 학교 시간표용 범용 기본 도면 자동 생성
  const g1 = classes.filter((c) => c.grade === 1);
  const g2 = classes.filter((c) => c.grade === 2);
  const g3 = classes.filter((c) => c.grade === 3);

  const f4Slots: BuildingFloorSlot[] = g3.map((c) => roomSlot(c.classCode, c.grade, c.deptName));
  const f3Slots: BuildingFloorSlot[] = g2.map((c) => roomSlot(c.classCode, c.grade, c.deptName));
  if (f3Slots.length > 4) {
    f3Slots.splice(4, 0, facSlot('slot-f3-stair-l', '계단', 1));
  }
  const f2Slots: BuildingFloorSlot[] = [
    ...g1.slice(0, 4).map((c) => roomSlot(c.classCode, c.grade, c.deptName)),
    facSlot('slot-f2-stair-l', '계단', 1),
    facSlot('slot-f2-office', '교무실', 2),
    ...g1.slice(4).map((c) => roomSlot(c.classCode, c.grade, c.deptName)),
  ];

  return [
    { id: 'floor-4', floorName: '4층', proctorCount: 0, positionLabels: [], slots: f4Slots },
    { id: 'floor-3', floorName: '3층', proctorCount: 0, positionLabels: [], slots: f3Slots },
    { id: 'floor-2', floorName: '2층', proctorCount: 0, positionLabels: [], slots: f2Slots },
  ];
}

export function buildDefaultRoomLayouts(
  timetableData: ParsedTimetableResult,
  config: Pick<ExamProctorConfig, 'targetGrades' | 'floors' | 'customRooms' | 'excludedRooms'>
): ExamRoomLayoutItem[] {
  const gradeSet = new Set(config.targetGrades || [1, 2, 3]);
  const excludedRooms = new Set(config.excludedRooms || []);
  const floors = config.floors?.length ? config.floors : buildDefaultFloors(timetableData, config.targetGrades);
  const fallbackFloorId = floors[floors.length - 1]?.id || floors[0]?.id || 'floor-2';

  const findFloorForGrade = (grade: number) => {
    if (grade === 1) return floors.find((f) => f.floorName.includes('2'))?.id || fallbackFloorId;
    if (grade === 2) return floors.find((f) => f.floorName.includes('3'))?.id || fallbackFloorId;
    return floors.find((f) => f.floorName.includes('4'))?.id || fallbackFloorId;
  };

  const items: ExamRoomLayoutItem[] = [];
  const seen = new Set<string>();

  timetableData.classes
    .filter((c) => gradeSet.has(c.grade) && !excludedRooms.has(c.classCode))
    .sort((a, b) =>
      a.grade !== b.grade
        ? a.grade - b.grade
        : a.classCode.localeCompare(b.classCode, 'ko-KR')
    )
    .forEach((c) => {
      seen.add(c.classCode);
      items.push({
        id: `room-${c.classCode}`,
        classCode: c.classCode,
        grade: c.grade,
        deptName: c.deptName || '',
        floorId: findFloorForGrade(c.grade),
        physicalRoom: c.classCode,
      });
    });

  (config.customRooms || []).forEach((room) => {
    const code = room.trim();
    if (!code || seen.has(code) || excludedRooms.has(code)) return;
    items.push({
      id: `room-${code}`,
      classCode: code,
      grade: extractGradeFromClassCode(code),
      deptName: '',
      floorId: fallbackFloorId,
      physicalRoom: code,
    });
  });

  return items;
}

/**
 * 특정 날짜에 적용되는 층별 도면 반환 (dailyFloorLayouts[date] 우선, 없으면 config.floors)
 */
export function getFloorsForDate(
  timetableData: ParsedTimetableResult,
  config: ExamProctorConfig,
  date?: string
): FloorHallConfig[] {
  const rawFloors =
    date && config.dailyFloorLayouts?.[date]?.length
      ? config.dailyFloorLayouts[date]
      : config.floors?.length
        ? config.floors
        : buildDefaultFloors(timetableData, config.targetGrades);

  // 하위 호환: slots가 아직 없는 기존 floor 설정이면 roomLayouts 또는 시간표로 보강
  const hasAnySlots = rawFloors.some((f) => f.slots && f.slots.length > 0);
  if (hasAnySlots) {
    return rawFloors;
  }

  const fallbackRooms =
    (date && config.dailyRoomLayouts?.[date]?.length
      ? config.dailyRoomLayouts[date]
      : config.roomLayouts?.length
        ? config.roomLayouts
        : buildDefaultRoomLayouts(timetableData, config)) || [];

  return rawFloors.map((floor) => ({
    ...floor,
    slots: fallbackRooms
      .filter((r) => r.floorId === floor.id)
      .map((r) => ({
        id: r.id,
        kind: 'exam_room' as const,
        span: 1,
        classCode: r.classCode,
        physicalRoom: r.physicalRoom || r.classCode,
        grade: r.grade,
        deptName: r.deptName || '',
        proctorCountOverride: r.proctorCountOverride,
      })),
  }));
}

/**
 * 도면 슬롯에서 시험실 목록 추출 (하위 호환 + 스케줄러 공용)
 */
export function getRoomLayoutsForDate(
  timetableData: ParsedTimetableResult,
  config: ExamProctorConfig,
  date?: string
): ExamRoomLayoutItem[] {
  const floors = getFloorsForDate(timetableData, config, date);
  const items: ExamRoomLayoutItem[] = [];

  floors.forEach((floor) => {
    (floor.slots || []).forEach((slot) => {
      if (!isSlotActiveExamRoom(slot)) return;
      const code = slot.classCode || slot.facilityLabel || '';
      if (!code) return;
      items.push({
        id: slot.id,
        classCode: code,
        grade: slot.grade ?? extractGradeFromClassCode(code),
        deptName: slot.deptName || '',
        floorId: floor.id,
        physicalRoom: slot.physicalRoom || code,
        proctorCountOverride: slot.proctorCountOverride,
      });
    });
  });

  return items;
}

export function buildInitialProctorConfig(params: {
  exam: ExamPeriod;
  timetableData?: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  previousPlan?: ExamProctorPlan | null;
}): ExamProctorConfig {
  const { exam, timetableData, calendarConfig, previousPlan } = params;
  const prevCfg = previousPlan?.config;

  const defaultExcluded = new Set<string>(prevCfg?.excludedTeachers || []);
  if (!prevCfg && calendarConfig?.teacherInstructorAssignments) {
    calendarConfig.teacherInstructorAssignments.forEach((a) => {
      if (a.instructorType === 'hourly' && a.instructorName) {
        defaultExcluded.add(a.instructorName);
      }
    });
  }

  const targetGrades = exam.targetGrades?.length ? [...exam.targetGrades] : [1, 2, 3];
  const floors = prevCfg?.floors?.length
    ? prevCfg.floors.map((f) => ({
        ...f,
        positionLabels: f.positionLabels ? [...f.positionLabels] : undefined,
        presetProctors: f.presetProctors ? [...f.presetProctors] : undefined,
        slots: f.slots ? f.slots.map((s) => ({ ...s })) : undefined,
      }))
    : buildDefaultFloors(timetableData, targetGrades);

  return {
    examId: exam.id,
    examName: exam.name,
    startDate: exam.startDate,
    endDate: exam.endDate,
    targetGrades,
    daySchedules: buildDefaultDaySchedules(
      exam.startDate,
      exam.endDate,
      exam.examPeriods?.length ? exam.examPeriods : [1, 2, 3],
      exam
    ),
    proctorsPerRoom: prevCfg?.proctorsPerRoom ?? 2,
    selfStudyProctorsPerRoom: prevCfg?.selfStudyProctorsPerRoom ?? 1,
    selfStudyAssignHall: prevCfg?.selfStudyAssignHall ?? false,
    leftDirectionLabel: prevCfg?.leftDirectionLabel || '← 음악실 방향',
    rightDirectionLabel: prevCfg?.rightDirectionLabel || '축구장 방향 →',
    floors,
    dailyFloorLayouts: {},
    avoidHomeroom: prevCfg?.avoidHomeroom ?? false,
    avoidConsecutive: prevCfg?.avoidConsecutive ?? true,
    maxProctoringPerDay: prevCfg?.maxProctoringPerDay ?? null,
    excludedTeachers: Array.from(defaultExcluded),
    extraTeachers: prevCfg?.extraTeachers ? [...prevCfg.extraTeachers] : [],
    customRooms: prevCfg?.customRooms ? [...prevCfg.customRooms] : [],
    excludedRooms: prevCfg?.excludedRooms ? [...prevCfg.excludedRooms] : [],
    dailyAbsentTeachers: {},
    slotAbsentTeachers: {},
    slotSubjects: {},
  };
}

export function getEffectiveProctorPool(
  timetableData: ParsedTimetableResult,
  config: ExamProctorConfig
): string[] {
  const excluded = new Set(config.excludedTeachers || []);
  const names = new Set<string>();

  timetableData.teachers.forEach((t) => {
    if (!excluded.has(t.teacherName)) {
      names.add(t.teacherName);
    }
  });
  (config.extraTeachers || []).forEach((name) => {
    const trimmed = name.trim();
    if (trimmed && !excluded.has(trimmed)) {
      names.add(trimmed);
    }
  });

  return Array.from(names).sort((a, b) => a.localeCompare(b, 'ko-KR'));
}

export function getTargetRooms(
  timetableData: ParsedTimetableResult,
  config: ExamProctorConfig,
  date?: string
): ExamRoomLayoutItem[] {
  return getRoomLayoutsForDate(timetableData, config, date);
}

const PREFERRED_DEPT_ORDER = [
  '자동화기계과',
  '친환경자동차과',
  '건설과',
  '스마트공간건축과',
  '스마트공간과',
  '스마트전기과',
  '바이오화학과',
  '스마트융합섬유과',
];

export function sortDepartments(depts: Iterable<string>): string[] {
  const rank = (name: string) => {
    const exact = PREFERRED_DEPT_ORDER.indexOf(name);
    if (exact !== -1) return exact;
    const partial = PREFERRED_DEPT_ORDER.findIndex(
      (p) => name.includes(p) || p.includes(name)
    );
    return partial !== -1 ? partial : 999;
  };
  return Array.from(new Set(depts)).sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return a.localeCompare(b, 'ko-KR');
  });
}

export function getDepartmentsForGrade(
  timetableData: ParsedTimetableResult,
  config: ExamProctorConfig,
  grade: number
): string[] {
  const rooms = getRoomLayoutsForDate(timetableData, config);
  const depts = new Set<string>();
  rooms.forEach((r) => {
    if (r.grade === grade && r.deptName) {
      depts.add(r.deptName);
    }
  });
  return sortDepartments(depts);
}

export function getTeacherAbsenceReason(
  teacherName: string,
  date: string,
  period: number,
  config: ExamProctorConfig,
  applications: SubstituteApplication[]
): string | null {
  if ((config.dailyAbsentTeachers?.[date] || []).includes(teacherName)) {
    return '수동 부재(출장·연가)';
  }
  if ((config.slotAbsentTeachers?.[`${date}_${period}`] || []).includes(teacherName)) {
    return '수동 부재(교시)';
  }

  for (const app of applications) {
    if (app.status === 'rejected') continue;
    const hasSubItemAtSlot = app.items.some(
      (it) =>
        it.type === 'substitute' &&
        (it.originalTeacher === teacherName || app.applicantTeacher === teacherName) &&
        it.sourceDate === date &&
        it.sourcePeriod === period
    );
    if (hasSubItemAtSlot) {
      return app.reason ? `결강(${app.reason})` : '결보강 출장·결강';
    }

    if (
      app.applicantTeacher === teacherName &&
      app.periodStart &&
      app.periodEnd &&
      date >= app.periodStart &&
      date <= app.periodEnd &&
      app.items.some((it) => it.type === 'substitute')
    ) {
      return app.reason ? `출장·결강(${app.reason})` : '결보강 기간 부재';
    }
  }

  return null;
}

export function getNonExamGradeClassReason(
  teacher: TeacherTimetableSummary | undefined,
  date: string,
  period: number,
  targetGrades: number[],
  calendarConfig?: AcademicCalendarConfig
): string | null {
  if (!teacher) return null;
  const dayOfWeek = getDayOfWeekFromDate(date);
  if (!dayOfWeek) return null;

  const specialDay = calendarConfig ? getSpecialDaySchedule(date, calendarConfig) : null;
  const effectiveDay = specialDay ? specialDay.targetDayOfWeek : dayOfWeek;
  const effectivePeriod = specialDay?.periodOverrides?.[period] ?? period;

  if (specialDay?.shortenedPeriods && period > specialDay.shortenedPeriods) {
    return null;
  }

  const slot = teacher.slots[`${effectiveDay}_${effectivePeriod}`];
  if (!slot || !slot.subjectName || slot.subjectName === '-' || slot.subjectName === '공강') {
    return null;
  }

  const slotGrade = slot.grade || extractGradeFromClassCode(slot.classCode);
  if (slotGrade > 0 && !targetGrades.includes(slotGrade)) {
    return `${slotGrade}학년 수업(${slot.classCode})`;
  }
  return null;
}

export function getSlotSubjectSetting(
  date: string,
  period: number,
  grade: number,
  config: ExamProctorConfig,
  deptName?: string
): { mode: ProctorSlotMode; subjectName: string; authorTeachers: string[]; noExamClasses: string[] } {
  if (deptName) {
    const deptRaw = config.slotSubjects?.[`${date}_${period}_${grade}_${deptName}`];
    if (deptRaw) {
      return {
        mode: deptRaw.mode || 'exam',
        subjectName: deptRaw.subjectName || '',
        authorTeachers: deptRaw.authorTeachers || [],
        noExamClasses: deptRaw.noExamClasses || [],
      };
    }
  }

  const raw = config.slotSubjects?.[`${date}_${period}_${grade}`];
  if (!raw) {
    return { mode: 'exam', subjectName: '', authorTeachers: [], noExamClasses: [] };
  }
  return {
    mode: raw.mode || 'exam',
    subjectName: raw.subjectName || '',
    authorTeachers: raw.authorTeachers || [],
    noExamClasses: raw.noExamClasses || [],
  };
}

export function isSlotDeptSplit(
  date: string,
  period: number,
  grade: number,
  config: ExamProctorConfig
): boolean {
  const prefix = `${date}_${period}_${grade}_`;
  return Object.keys(config.slotSubjects || {}).some((k) => k.startsWith(prefix));
}

export function toggleSlotDeptSplit(
  config: ExamProctorConfig,
  date: string,
  period: number,
  grade: number,
  depts: string[],
  enableSplit: boolean
): ExamProctorConfig {
  const nextSubjects = { ...(config.slotSubjects || {}) };
  const prefix = `${date}_${period}_${grade}_`;

  if (enableSplit) {
    const common = getSlotSubjectSetting(date, period, grade, config);
    depts.forEach((dept) => {
      const k = `${prefix}${dept}`;
      if (!nextSubjects[k]) {
        nextSubjects[k] = {
          mode: common.mode,
          subjectName: common.subjectName,
          authorTeachers: [...common.authorTeachers],
          noExamClasses: [...common.noExamClasses],
        };
      }
    });
  } else {
    // 공통으로 되돌릴 때 잔여 학과별 키를 모두 제거 (예전 학과별 과목·출제교사 잔존 방지)
    Object.keys(nextSubjects).forEach((k) => {
      if (k.startsWith(prefix)) {
        delete nextSubjects[k];
      }
    });
  }

  return {
    ...config,
    slotSubjects: nextSubjects,
  };
}

export function applyDefaultPeriodTimesToDays(
  config: ExamProctorConfig,
  defaultPeriodTimes: Record<number, string>
): ExamProctorConfig {
  return {
    ...config,
    defaultPeriodTimes: { ...defaultPeriodTimes },
    daySchedules: config.daySchedules.map((d) => {
      const nextTimes: Record<number, string> = { ...(d.periodTimes || {}) };
      d.activePeriods.forEach((p) => {
        if (defaultPeriodTimes[p] !== undefined) {
          nextTimes[p] = defaultPeriodTimes[p];
        }
      });
      return { ...d, periodTimes: nextTimes };
    }),
  };
}

export function getAllAuthorsAtSlot(
  date: string,
  period: number,
  config: ExamProctorConfig
): string[] {
  const prefix = `${date}_${period}_`;
  const authors = new Set<string>();
  Object.entries(config.slotSubjects || {}).forEach(([key, setting]) => {
    if (!key.startsWith(prefix)) return;
    if (setting.mode === 'exam') {
      (setting.authorTeachers || []).forEach((t) => authors.add(t));
    }
  });
  return Array.from(authors);
}

export function isAuthorAtSlot(
  teacherName: string,
  date: string,
  period: number,
  config: ExamProctorConfig
): boolean {
  return getAllAuthorsAtSlot(date, period, config).includes(teacherName);
}

export function computeTeacherProctorStats(
  poolTeachers: string[],
  config: ExamProctorConfig,
  roomAssignments: RoomProctorAssignment[],
  hallAssignments: HallProctorAssignment[]
): Record<string, TeacherProctorStats> {
  const statsMap: Record<string, TeacherProctorStats> = {};

  const ensure = (name: string) => {
    if (!statsMap[name]) {
      statsMap[name] = {
        teacherName: name,
        totalCount: 0,
        mainCount: 0,
        subCount: 0,
        selfStudyCount: 0,
        hallCount: 0,
        authorCount: 0,
        dailyCounts: {},
      };
    }
    return statsMap[name];
  };

  poolTeachers.forEach(ensure);

  roomAssignments.forEach((r) => {
    if (r.mode === 'none') return;
    if (r.mainProctor) {
      const st = ensure(r.mainProctor);
      st.totalCount += 1;
      if (r.mode === 'self_study') st.selfStudyCount += 1;
      else st.mainCount += 1;
      st.dailyCounts[r.date] = (st.dailyCounts[r.date] || 0) + 1;
    }
    if (r.subProctor) {
      const st = ensure(r.subProctor);
      st.totalCount += 1;
      if (r.mode === 'self_study') st.selfStudyCount += 1;
      else st.subCount += 1;
      st.dailyCounts[r.date] = (st.dailyCounts[r.date] || 0) + 1;
    }
  });

  hallAssignments.forEach((h) => {
    h.proctors.forEach((p) => {
      if (!p) return;
      const st = ensure(p);
      st.totalCount += 1;
      st.hallCount += 1;
      st.dailyCounts[h.date] = (st.dailyCounts[h.date] || 0) + 1;
    });
  });

  config.daySchedules.forEach((day) => {
    day.activePeriods.forEach((period) => {
      getAllAuthorsAtSlot(day.date, period, config).forEach((t) => {
        ensure(t).authorCount += 1;
      });
    });
  });

  return statsMap;
}

export function getTeacherSlotConflictReasons(params: {
  teacherName: string;
  date: string;
  period: number;
  classCode?: string;
  ignoreTarget?: { type: 'room-main' | 'room-sub' | 'hall'; id: string; slotIndex?: number };
  config: ExamProctorConfig;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  applications: SubstituteApplication[];
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
  statsMap: Record<string, TeacherProctorStats>;
}): string[] {
  const {
    teacherName,
    date,
    period,
    classCode,
    ignoreTarget,
    config,
    timetableData,
    calendarConfig,
    applications,
    roomAssignments,
    hallAssignments,
    statsMap,
  } = params;

  const reasons: string[] = [];

  if ((config.excludedTeachers || []).includes(teacherName)) {
    reasons.push('감독 제외 설정');
  }

  const absenceReason = getTeacherAbsenceReason(teacherName, date, period, config, applications);
  if (absenceReason) {
    reasons.push(absenceReason);
  }

  const teacherObj = timetableData.teachers.find((t) => t.teacherName === teacherName);
  const isNonExamOverridden = (config.overrideNonExamSlots?.[`${date}_${period}`] || []).includes(
    teacherName
  );
  const nonExamReason = isNonExamOverridden
    ? null
    : getNonExamGradeClassReason(
        teacherObj,
        date,
        period,
        config.targetGrades,
        calendarConfig
      );
  if (nonExamReason) {
    reasons.push(nonExamReason);
  }

  if (isAuthorAtSlot(teacherName, date, period, config)) {
    reasons.push('출제 대기');
  }

  if (
    config.avoidHomeroom &&
    classCode &&
    normalizeClassKey(teacherObj?.homeroomClass) === normalizeClassKey(classCode)
  ) {
    reasons.push(`담임반(${classCode})`);
  }

  if (ignoreTarget?.type === 'hall' && (config.hallProctorPool?.length ?? 0) > 0) {
    if (!(config.hallProctorPool || []).includes(teacherName)) {
      reasons.push('복도감독풀 미포함');
    }
  } else if ((config.subOnlyTeachers || []).includes(teacherName) && ignoreTarget?.type) {
    const allowSelfStudy = config.subOnlyAllowSelfStudy !== false;
    if (ignoreTarget.type === 'hall') {
      reasons.push('정감독 제외 설정');
    } else if (ignoreTarget.type === 'room-main') {
      const targetRoom = roomAssignments.find(
        (r) => `${r.date}_${r.period}_${r.classCode}` === ignoreTarget.id
      );
      if (!allowSelfStudy || targetRoom?.mode !== 'self_study') {
        reasons.push('정감독 제외 설정');
      }
    } else if (ignoreTarget.type === 'room-sub' && !allowSelfStudy) {
      const targetRoom = roomAssignments.find(
        (r) => `${r.date}_${r.period}_${r.classCode}` === ignoreTarget.id
      );
      if (targetRoom?.mode === 'self_study') {
        reasons.push('정감독 제외(부감독만) 설정');
      }
    }
  }

  for (const r of roomAssignments) {
    if (r.date !== date || r.period !== period || r.mode === 'none') continue;
    const mainKey = `${r.date}_${r.period}_${r.classCode}`;
    if (
      r.mainProctor === teacherName &&
      !(ignoreTarget?.type === 'room-main' && ignoreTarget.id === mainKey)
    ) {
      reasons.push(`${formatRoomDisplayParts(r.classCode, r.deptName).fullLabel} 정감독 중`);
    }
    if (
      r.subProctor === teacherName &&
      !(ignoreTarget?.type === 'room-sub' && ignoreTarget.id === mainKey)
    ) {
      reasons.push(`${formatRoomDisplayParts(r.classCode, r.deptName).fullLabel} 부감독 중`);
    }
  }

  for (const h of hallAssignments) {
    if (h.date !== date || h.period !== period) continue;
    const hallKey = `${h.date}_${h.period}_${h.floorId}`;
    const hasConflict = h.proctors.some(
      (p, idx) =>
        p === teacherName &&
        !(
          ignoreTarget?.type === 'hall' &&
          ignoreTarget.id === hallKey &&
          (ignoreTarget.slotIndex === undefined || ignoreTarget.slotIndex === idx)
        )
    );
    if (hasConflict) {
      reasons.push(`${h.floorName} 복도감독 중`);
    }
  }

  if (config.maxProctoringPerDay !== null && config.maxProctoringPerDay > 0) {
    const dayCount = statsMap[teacherName]?.dailyCounts[date] || 0;
    const isAlreadyInIgnoreTarget = Boolean(
      ignoreTarget &&
        ((ignoreTarget.type === 'room-main' &&
          roomAssignments.some(
            (r) =>
              `${r.date}_${r.period}_${r.classCode}` === ignoreTarget.id &&
              r.mainProctor === teacherName
          )) ||
          (ignoreTarget.type === 'room-sub' &&
            roomAssignments.some(
              (r) =>
                `${r.date}_${r.period}_${r.classCode}` === ignoreTarget.id &&
                r.subProctor === teacherName
            )) ||
          (ignoreTarget.type === 'hall' &&
            hallAssignments.some(
              (h) =>
                `${h.date}_${h.period}_${h.floorId}` === ignoreTarget.id &&
                h.proctors.includes(teacherName)
            )))
    );
    if (!isAlreadyInIgnoreTarget && dayCount >= config.maxProctoringPerDay) {
      reasons.push(`1일 최대(${config.maxProctoringPerDay}회) 도달`);
    }
  }

  if (config.avoidConsecutive) {
    const hasAdjacent =
      roomAssignments.some(
        (r) =>
          r.date === date &&
          Math.abs(r.period - period) === 1 &&
          (r.mainProctor === teacherName || r.subProctor === teacherName)
      ) ||
      hallAssignments.some(
        (h) =>
          h.date === date &&
          Math.abs(h.period - period) === 1 &&
          h.proctors.includes(teacherName)
      );
    if (hasAdjacent) {
      reasons.push('연속 교시');
    }
  }

  return reasons;
}

export function getProctorCandidatesForSlot(params: {
  role: 'room-main' | 'room-sub' | 'hall';
  date: string;
  period: number;
  classCode?: string;
  ignoreTarget: { type: 'room-main' | 'room-sub' | 'hall'; id: string; slotIndex?: number };
  config: ExamProctorConfig;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  applications: SubstituteApplication[];
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
}): ProctorCandidateInfo[] {
  const pool = getEffectiveProctorPool(params.timetableData, params.config);
  const statsMap = computeTeacherProctorStats(
    pool,
    params.config,
    params.roomAssignments,
    params.hallAssignments
  );

  const list: ProctorCandidateInfo[] = pool.map((teacherName) => {
    const reasons = getTeacherSlotConflictReasons({
      teacherName,
      date: params.date,
      period: params.period,
      classCode: params.classCode,
      ignoreTarget: params.ignoreTarget,
      config: params.config,
      timetableData: params.timetableData,
      calendarConfig: params.calendarConfig,
      applications: params.applications,
      roomAssignments: params.roomAssignments,
      hallAssignments: params.hallAssignments,
      statsMap,
    });

    const st = statsMap[teacherName];
    const roleCount =
      params.role === 'room-main'
        ? st?.mainCount || 0
        : params.role === 'room-sub'
          ? st?.subCount || 0
          : st?.hallCount || 0;

    return {
      teacherName,
      isAvailable: reasons.length === 0,
      reasons,
      totalCount: st?.totalCount || 0,
      roleCount,
      dayCount: st?.dailyCounts[params.date] || 0,
    };
  });

  return list.sort((a, b) => {
    if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
    if (a.totalCount !== b.totalCount) return a.totalCount - b.totalCount;
    if (a.roleCount !== b.roleCount) return a.roleCount - b.roleCount;
    if (a.dayCount !== b.dayCount) return a.dayCount - b.dayCount;
    return a.teacherName.localeCompare(b.teacherName, 'ko-KR');
  });
}

export interface TeacherAvailabilityDetail {
  available: number;
  totalPeriods: number;
  nonExamClass: number;
  absent: number;
  author: number;
}

export function computeTeacherAvailableDetails(params: {
  poolTeachers: string[];
  config: ExamProctorConfig;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  applications: SubstituteApplication[];
}): Record<string, TeacherAvailabilityDetail> {
  const { poolTeachers, config, timetableData, calendarConfig, applications } = params;
  const daySchedules = (config.daySchedules || []).filter((d) => !isWeekendDate(d.date));
  const totalPeriods = daySchedules.reduce((acc, d) => acc + d.activePeriods.length, 0);
  const teacherObjMap = new Map(timetableData.teachers.map((t) => [t.teacherName, t]));

  const details: Record<string, TeacherAvailabilityDetail> = {};
  poolTeachers.forEach((t) => {
    details[t] = { available: 0, totalPeriods, nonExamClass: 0, absent: 0, author: 0 };
  });

  daySchedules.forEach((day) => {
    day.activePeriods.forEach((period) => {
      const authorsAtSlot = new Set(getAllAuthorsAtSlot(day.date, period, config));
      poolTeachers.forEach((teacherName) => {
        const d = details[teacherName];
        if ((config.excludedTeachers || []).includes(teacherName)) return;
        if (getTeacherAbsenceReason(teacherName, day.date, period, config, applications)) {
          d.absent += 1;
          return;
        }
        const isOverridden = (
          config.overrideNonExamSlots?.[`${day.date}_${period}`] || []
        ).includes(teacherName);
        if (
          !isOverridden &&
          getNonExamGradeClassReason(
            teacherObjMap.get(teacherName),
            day.date,
            period,
            config.targetGrades,
            calendarConfig
          )
        ) {
          d.nonExamClass += 1;
          return;
        }
        if (authorsAtSlot.has(teacherName)) {
          d.author += 1;
          return;
        }
        d.available += 1;
      });
    });
  });

  return details;
}

export function computeTeacherAvailableSlotCounts(params: {
  poolTeachers: string[];
  config: ExamProctorConfig;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  applications: SubstituteApplication[];
}): Record<string, number> {
  const details = computeTeacherAvailableDetails(params);
  const counts: Record<string, number> = {};
  Object.entries(details).forEach(([name, d]) => {
    counts[name] = d.available;
  });
  return counts;
}

export interface ScheduleConflictItem {
  date: string;
  period: number;
  label: string;
  teacherName: string;
  reasons: string[];
}

export function getScheduleConflictSummary(params: {
  config: ExamProctorConfig;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  applications: SubstituteApplication[];
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
}): { conflictCount: number; conflictItems: ScheduleConflictItem[] } {
  const { config, timetableData, calendarConfig, applications, roomAssignments, hallAssignments } =
    params;
  const pool = getEffectiveProctorPool(timetableData, config);
  const statsMap = computeTeacherProctorStats(pool, config, roomAssignments, hallAssignments);
  const conflictItems: ScheduleConflictItem[] = [];

  roomAssignments.forEach((r) => {
    if (r.mode === 'none') return;
    const label = formatRoomDisplayParts(r.classCode, r.deptName).fullLabel;
    const roomId = `${r.date}_${r.period}_${r.classCode}`;
    if (r.mainProctor) {
      const reasons = getTeacherSlotConflictReasons({
        teacherName: r.mainProctor,
        date: r.date,
        period: r.period,
        classCode: r.classCode,
        ignoreTarget: { type: 'room-main', id: roomId },
        config,
        timetableData,
        calendarConfig,
        applications,
        roomAssignments,
        hallAssignments,
        statsMap,
      });
      if (reasons.length > 0) {
        conflictItems.push({
          date: r.date,
          period: r.period,
          label: `${label} 정감독`,
          teacherName: r.mainProctor,
          reasons,
        });
      }
    }
    if (r.subProctor) {
      const reasons = getTeacherSlotConflictReasons({
        teacherName: r.subProctor,
        date: r.date,
        period: r.period,
        classCode: r.classCode,
        ignoreTarget: { type: 'room-sub', id: roomId },
        config,
        timetableData,
        calendarConfig,
        applications,
        roomAssignments,
        hallAssignments,
        statsMap,
      });
      if (reasons.length > 0) {
        conflictItems.push({
          date: r.date,
          period: r.period,
          label: `${label} 부감독`,
          teacherName: r.subProctor,
          reasons,
        });
      }
    }
  });

  hallAssignments.forEach((h) => {
    const hallId = `${h.date}_${h.period}_${h.floorId}`;
    h.proctors.forEach((p, idx) => {
      if (!p) return;
      const reasons = getTeacherSlotConflictReasons({
        teacherName: p,
        date: h.date,
        period: h.period,
        ignoreTarget: { type: 'hall', id: hallId, slotIndex: idx },
        config,
        timetableData,
        calendarConfig,
        applications,
        roomAssignments,
        hallAssignments,
        statsMap,
      });
      if (reasons.length > 0) {
        conflictItems.push({
          date: h.date,
          period: h.period,
          label: `${h.floorName} 복도감독`,
          teacherName: p,
          reasons,
        });
      }
    });
  });

  return { conflictCount: conflictItems.length, conflictItems };
}

export function generateAutoProctorSchedule(params: {
  config: ExamProctorConfig;
  timetableData: ParsedTimetableResult;
  calendarConfig?: AcademicCalendarConfig;
  applications: SubstituteApplication[];
  existingRoomAssignments?: RoomProctorAssignment[];
  existingHallAssignments?: HallProctorAssignment[];
}): {
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
  unassignedCount: number;
} {
  const {
    config,
    timetableData,
    calendarConfig,
    applications,
    existingRoomAssignments = [],
    existingHallAssignments = [],
  } = params;

  const pool = getEffectiveProctorPool(timetableData, config);

  const lockedRoomMap = new Map<string, RoomProctorAssignment>();
  existingRoomAssignments.forEach((r) => {
    if (r.locked) lockedRoomMap.set(`${r.date}_${r.period}_${r.classCode}`, r);
  });

  const lockedHallMap = new Map<string, HallProctorAssignment>();
  existingHallAssignments.forEach((h) => {
    if (h.locked) lockedHallMap.set(`${h.date}_${h.period}_${h.floorId}`, h);
  });

  const roomAssignments: RoomProctorAssignment[] = [];
  const hallAssignments: HallProctorAssignment[] = [];

  const daySchedules = [...config.daySchedules]
    .filter((d) => !isWeekendDate(d.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  daySchedules.forEach((day) => {
    const dayFloors = getFloorsForDate(timetableData, config, day.date);
    const dayRooms = getRoomLayoutsForDate(timetableData, config, day.date);
    const periods = [...day.activePeriods].sort((a, b) => a - b);

    periods.forEach((period) => {
      let hasAnyExamOrSelfStudy = false;
      let hasAnyExam = false;

      dayRooms.forEach((room) => {
        const setting = getSlotSubjectSetting(
          day.date,
          period,
          room.grade,
          config,
          room.deptName
        );
        const isNoExamRoom =
          setting.mode === 'none' || setting.noExamClasses.includes(room.classCode);

        if (isNoExamRoom) {
          roomAssignments.push({
            date: day.date,
            period,
            classCode: room.classCode,
            grade: room.grade,
            deptName: room.deptName,
            floorId: room.floorId,
            physicalRoom: room.physicalRoom,
            mode: 'none',
            subjectName: '미응시',
            mainProctor: null,
            subProctor: null,
          });
          return;
        }

        hasAnyExamOrSelfStudy = true;
        if (setting.mode === 'exam') hasAnyExam = true;

        const key = `${day.date}_${period}_${room.classCode}`;
        const locked = lockedRoomMap.get(key);
        const rawNeed =
          room.proctorCountOverride ??
          (setting.mode === 'self_study' ? config.selfStudyProctorsPerRoom : config.proctorsPerRoom);
        const baseNeed =
          setting.mode === 'self_study' && config.selfStudyProctorsPerRoom === 0 ? 0 : rawNeed;

        if (locked) {
          roomAssignments.push({
            ...locked,
            deptName: room.deptName,
            floorId: room.floorId,
            physicalRoom: room.physicalRoom,
            mode: setting.mode,
            subjectName:
              setting.mode === 'self_study' ? '자율학습' : setting.subjectName || locked.subjectName,
            mainProctor: baseNeed >= 1 ? locked.mainProctor ?? null : null,
            subProctor: baseNeed >= 2 ? locked.subProctor ?? null : undefined,
          });
        } else {
          roomAssignments.push({
            date: day.date,
            period,
            classCode: room.classCode,
            grade: room.grade,
            deptName: room.deptName,
            floorId: room.floorId,
            physicalRoom: room.physicalRoom,
            mode: setting.mode,
            subjectName: setting.mode === 'self_study' ? '자율학습' : setting.subjectName,
            mainProctor: null,
            subProctor: baseNeed >= 2 ? null : undefined,
            locked: false,
          });
        }
      });

      const shouldAssignHall =
        hasAnyExam || (hasAnyExamOrSelfStudy && config.selfStudyAssignHall);
      if (shouldAssignHall) {
        dayFloors.forEach((floor) => {
          if (floor.proctorCount <= 0) return;
          const hKey = `${day.date}_${period}_${floor.id}`;
          const lockedHall = lockedHallMap.get(hKey);
          if (lockedHall) {
            hallAssignments.push({
              ...lockedHall,
              proctors: lockedHall.proctors.slice(0, floor.proctorCount),
            });
          } else {
            const preset = (floor.presetProctors || [])
              .slice(0, floor.proctorCount)
              .map((p) => (p ? p.trim() : ''));
            hallAssignments.push({
              date: day.date,
              period,
              floorId: floor.id,
              floorName: floor.floorName,
              proctors: preset,
              locked: false,
            });
          }
        });
      }
    });
  });

  // 사전 계산: 정적 불가 교시(제외·부재·비시험학년수업·출제대기), 담임반, 전체 가용 교시 수
  const teacherObjMap = new Map(timetableData.teachers.map((t) => [t.teacherName, t]));
  const homeroomMap = new Map<string, string>();
  pool.forEach((t) => {
    const hr = teacherObjMap.get(t)?.homeroomClass;
    if (hr) homeroomMap.set(t, normalizeClassKey(hr));
  });

  const staticBlockedSet = new Set<string>();
  const availableSlotCounts: Record<string, number> = {};
  const excludedSet = new Set(config.excludedTeachers || []);
  const subOnlySet = new Set(config.subOnlyTeachers || []);
  const subOnlyAllowSelfStudy = config.subOnlyAllowSelfStudy !== false;
  const hallPoolSet = new Set(config.hallProctorPool || []);
  const countNonExamClassInLoad = config.countNonExamClassInLoad !== false;
  const balanceByDailyAverage = config.balanceByDailyAverage !== false;
  const nonExamClassByTeacherDay = new Map<string, number>();
  const nonExamClassTotal: Record<string, number> = {};
  const nonExamClassSlotSet = new Set<string>();

  pool.forEach((t) => {
    availableSlotCounts[t] = 0;
    nonExamClassTotal[t] = 0;
  });

  daySchedules.forEach((day) => {
    day.activePeriods.forEach((period) => {
      const authorsAtSlot = new Set(getAllAuthorsAtSlot(day.date, period, config));
      const overrideSet = new Set(config.overrideNonExamSlots?.[`${day.date}_${period}`] || []);
      pool.forEach((teacherName) => {
        const isAbsent = Boolean(
          getTeacherAbsenceReason(teacherName, day.date, period, config, applications)
        );
        const hasNonExamClass =
          !overrideSet.has(teacherName) &&
          Boolean(
            getNonExamGradeClassReason(
              teacherObjMap.get(teacherName),
              day.date,
              period,
              config.targetGrades,
              calendarConfig
            )
          );
        if (hasNonExamClass && !excludedSet.has(teacherName) && !isAbsent) {
          const dk = `${teacherName}|${day.date}`;
          nonExamClassByTeacherDay.set(dk, (nonExamClassByTeacherDay.get(dk) || 0) + 1);
          nonExamClassTotal[teacherName] = (nonExamClassTotal[teacherName] || 0) + 1;
          nonExamClassSlotSet.add(`${teacherName}|${day.date}|${period}`);
        }

        const blocked =
          excludedSet.has(teacherName) ||
          isAbsent ||
          hasNonExamClass ||
          authorsAtSlot.has(teacherName);

        if (blocked) {
          staticBlockedSet.add(`${teacherName}|${day.date}|${period}`);
        } else {
          availableSlotCounts[teacherName] = (availableSlotCounts[teacherName] || 0) + 1;
        }
      });
    });
  });

  // O(1) 증분 상태: 교시별 배정 교사 Set, 교사별 통계, 동일 반 누적
  const busyAtSlot = new Map<string, Set<string>>();
  const addBusy = (date: string, period: number, teacherName: string) => {
    const k = `${date}_${period}`;
    let s = busyAtSlot.get(k);
    if (!s) {
      s = new Set();
      busyAtSlot.set(k, s);
    }
    s.add(teacherName);
  };
  const removeBusy = (date: string, period: number, teacherName: string) => {
    busyAtSlot.get(`${date}_${period}`)?.delete(teacherName);
  };

  const statsMap = computeTeacherProctorStats(pool, config, roomAssignments, hallAssignments);
  const ensureStat = (t: string) => {
    if (!statsMap[t]) {
      statsMap[t] = {
        teacherName: t,
        totalCount: 0,
        mainCount: 0,
        subCount: 0,
        selfStudyCount: 0,
        hallCount: 0,
        authorCount: 0,
        dailyCounts: {},
      };
    }
    return statsMap[t];
  };

  const sameRoomCounts = new Map<string, Map<string, number>>();
  const incSameRoom = (classCode: string | undefined, teacherName: string, delta: 1 | -1) => {
    if (!classCode) return;
    let m = sameRoomCounts.get(classCode);
    if (!m) {
      m = new Map();
      sameRoomCounts.set(classCode, m);
    }
    m.set(teacherName, Math.max(0, (m.get(teacherName) || 0) + delta));
  };

  // 기존 고정(잠금/사전배정) 인원 반영
  roomAssignments.forEach((r) => {
    if (r.mode === 'none') return;
    if (r.mainProctor) {
      addBusy(r.date, r.period, r.mainProctor);
      incSameRoom(r.classCode, r.mainProctor, 1);
    }
    if (r.subProctor) {
      addBusy(r.date, r.period, r.subProctor);
      incSameRoom(r.classCode, r.subProctor, 1);
    }
  });
  hallAssignments.forEach((h) => {
    h.proctors.forEach((p) => {
      if (p) addBusy(h.date, h.period, p);
    });
  });

  const maxPerDay =
    config.maxProctoringPerDay !== null && config.maxProctoringPerDay > 0
      ? config.maxProctoringPerDay
      : null;

  const hasAdjacentClass = (teacherName: string, date: string, period: number): boolean =>
    nonExamClassSlotSet.has(`${teacherName}|${date}|${period - 1}`) ||
    nonExamClassSlotSet.has(`${teacherName}|${date}|${period + 1}`);

  const canAssignFast = (
    teacherName: string,
    date: string,
    period: number,
    classCode?: string,
    allowClassAdjacent = false,
    role?: 'room-main' | 'room-sub' | 'hall',
    isSelfStudy = false
  ): boolean => {
    if (role === 'hall') {
      if (hallPoolSet.size > 0) {
        if (!hallPoolSet.has(teacherName)) return false;
      } else if (subOnlySet.has(teacherName)) {
        return false;
      }
    } else if (role && subOnlySet.has(teacherName)) {
      if (isSelfStudy) {
        if (!subOnlyAllowSelfStudy) return false;
      } else if (role !== 'room-sub') {
        return false;
      }
    }
    if (staticBlockedSet.has(`${teacherName}|${date}|${period}`)) return false;
    if (
      config.avoidHomeroom &&
      classCode &&
      homeroomMap.get(teacherName) === normalizeClassKey(classCode)
    ) {
      return false;
    }
    if (busyAtSlot.get(`${date}_${period}`)?.has(teacherName)) return false;
    if (maxPerDay !== null) {
      const dayCnt = statsMap[teacherName]?.dailyCounts[date] || 0;
      if (dayCnt >= maxPerDay) return false;
    }
    // 수업 ↔ 시험감독 간 연속 교시 무조건 금지 (불가피한 폴백 시에만 해제)
    if (!allowClassAdjacent && hasAdjacentClass(teacherName, date, period)) {
      return false;
    }
    // 시험감독 ↔ 시험감독 간 연속 교시 금지 (설정 ON일 때만 적용)
    if (config.avoidConsecutive) {
      if (
        busyAtSlot.get(`${date}_${period - 1}`)?.has(teacherName) ||
        busyAtSlot.get(`${date}_${period + 1}`)?.has(teacherName)
      ) {
        return false;
      }
    }
    return true;
  };

  type PendingSlot =
    | {
        kind: 'room-main';
        room: RoomProctorAssignment;
        date: string;
        period: number;
        classCode: string;
      }
    | {
        kind: 'room-sub';
        room: RoomProctorAssignment;
        date: string;
        period: number;
        classCode: string;
      }
    | {
        kind: 'hall';
        hall: HallProctorAssignment;
        slotIndex: number;
        date: string;
        period: number;
      };

  // 배정해야 할 빈 슬롯 수집 (이미 매뉴얼/사전 지정된 자리는 그대로 보존)
  const pendingSlots: PendingSlot[] = [];

  const roomLayoutByDate = new Map<string, ExamRoomLayoutItem[]>();
  const getDayRoomsCached = (date: string) => {
    let list = roomLayoutByDate.get(date);
    if (!list) {
      list = getRoomLayoutsForDate(timetableData, config, date);
      roomLayoutByDate.set(date, list);
    }
    return list;
  };

  const floorsByDate = new Map<string, FloorHallConfig[]>();
  const getDayFloorsCached = (date: string) => {
    let list = floorsByDate.get(date);
    if (!list) {
      list = getFloorsForDate(timetableData, config, date);
      floorsByDate.set(date, list);
    }
    return list;
  };

  for (const room of roomAssignments) {
    if (room.mode === 'none') continue;
    const roomCfg = getDayRoomsCached(room.date).find((x) => x.classCode === room.classCode);
    const setting = getSlotSubjectSetting(
      room.date,
      room.period,
      room.grade,
      config,
      room.deptName
    );
    const rawNeed =
      roomCfg?.proctorCountOverride ??
      (setting.mode === 'self_study' ? config.selfStudyProctorsPerRoom : config.proctorsPerRoom);
    const needCount =
      setting.mode === 'self_study' && config.selfStudyProctorsPerRoom === 0 ? 0 : rawNeed;

    if (needCount >= 1 && !room.mainProctor) {
      pendingSlots.push({
        kind: 'room-main',
        room,
        date: room.date,
        period: room.period,
        classCode: room.classCode,
      });
    }
    if (needCount >= 2 && !room.subProctor) {
      pendingSlots.push({
        kind: 'room-sub',
        room,
        date: room.date,
        period: room.period,
        classCode: room.classCode,
      });
    }
  }

  for (const hall of hallAssignments) {
    const floorCfg = getDayFloorsCached(hall.date).find((f) => f.id === hall.floorId);
    const targetCount = floorCfg?.proctorCount || 0;
    hall.proctors = Array.from({ length: targetCount }, (_, i) => hall.proctors[i] || '');
    for (let idx = 0; idx < targetCount; idx++) {
      if (!hall.proctors[idx]) {
        pendingSlots.push({
          kind: 'hall',
          hall,
          slotIndex: idx,
          date: hall.date,
          period: hall.period,
        });
      }
    }
  }

  const getSlotTeacher = (slot: PendingSlot): string => {
    if (slot.kind === 'room-main') return slot.room.mainProctor || '';
    if (slot.kind === 'room-sub') return slot.room.subProctor || '';
    return slot.hall.proctors[slot.slotIndex] || '';
  };

  const assignSlotTeacher = (slot: PendingSlot, teacherName: string) => {
    if (slot.kind === 'room-main') {
      slot.room.mainProctor = teacherName;
      if (slot.room.mode === 'self_study') ensureStat(teacherName).selfStudyCount += 1;
      else ensureStat(teacherName).mainCount += 1;
      incSameRoom(slot.classCode, teacherName, 1);
    } else if (slot.kind === 'room-sub') {
      slot.room.subProctor = teacherName;
      if (slot.room.mode === 'self_study') ensureStat(teacherName).selfStudyCount += 1;
      else ensureStat(teacherName).subCount += 1;
      incSameRoom(slot.classCode, teacherName, 1);
    } else {
      slot.hall.proctors[slot.slotIndex] = teacherName;
      ensureStat(teacherName).hallCount += 1;
    }
    const st = ensureStat(teacherName);
    st.totalCount += 1;
    st.dailyCounts[slot.date] = (st.dailyCounts[slot.date] || 0) + 1;
    addBusy(slot.date, slot.period, teacherName);
  };

  const unassignSlotTeacher = (slot: PendingSlot): string => {
    const prev = getSlotTeacher(slot);
    if (!prev) return '';
    if (slot.kind === 'room-main') {
      slot.room.mainProctor = null;
      if (slot.room.mode === 'self_study') {
        ensureStat(prev).selfStudyCount = Math.max(0, ensureStat(prev).selfStudyCount - 1);
      } else {
        ensureStat(prev).mainCount = Math.max(0, ensureStat(prev).mainCount - 1);
      }
      incSameRoom(slot.classCode, prev, -1);
    } else if (slot.kind === 'room-sub') {
      slot.room.subProctor = null;
      if (slot.room.mode === 'self_study') {
        ensureStat(prev).selfStudyCount = Math.max(0, ensureStat(prev).selfStudyCount - 1);
      } else {
        ensureStat(prev).subCount = Math.max(0, ensureStat(prev).subCount - 1);
      }
      incSameRoom(slot.classCode, prev, -1);
    } else {
      slot.hall.proctors[slot.slotIndex] = '';
      ensureStat(prev).hallCount = Math.max(0, ensureStat(prev).hallCount - 1);
    }
    const st = ensureStat(prev);
    st.totalCount = Math.max(0, st.totalCount - 1);
    st.dailyCounts[slot.date] = Math.max(0, (st.dailyCounts[slot.date] || 0) - 1);
    removeBusy(slot.date, slot.period, prev);
    return prev;
  };

  // 교사별로 시험일 중 가장 수업이 적은 날의 수업 수 계산
  const minNonExamClassDay: Record<string, number> = {};
  pool.forEach((t) => {
    let minC = Infinity;
    daySchedules.forEach((d) => {
      const hasAnyAvail = d.activePeriods.some(
        (p) => !staticBlockedSet.has(`${t}|${d.date}|${p}`)
      );
      if (!hasAnyAvail) return;
      const c = nonExamClassByTeacherDay.get(`${t}|${d.date}`) || 0;
      if (c < minC) minC = c;
    });
    minNonExamClassDay[t] = minC === Infinity ? 0 : minC;
  });

  const getLoadTotal = (t: string): number =>
    (statsMap[t]?.totalCount || 0) + (countNonExamClassInLoad ? nonExamClassTotal[t] || 0 : 0);
  const getLoadDay = (t: string, date: string): number =>
    (statsMap[t]?.dailyCounts[date] || 0) +
    (countNonExamClassInLoad ? nonExamClassByTeacherDay.get(`${t}|${date}`) || 0 : 0);

  const wouldWorsenDailyBalance = (A: string, B: string, d1: string, d2: string): boolean => {
    if (!balanceByDailyAverage || d1 === d2) return false;
    const a1 = getLoadDay(A, d1);
    const b1 = getLoadDay(B, d1);
    const a2 = getLoadDay(A, d2);
    const b2 = getLoadDay(B, d2);
    // (a1-1)^2 + (b1+1)^2 + (a2+1)^2 + (b2-1)^2 > a1^2 + b1^2 + a2^2 + b2^2
    return b1 - a1 + (a2 - b2) + 2 > 0;
  };

  const runDailyBalancePass = (preferSameRole: boolean) => {
    if (!balanceByDailyAverage || daySchedules.length <= 1) return;
    for (let iter = 0; iter < 500; iter++) {
      let daySwapped = false;
      for (const sA of movableSlots) {
        const A = getSlotTeacher(sA);
        if (!A) continue;
        const a1 = getLoadDay(A, sA.date);
        if (a1 <= 1) continue;

        for (const sB of movableSlots) {
          if (sA.date === sB.date) continue;
          if (preferSameRole) {
            if (sA.kind !== sB.kind) continue;
            const ssA = sA.kind !== 'hall' && sA.room.mode === 'self_study';
            const ssB = sB.kind !== 'hall' && sB.room.mode === 'self_study';
            if (ssA !== ssB) continue;
          }
          const B = getSlotTeacher(sB);
          if (!B || B === A) continue;
          const b1 = getLoadDay(B, sA.date);
          const a2 = getLoadDay(A, sB.date);
          const b2 = getLoadDay(B, sB.date);

          const diffGain = a1 - b1 + (b2 - a2);
          const resolvesAdjClass =
            hasAdjacentClass(A, sA.date, sA.period) &&
            !hasAdjacentClass(A, sB.date, sB.period) &&
            !hasAdjacentClass(B, sA.date, sA.period) &&
            a2 < a1 &&
            diffGain >= 2;
          if (diffGain < 3 && !resolvesAdjClass) continue;

          const clsA = sA.kind === 'hall' ? undefined : sA.classCode;
          const clsB = sB.kind === 'hall' ? undefined : sB.classCode;
          if (clsA && (sameRoomCounts.get(clsA)?.get(B) || 0) > 0) continue;
          if (clsB && (sameRoomCounts.get(clsB)?.get(A) || 0) > 0) continue;

          unassignSlotTeacher(sA);
          unassignSlotTeacher(sB);
          if (
            canAssignFast(
              B,
              sA.date,
              sA.period,
              clsA,
              false,
              sA.kind,
              sA.kind !== 'hall' && sA.room.mode === 'self_study'
            ) &&
            canAssignFast(
              A,
              sB.date,
              sB.period,
              clsB,
              false,
              sB.kind,
              sB.kind !== 'hall' && sB.room.mode === 'self_study'
            )
          ) {
            assignSlotTeacher(sA, B);
            assignSlotTeacher(sB, A);
            daySwapped = true;
            break;
          }
          assignSlotTeacher(sA, A);
          assignSlotTeacher(sB, B);
        }
        if (daySwapped) break;
      }
      if (!daySwapped) break;
    }
  };

  // 일자별 평균 부하(감독 + 수업 포함 시 수업) 목표치 계산
  const dailyAvgTarget = new Map<string, number>();
  daySchedules.forEach((d) => {
    const existingDaySlots =
      roomAssignments
        .filter((r) => r.date === d.date && r.mode !== 'none')
        .reduce((acc, r) => acc + (r.mainProctor ? 1 : 0) + (r.subProctor ? 1 : 0), 0) +
      hallAssignments
        .filter((h) => h.date === d.date)
        .reduce((acc, h) => acc + h.proctors.filter(Boolean).length, 0);
    const pendingDaySlots = pendingSlots.filter((s) => s.date === d.date).length;
    const classDayLoad = countNonExamClassInLoad
      ? pool.reduce((acc, t) => acc + (nonExamClassByTeacherDay.get(`${t}|${d.date}`) || 0), 0)
      : 0;
    const avg = pool.length > 0 ? (existingDaySlots + pendingDaySlots + classDayLoad) / pool.length : 0;
    dailyAvgTarget.set(d.date, avg);
  });

  let unassignedCount = 0;
  const movableSlots: PendingSlot[] = [];
  const fallbackSlots: PendingSlot[] = [];

  const pickBestFromCandidates = (slot: PendingSlot, candidates: string[]): string => {
    const cls = slot.kind === 'hall' ? undefined : slot.classCode;
    const sameMap = cls ? sameRoomCounts.get(cls) : undefined;
    const dayCeil = Math.max(1, Math.ceil(dailyAvgTarget.get(slot.date) || 99));
    const shuffled = [...candidates].sort(() => Math.random() - 0.5);
    shuffled.sort((a, b) => {
      const sa = statsMap[a];
      const sb = statsMap[b];
      const dayLoadA = getLoadDay(a, slot.date);
      const dayLoadB = getLoadDay(b, slot.date);

      if (balanceByDailyAverage) {
        const underA = dayLoadA < dayCeil ? 0 : 1;
        const underB = dayLoadB < dayCeil ? 0 : 1;
        if (underA !== underB) return underA - underB;
        // 해당 날짜에 이미 2회 이상(수업+감독)인 교사는 0~1회인 교사보다 뒤로 보냄
        const fullA = dayLoadA >= 2 ? 1 : 0;
        const fullB = dayLoadB >= 2 ? 1 : 0;
        if (fullA !== fullB) return fullA - fullB;

        // 수업 직전/직후 교시 연속 회피
        const adjA = hasAdjacentClass(a, slot.date, slot.period) ? 1 : 0;
        const adjB = hasAdjacentClass(b, slot.date, slot.period) ? 1 : 0;
        if (adjA !== adjB) return adjA - adjB;

        // 다른 시험일에 수업이 더 적은 날이 있는 교사는 무거운 날 배정 후순위로 미룸
        const excessA =
          (nonExamClassByTeacherDay.get(`${a}|${slot.date}`) || 0) -
          (minNonExamClassDay[a] ?? 0);
        const excessB =
          (nonExamClassByTeacherDay.get(`${b}|${slot.date}`) || 0) -
          (minNonExamClassDay[b] ?? 0);
        if (excessA !== excessB) return excessA - excessB;

        if (dayLoadA !== dayLoadB) return dayLoadA - dayLoadB;
      }

      const loadA = getLoadTotal(a);
      const loadB = getLoadTotal(b);
      if (loadA !== loadB) return loadA - loadB;

      const availA = availableSlotCounts[a] ?? 999;
      const availB = availableSlotCounts[b] ?? 999;
      if (availA !== availB) return availA - availB;

      const isSelfStudySlot = slot.kind !== 'hall' && slot.room.mode === 'self_study';
      const roleA = isSelfStudySlot
        ? sa?.selfStudyCount || 0
        : slot.kind === 'room-main'
          ? sa?.mainCount || 0
          : slot.kind === 'room-sub'
            ? sa?.subCount || 0
            : sa?.hallCount || 0;
      const roleB = isSelfStudySlot
        ? sb?.selfStudyCount || 0
        : slot.kind === 'room-main'
          ? sb?.mainCount || 0
          : slot.kind === 'room-sub'
            ? sb?.subCount || 0
            : sb?.hallCount || 0;
      if (roleA !== roleB) return roleA - roleB;

      // 체감 부담 가중치 (정감독제외 교사가 정감독 0회라는 이유로 자율학습에서 밀리지 않도록 동일 그룹 내에서만 비교)
      if (subOnlySet.has(a) === subOnlySet.has(b)) {
        const burdenA =
          (sa?.mainCount || 0) * 1.5 +
          (sa?.subCount || 0) * 1.0 +
          (sa?.hallCount || 0) * 0.9 +
          (sa?.selfStudyCount || 0) * 0.5;
        const burdenB =
          (sb?.mainCount || 0) * 1.5 +
          (sb?.subCount || 0) * 1.0 +
          (sb?.hallCount || 0) * 0.9 +
          (sb?.selfStudyCount || 0) * 0.5;
        if (Math.abs(burdenA - burdenB) > 0.01) {
          return isSelfStudySlot ? burdenB - burdenA : burdenA - burdenB;
        }
      }

      if (dayLoadA !== dayLoadB) return dayLoadA - dayLoadB;

      return (sameMap?.get(a) || 0) - (sameMap?.get(b) || 0);
    });
    return shuffled[0];
  };

  // 1단계: 빠른 MRV (남은 후보 교사가 가장 적은 교시·슬롯 우선) + 수업-감독 연속 금지 적용
  const remaining = [...pendingSlots];
  while (remaining.length > 0) {
    // 같은 (date, period) 단위로 후보 수를 1회씩만 계산
    const periodCandCache = new Map<string, string[]>();
    let bestIdx = 0;
    let bestCandidates: string[] = [];
    let minLen = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const sl = remaining[i];
      const pk = `${sl.date}_${sl.period}`;
      let baseCands = periodCandCache.get(pk);
      if (!baseCands) {
        baseCands = pool.filter((t) => canAssignFast(t, sl.date, sl.period));
        periodCandCache.set(pk, baseCands);
      }
      const cls = sl.kind === 'hall' ? undefined : sl.classCode;
      const clsKey = cls ? normalizeClassKey(cls) : '';
      let cands =
        config.avoidHomeroom && clsKey
          ? baseCands.filter((t) => homeroomMap.get(t) !== clsKey)
          : baseCands;
      if (sl.kind === 'hall') {
        if (hallPoolSet.size > 0) {
          cands = cands.filter((t) => hallPoolSet.has(t));
        } else if (subOnlySet.size > 0) {
          cands = cands.filter((t) => !subOnlySet.has(t));
        }
      } else {
        const isSelfStudySl = sl.room.mode === 'self_study';
        const subOnlyBlocked = isSelfStudySl ? !subOnlyAllowSelfStudy : sl.kind !== 'room-sub';
        if (subOnlyBlocked && subOnlySet.size > 0) {
          cands = cands.filter((t) => !subOnlySet.has(t));
        }
      }
      if (cls && cands.length > 0) {
        const roomMap = sameRoomCounts.get(cls);
        if (roomMap) {
          const freshCands = cands.filter((t) => (roomMap.get(t) || 0) === 0);
          if (freshCands.length > 0) cands = freshCands;
        }
      }

      if (cands.length < minLen) {
        minLen = cands.length;
        bestIdx = i;
        bestCandidates = cands;
        if (minLen <= 1) break;
      }
    }

    const [slot] = remaining.splice(bestIdx, 1);
    if (bestCandidates.length === 0) {
      fallbackSlots.push(slot);
      continue;
    }

    assignSlotTeacher(slot, pickBestFromCandidates(slot, bestCandidates));
    movableSlots.push(slot);
  }

  // 수업-감독 연속 금지로 인해 전 교사가 막힌 극단적 슬롯에 한해 최후 폴백 배정
  // (가용 교시가 적은 교사[예: 1회만 배정되는 교사]에게 연속 부담이 가지 않도록 가용 교시가 많은 교사 우선)
  for (const slot of fallbackSlots) {
    const cls = slot.kind === 'hall' ? undefined : slot.classCode;
    const isSelfStudySlot = slot.kind !== 'hall' && slot.room.mode === 'self_study';
    let cands = pool.filter((t) =>
      canAssignFast(t, slot.date, slot.period, cls, true, slot.kind, isSelfStudySlot)
    );
    if (cls && cands.length > 0) {
      const roomMap = sameRoomCounts.get(cls);
      if (roomMap) {
        const freshCands = cands.filter((t) => (roomMap.get(t) || 0) === 0);
        if (freshCands.length > 0) cands = freshCands;
      }
    }
    if (cands.length === 0) {
      unassignedCount += 1;
      continue;
    }
    cands.sort((a, b) => {
      const adjA = hasAdjacentClass(a, slot.date, slot.period) ? 1 : 0;
      const adjB = hasAdjacentClass(b, slot.date, slot.period) ? 1 : 0;
      if (adjA !== adjB) return adjA - adjB;
      const availA = availableSlotCounts[a] ?? 0;
      const availB = availableSlotCounts[b] ?? 0;
      if (availA !== availB) return availB - availA;
      return getLoadTotal(a) - getLoadTotal(b);
    });
    assignSlotTeacher(slot, cands[0]);
    movableSlots.push(slot);
  }

  // 2단계: O(1) 사후 균등화 패스 (총 부하[감독+수업] 기준 1-step 이관 + 2-step 연쇄 스왑 + 교착 해소)
  if (pool.length > 1 && movableSlots.length > 0) {
    for (let iter = 0; iter < 500; iter++) {
      let minCount = Infinity;
      let maxCount = -Infinity;
      for (const t of pool) {
        const c = getLoadTotal(t);
        if (c < minCount) minCount = c;
        if (c > maxCount) maxCount = c;
      }
      if (maxCount - minCount <= 1) break;

      const lowTeachers = pool
        .filter((t) => getLoadTotal(t) <= maxCount - 2)
        .sort((a, b) => getLoadTotal(a) - getLoadTotal(b));
      const highTeachers = pool
        .filter((t) => getLoadTotal(t) >= minCount + 2)
        .sort((a, b) => getLoadTotal(b) - getLoadTotal(a));

      let improved = false;

      // 2-A) 1-step 직접 이관 (모든 highTeachers 슬롯 중 L의 수업이 가장 적은 날 & 수업 비연속 교시 최우선)
      const highSet2A = new Set(highTeachers);
      for (const L of lowTeachers) {
        const lCount = getLoadTotal(L);
        const candSlots = movableSlots
          .filter((s) => {
            const H = getSlotTeacher(s);
            return H && highSet2A.has(H) && getLoadTotal(H) >= lCount + 2;
          })
          .sort((a, b) => {
            const dA = getLoadDay(L, a.date);
            const dB = getLoadDay(L, b.date);
            if (dA !== dB) return dA - dB;
            const cA = hasAdjacentClass(L, a.date, a.period) ? 1 : 0;
            const cB = hasAdjacentClass(L, b.date, b.period) ? 1 : 0;
            if (cA !== cB) return cA - cB;
            return getLoadTotal(getSlotTeacher(b)) - getLoadTotal(getSlotTeacher(a));
          });
        for (const sH of candSlots) {
          const cls = sH.kind === 'hall' ? undefined : sH.classCode;
          if (
            canAssignFast(
              L,
              sH.date,
              sH.period,
              cls,
              false,
              sH.kind,
              sH.kind !== 'hall' && sH.room.mode === 'self_study'
            )
          ) {
            unassignSlotTeacher(sH);
            assignSlotTeacher(sH, L);
            improved = true;
            break;
          }
        }
        if (improved) break;
      }

      if (improved) continue;

      // 2-B) 2-step 연쇄 스왑 (L이 M의 슬롯을 받고, M이 H의 슬롯을 받음)
      const highSet = new Set(highTeachers);
      const highSlots = movableSlots.filter((s) => highSet.has(getSlotTeacher(s)));

      for (const L of lowTeachers) {
        const lCount = getLoadTotal(L);
        for (const sM of movableSlots) {
          const M = getSlotTeacher(sM);
          if (!M || M === L) continue;

          const clsM = sM.kind === 'hall' ? undefined : sM.classCode;
          if (
            !canAssignFast(
              L,
              sM.date,
              sM.period,
              clsM,
              false,
              sM.kind,
              sM.kind !== 'hall' && sM.room.mode === 'self_study'
            )
          ) {
            continue;
          }

          unassignSlotTeacher(sM);

          for (const sH of highSlots) {
            const H = getSlotTeacher(sH);
            if (!H || H === M || getLoadTotal(H) < lCount + 2) continue;
            const clsH = sH.kind === 'hall' ? undefined : sH.classCode;
            if (
              canAssignFast(
                M,
                sH.date,
                sH.period,
                clsH,
                false,
                sH.kind,
                sH.kind !== 'hall' && sH.room.mode === 'self_study'
              )
            ) {
              unassignSlotTeacher(sH);
              assignSlotTeacher(sM, L);
              assignSlotTeacher(sH, M);
              improved = true;
              break;
            }
          }

          if (!improved) {
            assignSlotTeacher(sM, M);
          } else {
            break;
          }
        }
        if (improved) break;
      }

      if (improved) continue;

      // 2-C) 시간대 교착 해소 (예: 연속 금지로 2교시에 묶인 L을 다른 시간대로 맞교환 후 H의 슬롯 흡수)
      for (const L of lowTeachers) {
        const lCount = getLoadTotal(L);
        const lSlots = movableSlots.filter((s) => getSlotTeacher(s) === L);
        for (const sL of lSlots) {
          const clsL = sL.kind === 'hall' ? undefined : sL.classCode;
          unassignSlotTeacher(sL);

          for (const sM of movableSlots) {
            const M = getSlotTeacher(sM);
            if (!M || M === L) continue;
            if (
              !canAssignFast(
                M,
                sL.date,
                sL.period,
                clsL,
                false,
                sL.kind,
                sL.kind !== 'hall' && sL.room.mode === 'self_study'
              )
            ) {
              continue;
            }

            const clsM = sM.kind === 'hall' ? undefined : sM.classCode;
            unassignSlotTeacher(sM);

            if (
              canAssignFast(
                L,
                sM.date,
                sM.period,
                clsM,
                false,
                sM.kind,
                sM.kind !== 'hall' && sM.room.mode === 'self_study'
              )
            ) {
              assignSlotTeacher(sM, L);
              assignSlotTeacher(sL, M);

              for (const sH of highSlots) {
                const H = getSlotTeacher(sH);
                if (!H || H === L || H === M || getLoadTotal(H) < lCount + 2) {
                  continue;
                }
                const clsH = sH.kind === 'hall' ? undefined : sH.classCode;
                if (
                  canAssignFast(
                    L,
                    sH.date,
                    sH.period,
                    clsH,
                    false,
                    sH.kind,
                    sH.kind !== 'hall' && sH.room.mode === 'self_study'
                  )
                ) {
                  unassignSlotTeacher(sH);
                  assignSlotTeacher(sH, L);
                  improved = true;
                  break;
                }
              }

              if (!improved) {
                // 원복
                unassignSlotTeacher(sM);
                unassignSlotTeacher(sL);
                assignSlotTeacher(sM, M);
              }
            } else {
              assignSlotTeacher(sM, M);
            }

            if (improved) break;
          }

          if (!improved) {
            assignSlotTeacher(sL, L);
          } else {
            break;
          }
        }
        if (improved) break;
      }

      if (!improved) break;
    }

    // 2-D) 일별 평균 균형 패스 (특정 날 3교시 몰빵 vs 다른 날 0회를 편차 제곱합 감소 스왑으로 분산)
    runDailyBalancePass(true);

    // 3단계: 정감독·부감독·자율학습 역할 균형 패스 (총 횟수는 유지한 채 정↔부, 자율↔시험 편차 최소화)
    const mainSlots = movableSlots.filter(
      (s): s is Extract<PendingSlot, { kind: 'room-main' }> =>
        s.kind === 'room-main' && s.room.mode === 'exam'
    );
    const subSlots = movableSlots.filter(
      (s): s is Extract<PendingSlot, { kind: 'room-sub' }> =>
        s.kind === 'room-sub' && s.room.mode === 'exam'
    );
    const selfStudySlots = movableSlots.filter(
      (s): s is Extract<PendingSlot, { kind: 'room-main' | 'room-sub' }> =>
        (s.kind === 'room-main' || s.kind === 'room-sub') && s.room.mode === 'self_study'
    );
    const examRoomSlots = movableSlots.filter(
      (s): s is Extract<PendingSlot, { kind: 'room-main' | 'room-sub' }> =>
        (s.kind === 'room-main' || s.kind === 'room-sub') && s.room.mode === 'exam'
    );
    if (mainSlots.length > 0 && subSlots.length > 0) {
      for (let iter = 0; iter < 300; iter++) {
        let swapped = false;
        const sortedByMainExcess = [...pool].sort((a, b) => {
          const da = (statsMap[a]?.mainCount || 0) - (statsMap[a]?.subCount || 0);
          const db = (statsMap[b]?.mainCount || 0) - (statsMap[b]?.subCount || 0);
          return db - da;
        });
        const sortedBySubExcess = [...sortedByMainExcess].reverse();

        for (const A of sortedByMainExcess) {
          const sa = statsMap[A];
          if (!sa) continue;
          const aMain = sa.mainCount;
          const aSub = sa.subCount;

          for (const B of sortedBySubExcess) {
            if (A === B) continue;
            const sb = statsMap[B];
            if (!sb) continue;
            const bMain = sb.mainCount;
            const bSub = sb.subCount;

            const beforeImbalance = Math.abs(aMain - bMain) + Math.abs(bSub - aSub);
            const afterImbalance =
              Math.abs(aMain - 1 - (bMain + 1)) + Math.abs(bSub - 1 - (aSub + 1));
            if (afterImbalance >= beforeImbalance) continue;

            const aMains = mainSlots.filter((s) => getSlotTeacher(s) === A);
            const bSubs = subSlots.filter((s) => getSlotTeacher(s) === B);

            // 1) 같은 교시 내 정↔부 교환 우선 (일일 횟수·연속금지 영향 0)
            for (const sA of aMains) {
              for (const sB of bSubs) {
                if (sA.date !== sB.date || sA.period !== sB.period) continue;
                if (subOnlySet.has(B)) continue;
                if (config.avoidHomeroom) {
                  if (homeroomMap.get(B) === normalizeClassKey(sA.classCode)) continue;
                  if (homeroomMap.get(A) === normalizeClassKey(sB.classCode)) continue;
                }
                unassignSlotTeacher(sA);
                unassignSlotTeacher(sB);
                assignSlotTeacher(sA, B);
                assignSlotTeacher(sB, A);
                swapped = true;
                break;
              }
              if (swapped) break;
            }
            if (swapped) break;

            // 2) 다른 교시 간 정↔부 교환 (일별 균형을 깨지 않는 범위)
            for (const sA of aMains) {
              unassignSlotTeacher(sA);
              for (const sB of bSubs) {
                if (wouldWorsenDailyBalance(A, B, sA.date, sB.date)) continue;
                unassignSlotTeacher(sB);
                if (
                  canAssignFast(B, sA.date, sA.period, sA.classCode, false, 'room-main') &&
                  canAssignFast(A, sB.date, sB.period, sB.classCode, false, 'room-sub')
                ) {
                  assignSlotTeacher(sA, B);
                  assignSlotTeacher(sB, A);
                  swapped = true;
                  break;
                }
                assignSlotTeacher(sB, B);
              }
              if (!swapped) {
                assignSlotTeacher(sA, A);
              } else {
                break;
              }
            }
            if (swapped) break;
          }
          if (swapped) break;
        }

        if (!swapped) break;
      }
    }

    // 3-B) 자율학습 ↔ 일반 시험감독 균형 교환 (자율학습 쏠림 방지)
    if (selfStudySlots.length > 0 && examRoomSlots.length > 0) {
      for (let iter = 0; iter < 200; iter++) {
        let ssSwapped = false;
        const bySelfStudyDesc = [...pool].sort(
          (a, b) => (statsMap[b]?.selfStudyCount || 0) - (statsMap[a]?.selfStudyCount || 0)
        );
        const bySelfStudyAsc = [...bySelfStudyDesc].reverse();

        for (const A of bySelfStudyDesc) {
          const aSelf = statsMap[A]?.selfStudyCount || 0;
          if (aSelf === 0) break;
          for (const B of bySelfStudyAsc) {
            if (A === B) continue;
            const bSelf = statsMap[B]?.selfStudyCount || 0;
            if (aSelf - bSelf < 2) break;

            const aSlots = selfStudySlots.filter((s) => getSlotTeacher(s) === A);
            const bSlots = examRoomSlots.filter((s) => getSlotTeacher(s) === B);

            for (const sA of aSlots) {
              unassignSlotTeacher(sA);
              for (const sB of bSlots) {
                if (wouldWorsenDailyBalance(A, B, sA.date, sB.date)) continue;
                if ((sameRoomCounts.get(sA.classCode)?.get(B) || 0) > 0) continue;
                if ((sameRoomCounts.get(sB.classCode)?.get(A) || 0) > 0) continue;
                unassignSlotTeacher(sB);
                if (
                  canAssignFast(B, sA.date, sA.period, sA.classCode, false, sA.kind, true) &&
                  canAssignFast(A, sB.date, sB.period, sB.classCode, false, sB.kind, false)
                ) {
                  assignSlotTeacher(sA, B);
                  assignSlotTeacher(sB, A);
                  ssSwapped = true;
                  break;
                }
                assignSlotTeacher(sB, B);
              }
              if (!ssSwapped) {
                assignSlotTeacher(sA, A);
              } else {
                break;
              }
            }
            if (ssSwapped) break;
          }
          if (ssSwapped) break;
        }
        if (!ssSwapped) break;
      }
    }

    // 3-C) 복도감독 ↔ 교실감독 균형 교환 (복도감독도 모든 교사에게 고르게 분배)
    const hallMovableSlots = movableSlots.filter(
      (s): s is Extract<PendingSlot, { kind: 'hall' }> => s.kind === 'hall'
    );
    if (hallMovableSlots.length > 0 && examRoomSlots.length > 0) {
      for (let iter = 0; iter < 200; iter++) {
        let hallSwapped = false;
        const byHallDesc = [...pool].sort(
          (a, b) => (statsMap[b]?.hallCount || 0) - (statsMap[a]?.hallCount || 0)
        );
        const byHallAsc = [...byHallDesc].reverse();

        for (const A of byHallDesc) {
          const aHall = statsMap[A]?.hallCount || 0;
          if (aHall === 0) break;
          for (const B of byHallAsc) {
            if (A === B) continue;
            if (hallPoolSet.size > 0 && !hallPoolSet.has(B)) continue;
            const bHall = statsMap[B]?.hallCount || 0;
            if (aHall - bHall < 2) break;

            const aSlots = hallMovableSlots.filter((s) => getSlotTeacher(s) === A);
            const bSlots = examRoomSlots.filter((s) => getSlotTeacher(s) === B);

            // 같은 교시 내 복도↔교실 교환 우선 (일별/연속 영향 0)
            for (const sA of aSlots) {
              for (const sB of bSlots) {
                if (sA.date !== sB.date || sA.period !== sB.period) continue;
                if (hallPoolSet.size > 0 ? !hallPoolSet.has(B) : subOnlySet.has(B)) continue;
                if (sB.kind === 'room-main' && subOnlySet.has(A)) continue;
                if ((sameRoomCounts.get(sB.classCode)?.get(A) || 0) > 0) continue;
                if (
                  config.avoidHomeroom &&
                  homeroomMap.get(A) === normalizeClassKey(sB.classCode)
                ) {
                  continue;
                }

                unassignSlotTeacher(sA);
                unassignSlotTeacher(sB);
                assignSlotTeacher(sA, B);
                assignSlotTeacher(sB, A);
                hallSwapped = true;
                break;
              }
              if (hallSwapped) break;
            }
            if (hallSwapped) break;

            // 다른 교시 간 복도↔교실 교환 (일별 균형을 깨지 않는 범위)
            for (const sA of aSlots) {
              unassignSlotTeacher(sA);
              for (const sB of bSlots) {
                if (wouldWorsenDailyBalance(A, B, sA.date, sB.date)) continue;
                if ((sameRoomCounts.get(sB.classCode)?.get(A) || 0) > 0) continue;
                unassignSlotTeacher(sB);
                if (
                  canAssignFast(B, sA.date, sA.period, undefined, false, 'hall') &&
                  canAssignFast(A, sB.date, sB.period, sB.classCode, false, sB.kind)
                ) {
                  assignSlotTeacher(sA, B);
                  assignSlotTeacher(sB, A);
                  hallSwapped = true;
                  break;
                }
                assignSlotTeacher(sB, B);
              }
              if (!hallSwapped) {
                assignSlotTeacher(sA, A);
              } else {
                break;
              }
            }
            if (hallSwapped) break;
          }
          if (hallSwapped) break;
        }
        if (!hallSwapped) break;
      }
    }

    // 4단계: 같은 시험실 중복 배정 해소 패스 (같은 교시·같은 역할 간 맞교환으로 총횟수/정·부/연속금지 유지)
    const roomMovableSlots = movableSlots.filter(
      (s): s is Extract<PendingSlot, { kind: 'room-main' | 'room-sub' }> =>
        s.kind === 'room-main' || s.kind === 'room-sub'
    );
    if (roomMovableSlots.length > 1) {
      for (let iter = 0; iter < 300; iter++) {
        let deduped = false;

        for (const s1 of roomMovableSlots) {
          const T = getSlotTeacher(s1);
          if (!T) continue;
          if ((sameRoomCounts.get(s1.classCode)?.get(T) || 0) <= 1) continue;

          // 4-A) 같은 날짜·같은 교시·같은 역할의 다른 반 교사와 교환 (모든 횟수·규칙 100% 보존)
          for (const s2 of roomMovableSlots) {
            if (s1 === s2 || s1.kind !== s2.kind || s1.date !== s2.date || s1.period !== s2.period) {
              continue;
            }
            if (s1.classCode === s2.classCode) continue;
            const U = getSlotTeacher(s2);
            if (!U || U === T) continue;
            if ((sameRoomCounts.get(s1.classCode)?.get(U) || 0) > 0) continue;
            if ((sameRoomCounts.get(s2.classCode)?.get(T) || 0) > 0) continue;
            if (config.avoidHomeroom) {
              if (
                homeroomMap.get(U) === normalizeClassKey(s1.classCode) ||
                homeroomMap.get(T) === normalizeClassKey(s2.classCode)
              ) {
                continue;
              }
            }

            unassignSlotTeacher(s1);
            unassignSlotTeacher(s2);
            assignSlotTeacher(s1, U);
            assignSlotTeacher(s2, T);
            deduped = true;
            break;
          }
          if (deduped) break;

          // 4-B) 다른 교시·같은 역할의 교사와 교환 (일별 균형을 깨지 않는 범위)
          unassignSlotTeacher(s1);
          for (const s2 of roomMovableSlots) {
            if (s1 === s2 || s1.kind !== s2.kind || s1.classCode === s2.classCode) continue;
            const U = getSlotTeacher(s2);
            if (!U || U === T) continue;
            if (wouldWorsenDailyBalance(T, U, s1.date, s2.date)) continue;
            if ((sameRoomCounts.get(s1.classCode)?.get(U) || 0) > 0) continue;
            if ((sameRoomCounts.get(s2.classCode)?.get(T) || 0) > 0) continue;

            unassignSlotTeacher(s2);
            if (
              canAssignFast(
                U,
                s1.date,
                s1.period,
                s1.classCode,
                false,
                s1.kind,
                s1.room.mode === 'self_study'
              ) &&
              canAssignFast(
                T,
                s2.date,
                s2.period,
                s2.classCode,
                false,
                s2.kind,
                s2.room.mode === 'self_study'
              )
            ) {
              assignSlotTeacher(s1, U);
              assignSlotTeacher(s2, T);
              deduped = true;
              break;
            }
            assignSlotTeacher(s2, U);
          }
          if (!deduped) {
            assignSlotTeacher(s1, T);
          } else {
            break;
          }
        }

        if (!deduped) break;
      }
    }

    // 최종 일별 균형 보정 (역할 유지 우선 후 잔여 쏠림 해소)
    runDailyBalancePass(true);
    runDailyBalancePass(false);

    // 5단계: 폴백으로 생긴 수업-감독 연속 해소 패스 (같은 날 내 다른 교시 교사와 맞교환)
    for (const requireSameRole of [true, false]) {
      for (let iter = 0; iter < 200; iter++) {
        let classGapImproved = false;
        for (const sA of movableSlots) {
          const A = getSlotTeacher(sA);
          if (!A || !hasAdjacentClass(A, sA.date, sA.period)) continue;

          for (const sB of movableSlots) {
            if (sA === sB || sA.date !== sB.date || sA.period === sB.period) continue;
            if (requireSameRole) {
              if (sA.kind !== sB.kind) continue;
              const ssA = sA.kind !== 'hall' && sA.room.mode === 'self_study';
              const ssB = sB.kind !== 'hall' && sB.room.mode === 'self_study';
              if (ssA !== ssB) continue;
            }

            const B = getSlotTeacher(sB);
            if (!B || B === A) continue;
            if (hasAdjacentClass(A, sB.date, sB.period)) continue;
            if (hasAdjacentClass(B, sA.date, sA.period)) continue;

            const clsA = sA.kind === 'hall' ? undefined : sA.classCode;
            const clsB = sB.kind === 'hall' ? undefined : sB.classCode;
            if (clsA && (sameRoomCounts.get(clsA)?.get(B) || 0) > 0) continue;
            if (clsB && (sameRoomCounts.get(clsB)?.get(A) || 0) > 0) continue;

            unassignSlotTeacher(sA);
            unassignSlotTeacher(sB);
            if (
              canAssignFast(
                B,
                sA.date,
                sA.period,
                clsA,
                false,
                sA.kind,
                sA.kind !== 'hall' && sA.room.mode === 'self_study'
              ) &&
              canAssignFast(
                A,
                sB.date,
                sB.period,
                clsB,
                false,
                sB.kind,
                sB.kind !== 'hall' && sB.room.mode === 'self_study'
              )
            ) {
              assignSlotTeacher(sA, B);
              assignSlotTeacher(sB, A);
              classGapImproved = true;
              break;
            }
            assignSlotTeacher(sA, A);
            assignSlotTeacher(sB, B);
          }
          if (classGapImproved) break;
        }
        if (!classGapImproved) break;
      }
    }
  }

  return { roomAssignments, hallAssignments, unassignedCount };
}
