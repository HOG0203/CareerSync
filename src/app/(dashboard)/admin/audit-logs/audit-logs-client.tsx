'use client';

import * as React from 'react';
import { AuditLogEntry } from '@/lib/audit-logger';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription, 
  DialogFooter 
} from '@/components/ui/dialog';
import { Search, Filter, History, Eye, Info, Clock, User, ShieldCheck, ChevronRight, RotateCcw } from 'lucide-react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';

interface AuditLogsClientProps {
  logs: AuditLogEntry[];
  totalCount: number;
  totalAllCount: number;
  typeCounts: Record<string, number>;
  currentType: string;
  currentSearch: string;
  currentPage: number;
  pageSize: number;
}

const ACTION_TYPE_CONFIG: Record<string, { label: string; color: string }> = {
  STUDENT_UPDATE: { label: '학생정보 수정', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  STUDENT_BULK_UPDATE: { label: '학생 일괄 수정', color: 'bg-teal-50 text-teal-700 border-teal-200' },
  USER_CREATE: { label: '계정 생성', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  USER_ROLE_UPDATE: { label: '권한 변경', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  USER_DELETE: { label: '계정 삭제', color: 'bg-rose-100 text-rose-800 border-rose-300 font-bold' },
  HOMEROOM_ASSIGN: { label: '담임교사 배정', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  PASSWORD_RESET: { label: '비밀번호 초기화', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  COMPANY_UPSERT: { label: '기업정보 등록/수정', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  COMPANY_DELETE: { label: '기업 정보 삭제', color: 'bg-red-50 text-red-700 border-red-200' },
  SYSTEM_SETTING_UPDATE: { label: '기준학년도 변경', color: 'bg-orange-50 text-orange-700 border-orange-200' },
  BASE_YEAR_SNAPSHOT: { label: '학적 백업 스냅샷', color: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
};

// 작업 대상 명칭 한글화 헬퍼 (과거 로그 호환)
export function formatTargetName(targetName?: string): string {
  if (!targetName) return '';
  return targetName
    .replace(/\[teaching-support\/substitute\/admin\]/g, '[결보강 승인/관리]')
    .replace(/teaching-support\/substitute\/admin/g, '결보강 승인/관리')
    .replace(/\[teaching-support\/substitute\]/g, '[결보강 처리]')
    .replace(/teaching-support\/substitute/g, '결보강 처리')
    .replace(/\[teaching-support\/timetable\]/g, '[시간표 조회/관리]')
    .replace(/teaching-support\/timetable/g, '시간표 조회/관리')
    .replace(/\[teaching-support\/travel-expense\]/g, '[여비정산신청]')
    .replace(/teaching-support\/travel-expense/g, '여비정산신청')
    .replace(/\[admission\/middle-school-employment\]/g, '[중학교별취업현황]')
    .replace(/admission\/middle-school-employment/g, '중학교별취업현황')
    .replace(/\[employment\/recommendation\]/g, '[학교장 추천 선발]')
    .replace(/employment\/recommendation/g, '학교장 추천 선발')
    .replace(/\[employment\/grade\]/g, '[내신등급 계산]')
    .replace(/employment\/grade/g, '내신등급 계산')
    .replace(/\[employment\/kai-grade\]/g, '[내신등급 계산]')
    .replace(/employment\/kai-grade/g, '내신등급 계산')
    .replace(/\[admin\/certification\/import\]/g, '[인증제 엑셀 일괄 등록]')
    .replace(/admin\/certification\/import/g, '인증제 엑셀 일괄 등록')
    .replace(/\[admin\/certification\/grades\]/g, '[인증제 성적현황]')
    .replace(/admin\/certification\/grades/g, '인증제 성적현황')
    .replace(/\[admin\/certification\/attendance\]/g, '[인증제 출결현황]')
    .replace(/admin\/certification\/attendance/g, '인증제 출결현황')
    .replace(/\[admin\/certification\/certificates\]/g, '[인증제 자격증현황]')
    .replace(/admin\/certification\/certificates/g, '인증제 자격증현황')
    .replace(/\[admin\/certification\]/g, '[인증제 종합 평가]')
    .replace(/admin\/certification/g, '인증제 종합 평가')
    .replace(/\[admin\/login-history\]/g, '[로그인 및 활동 이력]')
    .replace(/admin\/login-history/g, '로그인 및 활동 이력')
    .replace(/\[admin\/audit-logs\]/g, '[작업 이력 관리]')
    .replace(/admin\/audit-logs/g, '작업 이력 관리')
    .replace(/\[admin\/settings\]/g, '[시스템 설정]')
    .replace(/admin\/settings/g, '시스템 설정')
    .replace(/\[admin\/users\]/g, '[사용자 관리]')
    .replace(/admin\/users/g, '사용자 관리')
    .replace(/\[admin\/students\]/g, '[학생 등록/진급]')
    .replace(/admin\/students/g, '학생 등록/진급')
    .replace(/\[admin\/student-accounts\]/g, '[학생 계정 관리]')
    .replace(/admin\/student-accounts/g, '학생 계정 관리')
    .replace(/\[student-accounts\]/g, '[학생 계정 관리]')
    .replace(/student-accounts/g, '학생 계정 관리')
    .replace(/\[merit-demerit\]/g, '[상벌점 관리]')
    .replace(/merit-demerit/g, '상벌점 관리')
    .replace(/\[student\/merit-demerit\]/g, '[학생 상벌점 내역 조회]')
    .replace(/student\/merit-demerit/g, '학생 상벌점 내역 조회')
    .replace(/\[student\/certification\]/g, '[학생 옥저인재인증 평가표]')
    .replace(/student\/certification/g, '학생 옥저인재인증 평가표')
    .replace(/\[employment-status\]/g, '[취업진로현황]')
    .replace(/employment-status/g, '취업진로현황')
    .replace(/\[field-training\]/g, '[현장실습현황]')
    .replace(/field-training/g, '현장실습현황')
    .replace(/\[company-info\]/g, '[업체정보]')
    .replace(/company-info/g, '업체정보')
    .replace(/\[labor-education\]/g, '[노동인권교육]')
    .replace(/labor-education/g, '노동인권교육')
    .replace(/\[class-management\]/g, '[학반 관리]')
    .replace(/class-management/g, '학반 관리')
    .replace(/\[students\]/g, '[취업상세데이터]')
    .replace(/students/g, '취업상세데이터')
    .replace(/\[dashboard\]/g, '[대시보드]')
    .replace(/dashboard/g, '대시보드');
}

export function AuditLogsClient({
  logs,
  totalCount,
  totalAllCount,
  typeCounts,
  currentType,
  currentSearch,
  currentPage,
  pageSize,
}: AuditLogsClientProps) {
  const [search, setSearch] = React.useState(currentSearch);
  const [selectedLog, setSelectedLog] = React.useState<AuditLogEntry | null>(null);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [isPending, startTransition] = React.useTransition();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    setSearch(currentSearch);
  }, [currentSearch]);

  const navigateWithParams = React.useCallback(
    (updates: { type?: string; search?: string; page?: number; pageSize?: number }) => {
      const nextType = updates.type !== undefined ? updates.type : currentType;
      const nextSearch = updates.search !== undefined ? updates.search : search;
      const nextPage = updates.page !== undefined ? updates.page : currentPage;
      const nextPageSize = updates.pageSize !== undefined ? updates.pageSize : pageSize;

      const params = new URLSearchParams();
      if (nextType && nextType !== 'all') params.set('type', nextType);
      if (nextSearch.trim() !== '') params.set('search', nextSearch.trim());
      if (nextPage > 1) params.set('page', String(nextPage));
      if (nextPageSize !== 50) params.set('pageSize', String(nextPageSize));

      const qs = params.toString();
      startTransition(() => {
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      });
    },
    [currentType, search, currentPage, pageSize, pathname, router]
  );

  // 검색어 입력 디바운스 (300ms)
  React.useEffect(() => {
    if (search.trim() === currentSearch.trim()) return;
    const timer = setTimeout(() => {
      navigateWithParams({ search, page: 1 });
    }, 300);
    return () => clearTimeout(timer);
  }, [search, currentSearch, navigateWithParams]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    router.refresh();
    setTimeout(() => {
      setIsRefreshing(false);
    }, 600);
  };

  const activeType = currentType;
  const totalItems = totalCount;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + logs.length, totalItems);
  const paginatedLogs = logs;

  const handleTypeChange = (type: string) => {
    navigateWithParams({ type, page: 1 });
  };

  const handleSearchChange = (val: string) => {
    setSearch(val);
  };

  const handlePageChange = (nextPage: number) => {
    navigateWithParams({ page: nextPage });
  };

  const handlePageSizeChange = (nextSize: number) => {
    navigateWithParams({ pageSize: nextSize, page: 1 });
  };

  const formatDate = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return d.toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch (e) {
      return isoString;
    }
  };

  const formatDateShort = (isoString: string) => {
    try {
      const d = new Date(isoString);
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const h = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${m}-${day} ${h}:${min}`;
    } catch (e) {
      return isoString;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 필터 및 검색 바 */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          <Button
            size="sm"
            variant={activeType === 'all' ? 'default' : 'outline'}
            onClick={() => handleTypeChange('all')}
            className={cn("text-xs font-bold rounded-xl shrink-0 h-8", activeType === 'all' && "bg-indigo-600 hover:bg-indigo-700")}
          >
            전체 ({typeCounts['all'] || 0})
          </Button>
          {Object.entries(ACTION_TYPE_CONFIG).map(([key, cfg]) => {
            const count = typeCounts[key] || 0;
            return (
              <Button
                key={key}
                size="sm"
                variant={activeType === key ? 'default' : 'outline'}
                onClick={() => handleTypeChange(key)}
                className={cn("text-xs font-medium rounded-xl whitespace-nowrap gap-1 shrink-0 h-8", activeType === key && "bg-indigo-600 hover:bg-indigo-700")}
              >
                <span>{cfg.label}</span>
                <span className={cn("text-[10px] px-1.5 py-0.2 rounded-full font-bold", activeType === key ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500")}>
                  {count}
                </span>
              </Button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72 shrink-0">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="작업자, 대상, 내용 검색..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="pl-9 h-9 text-xs rounded-xl border-slate-200 bg-slate-50 focus:bg-white transition-colors"
          />
        </div>
      </div>

      {/* 작업 이력 목록 (데스크톱: 테이블, 모바일: 슬림 스마트 카드) */}
      <Card className="shadow-sm border-none bg-white rounded-2xl overflow-hidden">
        <CardHeader className="pb-3 border-b py-3.5 px-4 sm:px-6 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600" />
              작업 기록 목록
            </CardTitle>
            <CardDescription className="text-xs text-slate-500 mt-0.5">
              시스템 주요 작업 이력입니다. (필터링: {totalCount.toLocaleString()}건 / 전체 {totalAllCount.toLocaleString()}건)
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing || isPending}
            className="h-8 px-2.5 text-xs font-bold text-slate-700 border-slate-200 hover:bg-slate-50 rounded-lg shadow-2xs transition-all"
          >
            <RotateCcw className={cn("h-3.5 w-3.5 mr-1 text-slate-500", (isRefreshing || isPending) && "animate-spin text-indigo-600")} />
            새로고침
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-400">
              <History className="h-10 w-10 text-slate-300 mb-2" />
              <p className="text-xs font-medium">기록된 작업 이력이 없습니다.</p>
            </div>
          ) : (
            <>
              {/* 데스크톱 테이블 뷰 (md 이상) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 font-bold text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="p-3 pl-4 sm:pl-6 w-[170px]">일시</th>
                      <th className="p-3 w-[120px]">작업자</th>
                      <th className="p-3 w-[130px]">작업 유형</th>
                      <th className="p-3 min-w-[150px]">작업 대상</th>
                      <th className="p-3 pr-4 sm:pr-6 w-[90px] text-center">상세 보기</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {paginatedLogs.map((log) => {
                      const typeCfg = ACTION_TYPE_CONFIG[log.action_type] || { label: log.action_type, color: 'bg-slate-100 text-slate-700 border-slate-200' };
                      return (
                        <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="p-3 pl-4 sm:pl-6 font-mono text-[11px] text-slate-500 flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            {formatDate(log.created_at)}
                          </td>
                          <td className="p-3 font-semibold text-slate-900">
                            <div className="flex items-center gap-1.5">
                              <User className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                              {log.actor_name}
                            </div>
                          </td>
                          <td className="p-3">
                            <span className={cn("inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold border", typeCfg.color)}>
                              {typeCfg.label}
                            </span>
                          </td>
                          <td className="p-3 font-bold text-slate-800">
                            <div>{formatTargetName(log.target_name)}</div>
                            {log.details && typeof log.details === 'object' && (log.details.old_value !== undefined || log.details.new_value !== undefined) && (
                              <div className="flex items-center gap-1 mt-1 text-[10.5px]">
                                <span className="bg-rose-50 text-rose-700 px-1.5 py-0.5 rounded font-mono border border-rose-200 max-w-[130px] truncate">
                                  {String(log.details.old_value ?? '(빈값)')}
                                </span>
                                <span className="text-slate-400 font-black shrink-0">➔</span>
                                <span className="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded font-mono border border-emerald-200 max-w-[130px] truncate">
                                  {String(log.details.new_value ?? '(빈값)')}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="p-3 pr-4 sm:pr-6 text-center">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setSelectedLog(log)}
                              className="h-7 px-2 text-xs font-bold text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 rounded-lg"
                            >
                              <Eye className="h-3.5 w-3.5 mr-1" /> 상세
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* 모바일 슬림 스마트 카드 뷰 (md 미만) */}
              <div className="md:hidden flex flex-col gap-2 p-2 bg-slate-50/50">
                {paginatedLogs.map((log) => {
                  const typeCfg = ACTION_TYPE_CONFIG[log.action_type] || { label: log.action_type, color: 'bg-slate-100 text-slate-700 border-slate-200' };
                  const shortDate = formatDateShort(log.created_at);
                  const detailsObj = (log.details && typeof log.details === 'object' && !Array.isArray(log.details)) ? log.details as Record<string, any> : null;
                  const hasValues = detailsObj && (detailsObj.old_value !== undefined || detailsObj.new_value !== undefined);

                  return (
                    <div
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className="bg-white rounded-xl border border-slate-200/90 p-2.5 shadow-xs active:scale-[0.99] transition-all cursor-pointer hover:border-indigo-200 flex flex-col gap-1.5"
                    >
                      {/* 1행: 작업자 & 작업유형 배지 (좌) | 시각 (우) */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div className="flex items-center gap-1 text-slate-900 font-bold text-xs shrink-0">
                            <User className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            <span className="truncate max-w-[90px] sm:max-w-[120px]">{log.actor_name}</span>
                          </div>
                          <span className={cn("inline-flex items-center px-1.5 py-0.2 rounded-md text-[10px] font-extrabold border shrink-0", typeCfg.color)}>
                            {typeCfg.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 text-[10px] text-slate-400 font-mono shrink-0">
                          <Clock className="h-3 w-3 text-slate-400 shrink-0" />
                          <span>{shortDate}</span>
                        </div>
                      </div>

                      {/* 2행: 대상 명칭 & 변경 사항 요약 (Before ➔ After) */}
                      <div className="flex items-center justify-between gap-2 text-xs border-t border-slate-100/80 pt-1.5">
                        <div className="font-semibold text-slate-800 min-w-0 truncate">
                          <span className="text-[10px] text-slate-400 font-bold mr-1">대상:</span>
                          <span className="text-slate-900 font-bold text-[11px]">{formatTargetName(log.target_name)}</span>
                        </div>

                        {hasValues && detailsObj ? (
                          <div className="flex items-center gap-1 text-[10px] shrink-0">
                            <span className="bg-rose-50 text-rose-700 px-1.5 py-0.2 rounded font-mono border border-rose-200 max-w-[65px] truncate text-[9.5px]">
                              {String(detailsObj.old_value ?? '(빈값)')}
                            </span>
                            <span className="text-slate-400 font-black text-[9px]">➔</span>
                            <span className="bg-emerald-50 text-emerald-700 px-1.5 py-0.2 rounded font-mono border border-emerald-200 max-w-[65px] truncate text-[9.5px]">
                              {String(detailsObj.new_value ?? '(빈값)')}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-0.5 text-[10px] text-indigo-600 font-bold shrink-0">
                            <span>상세보기</span>
                            <ChevronRight className="h-3 w-3 text-indigo-400" />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 하단 페이지네이션 컨트롤 바 */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 sm:px-6 py-3 border-t border-slate-200/80 bg-slate-50/70 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <select
                    value={pageSize}
                    onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                    className="h-8 px-2 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 cursor-pointer focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs"
                  >
                    <option value={25}>25개씩 보기</option>
                    <option value={50}>50개씩 보기</option>
                    <option value={100}>100개씩 보기</option>
                  </select>
                  <span className="text-slate-400">|</span>
                  <span className="font-medium text-slate-600">
                    총 <strong className="text-slate-900 font-bold">{totalItems.toLocaleString()}</strong>건 중{' '}
                    <strong className="text-indigo-600 font-bold">{totalItems === 0 ? 0 : startIndex + 1} - {endIndex}</strong>건 표시
                  </span>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safeCurrentPage <= 1 || isPending}
                      onClick={() => handlePageChange(1)}
                      className="h-8 px-2.5 text-xs rounded-lg border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
                    >
                      처음
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safeCurrentPage <= 1 || isPending}
                      onClick={() => handlePageChange(Math.max(1, safeCurrentPage - 1))}
                      className="h-8 px-2.5 text-xs rounded-lg border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
                    >
                      이전
                    </Button>

                    <div className="flex items-center gap-1 mx-1">
                      {Array.from({ length: totalPages }, (_, i) => i + 1)
                        .filter(p => p === 1 || p === totalPages || Math.abs(p - safeCurrentPage) <= 2)
                        .map((p, idx, arr) => {
                          const showEllipsis = idx > 0 && p - arr[idx - 1] > 1;
                          return (
                            <React.Fragment key={p}>
                              {showEllipsis && <span className="px-1 text-slate-400 font-bold">...</span>}
                              <Button
                                size="sm"
                                variant={safeCurrentPage === p ? 'default' : 'outline'}
                                disabled={isPending}
                                onClick={() => handlePageChange(p)}
                                className={cn(
                                  "h-8 min-w-[32px] px-2 text-xs font-bold rounded-lg transition-all",
                                  safeCurrentPage === p 
                                    ? "bg-indigo-600 text-white hover:bg-indigo-700 shadow-xs" 
                                    : "border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                                )}
                              >
                                {p}
                              </Button>
                            </React.Fragment>
                          );
                        })}
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safeCurrentPage >= totalPages || isPending}
                      onClick={() => handlePageChange(Math.min(totalPages, safeCurrentPage + 1))}
                      className="h-8 px-2.5 text-xs rounded-lg border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
                    >
                      다음
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={safeCurrentPage >= totalPages || isPending}
                      onClick={() => handlePageChange(totalPages)}
                      className="h-8 px-2.5 text-xs rounded-lg border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
                    >
                      끝
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* 세부 내역 모달 */}
      <Dialog open={!!selectedLog} onOpenChange={() => setSelectedLog(null)}>
        <DialogContent className="max-w-md rounded-2xl p-6">
          <DialogHeader className="border-b pb-3">
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Info className="h-5 w-5 text-indigo-600" />
              작업 이력 세부 내역
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              선택한 작업의 구체적인 변경 사항 및 파라미터 정보입니다.
            </DialogDescription>
          </DialogHeader>

          {selectedLog && (
            <div className="space-y-3 py-2 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-medium">일시:</span>
                  <span className="font-mono text-slate-700 font-bold">{formatDate(selectedLog.created_at)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-medium">작업자:</span>
                  <span className="font-bold text-slate-900">{selectedLog.actor_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-medium">작업 유형:</span>
                  <span className="font-bold text-indigo-700">{ACTION_TYPE_CONFIG[selectedLog.action_type]?.label || selectedLog.action_type}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-medium">작업 대상:</span>
                  <span className="font-bold text-emerald-700">{formatTargetName(selectedLog.target_name)}</span>
                </div>
              </div>

              {/* 이전 값 -> 변경 후 값 비교 카드 */}
              {selectedLog.details && typeof selectedLog.details === 'object' && (selectedLog.details.old_value !== undefined || selectedLog.details.new_value !== undefined) && (
                <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 space-y-2">
                  <h4 className="font-bold text-indigo-900 text-xs flex items-center gap-1">
                    🔄 데이터 변경 시각적 비교 (Before ➔ After)
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-rose-50 border border-rose-200 p-2.5 rounded-lg space-y-1">
                      <span className="text-[10px] font-bold text-rose-600 block">이전 상태 (Before)</span>
                      <span className="font-bold text-rose-900 font-mono break-all block">{String(selectedLog.details.old_value ?? '(빈값)')}</span>
                    </div>
                    <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-lg space-y-1">
                      <span className="text-[10px] font-bold text-emerald-600 block">변경 후 상태 (After)</span>
                      <span className="font-bold text-emerald-900 font-mono break-all block">{String(selectedLog.details.new_value ?? '(빈값)')}</span>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <h4 className="font-bold text-slate-700 mb-1">상세 파라미터 (JSON)</h4>
                <pre className="bg-slate-900 text-slate-100 p-3 rounded-xl text-[11px] font-mono overflow-x-auto max-h-[220px]">
                  {JSON.stringify(selectedLog.details || {}, null, 2)}
                </pre>
              </div>
            </div>
          )}

          <DialogFooter className="pt-2 border-t">
            <Button size="sm" onClick={() => setSelectedLog(null)} className="w-full font-bold text-xs">
              닫기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
