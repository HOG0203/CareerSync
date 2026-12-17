'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Users,
  CheckCircle2,
  Building2,
  HelpCircle,
  Search,
  Sparkles,
  SlidersHorizontal,
  RotateCcw,
  X,
  Loader2,
  Landmark,
  Briefcase,
  Download,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StudentEmploymentData } from '@/lib/data';
import { BUSINESS_TYPE_OPTIONS } from '@/lib/types';
import { EmploymentStatusGrid, CustomRule } from './employment-status-grid';
import { CustomCombinationModal } from './custom-combination-modal';
import { getMajorOrderIndex, sortCourseOptions } from '@/lib/student-utils';
import { cn } from '@/lib/utils';


import { fetchYearlyRankings } from './actions';
import { evaluateCustomRuleMatch } from '@/lib/custom-rule-evaluator';

interface EmploymentStatusHubClientProps {
  initialData: StudentEmploymentData[];
  userProfile: any;
  teacherProfiles: any[];
  baseYear: number;
  currentAY: number;
  grade: number;
  selectedYear: string;
  academicYears: number[];
}

export function EmploymentStatusHubClient({
  initialData,
  userProfile,
  teacherProfiles,
  baseYear,
  currentAY,
  grade,
  selectedYear,
  academicYears,
}: EmploymentStatusHubClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // 로컬 학생 데이터 상태 (팝업 수정 시 0ms 즉각 화면 반영을 위한 낙관적 상태)
  const [students, setStudents] = React.useState<StudentEmploymentData[]>(initialData);

  React.useEffect(() => {
    setStudents(initialData);
  }, [initialData]);

  const handleStudentUpdate = React.useCallback((updatedStudent: StudentEmploymentData) => {
    setStudents((prev) =>
      prev.map((s) => (s.id === updatedStudent.id ? { ...s, ...updatedStudent } : s))
    );
  }, []);

  // 서버 라우팅 상태 및 전환 피드백
  const [isRouting, startRouting] = React.useTransition();
  const [loadingTargetText, setLoadingTargetText] = React.useState<string>('');

  const [localSearchTerm, setLocalSearchTerm] = React.useState('');
  const [searchQuery, setSearchQuery] = React.useState('');

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(localSearchTerm);
    }, 120);
    return () => clearTimeout(timer);
  }, [localSearchTerm]);

  const handleSearchChange = React.useCallback((val: string) => {
    setLocalSearchTerm(val);
  }, []);

  const [selectedMajor, setSelectedMajor] = React.useState<string>('all');
  const [selectedClass, setSelectedClass] = React.useState<string>('all');
  const [selectedStatus, setSelectedStatus] = React.useState<string>('all');
  const [selectedCourse, setSelectedCourse] = React.useState<string>('all');

  // 자유 커스텀 조건 조합 검색 상태
  const [customRule, setCustomRule] = React.useState<CustomRule | null>(null);
  const [isCustomModalOpen, setIsCustomModalOpen] = React.useState(false);
  const [showOnlyMatched, setShowOnlyMatched] = React.useState(false);

  // 성적/석차/출결 랭킹 요약 데이터 비동기 캐싱 (조건 조합 검색 출결/성적 평가용)
  const [rankingMap, setRankingMap] = React.useState<Record<string, any>>({});

  React.useEffect(() => {
    if (!selectedYear) return;
    let isMounted = true;
    fetchYearlyRankings(parseInt(selectedYear), currentAY || 2026)
      .then(rankings => {
        if (isMounted) {
          setRankingMap(rankings);
        }
      })
      .catch(err => {
        console.error('Failed to load yearly rankings for hub client:', err);
      });
    return () => {
      isMounted = false;
    };
  }, [selectedYear, currentAY]);

  // 전체 데이터에서 고유 자격증 목록 추출 (모달 자동완성 힌트용)
  const allCertificates = React.useMemo(() => {
    const certSet = new Set<string>();
    students.forEach((s) => {
      const certs = Array.isArray(s.certificates)
        ? s.certificates
        : (typeof s.certificates === 'string' ? [s.certificates] : []);
      certs.forEach((c) => {
        if (c && c.trim()) certSet.add(c.trim());
      });
    });
    return Array.from(certSet).sort();
  }, [students]);

  const isLowerGrade = grade === 1 || grade === 2;

  // 학년도 변경 핸들러 (스마트 로딩 피드백 연동)
  const handleAYChange = (newAYStr: string) => {
    const params = new URLSearchParams(searchParams.toString());
    const newAY = parseInt(newAYStr);
    const gradYear = newAY + (4 - grade);
    params.set('ay', newAYStr);
    params.set('grade', String(grade));
    params.set('year', String(gradYear));
    setLoadingTargetText(`${newAYStr}학년도 ${grade}학년 데이터 불러오는 중...`);
    startRouting(() => {
      router.push(`/employment-status?${params.toString()}`);
    });
  };

  // 학년 변경 핸들러 (스마트 로딩 피드백 연동)
  const handleGradeChange = (newGradeStr: string) => {
    const params = new URLSearchParams(searchParams.toString());
    const newGrade = parseInt(newGradeStr);
    const gradYear = currentAY + (4 - newGrade);
    params.set('ay', String(currentAY));
    params.set('grade', newGradeStr);
    params.set('year', String(gradYear));
    setLoadingTargetText(`${currentAY}학년도 ${newGradeStr}학년 데이터 불러오는 중...`);
    startRouting(() => {
      router.push(`/employment-status?${params.toString()}`);
    });
  };


  // 1. 학과 옵션 추출 (공식 순서 정렬)
  const majorOptions = React.useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (s.major && s.major.trim()) set.add(s.major.trim());
    });
    return Array.from(set).sort((a, b) => {
      const orderA = getMajorOrderIndex(a);
      const orderB = getMajorOrderIndex(b);
      if (orderA !== orderB) return orderA - orderB;
      return a.localeCompare(b, 'ko');
    });
  }, [students]);

  // 1.5 진로코스 옵션 추출 (전학년 최종진로코스 employment_status 기준)
  const courseOptions = React.useMemo(() => {
    const set = new Set<string>();
    let hasEmpty = false;
    students.forEach((s) => {
      const val = s.employment_status?.trim() || '';
      if (val) set.add(val);
      else hasEmpty = true;
    });
    return { items: sortCourseOptions(set), hasEmpty };
  }, [students]);

  // 2. 반 옵션 추출
  const classOptions = React.useMemo(() => {
    const set = new Set<string>();
    students.forEach((s) => {
      if (selectedMajor !== 'all' && s.major !== selectedMajor) return;
      if (s.class_info) set.add(s.class_info);
    });
    return Array.from(set).sort((a, b) => parseInt(a || '0') - parseInt(b || '0'));
  }, [students, selectedMajor]);

  // 3. 상태 옵션 목록 (3학년 vs 1,2학년 분기)
  const statusOptions = React.useMemo(() => {
    if (isLowerGrade) {
      return [
        { label: '전체 진로희망', value: 'all' },
        { label: '취업', value: '취업' },
        { label: '진학', value: '진학' },
        { label: '제외인정자', value: '제외인정자' },
        { label: '미정/미입력', value: '미정' },
      ];
    }
    return [
      { label: '전체 취업현황', value: 'all' },
      ...BUSINESS_TYPE_OPTIONS.map((opt) => ({ label: opt.label, value: opt.value })),
    ];
  }, [isLowerGrade]);

  // 학과 변경 시 반 필터 유효성 검사
  React.useEffect(() => {
    if (selectedClass !== 'all' && !classOptions.includes(selectedClass)) {
      setSelectedClass('all');
    }
  }, [selectedMajor, classOptions, selectedClass]);

  // 4. 실시간 인메모리 필터링된 데이터 (학과, 반, 상태 필터 적용 시 목록 축소, 키워드 검색 시에는 바둑판 구조 유지)
  const filteredData = React.useMemo(() => {
    return students.filter((student) => {
      if (selectedMajor !== 'all' && student.major !== selectedMajor) return false;
      if (selectedClass !== 'all' && student.class_info !== selectedClass) return false;

      if (selectedStatus !== 'all') {
        if (isLowerGrade) {
          const asp = student.career_aspiration || '미정';
          if (selectedStatus === '미정') {
            if (student.career_aspiration && student.career_aspiration !== '미정') return false;
          } else if (asp !== selectedStatus) {
            return false;
          }
        } else {
          const status = student.business_type || '미취업';
          if (status !== selectedStatus) return false;
        }
      }

      if (selectedCourse !== 'all') {
        const courseVal = student.employment_status?.trim() || '';
        if (selectedCourse === '__empty__') {
          if (courseVal !== '') return false;
        } else if (courseVal !== selectedCourse) {
          return false;
        }
      }

      return true;
    });
  }, [students, selectedMajor, selectedClass, selectedStatus, selectedCourse, isLowerGrade]);


  // 4-0. 검색 인덱스 맵 사전 구축 (키워드 검색 시 0.001ms 초고속 필터링)
  const searchIndexMap = React.useMemo(() => {
    const map = new Map<string, string>();
    filteredData.forEach((student) => {
      const certStr = Array.isArray(student.certificates)
        ? student.certificates.join(' ')
        : (typeof student.certificates === 'string' ? student.certificates : '');

      const targetStr = isLowerGrade
        ? `${student.student_name || ''} ${student.career_aspiration || ''} ${student.career_course || ''} ${student.employment_status || ''} ${student.special_notes || ''} ${student.major || ''} ${student.class_info || ''} ${certStr}`.toLowerCase()
        : `${student.student_name || ''} ${student.employment_status || ''} ${student.company_type || ''} ${student.business_type || ''} ${student.company || ''} ${student.latest_training_company || ''} ${student.major || ''} ${student.class_info || ''} ${certStr}`.toLowerCase();

      map.set(student.id, targetStr);
    });
    return map;
  }, [filteredData, isLowerGrade]);

  // 4-1. 검색창 입력 시 매칭된 학생 수 계산
  const searchMatchedCount = React.useMemo(() => {
    if (!searchQuery || !searchQuery.trim()) return null;
    const q = searchQuery.toLowerCase().trim();
    let count = 0;
    for (const targetStr of searchIndexMap.values()) {
      if (targetStr.includes(q)) count++;
    }
    return count;
  }, [searchIndexMap, searchQuery]);

  // 4-2. 조건 조합 검색 시 매칭된 학생 목록 계산
  const customMatchedStudents = React.useMemo(() => {
    if (!customRule || !customRule.conditions || customRule.conditions.length === 0) return null;
    return filteredData.filter((student) => {
      const summary = rankingMap[student.id];
      return evaluateCustomRuleMatch(student, customRule, summary);
    });
  }, [filteredData, customRule, rankingMap]);
  const customMatchedCount = customMatchedStudents ? customMatchedStudents.length : null;

  const handleExportCustomMatchedCsv = () => {
    if (!customMatchedStudents || customMatchedStudents.length === 0) return;
    const headers = ['학과', '반', '번호', '성명', '진로희망', '최종진로코스', '취업상태', '기업유형', '회사명', '보유자격증'];
    const rows = customMatchedStudents.map((s) => [
      s.major || '',
      s.class_info || '',
      s.student_number || '',
      s.student_name || '',
      s.career_aspiration || '',
      s.employment_status || '',
      s.business_type || '',
      s.company_type || '',
      s.company || '',
      Array.isArray(s.certificates) ? s.certificates.join(', ') : (s.certificates || ''),
    ]);
    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `조건조합검색_결과_${customMatchedStudents.length}명.csv`;
    link.click();
  };

  // 5. 핵심 요약 통계 계산
  const stats = React.useMemo(() => {
    const total = filteredData.length;

    if (isLowerGrade) {
      // 1, 2학년 진로희망 통계
      const employmentHopeCount = filteredData.filter((s) => s.career_aspiration === '취업').length;
      const collegeHopeCount = filteredData.filter((s) => s.career_aspiration === '진학').length;
      const excludedHopeCount = filteredData.filter((s) => s.career_aspiration === '제외인정자').length;
      const undecidedCount = filteredData.filter((s) => !s.career_aspiration || s.career_aspiration === '미정').length;

      const validDenominator = Math.max(0, total - excludedHopeCount);
      const hopeRate = validDenominator > 0 ? Math.round((employmentHopeCount / validDenominator) * 100) : 0;

      return {
        total,
        primaryCount: employmentHopeCount,
        primaryRate: hopeRate,
        secondaryCount: collegeHopeCount,
        tertiaryCount: undecidedCount,
        majorCompanyCount: 0,
        midCompanyCount: 0,
        excludedCount: excludedHopeCount,
      };
    } else {
      // 3학년 취업 통계
      const employedCount = filteredData.filter((s) => s.business_type === '취업').length;
      const excludedCount = filteredData.filter(
        (s) => s.business_type === '제외인정자'
      ).length;
      const validDenominator = Math.max(0, total - excludedCount);
      const employmentRate = validDenominator > 0 ? Math.round((employedCount / validDenominator) * 100) : 0;

      // 대기업 / 공기업 / 공무원 취업자수
      const majorCompanyCount = filteredData.filter(
        (s) => s.business_type === '취업' && ['대기업', '공기업', '공무원'].includes(s.company_type || '')
      ).length;

      // 중견기업 취업자수
      const midCompanyCount = filteredData.filter(
        (s) => s.business_type === '취업' && (s.company_type === '중견기업' || s.company_type === '중견')
      ).length;

      return {
        total,
        primaryCount: employedCount,
        primaryRate: employmentRate,
        majorCompanyCount,
        midCompanyCount,
        excludedCount,
      };
    }
  }, [filteredData, isLowerGrade]);

  return (
    <div className="flex flex-col gap-4">
      {/* 1. 상단 4종 핵심 요약 통계 카드 */}
      <div 
        key={`stats-${currentAY}-${grade}-${selectedMajor}-${selectedClass}-${selectedStatus}`} 
        className="grid grid-cols-2 lg:grid-cols-4 gap-3 animate-in fade-in duration-200"
      >
        {/* 카드 1: 조회 학생수 / 검색 및 조건조합 결과 학생수 */}
        <Card className="border-slate-200/80 shadow-2xs hover:shadow-sm transition-all rounded-2xl bg-white">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-bold text-slate-600">
                {customMatchedCount !== null 
                  ? '조건 조합 일치 학생수' 
                  : searchMatchedCount !== null 
                    ? '검색 결과 학생수' 
                    : '조회 학생수'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-black text-slate-900">
                  {customMatchedCount !== null 
                    ? customMatchedCount 
                    : searchMatchedCount !== null 
                      ? searchMatchedCount 
                      : stats.total}
                </span>
                <span className="text-xs font-bold text-slate-500">
                  명 {(customMatchedCount !== null || searchMatchedCount !== null) && (
                    <span className="text-[11px] text-slate-400 font-normal">/ 전체 {stats.total}명</span>
                  )}
                </span>
              </div>
            </div>
            <div className={`h-10 w-10 sm:h-11 sm:w-11 rounded-2xl flex items-center justify-center border shrink-0 transition-colors ${
              customMatchedCount !== null
                ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                : searchMatchedCount !== null 
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs' 
                  : 'bg-blue-50 text-blue-600 border-blue-100'
            }`}>
              {customMatchedCount !== null ? <Sparkles className="h-5 w-5" /> : <Users className="h-5 w-5" />}
            </div>
          </CardContent>
        </Card>

        {/* 카드 2: 3학년 취업률 / 1,2학년 취업희망률 */}
        <Card className="border-slate-200/80 shadow-2xs hover:shadow-sm transition-all rounded-2xl bg-white">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-bold text-slate-600">
                {isLowerGrade ? '취업 희망 (희망률)' : '취업 확정·진행 (취업률)'}
              </p>
              <div className="flex items-baseline gap-1.5 sm:gap-2">
                <span className="text-2xl sm:text-3xl font-black text-emerald-600">
                  {stats.primaryRate}%
                </span>
                <span className="text-xs font-bold text-slate-500">
                  ({stats.primaryCount}명)
                </span>
                {stats.excludedCount !== undefined && (
                  <span 
                    className="text-[11px] text-slate-400 font-normal"
                    title={`제외인정자 ${stats.excludedCount}명`}
                  >
                    • 제외 {stats.excludedCount}명
                  </span>
                )}
              </div>
            </div>
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 border border-emerald-100 shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        {/* 카드 3: 3학년 대·공기업·공직 취업 (범례: rose-600) / 1,2학년 진학 희망 (범례: rose-500) */}
        <Card className="border-slate-200/80 shadow-2xs hover:shadow-sm transition-all rounded-2xl bg-white">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-bold text-slate-600">
                {isLowerGrade ? '진학 희망' : '대·공기업·공직 취업'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl sm:text-3xl font-black text-rose-600">
                  {isLowerGrade ? stats.secondaryCount : stats.majorCompanyCount}
                </span>
                <span className="text-xs font-bold text-slate-500">명</span>
              </div>
            </div>
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl bg-rose-50 flex items-center justify-center text-rose-600 border border-rose-100 shrink-0">
              <Landmark className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        {/* 카드 4: 3학년 중견기업 취업 (범례: purple-600) / 1,2학년 진로 미정 (범례: slate) */}
        <Card className="border-slate-200/80 shadow-2xs hover:shadow-sm transition-all rounded-2xl bg-white">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-bold text-slate-600">
                {isLowerGrade ? '진로 미정' : '중견기업 취업'}
              </p>
              <div className="flex items-baseline gap-1.5">
                <span className={cn(
                  "text-2xl sm:text-3xl font-black",
                  isLowerGrade ? "text-slate-600" : "text-purple-600"
                )}>
                  {isLowerGrade ? stats.tertiaryCount : stats.midCompanyCount}
                </span>
                <span className="text-xs font-bold text-slate-500">명</span>
              </div>
            </div>
            <div className={cn(
              "h-10 w-10 sm:h-11 sm:w-11 rounded-2xl flex items-center justify-center shrink-0 border",
              isLowerGrade 
                ? "bg-slate-50 text-slate-600 border-slate-200" 
                : "bg-purple-50 text-purple-600 border-purple-100"
            )}>
              {isLowerGrade ? <HelpCircle className="h-5 w-5" /> : <Briefcase className="h-5 w-5" />}
            </div>
          </CardContent>
        </Card>
      </div>


      {/* 2. 모던 통합 필터 & 검색 & 범례 툴바 (admin/students 디자인) */}
      <Card className="border-slate-200/80 shadow-2xs bg-white rounded-2xl shrink-0">
        <CardContent className="p-3 sm:p-3.5">
          <div className="flex flex-col lg:flex-row gap-2.5 items-center justify-between flex-wrap">
            {/* 좌측: 필터 셀렉트 그룹 */}
            <div className="flex flex-wrap gap-2 w-full lg:w-auto items-center">
              {/* 학년도 셀렉트 */}
              <Select value={String(currentAY)} onValueChange={handleAYChange} disabled={isRouting}>
                <SelectTrigger className="w-[115px] h-9 text-xs font-bold rounded-xl border-slate-200">
                  {isRouting ? (
                    <div className="flex items-center gap-1.5 text-blue-600">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{currentAY}학년도</span>
                    </div>
                  ) : (
                    <SelectValue placeholder="학년도" />
                  )}
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {academicYears.map((y) => (
                    <SelectItem key={y} value={String(y)} className="text-xs font-bold text-slate-800">
                      {y}학년도
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* 학년 셀렉트 */}
              <Select value={String(grade)} onValueChange={handleGradeChange} disabled={isRouting}>
                <SelectTrigger className="w-[100px] h-9 text-xs font-bold rounded-xl border-slate-200">
                  {isRouting ? (
                    <div className="flex items-center gap-1.5 text-blue-600">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{grade}학년</span>
                    </div>
                  ) : (
                    <SelectValue placeholder="학년" />
                  )}
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="3" className="text-xs font-bold text-slate-800">3학년</SelectItem>
                  <SelectItem value="2" className="text-xs font-bold text-slate-800">2학년</SelectItem>
                  <SelectItem value="1" className="text-xs font-bold text-slate-800">1학년</SelectItem>
                </SelectContent>
              </Select>


              {/* 학과 셀렉트 */}
              <Select value={selectedMajor} onValueChange={setSelectedMajor}>
                <SelectTrigger className="w-[130px] h-9 text-xs font-bold rounded-xl border-slate-200">
                  <SelectValue placeholder="학과" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs font-bold">전체 학과</SelectItem>
                  {majorOptions.map((m) => (
                    <SelectItem key={m} value={m} className="text-xs font-medium">
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* 반 셀렉트 */}
              <Select value={selectedClass} onValueChange={setSelectedClass}>
                <SelectTrigger className="w-[95px] h-9 text-xs font-bold rounded-xl border-slate-200">
                  <SelectValue placeholder="반" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs font-bold">전체 반</SelectItem>
                  {classOptions.map((c) => (
                    <SelectItem key={c} value={c} className="text-xs font-medium">
                      {c}반
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* 상태 셀렉트 */}
              <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                <SelectTrigger className="w-[125px] h-9 text-xs font-bold rounded-xl border-slate-200">
                  <SelectValue placeholder="상태" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {statusOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-xs font-medium">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* 최종진로코스 셀렉트 */}
              <Select value={selectedCourse} onValueChange={setSelectedCourse}>
                <SelectTrigger className="w-[135px] h-9 text-xs font-bold rounded-xl border-slate-200">
                  <SelectValue placeholder="최종진로코스" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="all" className="text-xs font-bold">
                    전체 최종진로코스
                  </SelectItem>
                  {courseOptions.items.map((c) => (
                    <SelectItem key={c} value={c} className="text-xs font-medium">
                      {c}
                    </SelectItem>
                  ))}
                  {courseOptions.hasEmpty && (
                    <SelectItem value="__empty__" className="text-xs font-medium text-muted-foreground">
                      미지정
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>

              {/* 자유 커스텀 조건 조합 검색 버튼 */}
              <Button
                type="button"
                variant={customRule ? 'default' : 'outline'}
                size="sm"
                onClick={() => setIsCustomModalOpen(true)}
                className={cn(
                  'h-9 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all',
                  customRule 
                    ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-xs' 
                    : 'border-slate-200 hover:border-purple-300 text-purple-700 bg-purple-50/50 hover:bg-purple-50'
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                조건 조합 검색
              </Button>

              {/* 조건 조합 활성화 시 심플 1줄 요약 바 */}
              {customRule && (
                <div className="inline-flex flex-wrap items-center gap-1.5 bg-indigo-50/90 px-2.5 py-1 rounded-xl border border-indigo-200 animate-in fade-in">
                  <button
                    type="button"
                    onClick={() => setIsCustomModalOpen(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-indigo-800 hover:underline cursor-pointer"
                    title="클릭하여 검색 조건 수정"
                  >
                    <span>일치 {customMatchedCount ?? 0}명</span>
                  </button>
                  <span className="text-indigo-200">|</span>
                  <button
                    type="button"
                    onClick={() => setShowOnlyMatched((v) => !v)}
                    className={cn(
                      'px-2 py-0.5 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer',
                      showOnlyMatched
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-100/70'
                    )}
                  >
                    {showOnlyMatched ? '매칭만 보기 ON' : '매칭만 보기'}
                  </button>
                  {(customMatchedCount ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={handleExportCustomMatchedCsv}
                      className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-[10.5px] font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 cursor-pointer"
                      title="일치하는 학생 명단을 엑셀(CSV)로 다운로드"
                    >
                      <Download className="h-3 w-3" />
                      <span>엑셀</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCustomRule(null);
                      setShowOnlyMatched(false);
                    }}
                    className="p-0.5 hover:bg-indigo-200 rounded-full transition-colors text-indigo-600 cursor-pointer"
                    title="조건 조합 해제"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

            </div>

            {/* 우측: 실시간 검색창 및 범례 */}
            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-start lg:justify-end">
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <div className="relative w-full sm:w-[220px]">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="이름, 자격증, 회사명..."
                    value={localSearchTerm}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="pl-8 pr-7 h-9 text-xs rounded-xl border-slate-200"
                  />
                  {localSearchTerm && (
                    <button
                      type="button"
                      onClick={() => handleSearchChange('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {searchMatchedCount !== null && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200/80 px-2.5 py-1.5 rounded-xl whitespace-nowrap animate-in fade-in zoom-in-95 duration-150">
                    <span className="text-slate-500 font-medium">검색결과</span>
                    <span className="font-extrabold text-blue-700">{searchMatchedCount}</span>명
                  </span>
                )}
              </div>

              {/* 컬러 범례 미니 칩 (바둑판 셀 색상과 1:1 완벽 일치) */}
              {isLowerGrade ? (
                <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 text-[10px] font-bold whitespace-nowrap">
                  <span className="flex items-center justify-center bg-emerald-500 text-white px-2 py-0.5 rounded shadow-2xs">
                    취업
                  </span>
                  <span className="flex items-center justify-center bg-rose-500 text-white px-2 py-0.5 rounded shadow-2xs">
                    진학
                  </span>
                  <span className="flex items-center justify-center bg-slate-400 text-white px-2 py-0.5 rounded shadow-2xs">
                    제외인정자
                  </span>
                  <span className="flex items-center justify-center bg-white text-slate-700 border border-slate-200 px-2 py-0.5 rounded shadow-2xs">
                    미정
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 text-[10px] font-bold whitespace-nowrap">
                  <span className="flex items-center justify-center bg-rose-600 text-white px-1.5 py-0.5 rounded shadow-2xs">
                    대/공기업
                  </span>
                  <span className="flex items-center justify-center bg-indigo-700 text-white px-1.5 py-0.5 rounded shadow-2xs">
                    공무원/부사관
                  </span>
                  <span className="flex items-center justify-center bg-purple-600 text-white px-1.5 py-0.5 rounded shadow-2xs">
                    중견기업
                  </span>
                  <span className="flex items-center justify-center bg-cyan-500 text-white px-1.5 py-0.5 rounded shadow-2xs">
                    강소기업
                  </span>
                  <span className="flex items-center justify-center bg-orange-500 text-white px-1.5 py-0.5 rounded shadow-2xs">
                    연계교육
                  </span>
                  <span className="flex items-center justify-center bg-emerald-500 text-white px-1.5 py-0.5 rounded shadow-2xs">
                    기타
                  </span>
                  <span className="flex items-center justify-center bg-amber-100 text-amber-950 border border-amber-300 px-1.5 py-0.5 rounded shadow-2xs">
                    채용진행중
                  </span>
                  <span className="flex items-center justify-center bg-slate-300 text-slate-800 border border-slate-400 px-1.5 py-0.5 rounded shadow-2xs">
                    제외인정자
                  </span>

                  {/* 우측 취업희망 색띠 범례 (미니 캡슐형) */}
                  <div className="flex items-center gap-1.5 pl-2 ml-1 border-l border-slate-200 text-slate-600 shrink-0">
                    <span className="text-[9.5px] text-slate-400 font-extrabold">색띠:</span>
                    <span className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded shadow-2xs">
                      <span className="w-1.5 h-3 bg-emerald-500 rounded-full ring-1 ring-white shadow-2xs shrink-0" />
                      <span className="text-[10px] text-slate-700">취업희망</span>
                    </span>
                    <span className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded shadow-2xs">
                      <span className="w-1.5 h-3 bg-rose-500 rounded-full ring-1 ring-white shadow-2xs shrink-0" />
                      <span className="text-[10px] text-slate-700">미희망</span>
                    </span>
                  </div>
                </div>
              )}


            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3. 학급별 바둑판 그리드 뷰 (EmploymentStatusGrid 연동) */}
      <Card className="border-slate-200/80 shadow-2xs bg-white rounded-2xl overflow-hidden relative min-h-[400px]">
        {/* 서버 라우팅 중일 때 표시되는 스마트 블러 오버레이 로더 */}
        {isRouting && (
          <div className="absolute inset-0 bg-white/75 backdrop-blur-[2px] z-30 flex flex-col items-center justify-center gap-3 rounded-2xl animate-in fade-in duration-150">
            <div className="flex items-center gap-2.5 bg-slate-900 text-white px-5 py-2.5 rounded-full shadow-xl text-xs font-bold animate-pulse">
              <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
              <span>{loadingTargetText || '데이터를 불러오는 중...'}</span>
            </div>
          </div>
        )}

        <CardContent className="p-3 sm:p-4">
          <div key={`${currentAY}-${grade}-${selectedMajor}-${selectedClass}-${selectedStatus}`} className="animate-in fade-in duration-200">
            <EmploymentStatusGrid
              allData={customRule && showOnlyMatched && customMatchedStudents ? customMatchedStudents : filteredData}
              userProfile={userProfile}
              teacherProfiles={teacherProfiles}
              baseYear={currentAY}
              grade={grade}
              graduationYear={selectedYear}
              hideSearchHeader={true}
              externalSearchQuery={searchQuery}
              externalCustomRule={customRule}
              externalRankingMap={rankingMap}
              onStudentUpdate={handleStudentUpdate}
            />
          </div>
        </CardContent>
      </Card>

      {/* 자유 커스텀 조건 조합 모달 */}
      <CustomCombinationModal
        isOpen={isCustomModalOpen}
        onClose={() => setIsCustomModalOpen(false)}
        onApply={(rule) => setCustomRule(rule)}
        currentRule={customRule}
        allCertificates={allCertificates}
        allMajors={majorOptions}
        allCourses={courseOptions.items}
        allStudents={filteredData}
        rankingMap={rankingMap}
      />
    </div>
  );
}


