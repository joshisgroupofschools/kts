import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { error: Error | null };

export class AppStartupErrorBoundary extends Component<Props, State> {
  props!: Props;
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('KTS application could not render:', error, info.componentStack);
  }

  private returnToSchoolChoice = () => {
    try {
      localStorage.removeItem('sfc_active_school');
      localStorage.setItem('sfc_current_view', 'LEDGER');
      localStorage.setItem('sfc_sg_sfc_current_view', 'LEDGER');
      ['2025', '2027', '3025', '3027', '1111'].forEach((pin) => sessionStorage.removeItem(`sfc_passcode_auth_${pin}`));
      sessionStorage.removeItem('sfc_sg_login_pin');
    } catch {
      // Keep the visible recovery action available even if browser storage is blocked.
    }
    const url = new URL(window.location.href);
    url.searchParams.set('kts_reopen', String(Date.now()));
    window.location.replace(url.toString());
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main role="alert" className="min-h-screen flex items-center justify-center bg-slate-100 p-5 text-slate-900">
        <section className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-6 shadow-lg sm:p-8">
          <h1 className="text-xl font-extrabold text-rose-800">KTS could not open this screen</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Your student and payment records have not been changed. Return to school selection and sign in again.
          </p>
          <button type="button" onClick={this.returnToSchoolChoice} className="mt-5 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700">
            Return to school selection
          </button>
          <details className="mt-5 text-xs text-slate-500">
            <summary className="cursor-pointer font-semibold">Error details</summary>
            <pre className="mt-2 whitespace-pre-wrap break-words">{this.state.error.message}</pre>
          </details>
        </section>
      </main>
    );
  }
}
