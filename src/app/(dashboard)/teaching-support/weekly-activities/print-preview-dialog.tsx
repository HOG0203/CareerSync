'use client';

import * as React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Printer } from 'lucide-react';
import {
  WeeklyActivityDepartment,
  WeeklyActivityEntry,
  WeeklyActivityWeek,
} from './types';

interface PrintPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  week: WeeklyActivityWeek;
  departments: WeeklyActivityDepartment[];
  entriesByDept: Map<string, WeeklyActivityEntry>;
}

export function PrintPreviewDialog({
  open,
  onOpenChange,
  week,
  departments,
  entriesByDept,
}: PrintPreviewDialogProps) {
  const [fontSize, setFontSize] = React.useState(10);
  const [marginTop, setMarginTop] = React.useState(12);
  const [marginLeft, setMarginLeft] = React.useState(12);
  const [marginRight, setMarginRight] = React.useState(12);
  const [orientation, setOrientation] = React.useState<'portrait' | 'landscape'>('portrait');
  const [includeEmpty, setIncludeEmpty] = React.useState(false);

  const visibleRows = React.useMemo(() => {
    return departments
      .filter((d) => d.is_active)
      .map((dept) => {
        const entry = entriesByDept.get(dept.id);
        const hasContent = Boolean(entry?.content_html?.trim());
        return { dept, entry, hasContent };
      })
      .filter((r) => includeEmpty || r.hasContent);
  }, [departments, entriesByDept, includeEmpty]);

  const handlePrint = () => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const rowsHtml = visibleRows
      .map(({ dept, entry }) => {
        const metaHtml = entry?.updated_by_name
          ? `<div class="meta">작성: ${escapeHtml(entry.updated_by_name)} (${new Date(
              entry.updated_at
            ).toLocaleString('ko-KR')})</div>`
          : '';

        return `
          <tr>
            <td class="dept-cell">${escapeHtml(dept.name)}</td>
            <td class="content-cell">
              ${entry?.content_html || '<span class="empty">-</span>'}
              ${metaHtml}
            </td>
          </tr>
        `;
      })
      .join('');

    const doc = iframe.contentWindow?.document;
    if (!doc) return;

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<title>주간교육활동 - ${escapeHtml(week.title)}</title>
<style>
  @page {
    size: A4 ${orientation};
    margin: ${marginTop}mm ${marginRight}mm ${marginTop}mm ${marginLeft}mm;
  }
  * { box-sizing: border-box; }
  body {
    font-family: "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
    font-size: ${fontSize}pt;
    line-height: 1.45;
    color: #111827;
    margin: 0;
  }
  h1 {
    text-align: center;
    font-size: ${fontSize + 6}pt;
    margin: 0 0 4px 0;
  }
  .subtitle {
    text-align: center;
    font-size: ${fontSize + 1}pt;
    color: #374151;
    margin-bottom: 12px;
  }
  .goal-box {
    border: 1px solid #94a3b8;
    margin-bottom: 12px;
    display: table;
    width: 100%;
  }
  .goal-label {
    display: table-cell;
    width: 110px;
    background: #f1f5f9;
    font-weight: 700;
    text-align: center;
    vertical-align: middle;
    padding: 8px;
    border-right: 1px solid #94a3b8;
  }
  .goal-text {
    display: table-cell;
    padding: 8px 12px;
    white-space: pre-wrap;
  }
  table.main {
    width: 100%;
    border-collapse: collapse;
  }
  table.main thead { display: table-header-group; }
  table.main tr { break-inside: avoid; page-break-inside: avoid; }
  table.main th, table.main td {
    border: 1px solid #94a3b8;
    padding: 6px 8px;
    vertical-align: top;
  }
  table.main th {
    background: #e2e8f0;
    font-weight: 700;
    text-align: center;
  }
  .dept-cell {
    width: 90px;
    font-weight: 700;
    text-align: center;
    background: #f8fafc;
  }
  .content-cell img {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 4px 0;
  }
  .content-cell p { margin: 0 0 3px 0; }
  .content-cell ul, .content-cell ol { margin: 2px 0; padding-left: 18px; }
  .content-cell table {
    width: 100%;
    border-collapse: collapse;
    margin: 4px 0;
  }
  .content-cell table th, .content-cell table td {
    border: 1px solid #cbd5e1;
    padding: 3px 5px;
    font-size: ${Math.max(8, fontSize - 1)}pt;
  }
  .content-cell table th { background: #f1f5f9; text-align: center; }
  .att-photos img {
    display: block;
    max-width: 100%;
    max-height: 90px;
    margin-bottom: 4px;
    border: 1px solid #e2e8f0;
  }
  .meta {
    margin-top: 6px;
    font-size: ${Math.max(7.5, fontSize - 2)}pt;
    color: #64748b;
  }
  .empty { color: #94a3b8; }
</style>
</head>
<body>
  <h1>주간교육활동</h1>
  <div class="subtitle">${escapeHtml(week.title)}</div>
  ${
    week.life_goal
      ? `<div class="goal-box"><div class="goal-label">주간생활목표</div><div class="goal-text">${escapeHtml(
          week.life_goal
        )}</div></div>`
      : ''
  }
  <table class="main">
    <thead>
      <tr>
        <th>부서</th>
        <th>전달사항</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || `<tr><td colspan="2" style="text-align:center;padding:20px;">출력할 내용이 없습니다.</td></tr>`}
    </tbody>
  </table>
</body>
</html>`);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        document.body.removeChild(iframe);
      }, 1000);
    }, 350);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>인쇄 및 PDF 내려받기 설정</DialogTitle>
          <DialogDescription>
            글자크기와 여백을 조정한 뒤 인쇄 대화상자에서 &quot;PDF로 저장&quot;을 선택하세요.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">글자크기 (pt)</Label>
            <Input
              type="number"
              min={8}
              max={15}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value) || 10)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">용지 방향</Label>
            <Select
              value={orientation}
              onValueChange={(v) => setOrientation(v as 'portrait' | 'landscape')}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="portrait">세로 (A4)</SelectItem>
                <SelectItem value="landscape">가로 (A4)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">상하 여백 (mm)</Label>
            <Input
              type="number"
              min={5}
              max={30}
              value={marginTop}
              onChange={(e) => setMarginTop(Number(e.target.value) || 12)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label className="text-xs">왼쪽 (mm)</Label>
              <Input
                type="number"
                min={5}
                max={30}
                value={marginLeft}
                onChange={(e) => setMarginLeft(Number(e.target.value) || 12)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">오른쪽 (mm)</Label>
              <Input
                type="number"
                min={5}
                max={30}
                value={marginRight}
                onChange={(e) => setMarginRight(Number(e.target.value) || 12)}
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 border-t pt-3">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium">미작성 부서 포함 출력</Label>
            <Switch checked={includeEmpty} onCheckedChange={setIncludeEmpty} />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            닫기
          </Button>
          <Button type="button" onClick={handlePrint} className="gap-1.5">
            <Printer className="h-4 w-4" />
            인쇄 / PDF 저장 ({visibleRows.length}개 부서)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
