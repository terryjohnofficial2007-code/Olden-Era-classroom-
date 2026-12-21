import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Olden Era application error:', error, info.componentStack);
  }

  override render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const detail =
      this.state.error.message || 'Please reload to restore your Olden Era session.';

    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-6 shadow-lg space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-[var(--danger-text)]" />
            </div>
            <div className="min-w-0">
              <h1
                className="text-lg font-semibold text-[var(--text-primary)]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                An unexpected studio error occurred
              </h1>
              <p className="text-xs text-[var(--text-secondary)] mt-1 break-words">{detail}</p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            >
              Continue Offline
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[40px] px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload Studio</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
