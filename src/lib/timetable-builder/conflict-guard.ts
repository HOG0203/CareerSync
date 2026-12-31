// ==============================================================================
// src/lib/timetable-builder/conflict-guard.ts
// 실시간 충돌 감지 및 학교/교육청 규칙 검증 엔진 (클라이언트 & 서버 공용)
// ==============================================================================

import { extractGradeFromClassCode } from './constants';
import {
  ConflictItem,
  DayKey,
  FixedBlockConfig,
  TbClass,
  TbCurriculumItem,
  TbDepartment,
  TbRoom,
  TbSlot,
  TbTeacher,
  TermRulesConfig,
} from './types';

export const DEFAULT_TERM_RULES: TermRulesConfig = {
  maxConsecutiveHours: 4,
  theoryConsecutiveRule: 'block',
  lunchAfterPeriod: 4,
  lunchBoundaryRule: 'warn',
};

export interface PlacementCandidate {
  day: DayKey;
  periods: number[];
  teacherIds: string[];
  classCode: string;
  departmentName?: string;
  subjectName: string;
  lessonType: string;
  roomId: string | null;
  coTeachingGroupId?: string | null;
  electiveGroup?: string;
  maxConsecutiveHours?: number;
  ignoreSlotIds?: string[];
}

export interface ConflictContext {
  slots: TbSlot[];
  teachers: TbTeacher[];
  departments: TbDepartment[];
  rooms: TbRoom[];
  fixedBlocks: FixedBlockConfig[];
  classes?: TbClass[];
  curriculumItems?: TbCurriculumItem[];
  rules?: TermRulesConfig;
}

export function parseElectiveGroup(raw?: string): { baseGroup: string; track: string | null } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { baseGroup: '', track: null };
  const colonIdx = trimmed.indexOf('::');
  if (colonIdx !== -1) {
    return {
      baseGroup: trimmed.slice(0, colonIdx).trim(),
      track: trimmed.slice(colonIdx + 2).trim() || null,
    };
  }
  const parenMatch = trimmed.match(/^(.+?)\s*\((\d+|[A-Za-z가-힣]+)\)$/);
  if (parenMatch) {
    return { baseGroup: parenMatch[1].trim(), track: parenMatch[2].trim() };
  }
  const dashMatch = trimmed.match(/^(.+?)-(\d+)$/);
  if (dashMatch) {
    return { baseGroup: dashMatch[1].trim(), track: dashMatch[2].trim() };
  }
  return { baseGroup: trimmed, track: null };
}

/**
 * 특정 교시 블록 배치 시 충돌 및 규칙 위반 여부를 정밀 검사합니다.
 */
export function evaluatePlacementConflicts(
  candidate: PlacementCandidate,
  ctx: ConflictContext
): ConflictItem[] {
  const conflicts: ConflictItem[] = [];
  const ignoreSet = new Set(candidate.ignoreSlotIds || []);
  const activeSlots = ctx.slots.filter((s) => !ignoreSet.has(s.id));

  const teacherMap = new Map(ctx.teachers.map((t) => [t.id, t]));
  const deptMap = new Map(ctx.departments.map((d) => [d.name, d]));
  const roomMap = new Map(ctx.rooms.map((r) => [r.id, r]));
  const classDeptName =
    ctx.classes?.find((c) => c.class_code === candidate.classCode || c.normalized_code === candidate.classCode)
      ?.department_name || candidate.departmentName;
  const rules: TermRulesConfig = { ...DEFAULT_TERM_RULES, ...(ctx.rules || {}) };

  const grade = extractGradeFromClassCode(candidate.classCode);

  for (const period of candidate.periods) {
    let matchedElectiveBlock = false;

    // 1. 학교 공통 고정 블록 검사 (자율·동아리·선택과목 등)
    for (const fb of ctx.fixedBlocks) {
      if (fb.day !== candidate.day) continue;
      const matchesPeriod = fb.period === period || (fb.periods && fb.periods.includes(period));
      const matchesGrade = fb.grades.includes(grade);
      const matchesDept =
        !fb.departments ||
        fb.departments.length === 0 ||
        (classDeptName ? fb.departments.includes(classDeptName) : false);
      if (matchesPeriod && matchesGrade && matchesDept) {
        const isElectiveBlock = fb.blockType === 'elective' || fb.label.includes('선택');
        if (isElectiveBlock) matchedElectiveBlock = true;

        const isAllowedElective = Boolean(candidate.electiveGroup) && isElectiveBlock;
        const isFixedType = candidate.lessonType === '고정블록';
        if (!isAllowedElective && !isFixedType) {
          conflicts.push({
            type: 'fixed_block',
            severity: 'error',
            badge: fb.label.includes('자율')
              ? '자율'
              : fb.label.includes('동아리')
                ? '동아리'
                : isElectiveBlock
                  ? '선택전용'
                  : fb.label.slice(0, 4),
            message: `${candidate.day} ${period}교시는 '${fb.label}' 고정 시간입니다.`,
          });
        }
      }
    }

    // 선택과목 그룹이 지정된 수업의 시간 동기화:
    // 1) 같은 선택군(elective_group)이 이미 다른 과목으로 배치되어 있으면 반드시 그 시간대와 일치해야 함
    // 2) 아직 미배치이고 수업계가 별도로 '선택전용' 고정블록을 걸어둔 경우에만 그 블록 안으로 제한 (없으면 학과 자율 배치)
    const candElective = parseElectiveGroup(candidate.electiveGroup);

    // 선택과목 그룹이 지정된 수업의 시간 동기화:
    // - 같은 선택군(baseGroup)의 다른 트랙(또는 다른 과목)이 열어둔 시간 중 현재 트랙/과목이 아직 안 채운 시간이 있으면 그 시간으로 동기화
    // - 이미 다 맞췄다면 나머지 시수는 새 요일/교시를 자유롭게 열 수 있음
    if (candElective.baseGroup && candidate.lessonType !== '고정블록') {
      const otherGroupSlots = activeSlots.filter((s) => {
        const sg = parseElectiveGroup(s.elective_group);
        if (sg.baseGroup !== candElective.baseGroup) return false;
        return candElective.track ? sg.track !== candElective.track : s.subject_name !== candidate.subjectName;
      });
      if (otherGroupSlots.length > 0) {
        const myPlacedKeys = new Set(
          activeSlots
            .filter((s) => {
              const sg = parseElectiveGroup(s.elective_group);
              if (s.class_code !== candidate.classCode || sg.baseGroup !== candElective.baseGroup) return false;
              return candElective.track ? sg.track === candElective.track : s.subject_name === candidate.subjectName;
            })
            .map((s) => `${s.day_of_week}-${s.period}`)
        );
        const groupTimeKeys = new Set(
          otherGroupSlots.map((s) => `${s.day_of_week}-${s.period}`)
        );
        const unmatchedGroupKeys = Array.from(groupTimeKeys).filter((k) => !myPlacedKeys.has(k));
        if (unmatchedGroupKeys.length > 0 && !unmatchedGroupKeys.includes(`${candidate.day}-${period}`)) {
          const sample = otherGroupSlots[0];
          conflicts.push({
            type: 'fixed_block',
            severity: 'error',
            badge: '선택불일치',
            message: `선택군(${candElective.baseGroup})의 다른 트랙/과목([${sample.subject_name}]) 시간대에 먼저 맞춰 배치해 주세요.`,
            ownerDept: sample.department_name,
            ownerSubject: sample.subject_name,
          });
        }
      } else if (!matchedElectiveBlock) {
        const hasAnyElectiveBlock = ctx.fixedBlocks.some(
          (fb) =>
            (fb.blockType === 'elective' || fb.label.includes('선택')) &&
            fb.grades.includes(grade) &&
            (!fb.departments || fb.departments.length === 0 || (classDeptName ? fb.departments.includes(classDeptName) : false))
        );
        if (hasAnyElectiveBlock) {
          conflicts.push({
            type: 'fixed_block',
            severity: 'error',
            badge: '선택시간외',
            message: `선택과목(${candidate.electiveGroup})은 지정된 선택과목 고정 블록에만 배치할 수 있습니다.`,
          });
        }
      }
    }

    // 2. 교사 중복 검사 (동일 교사 동시 2개 수업 불가)
    for (const tid of candidate.teacherIds) {
      const teacherConflict = activeSlots.find(
        (s) => s.day_of_week === candidate.day && s.period === period && s.teacher_id === tid
      );
      if (teacherConflict) {
        const t = teacherMap.get(tid);
        const dept = deptMap.get(teacherConflict.department_name);
        conflicts.push({
          type: 'teacher',
          severity: 'error',
          badge: '교사중복',
          message: `${t?.name || '교사'} 선생님이 ${candidate.day} ${period}교시에 이미 [${teacherConflict.class_code} ${teacherConflict.subject_name}] 수업이 있습니다.`,
          ownerDept: teacherConflict.department_name,
          ownerTeacher: t?.name,
          ownerPhone: dept?.head_teacher_phone || t?.phone,
          ownerSubject: teacherConflict.subject_name,
        });
      }
    }

    // 3. 학반 중복 검사 (코티칭 그룹 또는 동일 선택과목 그룹은 예외 허용)
    const classSlots = activeSlots.filter(
      (s) =>
        s.day_of_week === candidate.day &&
        s.period === period &&
        s.class_code === candidate.classCode
    );
    for (const cs of classSlots) {
      const sameCoTeach =
        Boolean(candidate.coTeachingGroupId) &&
        cs.co_teaching_group_id === candidate.coTeachingGroupId;
      const csEl = parseElectiveGroup(cs.elective_group);
      const sameElectiveDifferentTrack =
        Boolean(candElective.baseGroup) &&
        csEl.baseGroup === candElective.baseGroup &&
        (!candElective.track || !csEl.track || candElective.track !== csEl.track);
      if (!sameCoTeach && !sameElectiveDifferentTrack) {
        const ownerT = teacherMap.get(cs.teacher_id);
        const dept = deptMap.get(cs.department_name);
        conflicts.push({
          type: 'class',
          severity: 'error',
          badge: '반중복',
          message: `${candidate.classCode} 반은 ${candidate.day} ${period}교시에 [${cs.subject_name}(${ownerT?.name || '미상'})] 수업이 이미 배정되어 있습니다.`,
          ownerDept: cs.department_name,
          ownerTeacher: ownerT?.name,
          ownerPhone: dept?.head_teacher_phone || ownerT?.phone,
          ownerSubject: cs.subject_name,
        });
      }
    }

    // 4. 실습실 / 체육 공간 수용 인원 검사
    if (candidate.roomId) {
      const room = roomMap.get(candidate.roomId);
      if (room) {
        const roomSlots = activeSlots.filter(
          (s) =>
            s.day_of_week === candidate.day &&
            s.period === period &&
            s.room_id === candidate.roomId
        );
        // 코티칭 그룹이 같은 경우 동일 실습실 내 1개 팀으로 계산
        const distinctGroups = new Set(
          roomSlots.map((rs) => rs.co_teaching_group_id || rs.id)
        );
        const incomingKey = candidate.coTeachingGroupId || 'NEW_PLACEMENT';
        const wouldExceed =
          !distinctGroups.has(incomingKey) && distinctGroups.size >= room.capacity;

        if (wouldExceed) {
          const firstSlot = roomSlots[0];
          const ownerT = firstSlot ? teacherMap.get(firstSlot.teacher_id) : undefined;
          const dept = firstSlot ? deptMap.get(firstSlot.department_name) : undefined;
          conflicts.push({
            type: 'room',
            severity: 'error',
            badge: '만석',
            message: `[${room.name}]은(는) ${candidate.day} ${period}교시에 이미 사용 중입니다 (최대 수용 ${room.capacity}반).`,
            ownerDept: firstSlot?.department_name,
            ownerTeacher: ownerT?.name,
            ownerPhone: dept?.head_teacher_phone || ownerT?.phone,
            ownerSubject: firstSlot?.subject_name,
          });
        }
      }
    }
  }

  // 5. 연강 규칙 검사 (이론 연강 금지 / 전문교과 최대 연강 제한)
  const existingSameDayPeriods = activeSlots
    .filter(
      (s) =>
        s.day_of_week === candidate.day &&
        s.class_code === candidate.classCode &&
        s.subject_name === candidate.subjectName
    )
    .map((s) => s.period);

  const combinedPeriods = Array.from(
    new Set([...existingSameDayPeriods, ...candidate.periods])
  ).sort((a, b) => a - b);

  // 연속된 최대 길이 계산
  let maxRun = 1;
  let currentRun = 1;
  for (let i = 1; i < combinedPeriods.length; i++) {
    if (combinedPeriods[i] === combinedPeriods[i - 1] + 1) {
      currentRun += 1;
      maxRun = Math.max(maxRun, currentRun);
    } else {
      currentRun = 1;
    }
  }

  if (candidate.lessonType === '이론' && maxRun >= 2 && rules.theoryConsecutiveRule !== 'allow') {
    conflicts.push({
      type: 'theory_consecutive',
      severity: rules.theoryConsecutiveRule === 'warn' ? 'warning' : 'error',
      badge: '이론연강',
      message: `이론 단독 수업(${candidate.subjectName})은 연강(2시간 이상 연속) 편성이 제한됩니다.`,
    });
  } else if (candidate.lessonType === '이론' && existingSameDayPeriods.length > 0 && maxRun === 1) {
    conflicts.push({
      type: 'same_day_theory',
      severity: 'warning',
      badge: '동일일중복',
      message: `${candidate.classCode} 반의 ${candidate.day}요일에 이미 [${candidate.subjectName}] 이론 수업이 배치되어 있습니다.`,
    });
  } else if (candidate.lessonType === '이론+실습' && maxRun > Math.max(2, rules.maxConsecutiveHours)) {
    conflicts.push({
      type: 'consecutive_limit',
      severity: 'error',
      badge: '연강제한',
      message: `이론+실습 과목 연강 제한(${Math.max(2, rules.maxConsecutiveHours)}시간)을 초과했습니다 (현재 ${maxRun}시간).`,
    });
  } else {
    const limit = Math.max(rules.maxConsecutiveHours, candidate.maxConsecutiveHours ?? 0);
    if (maxRun > limit) {
      conflicts.push({
        type: 'consecutive_limit',
        severity: 'error',
        badge: '연강제한',
        message: `설정된 최대 연강 제한(${limit}시간)을 초과했습니다 (${maxRun}시간).`,
      });
    }
  }

  // 점심시간 경계(예: 4교시 <-> 5교시) 연강 검사
  if (
    rules.lunchBoundaryRule !== 'allow' &&
    combinedPeriods.includes(rules.lunchAfterPeriod) &&
    combinedPeriods.includes(rules.lunchAfterPeriod + 1)
  ) {
    conflicts.push({
      type: 'lunch_boundary',
      severity: rules.lunchBoundaryRule === 'block' ? 'error' : 'warning',
      badge: '점심경계',
      message: `${rules.lunchAfterPeriod}교시와 ${rules.lunchAfterPeriod + 1}교시 사이에는 점심시간이 있어 연강 시 오전/오후로 분리됩니다.`,
    });
  }

  // 6. 학반별 최소 1일 오전(1~4교시) 2시간 이상 비전공 여유 확보 경고
  const days: DayKey[] = ['월', '화', '수', '목', '금'];
  let daysWithTwoAmFree = 0;
  for (const d of days) {
    let busyAm = 0;
    for (const p of [1, 2, 3, 4]) {
      const hasExisting = activeSlots.some(
        (s) => s.day_of_week === d && s.period === p && s.class_code === candidate.classCode
      );
      const hasCandidate = d === candidate.day && candidate.periods.includes(p);
      const isFixed = ctx.fixedBlocks.some(
        (fb) =>
          fb.day === d &&
          fb.grades.includes(grade) &&
          (fb.period === p || (fb.periods && fb.periods.includes(p)))
      );
      if (hasExisting || hasCandidate || isFixed) {
        busyAm += 1;
      }
    }
    if (4 - busyAm >= 2) {
      daysWithTwoAmFree += 1;
    }
  }

  if (daysWithTwoAmFree === 0) {
    conflicts.push({
      type: 'am_margin',
      severity: 'warning',
      badge: '오전여유',
      message: `${candidate.classCode} 반의 모든 요일 오전에 비전공 여유(2시간 이상)가 부족합니다. 보통교과 편성을 위해 최소 1일 오전 2시간 이상 비워두는 것을 권장합니다.`,
    });
  }

  return conflicts;
}

export function getPlacementStatus(conflicts: ConflictItem[]): {
  status: 'ok' | 'warn' | 'blocked';
  badge?: string;
  primaryConflict?: ConflictItem;
} {
  const err = conflicts.find((c) => c.severity === 'error');
  if (err) return { status: 'blocked', badge: err.badge, primaryConflict: err };
  const warn = conflicts.find((c) => c.severity === 'warning');
  if (warn) return { status: 'warn', badge: warn.badge, primaryConflict: warn };
  return { status: 'ok' };
}
