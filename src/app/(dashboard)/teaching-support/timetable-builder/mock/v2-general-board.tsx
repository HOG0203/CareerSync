'use client';

import React, { useMemo, useState } from 'react';
import { CheckCircle2, Lock, Plus, Trash2, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  TbAssignment,
  TbCurriculumItem,
  TbDepartment,
  TbTeacher,
  TbTerm,
} from '@/lib/timetable-builder/types';

interface V2GeneralBoardProps {
  term: TbTerm;
  department: TbDepartment;
  curriculumItems: TbCurriculumItem[];
  assignments: TbAssignment[];
  teachers: TbTeacher[];
  isAdmin: boolean;
  onAssignmentsChange: (next: TbAssignment[]) => void;
  onTeachersChange: (next: TbTeacher[]) => void;
  onToggleSubmit: (deptId: string) => void;
}

export function V2GeneralBoard({
  term,
  department,
  curriculumItems,
  assignments,
  teachers,
  isAdmin,
  onAssignmentsChange,
  onTeachersChange,
  onToggleSubmit,
}: V2GeneralBoardProps) {
  const { toast } = useToast();
  const isLocked = !isAdmin && (department.submission_status === 'submitted' || department.submission_status === 'locked');

  const deptItems = useMemo(
    () =>
      curriculumItems.filter(
        (ci) => ci.department_name === department.name && ci.lesson_type !== '고정블록'
      ),
    [curriculumItems, department.name]
  );

  // 교과부장 화면에서는 본인 교과 소속 교사만 표시 (수업계는 전체 선택 가능)
  const sortedTeachers = useMemo(() => {
    const mine = teachers.filter((t) => t.affiliation === department.name);
    if (!isAdmin) return mine;
    const others = teachers.filter((t) => t.affiliation !== department.name);
    return [...mine, ...others];
  }, [teachers, department.name, isAdmin]);

  // 반별 행 평탄화
  const rows = useMemo(() => {
    const list: { key: string; item: TbCurriculumItem; classCode: string }[] = [];
    for (const item of deptItems) {
      for (const cls of item.target_classes) {
        list.push({ key: `${item.id}::${cls}`, item, classCode: cls });
      }
    }
    return list;
  }, [deptItems]);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [bulkTeacherId, setBulkTeacherId] = useState<string>('');

  // 상단 Sticky 교사 시수 계산 (담임 1.5 + 동아리 0.5 + 수업시수)
  const teacherCreditSummary = useMemo(() => {
    const homeroomCredit = term.role_credits['담임'] ?? 1.5;
    const clubDefault = term.role_credits['동아리'] ?? 0.5;
    const deptTeachers = teachers.filter((t) => t.affiliation === department.name);
    return deptTeachers.map((t) => {
      const classHours = assignments
        .filter((a) => a.teacher_id === t.id)
        .reduce((sum, a) => sum + a.weekly_hours, 0);
      const hr = t.homeroom_class ? homeroomCredit : 0;
      const club = t.club_credit > 0 ? clubDefault : 0;
      const total = classHours + hr + club;
      const limit = t.base_credit_limit ?? (t.position_title ? term.role_credits[t.position_title] ?? 18 : 18);
      return { teacher: t, classHours, total, limit, diff: total - limit };
    });
  }, [teachers, assignments, department.name, term.role_credits]);

  const setSingleAssignment = (item: TbCurriculumItem, classCode: string, teacherId: string) => {
    if (isLocked) return;
    const filtered = assignments.filter(
      (a) => !(a.curriculum_item_id === item.id && a.class_code === classCode)
    );
    if (!teacherId || teacherId === 'none') {
      onAssignmentsChange(filtered);
      return;
    }
    const created: TbAssignment = {
      id: `asg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      term_id: term.id,
      curriculum_item_id: item.id,
      department_name: department.name,
      class_code: classCode,
      teacher_id: teacherId,
      co_teaching_group_id: null,
      subject_name: item.subject_name,
      short_name: item.short_name,
      lesson_type: item.lesson_type,
      weekly_hours: item.weekly_hours,
      weekly_slots: item.weekly_slots,
      room_id: null,
      ncs_units: item.ncs_units,
      notes: '',
    };
    onAssignmentsChange([...filtered, created]);
  };

  const handleBulkApply = () => {
    if (isLocked || selectedKeys.size === 0 || !bulkTeacherId) return;
    let next = [...assignments];
    for (const row of rows) {
      if (!selectedKeys.has(row.key)) continue;
      next = next.filter(
        (a) => !(a.curriculum_item_id === row.item.id && a.class_code === row.classCode)
      );
      next.push({
        id: `asg-${Date.now()}-${row.key}`,
        term_id: term.id,
        curriculum_item_id: row.item.id,
        department_name: department.name,
        class_code: row.classCode,
        teacher_id: bulkTeacherId,
        co_teaching_group_id: null,
        subject_name: row.item.subject_name,
        short_name: row.item.short_name,
        lesson_type: row.item.lesson_type,
        weekly_hours: row.item.weekly_hours,
        weekly_slots: row.item.weekly_slots,
        room_id: null,
        ncs_units: row.item.ncs_units,
        notes: '',
      });
    }
    onAssignmentsChange(next);
    setSelectedKeys(new Set());
    toast({ title: `${selectedKeys.size}개 반에 일괄 배정되었습니다.` });
  };

  const handleSplitHours = (item: TbCurriculumItem, classCode: string) => {
    if (isLocked) return;
    const existing = assignments.filter(
      (a) => a.curriculum_item_id === item.id && a.class_code === classCode
    );
    const firstTeacher = existing[0]?.teacher_id || sortedTeachers[0]?.id;
    const secondTeacher = sortedTeachers.find((t) => t.id !== firstTeacher)?.id || firstTeacher;
    if (!firstTeacher || item.weekly_hours < 2) {
      toast({ title: '2시간 이상 과목만 시수를 분담할 수 있습니다.', variant: 'destructive' });
      return;
    }
    const half = Math.floor(item.weekly_hours / 2);
    const rest = item.weekly_hours - half;
    const filtered = assignments.filter(
      (a) => !(a.curriculum_item_id === item.id && a.class_code === classCode)
    );
    onAssignmentsChange([
      ...filtered,
      {
        id: `asg-s1-${Date.now()}`,
        term_id: term.id,
        curriculum_item_id: item.id,
        department_name: department.name,
        class_code: classCode,
        teacher_id: firstTeacher,
        co_teaching_group_id: null,
        subject_name: item.subject_name,
        short_name: item.short_name,
        lesson_type: item.lesson_type,
        weekly_hours: half,
        weekly_slots: half,
        room_id: null,
        ncs_units: item.ncs_units,
        notes: '시수분담',
      },
      {
        id: `asg-s2-${Date.now()}`,
        term_id: term.id,
        curriculum_item_id: item.id,
        department_name: department.name,
        class_code: classCode,
        teacher_id: secondTeacher,
        co_teaching_group_id: null,
        subject_name: item.subject_name,
        short_name: item.short_name,
        lesson_type: item.lesson_type,
        weekly_hours: rest,
        weekly_slots: rest,
        room_id: null,
        ncs_units: item.ncs_units,
        notes: '시수분담',
      },
    ]);
  };

  return (
    <div className="space-y-3">
      {/* 상단 고정(Sticky) 교사 시수 요약 바 */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border rounded-xl p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600" />
            <span className="font-bold text-slate-800 text-sm">
              {department.name} 교과 시수 배정표 (타이핑 0글자)
            </span>
            {isLocked && (
              <Badge className="bg-emerald-600 text-white">
                <Lock className="w-3 h-3 mr-1" /> 제출완료(잠금)
              </Badge>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant={department.submission_status === 'submitted' ? 'outline' : 'default'}
            disabled={!isAdmin && department.submission_status === 'submitted'}
            onClick={() => onToggleSubmit(department.id)}
          >
            <CheckCircle2 className="w-4 h-4 mr-1.5" />
            {department.submission_status === 'submitted'
              ? isAdmin
                ? '작성중으로 반려(잠금해제)'
                : '제출 완료됨'
              : '배정 제출 완료'}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-[11px] border-emerald-300 bg-emerald-50 text-emerald-800">
            동아리 담당 배정: {teachers.filter((t) => t.affiliation === department.name && t.club_credit > 0).length} / {department.club_quota ?? 0}명
          </Badge>
          {teacherCreditSummary.map(({ teacher, classHours, total, limit, diff }) => (
            <div
              key={teacher.id}
              className="px-2.5 py-1 rounded-lg border bg-slate-50 text-xs flex items-center gap-2"
            >
              <span className="font-semibold text-slate-800">{teacher.name}</span>
              <span className="text-slate-500">수업 {classHours}h</span>
              <span
                className={`font-bold ${
                  diff > 0 ? 'text-amber-600' : diff < 0 ? 'text-sky-600' : 'text-emerald-600'
                }`}
              >
                총 {total}/{limit}h ({diff >= 0 ? `+${diff}` : diff}h)
              </span>
              <button
                type="button"
                disabled={isLocked}
                onClick={() =>
                  onTeachersChange(
                    teachers.map((t) =>
                      t.id === teacher.id
                        ? { ...t, club_credit: t.club_credit > 0 ? 0 : term.role_credits['동아리'] ?? 0.5 }
                        : t
                    )
                  )
                }
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                  teacher.club_credit > 0
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-500 hover:border-emerald-400'
                }`}
                title="클릭 시 동아리 담당(+0.5h · 금 6교시 자동할당) 토글"
              >
                동아리{teacher.club_credit > 0 ? '✓' : ''}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 일괄 지정 툴바 */}
      {!isLocked && (
        <div className="flex flex-wrap items-center gap-2 bg-indigo-50/60 border border-indigo-200 rounded-lg px-3 py-2">
          <span className="text-xs font-medium text-indigo-900">
            선택 {selectedKeys.size}개 반
          </span>
          <Select value={bulkTeacherId} onValueChange={setBulkTeacherId}>
            <SelectTrigger className="h-8 w-44 bg-white">
              <SelectValue placeholder="선생님 선택" />
            </SelectTrigger>
            <SelectContent>
              {sortedTeachers.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} ({t.affiliation})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            className="h-8"
            disabled={selectedKeys.size === 0 || !bulkTeacherId}
            onClick={handleBulkApply}
          >
            선택 반 일괄 지정
          </Button>
          <span className="text-xs text-slate-500 ml-auto">
            * 보통교과는 시수·교사만 지정하면 수업계가 자동편성으로 배치합니다.
          </span>
        </div>
      )}

      {/* 과목 × 학반 배정 표 */}
      <div className="border rounded-xl overflow-hidden bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="p-2.5 w-10 text-center">선택</th>
              <th className="p-2.5 text-left">개설 반</th>
              <th className="p-2.5 text-left">과목명</th>
              <th className="p-2.5 text-center w-20">시수</th>
              <th className="p-2.5 text-left">담당 교사 지정</th>
              <th className="p-2.5 text-center w-28">분담</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-400">
                  수업계가 배분한 과목이 아직 없습니다.
                </td>
              </tr>
            ) : (
              rows.map(({ key, item, classCode }) => {
                const rowAsgs = assignments.filter(
                  (a) => a.curriculum_item_id === item.id && a.class_code === classCode
                );
                const assignedSum = rowAsgs.reduce((s, a) => s + a.weekly_hours, 0);
                return (
                  <tr key={key} className="hover:bg-slate-50/70">
                    <td className="p-2.5 text-center">
                      <input
                        type="checkbox"
                        disabled={isLocked}
                        checked={selectedKeys.has(key)}
                        onChange={(e) => {
                          const next = new Set(selectedKeys);
                          if (e.target.checked) next.add(key);
                          else next.delete(key);
                          setSelectedKeys(next);
                        }}
                      />
                    </td>
                    <td className="p-2.5 font-semibold text-slate-800">{classCode}</td>
                    <td className="p-2.5">
                      <span className="font-medium">{item.subject_name}</span>
                      {item.elective_group && (
                        <Badge variant="outline" className="ml-2 text-[10px]">
                          선택: {item.elective_group}
                        </Badge>
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      <Badge variant={assignedSum === item.weekly_hours ? 'default' : 'secondary'}>
                        {assignedSum}/{item.weekly_hours}h
                      </Badge>
                    </td>
                    <td className="p-2.5">
                      {rowAsgs.length <= 1 ? (
                        <Select
                          disabled={isLocked}
                          value={rowAsgs[0]?.teacher_id || 'none'}
                          onValueChange={(v) => setSingleAssignment(item, classCode, v)}
                        >
                          <SelectTrigger className="h-8 w-52">
                            <SelectValue placeholder="선생님 선택" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">미지정</SelectItem>
                            {sortedTeachers.map((t) => (
                              <SelectItem key={t.id} value={t.id}>
                                {t.name} ({t.affiliation})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {rowAsgs.map((asg, idx) => (
                            <div key={asg.id} className="flex items-center gap-1 border rounded px-1.5 py-0.5 bg-slate-50">
                              <Select
                                disabled={isLocked}
                                value={asg.teacher_id}
                                onValueChange={(v) =>
                                  onAssignmentsChange(
                                    assignments.map((x) => (x.id === asg.id ? { ...x, teacher_id: v } : x))
                                  )
                                }
                              >
                                <SelectTrigger className="h-7 w-32 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {sortedTeachers.map((t) => (
                                    <SelectItem key={t.id} value={t.id}>
                                      {t.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <span className="text-xs font-semibold text-indigo-700">{asg.weekly_hours}h</span>
                              {idx > 0 && !isLocked && (
                                <button
                                  type="button"
                                  className="text-rose-500 hover:text-rose-700"
                                  onClick={() => setSingleAssignment(item, classCode, rowAsgs[0].teacher_id)}
                                  title="분담 해제"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      {rowAsgs.length <= 1 && !isLocked && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => handleSplitHours(item, classCode)}
                        >
                          <Plus className="w-3 h-3 mr-1" />분담
                        </Button>
                      )}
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
