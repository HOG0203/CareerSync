// ==============================================================================
// src/lib/timetable-builder/constants.ts
// 시간표 작성 시스템 공통 상수, 고대비 실습실 팔레트, 유틸리티
// ==============================================================================

import { DayPeriodConfig, FixedBlockConfig } from './types';

export const DEFAULT_PERIOD_CONFIG: DayPeriodConfig[] = [
  { key: '월', periods: 7 },
  { key: '화', periods: 7 },
  { key: '수', periods: 6 },
  { key: '목', periods: 6 },
  { key: '금', periods: 6 },
];

export const DEFAULT_FIXED_BLOCKS: FixedBlockConfig[] = [
  { id: 'mon-1', day: '월', period: 1, label: '자율·자치', grades: [1, 2, 3] },
  { id: 'wed-1-4', day: '수', periods: [1, 2, 3, 4], label: '3학년 선택과목', grades: [3] },
  { id: 'fri-6', day: '금', period: 6, label: '동아리', grades: [1, 2, 3] },
];

export const DEFAULT_ROLE_CREDITS: Record<string, number> = {
  '교무부장': 10,
  '전문부장': 14,
  '산학협력부장': 14,
  '수석교사': 8.5,
  '담임': 1.5,
  '동아리': 0.5,
};

export const DEFAULT_COMMON_GENERAL_SUBJECTS = [
  '국어',
  '수학',
  '영어',
  '통합사회',
  '통합과학',
  '한국사',
] as const;

/**
 * 실습실/체육 공간 자동 배정용 고대비 팔레트
 * - 텍스트 명도 대비가 충분히 확보되고, 인접 색상 간 구분이 뚜렷한 팔레트
 */
export const LAB_HIGH_CONTRAST_PALETTE: { bg: string; text: string; border: string }[] = [
  { bg: '#93C5FD', text: '#0F172A', border: '#1D4ED8' }, // 0: 선명한 파랑
  { bg: '#FDBA74', text: '#431407', border: '#C2410C' }, // 1: 선명한 주황
  { bg: '#6EE7B7', text: '#022C22', border: '#047857' }, // 2: 선명한 초록
  { bg: '#F9A8D4', text: '#500724', border: '#BE185D' }, // 3: 선명한 분홍(마젠타)
  { bg: '#FDE047', text: '#422006', border: '#A16207' }, // 4: 선명한 노랑
  { bg: '#FCA5A5', text: '#450A0A', border: '#B91C1C' }, // 5: 선명한 빨강
  { bg: '#BEF264', text: '#1A2E05', border: '#4D7C0F' }, // 6: 선명한 연두
  { bg: '#5EEAD4', text: '#042F2E', border: '#0F766E' }, // 7: 선명한 청록
  { bg: '#D8B4FE', text: '#3B0764', border: '#7E22CE' }, // 8: 선명한 보라
  { bg: '#FDE68A', text: '#451A03', border: '#B45309' }, // 9: 앰버 골드
  { bg: '#D6D3D1', text: '#1C1917', border: '#57534E' }, // 10: 웜 스톤
  { bg: '#CBD5E1', text: '#0F172A', border: '#334155' }, // 11: 슬레이트 그레이
];

export function getAutoLabColor(index: number, usedBgs?: string[]) {
  if (usedBgs && usedBgs.length > 0) {
    const usedSet = new Set(usedBgs.map((b) => b.toUpperCase()));
    const unused = LAB_HIGH_CONTRAST_PALETTE.find((p) => !usedSet.has(p.bg.toUpperCase()));
    if (unused) return unused;
  }
  return LAB_HIGH_CONTRAST_PALETTE[Math.abs(index) % LAB_HIGH_CONTRAST_PALETTE.length];
}

export const EXCEPTION_REASON_TEMPLATES = [
  '산학겸임교사·시간강사 출강 일정에 따른 집중 편성',
  '실습 공정(가공·조립·측정 등) 연속성 확보 필요',
  '프로젝트 실습 및 자격증 실기 대비 집중 운영',
  '도제/군특성화 교육과정 운영 특성상 연속 편성 불가피',
  '기타 (직접 입력)',
];

export const TEACHER_TYPE_LABELS: Record<string, string> = {
  regular: '교사',
  contract: '교사',
  lecturer: '시간강사',
  industry: '산학겸임',
  placeholder: '가배정',
};

/**
 * 학반 코드에서 학년 숫자 추출 (예: "전기3-1" -> 3, "1-2" -> 1, "차21" -> 2)
 */
export function extractGradeFromClassCode(classCode: string): number {
  const dashMatch = classCode.match(/([1-3])\s*[-]\s*\d+/);
  if (dashMatch) return Number(dashMatch[1]);
  const digitMatch = classCode.match(/([1-3])\d$/);
  if (digitMatch) return Number(digitMatch[1]);
  return 1;
}

/**
 * 학반 코드 정규화 (예: "전기 3-1" -> "3-1", "차31" -> "3-1", "1-2" -> "1-2")
 */
export function normalizeClassCode(classCode: string): string {
  const trimmed = classCode.trim();
  const dashMatch = trimmed.match(/([1-3])\s*[-]\s*(\d+)/);
  if (dashMatch) return `${dashMatch[1]}-${dashMatch[2]}`;
  const twoDigits = trimmed.match(/([1-3])(\d)$/);
  if (twoDigits) return `${twoDigits[1]}-${twoDigits[2]}`;
  return trimmed;
}
