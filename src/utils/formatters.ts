import {
  Assignment,
  Equipment,
  EquipmentStatus,
  EquipmentType,
  IncompleteTag,
  LoanReason,
  ProfileType,
} from '../types';

/**
 * Formata um número ou string de código preservando pelo menos 3 dígitos (ex: 1 -> 001, 650 -> 650).
 */
export function formatCode3(value: number | string): string {
  const digits = String(value).replace(/\D/g, '');
  if (!digits) return '';
  const num = parseInt(digits, 10);
  if (Number.isNaN(num)) return '';
  return String(num).padStart(3, '0');
}

/**
 * Analisa texto lido de QR Code ou digitado manualmente (ex: "CB-012", "CAR-650", "12").
 */
export function parseScannedCode(raw: string): {
  code: string;
  detectedType: EquipmentType | null;
  valid: boolean;
} {
  const upper = raw.trim().toUpperCase();
  let detectedType: EquipmentType | null = null;

  if (upper.includes('CAR') || upper.includes('CHG')) {
    detectedType = 'charger';
  } else if (upper.includes('CB') || upper.includes('CHROME')) {
    detectedType = 'chromebook';
  }

  const digits = upper.replace(/\D/g, '');
  if (!digits) {
    return { code: '', detectedType, valid: false };
  }

  const num = parseInt(digits, 10);
  if (Number.isNaN(num) || num < 1) {
    return { code: String(num || ''), detectedType, valid: false };
  }

  return {
    code: String(num).padStart(3, '0'),
    detectedType,
    valid: true,
  };
}

export function makeEquipmentId(type: EquipmentType, code: string): string {
  const norm = formatCode3(code);
  return `${type === 'chromebook' ? 'CB' : 'CAR'}-${norm}`;
}

export function getEquipmentLabel(eq: Equipment): string {
  return `${eq.type === 'chromebook' ? 'Chrome' : 'Carregador'} ${eq.code}`;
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
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'fixed_in_use':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'reserve_in_use':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'maintenance':
      return 'bg-rose-50 text-rose-700 border-rose-200';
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

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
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
  return d.toLocaleDateString('pt-BR');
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
  if (!assignment.signatureDataUrl) {
    tags.push('Falta Assinatura');
  }
  if (!assignment.photoDataUrl) {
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
