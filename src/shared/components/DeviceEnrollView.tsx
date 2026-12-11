import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';

interface DeviceEnrollViewProps {
  onSubmit: (code: string) => Promise<{ ok: boolean; error?: string }>;
}

/** Liberação única do aparelho na versão publicada: sem login, só o código do balcão. */
export const DeviceEnrollView: React.FC<DeviceEnrollViewProps> = ({ onSubmit }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!code.trim() || sending) return;
    setSending(true);
    setError(null);
    const result = await onSubmit(code);
    setSending(false);
    if (!result.ok) setError(result.error ?? 'Não foi possível liberar este aparelho.');
  }

  return (
    <main id="main-content" className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-6 py-12 text-ink">
      <div className="space-y-2">
        <KeyRound className="h-5 w-5 text-ink-2" aria-hidden="true" />
        <h1 className="text-2xl font-semibold tracking-tight">Liberar este aparelho</h1>
        <p className="text-sm text-ink-2">
          Digite o código do balcão uma vez. O aparelho fica liberado por 6 meses.
        </p>
      </div>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
        <label htmlFor="device-code" className="text-sm font-medium">Código do balcão</label>
        <input
          id="device-code"
          type="password"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={100}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'device-code-error' : undefined}
          className="min-h-11 rounded-lg border border-line bg-surface px-3 text-base tracking-widest outline-none focus-visible:ring-2 focus-visible:ring-ink"
        />
        {error && (
          <p id="device-code-error" role="alert" className="text-sm text-signal">{error}</p>
        )}
        <button
          type="submit"
          disabled={sending || !code.trim()}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-inverse px-4 text-sm font-semibold text-on-inverse transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {sending ? 'Liberando…' : 'Liberar'}
        </button>
      </form>
    </main>
  );
};
