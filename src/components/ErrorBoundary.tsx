import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Something went wrong.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#09090B] p-6 text-white">
          <div className="glass-panel max-w-md rounded-3xl p-7 text-center">
            <h1 className="text-xl font-semibold text-white">Unable to sync workspace</h1>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              A storage or permission check failed. Reload the app to reconnect cleanly.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-2xl bg-white px-5 py-2.5 text-sm font-semibold text-[#09090B]"
            >
              Reload xflow
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
