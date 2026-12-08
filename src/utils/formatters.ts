import {
  Assignment,
  Equipment,
  EquipmentStatus,
  EquipmentType,
  IncompleteTag,
  LoanReason,
  ProfileType,
} from '../types';

import {
  isValidEquipmentCode,
  normalizeEquipmentCode,
  parseScannedEquipmentTag,
} from '../shared/schemas/inventory';

/**
 * Extrai e normaliza o código exibido de um equipamento (remove apenas prefixo interno CB-/CAR- se presente).
 */
export function extractEquipmentCode(value: number | string): string {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 1) return '';
    return String(value);
  }
  const stripped = String(value ?? '').trim().replace(/^(?:CB|CAR)-/i, '');
  const normalized = normalizeEquipmentCode(stripped);
  return isValidEquipmentCode(normalized) ? normalized : '';
}

/**
 * Mantida para compatibilidade; delega para extractEquipmentCode sem zero-padding nem teto de 500.
 */
export function formatCode3(value: number | string): string {
  return extractEquipmentCode(value);
}

/**
 * Compara códigos alfanuméricos em ordem natural (ex.: "2" antes de "10", "A2" antes de "A10").
 */
export function compareEquipmentCodes(a: string, b: string): number {
  return a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
}

/**
 * Analisa texto lido de QR Code, código de barras ou digitado manualmente.
 */
export function parseScannedCode(raw: string): {
  code: string;
  detectedType: EquipmentType | null;
  valid: boolean;
} {
  return parseScannedEquipmentTag(raw);
}

export function makeEquipmentId(type: EquipmentType, code: string): string {
  const norm = normalizeEquipmentCode(code);
  return `${type === 'chromebook' ? 'CB' : 'CAR'}-${norm}`;
}

export function getEquipmentLabel(eq: Equipment): string {
  return `${eq.type === 'chromebook' ? 'Chromebook' : 'Carregador'} ${eq.code}`;
}

export function getStatusLabel(status: EquipmentStatus): string {
  switch (status) {
    case 'available':
      return 'Disponível';
    case 'fixed_in_use':
      return 'Fixo em Uso';
    case 'reserve_in_use':
      return 'Reserva em Uso';
    case 'maintenance':
      return 'Em Manutenção';
  }
}

export function getStatusBadgeClasses(status: EquipmentStatus): string {
  switch (status) {
    case 'available':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70';
    case 'fixed_in_use':
      return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70';
    case 'reserve_in_use':
      return 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70';
    case 'maintenance':
      return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70';
  }
}

export function getProfileLabel(profile: ProfileType): string {
  if (profile === 'student') return 'Aluno';
  if (profile === 'staff') return 'Funcionário/Professor';
  return 'Não informado';
}

export function getReasonLabel(reason: LoanReason): string {
  switch (reason) {
    case 'fixed_kit':
      return 'Kit Fixo Anual';
    case 'fixed_broken':
      return 'Fixo quebrou / Manutenção';
    case 'forgot_home':
      return 'Esqueceu em casa';
    case 'class_single':
      return 'Uso avulso / Aula';
  }
}

const SCHOOL_TIME_ZONE = 'America/Sao_Paulo';

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    timeZone: SCHOOL_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', {
    timeZone: SCHOOL_TIME_ZONE,
  });
}

export function formatRelativeTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `há ${diffD}d`;
  return formatDateBR(iso);
}

/**
 * Calcula tags discretas de cadastro incompleto sem travar o atendimento.
 */
export function getIncompleteTags(assignment: Assignment | null | undefined): IncompleteTag[] {
  if (!assignment) return [];
  const tags: IncompleteTag[] = [];

  if (!assignment.profile) {
    tags.push('Falta Perfil');
  }
  if (assignment.profile !== 'staff' && !assignment.ra.trim()) {
    tags.push('Falta RA');
  }
  if (!assignment.classOrSector.trim()) {
    tags.push(assignment.profile === 'staff' ? 'Falta Setor' : 'Falta Turma');
  }
  if (!assignment.signatureDataUrl && !assignment.signaturePath) {
    tags.push('Falta Assinatura');
  }
  if (!assignment.photoDataUrl && !assignment.photoPath) {
    tags.push('Sem Foto');
  }

  return tags;
}

export function createId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
