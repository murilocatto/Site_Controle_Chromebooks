export type EquipmentType = 'chromebook' | 'charger';

export type EquipmentStatus =
  | 'available'
  | 'fixed_in_use'
  | 'reserve_in_use'
  | 'maintenance';

export type ProfileType = 'student' | 'staff' | '';

export type AssignmentMode = 'fixed' | 'reserve';

export type LoanReason =
  | 'fixed_kit'
  | 'fixed_broken'
  | 'forgot_home'
  | 'class_single';

export type ReturnCondition =
  | ''
  | 'good'
  | 'damaged'
  | 'missing_charger'
  | 'damaged_and_missing_charger';

export interface ReturnContractPayload {
  condition: ReturnCondition;
  chargerReturned: boolean | null;
  boxReturned?: boolean | null;
  notes: string;
  contractAccepted: boolean;
  contractVersion: string;
  signatureDataUrl: string | null;
  signatureTimestamp?: string | null;
}

export interface Equipment {
  id: string; // Composite key: "CB-<code>" or "CAR-<code>"
  code: string; // Normalized free alphanumeric code (1 to 40 chars)
  type: EquipmentType;
  status: EquipmentStatus;
  model: string;
  serialNumber: string;
  wmac?: string;
  currentAssignmentId: string | null;
  /**
   * Mantém o vínculo do dono original do kit fixo mesmo quando o equipamento
   * entra em manutenção temporária por troca com um Chromebook reserva.
   */
  fixedOwnerAssignmentId: string | null;
  /**
   * ID do Chromebook reserva atualmente vinculado a este kit fixo (quando em manutenção).
   */
  linkedReserveEquipmentId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  remoteId?: string;
  version?: number;
}

export interface Assignment {
  id: string;
  mode: AssignmentMode;
  equipmentId: string;
  chargerId: string | null;
  borrowerName: string;
  ra: string;
  classOrSector: string;
  profile: ProfileType;
  photoDataUrl: string | null;
  signatureDataUrl: string | null;
  signatureTimestamp: string | null;
  notes: string;
  reason: LoanReason;
  /**
   * Quando mode === 'reserve' e reason === 'fixed_broken', aponta para o Chrome Fixo
   * colocado automaticamente em manutenção.
   */
  linkedFixedEquipmentId: string | null;
  deliveredAt: string;
  returnedAt: string | null;
  active: boolean;
  deliveredBy: string;
  version?: number;
  photoPath?: string | null;
  signaturePath?: string | null;
  deliveryContractAccepted?: boolean;
  deliveryContractVersion?: string;
  returnCondition?: ReturnCondition;
  returnChargerReturned?: boolean | null;
  returnBoxReturned?: boolean | null;
  returnNotes?: string;
  returnContractAccepted?: boolean;
  returnContractVersion?: string;
  returnSignaturePath?: string | null;
  returnSignatureDataUrl?: string | null;
  returnSignatureTimestamp?: string | null;
  returnedBy?: string | null;
}

export type HistoryAction =
  | 'created'
  | 'batch_created'
  | 'fixed_assigned'
  | 'reserve_assigned'
  | 'returned'
  | 'reserve_returned_fixed_restored'
  | 'sent_maintenance'
  | 'maintenance_finished'
  | 'edited';

export interface HistoryEntry {
  id: string;
  timestamp: string;
  action: HistoryAction;
  equipmentId: string;
  chargerId?: string | null;
  borrowerName?: string;
  details: string;
  operator: string;
}

export interface UndoSnapshot {
  id: string;
  timestamp: string;
  description: string;
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
}

export interface ITUser {
  email: string;
  name: string;
  role: string;
}

export type IncompleteTag =
  | 'Falta Perfil'
  | 'Falta RA'
  | 'Falta Turma'
  | 'Falta Setor'
  | 'Falta Assinatura'
  | 'Sem Foto';

export type ActiveView =
  | 'dashboard'
  | 'fixed'
  | 'reserve'
  | 'inventory'
  | 'reports';
