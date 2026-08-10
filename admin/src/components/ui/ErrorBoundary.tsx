import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** 'app' fills the viewport; 'route' keeps the shell around the error. */
  variant?: 'app' | 'route';
  /** Change this to clear a caught error — pass the pathname at route level. */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // TODO: wire to a real error sink when one exists.
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prev: ErrorBoundaryProps): void {
    // Navigating away from a broken route clears it, so the user isn't stuck.
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    const { error } = this.state;
    const { variant = 'route', children } = this.props;
    if (!error) return children;

    const isApp = variant === 'app';

    return (
      <div
        style={{
          minHeight: isApp ? '100vh' : '50vh',
          background: isApp ? 'var(--bg)' : undefined,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <div className="card grid" style={{ maxWidth: 520, gap: 12 }}>
          <AlertTriangle style={{ color: 'var(--bad)', width: 20, height: 20 }} />
          <h2>Something went wrong</h2>
          <div className="sm t2">
            {isApp
              ? 'The admin panel hit an unexpected error and could not continue.'
              : 'This page hit an unexpected error. The rest of the panel is still usable.'}
          </div>
          <pre
            className="card mono xs"
            style={{ maxHeight: 128, overflow: 'auto', background: 'var(--surface-1)', whiteSpace: 'pre-wrap', margin: 0 }}
          >
            {error.message}
          </pre>
          <div className="row" style={{ gap: 8 }}>
            <Button variant="secondary" onClick={() => this.setState({ error: null })}>
              <RotateCcw />
              Try again
            </Button>
            <Button onClick={() => window.location.reload()}>Reload page</Button>
          </div>
        </div>
      </div>
    );
  }
}
