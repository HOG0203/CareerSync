'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Building2, Plus, Trash2, Save, Sparkles, Check, Info } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { 
  saveStudentEmploymentHistory, 
  getStudentEmploymentHistory, 
  getMasterCompaniesList,
  EmploymentHistoryItem 
} from '@/app/students/actions';
import { BUSINESS_TYPE_OPTIONS } from '@/lib/types';

interface EmploymentHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: any | null;
  isAdmin?: boolean;
  masterCompanies?: any[];
  onSaved?: (studentId: string, updatedRecords: EmploymentHistoryItem[], primaryRecord: EmploymentHistoryItem | null) => void;
}

const COMPANY_TYPE_OPTIONS = [
  { label: '미지정', value: '미지정' },
  { label: '대기업', value: '대기업' },
  { label: '공기업', value: '공기업' },
  { label: '공무원', value: '공무원' },
  { label: '중견기업', value: '중견기업' },
  { label: '강소기업', value: '강소기업' },
  { label: '연계교육', value: '연계교육' },
  { label: '부사관', value: '부사관' },
  { label: '중소기업', value: '중소기업' },
  { label: '기타', value: '기타' },
];

export function EmploymentHistoryModal({
  isOpen,
  onClose,
  student,
  isAdmin = false,
  masterCompanies = [],
  onSaved,
}: EmploymentHistoryModalProps) {
  const { toast } = useToast();
  const [records, setRecords] = React.useState<EmploymentHistoryItem[]>([]);
  const [primaryIndex, setPrimaryIndex] = React.useState<number>(0);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const hasUserEditedRef = React.useRef(false);
  const studentRef = React.useRef(student);
  studentRef.current = student;

  // 등록 기업 목록 (masterCompanies prop 또는 서버 비동기 로드)
  const [companiesList, setCompaniesList] = React.useState<any[]>(masterCompanies || []);

  // masterCompanies 로드 및 백업 페치
  React.useEffect(() => {
    if (masterCompanies && masterCompanies.length > 0) {
      setCompaniesList(masterCompanies);
    } else if (isOpen) {
      getMasterCompaniesList()
        .then(data => {
          if (data && data.length > 0) {
            setCompaniesList(data);
          }
        })
        .catch(err => console.error('Failed to load registered companies:', err));
    }
  }, [masterCompanies, isOpen]);

  const studentId = student?.id;

  // 모달 열릴 때 학생 데이터로부터 초기 이력 목록 생성 (student?.id, isOpen 기준으로만 초기화)
  React.useEffect(() => {
    const currentStudent = studentRef.current;
    if (!isOpen || !currentStudent) {
      if (!isOpen) {
        hasUserEditedRef.current = false;
        const timer = setTimeout(() => {
          if (typeof document !== 'undefined') {
            document.body.style.pointerEvents = '';
          }
        }, 150);
        return () => clearTimeout(timer);
      }
      return;
    }

    hasUserEditedRef.current = false;

    // 1. student.employment_histories(정규화) -> student.remarks(레거시 JSON) 순으로 로컬 1차 파싱
    let initialList: EmploymentHistoryItem[] = [];
    if (Array.isArray(currentStudent.employment_histories) && currentStudent.employment_histories.length > 0) {
      initialList = currentStudent.employment_histories.map((item: any, idx: number) => ({
        id: item.id,
        order: item.order || item.employment_order || idx + 1,
        company: item.company || '',
        company_type: item.company_type || '미지정',
        business_type: item.business_type || '채용진행중',
        is_primary: Boolean(item.is_primary),
      }));
    } else if (currentStudent.remarks && typeof currentStudent.remarks === 'string' && currentStudent.remarks.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(currentStudent.remarks);
        if (Array.isArray(parsed) && parsed.length > 0) {
          initialList = parsed.map((item, idx) => ({
            order: item.order || idx + 1,
            company: item.company || '',
            company_type: item.company_type || '미지정',
            business_type: item.business_type || '채용진행중',
            is_primary: Boolean(item.is_primary),
          }));
        }
      } catch (e) {}
    }

    // 이력이 아직 배열로 없는 경우, 기존 단일 취업처(company)로 1차 레코드 자동 구성
    if (initialList.length === 0) {
      const currentCompany = (currentStudent.company || currentStudent.latest_training_company || '').trim();
      if (currentCompany !== '') {
        const defaultStatus = (currentStudent.business_type && currentStudent.business_type !== '미취업')
          ? currentStudent.business_type
          : '채용진행중';

        initialList.push({
          order: 1,
          company: currentCompany,
          company_type: currentStudent.company_type || '미지정',
          business_type: defaultStatus,
          is_primary: true,
        });
      }
    }

    // 대표 취업처 인덱스 탐색
    let primeIdx = initialList.findIndex(r => r.is_primary);
    if (primeIdx === -1 && initialList.length > 0) {
      primeIdx = initialList.length - 1;
      initialList[primeIdx].is_primary = true;
    }

    setRecords(initialList);
    setPrimaryIndex(primeIdx >= 0 ? primeIdx : 0);

    // 2. 서버 DB 최신 데이터 비동기 확인 (사용자가 이미 편집/추가한 경우 덮어쓰지 않음)
    let isSubscribed = true;
    setIsLoading(true);
    getStudentEmploymentHistory(currentStudent.id)
      .then(freshHistory => {
        if (isSubscribed && !hasUserEditedRef.current) {
          if (freshHistory && freshHistory.length > 0) {
            setRecords(freshHistory);
            const pIdx = freshHistory.findIndex(r => r.is_primary);
            setPrimaryIndex(pIdx >= 0 ? pIdx : freshHistory.length - 1);
          } else if (initialList.length === 0) {
            setRecords([]);
            setPrimaryIndex(0);
          }
        }
      })
      .catch(err => {
        console.error('Failed to load fresh employment history:', err);
      })
      .finally(() => {
        if (isSubscribed) setIsLoading(false);
      });

    return () => {
      isSubscribed = false;
    };
  }, [studentId, isOpen]);

  // 새로운 취업 이력 추가 (1차, 2차, 3차...)
  const handleAddRecord = () => {
    hasUserEditedRef.current = true;
    setRecords((prev) => {
      const nextOrder = prev.length + 1;
      const newRecord: EmploymentHistoryItem = {
        order: nextOrder,
        company: '',
        company_type: '미지정',
        business_type: '채용진행중',
        is_primary: prev.length === 0,
      };
      if (prev.length === 0) {
        setPrimaryIndex(0);
      }
      return [...prev, newRecord];
    });
  };

  // 특정 이력 삭제
  const handleDeleteRecord = async (index: number) => {
    const target = records[index];
    if (!target) return;

    const compName = target.company?.trim();
    const confirmMsg = compName 
      ? `[${target.order}차 취업처: ${compName}] 이력을 정말 삭제하시겠습니까?`
      : `${target.order}차 취업 이력을 목록에서 삭제하시겠습니까?`;

    if (compName && !confirm(confirmMsg)) {
      return;
    }

    hasUserEditedRef.current = true;
    const nextList = records
      .filter((_, i) => i !== index)
      .map((item, idx) => ({ ...item, order: idx + 1 }));

    let newPrimary = primaryIndex;
    if (nextList.length === 0) {
      newPrimary = 0;
    } else if (primaryIndex === index) {
      // 삭제된 항목이 대표 취업처였을 경우
      const jobIdx = nextList.findIndex(r => r.business_type === '취업');
      newPrimary = jobIdx >= 0 ? jobIdx : Math.max(0, nextList.length - 1);
      if (nextList[newPrimary]) {
        nextList[newPrimary].is_primary = true;
      }
    } else if (primaryIndex > index) {
      newPrimary = primaryIndex - 1;
      if (nextList[newPrimary]) {
        nextList[newPrimary].is_primary = true;
      }
    }

    setRecords(nextList);
    setPrimaryIndex(newPrimary);

    // 저장되어 있던 실제 기업명이 있는 경우 DB에도 즉시 동기화 반영
    if (student && compName) {
      setIsSaving(true);
      try {
        const primeRec = nextList.find(r => r.is_primary) || (nextList.length > 0 ? nextList[nextList.length - 1] : null);
        const res = await saveStudentEmploymentHistory(student.id, nextList);
        if (res.success) {
          toast({
            title: '삭제 완료',
            description: `[${compName}] 취업 이력이 성공적으로 삭제되었습니다.`,
          });
          onSaved?.(student.id, nextList, primeRec);
        } else {
          toast({
            variant: 'destructive',
            title: '삭제 실패',
            description: res.error || '삭제 중 오류가 발생했습니다.',
          });
        }
      } catch (err: any) {
        toast({
          variant: 'destructive',
          title: '오류 발생',
          description: err?.message || '네트워크 오류가 발생했습니다.',
        });
      } finally {
        setIsSaving(false);
      }
    } else {
      toast({
        title: '목록에서 제거됨',
        description: '입력 행이 삭제되었습니다.',
      });
    }
  };

  // 등록된 전체 이력 삭제
  const handleClearAllRecords = async () => {
    if (!student || records.length === 0) return;
    const studentName = student.student_name || '해당';
    if (!confirm(`${studentName} 학생의 모든 취업 이력(${records.length}건)을 영구 삭제하시겠습니까?\n\n삭제 시 학생의 상태가 [미취업]으로 변경됩니다.`)) {
      return;
    }

    setIsSaving(true);
    setRecords([]);
    setPrimaryIndex(0);

    try {
      const res = await saveStudentEmploymentHistory(student.id, []);
      if (res.success) {
        toast({
          title: '전체 삭제 완료',
          description: `${studentName} 학생의 모든 취업 이력이 삭제되었습니다.`,
        });
        onSaved?.(student.id, [], null);
      } else {
        toast({
          variant: 'destructive',
          title: '삭제 실패',
          description: res.error || '전체 삭제 중 오류가 발생했습니다.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '오류 발생',
        description: err?.message || '네트워크 오류가 발생했습니다.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  // 필드 값 변경 (취업현황, 기업구분, 취업처)
  const handleChangeField = (index: number, field: keyof EmploymentHistoryItem, value: any) => {
    hasUserEditedRef.current = true;
    setRecords((prev) => {
      const nextList = [...prev];
      nextList[index] = { ...nextList[index], [field]: value };
      return nextList;
    });
  };

  // 추천 기업 선택 시 회사명 및 기업구분(company_type) 자동 연동
  const handleSelectRecommendedCompany = (index: number, companyObj: any) => {
    hasUserEditedRef.current = true;
    setRecords((prev) => {
      const nextList = [...prev];
      const target = { ...nextList[index], company: companyObj.name || '' };

      // 등록 기업에 기업구분이 정의되어 있으면 기업구분도 함께 자동 세팅
      if (companyObj.company_type && COMPANY_TYPE_OPTIONS.some(o => o.value === companyObj.company_type)) {
        target.company_type = companyObj.company_type;
      }

      nextList[index] = target;
      return nextList;
    });

    toast({
      title: '기업 정보 자동 반영',
      description: `${companyObj.name}이 입력되었으며, 기업구분이 [${companyObj.company_type || '지정'}]으로 자동 선택되었습니다.`,
    });
  };

  // 대표 취업처 지정
  const handleSetPrimary = (index: number) => {
    hasUserEditedRef.current = true;
    setPrimaryIndex(index);
  };

  // 유사 기업 검색 매칭 함수
  const getMatchingCompanies = (query: string) => {
    if (!query || !query.trim() || !companiesList || companiesList.length === 0) return [];
    const cleanQ = query.trim().toLowerCase().replace(/[\(\)㈜\s]/g, '');
    if (!cleanQ) return [];

    return companiesList
      .filter((c: any) => {
        const name = (c.name || '').toLowerCase();
        const cleanName = name.replace(/[\(\)㈜\s]/g, '');
        return name.includes(query.trim().toLowerCase()) || cleanName.includes(cleanQ);
      })
      .slice(0, 6);
  };

  // 저장 처리
  const handleSave = async () => {
    if (!student) return;

    const validRecords = records.filter(r => (r.company || '').trim() !== '');

    if (validRecords.length === 0 && records.some(r => (r.company || '').trim() === '')) {
      const confirmClear = confirm('입력된 취업처가 없습니다. 학생의 취업 이력을 비우고 [미취업] 상태로 변경하시겠습니까?');
      if (!confirmClear) return;
    }

    const finalRecords = (validRecords.length > 0 ? validRecords : []).map((item, idx) => ({
      ...item,
      order: idx + 1,
      is_primary: validRecords.length === 1 ? true : (idx === primaryIndex),
    }));

    if (finalRecords.length > 0 && !finalRecords.some(r => r.is_primary)) {
      const prefIdx = finalRecords.findIndex(r => r.business_type === '취업');
      finalRecords[prefIdx >= 0 ? prefIdx : finalRecords.length - 1].is_primary = true;
    }

    setIsSaving(true);
    try {
      const res = await saveStudentEmploymentHistory(student.id, finalRecords);
      if (res.success) {
        toast({
          title: '저장 완료',
          description: finalRecords.length > 0 
            ? `${student.student_name} 학생의 취업 이력(${finalRecords.length}건)이 성공적으로 반영되었습니다.`
            : `${student.student_name} 학생의 취업 이력이 모두 삭제되었습니다.`,
        });

        const primeRec = finalRecords.find(r => r.is_primary) || (finalRecords.length > 0 ? finalRecords[finalRecords.length - 1] : null);
        onSaved?.(student.id, finalRecords, primeRec);
        onClose();
      } else {
        toast({
          variant: 'destructive',
          title: '저장 실패',
          description: res.error || '저장 중 오류가 발생했습니다.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: '오류 발생',
        description: err?.message || '네트워크 오류가 발생했습니다.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent 
        className="w-[95vw] sm:max-w-3xl max-h-[95vh] flex flex-col p-0 border-none shadow-2xl rounded-2xl overflow-hidden z-[200]"
        overlayClassName="z-[190]"
      >
        {/* 모달 상단 헤더 (현장실습 모달과 동일한 화이트 클린 헤더) */}
        <DialogHeader className="p-4 sm:p-6 bg-white border-b border-slate-100 shrink-0">
          <div className="flex items-center justify-between mr-6 sm:mr-8">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="h-10 w-10 sm:h-12 sm:w-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100 shadow-sm">
                <Building2 className="h-5 w-5 sm:h-6 sm:w-6" />
              </div>
              <div className="flex flex-col text-left min-w-0">
                <DialogTitle className="text-base sm:text-xl font-extrabold flex items-center gap-2 text-slate-900 truncate">
                  취업 이력 관리
                  {!isAdmin && (
                    <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[10px] shrink-0 font-bold">
                      조회 전용 모드
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-slate-500 text-[11px] sm:text-xs font-bold uppercase tracking-wide mt-0.5 truncate">
                  {student?.student_name} ({student?.major} {student?.class_info}반 {student?.student_number ? `${student.student_number}번` : ''})
                </DialogDescription>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[9px] sm:text-[10px] text-slate-400 font-extrabold uppercase tracking-tighter mb-0.5">취업 이력</p>
              <p className="text-lg sm:text-2xl font-black text-blue-600">{records.length}건</p>
            </div>
          </div>
        </DialogHeader>

        {/* 메인 이력 목록 바디 */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-6 bg-slate-50/50">
          {/* 목록 헤더 & 추가 버튼 */}
          <div className="flex items-center justify-between border-b pb-3 sm:pb-4 border-slate-200">
            <h3 className="font-extrabold text-slate-800 flex items-center gap-2 text-sm sm:text-base">
              <Building2 className="h-4 w-4 text-blue-600" />
              등록된 취업 목록 ({records.length}건)
            </h3>
            {isAdmin && (
              <div className="flex items-center gap-2">
                {records.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleClearAllRecords}
                    disabled={isSaving}
                    className="border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 font-bold h-8 sm:h-9 text-xs shadow-sm transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1 text-rose-500" /> 전체 삭제
                  </Button>
                )}
                <Button type="button" size="sm" onClick={handleAddRecord} disabled={isSaving} className="bg-slate-900 hover:bg-slate-800 text-white font-bold h-8 sm:h-9 text-xs shadow-sm">
                  <Plus className="h-3.5 w-3.5 mr-1" /> 취업처 추가
                </Button>
              </div>
            )}
          </div>

          {/* 안내 배너 */}
          <div className="px-3.5 py-2 sm:px-4 sm:py-2.5 bg-blue-50/80 border border-blue-100 rounded-xl flex items-center gap-2 text-xs text-blue-900">
            <Sparkles className="h-4 w-4 text-blue-600 shrink-0" />
            <span>
              처음 취업한 곳(포기/퇴사)과 재취업처를 모두 등록하면, 중학교별 취업현황에 <strong>다중 실적으로 집계</strong>됩니다.
            </span>
          </div>

          {/* 취업 이력 카드 목록 */}
          <div className="space-y-4 pb-6">
            {records.length > 0 ? (
              records.map((record, index) => {
                const isPrimary = index === primaryIndex;
                const matchingCompanies = getMatchingCompanies(record.company || '');

                return (
                  <div
                    key={index}
                    className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl shadow-sm overflow-hidden animate-in fade-in slide-in-from-top-2 duration-300"
                  >
                    {/* 카드 상단 바 */}
                    <div className="px-4 py-2.5 sm:px-5 sm:py-3 bg-slate-50 border-b flex items-center justify-between">
                      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                        <Badge variant="outline" className="bg-white font-bold border-slate-300 text-[10px] px-1.5 h-5 shrink-0">
                          {record.order}차 취업처
                        </Badge>
                        <span className="font-bold text-slate-800 truncate text-xs sm:text-sm">
                          {record.company || '취업처 미입력'}
                        </span>
                        {isPrimary ? (
                          <Badge className="bg-emerald-50 text-emerald-700 border-emerald-300 border text-[10px] flex items-center gap-1 font-bold">
                            <Check className="h-3 w-3" /> 대표 취업처
                          </Badge>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetPrimary(index)}
                            className="text-[10px] text-slate-500 hover:text-blue-600 hover:underline cursor-pointer transition-colors"
                          >
                            [대표 취업처 지정]
                          </button>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDeleteRecord(index)}
                            disabled={isSaving}
                            className="h-7 w-7 sm:h-8 sm:w-8 p-0 text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                            title="이 취업 이력 삭제"
                          >
                            <Trash2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* 카드 본문 (핵심 3개 입력 필드: 취업현황 -> 기업구분 -> 취업처(회사명)) */}
                    <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-3 sm:gap-4 items-start">
                      {/* 1. 취업현황 */}
                      <div className="md:col-span-3 space-y-1">
                        <Label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">취업현황</Label>
                        <Select
                          value={record.business_type || '채용진행중'}
                          onValueChange={(val) => handleChangeField(index, 'business_type', val)}
                          disabled={!isAdmin}
                        >
                          <SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm">
                            <SelectValue placeholder="취업현황" />
                          </SelectTrigger>
                          <SelectContent className="z-[250]">
                            {BUSINESS_TYPE_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* 2. 기업구분 */}
                      <div className="md:col-span-4 space-y-1">
                        <Label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">기업구분</Label>
                        <Select
                          value={record.company_type || '미지정'}
                          onValueChange={(val) => handleChangeField(index, 'company_type', val)}
                          disabled={!isAdmin}
                        >
                          <SelectTrigger className="h-8 sm:h-9 text-xs sm:text-sm">
                            <SelectValue placeholder="기업구분" />
                          </SelectTrigger>
                          <SelectContent className="z-[250]">
                            {COMPANY_TYPE_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* 3. 취업처 (회사명) */}
                      <div className="md:col-span-5 space-y-1 relative">
                        <div className="flex items-center justify-between">
                          <Label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                            취업처 (회사명)
                          </Label>
                          {record.company && matchingCompanies.length > 0 && (
                            <span className="text-[10px] text-blue-600 font-semibold flex items-center gap-1">
                              <Building2 className="h-3 w-3" />
                              추천 {matchingCompanies.length}건
                            </span>
                          )}
                        </div>

                        <div className="relative">
                          <Input
                            type="text"
                            value={record.company || ''}
                            onChange={(e) => handleChangeField(index, 'company', e.target.value)}
                            placeholder="회사명 입력..."
                            disabled={!isAdmin}
                            className="h-8 sm:h-9 text-xs sm:text-sm focus:ring-blue-500 pr-8"
                          />
                          <Building2 className="absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                        </div>

                        {/* 인라인 추천 뱃지 (빠른 클릭 칩: 선택 시 회사명 및 기업구분 자동 지정) */}
                        {record.company && matchingCompanies.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-1.5">
                            <span className="text-[9px] text-slate-400 font-bold self-center">추천:</span>
                            {matchingCompanies.slice(0, 5).map((comp: any) => (
                              <button
                                key={comp.id || comp.name}
                                type="button"
                                onClick={() => handleSelectRecommendedCompany(index, comp)}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold border border-blue-200 transition-colors flex items-center gap-1 cursor-pointer"
                                title={`${comp.name} 선택 시 기업구분(${comp.company_type || '지정'}) 자동 세팅`}
                              >
                                <span>{comp.name}</span>
                                {comp.company_type && (
                                  <span className="text-[9px] px-1 rounded bg-blue-200/80 text-blue-900 font-medium">
                                    {comp.company_type}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-14 sm:py-16 text-center bg-white border-2 border-dashed border-slate-200 rounded-2xl flex flex-col items-center justify-center">
                <div className="h-12 w-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-3 text-slate-400">
                  <Building2 className="h-6 w-6" />
                </div>
                <p className="text-slate-600 font-bold text-xs sm:text-sm">등록된 취업 이력이 없습니다.</p>
                <p className="text-slate-400 text-[10px] sm:text-xs mt-1 mb-4">상단의 '취업처 추가' 버튼을 눌러 기록을 시작하세요.</p>
                {isAdmin && (
                  <Button 
                    type="button"
                    size="sm" 
                    onClick={handleAddRecord} 
                    disabled={isSaving}
                    variant="outline"
                    className="border-slate-300 text-slate-700 font-bold h-8 text-xs shadow-sm hover:bg-slate-100"
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" /> 첫 취업처 등록하기
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 모달 하단 푸터 (현장실습 모달과 동일한 화이트 클린 푸터) */}
        <DialogFooter className="p-3 sm:p-4 bg-white border-t shrink-0 flex items-center justify-between sm:justify-between">
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-slate-400" />
            <span>총 {records.filter(r => (r.company || '').trim() !== '').length}건의 취업 이력이 중학교별 취업현황에 집계됩니다.</span>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose} className="h-8 sm:h-9 font-bold text-xs sm:text-sm">
              창 닫기
            </Button>
            {isAdmin && (
              <Button
                type="button"
                size="sm"
                onClick={handleSave}
                disabled={isSaving}
                className="h-8 sm:h-9 px-4 sm:px-5 font-bold text-xs sm:text-sm bg-slate-900 hover:bg-slate-800 text-white rounded-lg shadow-sm flex items-center gap-1.5"
              >
                <Save className="h-3.5 w-3.5" />
                {isSaving ? '저장 중...' : '저장'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
