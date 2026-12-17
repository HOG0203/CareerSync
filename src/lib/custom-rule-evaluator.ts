import { StudentEmploymentData } from '@/lib/data';
import { ConditionItem, ConditionOperator, CustomRule } from '@/types/custom-rule';

function splitCsvValues(raw: string): string[] {
  return String(raw || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function evalSelectOperator(
  actualValues: string[],
  selectedValues: string[],
  op: ConditionOperator,
  fuzzy = false
): boolean {
  const cleanedActual = actualValues.map((v) => v.trim()).filter(Boolean);
  if (op === 'is_empty') return cleanedActual.length === 0;
  if (op === 'is_not_empty') return cleanedActual.length > 0;
  if (selectedValues.length === 0) return true;

  const isMatch = cleanedActual.some((a) =>
    selectedValues.some((sel) => {
      if (a === sel) return true;
      if (fuzzy && sel && (a.includes(sel) || sel.includes(a))) return true;
      return false;
    })
  );

  return op === 'not_in' ? !isMatch : isMatch;
}

function evalTextOperator(
  rawText: string,
  queryRaw: string,
  op: ConditionOperator
): boolean {
  const text = String(rawText || '').trim();
  if (op === 'is_empty') return text.length === 0;
  if (op === 'is_not_empty') return text.length > 0;
  const queries = splitCsvValues(queryRaw).map((q) => q.toLowerCase());
  if (queries.length === 0) return true;
  const lower = text.toLowerCase();
  const matched = queries.some((q) => lower.includes(q));
  return op === 'not_contains' ? !matched : matched;
}

function evalNumericOperator(
  num: number | null | undefined,
  valRaw: string,
  valToRaw: string | undefined,
  op: ConditionOperator
): boolean {
  if (num === null || num === undefined || Number.isNaN(num)) return false;

  // 하위 호환: '2+', 'le_3', 'top30', 'top50'
  const str = String(valRaw || '').trim();
  if (str.endsWith('+')) {
    const n = parseFloat(str.slice(0, -1));
    return !Number.isNaN(n) && num >= n;
  }
  if (str.startsWith('le_')) {
    const n = parseFloat(str.slice(3));
    return !Number.isNaN(n) && num <= n;
  }
  if (str === 'top30') return num <= 30;
  if (str === 'top50') return num <= 50;

  const n1 = parseFloat(str);
  if (Number.isNaN(n1)) return true;

  if (op === 'eq') return num === n1;
  if (op === 'gte') return num >= n1;
  if (op === 'lte') return num <= n1;
  if (op === 'gt') return num > n1;
  if (op === 'lt') return num < n1;
  if (op === 'between') {
    const n2 = parseFloat(String(valToRaw || '').trim());
    if (Number.isNaN(n2)) return num >= n1;
    const min = Math.min(n1, n2);
    const max = Math.max(n1, n2);
    return num >= min && num <= max;
  }
  return num >= n1;
}

function matchesSingleStatus(student: StudentEmploymentData, val: string): boolean {
  const status = student.employment_status || '';
  const bType = student.business_type || '';
  const aspiration = student.career_aspiration || '';

  if (val === '미취업') {
    if (bType === '진학' || status === '진학' || aspiration === '진학') return false;
    if (bType === '제외인정자' || status === '제외인정자' || aspiration === '제외인정자') return false;
    if (['취업', '현장실습중', '도제OJT', '채용진행중'].includes(bType) || status === '취업') return false;
    return (
      bType === '미취업' ||
      bType === '아니오' ||
      status === '미취업' ||
      status === '미설정' ||
      (!bType && !status)
    );
  }
  if (val === '취업') return bType === '취업' || status === '취업';
  if (val === '현장실습/도제OJT' || val === '현장실습중' || val === '도제OJT') {
    const isTrainingType = ['현장실습중', '현장실습', '도제OJT', '도제'].some((k) => bType.includes(k));
    const hasRecord =
      student.has_field_training === 'O' ||
      (student.training_records && student.training_records.length > 0);
    const isDojeCourse = (student.career_course || '').includes('도제');
    return isTrainingType || hasRecord || isDojeCourse;
  }
  if (val === '채용진행중') return bType === '채용진행중';
  if (val === '퇴사/포기') return bType === '퇴사/포기';
  if (val === '진학') return status === '진학' || bType === '진학' || aspiration === '진학';
  if (val === '제외인정자') return bType === '제외인정자' || status === '제외인정자' || aspiration === '제외인정자';
  return bType === val;
}

function evaluateCondition(
  student: StudentEmploymentData,
  cond: ConditionItem,
  rankingSummary?: any
): boolean {
  const cat: string = cond.mainCategory || (cond as any).category;
  const op: ConditionOperator = cond.operator || 'in';

  const certList = (
    Array.isArray(student.certificates)
      ? student.certificates
      : typeof student.certificates === 'string'
        ? [student.certificates]
        : []
  )
    .map((c) => String(c).trim())
    .filter(Boolean);
  const certCount = certList.length;

  // 1. 학과
  if (cat === 'major') {
    const selected = splitCsvValues(cond.value);
    const studentMajor = (student.major || '').trim();
    if (op === 'is_empty') return studentMajor === '';
    if (op === 'is_not_empty') return studentMajor !== '';
    if (selected.length === 0) return true;
    const matched = selected.some((m) => {
      const cleanM = m.replace(/과|공업계/g, '').trim();
      const cleanSM = studentMajor.replace(/과|공업계/g, '').trim();
      return (
        studentMajor === m ||
        studentMajor.includes(m) ||
        m.includes(studentMajor) ||
        (cleanM && cleanSM && (cleanSM.includes(cleanM) || cleanM.includes(cleanSM)))
      );
    });
    return op === 'not_in' ? !matched : matched;
  }

  // 2. 학반
  if (cat === 'class_info') {
    const cls = (student.class_info || '').trim();
    return evalSelectOperator(cls ? [cls] : [], splitCsvValues(cond.value), op, false);
  }

  // 3. 희망진로코스
  if (cat === 'course') {
    const c = (student.career_course || '').trim();
    return evalSelectOperator(c ? [c] : [], splitCsvValues(cond.value), op, true);
  }

  // 4. 최종진로코스
  if (cat === 'current_course') {
    const c = (student.employment_status || '').trim();
    return evalSelectOperator(c ? [c] : [], splitCsvValues(cond.value), op, true);
  }

  // 5. 진로희망
  if (cat === 'aspiration') {
    const a = (student.career_aspiration || '').trim();
    return evalSelectOperator(a ? [a] : [], splitCsvValues(cond.value), op, false);
  }

  // 6. 취업상태
  if (cat === 'status') {
    if (op === 'is_empty') return !(student.business_type || '').trim();
    if (op === 'is_not_empty') return Boolean((student.business_type || '').trim());
    const selected = splitCsvValues(cond.value);
    if (selected.length === 0) return true;
    const matched = selected.some((v) => matchesSingleStatus(student, v));
    return op === 'not_in' ? !matched : matched;
  }

  // 7. 회사명
  if (cat === 'company') {
    const comp = (student.company || '').trim();
    const cleaned = comp === '-' || comp === '미정' ? '' : comp;
    return evalTextOperator(cleaned, cond.value, op);
  }

  // 8. 기업유형
  if (cat === 'company_type') {
    const ct = (student.company_type || '').trim();
    const cleaned = ct === '미지정' || ct === '-' ? '' : ct;
    return evalSelectOperator(cleaned ? [cleaned] : [], splitCsvValues(cond.value), op, true);
  }

  // 9. 현장실습/복교 이력
  if (cat === 'training') {
    const records: any[] = Array.isArray(student.training_records) ? student.training_records : [];
    const hasTraining =
      student.has_field_training === 'O' ||
      records.length > 0 ||
      ['현장실습중', '도제OJT'].includes(student.business_type || '');
    const hasReturn = records.some((r) => Boolean(r?.return_reason) || r?.is_returned === true);
    const hasHired = records.some(
      (r) => r?.hiring_status === '채용전환' || r?.hiring_status === 'O' || Boolean(r?.conversion_date)
    );
    const mode = cond.value || 'has_training';
    if (mode === 'has_training') return op === 'not_in' ? !hasTraining : hasTraining;
    if (mode === 'no_training') return op === 'not_in' ? hasTraining : !hasTraining;
    if (mode === 'has_return') return op === 'not_in' ? !hasReturn : hasReturn;
    if (mode === 'has_hired') return op === 'not_in' ? !hasHired : hasHired;
    return true;
  }

  // 10. 자격증 (개수 또는 다중/텍스트)
  if (cat === 'cert_count') {
    const numOp: ConditionOperator = cond.operator || 'gte';
    return evalNumericOperator(certCount, cond.value, cond.valueTo, numOp);
  }

  if (cat === 'cert' || cat === 'cert_name' || cat === 'cert_count') {
    const isCountLegacy = cond.subType === 'count' || cat === 'cert_count';
    if (isCountLegacy) {
      const numOp: ConditionOperator = cond.operator || (cond.value === '0' ? 'eq' : 'gte');
      return evalNumericOperator(certCount, cond.value, cond.valueTo, numOp);
    }

    if (op === 'is_empty') return certCount === 0;
    if (op === 'is_not_empty') return certCount > 0;

    const queries = splitCsvValues(cond.value).map((q) => q.toLowerCase());
    if (queries.length === 0) return true;
    const lowerCerts = certList.map((c) => c.toLowerCase());

    if (op === 'all') {
      return queries.every((q) => lowerCerts.some((c) => c.includes(q)));
    }
    if (op === 'none' || op === 'not_contains' || op === 'not_in') {
      return !queries.some((q) => lowerCerts.some((c) => c.includes(q)));
    }
    // 'any' | 'contains' | 'in'
    return queries.some((q) => lowerCerts.some((c) => c.includes(q)));
  }

  // 11. 내신 석차(%) - getYearlyRankingsSummary의 totalRank / schoolTotal 기반 산출
  if (cat === 'rank') {
    const pct =
      rankingSummary?.rank_percentile ??
      (rankingSummary?.totalRank > 0 &&
      rankingSummary?.schoolTotal > 0 &&
      rankingSummary?.maxPossible > 0
        ? (rankingSummary.totalRank / rankingSummary.schoolTotal) * 100
        : null);
    const numOp: ConditionOperator = cond.operator || 'lte';
    return evalNumericOperator(pct, cond.value, cond.valueTo, numOp);
  }

  // 12. 출결
  if (cat === 'attendance' || String(cat).startsWith('attendance')) {
    const attn = rankingSummary?.attendance;
    const unexcusedTotal =
      (attn?.unexcused?.absent || 0) +
      (attn?.unexcused?.late || 0) +
      (attn?.unexcused?.early || 0) +
      (attn?.unexcused?.out || 0) +
      (rankingSummary?.unexcused_absent_count || 0) +
      (rankingSummary?.unexcused_late_count || 0);
    const diseaseTotal =
      (attn?.disease?.absent || 0) +
      (attn?.disease?.late || 0) +
      (attn?.disease?.early || 0) +
      (attn?.disease?.out || 0);
    const otherTotal =
      (attn?.other?.absent || 0) +
      (attn?.other?.late || 0) +
      (attn?.other?.early || 0) +
      (attn?.other?.out || 0);

    const sub = cond.subType || String(cat).replace('attendance_', '');
    if (sub === 'perfect' || sub === 'attendance_perfect') {
      const isPerfect = unexcusedTotal === 0 && diseaseTotal === 0 && otherTotal === 0;
      return op === 'not_in' ? !isPerfect : isPerfect;
    }
    if (sub === 'unexcused' || sub === 'attendance_unexcused') {
      const numOp: ConditionOperator = cond.operator || 'lte';
      return evalNumericOperator(unexcusedTotal, cond.value, cond.valueTo, numOp);
    }
    if (sub === 'disease' || sub === 'attendance_disease') {
      const numOp: ConditionOperator = cond.operator || 'lte';
      return evalNumericOperator(diseaseTotal, cond.value, cond.valueTo, numOp);
    }
  }

  // 13. 병역희망
  if (cat === 'military') {
    const m = ((student as any).military_status || '').trim();
    return evalSelectOperator(m ? [m] : [], splitCsvValues(cond.value), op, true);
  }

  // 14. 희망지역
  if (cat === 'region') {
    const area = ((student as any).desired_work_area || '').trim();
    return evalTextOperator(area, cond.value, op);
  }

  // 15. 출신중학교
  if (cat === 'middle_school') {
    const ms = ((student as any).middle_school || '').trim();
    return evalTextOperator(ms, cond.value, op);
  }

  // 16. 비고/메모
  if (cat === 'remarks') {
    const memo = [
      (student as any).remarks,
      (student as any).personal_remarks,
      (student as any).special_notes,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    return evalTextOperator(memo, cond.value, op);
  }

  return true;
}

/**
 * 학생 1명에 대해 CustomRule 조건 일치 여부를 판별하는 공통 평가 함수
 */
export function evaluateCustomRuleMatch(
  student: StudentEmploymentData,
  customRule: CustomRule | null,
  rankingSummary?: any
): boolean {
  if (!customRule || !customRule.conditions || customRule.conditions.length === 0) return false;

  const matches = customRule.conditions.map((cond) =>
    evaluateCondition(student, cond, rankingSummary)
  );

  if (customRule.operator === 'OR') {
    return matches.some((m) => m === true);
  }
  return matches.every((m) => m === true);
}
