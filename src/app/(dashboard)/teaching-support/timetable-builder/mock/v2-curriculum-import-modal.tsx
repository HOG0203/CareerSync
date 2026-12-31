'use client';

import React, { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { extractGradeFromClassCode } from '@/lib/timetable-builder/constants';
import {
  LessonType,
  NcsUnit,
  SubjectCategory,
  TbClass,
  TbCurriculumItem,
  TbDepartment,
} from '@/lib/timetable-builder/types';

interface V2CurriculumImportModalProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termId: string;
  departments: TbDepartment[];
  classes: TbClass[];
  existingItems: TbCurriculumItem[];
  onImportItems: (newItems: TbCurriculumItem[]) => void;
}

interface PreviewRow {
  id: string;
  grade: number;
  classCode: string;
  subjectName: string;
  weeklyHours: number;
  lessonType: LessonType;
  departmentName: string;
  electiveGroup: string;
  ncsUnits: NcsUnit[];
  invalidClass: boolean;
  excluded: boolean;
}

interface UnmatchedNcsItem {
  id: string;
  deptName: string;
  grade: number;
  rawSubjectName: string;
  unitName: string;
  unitCode: string;
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val).replace(/\r?\n/g, ' ').trim();
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) return cellToString(obj.result);
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((r) => String((r as { text?: string }).text || '')).join('').replace(/\r?\n/g, ' ').trim();
    }
    if ('text' in obj) return cellToString(obj.text);
  }
  return '';
}

function normalizeDeptName(rawDept: string, departments: TbDepartment[]): string {
  const clean = rawDept.replace(/\s+/g, '');
  if (clean.includes('자동화기계')) return departments.find((d) => d.name.includes('자동화기계'))?.name || '자동화기계과';
  if (clean.includes('친환경자동차')) return departments.find((d) => d.name.includes('자동차'))?.name || '친환경자동차과';
  if (clean.includes('스마트공간')) return departments.find((d) => d.name.includes('공간'))?.name || '스마트공간과';
  if (clean.includes('스마트전기')) return departments.find((d) => d.name.includes('전기'))?.name || '스마트전기과';
  if (clean.includes('바이오화학')) return departments.find((d) => d.name.includes('바이오'))?.name || '바이오화학과';
  if (clean.includes('스마트융합섬유') || clean.includes('섬유')) {
    return departments.find((d) => d.name.includes('섬유'))?.name || '스마트융합섬유과';
  }
  return departments[0]?.name || rawDept;
}

function recommendDepartment(subjectName: string, classCode: string, departments: TbDepartment[]): string {
  const s = subjectName.replace(/\s+/g, '');
  const has = (kw: string) => departments.some((d) => d.name === kw);

  if (/국어|문학|화법|독서|언어/.test(s) && has('국어')) return '국어';
  if (/수학|미적|확률|기하/.test(s) && has('수학')) return '수학';
  if (/영어|영문/.test(s) && has('영어')) return '영어';
  if (/한국사/.test(s) && has('한국사')) return '한국사';
  if (/통합사회|사회|정치|경제|지리|윤리/.test(s) && has('통합사회')) return '통합사회';
  if (/통합과학|물리|화학|생명|지구/.test(s) && has('통합과학')) return '통합과학';
  if (/음악/.test(s) && has('음악')) return '음악';
  if (/미술/.test(s) && has('미술')) return '미술';
  if (/체육|스포츠|운동/.test(s) && has('체육')) return '체육';

  for (const d of departments) {
    if (d.category !== 'specialized') continue;
    const prefix = d.name.replace(/스마트|자동화|친환경|바이오|융합|과/g, '');
    if (prefix && classCode.includes(prefix.slice(0, 2))) return d.name;
    if (s.includes(prefix.slice(0, 2))) return d.name;
  }
  if (/전기|회로|PLC|배선|전력/.test(s) && has('스마트전기과')) return '스마트전기과';
  if (/기계|CNC|금형|가공/.test(s) && has('자동화기계과')) return '자동화기계과';
  return departments[0]?.name || '스마트전기과';
}

function inferLessonType(subjectName: string, rawType?: string): LessonType {
  const t = (rawType || '').trim();
  if (t === '이론' || t === '실습' || t === '이론+실습' || t === '고정블록') return t;
  if (t === '일반') return '이론';
  if (t === '실무') return '실습';
  if (/자율|동아리|진로활동|봉사/.test(subjectName)) return '고정블록';
  if (/실습|실무|제어|설비|가공|체육|음악|미술|실험/.test(subjectName)) return '실습';
  return '이론';
}

function suggestClosestClass(badCode: string, classCodes: string[]): string {
  const numMatch = badCode.match(/\d-\d/);
  if (numMatch) {
    const byNum = classCodes.find((c) => c.endsWith(numMatch[0]));
    if (byNum) return byNum;
  }
  return classCodes[0] || '';
}

export function V2CurriculumImportModal({
  open,
  onOpenChange,
  termId,
  departments,
  classes,
  existingItems,
  onImportItems,
}: V2CurriculumImportModalProps) {
  const { toast } = useToast();
  const [mode, setMode] = useState<'excel' | 'paste'>('excel');
  const [targetSemester, setTargetSemester] = useState<1 | 2>(1);

  const [selectedClasses, setSelectedClasses] = useState<string[]>(
    classes.slice(0, 2).map((c) => c.class_code)
  );
  const [pasteText, setPasteText] = useState('');
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [unmatchedNcs, setUnmatchedNcs] = useState<UnmatchedNcsItem[]>([]);

  useEffect(() => {
    if (!open) {
      setPreviewRows([]);
      setUnmatchedNcs([]);
      setPasteText('');
    }
  }, [open]);

  const registeredClassSet = useMemo(() => new Set(classes.map((c) => c.class_code)), [classes]);
  const classCodeList = useMemo(() => classes.map((c) => c.class_code), [classes]);

  const getClassesForDeptAndGrade = (deptName: string, grade: number, courseType?: string): string[] => {
    const cleanCourse = (courseType || '').trim();
    const matched = classes.filter((c) => {
      if (c.department_name !== deptName || c.grade !== grade) return false;
      if (!cleanCourse || cleanCourse === '공통' || cleanCourse === '전체') return true;
      return c.course_type === cleanCourse;
    });
    if (matched.length > 0) return matched.map((c) => c.class_code);
    const fallbackAll = classes.filter((c) => c.department_name === deptName && c.grade === grade);
    if (fallbackAll.length > 0) return fallbackAll.map((c) => c.class_code);
    const prefixMap: Record<string, string> = {
      자동화기계과: '기계',
      친환경자동차과: '자동차',
      스마트공간과: '공간',
      스마트전기과: '전기',
      바이오화학과: '화공',
      스마트융합섬유과: '섬유',
    };
    const prefix =
      prefixMap[deptName] ||
      deptName.replace(/스마트|자동화|친환경|바이오|융합|과/g, '').slice(0, 2) ||
      deptName.slice(0, 2);
    return [`${prefix}${grade}-1`];
  };

  const getClassesForGroupAndGrade = (group: 'mech_auto' | 'space_elec_chem_fiber', grade: number): string[] => {
    const matched = classes.filter((c) => {
      if (c.grade !== grade) return false;
      const isMechAuto = c.department_name.includes('기계') || c.department_name.includes('자동차');
      return group === 'mech_auto' ? isMechAuto : !isMechAuto;
    });
    if (matched.length > 0) return matched.map((c) => c.class_code);
    return group === 'mech_auto' ? [`기계${grade}-1`] : [`전기${grade}-1`];
  };

  const parseNcsText = (raw: string): NcsUnit[] =>
    raw
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name, code: '' }));

  const parseSheet4Row = (cols: string[], idx: number): PreviewRow[] => {
    const area = cols[0] || '';
    const subjectGroup = cols[1] || '';
    const subjectName = cols[3] || '';
    if (!subjectName || !area.includes('보통교과') || subjectGroup.includes('소계') || subjectGroup.includes('합계')) {
      return [];
    }
    const out: PreviewRow[] = [];
    const colPairs: { grade: number; group: 'mech_auto' | 'space_elec_chem_fiber'; colIdx: number }[] =
      targetSemester === 1
        ? [
            { grade: 1, group: 'mech_auto', colIdx: 6 },
            { grade: 1, group: 'space_elec_chem_fiber', colIdx: 8 },
            { grade: 2, group: 'mech_auto', colIdx: 10 },
            { grade: 2, group: 'space_elec_chem_fiber', colIdx: 12 },
            { grade: 3, group: 'mech_auto', colIdx: 14 },
            { grade: 3, group: 'space_elec_chem_fiber', colIdx: 16 },
          ]
        : [
            { grade: 1, group: 'mech_auto', colIdx: 7 },
            { grade: 1, group: 'space_elec_chem_fiber', colIdx: 9 },
            { grade: 2, group: 'mech_auto', colIdx: 11 },
            { grade: 2, group: 'space_elec_chem_fiber', colIdx: 13 },
            { grade: 3, group: 'mech_auto', colIdx: 15 },
            { grade: 3, group: 'space_elec_chem_fiber', colIdx: 17 },
          ];

    for (const cp of colPairs) {
      const h = Number((cols[cp.colIdx] || '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(h) || h <= 0) continue;
      const targetCls = getClassesForGroupAndGrade(cp.group, cp.grade);
      const dept = recommendDepartment(subjectName || subjectGroup, targetCls[0], departments);
      out.push({
        id: `s4-${idx}-${cp.grade}-${cp.group}`,
        grade: cp.grade,
        classCode: targetCls.join(', '),
        subjectName,
        weeklyHours: h,
        lessonType: inferLessonType(subjectName),
        departmentName: dept,
        electiveGroup: '',
        ncsUnits: [],
        invalidClass: false,
        excluded: false,
      });
    }
    return out;
  };

  const parseSheet5Row = (cols: string[], idx: number): PreviewRow[] => {
    const rawDept = cols[0] || '';
    const subDiv = cols[2] || '';
    const subjectName = cols[3] || '';
    const choiceMark = cols[4] || '';
    const choiceType = cols[13] || '';
    if (!rawDept || !subjectName || rawDept.startsWith('학과') || rawDept.includes('소계') || rawDept.includes('합계')) {
      return [];
    }
    const deptName = normalizeDeptName(rawDept, departments);
    const out: PreviewRow[] = [];
    const gradeCols: { grade: number; colIdx: number }[] =
      targetSemester === 1
        ? [
            { grade: 1, colIdx: 6 },
            { grade: 2, colIdx: 8 },
            { grade: 3, colIdx: 10 },
          ]
        : [
            { grade: 1, colIdx: 7 },
            { grade: 2, colIdx: 9 },
            { grade: 3, colIdx: 11 },
          ];

    for (const gc of gradeCols) {
      const h = Number((cols[gc.colIdx] || '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(h) || h <= 0) continue;
      const targetCls = getClassesForDeptAndGrade(deptName, gc.grade);
      const isElective = choiceMark.includes('택') || choiceType.includes('선택');
      out.push({
        id: `s5-${idx}-${gc.grade}-${deptName}`,
        grade: gc.grade,
        classCode: targetCls.join(', '),
        subjectName,
        weeklyHours: h,
        lessonType: inferLessonType(subjectName, subDiv),
        departmentName: deptName,
        electiveGroup: isElective ? `${gc.grade}학년_${choiceType || '선택'}` : '',
        ncsUnits: [],
        invalidClass: false,
        excluded: false,
      });
    }
    return out;
  };

  // 축약 편제표형 시트1 (보통교과_편제형: 14열 1·2학기 분리 또는 8열 호환) 파싱
  const parseCompactSheet4Row = (cols: string[], idx: number): PreviewRow[] => {
    const subjectGroup = cols[0] || '';
    const subjectName = cols[1] || '';
    if (!subjectName || subjectGroup.includes('교과') || subjectName.includes('과목명')) return [];
    const out: PreviewRow[] = [];
    const is14Col = cols.slice(8, 14).some((c) => c !== '');
    const colPairs: { grade: number; group: 'mech_auto' | 'space_elec_chem_fiber'; colIdx: number }[] =
      is14Col || cols.length >= 14
        ? targetSemester === 1
          ? [
              { grade: 1, group: 'mech_auto', colIdx: 2 },
              { grade: 1, group: 'space_elec_chem_fiber', colIdx: 4 },
              { grade: 2, group: 'mech_auto', colIdx: 6 },
              { grade: 2, group: 'space_elec_chem_fiber', colIdx: 8 },
              { grade: 3, group: 'mech_auto', colIdx: 10 },
              { grade: 3, group: 'space_elec_chem_fiber', colIdx: 12 },
            ]
          : [
              { grade: 1, group: 'mech_auto', colIdx: 3 },
              { grade: 1, group: 'space_elec_chem_fiber', colIdx: 5 },
              { grade: 2, group: 'mech_auto', colIdx: 7 },
              { grade: 2, group: 'space_elec_chem_fiber', colIdx: 9 },
              { grade: 3, group: 'mech_auto', colIdx: 11 },
              { grade: 3, group: 'space_elec_chem_fiber', colIdx: 13 },
            ]
        : [
            { grade: 1, group: 'mech_auto', colIdx: 2 },
            { grade: 1, group: 'space_elec_chem_fiber', colIdx: 3 },
            { grade: 2, group: 'mech_auto', colIdx: 4 },
            { grade: 2, group: 'space_elec_chem_fiber', colIdx: 5 },
            { grade: 3, group: 'mech_auto', colIdx: 6 },
            { grade: 3, group: 'space_elec_chem_fiber', colIdx: 7 },
          ];
    for (const cp of colPairs) {
      const h = Number((cols[cp.colIdx] || '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(h) || h <= 0) continue;
      const targetCls = getClassesForGroupAndGrade(cp.group, cp.grade);
      out.push({
        id: `cs4-${idx}-${cp.grade}-${cp.group}`,
        grade: cp.grade,
        classCode: targetCls.join(', '),
        subjectName,
        weeklyHours: h,
        lessonType: inferLessonType(subjectName),
        departmentName: recommendDepartment(subjectName || subjectGroup, targetCls[0], departments),
        electiveGroup: '',
        ncsUnits: [],
        invalidClass: false,
        excluded: false,
      });
    }
    return out;
  };

  // 축약 편제표형 시트2 (전문교과_편제형: 11열 1-1~3-2 또는 8열 호환) 파싱
  const parseCompactSheet5Row = (cols: string[], idx: number): PreviewRow[] => {
    const rawDept = cols[0] || '';
    const rawCourse = cols[1] || '';
    const subDiv = cols[2] || '';
    const subjectName = cols[3] || '';
    const electiveGroup = cols[4] || '';
    if (!rawDept || !subjectName || rawDept.startsWith('학과') || subjectName.includes('과목명')) return [];
    const deptName = normalizeDeptName(rawDept, departments);
    const courseType = rawCourse.trim();
    const out: PreviewRow[] = [];
    const hasSemesterCols = cols.length >= 11 && cols.slice(8, 11).some((c) => c !== '');
    const gradeCols =
      hasSemesterCols || cols.length >= 11
        ? targetSemester === 1
          ? [
              { grade: 1, colIdx: 5 },
              { grade: 2, colIdx: 7 },
              { grade: 3, colIdx: 9 },
            ]
          : [
              { grade: 1, colIdx: 6 },
              { grade: 2, colIdx: 8 },
              { grade: 3, colIdx: 10 },
            ]
        : [
            { grade: 1, colIdx: 5 },
            { grade: 2, colIdx: 6 },
            { grade: 3, colIdx: 7 },
          ];
    for (const gc of gradeCols) {
      const h = Number((cols[gc.colIdx] || '').replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(h) || h <= 0) continue;
      const targetCls = getClassesForDeptAndGrade(deptName, gc.grade, courseType);
      out.push({
        id: `cs5-${idx}-${gc.grade}-${deptName}-${courseType || 'all'}`,
        grade: gc.grade,
        classCode: targetCls.join(', '),
        subjectName,
        weeklyHours: h,
        lessonType: inferLessonType(subjectName, subDiv),
        departmentName: deptName,
        electiveGroup: electiveGroup.trim(),
        ncsUnits: [],
        invalidClass: false,
        excluded: false,
      });
    }
    return out;
  };

  const handleParsePaste = () => {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);

    if (lines.length === 0) {
      toast({ title: '붙여넣은 내용이 없습니다.', variant: 'destructive' });
      return;
    }

    const parsed: PreviewRow[] = [];
    lines.forEach((line, idx) => {
      const cols = line.split(/\t/).map((c) => c.trim());
      if (cols.length >= 10 && cols[0].includes('보통교과')) {
        parsed.push(...parseSheet4Row(cols, idx));
        return;
      }
      if (cols.length >= 12 && /(기계|자동차|공간|전기|바이오|섬유)/.test(cols[0])) {
        parsed.push(...parseSheet5Row(cols, idx));
        return;
      }
      if (cols.length === 8 && /(국어|수학|영어|사회|과학|한국사|체육|예술|음악|미술)/.test(cols[0])) {
        parsed.push(...parseCompactSheet4Row(cols, idx));
        return;
      }
      if (cols.length >= 8 && /(기계|자동차|공간|전기|바이오|섬유)/.test(cols[0])) {
        parsed.push(...parseCompactSheet5Row(cols, idx));
        return;
      }
      const simpleCols = line.split(/\t|,/).map((c) => c.trim());
      const subjectName = simpleCols[0];
      const weeklyHours = Number((simpleCols[1] || '').replace(/[^0-9.]/g, ''));
      if (!subjectName || !Number.isFinite(weeklyHours) || weeklyHours <= 0) return;
      if (selectedClasses.length === 0) return;
      const firstCls = selectedClasses[0];
      parsed.push({
        id: `paste-${Date.now()}-${idx}`,
        grade: extractGradeFromClassCode(firstCls),
        classCode: selectedClasses.join(', '),
        subjectName,
        weeklyHours,
        lessonType: inferLessonType(subjectName, simpleCols[2]),
        departmentName: recommendDepartment(subjectName, firstCls, departments),
        electiveGroup: '',
        ncsUnits: simpleCols[3] ? parseNcsText(simpleCols.slice(3).join(', ')) : [],
        invalidClass: false,
        excluded: false,
      });
    });

    if (parsed.length === 0) {
      toast({
        title: '인식된 과목이 없습니다',
        description: '4·5번 시트 행을 복사하거나 [과목명(Tab)시수] 형식으로 붙여넣어 주세요.',
        variant: 'destructive',
      });
      return;
    }
    setPreviewRows(parsed);
    toast({ title: `${parsed.length}개 과목(${targetSemester}학기 기준)을 미리보기로 불러왔습니다.` });
  };

  const handleDownloadSimpleTemplate = async () => {
    const wb = new ExcelJS.Workbook();
    const refWs = wb.addWorksheet('_기준목록');
    refWs.state = 'veryHidden';
    const specializedDepts = departments.filter((d) => d.category === 'specialized').map((d) => d.name);
    const generalDepts = departments.filter((d) => d.category !== 'specialized').map((d) => d.name);
    specializedDepts.forEach((d, idx) => {
      refWs.getCell(`A${idx + 1}`).value = d;
    });
    generalDepts.forEach((d, idx) => {
      refWs.getCell(`B${idx + 1}`).value = d;
    });

    const styleHeader = (ws: ExcelJS.Worksheet) => {
      ws.getRow(1).height = 28;
      ws.getRow(1).eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
        cell.font = { name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      });
    };

    // 시트 1: 보통교과_편제형 (1-1~3-2 학기 구분 열 포함 → 현재 학기만 자동 추출)
    const ws4 = wb.addWorksheet('보통교과_편제형');
    ws4.columns = [
      { header: '교과(군)', width: 12 },
      { header: '과목명', width: 20 },
      { header: '1-1(기계/자)', width: 13 },
      { header: '1-2(기계/자)', width: 13 },
      { header: '1-1(공간~섬유)', width: 15 },
      { header: '1-2(공간~섬유)', width: 15 },
      { header: '2-1(기계/자)', width: 13 },
      { header: '2-2(기계/자)', width: 13 },
      { header: '2-1(공간~섬유)', width: 15 },
      { header: '2-2(공간~섬유)', width: 15 },
      { header: '3-1(기계/자)', width: 13 },
      { header: '3-2(기계/자)', width: 13 },
      { header: '3-1(공간~섬유)', width: 15 },
      { header: '3-2(공간~섬유)', width: 15 },
    ];
    styleHeader(ws4);
    ws4.addRow(['국어', '공통국어1', 4, '', '', 4, '', '', '', '', '', '', '', '']);
    ws4.addRow(['국어', '공통국어2', '', 4, 4, '', '', '', '', '', '', '', '', '']);
    ws4.addRow(['수학', '공통수학1', '', 4, 4, '', '', '', '', '', '', '', '', '']);
    ws4.addRow(['체육', '체육1', 2, 2, 2, 2, '', '', '', '', '', '', '', '']);

    // 시트 2: 전문교과_편제형 (1-1~3-2 학기 구분 열 포함)
    const ws5 = wb.addWorksheet('전문교과_편제형');
    ws5.columns = [
      { header: '학과(드롭다운)', width: 18 },
      { header: '코스(드롭다운)', width: 15 },
      { header: '구분(드롭다운)', width: 13 },
      { header: '과목명', width: 22 },
      { header: '선택그룹(택1만, 세트:-1/-2)', width: 22 },
      { header: '1-1', width: 8 },
      { header: '1-2', width: 8 },
      { header: '2-1', width: 8 },
      { header: '2-2', width: 8 },
      { header: '3-1', width: 8 },
      { header: '3-2', width: 8 },
    ];
    styleHeader(ws5);
    ws5.addRow(['스마트전기과', '공통', '실습', '전기설비', '', 6, '', '', '', '', '']);
    ws5.addRow(['스마트전기과', '공통', '이론', '전기회로(2학기전용)', '', '', 3, '', '', '', '']);
    ws5.addRow(['자동화기계과', '스마트제조', '실습', '컴퓨터 활용 생산', '', '', '', 10, 10, '', '']);
    ws5.addRow(['자동화기계과', '스마트제어', '이론', '기계 제어 설계', '', '', '', 4, '', '', '']);
    ws5.addRow(['스마트전기과', '공통', '이론+실습', '로봇제어선택', '3학년_선택A', '', '', '', '', 4, '']);
    ws5.addRow(['스마트전기과', '공통', '이론+실습', '스마트팩토리선택', '3학년_선택A', '', '', '', '', 4, '']);

    // 시트 3: 능력단위_편제형 (1-1~3-2 학기 구분 열 포함)
    const ws6 = wb.addWorksheet('능력단위_편제형');
    ws6.columns = [
      { header: '학과(드롭다운)', width: 18 },
      { header: '코스(드롭다운)', width: 15 },
      { header: '과목명', width: 22 },
      { header: '능력단위명', width: 26 },
      { header: '능력단위코드', width: 18 },
      { header: '1-1', width: 8 },
      { header: '1-2', width: 8 },
      { header: '2-1', width: 8 },
      { header: '2-2', width: 8 },
      { header: '3-1', width: 8 },
      { header: '3-2', width: 8 },
    ];
    styleHeader(ws6);
    ws6.addRow(['자동화기계과', '스마트제조', '컴퓨터 활용 생산', '기본 작업 (밀링가공)', '1502010204_16v4', '', '', 5, '', '', '']);
    ws6.addRow(['자동화기계과', '스마트제조', '컴퓨터활용생산(오타예시)', 'CNC 선반 가공 프로그래밍', '1502010404_18v5', '', '', 5, '', '', '']);

    const deptRange = `'_기준목록'!$A$1:$A$${Math.max(1, specializedDepts.length)}`;
    const genRange = `'_기준목록'!$B$1:$B$${Math.max(1, generalDepts.length)}`;
    const dynamicCourses = Array.from(
      new Set([
        '공통',
        '일반',
        '도제',
        '스마트제조',
        '스마트제어',
        '자동차정비',
        '군수송정비',
        ...classes.map((c) => c.course_type).filter(Boolean),
      ])
    );
    const courseListFormula = `"${dynamicCourses.join(',')}"`;
    for (let r = 2; r <= 120; r++) {
      ws4.getCell(`A${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        errorStyle: 'warning',
        formulae: [genRange],
      };
      ws5.getCell(`A${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        errorStyle: 'warning',
        formulae: [deptRange],
      };
      ws5.getCell(`B${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        errorStyle: 'warning',
        formulae: [courseListFormula],
      };
      ws5.getCell(`C${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        errorStyle: 'stop',
        formulae: ['"이론,실습,이론+실습"'],
      };
      ws6.getCell(`A${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        errorStyle: 'warning',
        formulae: [deptRange],
      };
      ws6.getCell(`B${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        errorStyle: 'warning',
        formulae: [courseListFormula],
      };
    }

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '교육과정_편제표형_맞춤양식.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf);

      const compactSheet4 = wb.worksheets.find((s) => s.name === '보통교과_편제형');
      const compactSheet5 = wb.worksheets.find((s) => s.name === '전문교과_편제형');
      const compactSheet6 = wb.worksheets.find((s) => s.name === '능력단위_편제형');
      const sheet4 = wb.worksheets.find((s) => !compactSheet4 && (s.name.includes('전체') || s.name.startsWith('④')));
      const sheet5 = wb.worksheets.find((s) => !compactSheet5 && (s.name.includes('전문') || s.name.startsWith('⑤')));
      const sheet6 = wb.worksheets.find((s) => !compactSheet6 && (s.name.includes('능력단위') || s.name.startsWith('⑥')));

      const parsed: PreviewRow[] = [];

      const normName = (s: string) =>
        s
          .replace(/\(고시외\)/g, '')
          .replace(/[\s·・_()[\]]/g, '')
          .toLowerCase();
      const pendingUnmatched: UnmatchedNcsItem[] = [];

      const attachNcs = (rows: PreviewRow[], ncsItems: UnmatchedNcsItem[]) => {
        for (const item of ncsItems) {
          const targetRow = rows.find(
            (r) =>
              r.departmentName === item.deptName &&
              r.grade === item.grade &&
              normName(r.subjectName) === normName(item.rawSubjectName)
          );
          if (targetRow) {
            if (!targetRow.ncsUnits.some((u) => u.name === item.unitName)) {
              targetRow.ncsUnits.push({ name: item.unitName, code: item.unitCode });
            }
          } else {
            pendingUnmatched.push(item);
          }
        }
      };

      if (compactSheet4 || compactSheet5) {
        if (compactSheet4) {
          compactSheet4.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return;
            const cols = Array.from({ length: 14 }, (_, i) => cellToString(row.getCell(i + 1).value));
            parsed.push(...parseCompactSheet4Row(cols, rowNumber));
          });
        }
        if (compactSheet5) {
          compactSheet5.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return;
            const cols = Array.from({ length: 11 }, (_, i) => cellToString(row.getCell(i + 1).value));
            parsed.push(...parseCompactSheet5Row(cols, rowNumber));
          });
        }
        if (compactSheet6) {
          const ncsItems: UnmatchedNcsItem[] = [];
          const header6 = compactSheet6.getRow(1);
          const is11ColSheet6 =
            cellToString(header6.getCell(6).value).includes('1-1') ||
            cellToString(header6.getCell(9).value) !== '' ||
            cellToString(header6.getCell(11).value) !== '';
          const semCols6 = is11ColSheet6
            ? targetSemester === 1
              ? [6, 8, 10]
              : [7, 9, 11]
            : [6, 7, 8];

          compactSheet6.eachRow((row, rowNumber) => {
            if (rowNumber === 1) return;
            const rawDept = cellToString(row.getCell(1).value);
            const subj = cellToString(row.getCell(3).value);
            const unitName = cellToString(row.getCell(4).value);
            const unitCode = cellToString(row.getCell(5).value);
            if (!rawDept || !subj || !unitName) return;
            const deptName = normalizeDeptName(rawDept, departments);
            semCols6.forEach((colIdx, i) => {
              const h = Number(cellToString(row.getCell(colIdx).value).replace(/[^0-9.]/g, ''));
              if (h > 0) {
                ncsItems.push({
                  id: `ncs-${rowNumber}-${i + 1}`,
                  deptName,
                  grade: i + 1,
                  rawSubjectName: subj,
                  unitName,
                  unitCode,
                });
              }
            });
          });
          attachNcs(parsed, ncsItems);
        }
        setPreviewRows(parsed);
        setUnmatchedNcs(pendingUnmatched);
        toast({
          title: `편제표형 맞춤 양식에서 ${targetSemester}학기 ${parsed.length}건을 추출했습니다.`,
          description: pendingUnmatched.length > 0 ? `과목 수동 연결이 필요한 능력단위 ${pendingUnmatched.length}건이 있습니다.` : undefined,
        });
      } else if (sheet4 || sheet5) {
        if (sheet4) {
          sheet4.eachRow((row, rowNumber) => {
            if (rowNumber < 8) return;
            const cols = Array.from({ length: 18 }, (_, i) => cellToString(row.getCell(i + 1).value));
            parsed.push(...parseSheet4Row(cols, rowNumber));
          });
        }
        if (sheet5) {
          sheet5.eachRow((row, rowNumber) => {
            if (rowNumber < 5) return;
            const cols = Array.from({ length: 16 }, (_, i) => cellToString(row.getCell(i + 1).value));
            parsed.push(...parseSheet5Row(cols, rowNumber));
          });
        }
        if (sheet6) {
          const ncsItems: UnmatchedNcsItem[] = [];
          sheet6.eachRow((row, rowNumber) => {
            if (rowNumber < 6) return;
            const rawDept = cellToString(row.getCell(2).value);
            const subj = cellToString(row.getCell(3).value);
            const credit = cellToString(row.getCell(4).value);
            const unitName = cellToString(row.getCell(5).value);
            const unitCode = cellToString(row.getCell(6).value);
            if (!rawDept || !subj || !unitName || credit.includes('합계') || unitName.includes('합계')) return;
            const deptName = normalizeDeptName(rawDept, departments);
            const semCols = targetSemester === 1 ? [7, 9, 11] : [8, 10, 12];
            semCols.forEach((colIdx, idx) => {
              const h = Number(cellToString(row.getCell(colIdx).value).replace(/[^0-9.]/g, ''));
              if (h > 0) {
                ncsItems.push({
                  id: `s6-${rowNumber}-${idx + 1}`,
                  deptName,
                  grade: idx + 1,
                  rawSubjectName: subj,
                  unitName,
                  unitCode,
                });
              }
            });
          });
          attachNcs(parsed, ncsItems);
        }
        setPreviewRows(parsed);
        setUnmatchedNcs(pendingUnmatched);
        toast({
          title: `학교 편제표(4·5·6번 시트)에서 ${targetSemester}학기 ${parsed.length}건(능력단위 포함)을 추출했습니다.`,
        });
      } else {
        const ws = wb.worksheets.find((s) => s.state !== 'veryHidden') || wb.worksheets[0];
        if (!ws) return;
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const c1 = cellToString(row.getCell(1).value);
          const c2 = cellToString(row.getCell(2).value);
          const c3 = cellToString(row.getCell(3).value);
          const c4 = cellToString(row.getCell(4).value);
          const c5 = cellToString(row.getCell(5).value);
          const classTokens = c1.split(',').map((s) => s.trim()).filter(Boolean);
          const invalid = classTokens.some((tok) => !registeredClassSet.has(tok));
          const weeklyHours = Number(c3.replace(/[^0-9.]/g, '')) || 0;
          if (!c2 || weeklyHours <= 0) return;
          parsed.push({
            id: `xl-${Date.now()}-${rowNumber}`,
            grade: extractGradeFromClassCode(classTokens[0] || '1-1'),
            classCode: c1,
            subjectName: c2,
            weeklyHours,
            lessonType: inferLessonType(c2, c4),
            departmentName: recommendDepartment(c2, classTokens[0] || '', departments),
            electiveGroup: c5.includes('선택') ? c5 : '',
            ncsUnits: c5 && !c5.includes('선택') ? parseNcsText(c5) : [],
            invalidClass: invalid,
            excluded: false,
          });
        });
        setPreviewRows(parsed);
        toast({ title: `${parsed.length}건을 불러왔습니다.` });
      }
    } catch {
      toast({ title: '엑셀 파일을 읽는 중 오류가 발생했습니다.', variant: 'destructive' });
    }
    e.target.value = '';
  };

  const activeRows = previewRows.filter((r) => !r.excluded);
  const errorCount = activeRows.filter((r) => r.invalidClass).length;

  const handleApplyImport = () => {
    if (errorCount > 0) {
      toast({ title: `미등록 학반 오류 ${errorCount}건을 먼저 교정해 주세요.`, variant: 'destructive' });
      return;
    }
    const existingKeys = new Set(existingItems.map((x) => `${x.subject_name}::${x.target_classes.join(',')}`));
    const newItems: TbCurriculumItem[] = activeRows
      .filter((r) => !existingKeys.has(`${r.subjectName}::${r.classCode}`))
      .map((r, idx) => {
        const targetClasses = r.classCode.split(',').map((s) => s.trim()).filter(Boolean);
        const dept = departments.find((d) => d.name === r.departmentName);
        const subjectCategory: SubjectCategory =
          r.lessonType === '고정블록' ? '창체' : dept?.category === 'specialized' ? '전공실무' : '보통';
        return {
          id: `ci-imp-${Date.now()}-${idx}`,
          term_id: termId,
          grade: r.grade,
          department_name: r.departmentName,
          course_type: '일반',
          target_classes: targetClasses,
          subject_category: subjectCategory,
          lesson_type: r.lessonType,
          subject_name: r.subjectName,
          short_name: r.subjectName.slice(0, 4),
          weekly_hours: r.weeklyHours,
          weekly_slots: Math.ceil(r.weeklyHours),
          is_co_teaching: false,
          max_consecutive_hours: r.lessonType === '이론' ? 1 : 4,
          consecutive_override_reason: '',
          elective_group: r.electiveGroup,
          ncs_units: r.ncsUnits,
          default_room_id: null,
        };
      });

    onImportItems(newItems);
    setPreviewRows([]);
    onOpenChange(false);
    toast({
      title: `${newItems.length}건이 교육과정에 추가되었습니다.`,
      description: '기존 배정된 과목·시간표는 그대로 보존되었습니다.',
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle>교육과정 일괄 입력 (4·5번 시트 직접 업로드 & 복사 붙여넣기)</DialogTitle>
              <DialogDescription>
                학교 편제표의 <b>4번 시트(전체)·5번 시트(전문)</b> 파일을 그대로 올리거나, 행을 드래그해 <code>Ctrl+C → Ctrl+V</code> 하세요.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs">
              {[1, 2].map((sem) => (
                <button
                  key={sem}
                  type="button"
                  onClick={() => setTargetSemester(sem as 1 | 2)}
                  className={`px-2.5 py-1 rounded font-semibold ${
                    targetSemester === sem ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'
                  }`}
                >
                  {sem}학기 기준
                </button>
              ))}
            </div>
          </div>
        </DialogHeader>

        <div className="flex bg-slate-100 p-1 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setMode('excel')}
            className={`flex-1 py-1.5 rounded-md font-semibold flex items-center justify-center gap-1.5 ${
              mode === 'excel' ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            1. 학교 편제표(4·5번 시트) / 간편 엑셀 업로드
          </button>
          <button
            type="button"
            onClick={() => setMode('paste')}
            className={`flex-1 py-1.5 rounded-md font-semibold flex items-center justify-center gap-1.5 ${
              mode === 'paste' ? 'bg-white shadow-sm text-indigo-700' : 'text-slate-600'
            }`}
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            2. 4·5번 시트 행 / 과목·시수 Ctrl+C → Ctrl+V 붙여넣기
          </button>
        </div>

        {mode === 'excel' ? (
          <div className="space-y-3 text-xs border rounded-xl p-4 bg-slate-50">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-indigo-600 text-white font-semibold cursor-pointer hover:bg-indigo-700">
                <Upload className="w-3.5 h-3.5" />
                학교 편제표(.xlsx) 또는 간편 엑셀 선택
                <input type="file" accept=".xlsx" className="hidden" onChange={handleExcelFile} />
              </label>
              <Button type="button" variant="outline" size="sm" onClick={handleDownloadSimpleTemplate}>
                <Download className="w-3.5 h-3.5 mr-1.5" />
                편제표형 맞춤 양식 받기 (보통·전문 2시트 + 드롭다운)
              </Button>
            </div>
            <p className="text-slate-600">
              * 올려주신 총괄표 엑셀을 그대로 선택하면 <b>4번 시트(보통교과)</b>와 <b>5번 시트(전문교과·선택과목)</b>에서 <b>{targetSemester}학기</b> 시수를 자동 추출합니다.
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-xs border rounded-xl p-3 bg-slate-50">
            <div>
              <div className="font-bold text-slate-700 mb-1">
                4·5번 시트 행을 그대로 복사해 붙여넣거나, [과목명(Tab)시수]만 붙여넣으세요 (자동 판별)
              </div>
              <textarea
                rows={5}
                className="w-full rounded-lg border bg-white p-2 font-mono text-xs"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="엑셀 4·5번 시트에서 행을 드래그해 Ctrl+C 한 뒤 여기에 Ctrl+V 하세요."
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-500 mr-1">간단 [과목명·시수] 붙여넣기 시 대상 반:</span>
              {classCodeList.map((code) => {
                const checked = selectedClasses.includes(code);
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() =>
                      setSelectedClasses((prev) =>
                        checked ? prev.filter((x) => x !== code) : [...prev, code]
                      )
                    }
                    className={`px-2 py-0.5 rounded border font-semibold ${
                      checked ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700'
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>

            <Button type="button" size="sm" onClick={handleParsePaste}>
              미리보기로 변환
            </Button>
          </div>
        )}

        {previewRows.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-2">
                미리보기 ({activeRows.length}건)
                {errorCount > 0 ? (
                  <Badge variant="destructive">미등록 학반 오류 {errorCount}건</Badge>
                ) : (
                  <Badge className="bg-emerald-600">오류 없음 · 바로 적용 가능</Badge>
                )}
              </div>
              <Button type="button" size="sm" disabled={errorCount > 0 || activeRows.length === 0} onClick={handleApplyImport}>
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />교육과정에 적용 ({activeRows.length}건)
              </Button>
            </div>

            <div className="border rounded-lg overflow-hidden max-h-[38vh] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b sticky top-0">
                  <tr>
                    <th className="p-2 text-left">개설 반</th>
                    <th className="p-2 text-left">과목명</th>
                    <th className="p-2 text-center w-14">시수</th>
                    <th className="p-2 text-left w-28">수업유형</th>
                    <th className="p-2 text-left w-40">담당 교과</th>
                    <th className="p-2 text-center w-14">제외</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {previewRows.map((row) => (
                    <tr key={row.id} className={row.excluded ? 'opacity-40 bg-slate-50' : row.invalidClass ? 'bg-rose-50' : ''}>
                      <td className="p-2">
                        {row.invalidClass ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1 text-rose-700 font-bold">
                              <AlertTriangle className="w-3.5 h-3.5" />오타: {row.classCode}
                            </div>
                            <Select
                              value=""
                              onValueChange={(v) =>
                                setPreviewRows((prev) =>
                                  prev.map((x) => (x.id === row.id ? { ...x, classCode: v, invalidClass: false } : x))
                                )
                              }
                            >
                              <SelectTrigger className="h-7 text-[11px] bg-white border-rose-300">
                                <SelectValue placeholder={`혹시 '${suggestClosestClass(row.classCode, classCodeList)}'?`} />
                              </SelectTrigger>
                              <SelectContent>
                                {classCodeList.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : (
                          <span className="font-semibold">{row.classCode}</span>
                        )}
                      </td>
                      <td className="p-2 font-medium">
                        <div>
                          {row.subjectName}
                          {row.electiveGroup && (
                            <Badge className="ml-1.5 text-[10px] bg-violet-600">{row.electiveGroup}</Badge>
                          )}
                        </div>
                        {row.ncsUnits.length > 0 && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            NCS ({row.ncsUnits.length}): {row.ncsUnits.map((u) => u.name).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-center font-bold">{row.weeklyHours}h</td>
                      <td className="p-2">
                        <Select
                          value={row.lessonType}
                          onValueChange={(v) =>
                            setPreviewRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, lessonType: v as LessonType } : x))
                            )
                          }
                        >
                          <SelectTrigger className="h-7 text-xs bg-white"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="이론">이론</SelectItem>
                            <SelectItem value="실습">실습</SelectItem>
                            <SelectItem value="이론+실습">이론+실습</SelectItem>
                            <SelectItem value="고정블록">고정블록</SelectItem>
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="p-2">
                        <Select
                          value={row.departmentName}
                          onValueChange={(v) =>
                            setPreviewRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, departmentName: v } : x))
                            )
                          }
                        >
                          <SelectTrigger className="h-7 text-xs bg-white"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {departments.map((d) => <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="p-2 text-center">
                        <Input
                          type="checkbox"
                          className="w-4 h-4 mx-auto"
                          checked={row.excluded}
                          onChange={(e) =>
                            setPreviewRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, excluded: e.target.checked } : x))
                            )
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 미매칭 능력단위 수동 연결 패널 */}
        {unmatchedNcs.length > 0 && (
          <div className="border border-amber-300 bg-amber-50/70 rounded-xl p-3 space-y-2">
            <div className="text-xs font-bold text-amber-900">
              과목명 수동 연결이 필요한 능력단위 ({unmatchedNcs.length}건)
            </div>
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {unmatchedNcs.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 bg-white border rounded-lg px-2.5 py-1.5 text-xs">
                  <div>
                    <span className="font-bold text-slate-800">{item.unitName}</span>
                    {item.unitCode && <span className="text-slate-400 ml-1">({item.unitCode})</span>}
                    <span className="text-amber-700 ml-2">
                      원 과목명: {item.rawSubjectName} ({item.deptName} {item.grade}학년)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Select
                      value=""
                      onValueChange={(rowId) => {
                        setPreviewRows((prev) =>
                          prev.map((r) =>
                            r.id === rowId
                              ? {
                                  ...r,
                                  ncsUnits: r.ncsUnits.some((u) => u.name === item.unitName)
                                    ? r.ncsUnits
                                    : [...r.ncsUnits, { name: item.unitName, code: item.unitCode }],
                                }
                              : r
                          )
                        );
                        setUnmatchedNcs((prev) => prev.filter((u) => u.id !== item.id));
                        toast({ title: `'${item.unitName}'이(가) 선택 과목에 연결되었습니다.` });
                      }}
                    >
                      <SelectTrigger className="h-7 w-52 text-xs bg-white">
                        <SelectValue placeholder="연결할 과목 선택" />
                      </SelectTrigger>
                      <SelectContent>
                        {(() => {
                          const specializedDeptNames = new Set(
                            departments.filter((d) => d.category === 'specialized').map((d) => d.name)
                          );
                          const sameDeptSameGrade = previewRows.filter(
                            (r) =>
                              !r.excluded &&
                              r.lessonType !== '고정블록' &&
                              specializedDeptNames.has(r.departmentName) &&
                              r.departmentName === item.deptName &&
                              r.grade === item.grade
                          );
                          const sameDeptOtherGrade = previewRows.filter(
                            (r) =>
                              !r.excluded &&
                              r.lessonType !== '고정블록' &&
                              specializedDeptNames.has(r.departmentName) &&
                              r.departmentName === item.deptName &&
                              r.grade !== item.grade
                          );
                          const candidates = [...sameDeptSameGrade, ...sameDeptOtherGrade];
                          if (candidates.length === 0) {
                            return (
                              <SelectItem value="__none__" disabled>
                                {item.deptName} 전공과목이 미리보기에 없습니다
                              </SelectItem>
                            );
                          }
                          return candidates.map((r) => (
                            <SelectItem key={r.id} value={r.id}>
                              {r.grade === item.grade ? '★ ' : ''}
                              {r.grade}학년 · {r.subjectName} ({r.classCode})
                            </SelectItem>
                          ));
                        })()}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-slate-500"
                      onClick={() => setUnmatchedNcs((prev) => prev.filter((u) => u.id !== item.id))}
                    >
                      제외
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
