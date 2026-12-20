'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { GraduationCap, Loader2 } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { setClassManagementUniversityStatusEnabled } from './actions';
import { cn } from '@/lib/utils';

interface UniversityStatusToggleProps {
  initialEnabled: boolean;
}

export function UniversityStatusToggle({ initialEnabled }: UniversityStatusToggleProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [enabled, setEnabled] = React.useState(initialEnabled);
  const [isUpdating, setIsUpdating] = React.useState(false);

  React.useEffect(() => {
    setEnabled(initialEnabled);
  }, [initialEnabled]);

  const handleToggle = async (nextChecked: boolean) => {
    const prev = enabled;
    setEnabled(nextChecked);
    setIsUpdating(true);
    try {
      const res = await setClassManagementUniversityStatusEnabled(nextChecked);
      if (!res.success) {
        setEnabled(prev);
        toast({
          variant: 'destructive',
          title: '설정 변경 실패',
          description: res.error || '진학현황 표시 설정을 변경하지 못했습니다.',
        });
        return;
      }

      toast({
        title: `진학현황 ${nextChecked ? '표시(ON)' : '숨김(OFF)'}`,
        description: nextChecked
          ? '3학년 학반 관리 표에 진학현황(대학교·학과·전공일치) 열이 표시됩니다.'
          : '3학년 학반 관리 표에서 진학현황 열이 숨겨집니다.',
      });
      router.refresh();
    } catch (err: any) {
      setEnabled(prev);
      toast({
        variant: 'destructive',
        title: '오류 발생',
        description: err?.message || '처리 중 오류가 발생했습니다.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div
      className={cn(
        'flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-2xs transition-colors shrink-0 self-start sm:self-auto',
        enabled
          ? 'bg-violet-50/80 border-violet-200 text-violet-900'
          : 'bg-slate-50 border-slate-200 text-slate-600'
      )}
    >
      <GraduationCap className={cn('h-4 w-4 shrink-0', enabled ? 'text-violet-600' : 'text-slate-400')} />
      <Label htmlFor="university-status-toggle" className="text-xs font-bold cursor-pointer select-none">
        3학년 진학현황
      </Label>
      <span
        className={cn(
          'text-[10px] font-black px-1.5 py-0.5 rounded',
          enabled ? 'bg-violet-600 text-white' : 'bg-slate-200 text-slate-600'
        )}
      >
        {enabled ? 'ON' : 'OFF'}
      </span>
      {isUpdating ? (
        <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
      ) : (
        <Switch
          id="university-status-toggle"
          checked={enabled}
          onCheckedChange={handleToggle}
          disabled={isUpdating}
          className="data-[state=checked]:bg-violet-600"
        />
      )}
    </div>
  );
}
