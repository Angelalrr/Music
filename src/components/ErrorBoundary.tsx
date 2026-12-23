import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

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
    return { hasError: true, message: error?.message || 'Error inesperado en la interfaz.' };
  }

  componentDidCatch(error: Error) {
    console.error('[ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--am-bg)] px-6 text-center text-[var(--am-text)]">
          <AlertCircle className="mb-3 h-10 w-10 text-[var(--am-accent)]" strokeWidth={1.6} />
          <h1 className="text-xl font-bold tracking-tight">Algo salió mal</h1>
          <p className="mt-1.5 max-w-md text-sm text-[var(--am-text-secondary)]">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.reload();
            }}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[var(--am-accent)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--am-accent-hover)]"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={2} />
            Recargar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
