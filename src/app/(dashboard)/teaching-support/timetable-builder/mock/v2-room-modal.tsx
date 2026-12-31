'use client';

import React, { useMemo, useState } from 'react';
import { Copy, Pencil, Plus, Trash2, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { getAutoLabColor } from '@/lib/timetable-builder/constants';
import { RoomType, TbDepartment, TbRoom, TbSlot } from '@/lib/timetable-builder/types';

interface V2RoomModalProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  termId: string;
  departments: TbDepartment[];
  rooms: TbRoom[];
  slots: TbSlot[];
  lockedDepartmentId?: string;
  onRoomsChange: (next: TbRoom[]) => void;
}

export function V2RoomModal({
  open,
  onOpenChange,
  termId,
  departments,
  rooms,
  slots,
  lockedDepartmentId,
  onRoomsChange,
}: V2RoomModalProps) {
  const { toast } = useToast();
  const [nameInput, setNameInput] = useState('');
  const [departmentId, setDepartmentId] = useState<string>(lockedDepartmentId || departments[0]?.id || 'none');
  const [roomType, setRoomType] = useState<RoomType>('lab');
  const [capacity, setCapacity] = useState(1);
  const [isShared, setIsShared] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    room_type: RoomType;
    capacity: number;
    is_shared: boolean;
  } | null>(null);

  const deptNameMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );

  // 전공·체육 교과부장은 본인 학과 + 공용 실습실만 필터링
  const visibleRooms = useMemo(() => {
    if (!lockedDepartmentId) return rooms;
    return rooms.filter((r) => r.department_id === lockedDepartmentId || r.is_shared || r.department_id === null);
  }, [rooms, lockedDepartmentId]);

  const slotCountByRoom = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of slots) {
      if (s.room_id) map.set(s.room_id, (map.get(s.room_id) || 0) + 1);
    }
    return map;
  }, [slots]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const names = nameInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;

    const targetDeptId = lockedDepartmentId || (departmentId === 'none' ? null : departmentId);
    const usedBgs = visibleRooms.map((r) => r.color_bg);
    const created: TbRoom[] = names.map((nm, idx) => {
      const palette = getAutoLabColor(visibleRooms.length + idx, usedBgs);
      usedBgs.push(palette.bg);
      return {
        id: `room-${Date.now()}-${idx}`,
        term_id: termId,
        department_id: targetDeptId,
        name: nm,
        room_type: roomType,
        capacity: Math.max(1, Math.min(10, capacity)),
        is_shared: isShared,
        color_bg: palette.bg,
        color_text: palette.text,
        color_border: palette.border,
      };
    });

    onRoomsChange([...rooms, ...created]);
    setNameInput('');
    toast({ title: `${created.length}개 실습실이 등록되었습니다.` });
  };

  const handleCopyPrevSemester = () => {
    const sampleNewName = lockedDepartmentId ? '신규응용실습실' : '직전학기복사_공동실습실';
    if (rooms.some((r) => r.name === sampleNewName)) {
      toast({ title: '이미 직전 학기 실습실이 모두 반영되어 있습니다.' });
      return;
    }
    const palette = getAutoLabColor(visibleRooms.length, visibleRooms.map((r) => r.color_bg));
    const copied: TbRoom = {
      id: `room-copy-${Date.now()}`,
      term_id: termId,
      department_id: lockedDepartmentId || null,
      name: sampleNewName,
      room_type: 'lab',
      capacity: 1,
      is_shared: !lockedDepartmentId,
      color_bg: palette.bg,
      color_text: palette.text,
      color_border: palette.border,
    };
    onRoomsChange([...rooms, copied]);
    toast({ title: '직전 학기 실습실을 불러왔습니다.' });
  };

  const handleDelete = (room: TbRoom) => {
    const usedCount = slotCountByRoom.get(room.id) || 0;
    if (usedCount > 0) {
      toast({
        title: '삭제할 수 없습니다',
        description: `'${room.name}'에 이미 배치된 수업이 ${usedCount}시간 있습니다. 먼저 시간표에서 해당 수업을 이동하거나 해제해 주세요.`,
        variant: 'destructive',
      });
      return;
    }
    onRoomsChange(rooms.filter((r) => r.id !== room.id));
    toast({ title: `'${room.name}'이(가) 삭제되었습니다.` });
  };

  const startEdit = (r: TbRoom) => {
    setEditingId(r.id);
    setEditDraft({
      name: r.name,
      room_type: r.room_type,
      capacity: r.capacity,
      is_shared: r.is_shared,
    });
  };

  const saveEdit = (id: string) => {
    if (!editDraft || !editDraft.name.trim()) return;
    onRoomsChange(
      rooms.map((r) =>
        r.id === id
          ? {
              ...r,
              name: editDraft.name.trim(),
              room_type: editDraft.room_type,
              capacity: Math.max(1, Math.min(10, editDraft.capacity)),
              is_shared: editDraft.is_shared,
            }
          : r
      )
    );
    setEditingId(null);
    setEditDraft(null);
    toast({ title: '실습실 정보가 수정되었습니다.' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle>실습실 마스터</DialogTitle>
              <DialogDescription>
                쉼표(,)로 여러 실습실을 한 번에 등록하거나 인라인으로 바로 수정할 수 있습니다.
              </DialogDescription>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handleCopyPrevSemester}>
              <Copy className="w-3.5 h-3.5 mr-1.5" />
              직전 학기 복사
            </Button>
          </div>
        </DialogHeader>

        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end bg-slate-50 p-3 rounded-lg border">
          <div className="sm:col-span-2">
            <Label className="text-xs">공간명 (쉼표로 다중 추가 가능)</Label>
            <Input
              placeholder="예: 자동제어실, 스마트실습실"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">소속 학과</Label>
            <Select
              value={lockedDepartmentId || departmentId}
              onValueChange={setDepartmentId}
              disabled={Boolean(lockedDepartmentId)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">공용</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">유형</Label>
            <Select value={roomType} onValueChange={(v) => setRoomType(v as RoomType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="lab">실습실</SelectItem>
                <SelectItem value="pe_space">체육 공간</SelectItem>
                <SelectItem value="special">특별실</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">수용(반)</Label>
            <Input
              type="number"
              min={1}
              max={10}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
            />
          </div>
          <Button type="submit">
            <Plus className="w-4 h-4 mr-1" />추가
          </Button>
          <div className="sm:col-span-6 flex items-center gap-2 pt-1">
            <input
              id="v2-room-shared"
              type="checkbox"
              checked={isShared}
              onChange={(e) => setIsShared(e.target.checked)}
              className="rounded border-slate-300"
            />
            <label htmlFor="v2-room-shared" className="text-xs text-slate-600 cursor-pointer">
              타 학과 공용 실습실/공간으로 표시
            </label>
          </div>
        </form>

        <div className="space-y-2 mt-2">
          {visibleRooms.map((r) => {
            const usedCount = slotCountByRoom.get(r.id) || 0;
            const isEditing = editingId === r.id && editDraft;
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-white text-sm"
              >
                {isEditing ? (
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <Input
                      className="h-8 w-44"
                      value={editDraft.name}
                      onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                    />
                    <Select
                      value={editDraft.room_type}
                      onValueChange={(v) => setEditDraft({ ...editDraft, room_type: v as RoomType })}
                    >
                      <SelectTrigger className="h-8 w-28">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="lab">실습실</SelectItem>
                        <SelectItem value="pe_space">체육 공간</SelectItem>
                        <SelectItem value="special">특별실</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      className="h-8 w-16"
                      value={editDraft.capacity}
                      onChange={(e) => setEditDraft({ ...editDraft, capacity: Number(e.target.value) })}
                    />
                    <label className="flex items-center gap-1 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={editDraft.is_shared}
                        onChange={(e) => setEditDraft({ ...editDraft, is_shared: e.target.checked })}
                      />
                      공용
                    </label>
                    <Button type="button" size="sm" className="h-8" onClick={() => saveEdit(r.id)}>
                      <Check className="w-3.5 h-3.5 mr-1" />저장
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8"
                      onClick={() => {
                        setEditingId(null);
                        setEditDraft(null);
                      }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span
                        className="px-2 py-0.5 rounded text-xs font-semibold border"
                        style={{ backgroundColor: r.color_bg, color: r.color_text, borderColor: r.color_border }}
                      >
                        {r.name}
                      </span>
                      <span className="text-xs text-slate-500">
                        {r.department_id ? deptNameMap.get(r.department_id) || '학과' : '공용'} · 수용 {r.capacity}반
                        {r.is_shared ? ' · 공용' : ''}
                      </span>
                      {usedCount > 0 && (
                        <span className="text-[11px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                          배치 {usedCount}h
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(r)}>
                        <Pencil className="w-3.5 h-3.5 text-slate-500" />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleDelete(r)}>
                        <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                      </Button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
