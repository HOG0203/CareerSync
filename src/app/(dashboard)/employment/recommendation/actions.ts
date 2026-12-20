'use server';

// ==============================================================================
// src/app/(dashboard)/employment/recommendation/actions.ts
// 학교장추천대상자 선정 시스템 Server Actions
// (배점: NCS 30점 + 교과성적 30점 + 옥저인재인증 30점 + 면접 10점 = 총 100점 만점)
// (성적 기준: 9등급제/5등급제 선택, 기존 석차등급 우선 적용, 예체능/외국어 제외)
// ==============================================================================

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/data';
import { getSystemSettings } from '@/app/(dashboard)/admin/settings/actions';
import { getCachedCertificationSummaryList } from '@/app/(dashboard)/admin/certification/actions';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';

import {
  GradeExclusionRules,
  DEFAULT_GRADE_RULES,
  EvaluationWeightsConfig,
  DEFAULT_EVALUATION_WEIGHTS,
  CandidateScoreRecord,
  RecommendationSession
} from './types';

/**
 * 학생 후보자의 배점 및 환산 점수 자동 계산 헬퍼
 */
function computeCandidateScores(
  cand: CandidateScoreRecord,
  schoolOriginal: number,
  schoolAverageGrade: number,
  certOriginal: number,
  weights: EvaluationWeightsConfig = DEFAULT_EVALUATION_WEIGHTS,
  overrides?: { ncsScore?: number | null; interviewScore?: number | null; bonusScore?: number | null; remarks?: string }
): void {
  const useSchool = weights.useSchoolScore !== false;
  const useCert = weights.useCertScore !== false;
  const useNcs = weights.useNcs !== false;
  const useInt = weights.useInterview !== false;
  const useBonus = weights.useBonusScore === true;

  const schoolMax = weights.schoolScoreMax ?? 30;
  const certMax = weights.certScoreMax ?? 30;
  const ncsMax = weights.ncsMax ?? 30;
  const intMax = weights.interviewMax ?? 10;
  const bonusMax = weights.bonusScoreMax ?? 5;

  // NCS 점수 처리
  let ncsScore = overrides?.ncsScore !== undefined ? overrides.ncsScore : cand.ncsScore;
  if (!useNcs) {
    ncsScore = null;
  } else if (ncsScore !== null && ncsScore !== undefined) {
    ncsScore = Math.min(ncsMax, Math.max(0, parseFloat(Number(ncsScore).toFixed(2))));
  } else {
    ncsScore = null;
  }

  // 면접 점수 처리
  let interviewScore = overrides?.interviewScore !== undefined ? overrides.interviewScore : cand.interviewScore;
  if (!useInt) {
    interviewScore = null;
  } else if (interviewScore !== null && interviewScore !== undefined) {
    interviewScore = Math.min(intMax, Math.max(0, parseFloat(Number(interviewScore).toFixed(2))));
  } else {
    interviewScore = null;
  }

  // 가산점 처리
  let bonusScore = overrides?.bonusScore !== undefined ? overrides.bonusScore : (cand.bonusScore ?? null);
  if (!useBonus) {
    bonusScore = null;
  } else if (bonusScore !== null && bonusScore !== undefined) {
    bonusScore = Math.min(bonusMax, Math.max(0, parseFloat(Number(bonusScore).toFixed(2))));
  } else {
    bonusScore = null;
  }

  // 교과성적 환산
  cand.schoolAverageGrade = schoolAverageGrade;
  cand.schoolScoreOriginal = schoolOriginal;
  cand.schoolScoreConverted = useSchool
    ? parseFloat(((schoolOriginal * schoolMax) / 100).toFixed(2))
    : 0;

  // 옥저인재인증 환산
  cand.certScoreOriginal = certOriginal;
  cand.certScoreConverted = useCert
    ? parseFloat(((certOriginal * certMax) / 100).toFixed(2))
    : 0;

  cand.ncsScore = ncsScore;
  cand.interviewScore = interviewScore;
  cand.bonusScore = bonusScore;

  if (overrides?.remarks !== undefined) {
    cand.remarks = overrides.remarks;
  }

  const ncsVal = useNcs ? (ncsScore || 0) : 0;
  const schoolVal = useSchool ? (cand.schoolScoreConverted || 0) : 0;
  const certVal = useCert ? (cand.certScoreConverted || 0) : 0;
  const intVal = useInt ? (interviewScore || 0) : 0;
  const bonusVal = useBonus ? (bonusScore || 0) : 0;

  cand.totalScore = (ncsScore !== null || interviewScore !== null || (useBonus && bonusScore !== null) || schoolVal > 0 || certVal > 0)
    ? parseFloat((ncsVal + schoolVal + certVal + intVal + bonusVal).toFixed(2))
    : null;
}

const SESSIONS_STORE_KEY = 'principal_recommendation_sessions';

// ------------------------------------------------------------------------------
// 교과목 분류 및 제외 판별 헬퍼 함수
// ------------------------------------------------------------------------------
function isArtsOrPhysical(name: string): boolean {
  if (!name) return false;
  const n = name.replace(/\s+/g, '');
  const keywords = ['체육', '체조', '운동', '스포츠', '축구', '육상', '음악', '미술', '창작', '건강'];
  return keywords.some(k => n.includes(k));
}

function isSecondForeignOrHanja(name: string): boolean {
  if (!name) return false;
  const n = name.replace(/\s+/g, '');
  const keywords = ['일본어', '중국어', '한문', '독일어', '프랑스어', '스페인어', '러시아어', '베트남어'];
  return keywords.some(k => n.includes(k));
}

function isKorean(name: string): boolean {
  if (!name) return false;
  const n = name.replace(/\s+/g, '');
  const keywords = ['국어', '문학', '독서', '화법', '작문', '언어와', '고전'];
  return keywords.some(k => n.includes(k));
}

function isMath(name: string): boolean {
  if (!name) return false;
  const n = name.replace(/\s+/g, '');
  const keywords = ['수학', '미적분', '기하', '확률'];
  return keywords.some(k => n.includes(k));
}

function isEnglish(name: string): boolean {
  if (!name) return false;
  return name.includes('영어');
}

function isGeneralSubject(name: string): boolean {
  if (!name) return false;
  if (isKorean(name) || isMath(name) || isEnglish(name)) return true;
  const n = name.replace(/\s+/g, '');
  const generalKeywords = ['사회', '역사', '도덕', '과학', '물리', '화학', '생명', '지구', '한국사', '통합사회', '통합과학', '기술·가정', '정보'];
  return generalKeywords.some(k => n.includes(k));
}

/**
 * 여러 학생들의 교과 성적을 지정된 기준(9등급제/5등급제, 기존등급우선, 제외규칙)에 맞춰 일괄 계산
 */
export async function batchCalculateStudentSchoolScores(
  studentIds: string[],
  rules?: GradeExclusionRules
): Promise<Record<string, { schoolOriginal: number; schoolConverted: number; schoolAverageGrade: number }>> {
  try {
    const supabase = createAdminClient();
    const effectiveRules: GradeExclusionRules = {
      ...DEFAULT_GRADE_RULES,
      ...(rules || {})
    };

    const is9Scale = effectiveRules.gradeScale !== '5_scale';
    const preferRankGrade = effectiveRules.preferRankGrade ?? true;

    // 15명 단위 청크 조회
    const chunkSize = 15;
    const chunks: string[][] = [];
    for (let i = 0; i < studentIds.length; i += chunkSize) {
      chunks.push(studentIds.slice(i, i + chunkSize));
    }

    const scorePromises = chunks.map(chunk =>
      supabase
        .from('student_scores')
        .select('student_id, grade, semester, subject, credits, achievement, rank_grade')
        .in('student_id', chunk)
    );

    const scoreResults = await Promise.all(scorePromises);
    const scoresByStudent: Record<string, any[]> = {};
    scoreResults.forEach(r => {
      (r.data || []).forEach((sc: any) => {
        if (!scoresByStudent[sc.student_id]) scoresByStudent[sc.student_id] = [];
        scoresByStudent[sc.student_id].push(sc);
      });
    });

    const resultMap: Record<string, { schoolOriginal: number; schoolConverted: number; schoolAverageGrade: number }> = {};

    studentIds.forEach(id => {
      const sList = scoresByStudent[id] || [];
      let totalGradeWeighted = 0;
      let totalCredits = 0;

      sList.forEach(sc => {
        // 학기 필터 (5개 학기 제한 시 3-2 이상 제외)
        if (effectiveRules.targetSemesters === 'five_semesters') {
          if (sc.grade > 3 || (sc.grade === 3 && sc.semester > 1)) return;
        }

        const sub = sc.subject || '';
        if (effectiveRules.excludeArts && isArtsOrPhysical(sub)) return;
        if (effectiveRules.excludeSecondLang && isSecondForeignOrHanja(sub)) return;
        if (effectiveRules.excludePF && sc.achievement?.toUpperCase() === 'P') return;

        if (effectiveRules.subjectGroup === 'kem') {
          if (!isKorean(sub) && !isMath(sub) && !isEnglish(sub)) return;
        } else if (effectiveRules.subjectGroup === 'general') {
          if (!isGeneralSubject(sub)) return;
        } else if (effectiveRules.subjectGroup === 'vocational') {
          if (isGeneralSubject(sub)) return;
        }

        const credits = sc.credits ? Number(sc.credits) : 0;
        if (credits <= 0) return;

        let subjectGrade: number | null = null;
        const hasRankGrade = sc.rank_grade && !isNaN(Number(sc.rank_grade));

        // 🎯 1. 기존 데이터에 석차등급이 있는 경우 우선 적용할 것인지 판별
        if (preferRankGrade && hasRankGrade) {
          const rg = Number(sc.rank_grade);
          if (is9Scale) {
            subjectGrade = Math.min(9, Math.max(1, rg));
          } else {
            // 5등급제 환산: 1~2->1, 3~4->2, 5~6->3, 7~8->4, 9->5
            subjectGrade = rg <= 2 ? 1 : rg <= 4 ? 2 : rg <= 6 ? 3 : rg <= 8 ? 4 : 5;
          }
        } else {
          // 🎯 2. 성취도(A, B, C, D, E) 기준 등급 산출
          // 9등급제: A=1, B=3, C=5, D=7, E=9
          // 5등급제: A=1, B=2, C=3, D=4, E=5
          const ach = sc.achievement?.toUpperCase();
          if (is9Scale) {
            const map9: Record<string, number> = { A: 1, B: 3, C: 5, D: 7, E: 9 };
            if (ach && map9[ach]) subjectGrade = map9[ach];
            else if (hasRankGrade) subjectGrade = Math.min(9, Math.max(1, Number(sc.rank_grade)));
          } else {
            const map5: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5 };
            if (ach && map5[ach]) subjectGrade = map5[ach];
            else if (hasRankGrade) {
              const rg = Number(sc.rank_grade);
              subjectGrade = rg <= 2 ? 1 : rg <= 4 ? 2 : rg <= 6 ? 3 : rg <= 8 ? 4 : 5;
            }
          }
        }

        if (subjectGrade !== null) {
          totalGradeWeighted += subjectGrade * credits;
          totalCredits += credits;
        }
      });

      if (totalCredits > 0) {
        const avgGrade = parseFloat((totalGradeWeighted / totalCredits).toFixed(2));
        const maxGrade = is9Scale ? 9 : 5;
        // 1.00등급 = 100점 만점, 최저등급(9 또는 5) = 0점
        const original = parseFloat((Math.max(0, Math.min(100, 100 - (avgGrade - 1) * (100 / (maxGrade - 1))))).toFixed(2));
        const converted = parseFloat((original * 0.3).toFixed(2));
        resultMap[id] = { schoolOriginal: original, schoolConverted: converted, schoolAverageGrade: avgGrade };
      } else {
        resultMap[id] = { schoolOriginal: 0, schoolConverted: 0, schoolAverageGrade: 0 };
      }
    });

    return resultMap;
  } catch (err) {
    console.error('batchCalculateStudentSchoolScores error:', err);
    return {};
  }
}

/**
 * 추천 선발 세션 목록 조회 (unstable_cache 적용)
 */
export const getRecommendationSessions = unstable_cache(
  async (): Promise<RecommendationSession[]> => {
    try {
      const supabase = createAdminClient();
      const { data } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', SESSIONS_STORE_KEY)
        .maybeSingle();

      const sessions = (data?.value as RecommendationSession[]) || [];
      return Array.isArray(sessions) ? sessions : [];
    } catch (err) {
      console.error('getRecommendationSessions error:', err);
      return [];
    }
  },
  ['recommendation_sessions_cache'],
  {
    tags: ['recommendation_sessions_cache'],
    revalidate: 86400,
  }
);

async function ensureRecommendationStaffAccess(): Promise<{ ok: boolean; error?: string }> {
  const profile = await getCurrentUserProfile();
  if (!profile || (profile.role !== 'admin' && profile.role !== 'teacher')) {
    return { ok: false, error: '교직원 및 관리자 권한이 필요합니다.' };
  }
  return { ok: true };
}

/**
 * 추천 선발 세션 생성 또는 수정 (성적 규칙 변경 시 후보자 성적 자동 재계산)
 */
export async function saveRecommendationSession(
  sessionData: Partial<RecommendationSession> & { id?: string; title: string }
): Promise<{ success: boolean; session?: RecommendationSession; error?: string }> {
  try {
    const auth = await ensureRecommendationStaffAccess();
    if (!auth.ok) return { success: false, error: auth.error };

    const supabase = createAdminClient();
    const sessions = await getRecommendationSessions();
    const now = new Date().toISOString();

    let targetSession: RecommendationSession;

    const gradeRules: GradeExclusionRules = {
      ...DEFAULT_GRADE_RULES,
      ...(sessionData.gradeRules || {})
    };

    const evaluationWeights: EvaluationWeightsConfig = {
      ...DEFAULT_EVALUATION_WEIGHTS,
      ...(sessionData.evaluationWeights || {})
    };

    if (sessionData.id) {
      const idx = sessions.findIndex(s => s.id === sessionData.id);
      if (idx === -1) {
        return { success: false, error: '수정할 세션을 찾을 수 없습니다.' };
      }
      targetSession = {
        ...sessions[idx],
        title: sessionData.title.trim(),
        targetGrade: sessionData.targetGrade || sessions[idx].targetGrade || 3,
        recommendationQuota: sessionData.recommendationQuota || sessions[idx].recommendationQuota || 5,
        description: sessionData.description !== undefined ? sessionData.description : sessions[idx].description,
        gradeRules,
        evaluationWeights,
        updatedAt: now,
      };

      // 규칙이나 배점이 변경되었을 수 있으므로 기존 등록된 후보자들의 성적 및 총점 자동 재산출
      const studentIds = Object.keys(targetSession.candidates || {});
      if (studentIds.length > 0) {
        const recomputedScores = await batchCalculateStudentSchoolScores(studentIds, gradeRules);
        studentIds.forEach(id => {
          const cand = targetSession.candidates[id];
          if (!cand) return;
          const score = recomputedScores[id];
          const schoolOriginal = score ? score.schoolOriginal : (cand.schoolScoreOriginal || 0);
          const schoolAvg = score ? score.schoolAverageGrade : (cand.schoolAverageGrade || 0);
          const certOrig = cand.certScoreOriginal || 0;

          computeCandidateScores(cand, schoolOriginal, schoolAvg, certOrig, evaluationWeights);
        });
      }

      sessions[idx] = targetSession;
    } else {
      targetSession = {
        id: `rec-session-${Date.now()}`,
        title: sessionData.title.trim(),
        targetGrade: sessionData.targetGrade || 3,
        recommendationQuota: sessionData.recommendationQuota || 5,
        description: sessionData.description || '',
        gradeRules,
        evaluationWeights,
        createdAt: now,
        updatedAt: now,
        candidates: {}
      };
      sessions.unshift(targetSession);
    }

    const { error } = await supabase.from('system_settings').upsert({
      key: SESSIONS_STORE_KEY,
      value: sessions,
      updated_at: now
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag('recommendation_sessions_cache');
    revalidatePath('/employment/recommendation');
    return { success: true, session: targetSession };
  } catch (err: any) {
    console.error('saveRecommendationSession error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 추천 선발 세션 삭제
 */
export async function deleteRecommendationSession(
  sessionId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const auth = await ensureRecommendationStaffAccess();
    if (!auth.ok) return { success: false, error: auth.error };

    const supabase = createAdminClient();
    const sessions = await getRecommendationSessions();
    const filtered = sessions.filter(s => s.id !== sessionId);

    const { error } = await supabase.from('system_settings').upsert({
      key: SESSIONS_STORE_KEY,
      value: filtered,
      updated_at: new Date().toISOString()
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag('recommendation_sessions_cache');
    revalidatePath('/employment/recommendation');
    return { success: true };
  } catch (err: any) {
    console.error('deleteRecommendationSession error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 대상 학년 학생 목록 조회 (후보자 추가 모달용, unstable_cache 적용)
 */
export const getAvailableStudentsForRecommendation = unstable_cache(
  async (targetGrade: number = 3) => {
    try {
      const supabase = createAdminClient();
      const settings = await getSystemSettings();
      const baseYear = settings.baseYear || 2026;
      const targetGradYear = baseYear + (4 - targetGrade);

      const { data: students, error } = await supabase
        .from('students')
        .select('id, student_id, student_name, student_number, class_info, major, graduation_year')
        .eq('graduation_year', targetGradYear)
        .order('major', { ascending: true })
        .order('class_info', { ascending: true })
        .order('student_number', { ascending: true });

      if (error) {
        console.error('getAvailableStudents error:', error);
        return [];
      }

      return students || [];
    } catch (err) {
      console.error('getAvailableStudents error:', err);
      return [];
    }
  },
  ['available_students_recommendation_cache'],
  {
    tags: ['students'],
    revalidate: 86400,
  }
);

/**
 * 학생들의 기존 [성적(30점 만점, 규칙 적용)] 및 [옥저인재인증(30점 만점)] 점수 자동 계산 조회
 */
export async function fetchStudentBaseScores(
  studentIds: string[],
  targetGrade: number = 3,
  rules?: GradeExclusionRules
): Promise<Record<string, { schoolOriginal: number; schoolConverted: number; schoolAverageGrade: number; certOriginal: number; certConverted: number }>> {
  try {
    const settings = await getSystemSettings();
    const baseYear = settings.baseYear || 2026;

    // 1. 성적 점수: 공고별 제외 규칙을 적용하여 계산
    const schoolScores = await batchCalculateStudentSchoolScores(studentIds, rules);

    // 2. 옥저인재인증점수(100점 만점) 조회 (getCachedCertificationSummaryList)
    const certList = await getCachedCertificationSummaryList(targetGrade, baseYear);
    const certMap = new Map<string, number>();
    certList.forEach(c => certMap.set(c.studentId, c.totalScore));

    const result: Record<string, { schoolOriginal: number; schoolConverted: number; schoolAverageGrade: number; certOriginal: number; certConverted: number }> = {};

    studentIds.forEach(id => {
      const sScore = schoolScores[id] || { schoolOriginal: 0, schoolConverted: 0, schoolAverageGrade: 0 };
      const certOriginal = certMap.has(id) ? Number(certMap.get(id)) : 0;
      const certConverted = parseFloat((certOriginal * 0.3).toFixed(2));

      result[id] = {
        schoolOriginal: sScore.schoolOriginal,
        schoolConverted: sScore.schoolConverted,
        schoolAverageGrade: sScore.schoolAverageGrade,
        certOriginal,
        certConverted
      };
    });

    return result;
  } catch (err) {
    console.error('fetchStudentBaseScores error:', err);
    return {};
  }
}

/**
 * 세션에 희망 학생 추가 (제외 규칙이 적용된 성적 30점 및 옥저인증 30점 자동 환산, 선택적 초기 점수 반영)
 */
export async function addCandidatesToSession(
  sessionId: string,
  studentIds: string[],
  initialScores?: Record<string, { ncsScore?: number | null; interviewScore?: number | null; bonusScore?: number | null; remarks?: string }>
): Promise<{ success: boolean; session?: RecommendationSession; error?: string }> {
  try {
    const auth = await ensureRecommendationStaffAccess();
    if (!auth.ok) return { success: false, error: auth.error };

    const supabase = createAdminClient();
    const sessions = await getRecommendationSessions();
    const idx = sessions.findIndex(s => s.id === sessionId);
    if (idx === -1) {
      return { success: false, error: '세션을 찾을 수 없습니다.' };
    }

    const session = sessions[idx];
    const targetGrade = session.targetGrade || 3;
    const rules = session.gradeRules || DEFAULT_GRADE_RULES;
    const weights = session.evaluationWeights || DEFAULT_EVALUATION_WEIGHTS;

    // 1. 학생 기본 정보 조회
    const { data: students, error: stErr } = await supabase
      .from('students')
      .select('id, student_name, student_number, class_info, major, graduation_year')
      .in('id', studentIds);

    if (stErr || !students) {
      return { success: false, error: stErr?.message || '학생 정보를 불러오지 못했습니다.' };
    }

    // 2. 학생 성적(규칙 적용) 및 옥저인재인증 점수 자동 연동
    const baseScores = await fetchStudentBaseScores(studentIds, targetGrade, rules);
    const now = new Date().toISOString();

    students.forEach(st => {
      const existing = session.candidates[st.id];
      const score = baseScores[st.id] || { schoolOriginal: 0, schoolConverted: 0, schoolAverageGrade: 0, certOriginal: 0, certConverted: 0 };
      const override = initialScores?.[st.id];

      const candRecord: CandidateScoreRecord = existing || {
        studentId: st.id,
        studentName: st.student_name,
        studentNumber: st.student_number,
        major: st.major,
        classInfo: st.class_info,
        graduationYear: st.graduation_year,
        ncsScore: null,
        interviewScore: null,
        schoolAverageGrade: score.schoolAverageGrade,
        schoolScoreOriginal: score.schoolOriginal,
        schoolScoreConverted: 0,
        certScoreOriginal: score.certOriginal,
        certScoreConverted: 0,
        totalScore: null,
        remarks: '',
        addedAt: now
      };

      computeCandidateScores(
        candRecord,
        score.schoolOriginal,
        score.schoolAverageGrade,
        score.certOriginal,
        weights,
        override
      );

      session.candidates[st.id] = candRecord;
    });

    session.updatedAt = now;
    sessions[idx] = session;

    const { error } = await supabase.from('system_settings').upsert({
      key: SESSIONS_STORE_KEY,
      value: sessions,
      updated_at: now
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag('recommendation_sessions_cache');
    revalidatePath('/employment/recommendation');
    return { success: true, session };
  } catch (err: any) {
    console.error('addCandidatesToSession error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 후보 학생 제거
 */
export async function removeCandidateFromSession(
  sessionId: string,
  studentId: string
): Promise<{ success: boolean; session?: RecommendationSession; error?: string }> {
  try {
    const auth = await ensureRecommendationStaffAccess();
    if (!auth.ok) return { success: false, error: auth.error };

    const supabase = createAdminClient();
    const sessions = await getRecommendationSessions();
    const idx = sessions.findIndex(s => s.id === sessionId);
    if (idx === -1) {
      return { success: false, error: '세션을 찾을 수 없습니다.' };
    }

    const session = sessions[idx];
    delete session.candidates[studentId];
    session.updatedAt = new Date().toISOString();
    sessions[idx] = session;

    const { error } = await supabase.from('system_settings').upsert({
      key: SESSIONS_STORE_KEY,
      value: sessions,
      updated_at: session.updatedAt
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag('recommendation_sessions_cache');
    revalidatePath('/employment/recommendation');
    return { success: true, session };
  } catch (err: any) {
    console.error('removeCandidateFromSession error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 여러 학생 점수 일괄 저장
 */
export async function bulkSaveCandidateScores(
  sessionId: string,
  updates: { studentId: string; ncsScore?: number | null; interviewScore?: number | null; bonusScore?: number | null; remarks?: string }[]
): Promise<{ success: boolean; session?: RecommendationSession; error?: string }> {
  try {
    const auth = await ensureRecommendationStaffAccess();
    if (!auth.ok) return { success: false, error: auth.error };

    const supabase = createAdminClient();
    const sessions = await getRecommendationSessions();
    const idx = sessions.findIndex(s => s.id === sessionId);
    if (idx === -1) {
      return { success: false, error: '세션을 찾을 수 없습니다.' };
    }

    const session = sessions[idx];
    const weights = session.evaluationWeights || DEFAULT_EVALUATION_WEIGHTS;
    const ncsMax = weights.ncsMax ?? 30;
    const intMax = weights.interviewMax ?? 10;
    const bonusMax = weights.bonusScoreMax ?? 5;
    const useNcs = weights.useNcs !== false;
    const useInt = weights.useInterview !== false;
    const useBonus = weights.useBonusScore === true;

    updates.forEach(u => {
      const cand = session.candidates[u.studentId];
      if (!cand) return;

      let newNcs = cand.ncsScore;
      let newInt = cand.interviewScore;
      let newBonus = cand.bonusScore ?? null;

      if (u.ncsScore !== undefined) {
        newNcs = (useNcs && u.ncsScore !== null) ? Math.min(ncsMax, Math.max(0, parseFloat(Number(u.ncsScore).toFixed(2)))) : null;
      }
      if (u.interviewScore !== undefined) {
        newInt = (useInt && u.interviewScore !== null) ? Math.min(intMax, Math.max(0, parseFloat(Number(u.interviewScore).toFixed(2)))) : null;
      }
      if (u.bonusScore !== undefined) {
        newBonus = (useBonus && u.bonusScore !== null) ? Math.min(bonusMax, Math.max(0, parseFloat(Number(u.bonusScore).toFixed(2)))) : null;
      }
      if (u.remarks !== undefined) {
        cand.remarks = u.remarks;
      }

      computeCandidateScores(
        cand,
        cand.schoolScoreOriginal || 0,
        cand.schoolAverageGrade || 0,
        cand.certScoreOriginal || 0,
        weights,
        { ncsScore: newNcs, interviewScore: newInt, bonusScore: newBonus }
      );
    });

    session.updatedAt = new Date().toISOString();
    sessions[idx] = session;

    const { error } = await supabase.from('system_settings').upsert({
      key: SESSIONS_STORE_KEY,
      value: sessions,
      updated_at: session.updatedAt
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag('recommendation_sessions_cache');
    revalidatePath('/employment/recommendation');
    return { success: true, session };
  } catch (err: any) {
    console.error('bulkSaveCandidateScores error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 세션의 모든 후보자 성적 점수 재계산
 */
export async function recalculateSessionScoresAction(
  sessionId: string
): Promise<{ success: boolean; session?: RecommendationSession; error?: string }> {
  try {
    const auth = await ensureRecommendationStaffAccess();
    if (!auth.ok) return { success: false, error: auth.error };

    const supabase = createAdminClient();
    const sessions = await getRecommendationSessions();
    const idx = sessions.findIndex(s => s.id === sessionId);
    if (idx === -1) {
      return { success: false, error: '세션을 찾을 수 없습니다.' };
    }

    const session = sessions[idx];
    const rules = session.gradeRules || DEFAULT_GRADE_RULES;
    const weights = session.evaluationWeights || DEFAULT_EVALUATION_WEIGHTS;
    const studentIds = Object.keys(session.candidates || {});

    if (studentIds.length > 0) {
      const recomputed = await batchCalculateStudentSchoolScores(studentIds, rules);
      studentIds.forEach(id => {
        const cand = session.candidates[id];
        if (!cand) return;
        const score = recomputed[id];
        const schoolOriginal = score ? score.schoolOriginal : (cand.schoolScoreOriginal || 0);
        const schoolAvg = score ? score.schoolAverageGrade : (cand.schoolAverageGrade || 0);
        const certOrig = cand.certScoreOriginal || 0;

        computeCandidateScores(cand, schoolOriginal, schoolAvg, certOrig, weights);
      });
    }

    session.updatedAt = new Date().toISOString();
    sessions[idx] = session;

    const { error } = await supabase.from('system_settings').upsert({
      key: SESSIONS_STORE_KEY,
      value: sessions,
      updated_at: session.updatedAt
    });

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag('recommendation_sessions_cache');
    revalidatePath('/employment/recommendation');
    return { success: true, session };
  } catch (err: any) {
    console.error('recalculateSessionScoresAction error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 공식 심사 결과표 엑셀 내보내기 (ExcelJS 기반 고품질 셀 서식 적용)
 */
export async function exportRecommendationExcelAction(
  sessionId: string
): Promise<{ success: boolean; base64?: string; fileName?: string; error?: string }> {
  try {
    const sessions = await getRecommendationSessions();
    const session = sessions.find(s => s.id === sessionId);
    if (!session) {
      return { success: false, error: '세션을 찾을 수 없습니다.' };
    }

    const candidates = Object.values(session.candidates).sort((a, b) => {
      const tA = a.totalScore ?? -1;
      const tB = b.totalScore ?? -1;
      if (tB !== tA) return tB - tA;

      const nA = a.ncsScore ?? -1;
      const nB = b.ncsScore ?? -1;
      if (nB !== nA) return nB - nA;

      const sA = a.schoolScoreConverted ?? -1;
      const sB = b.schoolScoreConverted ?? -1;
      if (sB !== sA) return sB - sA;

      const cA = a.certScoreConverted ?? -1;
      const cB = b.certScoreConverted ?? -1;
      return cB - cA;
    });

    const quota = session.recommendationQuota || 5;
    const rules = session.gradeRules || DEFAULT_GRADE_RULES;
    const scaleName = rules.gradeScale === '5_scale' ? '5등급제' : '9등급제';

    const wb = new ExcelJS.Workbook();
    wb.creator = '대구공업고등학교 산학취업부';
    wb.lastModifiedBy = '대구공업고등학교';
    wb.created = new Date();
    wb.modified = new Date();

    const ws = wb.addWorksheet('학교장추천심사결과', {
      views: [{ showGridLines: true }],
      pageSetup: {
        orientation: 'landscape',
        paperSize: 9, // A4
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      }
    });

    const weights = session.evaluationWeights || DEFAULT_EVALUATION_WEIGHTS;
    const useBonus = weights.useBonusScore === true;
    const bonusMax = weights.bonusScoreMax ?? 5;

    const parts: string[] = [];
    if (weights.useNcs) parts.push(`NCS 시험 ${weights.ncsMax}점`);
    if (weights.useSchoolScore) parts.push(`교과성적 ${weights.schoolScoreMax}점`);
    if (weights.useCertScore) parts.push(`옥저인재인증 ${weights.certScoreMax}점`);
    if (weights.useInterview) parts.push(`면접점수 ${weights.interviewMax}점`);
    if (useBonus) parts.push(`가산점 ${bonusMax}점`);

    const totalMax = (weights.useNcs ? weights.ncsMax : 0) +
                     (weights.useSchoolScore ? weights.schoolScoreMax : 0) +
                     (weights.useCertScore ? weights.certScoreMax : 0) +
                     (weights.useInterview ? weights.interviewMax : 0) +
                     (useBonus ? bonusMax : 0);
    const weightDesc = `배점: ${parts.join(' + ')} (총 ${totalMax}점 만점)`;

    // 3. 테이블 헤더 정의
    const headers = [
      '순위',
      '선발 상태',
      '성명',
      '학과',
      '반',
      '번호',
      '교과 평균등급',
      weights.useSchoolScore ? `교과성적 (${weights.schoolScoreMax}점)` : '교과성적 (미반영)',
      weights.useNcs ? `NCS점수 (${weights.ncsMax}점)` : 'NCS점수 (미반영)',
      weights.useCertScore ? `옥저인증 (${weights.certScoreMax}점)` : '옥저인증 (미반영)',
      weights.useInterview ? `면접점수 (${weights.interviewMax}점)` : '면접점수 (미반영)',
      ...(useBonus ? [`가산점 (${bonusMax}점)`] : []),
      `종합점수 (${totalMax}점)`,
      '비고'
    ];

    const totalColCount = headers.length;
    const lastColLetter = String.fromCharCode(64 + totalColCount); // 13이면 'M', 14면 'N'
    const totalScoreColNum = totalColCount - 1; // 종합점수 열
    const remarksColNum = totalColCount;       // 비고 열

    // 1. 대제목 (행 2)
    ws.addRow([]); // 빈 1행 (여백)
    ws.getRow(1).height = 12;

    const titleRow = ws.addRow(['대구공업고등학교 학교장 추천 대상자 심사 평가 결과표']);
    titleRow.height = 38;
    ws.mergeCells(`A2:${lastColLetter}2`);
    const titleCell = ws.getCell('A2');
    titleCell.font = { name: '맑은 고딕', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }; // Deep Navy
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    titleCell.border = {
      top: { style: 'medium', color: { argb: 'FF1E293B' } },
      bottom: { style: 'medium', color: { argb: 'FF1E293B' } },
      left: { style: 'medium', color: { argb: 'FF1E293B' } },
      right: { style: 'medium', color: { argb: 'FF1E293B' } },
    };

    // 2. 공고 및 배점 안내 서브헤더 (행 3~4)
    const subTitleRow1 = ws.addRow([`■ 선발 공고: ${session.title}   |   추천 선발 정원: ${quota}명 (총 지원 희망자 ${candidates.length}명)`]);
    subTitleRow1.height = 24;
    ws.mergeCells(`A3:${lastColLetter}3`);
    const subCell1 = ws.getCell('A3');
    subCell1.font = { name: '맑은 고딕', size: 10.5, bold: true, color: { argb: 'FF1E293B' } };
    subCell1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    subCell1.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    subCell1.border = {
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };

    const subTitleRow2 = ws.addRow([
      `■ 성적 반영 기준: ${scaleName} (${rules.preferRankGrade ? '기존 석차등급 우선 적용' : '성취도 환산'})   |   ${weightDesc}`
    ]);
    subTitleRow2.height = 22;
    ws.mergeCells(`A4:${lastColLetter}4`);
    const subCell2 = ws.getCell('A4');
    subCell2.font = { name: '맑은 고딕', size: 9.5, color: { argb: 'FF475569' } };
    subCell2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    subCell2.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    subCell2.border = {
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF64748B' } },
    };

    ws.addRow([]); // 빈 행 (여백)
    ws.getRow(5).height = 10;

    const headerRow = ws.addRow(headers);
    headerRow.height = 30;

    headerRow.eachCell((cell) => {
      cell.font = { name: '맑은 고딕', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E40AF' } }; // Classic Blue
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF1E3A8A' } },
        bottom: { style: 'medium', color: { argb: 'FF1E3A8A' } },
        left: { style: 'thin', color: { argb: 'FF93C5FD' } },
        right: { style: 'thin', color: { argb: 'FF93C5FD' } },
      };
    });

    // 4. 데이터 행 생성
    const thinBorder = {
      top: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin' as const, color: { argb: 'FFE2E8F0' } },
    };

    let selectedTotalSum = 0;
    let selectedCount = 0;

    candidates.forEach((c, idx) => {
      const rank = idx + 1;
      const isSelected = rank <= quota;

      let rankDisplay = `${rank}위`;
      if (rank === 1) rankDisplay = '🥇 1위';
      else if (rank === 2) rankDisplay = '🥈 2위';
      else if (rank === 3) rankDisplay = '🥉 3위';

      const statusDisplay = isSelected ? '추천 선발' : '대기 후보';

      const schoolGradeDisplay = c.schoolAverageGrade ? `${c.schoolAverageGrade.toFixed(2)}등급` : '-';
      const schoolScoreVal = c.schoolScoreConverted !== null ? Number(c.schoolScoreConverted.toFixed(2)) : null;
      const ncsScoreVal = c.ncsScore !== null ? Number(c.ncsScore.toFixed(2)) : null;
      const certScoreVal = c.certScoreConverted !== null ? Number(c.certScoreConverted.toFixed(2)) : null;
      const interviewScoreVal = c.interviewScore !== null ? Number(c.interviewScore.toFixed(2)) : null;
      const totalScoreVal = c.totalScore !== null ? Number(c.totalScore.toFixed(2)) : null;

      const bonusScoreVal = (useBonus && c.bonusScore !== null && c.bonusScore !== undefined)
        ? Number(c.bonusScore.toFixed(2))
        : null;

      if (isSelected && totalScoreVal !== null) {
        selectedTotalSum += totalScoreVal;
        selectedCount++;
      }

      const rowValues = [
        rankDisplay,
        statusDisplay,
        c.studentName,
        c.major,
        c.classInfo,
        c.studentNumber,
        schoolGradeDisplay,
        schoolScoreVal !== null ? schoolScoreVal : '-',
        ncsScoreVal !== null ? ncsScoreVal : '-',
        certScoreVal !== null ? certScoreVal : '-',
        interviewScoreVal !== null ? interviewScoreVal : '-',
        ...(useBonus ? [bonusScoreVal !== null ? bonusScoreVal : '-'] : []),
        totalScoreVal !== null ? totalScoreVal : '-',
        c.remarks || ''
      ];

      const row = ws.addRow(rowValues);
      row.height = 24;

      // 추천 선발자는 부드러운 에메랄드 배경(#F0FDF4), 대기 후보는 교차 흰색/연회색
      const rowBgColor = isSelected
        ? 'FFF0FDF4'
        : (idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC');

      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBgColor } };
        cell.border = thinBorder;
        cell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF1E293B' } };

        if (colNumber === 1) {
          // 순위
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.font = {
            name: '맑은 고딕',
            size: 10,
            bold: isSelected,
            color: { argb: rank === 1 ? 'FFB45309' : rank === 2 ? 'FF475569' : rank === 3 ? 'FF9A3412' : isSelected ? 'FF15803D' : 'FF475569' }
          };
        } else if (colNumber === 2) {
          // 선발 상태
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.font = {
            name: '맑은 고딕',
            size: 10,
            bold: isSelected,
            color: { argb: isSelected ? 'FF15803D' : 'FF64748B' }
          };
        } else if (colNumber === 3) {
          // 성명
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          cell.font = { name: '맑은 고딕', size: 10.5, bold: true, color: { argb: 'FF0F172A' } };
        } else if (colNumber >= 4 && colNumber <= 6) {
          // 학과, 반, 번호
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
        } else if (colNumber === 7) {
          // 교과 평균등급
          cell.alignment = { horizontal: 'center', vertical: 'middle' };
          if (c.schoolAverageGrade) {
            cell.font = { name: '맑은 고딕', size: 10, color: { argb: 'FF2563EB' } };
          }
        } else if (colNumber >= 8 && colNumber < totalScoreColNum) {
          // 점수 영역 (교과, NCS, 옥저, 면접, 가산점)
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          if (typeof cell.value === 'number') {
            cell.numFmt = '#,##0.00';
          }
        } else if (colNumber === totalScoreColNum) {
          // 종합점수
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
          cell.font = {
            name: '맑은 고딕',
            size: 11,
            bold: true,
            color: { argb: isSelected ? 'FF15803D' : 'FF1E293B' }
          };
          if (typeof cell.value === 'number') {
            cell.numFmt = '#,##0.00';
          }
        } else if (colNumber === remarksColNum) {
          // 비고
          cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
        }
      });
    });

    // 5. 통계 요약 행
    const summaryRowNumber = ws.rowCount + 1;
    const selectedAvg = selectedCount > 0 ? Number((selectedTotalSum / selectedCount).toFixed(2)) : null;

    const summaryRowValues = new Array(totalColCount).fill('');
    summaryRowValues[0] = `선발 요약: 추천 선발 정원 ${quota}명  /  총 ${candidates.length}명 신청`;
    summaryRowValues[6] = '추천 선발 대상자 평균 종합점수';
    summaryRowValues[totalScoreColNum - 1] = selectedAvg !== null ? selectedAvg : '-';

    const summaryRow = ws.addRow(summaryRowValues);
    summaryRow.height = 28;

    const midEndColLetter = String.fromCharCode(64 + totalScoreColNum - 1);
    ws.mergeCells(`A${summaryRowNumber}:F${summaryRowNumber}`);
    ws.mergeCells(`G${summaryRowNumber}:${midEndColLetter}${summaryRowNumber}`);

    const thickSummaryBorder = {
      top: { style: 'double' as const, color: { argb: 'FF64748B' } },
      bottom: { style: 'medium' as const, color: { argb: 'FF334155' } },
      left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
    };

    summaryRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.border = thickSummaryBorder;
      cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FF1E293B' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (colNumber === totalScoreColNum) {
        // 평균 종합점수 셀
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }; // Soft Green
        cell.font = { name: '맑은 고딕', size: 11, bold: true, color: { argb: 'FF15803D' } };
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        if (typeof cell.value === 'number') {
          cell.numFmt = '#,##0.00';
        }
      }
    });

    // 6. 열 너비 지정
    ws.columns = [
      { width: 10 }, // A: 순위
      { width: 15 }, // B: 선발 상태
      { width: 13 }, // C: 성명
      { width: 20 }, // D: 학과
      { width: 8 },  // E: 반
      { width: 8 },  // F: 번호
      { width: 16 }, // G: 교과 평균등급
      { width: 18 }, // H: 교과성적환산
      { width: 16 }, // I: NCS시험
      { width: 20 }, // J: 옥저인증환산
      { width: 16 }, // K: 면접점수
      ...(useBonus ? [{ width: 16 }] : []), // L: 가산점 (활성화 시)
      { width: 20 }, // 종합점수
      { width: 26 }, // 비고
    ];

    const buffer = await wb.xlsx.writeBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const fileName = `${session.title.replace(/[\/\\?%*:|"<>]/g, '_')}_심사결과.xlsx`;

    return { success: true, base64, fileName };
  } catch (err: any) {
    console.error('exportRecommendationExcelAction error:', err);
    return { success: false, error: err.message };
  }
}

