'use client';

import * as React from 'react';
import { createPortal } from 'react-dom';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Printer, Download } from 'lucide-react';
import { getMajorOrderIndex } from '@/lib/student-utils';
import { cn } from '@/lib/utils';

type SheetMode = 'sign' | 'check5' | 'check10';
type SortMode = 'class' | 'name';

interface AttendanceSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: any[];
  currentAY: number;
  grade: number | string;
  filterLabel?: string;
}

export function AttendanceSheetModal({
  isOpen,
  onClose,
  students,
  currentAY,
  grade,
  filterLabel,
}: AttendanceSheetModalProps) {
  const defaultTitle = React.useMemo(() => {
    const uniqueGrades = Array.from(
      new Set(
        students
          .map((s) => {
            const gy = Number(s.graduation_year);
            if (!gy) return null;
            const g = 4 - (gy - currentAY);
            return g >= 1 && g <= 3 ? g : null;
          })
          .filter((g): g is number => g !== null)
      )
    ).sort((a, b) => a - b);

    const gradeText =
      grade !== 'all'
        ? `${grade}학년`
        : uniqueGrades.length === 1
          ? `${uniqueGrades[0]}학년`
          : uniqueGrades.length > 1
            ? `${uniqueGrades.join('·')}학년`
            : '전학년';

    let detailText = (filterLabel || '').trim();
    if (!detailText && students.length > 0) {
      const majors = Array.from(new Set(students.map((s) => (s.major || '').trim()).filter(Boolean)));
      const classes = Array.from(new Set(students.map((s) => (s.class_info || '').trim()).filter(Boolean)));
      const courses = Array.from(new Set(students.map((s) => (s.employment_status || '').trim()).filter(Boolean)));
      const parts: string[] = [];
      if (majors.length === 1) parts.push(majors[0]);
      if (majors.length === 1 && classes.length === 1) parts.push(`${classes[0]}반`);
      if (courses.length === 1) parts.push(courses[0]);
      detailText = parts.join(' ');
    }

    return [ `${currentAY}학년도`, gradeText, detailText, '출석부' ]
      .filter(Boolean)
      .join(' ');
  }, [currentAY, grade, filterLabel, students]);

  const [title, setTitle] = React.useState(defaultTitle);
  const [dateTimeText, setDateTimeText] = React.useState('');
  const [locationText, setLocationText] = React.useState('');
  const [sheetMode, setSheetMode] = React.useState<SheetMode>('sign');
  const [sortMode, setSortMode] = React.useState<SortMode>('class');
  const [showCourse, setShowCourse] = React.useState(false);
  const [showPhone, setShowPhone] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (isOpen) {
      setTitle(defaultTitle);
    }
  }, [isOpen, defaultTitle]);

  const sortedStudents = React.useMemo(() => {
    const list = [...students];
    if (sortMode === 'name') {
      return list.sort((a, b) =>
        String(a.student_name || '').localeCompare(String(b.student_name || ''), 'ko')
      );
    }
    return list.sort((a, b) => {
      const mA = getMajorOrderIndex(a.major || '');
      const mB = getMajorOrderIndex(b.major || '');
      if (mA !== mB) return mA - mB;
      const cA = parseInt(a.class_info || '0', 10) || 0;
      const cB = parseInt(b.class_info || '0', 10) || 0;
      if (cA !== cB) return cA - cB;
      const nA = parseInt(a.student_number || '0', 10) || 0;
      const nB = parseInt(b.student_number || '0', 10) || 0;
      if (nA !== nB) return nA - nB;
      return String(a.student_name || '').localeCompare(String(b.student_name || ''), 'ko');
    });
  }, [students, sortMode]);

  const getStudentGrade = (s: any) => {
    const gradYear = Number(s.graduation_year);
    if (!gradYear) return '';
    const g = 4 - (gradYear - currentAY);
    return g >= 1 && g <= 3 ? String(g) : '';
  };

  const checkColumns = sheetMode === 'check5' ? 5 : sheetMode === 'check10' ? 10 : 0;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadCsv = () => {
    const headers = ['연번', '학년', '학과', '반', '번호', '성명'];
    if (showCourse) headers.push('최종진로코스');
    if (showPhone) headers.push('연락처');
    if (sheetMode === 'sign') {
      headers.push('서명(확인)');
    } else {
      for (let i = 1; i <= checkColumns; i++) headers.push(`${i}회`);
    }
    headers.push('비고');

    const rows = sortedStudents.map((s, idx) => {
      const row: string[] = [
        String(idx + 1),
        getStudentGrade(s),
        s.major || '',
        s.class_info || '',
        s.student_number ? String(s.student_number) : '',
        s.student_name || '',
      ];
      if (showCourse) row.push(s.employment_status || '');
      if (showPhone) row.push(s.phone_number || '');
      if (sheetMode === 'sign') {
        row.push('');
      } else {
        for (let i = 1; i <= checkColumns; i++) row.push('');
      }
      row.push('');
      return row;
    });

    const csv = [
      headers.join(','),
      ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${(title || '출석부').replace(/\s+/g, '_')}_${sortedStudents.length}명.csv`;
    link.click();
  };

  const renderPrintableSheet = (isPrintPortal: boolean) => (
    <div
      className={cn(
        'bg-white text-slate-900',
        isPrintPortal ? 'p-0 text-[11px]' : 'p-5 border border-slate-200 rounded-xl shadow-2xs text-[11px]'
      )}
    >
      {/* 문서 헤더 */}
      <div className="mb-3">
        <h3 className="text-lg font-black text-center tracking-tight text-slate-900">
          {title || defaultTitle}
        </h3>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 border-b border-slate-300 pb-1.5">
          <div className="flex flex-wrap items-center gap-4">
            {dateTimeText && (
              <span>
                <strong>일시:</strong> {dateTimeText}
              </span>
            )}
            {locationText && (
              <span>
                <strong>장소:</strong> {locationText}
              </span>
            )}
          </div>
          <div className="font-bold">
            총 인원: {sortedStudents.length}명 &nbsp;|&nbsp; 출석: ____명 &nbsp;|&nbsp; 결석: ____명
          </div>
        </div>
      </div>

      {/* 출석부 표 */}
      <table className="w-full border-collapse border border-slate-400">
        <thead className="bg-slate-100">
          <tr>
            <th className="border border-slate-400 px-1.5 py-1.5 text-center font-bold w-9">연번</th>
            <th className="border border-slate-400 px-1.5 py-1.5 text-center font-bold w-10">학년</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center font-bold w-28">학과</th>
            <th className="border border-slate-400 px-1.5 py-1.5 text-center font-bold w-10">반</th>
            <th className="border border-slate-400 px-1.5 py-1.5 text-center font-bold w-10">번호</th>
            <th className="border border-slate-400 px-2 py-1.5 text-center font-bold w-20">성명</th>
            {showCourse && (
              <th className="border border-slate-400 px-2 py-1.5 text-center font-bold w-24">최종진로코스</th>
            )}
            {showPhone && (
              <th className="border border-slate-400 px-2 py-1.5 text-center font-bold w-28">연락처</th>
            )}
            {sheetMode === 'sign' ? (
              <th className="border border-slate-400 px-2 py-1.5 text-center font-bold w-24">서명(확인)</th>
            ) : (
              Array.from({ length: checkColumns }).map((_, i) => (
                <th key={i} className="border border-slate-400 px-1 py-1.5 text-center font-bold w-7">
                  {i + 1}
                </th>
              ))
            )}
            <th className="border border-slate-400 px-2 py-1.5 text-center font-bold">비고</th>
          </tr>
        </thead>
        <tbody>
          {sortedStudents.length === 0 ? (
            <tr>
              <td
                colSpan={
                  7 +
                  (showCourse ? 1 : 0) +
                  (showPhone ? 1 : 0) +
                  (sheetMode === 'sign' ? 1 : checkColumns)
                }
                className="border border-slate-400 py-8 text-center text-slate-400"
              >
                출력할 학생이 없습니다.
              </td>
            </tr>
          ) : (
            sortedStudents.map((s, idx) => (
              <tr key={s.id} className="break-inside-avoid">
                <td className="border border-slate-400 px-1.5 py-1.5 text-center text-slate-600 tabular-nums">
                  {idx + 1}
                </td>
                <td className="border border-slate-400 px-1.5 py-1.5 text-center tabular-nums">
                  {getStudentGrade(s)}
                </td>
                <td className="border border-slate-400 px-2 py-1.5 text-center text-slate-700 truncate">
                  {s.major || ''}
                </td>
                <td className="border border-slate-400 px-1.5 py-1.5 text-center tabular-nums">
                  {s.class_info || ''}
                </td>
                <td className="border border-slate-400 px-1.5 py-1.5 text-center tabular-nums">
                  {s.student_number || ''}
                </td>
                <td className="border border-slate-400 px-2 py-1.5 text-center font-bold">
                  {s.student_name || '-'}
                </td>
                {showCourse && (
                  <td className="border border-slate-400 px-2 py-1.5 text-center text-slate-700">
                    {s.employment_status || ''}
                  </td>
                )}
                {showPhone && (
                  <td className="border border-slate-400 px-2 py-1.5 text-center text-slate-700 tabular-nums">
                    {s.phone_number || ''}
                  </td>
                )}
                {sheetMode === 'sign' ? (
                  <td className="border border-slate-400 px-2 py-1.5" />
                ) : (
                  Array.from({ length: checkColumns }).map((_, i) => (
                    <td key={i} className="border border-slate-400 px-1 py-1.5" />
                  ))
                )}
                <td className="border border-slate-400 px-2 py-1.5" />
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="w-[95vw] sm:max-w-[820px] max-h-[90vh] p-0 flex flex-col overflow-hidden rounded-2xl bg-white border border-slate-200 shadow-2xl print:hidden">
          <DialogHeader className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/80 shrink-0">
            <DialogTitle className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Printer className="h-4 w-4 text-indigo-600" />
              출석부 출력 ({sortedStudents.length}명)
            </DialogTitle>
          </DialogHeader>

          {/* 설정 영역 (간단 2줄) */}
          <div className="px-5 py-3 border-b border-slate-100 bg-white space-y-2.5 shrink-0">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="출석부 제목"
                className="h-8 text-xs font-bold rounded-lg sm:col-span-1"
              />
              <Input
                value={dateTimeText}
                onChange={(e) => setDateTimeText(e.target.value)}
                placeholder="일시 (예: 12.17(목) 14:00)"
                className="h-8 text-xs rounded-lg"
              />
              <Input
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="장소 (예: 시청각실)"
                className="h-8 text-xs rounded-lg"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={sheetMode} onValueChange={(v) => setSheetMode(v as SheetMode)}>
                  <SelectTrigger className="h-8 w-36 text-xs font-bold rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sign" className="text-xs">서명란형 (1회성)</SelectItem>
                    <SelectItem value="check5" className="text-xs">다회차 체크 (5회)</SelectItem>
                    <SelectItem value="check10" className="text-xs">다회차 체크 (10회)</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={sortMode} onValueChange={(v) => setSortMode(v as SortMode)}>
                  <SelectTrigger className="h-8 w-32 text-xs font-bold rounded-lg">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="class" className="text-xs">학반·번호순</SelectItem>
                    <SelectItem value="name" className="text-xs">이름순</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <Checkbox checked={showCourse} onCheckedChange={(v) => setShowCourse(Boolean(v))} />
                  <span>최종진로코스</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <Checkbox checked={showPhone} onCheckedChange={(v) => setShowPhone(Boolean(v))} />
                  <span>연락처</span>
                </label>
              </div>
            </div>
          </div>

          {/* 미리보기 영역 */}
          <div className="flex-1 overflow-y-auto p-4 bg-slate-100/70">
            {renderPrintableSheet(false)}
          </div>

          <DialogFooter className="px-5 py-3 border-t border-slate-100 bg-white flex items-center justify-between sm:justify-between gap-2 shrink-0">
            <span className="text-[11px] font-semibold text-slate-500">
              현재 화면에 필터된 {sortedStudents.length}명 기준
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="h-8 px-3 rounded-lg text-xs font-bold"
              >
                닫기
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadCsv}
                disabled={sortedStudents.length === 0}
                className="h-8 px-3 rounded-lg text-xs font-bold gap-1"
              >
                <Download className="h-3.5 w-3.5" /> 엑셀(CSV)
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handlePrint}
                disabled={sortedStudents.length === 0}
                className="h-8 px-4 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" /> A4 인쇄 / PDF 저장
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 전용 인쇄 포털 (모달 열려 있을 때만 렌더링되어 인쇄 시 단독 출력) */}
      {mounted &&
        isOpen &&
        createPortal(
          <>
            <style>{`
              @media print {
                @page { size: A4 portrait; margin: 12mm; }
                body > *:not(#attendance-sheet-print-root) { display: none !important; }
                #attendance-sheet-print-root { display: block !important; width: 100%; }
                #attendance-sheet-print-root thead { display: table-header-group; }
              }
            `}</style>
            <div id="attendance-sheet-print-root" className="hidden print:block">
              {renderPrintableSheet(true)}
            </div>
          </>,
          document.body
        )}
    </>
  );
}
