// ==============================================================================
// src/lib/exam-proctor/types.ts
// 시험감독 시간표 자동 배정 및 건물 도면형 시험실 배치도 데이터 모델
// ==============================================================================

export type ProctorSlotMode = 'exam' | 'self_study' | 'none';

export interface ExamProctorDaySchedule {
  date: string; // YYYY-MM-DD (주말 제외)
  activePeriods: number[]; // 결보강 학사일정과 독립적으로 지정 가능한 교시 목록
  periodTimes?: Record<number, string>; // 교시별 시간 라벨 (예: { 1: '09:00~09:50' })
}

export interface BuildingFloorSlot {
  id: string;
  kind: 'exam_room' | 'facility'; // 교실 vs 사무실·특별실(계단·교무실·생활안전부 등)
  span: number; // 가로 칸 너비 (기본 1, 교무실=3 등)
  useAsExamRoom?: boolean; // 이번 시험에서 시험실로 사용 여부 (교실 기본 true/대상학년, 특별실 기본 false)
  // 교실(exam_room) 필드
  classCode?: string; // 응시 학반 코드 또는 별도시험실명 (예: '공11', '기23', '별도시험실')
  physicalRoom?: string; // 평소 교실 (교실 교환 시 표시, 예: '공12')
  grade?: number; // 1, 2, 3 (별도시험실 등 무학년은 0)
  deptName?: string; // 학과명
  proctorCountOverride?: 1 | 2; // 방별 감독 인원 예외
  // 시설(facility) 필드
  facilityLabel?: string; // 예: '계단', '교무실', '생활안전부', '관계회복실'
  // 복도감독 핀 (해당 칸 바로 위에 ①~⑥ 형태로 표시, 2명 초과도 무제한 가능)
  hallPinIndex?: number | null;
}

export interface FloorHallConfig {
  id: string;
  floorName: string; // 예: '4층', '3층', '2층', '별관 2층'
  proctorCount: number; // 0 ~ 10 (2명 초과 복도감독 지원)
  positionLabels?: string[]; // 구역 라벨 (예: ['3층 좌', '3층 중앙', '3층 우'])
  presetProctors?: (string | null)[]; // 사전 매뉴얼 지정 복도감독 (인덱스별)
  slots?: BuildingFloorSlot[]; // 층별 가로 도면 슬롯 (좌 → 우)
}

export interface ExamRoomLayoutItem {
  id: string;
  classCode: string; // 응시 학반 또는 별도시험실명
  grade: number; // 1, 2, 3 (별도시험실 등 무학년은 0)
  deptName?: string; // 학과명 (학과별 시험·자율학습 분기용)
  floorId: string; // 소속 층 ID
  physicalRoom?: string; // 실제 입실 교실 (교실 교환 시 평소 교실명)
  proctorCountOverride?: 1 | 2; // 방별 감독 인원 예외
}

export interface SlotSubjectSetting {
  mode: ProctorSlotMode;
  subjectName: string;
  authorTeachers: string[]; // 출제 대기 교사 목록 (감독 제외, 별도 표기)
  noExamClasses?: string[]; // 예외적으로 미응시(감독 없음) 처리할 특정 학반
}

export interface ExamProctorConfig {
  examId: string;
  examName: string;
  startDate: string;
  endDate: string;
  targetGrades: number[];
  defaultPeriodTimes?: Record<number, string>; // 기본 교시별 시간 (일괄 적용 및 신규 날짜 기본값)
  daySchedules: ExamProctorDaySchedule[];
  proctorsPerRoom: 1 | 2; // 시험 교시 교실 감독 인원 (1: 정감독, 2: 정+부감독)
  selfStudyProctorsPerRoom: 0 | 1 | 2; // 자율학습 교시 교실 감독 인원
  selfStudyAssignHall: boolean; // 자율학습 교시 복도감독 배치 여부
  leftDirectionLabel?: string; // 예: '← 음악실 방향'
  rightDirectionLabel?: string; // 예: '축구장 방향 →'
  floors: FloorHallConfig[];
  dailyFloorLayouts?: Record<string, FloorHallConfig[]>; // 날짜별 개별 도면 오버라이드 (첫날 가져오기 지원)
  roomLayouts?: ExamRoomLayoutItem[]; // 하위 호환용
  dailyRoomLayouts?: Record<string, ExamRoomLayoutItem[]>; // 하위 호환용
  avoidHomeroom: boolean; // 담임 반 감독 배제 여부 (기본: false)
  avoidConsecutive: boolean; // 연속 교시 감독 금지 여부
  maxProctoringPerDay: number | null; // 1일 최대 감독 교시 수 (null: 제한 없음)
  balanceByDailyAverage?: boolean; // 일별 평균 감독 횟수 기준 균등 편성 (기본: true)
  countNonExamClassInLoad?: boolean; // 비시험 학년 수업 교시도 감독 횟수에 합산해 균등 배분 (기본: true)
  excludedTeachers: string[]; // 전체 기간 감독 제외 교사명
  extraTeachers: string[]; // 시간표 외 추가 투입 교사명
  subOnlyTeachers?: string[]; // 정감독 제외 교사명 (부감독 또는 부+자율만 배정)
  subOnlyAllowSelfStudy?: boolean; // 정감독 제외 교사에게 자율학습 감독 허용 여부 (기본: true)
  hallProctorPool?: string[]; // 복도감독 풀 교사명 (비어있으면 전체 가능 교사 대상)
  customRooms?: string[]; // 하위 호환용
  excludedRooms?: string[]; // 하위 호환용
  dailyAbsentTeachers: Record<string, string[]>; // 날짜별(YYYY-MM-DD) 수동 출장·연가 제외
  slotAbsentTeachers: Record<string, string[]>; // 일자_교시별(YYYY-MM-DD_period) 반일 출장·조퇴 제외
  overrideNonExamSlots?: Record<string, string[]>; // 일자_교시별 타학년 수업 예외(체험학습 등) 감독 허용 교사명
  // 키: `${date}_${period}_${grade}` (기본) 또는 `${date}_${period}_${grade}_${deptName}` (학과별)
  slotSubjects: Record<string, SlotSubjectSetting>;
}

export interface RoomProctorAssignment {
  date: string;
  period: number;
  classCode: string;
  grade: number;
  deptName?: string;
  floorId?: string;
  physicalRoom?: string;
  mode: ProctorSlotMode;
  subjectName?: string;
  mainProctor: string | null;
  subProctor?: string | null;
  locked?: boolean;
}

export interface HallProctorAssignment {
  date: string;
  period: number;
  floorId: string;
  floorName: string;
  proctors: string[]; // 길이: 0 ~ N (2명 초과 가능)
  locked?: boolean;
}

export interface ExamProctorPlan {
  examId: string;
  academicYear: number;
  config: ExamProctorConfig;
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
  isPublishedToShare: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface TeacherProctorStats {
  teacherName: string;
  totalCount: number;
  mainCount: number;
  subCount: number;
  selfStudyCount: number;
  hallCount: number;
  authorCount: number;
  dailyCounts: Record<string, number>;
}

export interface ProctorCandidateInfo {
  teacherName: string;
  isAvailable: boolean;
  reasons: string[];
  totalCount: number;
  roleCount: number;
  dayCount: number;
}

export interface DailyProctorSharePayload {
  date: string;
  dayOfWeek: string;
  examName: string | null;
  isPublished: boolean;
  daySchedule?: ExamProctorDaySchedule;
  leftDirectionLabel?: string;
  rightDirectionLabel?: string;
  floors: FloorHallConfig[];
  roomLayouts: ExamRoomLayoutItem[];
  roomAssignments: RoomProctorAssignment[];
  hallAssignments: HallProctorAssignment[];
  authorWaitingByPeriod: Record<
    number,
    { grade: number; deptName?: string; subjectName: string; teachers: string[] }[]
  >;
}
