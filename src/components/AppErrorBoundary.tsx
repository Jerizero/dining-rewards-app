import React from 'react';
import { RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';
import { clearAppStorage } from '../utils/storage';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  onReload?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('AppErrorBoundary caught an unexpected error:', error, errorInfo);
  }

  private handleReload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
    } else {
      window.location.reload();
    }
  };

  private handleResetAndReload = (): void => {
    clearAppStorage();
    this.handleReload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-dvh bg-[#0B0E14] text-slate-100 flex items-center justify-center p-6 font-sans"
      >
        <div className="w-full max-w-md bg-[#141923] border border-slate-700/80 rounded-2xl p-6 text-center shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto mb-4">
            <TriangleAlert className="w-6 h-6 text-amber-400" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl tracking-wide text-slate-50 text-balance">
            Something went wrong
          </h1>
          <p className="text-sm text-slate-300 mt-2 text-pretty">
            The app hit an unexpected error while rendering. You can reload the page, or reset
            saved wallet cards, hidden spots, and filters if stored browser data is corrupted.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-sm font-semibold text-slate-950 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-900"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-sm font-semibold text-slate-100 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Reset Storage &amp; Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
