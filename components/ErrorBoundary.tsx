'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected interruption occurred in The Library.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('The Library boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F5F2EB] p-6 text-[#262320] dark:bg-[#131210] dark:text-[#F2EFE7]">
          <div className="w-full max-w-md rounded-2xl border border-[#E2DCD0] bg-[#FCFBF8] p-8 shadow-[0_16px_48px_rgba(38,35,32,0.08)] dark:border-[#2C2822] dark:bg-[#1B1916]">
            <div className="flex items-center gap-3 text-[#6E2B2A] dark:text-[#E5A3A1]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h1 className="font-serif text-2xl font-medium">Reading room interrupted</h1>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#615A52] dark:text-[#AEA69A]">
              Your volumes and saved notes remain safe in this browser. Reload to return to your shelf.
            </p>
            <p className="mt-3 break-words rounded-xl border border-[#E5DFD4] bg-[#F5F2EB] p-3 font-mono text-xs text-[#736C62] dark:border-[#28241F] dark:bg-[#131210] dark:text-[#A39B8F]">
              {this.state.message.slice(0, 260)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1F3F36] px-5 py-2.5 text-xs font-medium tracking-wide text-[#FAF8F4] transition-colors hover:bg-[#17312A] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload The Library
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
