'use client';

// ==============================================================================
// src/app/(dashboard)/teaching-support/patrol-report/patrol-report-client.tsx
// 순회지도 결과보고서 통합 클라이언트 (현장실습 DB 연동 + 프리셋 + 실시간 A4 미리보기)
// ==============================================================================

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PatrolReportSheet,
  PatrolReportData,
  ChecklistAnswer,
  PATROL_CHECKLIST_ITEMS,
  VIOLATION_OPTIONS,
  ACTION_OPTIONS,
  RESULT_OPTIONS,
} from './patrol-report-sheet';
import {
  Printer,
  RotateCcw,
  Save,
  Check,
  FileText,
  Sparkles,
  Building2,
  UserCheck,
  ClipboardCheck,
  MessageSquare,
  Edit3,
  Eye,
  Clock,
  ChevronDown,
  ChevronUp,
  Search,
  Loader2,
  Phone,
  MapPin,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';

export interface TraineeOption {
  id: string;
  studentId: string;
  studentName: string;
  major: string;
  grade: number;
  classInfo: string;
  studentNumber: string;
  companyName: string;
  companyAddress: string;
  hiringStatus: string;
  isFieldTraining: boolean;
  formattedLabel: string;
}

export interface CompanyOption {
  id: string;
  name: string;
  location: string;
}

interface PatrolReportClientProps {
  userProfile?: any;
  trainees: TraineeOption[];
  companies: CompanyOption[];
}

const STORAGE_KEY = 'patrol_report_draft_v1';

const INTERVIEW_PRESETS = {
  company: [
    '현장실습생 근무 태도, 안전수칙 준수, 생산공정에 대한 업무 이해도',
    '성실한 근무태도와 안전수칙 준수 여부, 기업현장교사 지도 현황 및 직무 적응도 확인',
    '현장실습생 업무 수행 능력, 동료와의 협업 태도 및 향후 채용전환 일정 협의',
  ],
  student: [
    '1. 현장에 안전수칙을 지키며 잘 적응하고 있고, 동료들과 원만한 관계를 유지하고 있음.\n2. 작업 시 안전수칙을 준수하고 맡은 업무를 책임감 있게 수행하고 있음.\n3. 현장실습을 통해 실무능력과 직무 이해도가 향상되고 있으며, 전반적인 실습에 만족하고 있음.',
    '1. 기업현장교사의 지도에 따라 안전장비를 착용하고 성실하게 실습에 임하고 있음.\n2. 근무 환경 및 복리후생에 만족하며 애로사항 없이 원활히 적응 중임.\n3. 출퇴근 시간 및 현장 규정을 철저히 준수할 것을 당부함.',
  ],
  opinion: [
    '현장실습생은 성실한 근무태도와 적극적인 자세로 실습에 참여하고 있으며 기업의 업무환경에도 원활하게 적응하고 있음. 전공관련 실무능력과 직무 이해도가 향상되고 있어 기업과 학생 모두 만족스러운 현장실습이 이루어지고 있음을 확인 함.',
    '기업의 안전보건 관리체계 및 기업현장교사의 체계적인 지도가 잘 이루어지고 있으며, 실습생 또한 성실히 참여하고 있어 향후 안정적인 채용전환이 기대됨.',
  ],
};

function createDefaultChecklist(): Record<string, ChecklistAnswer> {
  const map: Record<string, ChecklistAnswer> = {};
  PATROL_CHECKLIST_ITEMS.forEach((item) => {
    if (!item.isHeaderOnly) {
      map[item.id] = 'yes';
    }
  });
  return map;
}

function formatGuidanceDateTime(dateIso: string, timeStr: string): string {
  if (!dateIso) return '';
  const parts = dateIso.split('-');
  if (parts.length !== 3) return dateIso;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  return timeStr ? `${y} . ${m}. ${d}. (${timeStr})` : `${y} . ${m}. ${d}.`;
}

function formatKoreanDate(dateIso: string): string {
  if (!dateIso) return '';
  const parts = dateIso.split('-');
  if (parts.length !== 3) return dateIso;
  return `${Number(parts[0])}년 ${Number(parts[1])}월 ${Number(parts[2])}일`;
}

export function PatrolReportClient({
  userProfile,
  trainees,
  companies,
}: PatrolReportClientProps) {
  const defaultName = userProfile?.full_name || userProfile?.name || '이호중';
  const today = React.useMemo(() => new Date(), []);
  const todayIso = React.useMemo(() => format(today, 'yyyy-MM-dd'), [today]);

  // 빠른 선택 상태
  const [selectedTraineeId, setSelectedTraineeId] = React.useState<string>('');
  const [selectedCompanyKey, setSelectedCompanyKey] = React.useState<string>('');
  const [searchKeyword, setSearchKeyword] = React.useState<string>('');

  // 문서 데이터 상태
  const [companyName, setCompanyName] = React.useState('');
  const [guidanceDate, setGuidanceDate] = React.useState(todayIso);
  const [guidanceTime, setGuidanceTime] = React.useState('14:00');
  const [companyAddress, setCompanyAddress] = React.useState('');
  const [companyPhone, setCompanyPhone] = React.useState('');
  const [traineeText, setTraineeText] = React.useState('');

  const [checklist, setChecklist] = React.useState<Record<string, ChecklistAnswer>>(
    createDefaultChecklist
  );
  const [showChecklistEditor, setShowChecklistEditor] = React.useState(false);

  const [dailyHours, setDailyHours] = React.useState('8');
  const [weeklyHours, setWeeklyHours] = React.useState('40');
  const [safetyAccident, setSafetyAccident] = React.useState<'yes' | 'no'>('no');
  const [violations, setViolations] = React.useState<string[]>(['none']);
  const [actions, setActions] = React.useState<string[]>([]);
  const [results, setResults] = React.useState<string[]>([]);

  const [companyInterview, setCompanyInterview] = React.useState(INTERVIEW_PRESETS.company[0]);
  const [studentInterview, setStudentInterview] = React.useState(INTERVIEW_PRESETS.student[0]);
  const [overallOpinion, setOverallOpinion] = React.useState(INTERVIEW_PRESETS.opinion[0]);
  const [satisfaction, setSatisfaction] = React.useState<1 | 2 | 3 | 4 | 5>(5);

  const [reporterAffiliation, setReporterAffiliation] = React.useState(
    '대구공업고등학교\n(산학협력부)'
  );
  const [reporterPosition, setReporterPosition] = React.useState('교사');
  const [reporterName, setReporterName] = React.useState(defaultName);

  const [companionAffiliation, setCompanionAffiliation] = React.useState('');
  const [companionPosition, setCompanionPosition] = React.useState('');
  const [companionName, setCompanionName] = React.useState('');
  const [showCompanion, setShowCompanion] = React.useState(false);

  const [reportDate, setReportDate] = React.useState(todayIso);
  const [activeTab, setActiveTab] = React.useState<'edit' | 'preview'>('edit');
  const [editSection, setEditSection] = React.useState<'basic' | 'check' | 'interview'>('basic');
  const [savedAlert, setSavedAlert] = React.useState(false);
  const [addressScriptError, setAddressScriptError] = React.useState('');
  const [companySearchLoading, setCompanySearchLoading] = React.useState(false);
  const [companySearchResults, setCompanySearchResults] = React.useState<
    Array<{ id: string; name: string; address: string; phone: string; category: string }>
  >([]);
  const [companySearchNotice, setCompanySearchNotice] = React.useState('');
  const [showCompanySearchPanel, setShowCompanySearchPanel] = React.useState(false);

  // 로컬 임시저장 복원
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.companyName !== undefined) setCompanyName(saved.companyName);
      if (saved.guidanceDate) setGuidanceDate(saved.guidanceDate);
      if (saved.guidanceTime !== undefined) setGuidanceTime(saved.guidanceTime);
      if (saved.companyAddress !== undefined) setCompanyAddress(saved.companyAddress);
      if (saved.companyPhone !== undefined) setCompanyPhone(saved.companyPhone);
      if (saved.traineeText !== undefined) setTraineeText(saved.traineeText);
      if (saved.checklist) setChecklist(saved.checklist);
      if (saved.dailyHours !== undefined) setDailyHours(saved.dailyHours);
      if (saved.weeklyHours !== undefined) setWeeklyHours(saved.weeklyHours);
      if (saved.safetyAccident) setSafetyAccident(saved.safetyAccident);
      if (Array.isArray(saved.violations)) setViolations(saved.violations);
      if (Array.isArray(saved.actions)) setActions(saved.actions);
      if (Array.isArray(saved.results)) setResults(saved.results);
      if (saved.companyInterview !== undefined) setCompanyInterview(saved.companyInterview);
      if (saved.studentInterview !== undefined) setStudentInterview(saved.studentInterview);
      if (saved.overallOpinion !== undefined) setOverallOpinion(saved.overallOpinion);
      if (saved.satisfaction) setSatisfaction(saved.satisfaction);
      if (saved.reporterAffiliation !== undefined) setReporterAffiliation(saved.reporterAffiliation);
      if (saved.reporterPosition !== undefined) setReporterPosition(saved.reporterPosition);
      if (saved.reporterName !== undefined) setReporterName(saved.reporterName);
      if (saved.companionAffiliation !== undefined) setCompanionAffiliation(saved.companionAffiliation);
      if (saved.companionPosition !== undefined) setCompanionPosition(saved.companionPosition);
      if (saved.companionName !== undefined) setCompanionName(saved.companionName);
      if (saved.reportDate) setReportDate(saved.reportDate);
    } catch {
      // ignore storage errors
    }
  }, []);

  // 업체별 현재 현장실습 진행중 학생 그룹
  const companyGroups = React.useMemo(() => {
    const map = new Map<
      string,
      { companyName: string; companyAddress: string; students: TraineeOption[] }
    >();
    trainees.forEach((t) => {
      const existing = map.get(t.companyName);
      if (existing) {
        existing.students.push(t);
        if (!existing.companyAddress && t.companyAddress) {
          existing.companyAddress = t.companyAddress;
        }
      } else {
        const comp = companies.find((c) => c.name === t.companyName);
        map.set(t.companyName, {
          companyName: t.companyName,
          companyAddress: t.companyAddress || comp?.location || '',
          students: [t],
        });
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      a.companyName.localeCompare(b.companyName, 'ko')
    );
  }, [trainees, companies]);

  const filteredCompanyGroups = React.useMemo(() => {
    const q = searchKeyword.trim().toLowerCase();
    if (!q) return companyGroups;
    return companyGroups.filter(
      (g) =>
        g.companyName.toLowerCase().includes(q) ||
        g.students.some(
          (s) =>
            s.studentName.toLowerCase().includes(q) ||
            s.major.toLowerCase().includes(q)
        )
    );
  }, [companyGroups, searchKeyword]);

  // 기업 선택 시 해당 기업의 현재 현장실습 진행중 학생 전체 자동 적용
  const handleSelectCompanyGroup = React.useCallback(
    (targetCompanyName: string) => {
      const group = companyGroups.find((g) => g.companyName === targetCompanyName);
      if (!group) return;
      setSelectedCompanyKey(group.companyName);
      setSelectedTraineeId(group.students[0]?.id || '');
      setCompanyName(group.companyName);
      if (group.companyAddress) {
        setCompanyAddress(group.companyAddress);
      }
      setTraineeText(group.students.map((s) => s.formattedLabel).join(', '));
    },
    [companyGroups]
  );

  // 현장실습생 개별 선택 시 자동 채우기
  const handleSelectTrainee = React.useCallback(
    (traineeId: string) => {
      setSelectedTraineeId(traineeId);
      const found = trainees.find((t) => t.id === traineeId);
      if (!found) return;

      setSelectedCompanyKey(found.companyName);
      setCompanyName(found.companyName);
      if (found.companyAddress) {
        setCompanyAddress(found.companyAddress);
      } else {
        const comp = companies.find((c) => c.name === found.companyName);
        if (comp?.location) setCompanyAddress(comp.location);
      }

      setTraineeText(found.formattedLabel);
    },
    [trainees, companies]
  );

  // 검색어 입력 시: 기업명이 정확히 일치하면 해당 기업 학생 전체 적용, 학생명이 정확히 일치(1명)하면 해당 학생 적용
  const handleSearchChange = (value: string) => {
    setSearchKeyword(value);
    const trimmed = value.trim();
    if (!trimmed) return;

    const exactCompany = companyGroups.find((g) => g.companyName === trimmed);
    if (exactCompany) {
      handleSelectCompanyGroup(exactCompany.companyName);
      return;
    }

    const exactStudents = trainees.filter((t) => t.studentName === trimmed);
    if (exactStudents.length === 1) {
      handleSelectTrainee(exactStudents[0].id);
    }
  };

  // 동일 업체 전체 실습생 한번에 채우기 (현장실습 이력이 있는 학생 우선, 없으면 취업 학생)
  const handleFillAllCompanyTrainees = () => {
    if (!companyName.trim()) return;
    const sameCompany = trainees.filter((t) => t.companyName === companyName.trim());
    if (sameCompany.length === 0) return;
    const fieldTrainingOnly = sameCompany.filter((t) => t.isFieldTraining);
    const targets = fieldTrainingOnly.length > 0 ? fieldTrainingOnly : sameCompany;
    setTraineeText(targets.map((t) => t.formattedLabel).join(', '));
  };

  const toggleChecklist = (id: string, value: ChecklistAnswer) => {
    setChecklist((prev) => ({ ...prev, [id]: value }));
  };

  const setAllChecklist = (value: ChecklistAnswer) => {
    const next: Record<string, ChecklistAnswer> = {};
    PATROL_CHECKLIST_ITEMS.forEach((item) => {
      if (!item.isHeaderOnly) next[item.id] = value;
    });
    setChecklist(next);
  };

  const toggleMultiOption = (
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    id: string,
    exclusiveNone = false
  ) => {
    setList((prev) => {
      if (exclusiveNone && id === 'none') {
        return prev.includes('none') ? [] : ['none'];
      }
      const withoutNone = exclusiveNone ? prev.filter((x) => x !== 'none') : prev;
      if (withoutNone.includes(id)) {
        return withoutNone.filter((x) => x !== id);
      }
      return [...withoutNone, id];
    });
  };

  const handleSaveDraft = () => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          companyName,
          guidanceDate,
          guidanceTime,
          companyAddress,
          companyPhone,
          traineeText,
          checklist,
          dailyHours,
          weeklyHours,
          safetyAccident,
          violations,
          actions,
          results,
          companyInterview,
          studentInterview,
          overallOpinion,
          satisfaction,
          reporterAffiliation,
          reporterPosition,
          reporterName,
          companionAffiliation,
          companionPosition,
          companionName,
          reportDate,
        })
      );
      setSavedAlert(true);
      setTimeout(() => setSavedAlert(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleOpenAddressSearch = (initialQuery?: string) => {
    setAddressScriptError('');
    const openPostcode = () => {
      const daum = (window as any).daum;
      if (!daum?.Postcode) {
        setAddressScriptError('주소 검색 창을 열 수 없습니다.');
        return;
      }
      new daum.Postcode({
        oncomplete: (data: any) => {
          const baseAddr =
            data.userSelectedType === 'R'
              ? data.roadAddress
              : data.jibunAddress || data.roadAddress;
          setCompanyAddress(baseAddr || '');
        },
      }).open(initialQuery ? { q: initialQuery } : undefined);
    };

    if ((window as any).daum?.Postcode) {
      openPostcode();
      return;
    }

    const existingScript = document.querySelector(
      'script[src*="daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js"]'
    ) as HTMLScriptElement | null;

    if (existingScript) {
      existingScript.addEventListener('load', openPostcode, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    script.async = true;
    script.onload = openPostcode;
    script.onerror = () => {
      setAddressScriptError('주소 검색 스크립트를 불러오지 못했습니다. 네트워크를 확인해주세요.');
    };
    document.body.appendChild(script);
  };

  const handleSearchCompanyPlace = async () => {
    const q = companyName.trim();
    if (!q) {
      setCompanySearchNotice('먼저 현장실습 기관명을 입력해주세요.');
      setShowCompanySearchPanel(true);
      setCompanySearchResults([]);
      return;
    }

    setCompanySearchLoading(true);
    setCompanySearchNotice('');
    setShowCompanySearchPanel(true);
    try {
      const res = await fetch(
        `/api/teaching-support/company-search?query=${encodeURIComponent(q)}`
      );
      const data = await res.json();

      if (data.configured === false) {
        setCompanySearchResults([]);
        setCompanySearchNotice(
          'KAKAO_REST_API_KEY가 아직 설정되지 않았습니다. 아래 [우편번호 팝업으로 찾기]를 사용하거나 .env.local에 키를 추가해주세요.'
        );
        return;
      }

      if (!res.ok || data.error) {
        setCompanySearchResults([]);
        setCompanySearchNotice(data.error || '기관 검색 중 오류가 발생했습니다.');
        return;
      }

      const list = Array.isArray(data.results) ? data.results : [];
      setCompanySearchResults(list);
      if (list.length === 0) {
        setCompanySearchNotice('검색 결과가 없습니다. 기관명을 줄여 검색해보세요.');
      }
    } catch {
      setCompanySearchResults([]);
      setCompanySearchNotice('네트워크 오류로 기관 검색에 실패했습니다.');
    } finally {
      setCompanySearchLoading(false);
    }
  };

  const handleApplyCompanyPlace = (place: {
    name: string;
    address: string;
    phone: string;
  }) => {
    if (place.name) setCompanyName(place.name);
    if (place.address) setCompanyAddress(place.address);
    if (place.phone) setCompanyPhone(place.phone);
    setShowCompanySearchPanel(false);
    setCompanySearchResults([]);
    setCompanySearchNotice('');
  };

  const handleReset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setSelectedTraineeId('');
    setSelectedCompanyKey('');
    setCompanyName('');
    setGuidanceDate(todayIso);
    setGuidanceTime('14:00');
    setCompanyAddress('');
    setCompanyPhone('');
    setTraineeText('');
    setChecklist(createDefaultChecklist());
    setDailyHours('8');
    setWeeklyHours('40');
    setSafetyAccident('no');
    setViolations(['none']);
    setActions([]);
    setResults([]);
    setCompanyInterview(INTERVIEW_PRESETS.company[0]);
    setStudentInterview(INTERVIEW_PRESETS.student[0]);
    setOverallOpinion(INTERVIEW_PRESETS.opinion[0]);
    setSatisfaction(5);
    setReporterAffiliation('대구공업고등학교\n(산학협력부)');
    setReporterPosition('교사');
    setReporterName(defaultName);
    setCompanionAffiliation('');
    setCompanionPosition('');
    setCompanionName('');
    setReportDate(todayIso);
  };

  const sheetData: PatrolReportData = React.useMemo(
    () => ({
      companyName,
      guidanceDateTimeText: formatGuidanceDateTime(guidanceDate, guidanceTime),
      companyAddress,
      companyPhone,
      traineeText,
      checklist,
      dailyHours,
      weeklyHours,
      safetyAccident,
      violations,
      actions,
      results,
      companyInterview,
      studentInterview,
      overallOpinion,
      satisfaction,
      reporterAffiliation,
      reporterPosition,
      reporterName,
      companionAffiliation,
      companionPosition,
      companionName,
      reportDateText: formatKoreanDate(reportDate),
    }),
    [
      companyName,
      guidanceDate,
      guidanceTime,
      companyAddress,
      companyPhone,
      traineeText,
      checklist,
      dailyHours,
      weeklyHours,
      safetyAccident,
      violations,
      actions,
      results,
      companyInterview,
      studentInterview,
      overallOpinion,
      satisfaction,
      reporterAffiliation,
      reporterPosition,
      reporterName,
      companionAffiliation,
      companionPosition,
      companionName,
      reportDate,
    ]
  );

  const yesCount = Object.values(checklist).filter((v) => v === 'yes').length;
  const noCount = Object.values(checklist).filter((v) => v === 'no').length;

  return (
    <div className="flex flex-col gap-4 sm:gap-5 w-full pt-1 pb-20 sm:pb-16 print:p-0 print:m-0 print:pt-0 print:pb-0 print:block">
      {/* 상단 타이틀 헤더 (다른 교수학습지원 페이지와 동일한 카드 밖 독립 헤더, 인쇄 시 숨김) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between shrink-0 px-1 gap-2.5 print:hidden">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl bg-blue-50 flex items-center justify-center border border-blue-100 shrink-0">
              <FileText className="h-4 w-4 sm:h-5 sm:w-5 text-blue-600" />
            </div>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight text-slate-900 leading-tight">
              순회지도 결과보고서
            </h2>
            <span className="text-[10px] sm:text-[11px] bg-blue-600 text-white px-2 sm:px-2.5 py-0.5 rounded-full font-black whitespace-nowrap">
              서식 9 · A4 2매
            </span>
          </div>
          <p className="text-slate-500 text-[11px] sm:text-xs font-medium">
            현장실습생 선택 시 기관·주소·학생 정보가 자동 입력되며, 실시간 A4 공문서 출력이 가능합니다.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="h-8 sm:h-9 px-3 rounded-xl border-slate-200/80 text-xs font-bold gap-1.5 text-slate-700 hover:bg-slate-50 shadow-2xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            초기화
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSaveDraft}
            className="h-8 sm:h-9 px-3 rounded-xl border-slate-200/80 text-xs font-bold gap-1.5 text-slate-700 hover:bg-slate-50 shadow-2xs"
          >
            {savedAlert ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                임시저장됨
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                임시저장
              </>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => window.print()}
            className="h-8 sm:h-9 px-3.5 rounded-xl text-xs font-bold gap-1.5 bg-slate-900 hover:bg-slate-800 text-white shadow-2xs"
          >
            <Printer className="h-3.5 w-3.5" />
            A4 인쇄 / PDF 저장
          </Button>
        </div>
      </div>

      {/* 모바일 탭 전환 (인쇄 시 숨김) */}
      <div className="grid grid-cols-2 gap-2 lg:hidden print:hidden">
        <Button
          type="button"
          variant={activeTab === 'edit' ? 'default' : 'outline'}
          onClick={() => setActiveTab('edit')}
          className="h-10 rounded-xl text-xs font-bold gap-1.5"
        >
          <Edit3 className="h-3.5 w-3.5" />
          내용 입력
        </Button>
        <Button
          type="button"
          variant={activeTab === 'preview' ? 'default' : 'outline'}
          onClick={() => setActiveTab('preview')}
          className="h-10 rounded-xl text-xs font-bold gap-1.5"
        >
          <Eye className="h-3.5 w-3.5" />
          A4 미리보기
        </Button>
      </div>

      {/* 메인 2단 그리드 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start print:block">
        {/* ============================================================== */}
        {/* 좌측 패널: 입력 폼 (인쇄 시 숨김)                              */}
        {/* ============================================================== */}
        <div
          className={cn(
            'lg:col-span-5 space-y-3 print:hidden',
            activeTab === 'edit' ? 'block' : 'hidden lg:block'
          )}
        >
          {/* 좌측 입력 3-탭 네비게이션 */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80">
            {[
              {
                key: 'basic' as const,
                label: '① 기본정보',
                badge: companyName.trim() ? '입력됨' : undefined,
              },
              {
                key: 'check' as const,
                label: '② 점검·실태',
                badge: `${yesCount + noCount}/20`,
              },
              {
                key: 'interview' as const,
                label: '③ 면담·제출',
                badge: `${satisfaction}점`,
              },
            ].map((tab) => {
              const isCurrent = editSection === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setEditSection(tab.key)}
                  className={cn(
                    'py-2 px-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer',
                    isCurrent
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200/70'
                      : 'text-slate-500 hover:text-slate-800'
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={cn(
                        'text-[9.5px] px-1.5 py-0.2 rounded-full font-extrabold',
                        isCurrent
                          ? 'bg-blue-50 text-blue-700'
                          : 'bg-slate-200/70 text-slate-600'
                      )}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {editSection === 'basic' && (
            <div className="space-y-3">
          {/* 1. 현장실습 DB 빠른 불러오기 (기업 검색 시 해당 실습생 전체 적용) */}
          <Card className="p-3.5 rounded-2xl border-slate-200/80 shadow-2xs space-y-2.5 bg-gradient-to-br from-emerald-50/40 to-white">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                <h2 className="text-xs sm:text-sm font-bold text-slate-800">현장실습 DB 자동 불러오기</h2>
              </div>
              <Badge variant="outline" className="text-[10px] bg-white">
                진행중 {trainees.length}명 · {companyGroups.length}개 업체
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                placeholder="업체명·학생명 검색..."
                value={searchKeyword}
                onChange={(e) => handleSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredCompanyGroups.length === 1) {
                    e.preventDefault();
                    handleSelectCompanyGroup(filteredCompanyGroups[0].companyName);
                  }
                }}
                className="h-8.5 text-xs bg-white rounded-xl"
              />
              <Select value={selectedCompanyKey} onValueChange={handleSelectCompanyGroup}>
                <SelectTrigger className="h-8.5 text-xs bg-white rounded-xl">
                  <SelectValue placeholder="업체 선택 시 학생 전체 입력" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {filteredCompanyGroups.length === 0 ? (
                    <div className="p-3 text-xs text-slate-400 text-center">
                      현재 현장실습 진행중인 업체가 없습니다.
                    </div>
                  ) : (
                    filteredCompanyGroups.map((g) => (
                      <SelectItem key={g.companyName} value={g.companyName} className="text-xs">
                        <span className="font-semibold">{g.companyName}</span>
                        <span className="text-slate-500 ml-1.5">
                          ({g.students.length}명 · {g.students.map((s) => s.studentName).join(', ')})
                        </span>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
              {searchKeyword.trim() && filteredCompanyGroups.length > 0 && (
                <div className="max-h-40 overflow-y-auto space-y-1.5 rounded-xl border border-emerald-200/70 bg-white p-1.5">
                  {filteredCompanyGroups.slice(0, 8).map((g) => (
                    <div
                      key={g.companyName}
                      className={cn(
                        'rounded-lg border p-2 transition-colors space-y-1',
                        selectedCompanyKey === g.companyName
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-slate-50/50 border-slate-200/70'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectCompanyGroup(g.companyName)}
                        className="w-full text-left flex items-center justify-between gap-2 group"
                      >
                        <span className="text-xs font-bold text-slate-800 group-hover:text-emerald-700 truncate">
                          {g.companyName} ({g.students.length}명)
                        </span>
                        <span className="text-[10.5px] text-emerald-700 font-bold shrink-0 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                          전체 적용
                        </span>
                      </button>
                      <div className="flex flex-wrap gap-1">
                        {g.students.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => handleSelectTrainee(st.id)}
                            className="text-[10.5px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 hover:border-emerald-400 hover:text-emerald-700"
                          >
                            {st.formattedLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
          </Card>

          {/* 2. 기본 정보 (기관, 지도일시, 주소, 연락처, 실습생) */}
          <Card className="p-3.5 rounded-2xl border-slate-200/80 shadow-2xs space-y-2.5">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-blue-600" />
              <h2 className="text-xs sm:text-sm font-bold text-slate-800">기관 및 지도 기본정보</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="space-y-1 sm:col-span-3">
                <Label className="text-[11px] font-semibold text-slate-600">현장실습 기관</Label>
                <div className="flex gap-1.5">
                  <Input
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearchCompanyPlace();
                      }
                    }}
                    placeholder="예: 한국수자원공사 인재개발원"
                    className="h-8.5 text-xs rounded-xl flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSearchCompanyPlace}
                    disabled={companySearchLoading}
                    className="h-8.5 px-3 rounded-xl text-xs font-semibold gap-1.5 shrink-0"
                  >
                    {companySearchLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    기관 검색
                  </Button>
                </div>

                {showCompanySearchPanel && (
                  <div className="mt-1.5 rounded-xl border border-blue-200/80 bg-blue-50/40 p-2 space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[10.5px] font-bold text-blue-800">
                        기관 주소·연락처 검색 결과
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowCompanySearchPanel(false)}
                        className="text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {companySearchNotice && (
                      <div className="text-[11px] text-slate-600 bg-white rounded-lg p-2 border border-slate-200/70 space-y-1.5">
                        <p>{companySearchNotice}</p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenAddressSearch(companyName.trim())}
                          className="h-7 text-[11px] rounded-lg"
                        >
                          우편번호 팝업으로 찾기
                        </Button>
                      </div>
                    )}

                    {companySearchResults.length > 0 && (
                      <div className="max-h-44 overflow-y-auto space-y-1">
                        {companySearchResults.map((place) => (
                          <button
                            key={place.id}
                            type="button"
                            onClick={() => handleApplyCompanyPlace(place)}
                            className="w-full text-left bg-white hover:bg-blue-50/70 border border-slate-200/70 rounded-lg p-2 transition-colors space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-800">
                                {place.name}
                              </span>
                              {place.category && (
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {place.category}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                              {place.address && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="h-3 w-3 text-slate-400 shrink-0" />
                                  {place.address}
                                </span>
                              )}
                              {place.phone && (
                                <span className="flex items-center gap-1">
                                  <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                  {place.phone}
                                </span>
                              )}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">지도일자</Label>
                <Input
                  type="date"
                  value={guidanceDate}
                  onChange={(e) => setGuidanceDate(e.target.value)}
                  className="h-8.5 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">지도시간</Label>
                <div className="relative">
                  <Clock className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    type="time"
                    value={guidanceTime}
                    onChange={(e) => setGuidanceTime(e.target.value)}
                    className="h-8.5 text-xs pl-8 rounded-xl"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">연락처</Label>
                <Input
                  value={companyPhone}
                  onChange={(e) => setCompanyPhone(e.target.value)}
                  placeholder="042-870-7000"
                  className="h-8.5 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1 sm:col-span-3">
                <Label className="text-[11px] font-semibold text-slate-600">주소</Label>
                <div className="flex gap-1.5">
                  <Input
                    value={companyAddress}
                    onChange={(e) => setCompanyAddress(e.target.value)}
                    placeholder="예: 대전광역시 유성구 유성대로 1689번길 125"
                    className="h-8.5 text-xs rounded-xl flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenAddressSearch(companyName.trim())}
                    className="h-8.5 px-3 rounded-xl text-xs font-semibold gap-1.5 shrink-0"
                  >
                    <Search className="h-3.5 w-3.5" />
                    주소 검색
                  </Button>
                </div>
                {addressScriptError && (
                  <p className="text-[11px] text-rose-600">{addressScriptError}</p>
                )}
              </div>

              <div className="space-y-1 sm:col-span-3">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold text-slate-600">현장실습생</Label>
                  {companyName.trim() && (
                    <button
                      type="button"
                      onClick={handleFillAllCompanyTrainees}
                      className="text-[10.5px] font-semibold text-blue-600 hover:underline"
                    >
                      + 동일 업체 학생 모두 넣기
                    </button>
                  )}
                </div>
                <Input
                  value={traineeText}
                  onChange={(e) => setTraineeText(e.target.value)}
                  placeholder="예: 스마트전기과 3학년 1반 13번 유은혁"
                  className="h-8.5 text-xs rounded-xl"
                />
              </div>
            </div>
          </Card>
            </div>
          )}

          {editSection === 'check' && (
            <div className="space-y-3">
          {/* 3. 점검 체크리스트 (20항목) */}
          <Card className="p-3.5 rounded-2xl border-slate-200/80 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold text-slate-800">지도 내용 점검표</h2>
                <Badge variant="secondary" className="text-[10px]">
                  예 {yesCount} · 아니오 {noCount}
                </Badge>
              </div>
              <button
                type="button"
                onClick={() => setShowChecklistEditor((v) => !v)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1"
              >
                {showChecklistEditor ? (
                  <>
                    접기 <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    항목 수정 <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAllChecklist('yes')}
                className="h-7 text-[11px] rounded-lg flex-1"
              >
                전체 예(○)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAllChecklist('no')}
                className="h-7 text-[11px] rounded-lg flex-1"
              >
                전체 아니오(○)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAllChecklist('none')}
                className="h-7 text-[11px] rounded-lg flex-1"
              >
                전체 해제
              </Button>
            </div>

            {showChecklistEditor && (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1 custom-scrollbar pt-1">
                {PATROL_CHECKLIST_ITEMS.map((item) => {
                  if (item.isHeaderOnly) {
                    return (
                      <div key={item.id} className="text-[11px] font-bold text-slate-700 pt-1">
                        {item.label}
                      </div>
                    );
                  }
                  const val = checklist[item.id] || 'none';
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200/70"
                    >
                      <span className="text-[11px] text-slate-700 leading-snug flex-1">
                        {item.label}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {(['yes', 'no'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => toggleChecklist(item.id, val === opt ? 'none' : opt)}
                            className={cn(
                              'px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-colors',
                              val === opt
                                ? opt === 'yes'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-100'
                            )}
                          >
                            {opt === 'yes' ? '예' : '아니오'}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* 4. 현장실습 실태 */}
          <Card className="p-4 rounded-2xl border-slate-200/80 shadow-sm space-y-3">
            <h2 className="text-sm font-bold text-slate-800">현장실습 실태 (2페이지)</h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">1일 실습시간</Label>
                <div className="relative">
                  <Input
                    value={dailyHours}
                    onChange={(e) => setDailyHours(e.target.value)}
                    className="h-8.5 text-xs pr-9 rounded-xl"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                    시간
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">1주 실습시간</Label>
                <div className="relative">
                  <Input
                    value={weeklyHours}
                    onChange={(e) => setWeeklyHours(e.target.value)}
                    className="h-8.5 text-xs pr-9 rounded-xl"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                    시간
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-slate-600">안전사고 발생 여부</Label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'no', label: '무 (안전사고 없음)' },
                  { id: 'yes', label: '유 (발생)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSafetyAccident(opt.id as 'yes' | 'no')}
                    className={cn(
                      'h-8.5 rounded-xl text-xs font-semibold border transition-colors',
                      safetyAccident === opt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold text-slate-600">위반사항</Label>
              <div className="flex flex-wrap gap-1.5">
                {VIOLATION_OPTIONS.map((opt) => {
                  const active = violations.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleMultiOption(violations, setViolations, opt.id, true)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors',
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {!violations.includes('none') && (
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">조치</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {ACTION_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleMultiOption(actions, setActions, opt.id)}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-medium border',
                          actions.includes(opt.id)
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">결과</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {RESULT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleMultiOption(results, setResults, opt.id)}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-medium border',
                          results.includes(opt.id)
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </Card>
            </div>
          )}

          {editSection === 'interview' && (
            <div className="space-y-3">
          {/* 5. 학생 및 기업체 면담 내용 & 만족도 */}
          <Card className="p-3.5 rounded-2xl border-slate-200/80 shadow-2xs space-y-2.5">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-violet-600" />
              <h2 className="text-sm font-bold text-slate-800">면담 내용 및 만족도</h2>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-semibold text-slate-600">산업체 면담내용</Label>
                <div className="flex gap-1">
                  {INTERVIEW_PRESETS.company.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCompanyInterview(preset)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium"
                    >
                      예시{idx + 1}
                    </button>
                  ))}
                </div>
              </div>
              <Textarea
                rows={2}
                value={companyInterview}
                onChange={(e) => setCompanyInterview(e.target.value)}
                className="text-xs rounded-xl resize-y"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-semibold text-slate-600">
                  학생 면담내용 및 전달사항
                </Label>
                <div className="flex gap-1">
                  {INTERVIEW_PRESETS.student.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setStudentInterview(preset)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium"
                    >
                      예시{idx + 1}
                    </button>
                  ))}
                </div>
              </div>
              <Textarea
                rows={2}
                value={studentInterview}
                onChange={(e) => setStudentInterview(e.target.value)}
                className="text-xs rounded-xl resize-y"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] font-semibold text-slate-600">종합의견(애로사항)</Label>
                <div className="flex gap-1">
                  {INTERVIEW_PRESETS.opinion.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setOverallOpinion(preset)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium"
                    >
                      예시{idx + 1}
                    </button>
                  ))}
                </div>
              </div>
              <Textarea
                rows={2}
                value={overallOpinion}
                onChange={(e) => setOverallOpinion(e.target.value)}
                className="text-xs rounded-xl resize-y"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold text-slate-600">
                참여 학생의 기업 만족도
              </Label>
              <div className="grid grid-cols-5 gap-1.5">
                {[
                  { score: 5, label: '매우 만족' },
                  { score: 4, label: '만족' },
                  { score: 3, label: '보통' },
                  { score: 2, label: '불만족' },
                  { score: 1, label: '매우 불만족' },
                ].map((item) => (
                  <button
                    key={item.score}
                    type="button"
                    onClick={() => setSatisfaction(item.score as 1 | 2 | 3 | 4 | 5)}
                    className={cn(
                      'py-1.5 px-1 rounded-xl border text-center transition-colors',
                      satisfaction === item.score
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    )}
                  >
                    <div className="text-xs font-bold">{item.score}점</div>
                    <div className="text-[9.5px] opacity-80">{item.label}</div>
                  </button>
                ))}
              </div>
            </div>
          </Card>

          {/* 6. 보고자 / 동행자 / 보고일자 */}
          <Card className="p-3.5 rounded-2xl border-slate-200/80 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-slate-700" />
                <h2 className="text-sm font-bold text-slate-800">보고자 및 제출일</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCompanion((v) => !v)}
                className="text-[11px] font-semibold text-blue-600 hover:underline"
              >
                {showCompanion ? '동행자 접기' : '+ 동행자 입력'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1 col-span-3 sm:col-span-1">
                <Label className="text-[11px] font-semibold text-slate-600">소속(부서명)</Label>
                <Input
                  value={reporterAffiliation.replace('\n', ' ')}
                  onChange={(e) => setReporterAffiliation(e.target.value)}
                  className="h-8.5 text-xs rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">직위</Label>
                <Input
                  value={reporterPosition}
                  onChange={(e) => setReporterPosition(e.target.value)}
                  className="h-8.5 text-xs rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-600">성명</Label>
                <Input
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  className="h-8.5 text-xs rounded-xl"
                />
              </div>
            </div>

            {showCompanion && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">동행자 소속</Label>
                  <Input
                    value={companionAffiliation}
                    onChange={(e) => setCompanionAffiliation(e.target.value)}
                    placeholder="소속/부서"
                    className="h-8.5 text-xs rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">동행자 직위</Label>
                  <Input
                    value={companionPosition}
                    onChange={(e) => setCompanionPosition(e.target.value)}
                    placeholder="직위"
                    className="h-8.5 text-xs rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold text-slate-600">동행자 성명</Label>
                  <Input
                    value={companionName}
                    onChange={(e) => setCompanionName(e.target.value)}
                    placeholder="성명"
                    className="h-8.5 text-xs rounded-xl"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold text-slate-600">보고일자</Label>
              <Input
                type="date"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="h-8.5 text-xs rounded-xl"
              />
            </div>
          </Card>
            </div>
          )}

          {/* 하단 스텝 이동 바 */}
          <div className="flex items-center justify-between pt-0.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={editSection === 'basic'}
              onClick={() =>
                setEditSection(editSection === 'interview' ? 'check' : 'basic')
              }
              className="h-8 px-3 rounded-xl text-xs font-bold"
            >
              ← 이전 단계
            </Button>
            <span className="text-[11px] text-slate-400 font-medium">
              {editSection === 'basic' ? '1 / 3' : editSection === 'check' ? '2 / 3' : '3 / 3'}
            </span>
            <Button
              type="button"
              variant={editSection === 'interview' ? 'outline' : 'default'}
              size="sm"
              disabled={editSection === 'interview'}
              onClick={() =>
                setEditSection(editSection === 'basic' ? 'check' : 'interview')
              }
              className="h-8 px-3 rounded-xl text-xs font-bold"
            >
              다음 단계 →
            </Button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* 우측 패널: 실시간 A4 2페이지 미리보기 & 인쇄 뷰                */}
        {/* ============================================================== */}
        <div
          className={cn(
            'lg:col-span-7 lg:sticky lg:top-4 flex flex-col items-center justify-start print:static print:w-full print:block print:p-0',
            activeTab === 'preview' ? 'block' : 'hidden lg:block'
          )}
        >
          <div className="w-full max-w-[800px] mb-2 flex items-center justify-between text-xs text-slate-500 font-medium px-2 print:hidden">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              실시간 A4 공식 서식 2페이지 1:1 미리보기
            </span>
            <span className="text-[11px] text-slate-400">
              인쇄 시 서식 2장만 깔끔하게 출력됩니다.
            </span>
          </div>

          <div className="w-full flex justify-center overflow-x-auto custom-scrollbar p-1 print:p-0 print:m-0 print:overflow-visible">
            <PatrolReportSheet data={sheetData} />
          </div>
        </div>
      </div>
    </div>
  );
}
