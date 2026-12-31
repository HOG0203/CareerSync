'use client';

import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Plus, Trash2, Check } from 'lucide-react';
import {
  TbAssignment,
  TbClass,
  TbCurriculumItem,
  TbDepartment,
  TbTeacher,
} from '@/lib/timetable-builder/types';
import { deleteAssignmentAction, saveAssignmentAction } from '../phase2-actions';

export function GeneralInlineTable({
  termId,
  departments,
  teachers,
  classes,
  curriculumItems,
  assignments,
  lockedDepartmentName,
}: {
  termId: string;
  departments: TbDepartment[];
  teachers: TbTeacher[];
  classes: TbClass[];
  curriculumItems: TbCurriculumItem[];
  assignments: TbAssignment[];
  lockedDepartmentName?: string;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const generalDepts = useMemo(
    () => departments.filter((d) => d.category === 'general'),
    [departments]
  );

  const [selectedDeptState, setSelectedDeptName] = useState<string>(
    lockedDepartmentName || generalDepts[0]?.name || '국어'
  );
  const activeDeptName = lockedDepartmentName || selectedDeptState;

  // 선택된 보통교과 항목(체육교과 제외) 필터링
  const generalCurriculum = useMemo(
    () =>
      curriculumItems.filter(
        (c) =>
          c.subject_category === '보통' &&
          !c.department_name.includes('체육') &&
          !c.subject_name.includes('체육') &&
          (c.department_name === activeDeptName ||
            c.subject_name.includes(activeDeptName) ||
            c.department_name === '보통교과')
      ),
    [curriculumItems, activeDeptName]
  );

  const generalAssignments = useMemo(
    () =>
      assignments.filter(
        (a) =>
          a.department_name === activeDeptName ||
          (activeDeptName === '보통교과' && a.lesson_type === '이론')
      ),
    [assignments, activeDeptName]
  );

  // 빠른 인라인 추가 행 상태
  const [teacherId, setTeacherId] = useState<string>(teachers[0]?.id || '');
  const [subjectName, setSubjectName] = useState('');
  const [classCode, setClassCode] = useState<string>(classes[0]?.class_code || '');
  const [hours, setHours] = useState<number>(3);
  const [notes, setNotes] = useState('');

  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);

  // 교육과정 대비 미배정 시수 요약
  const curriculumProgress = useMemo(() => {
    return generalCurriculum.map((c) => {
      const targetList = c.target_classes.length > 0 ? c.target_classes : [];
      const assignedTotal = assignments
        .filter((a) => a.subject_name === c.subject_name)
        .reduce((acc, a) => acc + Number(a.weekly_hours), 0);
      const requiredTotal = Number(c.weekly_hours) * Math.max(1, targetList.length);
      return {
        item: c,
        assignedTotal,
        requiredTotal,
      };
    });
  }, [generalCurriculum, assignments]);

  const handleAddRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherId || !subjectName.trim() || !classCode) {
      toast({ title: '교사, 과목명, 학반을 모두 선택하세요.', variant: 'destructive' });
      return;
    }
    setBusy(true);
    const matchedCurr = generalCurriculum.find((c) => c.subject_name === subjectName.trim());
    const res = await saveAssignmentAction({
      termId,
      curriculumItemId: matchedCurr?.id || null,
      departmentName: activeDeptName,
      classCode,
      teacherId,
      subjectName: subjectName.trim(),
      shortName: matchedCurr?.short_name || subjectName.trim().slice(0, 2),
      lessonType: matchedCurr?.lesson_type || '이론',
      weeklyHours: hours,
      weeklySlots: Math.round(hours),
      notes,
    });
    setBusy(false);
    if (res.success) {
      toast({ title: '보통교과 시수가 배정되었습니다.' });
      setNotes('');
    } else {
      toast({ title: '저장 실패', description: res.error, variant: 'destructive' });
    }
  };

  const handleDelete = async (id: string) => {
    const res = await deleteAssignmentAction(id);
    if (!res.success) {
      toast({ title: '삭제 실패', description: res.error, variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4">
      {/* 보통교과 선택 바 (관리자용) / 고정 배지 (교과부장용) */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border rounded-lg p-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">보통교과 구분:</span>
          {lockedDepartmentName ? (
            <Badge className="bg-blue-600">{lockedDepartmentName}</Badge>
          ) : (
            <Select value={activeDeptName} onValueChange={setSelectedDeptName}>
              <SelectTrigger className="w-44 font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {generalDepts.map((d) => (
                  <SelectItem key={d.id} value={d.name}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <span className="text-xs text-slate-500">
          필수 공통과목: 국어 · 수학 · 영어 · 통합사회 · 통합과학 · 한국사 (추가 교과는 학기·학과설정에서 등록)
        </span>
      </div>

      {/* 교육과정 대비 배정 현황 요약 바 */}
      {curriculumProgress.length > 0 && (
        <div className="bg-white border rounded-lg p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-700">
            보통교과 교육과정 시수 배정 현황 (클릭 시 아래 입력창에 과목명 자동 채움)
          </div>
          <div className="flex flex-wrap gap-2">
            {curriculumProgress.map(({ item, assignedTotal, requiredTotal }) => {
              const done = assignedTotal >= requiredTotal;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSubjectName(item.subject_name);
                    setHours(Number(item.weekly_hours));
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition ${
                    done
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  {done && <Check className="w-3 h-3" />}
                  <span className="font-medium">
                    {item.grade}학년 {item.subject_name}
                  </span>
                  <span className="font-mono text-[11px]">
                    ({assignedTotal}/{requiredTotal}h)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 엑셀형 인라인 입력 폼 */}
      <form
        onSubmit={handleAddRow}
        className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end bg-slate-50 p-3 rounded-lg border"
      >
        <div>
          <label className="text-xs text-slate-600 block mb-1">담당교사</label>
          <Select value={teacherId} onValueChange={setTeacherId}>
            <SelectTrigger className="bg-white">
              <SelectValue placeholder="교사 선택" />
            </SelectTrigger>
            <SelectContent>
              {teachers.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} ({t.affiliation || '소속미정'})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="text-xs text-slate-600 block mb-1">과목명</label>
          <Input
            className="bg-white"
            placeholder="예: 공통국어1"
            value={subjectName}
            onChange={(e) => setSubjectName(e.target.value)}
          />
        </div>

        <div>
          <label className="text-xs text-slate-600 block mb-1">대상 학반</label>
          <Select value={classCode} onValueChange={setClassCode}>
            <SelectTrigger className="bg-white">
              <SelectValue placeholder="학반 선택" />
            </SelectTrigger>
            <SelectContent>
              {classes.map((c) => (
                <SelectItem key={c.id} value={c.class_code}>
                  {c.class_code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="text-xs text-slate-600 block mb-1">주당 시수</label>
          <Input
            type="number"
            step="0.5"
            min="0.5"
            max="12"
            className="bg-white"
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          />
        </div>

        <div>
          <label className="text-xs text-slate-600 block mb-1">비고 (담임/동아리 등)</label>
          <Input
            className="bg-white"
            placeholder="예: 1-1 담임"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <Button type="submit" disabled={busy}>
          <Plus className="w-4 h-4 mr-1" />행 추가
        </Button>
      </form>

      {/* 인라인 테이블 목록 */}
      <div className="bg-white border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-slate-700 text-xs">
            <tr>
              <th className="py-2 px-3 text-left">교사</th>
              <th className="py-2 px-3 text-left">소속</th>
              <th className="py-2 px-3 text-left">과목명</th>
              <th className="py-2 px-3 text-center">대상 학반</th>
              <th className="py-2 px-3 text-center">시수</th>
              <th className="py-2 px-3 text-left">비고</th>
              <th className="py-2 px-3 text-center">삭제</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {generalAssignments.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400">
                  배정된 보통교과 시수가 없습니다. 위 입력창에서 빠르게 추가해 주세요.
                </td>
              </tr>
            ) : (
              generalAssignments.map((a) => {
                const t = teacherMap.get(a.teacher_id);
                return (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-medium">{t?.name || '미지정'}</td>
                    <td className="py-2 px-3 text-xs text-slate-500">{t?.affiliation || '-'}</td>
                    <td className="py-2 px-3">{a.subject_name}</td>
                    <td className="py-2 px-3 text-center">
                      <Badge variant="outline">{a.class_code}</Badge>
                    </td>
                    <td className="py-2 px-3 text-center font-mono font-semibold">
                      {a.weekly_hours}
                    </td>
                    <td className="py-2 px-3 text-xs text-slate-500">{a.notes || '-'}</td>
                    <td className="py-2 px-3 text-center">
                      <Button variant="ghost" size="icon" onClick={() => handleDelete(a.id)}>
                        <Trash2 className="w-4 h-4 text-rose-500" />
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
