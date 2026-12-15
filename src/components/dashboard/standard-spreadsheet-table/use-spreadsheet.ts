'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useToast } from '@/hooks/use-toast'
import { ColumnConfig } from './types'
import { MAJOR_SORT_ORDER } from '@/lib/types'
import { parseFlexibleDate } from '@/lib/student-utils'
import { isCellReadOnly } from './utils'

function compareSpreadsheetValues(a: any, b: any, key: string, direction: 'asc' | 'desc') {
  let valA = a[key];
  let valB = b[key];

  if (Array.isArray(valA)) valA = valA.join(', ');
  if (Array.isArray(valB)) valB = valB.join(', ');

  const isAEmpty = valA === null || valA === undefined || valA === '' || valA === '-';
  const isBEmpty = valB === null || valB === undefined || valB === '' || valB === '-';

  // 빈 값(NULL/공백/-)은 항상 맨 뒤로 배치
  if (isAEmpty && isBEmpty) return 0;
  if (isAEmpty) return 1;
  if (isBEmpty) return -1;

  let cmp = 0;

  if (key === 'major') {
    const cleanA = String(valA).replace(/과|공업계/g, '').trim();
    const cleanB = String(valB).replace(/과|공업계/g, '').trim();
    const idxA = MAJOR_SORT_ORDER.findIndex(m => m.includes(cleanA) || cleanA.includes(m.replace(/과|공업계/g, '').trim()));
    const idxB = MAJOR_SORT_ORDER.findIndex(m => m.includes(cleanB) || cleanB.includes(m.replace(/과|공업계/g, '').trim()));
    if (idxA !== -1 && idxB !== -1) {
      cmp = idxA - idxB;
    } else {
      cmp = String(valA).localeCompare(String(valB), 'ko');
    }
  } else if (key === 'latest_training_order') {
    const numA = parseInt(String(valA).replace(/[^\d]/g, ''), 10) || 0;
    const numB = parseInt(String(valB).replace(/[^\d]/g, ''), 10) || 0;
    cmp = numA - numB;
  } else {
    const strA = String(valA).trim();
    const strB = String(valB).trim();
    const numA = Number(strA);
    const numB = Number(strB);

    if (!isNaN(numA) && !isNaN(numB) && strA !== '' && strB !== '') {
      cmp = numA - numB;
    } else {
      cmp = strA.localeCompare(strB, 'ko', { numeric: true, sensitivity: 'base' });
    }
  }

  return direction === 'asc' ? cmp : -cmp;
}

const FIELD_TRAINING_KEYS = ['latest_training_company', 'start_date', 'end_date', 'training_stipend_status', 'is_hiring_conversion', 'is_returned', 'return_reason'];

function deriveFieldTrainingOptimisticState(prevStudent: any, updatedField: string, updatedValue: any): Record<string, any> {
  if (!FIELD_TRAINING_KEYS.includes(updatedField)) return {};

  const merged = { ...prevStudent, [updatedField]: updatedValue };
  const hasComp = Boolean(merged.latest_training_company && String(merged.latest_training_company).trim() !== '');
  const hasStart = Boolean(merged.start_date && String(merged.start_date).trim() !== '');
  const hasEnd = Boolean(merged.end_date && String(merged.end_date).trim() !== '');
  const hasConv = Boolean(merged.is_hiring_conversion && String(merged.is_hiring_conversion).trim() !== '' && merged.is_hiring_conversion !== 'X');
  const hasReturn = Boolean(merged.return_reason && String(merged.return_reason).trim() !== '' && merged.return_reason !== 'X');

  const hasAnyTraining = hasComp || hasStart || hasEnd || hasConv || hasReturn;

  const currentOrder = prevStudent.latest_training_order;
  const isExistingOrder = currentOrder && currentOrder !== '-' && currentOrder !== '';
  const effectiveOrder = hasAnyTraining ? (isExistingOrder ? (parseInt(String(currentOrder).replace(/[^\d]/g, ''), 10) || 1) : 1) : 0;

  // training_records 배열도 즉시 동기화하여 이력관리 모달 열 때 0초 반영
  let newRecords = Array.isArray(prevStudent.training_records) ? [...prevStudent.training_records] : [];
  if (hasAnyTraining) {
    const normStart = parseFlexibleDate(merged.start_date) || merged.start_date || null;
    const normEnd = parseFlexibleDate(merged.end_date) || merged.end_date || null;
    const normConv = hasConv ? (merged.is_hiring_conversion === 'O' ? (normEnd || new Date().toISOString().slice(0, 10)) : (parseFlexibleDate(merged.is_hiring_conversion) || merged.is_hiring_conversion)) : null;

    const existingIdx = newRecords.findIndex((r: any) => r.training_order === effectiveOrder);
    const updatedRecordData = {
      student_id: prevStudent.id,
      training_order: effectiveOrder,
      company: merged.latest_training_company || '',
      start_date: normStart,
      end_date: normEnd,
      stipend_status: merged.training_stipend_status || 'X',
      hiring_status: hasReturn ? '복교' : (hasConv ? '채용전환' : '진행중'),
      conversion_date: normConv,
      return_reason: hasReturn ? merged.return_reason : null,
      updated_at: new Date().toISOString()
    };
    if (existingIdx !== -1) {
      newRecords[existingIdx] = { ...newRecords[existingIdx], ...updatedRecordData };
    } else {
      newRecords = [{ id: `temp-opt-${Date.now()}`, ...updatedRecordData }, ...newRecords];
    }
  } else {
    // 모든 실습 정보가 비워진 경우 해당 차수 레코드 제거
    newRecords = newRecords.filter((r: any) => r.training_order !== (parseInt(String(currentOrder).replace(/[^\d]/g, ''), 10) || 1));
  }

  return {
    latest_training_order: hasAnyTraining ? `${effectiveOrder}차` : '-',
    has_field_training: hasAnyTraining ? 'O' : '',
    training_records: newRecords
  };
}

interface UseSpreadsheetProps {
  initialData: any[]
  columns: ColumnConfig[]
  onSave: (id: string, field: string, value: any) => Promise<{ success: boolean; error?: string }>
  onBulkSave: (updates: { id: string; field: string; value: any }[]) => Promise<{ success: boolean; error?: string }>
  groupHeaders?: { label: string; colSpan: number; className?: string }[]
  externalSelectedRowIds?: string[]
  onSelectionChange?: (ids: string[]) => void
  externalSearchTerm?: string
}

export function useSpreadsheet({
  initialData,
  columns,
  onSave,
  onBulkSave,
  groupHeaders,
  externalSelectedRowIds,
  onSelectionChange,
  externalSearchTerm,
}: UseSpreadsheetProps) {
  const router = useRouter()
  const { toast } = useToast()

  const [data, setData] = React.useState(initialData)
  const [columnFilters, setColumnFilters] = React.useState<Record<string, string[]>>({})
  const [sortConfig, setSortConfig] = React.useState<{ key: string; direction: 'asc' | 'desc' } | null>(null)
  const [searchTerm, setSearchTerm] = React.useState('')
  const [selectionStart, setSelectionStart] = React.useState<any>(null)
  const [selectionEnd, setSelectionEnd] = React.useState<any>(null)
  const [editingCell, setEditingCell] = React.useState<any>(null)
  const [internalSelectedRowIds, setInternalSelectedRowIds] = React.useState<string[]>([])
  const [scrollTop, setScrollTop] = React.useState(0)
  const [containerHeight, setContainerHeight] = React.useState(1200)
  const [isPickerOpen, setIsPickerOpen] = React.useState(false)
  const [detailData, setDetailData] = React.useState<any>(null)

  const containerRef = React.useRef<HTMLDivElement>(null)
  const isSelectingRef = React.useRef(false)

  const ROW_HEIGHT = 32
  const HEADER_HEIGHT = groupHeaders ? 80 : 40

  // Undo/Redo
  const [history, setHistory] = React.useState<{ id: string; field: string; oldValue: any }[][]>([])
  const [redoStack, setRedoStack] = React.useState<{ id: string; field: string; newValue: any }[][]>([])
  const isSyncingRef = React.useRef(false)
  const recentEditsRef = React.useRef<Map<string, { field: string; value: any; timestamp: number }>>(new Map())

  const recordHistory = React.useCallback((updates: { id: string; field: string; oldValue: any }[]) => {
    if (isSyncingRef.current) return;
    setHistory(prev => [updates, ...prev].slice(0, 20));
    setRedoStack([]);
  }, [])

  const saveBulkAndReconcile = React.useCallback(async (updates: { id: string; field: string; value: any }[]) => {
    let result: { success: boolean; error?: string };
    try {
      result = await onBulkSave(updates);
    } catch (error) {
      result = { success: false, error: error instanceof Error ? error.message : '서버 연결에 실패했습니다.' };
    }
    if (!result.success) {
      recentEditsRef.current.clear();
      setHistory([]);
      setRedoStack([]);
      toast({ variant: 'destructive', title: '일괄 저장 중단', description: result.error });
    }
    isSyncingRef.current = false;
    router.refresh();
    return result;
  }, [onBulkSave, router, toast]);

  const handleUndo = React.useCallback(async () => {
    if (history.length === 0 || isSyncingRef.current) return;
    isSyncingRef.current = true;
    const lastChanges = history[0];
    const newHistory = history.slice(1);
    const newData = [...data];
    const serverUpdates: any[] = [];
    const redoUpdates: any[] = [];
    lastChanges.forEach((change) => {
      const dIdx = newData.findIndex(s => s.id === change.id);
      if (dIdx !== -1) {
        redoUpdates.push({ id: change.id, field: change.field, newValue: newData[dIdx][change.field] });
        newData[dIdx] = { ...newData[dIdx], [change.field]: change.oldValue };
        serverUpdates.push({ id: change.id, field: change.field, value: change.oldValue });
      }
    });
    setData(newData); setHistory(newHistory); setRedoStack(prev => [redoUpdates, ...prev].slice(0, 20));
    const result = await saveBulkAndReconcile(serverUpdates);
    if (result.success) { toast({ title: '실행 취소 완료' }); router.refresh(); }
    setTimeout(() => { isSyncingRef.current = false; }, 500);
  }, [history, data, saveBulkAndReconcile, toast, router])

  const handleRedo = React.useCallback(async () => {
    if (redoStack.length === 0 || isSyncingRef.current) return;
    isSyncingRef.current = true;
    const lastRedo = redoStack[0];
    const newRedoStack = redoStack.slice(1);
    const newData = [...data];
    const serverUpdates: any[] = [];
    const undoUpdates: any[] = [];
    lastRedo.forEach((change) => {
      const dIdx = newData.findIndex(s => s.id === change.id);
      if (dIdx !== -1) {
        undoUpdates.push({ id: change.id, field: change.field, oldValue: newData[dIdx][change.field] });
        newData[dIdx] = { ...newData[dIdx], [change.field]: change.newValue };
        serverUpdates.push({ id: change.id, field: change.field, value: change.newValue });
      }
    });
    setData(newData); setRedoStack(newRedoStack); setHistory(prev => [undoUpdates, ...prev].slice(0, 20));
    const result = await saveBulkAndReconcile(serverUpdates);
    if (result.success) { toast({ title: '다시 실행 완료' }); router.refresh(); }
    setTimeout(() => { isSyncingRef.current = false; }, 500);
  }, [redoStack, data, saveBulkAndReconcile, toast, router])

  React.useEffect(() => {
    if (isSyncingRef.current) return;

    // 최근 5초 이내 사용자가 수정한 항목이 있으면 서버의 stale initialData로 인한 롤백 차단
    const now = Date.now();
    const cleanEdits = new Map<string, { field: string; value: any; timestamp: number }>();
    recentEditsRef.current.forEach((val, key) => {
      if (now - val.timestamp < 5000) {
        cleanEdits.set(key, val);
      }
    });
    recentEditsRef.current = cleanEdits;

    if (cleanEdits.size > 0) {
      setData(initialData.map(student => {
        let merged = { ...student };
        cleanEdits.forEach((edit, key) => {
          if (key.startsWith(`${student.id}-`)) {
            merged[edit.field] = edit.value;
          }
        });
        return merged;
      }));
    } else {
      setData(initialData);
    }
  }, [initialData])
  React.useEffect(() => { setInternalSelectedRowIds([]); setSelectionStart(null); setSelectionEnd(null); }, [initialData])

  // Filter options (faceted) - Optimized Linear Pass
  const filterOptions = React.useMemo(() => {
    const opts: Record<string, Set<any>> = {};
    columns.forEach(c => (opts[c.key] = new Set()));
    
    const activeFilterEntries = Object.entries(columnFilters).filter(([_, v]) => Array.isArray(v) && v.length > 0);
    const hasActiveFilters = activeFilterEntries.length > 0;
    const effectiveSearch = (externalSearchTerm !== undefined ? externalSearchTerm : searchTerm).trim().toLowerCase();
    const lowerSearch = effectiveSearch;

    initialData.forEach(s => {
      // 1. Calculate row search match once per student row
      if (lowerSearch) {
        const matchesSearch = columns.some(col => {
          const val = s[col.key];
          if (Array.isArray(val)) {
            return val.some((v: any) => String(v || '').toLowerCase().includes(lowerSearch));
          }
          return String(val || '').toLowerCase().includes(lowerSearch);
        });
        if (!matchesSearch) return;
      }

      // 2. Add options for columns
      if (!hasActiveFilters) {
        columns.forEach(c => {
          const val = s[c.key];
          opts[c.key].add((val === null || val === undefined || val === '') ? '(빈칸)' : String(val));
        });
      } else {
        columns.forEach(c => {
          const matchesOtherFilters = activeFilterEntries.every(([f, v]) => {
            if (f === c.key) return true;
            const rowVal = s[f];
            const nV = (rowVal === null || rowVal === undefined || rowVal === '') ? '(빈칸)' : String(rowVal);
            return v.includes(nV);
          });
          if (matchesOtherFilters) {
            const val = s[c.key];
            opts[c.key].add((val === null || val === undefined || val === '') ? '(빈칸)' : String(val));
          }
        });
      }
    });

    const result: Record<string, any[]> = {};
    Object.keys(opts).forEach(k => {
      result[k] = Array.from(opts[k]).sort((a, b) => {
        if (a === '(빈칸)') return -1;
        if (b === '(빈칸)') return 1;
        return a.localeCompare(b, 'ko');
      });
    });
    return result;
  }, [initialData, columns, columnFilters, searchTerm, externalSearchTerm]);

  const handleFilterChange = React.useCallback((key: string, value: string) => {
    if (key === 'ALL' && value === 'RESET') {
      setColumnFilters({});
      return;
    }
    setColumnFilters(prev => {
      const currentOpts = filterOptions[key] || [];
      const isFilterActive = prev[key] !== undefined;
      if (value === 'RESET' || value === 'SELECT_ALL') {
        const next = { ...prev }; delete next[key]; return next;
      }

      if (value === 'CLEAR_ALL') return { ...prev, [key]: [] };
      let nextSelected: string[];
      if (!isFilterActive) {
        nextSelected = currentOpts.map(o => String(o)).filter(x => x !== value);
      } else {
        const activeList = prev[key];
        nextSelected = activeList.includes(value)
          ? activeList.filter(x => x !== value)
          : [...activeList, value];
      }
      if (nextSelected.length === currentOpts.length) {
        const next = { ...prev }; delete next[key]; return next;
      }
      return { ...prev, [key]: nextSelected };
    });
  }, [filterOptions]);

  const handleSortChange = React.useCallback((key: string, direction: 'asc' | 'desc' | null) => {
    if (!direction) {
      setSortConfig(null);
    } else {
      setSortConfig({ key, direction });
    }
  }, []);

  const filteredData = React.useMemo(() => {
    const activeFilterEntries = Object.entries(columnFilters).filter(([_, v]) => Array.isArray(v) && v.length > 0);
    const effectiveSearch = (externalSearchTerm !== undefined ? externalSearchTerm : searchTerm).trim().toLowerCase();
    const lowerSearch = effectiveSearch;

    let result = data;

    if (activeFilterEntries.length > 0 || lowerSearch) {
      result = data.filter(row => {
        if (activeFilterEntries.length > 0) {
          const mF = activeFilterEntries.every(([f, v]) => {
            const rowVal = row[f];
            const nV = (rowVal === null || rowVal === undefined || rowVal === '') ? '(빈칸)' : String(rowVal);
            return v.includes(nV);
          });
          if (!mF) return false;
        }
        
        if (lowerSearch) {
          const mS = columns.some(c => {
            const val = row[c.key];
            if (Array.isArray(val)) {
              return val.some((v: any) => String(v || '').toLowerCase().includes(lowerSearch));
            }
            return String(val || '').toLowerCase().includes(lowerSearch);
          });
          if (mS) return true;

          // 학생 추가 필드(실습기록 등) 매칭 보조
          if (Array.isArray(row.training_records)) {
            const matchTraining = row.training_records.some((tr: any) =>
              String(tr.company || '').toLowerCase().includes(lowerSearch) ||
              String(tr.return_reason || '').toLowerCase().includes(lowerSearch)
            );
            if (matchTraining) return true;
          }

          return false;
        }

        return true;
      });
    }

    if (sortConfig) {
      return [...result].sort((a, b) => compareSpreadsheetValues(a, b, sortConfig.key, sortConfig.direction));
    }

    return result;
  }, [data, columnFilters, searchTerm, externalSearchTerm, columns, sortConfig]);

  // Effects
  React.useEffect(() => {
    setSelectionStart(null); setSelectionEnd(null);
    if (containerRef.current) {
      const maxScroll = Math.max(0, filteredData.length * ROW_HEIGHT + HEADER_HEIGHT - containerHeight);
      if (containerRef.current.scrollTop > maxScroll) containerRef.current.scrollTop = 0;
    }
  }, [columnFilters, searchTerm, sortConfig, filteredData.length, containerHeight, HEADER_HEIGHT])

  React.useEffect(() => {
    const updateScrollPos = () => {
      const container = containerRef.current;
      if (!container) return;

      setScrollTop(container.scrollTop);
      if (container.clientHeight > 0) {
        setContainerHeight(container.clientHeight);
      }
    };

    const container = containerRef.current;
    let resizeObserver: ResizeObserver | null = null;

    if (container) {
      container.addEventListener('scroll', updateScrollPos, { passive: true });
      updateScrollPos();

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          updateScrollPos();
        });
        resizeObserver.observe(container);
      }
    }

    const handleResize = () => updateScrollPos();
    window.addEventListener('resize', handleResize, { passive: true });

    return () => {
      if (container) {
        container.removeEventListener('scroll', updateScrollPos);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  React.useEffect(() => {
    const stop = () => { isSelectingRef.current = false };
    window.addEventListener('mouseup', stop);
    window.addEventListener('pointerup', stop);
    return () => { window.removeEventListener('mouseup', stop); window.removeEventListener('pointerup', stop); };
  }, [])

  const selectedRowIds = externalSelectedRowIds || internalSelectedRowIds
  const syncSelected = React.useCallback((ids: string[]) => onSelectionChange ? onSelectionChange(ids) : setInternalSelectedRowIds(ids), [onSelectionChange])
  const handleSelectAll = React.useCallback((checked: any) => syncSelected(checked ? filteredData.map(r => r.id) : []), [filteredData, syncSelected])
  
  // 0.001ms 오프셋 사전 계산 (DOM layout thrashing 완전 제거)
  const colWidthOffsets = React.useMemo(() => {
    const offsets: number[] = [32];
    let accum = 32;
    for (let i = 0; i < columns.length; i++) {
      const w = typeof columns[i]?.width === 'number' ? (columns[i].width as number) : 80;
      accum += w;
      offsets.push(accum);
    }
    return offsets;
  }, [columns]);

  // 초고속 가로/세로 자동 스크롤 함수 (Virtual Scroll 환경에서도 100% 정확한 시야 유지)
  const scrollToCell = React.useCallback((row: number, col: number) => {
    if (!containerRef.current || row < 0 || col < 0) return;
    const container = containerRef.current;

    // 1. 세로 스크롤 (Virtual Scroll 호환 수학적 고정 위치 계산)
    const headerEl = container.querySelector('thead') as HTMLElement;
    const headerHeight = headerEl ? headerEl.offsetHeight : HEADER_HEIGHT;

    const cellTop = headerHeight + row * ROW_HEIGHT;
    const cellHeight = ROW_HEIGHT;
    const cellBottom = cellTop + cellHeight;

    const curY = container.scrollTop;
    const ch = container.clientHeight;
    const visibleTop = curY + headerHeight;
    const visibleBottom = curY + ch;

    // 셀 하단이 화면 바닥 밖으로 넘어가면 바닥에 맞춰 스크롤
    if (cellBottom > visibleBottom) {
      container.scrollTop = cellBottom - ch;
    }
    // 셀 상단이 sticky 헤더 뒤로 넘어가면 헤더 바로 밑으로 스크롤
    else if (cellTop < visibleTop) {
      container.scrollTop = Math.max(0, cellTop - headerHeight);
    }

    // 2. 가로 스크롤 (실제 DOM offsetLeft & offsetWidth 동적 계산)
    const ths = container.querySelectorAll('thead tr:last-child th');
    if (ths.length > 0) {
      const hasCheckboxTh = ths.length > columns.length;
      const thIndex = hasCheckboxTh ? col + 1 : col;
      const targetTh = ths[thIndex] as HTMLElement;

      if (targetTh) {
        const firstTh = ths[0] as HTMLElement;
        const stickyLeft = (hasCheckboxTh && firstTh) ? firstTh.offsetWidth : 0;
        const cellLeft = targetTh.offsetLeft;
        const cellWidth = targetTh.offsetWidth;
        const cellRight = cellLeft + cellWidth;

        const curX = container.scrollLeft;
        const cw = container.clientWidth;
        const visibleLeft = curX + stickyLeft;
        const visibleRight = curX + cw;

        if (cellRight > visibleRight) {
          container.scrollLeft = cellRight - cw;
        } else if (cellLeft < visibleLeft) {
          container.scrollLeft = Math.max(0, cellLeft - stickyLeft);
        }
      }
    }
  }, [ROW_HEIGHT, columns]);

  const rafRef = React.useRef<number | null>(null);
  const requestScrollToCell = React.useCallback((row: number, col: number) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      scrollToCell(row, col);
    });
  }, [scrollToCell]);

  // 셀 선택 또는 수정 모드 전환 시 커서 위치로 비동기 프레임 스크롤
  React.useEffect(() => {
    const target = editingCell || selectionStart;
    if (target && typeof target.row === 'number' && typeof target.col === 'number') {
      requestScrollToCell(target.row, target.col);
    }
  }, [selectionStart, editingCell, requestScrollToCell]);

  const handleMouseDown = React.useCallback((row: any, col: any, multi: any) => {
    isSelectingRef.current = true;
    setEditingCell(null);
    if (multi && selectionStart) setSelectionEnd({ row, col });
    else { setSelectionStart({ row, col }); setSelectionEnd({ row, col }); }
    if (containerRef.current) containerRef.current.focus({ preventScroll: true });
    requestScrollToCell(row, col);
  }, [selectionStart, requestScrollToCell])

  const handleMouseEnter = React.useCallback((row: any, col: any) => {
    if (isSelectingRef.current) setSelectionEnd({ row, col });
  }, [])

  const handleCopy = React.useCallback(async () => {
    if (!selectionStart || !selectionEnd) return;
    const minR = Math.min(selectionStart.row, selectionEnd.row), maxR = Math.max(selectionStart.row, selectionEnd.row);
    const minC = Math.min(selectionStart.col, selectionEnd.col), maxC = Math.max(selectionStart.col, selectionEnd.col);
    let text = "";
    for (let r = minR; r <= maxR; r++) {
      const rowData = filteredData[r]; if (!rowData) continue;
      const line = [];
      for (let c = minC; c <= maxC; c++) { const val = rowData[columns[c].key]; line.push(Array.isArray(val) ? val.join(', ') : (val || '')); }
      text += line.join('\t') + (r === maxR ? "" : "\n");
    }
    try { await navigator.clipboard.writeText(text); toast({ title: '복사 완료' }); }
    catch { toast({ variant: 'destructive', title: '복사 실패' }); }
  }, [selectionStart, selectionEnd, filteredData, columns, toast])

  const handlePaste = React.useCallback(async () => {
    if (!selectionStart) return;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      const cb = text.split(/\r?\n/).filter(line => line.length > 0).map(row => row.split('\t'));
      const cbH = cb.length, cbW = cb[0].length;
      const selEnd = selectionEnd || selectionStart;
      const minR = Math.min(selectionStart.row, selEnd.row), maxR = Math.max(selectionStart.row, selEnd.row);
      const minC = Math.min(selectionStart.col, selEnd.col), maxC = Math.max(selectionStart.col, selEnd.col);
      const tMaxR = (selectionStart.row === selEnd.row && selectionStart.col === selEnd.col) ? minR + cbH - 1 : maxR;
      const tMaxC = (selectionStart.row === selEnd.row && selectionStart.col === selEnd.col) ? minC + cbW - 1 : maxC;
      const updates: any[] = []; const historyUpdates: any[] = []; const newData = [...data];
      for (let r = minR; r <= tMaxR; r++) {
        const rowData = filteredData[r]; if (!rowData) continue;
        const dIdx = newData.findIndex(s => s.id === rowData.id); if (dIdx === -1) continue;
        const rO = r - minR, cbR = rO % cbH;
        for (let c = minC; c <= tMaxC; c++) {
          const config = columns[c]; if (!config || isCellReadOnly(config, rowData) || config.type === 'action') continue;
          const cO = c - minC, cbC = cO % cbW; let val = cb[cbR][cbC];
          if (val === undefined) continue;
          let finalVal: any = val.trim();
          if (config.type === 'multi-select') finalVal = finalVal ? finalVal.split(',').map((v: any) => v.trim()) : [];
          if (newData[dIdx][config.key] !== finalVal) {
            historyUpdates.push({ id: rowData.id, field: config.key, oldValue: newData[dIdx][config.key] });
            const optTraining = deriveFieldTrainingOptimisticState(newData[dIdx], config.key, finalVal);
            newData[dIdx] = { ...newData[dIdx], [config.key]: finalVal, ...optTraining };
            updates.push({ id: rowData.id, field: config.key, value: finalVal });
          }
        }
      }
      if (updates.length > 0) {
        recordHistory(historyUpdates); setData(newData);
        updates.forEach(u => {
          recentEditsRef.current.set(`${u.id}-${u.field}`, { field: u.field, value: u.value, timestamp: Date.now() });
        });
        isSyncingRef.current = true;
        const result = await saveBulkAndReconcile(updates);
        if (result.success) toast({ title: '붙여넣기 완료' }); else toast({ variant: 'destructive', title: '저장 실패', description: result.error });
        setTimeout(() => { isSyncingRef.current = false; }, 1500);
      }
    } catch { toast({ variant: 'destructive', title: '붙여넣기 실패' }); }
  }, [selectionStart, selectionEnd, filteredData, columns, data, saveBulkAndReconcile, toast, recordHistory])

  const handleDelete = React.useCallback(async () => {
    if (editingCell || !selectionStart || !selectionEnd) return;
    const minR = Math.min(selectionStart.row, selectionEnd.row), maxR = Math.max(selectionStart.row, selectionEnd.row);
    const minC = Math.min(selectionStart.col, selectionEnd.col), maxC = Math.max(selectionStart.col, selectionEnd.col);
    const updates: any[] = []; const hUpdates: any[] = []; const newData = [...data];
    for (let r = minR; r <= maxR; r++) {
      const rowData = filteredData[r]; if (!rowData) continue;
      const dIdx = newData.findIndex(s => s.id === rowData.id); if (dIdx === -1) continue;
      for (let c = minC; c <= maxC; c++) {
        const config = columns[c]; if (isCellReadOnly(config, rowData) || config.type === 'action') continue;
        const emptyVal = config.key === 'certificates' ? [] : '';
        if (newData[dIdx][config.key] !== emptyVal) {
          hUpdates.push({ id: rowData.id, field: config.key, oldValue: newData[dIdx][config.key] });
          const optTraining = deriveFieldTrainingOptimisticState(newData[dIdx], config.key, emptyVal);
          newData[dIdx] = { ...newData[dIdx], [config.key]: emptyVal, ...optTraining };
          updates.push({ id: rowData.id, field: config.key, value: emptyVal });
        }
      }
    }
    if (updates.length > 0) {
      recordHistory(hUpdates); setData(newData);
      updates.forEach(u => {
        recentEditsRef.current.set(`${u.id}-${u.field}`, { field: u.field, value: u.value, timestamp: Date.now() });
      });
      isSyncingRef.current = true;
      const result = await saveBulkAndReconcile(updates);
      if (result.success) toast({ title: '셀 지우기 완료' }); else toast({ variant: 'destructive', title: '삭제 실패' });
      setTimeout(() => { isSyncingRef.current = false; }, 1500);
    }
  }, [editingCell, selectionStart, selectionEnd, filteredData, columns, data, saveBulkAndReconcile, toast, recordHistory])

  const handleSaveInternal = React.useCallback(async (id: any, field: any, value: any) => {
    const rIdx = filteredData.findIndex(r => r.id === id);
    const cIdx = columns.findIndex(c => c.key === field);
    if (value === 'OPEN_PICKER') {
      if (rIdx !== -1) setEditingCell({ row: rIdx, col: cIdx });
      setIsPickerOpen(true);
      return { success: true };
    }
    const finalValue = (value === 'CLEARED' || value === '' || value === undefined) ? null : value;
    const student = data.find(s => s.id === id);
    const rawOld = student ? student[field] : null;
    const oldValue = (rawOld === 'CLEARED' || rawOld === '' || rawOld === undefined) ? null : rawOld;

    if (oldValue === finalValue) {
      setEditingCell(null);
      return { success: true };
    }

    // 실습 관련 필드인 경우 차수(latest_training_order) 및 실습여부(has_field_training), training_records 즉시(0ms) 낙관적 연동
    const optimisticTraining = student ? deriveFieldTrainingOptimisticState(student, field, finalValue) : {};
    const optimisticOldTraining = student ? {
      latest_training_order: student.latest_training_order,
      has_field_training: student.has_field_training,
      training_records: student.training_records
    } : {};

    // 1. 즉시 0ms 낙관적 UI 업데이트 (편집 상자 바로 닫기 및 화면 즉시 변경)
    setEditingCell(null);
    isSyncingRef.current = true;
    recentEditsRef.current.set(`${id}-${field}`, { field, value: finalValue, timestamp: Date.now() });

    if (student) recordHistory([{ id, field, oldValue }]);
    setData(prev => prev.map(s => s.id === id ? { ...s, [field]: finalValue, ...optimisticTraining } : s));
    setDetailData((prev: any) => (prev && prev.id === id) ? { ...prev, [field]: finalValue, ...optimisticTraining } : prev);

    // 2. 백그라운드 서버 DB 저장
    let result: any;
    try {
      result = await onSave(id, field, finalValue);
    } catch (err: any) {
      result = { success: false, error: err?.message || '네트워크 통신 오류가 발생했습니다.' };
    }

    // 3. 서버 저장 실패 시 원래 값으로 롤백 및 알림
    if (!result || !result.success) {
      recentEditsRef.current.delete(`${id}-${field}`);
      setData(prev => prev.map(s => s.id === id ? { ...s, [field]: oldValue, ...optimisticOldTraining } : s));
      toast({ variant: 'destructive', title: '저장 실패', description: result?.error || '서버 저장 중 오류가 발생했습니다.' });
      isSyncingRef.current = false;
      return result || { success: false };
    }

    // 성공 시: 잠시 sync lock을 유지하여 revalidatePath로 인한 stale initialData 유입 차단
    setTimeout(() => {
      isSyncingRef.current = false;
    }, 1500);

    return result;
  }, [onSave, filteredData, columns, data, recordHistory, toast])




  const handleKeyDown = React.useCallback((e: React.KeyboardEvent) => {
    if (editingCell) return;
    const isCtrl = e.ctrlKey || e.metaKey;
    const keyLower = (e.key || '').toLowerCase();

    if (isCtrl && keyLower === 'c') { e.preventDefault(); handleCopy(); return; }
    if (isCtrl && keyLower === 'v') { e.preventDefault(); handlePaste(); return; }
    if (isCtrl && keyLower === 'z') { e.preventDefault(); handleUndo(); return; }
    if (isCtrl && keyLower === 'y') { e.preventDefault(); handleRedo(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); handleDelete(); return; }
    let { row, col } = selectionEnd || selectionStart || { row: 0, col: 0 };
    switch (e.key) {
      case 'ArrowUp': row = Math.max(0, row - 1); break;
      case 'ArrowDown': row = Math.min(filteredData.length - 1, row + 1); break;
      case 'ArrowLeft': col = Math.max(0, col - 1); break;
      case 'ArrowRight': col = Math.min(columns.length - 1, col + 1); break;
      case 'Enter':
        if (selectionStart) {
          const config = columns[selectionStart.col];
          const rowData = filteredData[selectionStart.row];
          if (!config || isCellReadOnly(config, rowData) || config.type === 'action') return;
          if (config.type === 'multi-select') { setEditingCell({ row: selectionStart.row, col: selectionStart.col }); setIsPickerOpen(true); }
          else setEditingCell({ row: selectionStart.row, col: selectionStart.col });
        }
        return;
      case 'Escape': setSelectionStart(null); setSelectionEnd(null); return;
      default: return;
    }
    e.preventDefault();
    if (e.shiftKey) setSelectionEnd({ row, col });
    else { setSelectionStart({ row, col }); setSelectionEnd({ row, col }); }
    
    requestScrollToCell(row, col);
  }, [editingCell, selectionStart, selectionEnd, filteredData, columns, handleDelete, handleCopy, handlePaste, handleUndo, handleRedo, requestScrollToCell])

  const columnUniqueCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    const sets: Record<string, Set<string>> = {};
    columns.forEach(c => {
      if (c.type !== 'action') sets[c.key] = new Set();
    });

    filteredData.forEach(row => {
      columns.forEach(col => {
        if (col.type === 'action') return;
        const val = row[col.key];
        if (Array.isArray(val)) {
          val.forEach((v: any) => {
            const s = String(v ?? '').trim();
            if (s && s !== '-') sets[col.key].add(s);
          });
        } else {
          const s = String(val ?? '').trim();
          if (s && s !== '-') sets[col.key].add(s);
        }
      });
    });

    Object.keys(sets).forEach(k => {
      counts[k] = sets[k].size;
    });
    return counts;
  }, [filteredData, columns]);

  return {
    data,
    filteredData,
    columnUniqueCounts,
    sortConfig,
    handleSortChange,
    filterOptions,
    columnFilters,
    searchTerm,
    setSearchTerm,
    handleFilterChange,
    selectionStart,
    selectionEnd,
    editingCell,
    setEditingCell,
    selectedRowIds,
    syncSelected,
    handleSelectAll,
    scrollTop,
    setScrollTop,
    containerHeight,
    containerRef,
    isPickerOpen,
    setIsPickerOpen,
    detailData,
    setDetailData,
    ROW_HEIGHT,
    HEADER_HEIGHT,
    handleMouseDown,
    handleMouseEnter,
    handleSaveInternal,
    handleKeyDown,
  }
}
