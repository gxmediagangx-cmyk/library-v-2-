'use client';

import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudOff,
  Loader2,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import type { CloudSyncBadgeStatus } from '@/lib/types';

interface SyncStatusIndicatorProps {
  status: CloudSyncBadgeStatus;
  label: string;
  detail?: string;
  compact?: boolean;
  testId?: string;
  onRetry?: () => void;
}

const STATUS_STYLES: Record<CloudSyncBadgeStatus, string> = {
  synced: 'text-[#1B3A32]',
  syncing: 'text-[#1E3A5F]',
  pending: 'text-[#8C6D3F]',
  offline: 'text-[#6B645A]',
  'local-only': 'text-[#6B645A]',
  error: 'text-[#6E2B2A]',
};

/**
 * Calm, hairline-style honest sync indicator (zero-pill icon + label).
 */
export function SyncStatusIndicator({
  status,
  label,
  detail,
  compact = false,
  testId,
  onRetry,
}: SyncStatusIndicatorProps) {
  const Icon =
    status === 'synced'
      ? CheckCircle2
      : status === 'syncing'
        ? Loader2
        : status === 'pending'
          ? UploadCloud
          : status === 'offline'
            ? CloudOff
            : status === 'error'
              ? AlertCircle
              : UserCheck;

  const content = (
    <>
      <Icon
        className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} shrink-0 ${
          status === 'syncing' ? 'animate-spin' : ''
        }`}
      />
      <span className={compact ? 'text-[11px] leading-none' : 'text-xs leading-none'}>
        {label}
      </span>
    </>
  );

  if (status === 'error' && onRetry) {
    return (
      <button
        type="button"
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          onRetry();
        }}
        title={detail || label}
        className={`inline-flex items-center gap-1.5 font-medium underline-offset-2 hover:underline ${STATUS_STYLES[status]}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      data-testid={testId}
      title={detail || label}
      className={`inline-flex items-center gap-1.5 font-medium ${STATUS_STYLES[status]}`}
    >
      {content}
    </span>
  );
}
