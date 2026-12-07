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
  formatStrictCode3,
  parseScannedEquipmentTag,
} from '../shared/schemas/inventory';

/**
 * Formata um código estritamente válido entre 001 e 500 (aceita também tags como "CB-012").
 */
export function formatCode3(value: number | string): string {
  if (typeof value === 'number') {
    return formatStrictCode3(value);
  }
  const direct = formatStrictCode3(value);
  if (direct) return direct;
  const parsed = parseScannedEquipmentTag(value);
  return parsed.valid ? parsed.code : '';
}

/**
 * Analisa texto lido de QR Code ou digitado manualmente (ex: "CB-012", "CAR-500", "12").
 * Valida estritamente o intervalo 001 a 500 e rejeita negativos ou dígitos soltos.
 */
export function parseScannedCode(raw: string): {
  code: string;
  detectedType: EquipmentType | null;
  valid: boolean;
} {
  return parseScannedEquipmentTag(raw);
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
