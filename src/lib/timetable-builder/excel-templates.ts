// ==============================================================================
// src/lib/timetable-builder/excel-templates.ts
// 표준 교육과정 / 교사 풀 Excel 양식 생성, 파싱 및 연강 예외 사유서 출력
// ==============================================================================

import ExcelJS from 'exceljs';
import {
  LessonType,
  NcsUnit,
  SubjectCategory,
  TbExceptionDoc,
  TeacherType,
} from './types';

export interface ParsedCurriculumRow {
  grade: number;
  departmentName: string;
  courseType: string;
  targetClasses: string[];
  subjectCategory: SubjectCategory;
  lessonType: LessonType;
  subjectName: string;
  shortName: string;
  weeklyHours: number;
  weeklySlots: number;
  isCoTeaching: boolean;
  electiveGroup: string;
  ncsUnits: NcsUnit[];
}

export interface ParsedTeacherRow {
  name: string;
  affiliation: string;
  teacherType: TeacherType;
  positionTitle: string;
  homeroomClass: string;
  clubCredit: number;
  phone: string;
}

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E3A8A' },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  name: '맑은 고딕',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

/**
 * 1. 표준 교육과정 업로드 양식 Excel 생성
 */
export async function generateCurriculumTemplateBuffer(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('교육과정_표준양식');

  const headers = [
    '학년',
    '학과',
    '코스(일반/도제/군특)',
    '적용학반(쉼표구분)',
    '교과구분(보통/전문공통/전공일반/전공실무/창체)',
    '수업유형(이론/실습/이론+실습/고정블록)',
    '정식과목명',
    '약칭(선택,2~4자)',
    '주당시수',
    '코티칭여부(Y/N)',
    '선택과목그룹',
    'NCS능력단위명',
    '능력단위코드',
  ];

  const widths = [8, 16, 16, 20, 24, 22, 24, 14, 10, 14, 16, 28, 22];
  ws.columns = headers.map((header, idx) => ({ header, width: widths[idx] }));

  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const sampleRows = [
    [3, '스마트전기과', '일반', '전기3-1, 전기3-2', '전공실무', '실습', '내선공사', '내선', 3, 'N', '', '배관공사', '1901070115_16v3'],
    [3, '자동화기계과', '도제', '기계3-1', '전공실무', '실습', '프레스금형제작', '프제', 4, 'Y', '', '프레스금형 측정기 사용', '1510020302_18v3'],
    [3, '스마트공간과', '일반', '건설3-1', '전공실무', '실습', '지적', '지적', 4, 'N', '3학년_선택', '세부측량', '1402030102_14v2'],
    [1, '보통교과', '일반', '1-1, 1-2', '보통', '이론', '공통국어1', '국어', 4, 'N', '', '', ''],
    [1, '체육교과', '일반', '1-1, 1-2', '보통', '실습', '체육1', '체육', 2, 'N', '', '', ''],
  ];

  sampleRows.forEach((row) => {
    const r = ws.addRow(row);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = { name: '맑은 고딕', size: 10 };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}

/**
 * 2. 수업 참여 교사 풀 업로드 양식 Excel 생성 (이메일 없음)
 */
export async function generateTeacherPoolTemplateBuffer(): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('수업교사_명단양식');

  const headers = [
    '교사명',
    '소속(학과/교과)',
    '구분(교사/시간강사/산학겸임/가배정)',
    '보직(교무부장/학과부장 등)',
    '담임학반(선택)',
    '동아리시수(선택)',
    '연락처(선택)',
  ];

  const widths = [14, 18, 26, 20, 16, 16, 18];
  ws.columns = headers.map((header, idx) => ({ header, width: widths[idx] }));

  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const sampleRows = [
    ['한지영', '스마트전기과', '교사', '학과부장', '전기3-1', 0.5, '010-0000-0001'],
    ['김미경A', '국어', '교사', '', '1-1', 0.5, ''],
    ['전입예정1', '스마트전기과', '가배정', '', '', 0, ''],
  ];

  sampleRows.forEach((row) => {
    const r = ws.addRow(row);
    r.height = 22;
    r.eachCell((cell) => {
      cell.font = { name: '맑은 고딕', size: 10 };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}

/**
 * 3. 표준 교육과정 업로드 Excel 파싱
 */
export async function parseCurriculumExcelBuffer(buffer: ArrayBuffer): Promise<ParsedCurriculumRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];

  const results: ParsedCurriculumRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const grade = Number(row.getCell(1).value || 0);
    const departmentName = String(row.getCell(2).value || '').trim();
    const courseType = String(row.getCell(3).value || '일반').trim();
    const targetClassesRaw = String(row.getCell(4).value || '').trim();
    const subjectCategoryRaw = String(row.getCell(5).value || '전공실무').trim();
    const lessonTypeRaw = String(row.getCell(6).value || '실습').trim();
    const subjectName = String(row.getCell(7).value || '').trim();
    const shortName = String(row.getCell(8).value || '').trim() || subjectName.slice(0, 2);
    const weeklyHours = Number(row.getCell(9).value || 0);
    const coTeachRaw = String(row.getCell(10).value || 'N').trim().toUpperCase();
    const electiveGroup = String(row.getCell(11).value || '').trim();
    const ncsName = String(row.getCell(12).value || '').trim();
    const ncsCode = String(row.getCell(13).value || '').trim();

    if (!grade || !departmentName || !subjectName || !weeklyHours) return;

    const targetClasses = targetClassesRaw
      .split(/[,;/]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const validCategories: SubjectCategory[] = ['보통', '전문공통', '전공일반', '전공실무', '창체'];
    const subjectCategory = validCategories.includes(subjectCategoryRaw as SubjectCategory)
      ? (subjectCategoryRaw as SubjectCategory)
      : '전공실무';

    const validLessons: LessonType[] = ['이론', '실습', '이론+실습', '고정블록'];
    const lessonType = validLessons.includes(lessonTypeRaw as LessonType)
      ? (lessonTypeRaw as LessonType)
      : '실습';

    const ncsUnits: NcsUnit[] = ncsName || ncsCode ? [{ name: ncsName, code: ncsCode }] : [];

    results.push({
      grade,
      departmentName,
      courseType,
      targetClasses,
      subjectCategory,
      lessonType,
      subjectName,
      shortName,
      weeklyHours,
      weeklySlots: Math.round(weeklyHours),
      isCoTeaching: coTeachRaw === 'Y' || coTeachRaw === 'TRUE' || coTeachRaw === '예',
      electiveGroup,
      ncsUnits,
    });
  });

  return results;
}

/**
 * 4. 수업 교사 풀 Excel 파싱
 */
export async function parseTeacherPoolExcelBuffer(buffer: ArrayBuffer): Promise<ParsedTeacherRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];

  const typeMap: Record<string, TeacherType> = {
    '교사': 'regular',
    '정교사': 'regular',
    '기간제': 'regular',
    '시간강사': 'lecturer',
    '산학겸임': 'industry',
    '가배정': 'placeholder',
  };

  const results: ParsedTeacherRow[] = [];
  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const name = String(row.getCell(1).value || '').trim();
    const affiliation = String(row.getCell(2).value || '').trim();
    const typeRaw = String(row.getCell(3).value || '정교사').trim();
    const positionTitle = String(row.getCell(4).value || '').trim();
    const homeroomClass = String(row.getCell(5).value || '').trim();
    const clubCredit = Number(row.getCell(6).value || 0);
    const phone = String(row.getCell(7).value || '').trim();

    if (!name) return;

    results.push({
      name,
      affiliation,
      teacherType: typeMap[typeRaw] || 'regular',
      positionTitle,
      homeroomClass,
      clubCredit,
      phone,
    });
  });

  return results;
}

/**
 * 5. 연강 제한 예외(연장) 결재 사유서 Excel 생성 (결재란: 교과부장 - 교감 - 교장)
 */
export async function generateExceptionDocExcelBuffer(doc: TbExceptionDoc): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('연강제한예외_사유서');

  ws.columns = [
    { width: 16 },
    { width: 22 },
    { width: 16 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
  ];

  // 제목
  ws.mergeCells('A1:C2');
  const titleCell = ws.getCell('A1');
  titleCell.value = '전문교과 연강 제한 예외(연장) 신청 사유서';
  titleCell.font = { name: '맑은 고딕', size: 14, bold: true };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };

  // 결재란 (교과부장 - 교감 - 교장, 담당교사 서명 없음)
  const approvers = ['교과부장', '교 감', '교 장'];
  approvers.forEach((label, idx) => {
    const col = String.fromCharCode(68 + idx); // D, E, F
    const header = ws.getCell(`${col}1`);
    header.value = label;
    header.font = { name: '맑은 고딕', size: 10, bold: true };
    header.alignment = { vertical: 'middle', horizontal: 'center' };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    header.border = THIN_BORDER;

    const signBox = ws.getCell(`${col}2`);
    signBox.value = '';
    signBox.border = THIN_BORDER;
  });
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 42;

  ws.addRow([]);

  const infoRows: [string, string, string, string][] = [
    ['학과 / 교과', doc.department_name, '신청 과목명', doc.subject_name],
    ['담당 교사', doc.teacher_names, '대상 학반', doc.target_classes],
    ['주당 시수', `${doc.weekly_hours}시간`, '희망 연강 시간', `최대 ${doc.requested_consecutive_hours}시간 연강`],
  ];

  infoRows.forEach(([l1, v1, l2, v2]) => {
    const row = ws.addRow([l1, v1, l2, v2, '', '']);
    ws.mergeCells(`D${row.number}:F${row.number}`);
    row.height = 26;
    [1, 3].forEach((c) => {
      const cell = row.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      cell.font = { name: '맑은 고딕', size: 10, bold: true };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    });
    [2, 4, 5, 6].forEach((c) => {
      const cell = row.getCell(c);
      cell.font = { name: '맑은 고딕', size: 10 };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      cell.border = THIN_BORDER;
    });
  });

  // NCS 능력단위
  const ncsText =
    doc.ncs_units && doc.ncs_units.length > 0
      ? doc.ncs_units.map((u) => `${u.name}${u.code ? ` (${u.code})` : ''}`).join(', ')
      : '-';
  const ncsRow = ws.addRow(['NCS 능력단위', ncsText, '', '', '', '']);
  ws.mergeCells(`B${ncsRow.number}:F${ncsRow.number}`);
  ncsRow.height = 28;
  ncsRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  ncsRow.getCell(1).font = { name: '맑은 고딕', size: 10, bold: true };
  ncsRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = 1; c <= 6; c++) ncsRow.getCell(c).border = THIN_BORDER;

  // 신청 사유
  const reasonRow = ws.addRow([
    '예외 신청 사유',
    `[${doc.reason_template}]\n${doc.reason_detail}`,
    '',
    '',
    '',
    '',
  ]);
  ws.mergeCells(`B${reasonRow.number}:F${reasonRow.number}`);
  reasonRow.height = 75;
  reasonRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  reasonRow.getCell(1).font = { name: '맑은 고딕', size: 10, bold: true };
  reasonRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  reasonRow.getCell(2).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
  for (let c = 1; c <= 6; c++) reasonRow.getCell(c).border = THIN_BORDER;

  // 안전 및 학습 피로도 관리 대책
  const safetyRow = ws.addRow(['안전·운영 대책', doc.safety_measures || '-', '', '', '', '']);
  ws.mergeCells(`B${safetyRow.number}:F${safetyRow.number}`);
  safetyRow.height = 65;
  safetyRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  safetyRow.getCell(1).font = { name: '맑은 고딕', size: 10, bold: true };
  safetyRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
  safetyRow.getCell(2).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
  for (let c = 1; c <= 6; c++) safetyRow.getCell(c).border = THIN_BORDER;

  const buffer = await wb.xlsx.writeBuffer();
  return buffer as ArrayBuffer;
}
