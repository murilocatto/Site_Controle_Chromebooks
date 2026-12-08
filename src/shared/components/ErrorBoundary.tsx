import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { logSecurityEvent } from '../security/securityLogger';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Record structured non-PII event without exposing stack traces to the client.
    logSecurityEvent('ui.error_boundary', 'error');
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#F5F3EE] px-4 py-12 dark:bg-[#0E1116]">
          <section
            role="alert"
            className="w-full max-w-md rounded-2xl border border-[#E4DFD6] bg-white p-8 dark:border-[#242B37] dark:bg-[#151921]"
          >
            <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-[#161513] dark:text-[#F3F1EC]">
              Algo interrompeu esta tela
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#57534E] dark:text-[#9CA3AF]">
              Ocorreu um erro inesperado na interface. Recarregue a página para retomar o trabalho
              com segurança.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B1F3A] px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-[#163A6B] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B1F3A] dark:bg-[#2B7CD3] dark:hover:bg-[#3B8CE3]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Recarregar sistema
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
