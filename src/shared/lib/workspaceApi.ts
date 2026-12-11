import type { Assignment, Equipment, HistoryEntry } from '../../types';

export interface WorkspaceState {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
}

export type WorkspaceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; conflict?: boolean; enroll?: boolean };

/** Libera este aparelho na versão publicada (o servidor grava um cookie HttpOnly). */
export async function enrollDevice(code: string): Promise<WorkspaceResult<null>> {
  try {
    const response = await fetch('/api/balcao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ChromeControl': 'workspace' },
      body: JSON.stringify({ code }),
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (response.headers.get('content-type')?.includes('application/json')) {
      return await response.json() as WorkspaceResult<null>;
    }
  } catch {
    // Sem resposta: cai na mensagem genérica abaixo.
  }
  return { ok: false, error: 'Não foi possível falar com o servidor. Tente novamente.' };
}

export async function requestWorkspace<T>(
  action: string,
  input?: unknown,
  signal?: AbortSignal
): Promise<WorkspaceResult<T>> {
  try {
    const response = await fetch('/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ChromeControl': 'workspace' },
      body: JSON.stringify({ action, input }),
      cache: 'no-store',
      signal,
    });
    if (response.headers.get('content-type')?.includes('application/json')) {
      return await response.json() as WorkspaceResult<T>;
    }
  } catch {
    // A write may have reached Postgres before the connection dropped.
  }
  return {
    ok: false,
    error: 'A conexão foi interrompida. Confira os dados atualizados antes de tentar novamente.',
  };
}

export async function getCustodyImage(path: string): Promise<string | null> {
  const result = await requestWorkspace<string>('media', { path });
  return result.ok ? result.data : null;
}
