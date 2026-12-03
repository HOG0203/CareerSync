'use client'

import * as React from 'react'
import { ListFilter, ArrowUp, ArrowDown, ArrowUpDown, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

export const TableHeader = React.memo(({ 
  columns, 
  groupHeaders, 
  filterOptions, 
  columnFilters, 
  onFilterChange, 
  onSelectAll, 
  isAllSelected, 
  hideCheckbox,
  sortConfig,
  onSortChange,
  filteredCount = 0,
  totalCount = 0,
  columnUniqueCounts = {},
  showUniqueCounts = false,
}: any) => {
  const hasGroup = !!groupHeaders;
  return (
    <thead className="text-muted-foreground select-none relative z-30">
      {groupHeaders && (
        <tr className="h-10">
          {!hideCheckbox && <th className="sticky top-0 z-40 border-r border-b w-8 bg-slate-50 shadow-[0_1px_0_0_rgba(0,0,0,0.1)]"></th>}
          {groupHeaders.map((h: any, i: number) => (
            <th key={i} colSpan={h.colSpan} className={cn("sticky top-0 z-40 text-center border-r border-b font-bold p-0 text-[11px] bg-slate-50 shadow-[0_1px_0_0_rgba(0,0,0,0.1)]", h.className)}>{h.label}</th>
          ))}
        </tr>
      )}
      <tr className="h-10">
        {!hideCheckbox && (
          <th className={cn("sticky z-40 border-r border-b w-8 bg-slate-50 shadow-[0_1px_0_0_rgba(0,0,0,0.1)]", hasGroup ? "top-10" : "top-0")}>
            <div className="flex items-center justify-center h-10">
              <Checkbox checked={isAllSelected} onCheckedChange={onSelectAll} />
            </div>
          </th>
        )}
        {columns.map((col: any) => {
          const isFilterActive = columnFilters[col.key] !== undefined;
          const selectedFilterCount = isFilterActive ? columnFilters[col.key].length : 0;
          const uniqueCount = columnUniqueCounts[col.key] ?? 0;
          const isSorted = sortConfig?.key === col.key;
          const sortDirection = isSorted ? sortConfig.direction : null;
          const isSortable = col.type !== 'action';
          const isFilterOrSortActive = isFilterActive || isSorted;

          return (
            <th 
              key={col.key} 
              className={cn(
                "sticky z-40 group text-center border-r border-b font-semibold p-0 transition-colors shadow-[0_1px_0_0_rgba(0,0,0,0.1)]",
                isFilterOrSortActive 
                  ? "bg-blue-50/90 hover:bg-blue-100/80 text-blue-900 border-blue-200" 
                  : "bg-slate-50 hover:bg-slate-100/90 text-slate-700",
                hasGroup ? "top-10" : "top-0"
              )} 
              style={{ minWidth: col.width, width: col.width }}
            >
              <div className="flex items-center justify-center px-0.5 sm:px-1 gap-0.5 h-full min-h-[40px] overflow-hidden">
                <div className="flex flex-col items-center justify-center py-0.5">
                  <span className={cn(
                    "leading-tight select-none", 
                    col.label?.includes('\n') ? "whitespace-pre-line text-[11px]" : "whitespace-nowrap text-[11px]",
                    isFilterOrSortActive && "font-bold text-blue-700"
                  )}>
                    {col.label}
                  </span>

                  {showUniqueCounts && col.type !== 'action' && (
                    <span
                      className="mt-0.5 px-1 rounded bg-blue-100/80 text-blue-700 text-[9px] leading-tight font-bold tabular-nums"
                      title={`현재 필터된 목록의 고유 ${col.label?.replace(/\n/g, ' ')} 수: ${uniqueCount}개`}
                    >
                      {uniqueCount}
                    </span>
                  )}
                </div>

                {isSortable && (
                  <Popover modal={false}>
                    <PopoverTrigger asChild>
                      <button 
                        className={cn(
                          "p-0.5 rounded transition-all shrink-0 ml-0.5",
                          isFilterOrSortActive
                            ? "opacity-100 text-blue-700 bg-blue-100 ring-1 ring-blue-300/90 hover:bg-blue-200 shadow-2xs font-bold"
                            : "opacity-45 text-slate-400 group-hover:opacity-100 group-hover:text-slate-600 hover:!text-blue-600 hover:!bg-slate-200/80"
                        )}
                        onClick={(e) => e.stopPropagation()}
                        title={
                          isFilterActive
                            ? `필터 적용 중 (${selectedFilterCount}개 선택 · 결과 ${filteredCount}건)`
                            : isSorted
                            ? `${sortDirection === 'asc' ? '오름차순' : '내림차순'} 정렬 중 (클릭하여 옵션 변경)`
                            : "필터 및 정렬 옵션"
                        }
                      >
                        <ListFilter className={cn("h-3 w-3 sm:h-3.5 sm:w-3.5", isFilterOrSortActive && "stroke-[2.5]")} />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-52 p-0 z-[50]" align="start" onClick={(e) => e.stopPropagation()}>
                      {/* 1. 정렬 옵션 영역 */}
                      <div className="p-1.5 border-b bg-slate-50 flex flex-col gap-0.5 select-none">
                        <button
                          className={cn(
                            "flex items-center gap-2 px-2 py-1 text-[11px] font-semibold rounded hover:bg-slate-200/70 text-left w-full transition-colors",
                            isSorted && sortDirection === 'asc' ? "bg-blue-100 text-blue-700 font-bold" : "text-slate-700"
                          )}
                          onClick={() => onSortChange?.(col.key, 'asc')}
                        >
                          <ArrowUp className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                          <span>오름차순 정렬 (A→Z, 1→9)</span>
                        </button>
                        <button
                          className={cn(
                            "flex items-center gap-2 px-2 py-1 text-[11px] font-semibold rounded hover:bg-slate-200/70 text-left w-full transition-colors",
                            isSorted && sortDirection === 'desc' ? "bg-blue-100 text-blue-700 font-bold" : "text-slate-700"
                          )}
                          onClick={() => onSortChange?.(col.key, 'desc')}
                        >
                          <ArrowDown className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                          <span>내림차순 정렬 (Z→A, 9→1)</span>
                        </button>
                        {isSorted && (
                          <button
                            className="flex items-center gap-2 px-2 py-0.5 text-[10px] text-slate-500 hover:text-slate-800 rounded hover:bg-slate-200/70 text-left w-full transition-colors"
                            onClick={() => onSortChange?.(col.key, null)}
                          >
                            <RotateCcw className="h-3 w-3 shrink-0" />
                            <span>정렬 해제 (기본 순서)</span>
                          </button>
                        )}
                      </div>

                      {/* 2. 필터 전체선택/해제 */}
                      <div className="flex items-center justify-between p-1.5 border-b gap-1 bg-white select-none">
                        <Button variant="ghost" className="h-6 text-[10px] flex-1 px-1 font-bold text-blue-600 hover:text-blue-700" onClick={() => onFilterChange(col.key, 'SELECT_ALL')}>모두 선택</Button>
                        <div className="w-[1px] h-3 bg-slate-200" />
                        <Button variant="ghost" className="h-6 text-[10px] flex-1 px-1 font-bold text-rose-600 hover:text-rose-700" onClick={() => onFilterChange(col.key, 'CLEAR_ALL')}>모두 해제</Button>
                      </div>
                      <div className="max-h-60 overflow-y-auto p-1">
                        {(filterOptions[col.key] || []).map((val: any) => {
                          const isChecked = isFilterActive
                            ? columnFilters[col.key].includes(String(val))
                            : true;
                          return (
                            <div key={String(val)} className="flex items-center space-x-2 p-1.5 hover:bg-muted rounded-sm cursor-pointer" onClick={() => onFilterChange(col.key, String(val))}>
                              <Checkbox checked={isChecked} />
                              <label className="text-[11px] cursor-pointer flex-1 truncate">{String(val)}</label>
                            </div>
                          );
                        })}
                      </div>
                      <div className="p-1 border-t"><Button variant="ghost" size="sm" className="h-6 text-[10px] w-full" onClick={() => onFilterChange(col.key, 'RESET')}>필터 해제</Button></div>
                    </PopoverContent>
                  </Popover>
                )}
              </div>
            </th>
          );
        })}
      </tr>
    </thead>
  );
});
TableHeader.displayName = 'TableHeader';
