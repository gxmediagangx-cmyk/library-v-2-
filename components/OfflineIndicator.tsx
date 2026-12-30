'use client';

import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-14 left-4 z-50 flex items-center gap-2 rounded-xl border border-[#B4955F]/40 bg-[#FCFBF8]/95 px-3.5 py-2 text-xs font-medium text-[#262320] shadow-[0_8px_24px_rgba(38,35,32,0.12)] backdrop-blur-md dark:border-[#C9A96E]/35 dark:bg-[#1B1916]/95 dark:text-[#F2EFE7]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#9A7B4F]" />
      <span>Offline · Local volumes remain available</span>
    </div>
  );
}
