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
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('WaveChord ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-white dark:bg-[#050507] text-zinc-950 dark:text-zinc-100 p-6">
          <div className="max-w-md w-full rounded-2xl border border-black/10 dark:border-zinc-800 bg-[#f4f4f7] dark:bg-zinc-950 p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-3 text-amber-600 dark:text-amber-500">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-100">
                Playback interface interrupted
              </h2>
            </div>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-medium text-zinc-950 hover:bg-amber-400 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload WaveChord
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
