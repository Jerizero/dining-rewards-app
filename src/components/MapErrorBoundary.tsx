import React from 'react';
import { TriangleAlert, List, RefreshCw } from 'lucide-react';

export interface MapErrorBoundaryProps {
  children: React.ReactNode;
  onReturnToList: () => void;
  onReload?: () => void;
}

interface MapErrorBoundaryState {
  hasError: boolean;
}

export class MapErrorBoundary extends React.Component<
  MapErrorBoundaryProps,
  MapErrorBoundaryState
> {
  constructor(props: MapErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): MapErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('MapErrorBoundary caught an error loading map view:', error, errorInfo);
  }

  private handleReturnToList = (): void => {
    this.setState({ hasError: false });
    this.props.onReturnToList();
  };

  private handleReload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
    } else {
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="w-full h-[calc(100dvh-14.5rem)] min-h-[460px] sm:min-h-[540px] rounded-xl border border-slate-800 bg-[#0b111c] flex items-center justify-center p-6"
      >
        <div className="w-full max-w-md rounded-2xl bg-[#111622] border border-slate-700/90 p-6 text-center shadow-2xl">
          <div className="w-11 h-11 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto mb-4">
            <TriangleAlert className="w-5 h-5 text-amber-400" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-white text-balance">
            Couldn&apos;t load the map
          </h2>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed text-pretty">
            The interactive map failed to load. You may be offline or running an older version of
            the app.
          </p>
          <div className="mt-5 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={this.handleReturnToList}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-9 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-semibold text-slate-950 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              Return to List
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-9 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
