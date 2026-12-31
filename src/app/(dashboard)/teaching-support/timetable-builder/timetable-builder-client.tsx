'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import {
  AlertTriangle,
  Building2,
  CalendarCog,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Layers,
  Users,
} from 'lucide-react';
import { StudioBootstrapData } from '@/lib/timetable-builder/types';
import {
  CurriculumUploadModal,
  RoomManagerModal,
  TeacherPoolModal,
  TermAndDeptModal,
} from './components/phase1-setup-modals';
import {
  ExceptionDocModal,
  ExceptionDraftSeed,
} from './components/exception-doc-modal';
import { FixedPlacementStudio } from './components/fixed-placement-studio';
import { GeneralInlineTable } from './components/general-inline-table';
import { updateDepartmentSubmissionAction } from './phase2-actions';

export function TimetableBuilderClient({
  initialData,
  isAdmin,
  currentUserProfileId,
  currentUserName,
}: {
  initialData: StudioBootstrapData;
  isAdmin: boolean;
  currentUserProfileId: string;
  currentUserName: string;
}) {
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [curriculumModalOpen, setCurriculumModalOpen] = useState(false);
  const [exceptionModalOpen, setExceptionModalOpen] = useState(false);
  const [exceptionSeed, setExceptionSeed] = useState<ExceptionDraftSeed | null>(null);

  const [data, setData] = useState<StudioBootstrapData>(initialData);
  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  const {
    term,
    terms,
    departments,
    rooms,
    teachers,
    classes,
    curriculumItems,
    assignments,
    slots,
    exceptionDocs,
    profiles,
    dbMissing,
  } = data;

  const assignedDept = useMemo(
    () =>
      !isAdmin
        ? departments.find(
            (d) =>
              d.head_teacher_profile_id === currentUserProfileId ||
              (currentUserName.trim() !== '' &&
                d.head_teacher_name.trim() === currentUserName.trim())
          ) || null
        : null,
    [isAdmin, departments, currentUserProfileId, currentUserName]
  );

  const stats = useMemo(() => {
    const totalRequired = assignments.reduce((acc, a) => acc + a.weekly_slots, 0);
    const totalPlaced = slots.length;
    const progressPct = totalRequired > 0 ? Math.min(100, Math.round((totalPlaced / totalRequired) * 100)) : 0;
    const unlinkedTeachers = teachers.filter((t) => t.match_status !== 'linked').length;
    const pendingExceptions = exceptionDocs.filter((d) => d.status === 'submitted').length;
    const submittedDepts = departments.filter((d) => d.submission_status !== 'draft').length;
    return {
      totalRequired,
      totalPlaced,
      progressPct,
      unlinkedTeachers,
      pendingExceptions,
      submittedDepts,
    };
  }, [assignments, slots, teachers, exceptionDocs, departments]);

  if (dbMissing) {
    if (!isAdmin && term && !assignedDept) {
    return (
      <div className="bg-white border rounded-xl p-10 text-center space-y-3">
        <Users className="w-10 h-10 text-slate-400 mx-auto" />
        <div className="font-bold text-lg text-slate-800">
          교과부장(시간표 작성자) 지정이 필요합니다
        </div>
        <p className="text-sm text-slate-500">
          현재 계정에는 지정된 학과/교과가 없습니다. 수업계(관리자)가 교과부장으로 지정하면 전용 시간표 작성 화면이 자동으로 열립니다.
        </p>
      </div>
    );
  }

  // 교과부장 전용 단순화 화면
  if (!isAdmin && term && assignedDept) {
    const deptAssignments = assignments.filter((a) => a.department_name === assignedDept.name);
    const deptRequired = deptAssignments.reduce((acc, a) => acc + a.weekly_slots, 0);
    const deptPlaced = slots.filter((s) => s.department_name === assignedDept.name).length;
    const deptPct = deptRequired > 0 ? Math.min(100, Math.round((deptPlaced / deptRequired) * 100)) : 0;

    return (
      <div className="space-y-4">
        <div className="bg-white border rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900">
                {assignedDept.name} 시간표 작성
              </h1>
              <Badge className="bg-blue-600">{term.title}</Badge>
              <Badge variant="outline">
                {assignedDept.category === 'general' ? '보통교과 전용' : '사전 고정 전용'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              진행률 {deptPct}% ({deptPlaced}/{deptRequired}h) · 본인 학과/교과에 필요한 기능만 표시됩니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {assignedDept.category !== 'general' && (
              <>
                <Button variant="outline" size="sm" onClick={() => setRoomModalOpen(true)}>
                  <Building2 className="w-4 h-4 mr-1.5" />실습실 마스터
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setExceptionSeed(null);
                    setExceptionModalOpen(true);
                  }}
                >
                  <FileText className="w-4 h-4 mr-1.5" />연강사유서
                </Button>
              </>
            )}
            {assignedDept.category === 'general' && assignedDept.submission_status === 'draft' && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => updateDepartmentSubmissionAction(assignedDept.id, 'submitted')}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />작성 완료(제출)
              </Button>
            )}
          </div>
        </div>

        {assignedDept.category === 'general' ? (
          <GeneralInlineTable
            termId={term.id}
            departments={departments}
            teachers={teachers}
            classes={classes}
            curriculumItems={curriculumItems}
            assignments={assignments}
            lockedDepartmentName={assignedDept.name}
          />
        ) : (
          <FixedPlacementStudio
            term={term}
            departments={departments}
            rooms={rooms}
            teachers={teachers}
            curriculumItems={curriculumItems}
            assignments={assignments}
            slots={slots}
            isAdmin={false}
            lockedDepartmentName={assignedDept.name}
            onSlotsChange={(next) => setData((p) => ({ ...p, slots: next }))}
            onOpenExceptionModal={(seed) => {
              setExceptionSeed(seed);
              setExceptionModalOpen(true);
            }}
          />
        )}

        <RoomManagerModal
          open={roomModalOpen}
          onOpenChange={setRoomModalOpen}
          termId={term.id}
          departments={departments}
          rooms={rooms}
          lockedDepartmentId={assignedDept.id}
          onRoomsChange={(next) => setData((p) => ({ ...p, rooms: next }))}
        />
        <ExceptionDocModal
          open={exceptionModalOpen}
          onOpenChange={setExceptionModalOpen}
          seed={exceptionSeed}
          existingDocs={exceptionDocs.filter((d) => d.department_name === assignedDept.name)}
          isAdmin={false}
        />
      </div>
    );
  }

  return (
      <div className="bg-amber-50 border border-amber-300 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-amber-900 font-bold text-lg">
          <AlertTriangle className="w-5 h-5" />
          시간표 작성 시스템 데이터베이스 테이블 생성이 필요합니다
        </div>
        <p className="text-sm text-amber-800">
          Supabase SQL Editor에서{' '}
          <code className="px-1.5 py-0.5 bg-amber-100 rounded font-mono text-xs">
            supabase/migrations/create_timetable_builder_tables.sql
          </code>{' '}
          마이그레이션을 실행한 뒤 페이지를 새로고침해 주세요.
        </p>
      </div>
    );
  }

  if (!isAdmin && term && !assignedDept) {
    return (
      <div className="bg-white border rounded-xl p-10 text-center space-y-3">
        <Users className="w-10 h-10 text-slate-400 mx-auto" />
        <div className="font-bold text-lg text-slate-800">
          교과부장(시간표 작성자) 지정이 필요합니다
        </div>
        <p className="text-sm text-slate-500">
          현재 계정에는 지정된 학과/교과가 없습니다. 수업계(관리자)가 교과부장으로 지정하면 전용 시간표 작성 화면이 자동으로 열립니다.
        </p>
      </div>
    );
  }

  // 교과부장 전용 단순화 화면
  if (!isAdmin && term && assignedDept) {
    const deptAssignments = assignments.filter((a) => a.department_name === assignedDept.name);
    const deptRequired = deptAssignments.reduce((acc, a) => acc + a.weekly_slots, 0);
    const deptPlaced = slots.filter((s) => s.department_name === assignedDept.name).length;
    const deptPct = deptRequired > 0 ? Math.min(100, Math.round((deptPlaced / deptRequired) * 100)) : 0;

    return (
      <div className="space-y-4">
        <div className="bg-white border rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900">
                {assignedDept.name} 시간표 작성
              </h1>
              <Badge className="bg-blue-600">{term.title}</Badge>
              <Badge variant="outline">
                {assignedDept.category === 'general' ? '보통교과 전용' : '사전 고정 전용'}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              진행률 {deptPct}% ({deptPlaced}/{deptRequired}h) · 본인 학과/교과에 필요한 기능만 표시됩니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {assignedDept.category !== 'general' && (
              <>
                <Button variant="outline" size="sm" onClick={() => setRoomModalOpen(true)}>
                  <Building2 className="w-4 h-4 mr-1.5" />실습실 마스터
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setExceptionSeed(null);
                    setExceptionModalOpen(true);
                  }}
                >
                  <FileText className="w-4 h-4 mr-1.5" />연강사유서
                </Button>
              </>
            )}
            {assignedDept.category === 'general' && assignedDept.submission_status === 'draft' && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => updateDepartmentSubmissionAction(assignedDept.id, 'submitted')}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />작성 완료(제출)
              </Button>
            )}
          </div>
        </div>

        {assignedDept.category === 'general' ? (
          <GeneralInlineTable
            termId={term.id}
            departments={departments}
            teachers={teachers}
            classes={classes}
            curriculumItems={curriculumItems}
            assignments={assignments}
            lockedDepartmentName={assignedDept.name}
          />
        ) : (
          <FixedPlacementStudio
            term={term}
            departments={departments}
            rooms={rooms}
            teachers={teachers}
            curriculumItems={curriculumItems}
            assignments={assignments}
            slots={slots}
            isAdmin={false}
            lockedDepartmentName={assignedDept.name}
            onSlotsChange={(next) => setData((p) => ({ ...p, slots: next }))}
            onOpenExceptionModal={(seed) => {
              setExceptionSeed(seed);
              setExceptionModalOpen(true);
            }}
          />
        )}

        <RoomManagerModal
          open={roomModalOpen}
          onOpenChange={setRoomModalOpen}
          termId={term.id}
          departments={departments}
          rooms={rooms}
          lockedDepartmentId={assignedDept.id}
          onRoomsChange={(next) => setData((p) => ({ ...p, rooms: next }))}
        />
        <ExceptionDocModal
          open={exceptionModalOpen}
          onOpenChange={setExceptionModalOpen}
          seed={exceptionSeed}
          existingDocs={exceptionDocs.filter((d) => d.department_name === assignedDept.name)}
          isAdmin={false}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 상단 헤더 & 1-2-3-4 워크플로우 스텝 바 */}
      <div className="bg-white border rounded-xl p-4 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900">
                시간표 작성 스튜디오
              </h1>
              {term ? (
                <Badge className="bg-blue-600">{term.title}</Badge>
              ) : (
                <Badge variant="outline">학기 미생성</Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              표준 교육과정 업로드 · 온라인 시수배정 · 전공/체육 사전 고정 · 실시간 충돌 감지
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setTermModalOpen(true)}>
              <CalendarCog className="w-4 h-4 mr-1.5" />학기·학과연락처
            </Button>
            {term && (
              <>
                <Button variant="outline" size="sm" onClick={() => setRoomModalOpen(true)}>
                  <Building2 className="w-4 h-4 mr-1.5" />실습실 ({rooms.length})
                </Button>
                <Button variant="outline" size="sm" onClick={() => setTeacherModalOpen(true)}>
                  <Users className="w-4 h-4 mr-1.5" />교사 풀 ({teachers.length})
                </Button>
                <Button variant="outline" size="sm" onClick={() => setCurriculumModalOpen(true)}>
                  <FileSpreadsheet className="w-4 h-4 mr-1.5" />교육과정 ({curriculumItems.length})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setExceptionSeed(null);
                    setExceptionModalOpen(true);
                  }}
                >
                  <FileText className="w-4 h-4 mr-1.5" />연강사유서 ({exceptionDocs.length})
                </Button>
              </>
            )}
          </div>
        </div>

        {/* 1-2-3-4 스텝 바 */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
            <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-[11px]">
              1
            </span>
            <div>
              <div className="font-bold text-blue-950">기초·양식 설정</div>
              <div className="text-[11px] text-blue-700">
                교사 {teachers.length}명 · 과목 {curriculumItems.length}건
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 px-3 py-2">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-[11px]">
              2
            </span>
            <div>
              <div className="font-bold text-emerald-950">시수배정·사전고정</div>
              <div className="text-[11px] text-emerald-700">
                배치 진행률 {stats.progressPct}% ({stats.totalPlaced}/{stats.totalRequired}h)
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border bg-slate-50 px-3 py-2 opacity-70">
            <span className="w-5 h-5 rounded-full bg-slate-400 text-white font-bold flex items-center justify-center text-[11px]">
              3
            </span>
            <div>
              <div className="font-semibold text-slate-700">제약·자동편성</div>
              <div className="text-[11px] text-slate-500">2차 확장 예정</div>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border bg-slate-50 px-3 py-2 opacity-70">
            <span className="w-5 h-5 rounded-full bg-slate-400 text-white font-bold flex items-center justify-center text-[11px]">
              4
            </span>
            <div>
              <div className="font-semibold text-slate-700">예비·최종확정</div>
              <div className="text-[11px] text-slate-500">2차 확장 예정</div>
            </div>
          </div>
        </div>

        {/* 한눈에 보는 알림 배지 & 고려사항 요약 */}
        {term && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {stats.pendingExceptions > 0 && (
              <button
                type="button"
                onClick={() => {
                  setExceptionSeed(null);
                  setExceptionModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold hover:bg-amber-200 transition"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                연강 예외 승인 대기 {stats.pendingExceptions}건
              </button>
            )}
            {stats.unlinkedTeachers > 0 && (
              <button
                type="button"
                onClick={() => setTeacherModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-100 text-sky-900 text-xs font-semibold hover:bg-sky-200 transition"
              >
                <Users className="w-3.5 h-3.5" />
                미연결/가배정 교사 {stats.unlinkedTeachers}명
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              제출 완료 학과: {stats.submittedDepts} / {departments.length}
            </span>
          </div>
        )}
      </div>

      {/* 학기 미생성 시 안내 */}
      {!term ? (
        <div className="bg-white border rounded-xl p-10 text-center space-y-3">
          <Layers className="w-10 h-10 text-blue-600 mx-auto" />
          <div className="font-bold text-lg text-slate-800">
            아직 생성된 시간표 학기가 없습니다
          </div>
          <p className="text-sm text-slate-500">
            상단의 [학기·학과연락처] 버튼을 눌러 새 학기 작업 공간을 생성해 주세요.
          </p>
          {isAdmin && (
            <Button onClick={() => setTermModalOpen(true)}>새 학기 시작하기</Button>
          )}
        </div>
      ) : (
        <>
          {/* 세부 설정 & 전교 학과 현황 아코디언 (접기/펼치기) */}
          <Accordion type="single" collapsible className="bg-white border rounded-xl px-4">
            <AccordionItem value="overview" className="border-b-0">
              <AccordionTrigger className="text-sm font-semibold text-slate-800 py-3">
                학과별 진행 현황 · 고정 시간표 · 기준 시수 한눈에 보기 (세부 설정 열기)
              </AccordionTrigger>
              <AccordionContent className="space-y-3 pb-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="border rounded-lg p-3 bg-slate-50">
                    <div className="font-bold text-slate-700 mb-1">고정 시간표 블록</div>
                    {term.fixed_blocks.map((fb) => (
                      <div key={fb.id} className="text-slate-600">
                        • {fb.day}요일 {fb.period ? `${fb.period}교시` : `${fb.periods?.join(',')}교시`} :{' '}
                        <strong>{fb.label}</strong> ({fb.grades.join(',')}학년)
                      </div>
                    ))}
                  </div>
                  <div className="border rounded-lg p-3 bg-slate-50">
                    <div className="font-bold text-slate-700 mb-1">보직·기준 시수</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-600">
                      {Object.entries(term.role_credits).map(([k, v]) => (
                        <span key={k}>
                          {k}: <strong>{v}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="border rounded-lg p-3 bg-slate-50">
                    <div className="font-bold text-slate-700 mb-1">학과/교과 제출 현황</div>
                    <div className="flex flex-wrap gap-1.5">
                      {departments.map((d) => (
                        <Badge
                          key={d.id}
                          variant={d.submission_status === 'draft' ? 'outline' : 'default'}
                          className="text-[11px]"
                        >
                          {d.name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          {/* Phase 2 메인 작업 영역: 전공/체육 사전고정 vs 보통교과 인라인 배정 */}
          <Tabs defaultValue="fixed" className="w-full">
            <TabsList className="grid w-full max-w-md grid-cols-2">
              <TabsTrigger value="fixed">전공 · 체육 사전 고정 보드</TabsTrigger>
              <TabsTrigger value="general">보통교과 시수 배정 (비고정)</TabsTrigger>
            </TabsList>

            <TabsContent value="fixed" className="mt-3">
              <FixedPlacementStudio
                term={term}
                departments={departments}
                rooms={rooms}
                teachers={teachers}
                curriculumItems={curriculumItems}
                assignments={assignments}
                slots={slots}
                isAdmin={isAdmin}
                onSlotsChange={(next) => setData((p) => ({ ...p, slots: next }))}
                onOpenExceptionModal={(seed) => {
                  setExceptionSeed(seed);
                  setExceptionModalOpen(true);
                }}
              />
            </TabsContent>

            <TabsContent value="general" className="mt-3">
              <GeneralInlineTable
                termId={term.id}
                departments={departments}
                teachers={teachers}
                classes={classes}
                curriculumItems={curriculumItems}
                assignments={assignments}
              />
            </TabsContent>
          </Tabs>
        </>
      )}

      {/* Phase 1 & 예외 서류 모달들 */}
      <TermAndDeptModal
        open={termModalOpen}
        onOpenChange={setTermModalOpen}
        term={term}
        departments={departments}
        isAdmin={isAdmin}
        onDepartmentsChange={(next) => setData((p) => ({ ...p, departments: next }))}
      />
      {term && (
        <>
          <RoomManagerModal
            open={roomModalOpen}
            onOpenChange={setRoomModalOpen}
            termId={term.id}
            departments={departments}
            rooms={rooms}
            onRoomsChange={(next) => setData((p) => ({ ...p, rooms: next }))}
          />
          <TeacherPoolModal
            open={teacherModalOpen}
            onOpenChange={setTeacherModalOpen}
            termId={term.id}
            terms={terms}
            teachers={teachers}
            profiles={profiles}
            isAdmin={isAdmin}
            onTeachersChange={(next) => setData((p) => ({ ...p, teachers: next }))}
          />
          <CurriculumUploadModal
            open={curriculumModalOpen}
            onOpenChange={setCurriculumModalOpen}
            termId={term.id}
            isAdmin={isAdmin}
          />
          <ExceptionDocModal
            open={exceptionModalOpen}
            onOpenChange={setExceptionModalOpen}
            seed={exceptionSeed}
            existingDocs={exceptionDocs}
            isAdmin={isAdmin}
          />
        </>
      )}
    </div>
  );
}
