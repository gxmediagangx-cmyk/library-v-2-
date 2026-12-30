import type { BookScope } from './types';

export function generateId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function pageDocId(bookId: string, pageNumber: number): string {
  return `${bookId}__p${pageNumber}`;
}

export function firestorePageKey(pageNumber: number): string {
  return `p${pageNumber}`;
}

export function clampPageNumber(page: number, pageCount: number): number {
  const max = Math.max(1, Math.floor(pageCount || 1));
  const value = Math.floor(Number.isFinite(page) ? page : 1);
  return Math.max(1, Math.min(max, value));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return `${val >= 10 || i === 0 ? Math.round(val) : val.toFixed(1)} ${units[i]}`;
}

export function getScopeLabel(scope: BookScope): string {
  switch (scope) {
    case 'subject':
      return 'Whole Subject';
    case 'unit':
      return 'Unit Book';
    case 'lesson':
      return 'Lesson Book';
  }
}

export function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 10) return 'Just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}
