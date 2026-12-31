'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { StudioBootstrapData } from '@/lib/timetable-builder/types';
import {
  createInitialMockData,
  MOCK_ROLE_PRESETS,
  MockRoleKey,
} from './mock-data';
import { V2AdminView } from './v2-admin-view';
import { V2GeneralBoard } from './v2-general-board';
import { V2RoomModal } from './v2-room-modal';
import { V2SpecializedStudio } from './v2-specialized-studio';

const STORAGE_KEY = 'timetable_v2_mock_state_v8';

export function V2StudioClient() {
  const { toast } = useToast();
  const [roleKey, setRoleKey] = useState<MockRoleKey>('electric_head');
  const [data, setData] = useState<StudioBootstrapData>(() => createInitialMockData());
  const [hydrated, setHydrated] = useState(false);

  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [selectedHeadDeptId, setSelectedHeadDeptId] = useState<string>('');

  // localStorage 복원
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StudioBootstrapData;
        if (parsed?.term && Array.isArray(parsed.departments)) {
          setData(parsed);
        }
      }
    } catch {
      // ignore
    } finally {
      setHydrated(true);
    }
  }, []);

  // localStorage 자동 저장
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore
    }
  }, [data, hydrated]);

  const currentPreset = useMemo(
    () => MOCK_ROLE_PRESETS.find((r) => r.key === roleKey) || MOCK_ROLE_PRESETS[0],
    [roleKey]
  );

  // 이름 기반 담당 학과/교과 자동 매칭 (겸임 포함)
  const matchedDepartments = useMemo(() => {
    if (currentPreset.isAdmin) return [];
    return data.departments.filter(
      (d) => d.head_teacher_name.trim() === currentPreset.userName.trim()
    );
  }, [data.departments, currentPreset]);

  const activeHeadDept = useMemo(() => {
    if (matchedDepartments.length === 0) return null;
    return (
      matchedDepartments.find((d) => d.id === selectedHeadDeptId) || matchedDepartments[0]
    );
  }, [matchedDepartments, selectedHeadDeptId]);

  const handleResetMock = () => {
    const fresh = createInitialMockData();
    setData(fresh);
    localStorage.removeItem(STORAGE_KEY);
    toast({ title: '초기 목업 데이터로 초기화되었습니다.' });
  };

  const toggleDeptSubmit = (deptId: string) => {
    setData((prev) => ({
      ...prev,
      departments: prev.departments.map((d) =>
        d.id === deptId
          ? { ...d, submission_status: d.submission_status === 'submitted' ? 'draft' : 'submitted' }
          : d
      ),
    }));
  };

  if (!data.term) return null;

  return (
    <div className="p-4 md:p-6 max-w-[1600px] mx-auto space-y-4">
      {/* 목업 전용 역할 체험 스위처 */}
      <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-xl p-3.5 shadow-md space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span className="font-bold text-sm">
              시간표 작성 스튜디오 v2.0 목업 샌드박스 (DB 미연결 · 브라우저 자동저장)
            </span>
            <Badge className="bg-amber-400 text-slate-950 text-[10px]">테스트 전용</Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-7 text-xs"
              onClick={handleResetMock}
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1" />초기 데이터로 리셋
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs bg-white/10 border-white/20 text-white hover:bg-white/20" asChild>
              <Link href="/teaching-support/timetable-builder">기존 운영 페이지로</Link>
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-300 mr-1">역할 전환 체험:</span>
          {MOCK_ROLE_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => {
                setRoleKey(preset.key);
                setSelectedHeadDeptId('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                roleKey === preset.key
                  ? 'bg-white text-slate-900 border-white shadow-sm'
                  : 'bg-white/10 text-slate-200 border-white/15 hover:bg-white/20'
              }`}
              title={preset.desc}
            >
              {preset.label}
              <span className="ml-1 opacity-70 text-[10px]">({preset.userName})</span>
            </button>
          ))}
        </div>
      </div>

      {/* 역할별 화면 분기 */}
      {currentPreset.isAdmin ? (
        <V2AdminView
          data={data}
          onUpdateData={setData}
          onOpenRoomModal={() => setRoomModalOpen(true)}
        />
      ) : matchedDepartments.length === 0 ? (
        <div className="border rounded-xl bg-white p-10 text-center space-y-3 shadow-sm">
          <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">접근 권한이 없습니다 (일반 교사 차단 확인)</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            현재 로그인된 사용자(<b>{currentPreset.userName}</b>)는 수업계 또는 지정된 교과부장이 아니므로,
            작성 중인 시간표 스튜디오를 열람할 수 없습니다. 실제 운영 환경에서는 대시보드로 자동 리다이렉트됩니다.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* 2개 이상 겸임 시 전환 탭 */}
          {matchedDepartments.length > 1 && (
            <div className="flex items-center gap-2 bg-white border rounded-xl px-3 py-2">
              <span className="text-xs font-bold text-slate-600">겸임 담당 교과 전환:</span>
              {matchedDepartments.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedHeadDeptId(d.id)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    activeHeadDept?.id === d.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {d.name}
                </button>
              ))}
            </div>
          )}

          {activeHeadDept?.category === 'general' ? (
            <V2GeneralBoard
              term={data.term}
              department={activeHeadDept}
              curriculumItems={data.curriculumItems}
              assignments={data.assignments}
              teachers={data.teachers}
              isAdmin={false}
              onAssignmentsChange={(next) => setData((p) => ({ ...p, assignments: next }))}
              onTeachersChange={(next) => setData((p) => ({ ...p, teachers: next }))}
              onToggleSubmit={toggleDeptSubmit}
            />
          ) : activeHeadDept ? (
            <V2SpecializedStudio
              term={data.term}
              department={activeHeadDept}
              allDepartments={data.departments}
              rooms={data.rooms}
              teachers={data.teachers}
              classes={data.classes}
              curriculumItems={data.curriculumItems}
              assignments={data.assignments}
              slots={data.slots}
              isAdmin={false}
              onAssignmentsChange={(next) => setData((p) => ({ ...p, assignments: next }))}
              onSlotsChange={(next) => setData((p) => ({ ...p, slots: next }))}
              onTeachersChange={(next) => setData((p) => ({ ...p, teachers: next }))}
              onOpenRoomModal={() => setRoomModalOpen(true)}
              onToggleSubmit={toggleDeptSubmit}
              onAddExceptionDoc={(doc) =>
                setData((p) => ({ ...p, exceptionDocs: [...p.exceptionDocs, doc] }))
              }
            />
          ) : null}
        </div>
      )}

      {/* 공용 실습실 마스터 모달 */}
      <V2RoomModal
        open={roomModalOpen}
        onOpenChange={setRoomModalOpen}
        termId={data.term.id}
        departments={data.departments}
        rooms={data.rooms}
        slots={data.slots}
        lockedDepartmentId={!currentPreset.isAdmin && activeHeadDept ? activeHeadDept.id : undefined}
        onRoomsChange={(next) => setData((p) => ({ ...p, rooms: next }))}
      />
    </div>
  );
}
