import React, { useState } from 'react';
import { Laptop, Lock, Mail, ShieldCheck } from 'lucide-react';

interface LoginViewProps {
  onLogin: (email: string, password: string) => { ok: boolean; error?: string };
}

export const LoginView: React.FC<LoginViewProps> = ({ onLogin }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const res = onLogin(email, password);
    if (!res.ok) {
      setError(res.error ?? 'Falha ao autenticar.');
    }
    setSubmitting(false);
  };

  const fillDemoCredentials = () => {
    setEmail('ti@anglopinda.com.br');
    setPassword('***REMOVIDO***');
    setError(null);
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-anglo-navy via-anglo-blue to-slate-900 px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 text-center text-white">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/10 shadow-lg ring-1 ring-white/20 backdrop-blur">
            <Laptop className="h-9 w-9 text-white" />
          </div>
          <span className="inline-block rounded-full bg-anglo-red px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
            Setor de TI — Unidade Única
          </span>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight">
            Colégio Anglo Emílio Ribas
          </h1>
          <p className="text-sm text-blue-100">
            Anglo Pindamonhangaba • Controle de Chromebooks e Carregadores
          </p>
        </div>

        <div className="overflow-hidden rounded-3xl bg-white shadow-2xl">
          <div className="h-1.5 w-full bg-anglo-red" />
          <form onSubmit={handleSubmit} className="space-y-4 p-6 sm:p-8">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Acesso da Equipe de TI</h2>
              <p className="text-xs text-slate-500">
                Entre com seu e-mail institucional para gerenciar entregas e inventário.
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                E-mail da TI
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ti@anglopinda.com.br"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Senha</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-anglo-navy py-3 text-sm font-bold text-white shadow-md transition hover:bg-anglo-blue active:scale-[0.99] disabled:opacity-50"
            >
              {submitting ? 'Entrando...' : 'Entrar no Sistema'}
            </button>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <ShieldCheck className="h-4 w-4 text-anglo-blue" />
                  Acesso Inicial da TI
                </span>
                <button
                  type="button"
                  onClick={fillDemoCredentials}
                  className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-anglo-blue shadow-sm ring-1 ring-slate-200 transition hover:bg-blue-50"
                >
                  Preencher acesso
                </button>
              </div>
              <p className="mt-1.5 font-mono text-[11px] text-slate-600">
                E-mail: <strong>ti@anglopinda.com.br</strong>
                <br />
                Senha: <strong>***REMOVIDO***</strong>
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
