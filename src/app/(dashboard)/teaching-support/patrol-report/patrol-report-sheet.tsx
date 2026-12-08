'use client';

// ==============================================================================
// src/app/(dashboard)/teaching-support/patrol-report/patrol-report-sheet.tsx
// 학교 공식 양식 '[서식 9] 순회지도 결과보고서' 2페이지 A4 1:1 렌더링 & 인쇄
// ==============================================================================

import * as React from 'react';
import { cn } from '@/lib/utils';

export type ChecklistAnswer = 'yes' | 'no' | 'none';

export interface ChecklistItemDef {
  id: string;
  section: 'agreement' | 'student' | 'operation';
  label: string;
  subLabel?: string;
  isHeaderOnly?: boolean;
}

export const PATROL_CHECKLIST_ITEMS: ChecklistItemDef[] = [
  // 현장실습 협약
  { id: 'agr_1', section: 'agreement', label: '1. 현장실습 표준협약서가 잘 보관되고 있는가?' },
  {
    id: 'agr_2_header',
    section: 'agreement',
    label: '2. 현장실습 표준협약서의 내용과 동일하게 실습이 운영되고 있는가?',
    isHeaderOnly: true,
  },
  { id: 'agr_2a', section: 'agreement', label: '가. 현장실습 기간 준수' },
  {
    id: 'agr_2b',
    section: 'agreement',
    label: '나. 현장실습 입문교육 실시',
    subLabel: '(전체 현장실습 시간의 30% 이상 실시, 의무교육 12시간 이상 실시하여야 함.)',
  },
  { id: 'agr_2c', section: 'agreement', label: '다. 현장실습 프로그램 준수' },
  { id: 'agr_2d', section: 'agreement', label: '라. 기업현장교사 배치' },
  { id: 'agr_2e', section: 'agreement', label: '마. 현장실습 수당 지급' },
  { id: 'agr_2f', section: 'agreement', label: '바. 안전보건상의 조치' },
  { id: 'agr_2g', section: 'agreement', label: '사. 현장실습 내용의 변경 절차 준수' },

  // 현장실습생
  { id: 'stu_1', section: 'student', label: '1. 현장실습생은 성실하게 실습하고 있는가?' },
  { id: 'stu_2', section: 'student', label: '2. 현장실습생은 산업체에서 잘 적응하고 있는가?' },
  { id: 'stu_3', section: 'student', label: '3. 현장실습 일지를 성실하게 작성하고 있는가?' },
  { id: 'stu_4', section: 'student', label: '4. 현장실습생의 건강상태는 양호한가?' },
  { id: 'stu_5', section: 'student', label: '5. 현장실습생의 심리상태는 양호한가?' },
  { id: 'stu_6', section: 'student', label: '6. 안전사고, 부당대우 등에 대한 대처 방법을 숙지하고 있는가?' },

  // 현장실습 운영
  { id: 'opr_1', section: 'operation', label: '1. 현장실습이 본래의 목표와 부합되게 운영되고 있는가?' },
  { id: 'opr_2', section: 'operation', label: '2. 현장실습생에 대한 교육이 적절히 이루어지고 있는가?' },
  { id: 'opr_3', section: 'operation', label: '3. 현장실습 산업체 고용주가 현장실습에 대해 긍정적 마인드를 가지고 있는가?' },
  { id: 'opr_4', section: 'operation', label: '4. 기업현장교사는 현장실습생과 동일사업장 내에서 적극적으로 지도하고 있는가?' },
  { id: 'opr_5', section: 'operation', label: '5. 현장실습생에 대한 안전장비 지급 등 안전이 확보되어 있는가?' },
  { id: 'opr_6', section: 'operation', label: '6. 현장실습 환경 및 여건은 안전보건 상 양호한가?' },
];

export const VIOLATION_OPTIONS = [
  { id: 'none', label: '① 없음' },
  { id: 'overtime', label: '② 시간초과' },
  { id: 'night', label: '③ 야간실습' },
  { id: 'holiday', label: '④ 휴일실습' },
  { id: 'hazardous', label: '⑤ 유해위험업무' },
  { id: 'menstrual', label: '⑥ 생리휴가 미실시' },
  { id: 'harassment', label: '⑦ 성희롱 등' },
  { id: 'violence', label: '⑧ 폭행·폭언 등' },
] as const;

export const ACTION_OPTIONS = [
  { id: 'corrective', label: '시정권고' },
  { id: 'inspection', label: '근로감독 요청' },
  { id: 'fine', label: '과태료 부과 요청' },
  { id: 'return_school', label: '복교' },
] as const;

export const RESULT_OPTIONS = [
  { id: 'corrected', label: '시정완료' },
  { id: 'inspected', label: '근로감독 실시' },
  { id: 'fined', label: '과태료 부과' },
  { id: 'returned', label: '복교' },
] as const;

export interface PatrolReportData {
  companyName: string;
  guidanceDateTimeText: string;
  companyAddress: string;
  companyPhone: string;
  traineeText: string;
  checklist: Record<string, ChecklistAnswer>;
  dailyHours: string;
  weeklyHours: string;
  safetyAccident: 'yes' | 'no';
  violations: string[];
  actions: string[];
  results: string[];
  companyInterview: string;
  studentInterview: string;
  overallOpinion: string;
  satisfaction: 1 | 2 | 3 | 4 | 5;
  reporterAffiliation: string;
  reporterPosition: string;
  reporterName: string;
  companionAffiliation: string;
  companionPosition: string;
  companionName: string;
  reportDateText: string;
}

interface PatrolReportSheetProps {
  data: PatrolReportData;
  className?: string;
}

export function PatrolReportSheet({ data, className }: PatrolReportSheetProps) {
  const agreementItems = PATROL_CHECKLIST_ITEMS.filter((i) => i.section === 'agreement');
  const studentItems = PATROL_CHECKLIST_ITEMS.filter((i) => i.section === 'student');
  const operationItems = PATROL_CHECKLIST_ITEMS.filter((i) => i.section === 'operation');

  const mark = (checked: boolean) => (checked ? '○' : ' ');

  return (
    <div className={cn('flex flex-col gap-6 print:gap-0 w-full items-center', className)}>
      {/* ================================================================= */}
      {/* PAGE 1: 기본 정보 + 현장실습 협약 / 현장실습생 / 현장실습 운영 점검표 */}
      {/* ================================================================= */}
      <div
        className={cn(
          'bg-white text-black font-serif print:font-serif mx-auto border border-slate-300 shadow-lg print:shadow-none print:border-none',
          'w-full max-w-[800px] p-6 sm:p-9 print:p-0 print:m-0 print:max-w-none print:w-full',
          'print:break-after-page'
        )}
        style={{
          boxSizing: 'border-box',
          minHeight: '1040px',
          pageBreakAfter: 'always',
        }}
      >
        {/* 좌측 상단 서식 뱃지 */}
        <div className="flex items-center gap-2 mb-3">
          <span className="inline-block bg-[#84a92c] text-white text-[11px] font-sans font-bold px-2.5 py-0.5 rounded-sm print:bg-[#84a92c] print:text-white">
            서식 9
          </span>
          <span className="text-[12px] font-sans font-semibold text-slate-700">
            순회지도 결과보고서
          </span>
        </div>

        {/* 상단 타이틀 + 결재란 */}
        <div className="flex items-stretch justify-between mb-3 gap-4">
          <div className="flex-1 flex items-center justify-center">
            <h1 className="text-[22px] sm:text-[24px] font-normal tracking-[0.08em] text-black">
              순회지도 결과보고서
            </h1>
          </div>

          {/* 결재 테이블 */}
          <table className="border-collapse border border-black text-[12px] text-center w-[250px] shrink-0">
            <tbody>
              <tr className="h-6">
                <th
                  rowSpan={2}
                  className="border-r border-black font-normal w-7 leading-tight px-1 bg-white"
                >
                  결<br />재
                </th>
                <th className="border-r border-b border-black font-normal w-[74px] bg-white">
                  담 당
                </th>
                <th className="border-r border-b border-black font-normal w-[74px] bg-white">
                  부 장
                </th>
                <th className="border-b border-black font-normal w-[74px] bg-white">
                  교 감
                </th>
              </tr>
              <tr className="h-12">
                <td className="border-r border-black" />
                <td className="border-r border-black" />
                <td />
              </tr>
            </tbody>
          </table>
        </div>

        {/* 기본 정보 테이블 */}
        <table className="w-full border-collapse border border-black text-[12px] text-center mb-3 table-fixed">
          <colgroup>
            <col style={{ width: '13%' }} />
            <col style={{ width: '37%' }} />
            <col style={{ width: '13%' }} />
            <col style={{ width: '37%' }} />
          </colgroup>
          <tbody>
            <tr className="border-b border-black h-9">
              <th className="border-r border-black font-normal leading-tight px-1">
                현장실습<br />기 관
              </th>
              <td className="border-r border-black px-2 font-normal break-keep">
                {data.companyName || ''}
              </td>
              <th className="border-r border-black font-normal px-1">지도일시</th>
              <td className="px-2 font-normal tracking-wide">
                {data.guidanceDateTimeText || ''}
              </td>
            </tr>
            <tr className="border-b border-black h-9">
              <th className="border-r border-black font-normal px-1">주 소</th>
              <td className="border-r border-black px-2 font-normal text-[11.5px] leading-tight">
                {data.companyAddress || ''}
              </td>
              <th className="border-r border-black font-normal px-1">연락처</th>
              <td className="px-2 font-normal">{data.companyPhone || ''}</td>
            </tr>
            <tr className="h-10">
              <th className="border-r border-black font-normal px-1">현장실습생</th>
              <td colSpan={3} className="px-3 font-normal text-[12.5px]">
                {data.traineeText || ''}
              </td>
            </tr>
          </tbody>
        </table>

        {/* 1페이지 체크리스트 테이블 */}
        <table className="w-full border-collapse border border-black text-[11.5px] table-fixed">
          <colgroup>
            <col style={{ width: '11%' }} />
            <col style={{ width: '67%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '11%' }} />
          </colgroup>
          <thead>
            <tr className="border-b border-black h-8 text-center">
              <th className="border-r border-black font-normal">영역</th>
              <th className="border-r border-black font-normal">지도 내용</th>
              <th className="border-r border-black font-normal">예</th>
              <th className="font-normal">아니오</th>
            </tr>
          </thead>
          <tbody>
            {/* 1) 현장실습 협약 */}
            {agreementItems.map((item, idx) => {
              const ans = data.checklist[item.id] || 'none';
              return (
                <tr key={item.id} className="border-b border-black min-h-[28px]">
                  {idx === 0 && (
                    <th
                      rowSpan={agreementItems.length}
                      className="border-r border-black font-normal text-center align-middle leading-snug px-1"
                    >
                      현장실습<br />협약
                    </th>
                  )}
                  {item.isHeaderOnly ? (
                    <td colSpan={3} className="px-2 py-1.5 text-left leading-snug">
                      {item.label}
                    </td>
                  ) : (
                    <>
                      <td className="border-r border-black px-2 py-1.5 text-left leading-snug">
                        <div>{item.label}</div>
                        {item.subLabel && (
                          <div className="text-[10.5px] text-slate-800 pl-2 mt-0.5">
                            {item.subLabel}
                          </div>
                        )}
                      </td>
                      <td className="border-r border-black text-center align-middle text-[13px]">
                        {ans === 'yes' ? '○' : ''}
                      </td>
                      <td className="text-center align-middle text-[13px]">
                        {ans === 'no' ? '○' : ''}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}

            {/* 2) 현장실습생 */}
            {studentItems.map((item, idx) => {
              const ans = data.checklist[item.id] || 'none';
              return (
                <tr key={item.id} className="border-b border-black">
                  {idx === 0 && (
                    <th
                      rowSpan={studentItems.length}
                      className="border-r border-black font-normal text-center align-middle leading-snug px-1"
                    >
                      현장<br />실습생
                    </th>
                  )}
                  <td className="border-r border-black px-2 py-1.5 text-left leading-snug">
                    {item.label}
                  </td>
                  <td className="border-r border-black text-center align-middle text-[13px]">
                    {ans === 'yes' ? '○' : ''}
                  </td>
                  <td className="text-center align-middle text-[13px]">
                    {ans === 'no' ? '○' : ''}
                  </td>
                </tr>
              );
            })}

            {/* 3) 현장실습 운영 */}
            {operationItems.map((item, idx) => {
              const ans = data.checklist[item.id] || 'none';
              return (
                <tr key={item.id} className="border-b border-black">
                  {idx === 0 && (
                    <th
                      rowSpan={operationItems.length}
                      className="border-r border-black font-normal text-center align-middle leading-snug px-1"
                    >
                      현장실습<br />운영
                    </th>
                  )}
                  <td className="border-r border-black px-2 py-1.5 text-left leading-snug">
                    {item.label}
                  </td>
                  <td className="border-r border-black text-center align-middle text-[13px]">
                    {ans === 'yes' ? '○' : ''}
                  </td>
                  <td className="text-center align-middle text-[13px]">
                    {ans === 'no' ? '○' : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ================================================================= */}
      {/* PAGE 2: 현장실습 실태 + 면담내용 + 만족도 + 보고자/동행자 서명     */}
      {/* ================================================================= */}
      <div
        className={cn(
          'bg-white text-black font-serif print:font-serif mx-auto border border-slate-300 shadow-lg print:shadow-none print:border-none',
          'w-full max-w-[800px] p-6 sm:p-9 print:p-0 print:m-0 print:max-w-none print:w-full'
        )}
        style={{
          boxSizing: 'border-box',
          minHeight: '1040px',
          pageBreakInside: 'avoid',
        }}
      >
        {/* 상단 테이블: 실태 + 면담 + 만족도 */}
        <table className="w-full border-collapse border border-black text-[11.5px] table-fixed">
          <colgroup>
            <col style={{ width: '13%' }} />
            <col style={{ width: '19%' }} />
            <col style={{ width: '13.6%' }} />
            <col style={{ width: '13.6%' }} />
            <col style={{ width: '13.6%' }} />
            <col style={{ width: '13.6%' }} />
            <col style={{ width: '13.6%' }} />
          </colgroup>
          <tbody>
            {/* 현장실습 실태 */}
            <tr className="border-b border-black">
              <th className="border-r border-black font-normal text-center align-middle leading-snug px-1 py-3">
                현장실습<br />실태
              </th>
              <td colSpan={6} className="px-3 py-2.5 text-left leading-[1.7] text-[11.5px]">
                <div className="mb-1">* 현장실습생 대상 인터뷰 등을 통해 확인 및 점검</div>
                <div>
                  1. 현장실습 시간 1일 ({data.dailyHours || ' '})시간, 1주 ({data.weeklyHours || ' '})시간
                </div>
                <div>
                  2. 안전사고 발생 여부&nbsp;&nbsp;&nbsp;유 ({mark(data.safetyAccident === 'yes')})&nbsp;&nbsp;&nbsp;무 ({mark(data.safetyAccident === 'no')})
                </div>
                <div>
                  3. 위반사항:&nbsp;
                  {VIOLATION_OPTIONS.slice(0, 4).map((opt) => (
                    <span key={opt.id} className="mr-2.5 inline-block">
                      {opt.label} ({mark(data.violations.includes(opt.id))})
                    </span>
                  ))}
                  <div className="pl-[68px]">
                    {VIOLATION_OPTIONS.slice(4).map((opt) => (
                      <span key={opt.id} className="mr-2.5 inline-block">
                        {opt.label} ({mark(data.violations.includes(opt.id))})
                      </span>
                    ))}
                  </div>
                </div>
                <div className="pl-2">
                  - 조치:&nbsp;
                  {ACTION_OPTIONS.map((opt) => (
                    <span key={opt.id} className="mr-3 inline-block">
                      {opt.label} ({mark(data.actions.includes(opt.id))})
                    </span>
                  ))}
                </div>
                <div className="pl-2">
                  - 결과:&nbsp;
                  {RESULT_OPTIONS.map((opt) => (
                    <span key={opt.id} className="mr-3 inline-block">
                      {opt.label} ({mark(data.results.includes(opt.id))})
                    </span>
                  ))}
                </div>
              </td>
            </tr>

            {/* 섹션 헤더 */}
            <tr className="border-b border-black h-8">
              <td colSpan={7} className="px-3 text-left font-normal">
                ■ 학생 및 기업체 면담 내용
              </td>
            </tr>

            {/* 산업체 면담내용 */}
            <tr className="border-b border-black">
              <th className="border-r border-black font-normal text-center align-middle leading-snug px-1 py-4">
                산업체<br />면담내용
              </th>
              <td
                colSpan={6}
                className="px-3 py-3 text-left align-middle whitespace-pre-wrap leading-relaxed min-h-[64px]"
              >
                {data.companyInterview || ''}
              </td>
            </tr>

            {/* 학생 면담내용 및 전달사항 */}
            <tr className="border-b border-black">
              <th className="border-r border-black font-normal text-center align-middle leading-snug px-1 py-5">
                학생<br />면담내용<br />및<br />전달사항
              </th>
              <td
                colSpan={6}
                className="px-3 py-3 text-left align-middle whitespace-pre-wrap leading-relaxed min-h-[110px]"
              >
                {data.studentInterview || ''}
              </td>
            </tr>

            {/* 종합의견(애로사항) */}
            <tr className="border-b border-black">
              <th className="border-r border-black font-normal text-center align-middle leading-snug px-1 py-5">
                종합의견<br />(애로사항)
              </th>
              <td
                colSpan={6}
                className="px-3 py-3 text-left align-middle whitespace-pre-wrap leading-relaxed min-h-[100px]"
              >
                {data.overallOpinion || ''}
              </td>
            </tr>

            {/* 학생 만족도 */}
            <tr className="border-b border-black h-8 text-center">
              <th
                rowSpan={2}
                className="border-r border-black font-normal leading-snug px-1 py-2"
              >
                학생<br />만족도
              </th>
              <td rowSpan={2} className="border-r border-black px-2 align-middle">
                참여 학생의 기업 만족도
              </td>
              <td className="border-r border-b border-black">매우 만족</td>
              <td className="border-r border-b border-black">만족</td>
              <td className="border-r border-b border-black">보통</td>
              <td className="border-r border-b border-black">불만족</td>
              <td className="border-b border-black">매우 불만족</td>
            </tr>
            <tr className="border-b border-black h-9 text-center">
              {[5, 4, 3, 2, 1].map((score, idx) => {
                const isSelected = data.satisfaction === score;
                return (
                  <td
                    key={score}
                    className={cn(
                      idx < 4 ? 'border-r border-black' : '',
                      'align-middle'
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex items-center justify-center w-6 h-6 text-[12px]',
                        isSelected && 'border-[1.5px] border-black rounded-full font-bold'
                      )}
                    >
                      {score}
                    </span>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>

        {/* 보고자 / 동행자 서명 테이블 (위 테이블과 테두리 연결) */}
        <table className="w-full border-collapse border-x border-b border-black text-[12px] text-center table-fixed">
          <colgroup>
            <col style={{ width: '13%' }} />
            <col style={{ width: '25%' }} />
            <col style={{ width: '18%' }} />
            <col style={{ width: '22%' }} />
            <col style={{ width: '22%' }} />
          </colgroup>
          <tbody>
            <tr className="border-b border-black h-8">
              <th className="border-r border-black font-normal">구분</th>
              <th className="border-r border-black font-normal">소속(부서명)</th>
              <th className="border-r border-black font-normal">직위</th>
              <th className="border-r border-black font-normal">성명</th>
              <th className="font-normal">서명</th>
            </tr>
            <tr className="border-b border-black h-14">
              <th className="border-r border-black font-normal">보고자</th>
              <td className="border-r border-black px-2 leading-snug whitespace-pre-wrap">
                {data.reporterAffiliation || ''}
              </td>
              <td className="border-r border-black px-2">{data.reporterPosition || ''}</td>
              <td className="border-r border-black px-2">{data.reporterName || ''}</td>
              <td />
            </tr>
            <tr className="h-14">
              <th className="border-r border-black font-normal">동행자</th>
              <td className="border-r border-black px-2 leading-snug whitespace-pre-wrap">
                {data.companionAffiliation || ''}
              </td>
              <td className="border-r border-black px-2">{data.companionPosition || ''}</td>
              <td className="border-r border-black px-2">{data.companionName || ''}</td>
              <td />
            </tr>
          </tbody>
        </table>

        {/* 하단 보고 문구 및 날짜/서명 */}
        <div className="pt-10 pb-6 text-center space-y-8 text-[13px]">
          <p>상기와 같이 순회지도 결과를 보고합니다.</p>
          <p className="tracking-wider">{data.reportDateText || ''}</p>
          <div className="flex items-center justify-center gap-6 pt-2 text-[13.5px]">
            <span>직위: {data.reporterPosition || '교사'}</span>
            <span>성명: {data.reporterName || ''}</span>
            <span>(인)</span>
          </div>
        </div>
      </div>
    </div>
  );
}
