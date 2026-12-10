import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  deliverEquipmentInputSchema,
  maintenanceNoteSchema,
  returnEquipmentInputSchema,
  updateAssignmentInputSchema,
  uuidSchema,
  type DeliverEquipmentInput,
  type UpdateAssignmentInput,
} from '../../shared/schemas/delivery';
import type {
  Assignment,
  AssignmentMode,
  Equipment,
  HistoryAction,
  HistoryEntry,
  LoanReason,
  ProfileType,
  ReturnCondition,
  ReturnContractPayload,
} from '../../types';
import { extractEquipmentCode } from '../../utils/formatters';
import {
  mapRemoteRowToEquipment,
  type RemoteEquipmentRow,
} from '../inventory/inventoryRepository';
import {
  deleteCustodyMediaPaths,
  uploadCustodyMedia,
} from './custodyMediaService';

export interface RemoteAssignmentRow {
  id: string;
  equipment_id: string;
  charger_id: string | null;
  linked_fixed_equipment_id: string | null;
  borrower_name: string;
  ra: string;
  class_or_sector: string;
  profile_type: 'student' | 'teacher' | 'staff' | '';
  mode: AssignmentMode;
  reason: LoanReason;
  active: boolean;
  photo_path: string | null;
  signature_path: string | null;
  signature_timestamp: string | null;
  notes: string;
  delivered_by: string;
  returned_at: string | null;
  retention_expires_at: string | null;
  client_mutation_id: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  delivery_contract_accepted?: boolean;
  delivery_contract_version?: string;
  return_condition?: ReturnCondition;
  return_charger_returned?: boolean | null;
  return_box_returned?: boolean | null;
  return_notes?: string;
  return_contract_accepted?: boolean;
  return_contract_version?: string;
  return_signature_path?: string | null;
  return_signature_timestamp?: string | null;
  returned_by?: string | null;
}

export interface RemoteDetailedAuditLogRow {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  entity: string;
  entity_id: string;
  action: 'INSERT' | 'UPDATE' | 'SOFT_DELETE';
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
}

export type DeliveryMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; conflict?: boolean };

export interface HydratedEquipment extends Equipment {
  version: number;
  remoteId: string;
}

export interface HydratedAssignment extends Assignment {
  version: number;
  remoteEquipmentId: string;
  remoteChargerId: string | null;
  remoteLinkedFixedEquipmentId: string | null;
  photoPath: string | null;
  signaturePath: string | null;
  returnSignaturePath: string | null;
}

export interface HydratedRemoteState {
  equipments: HydratedEquipment[];
  assignments: HydratedAssignment[];
  history: HistoryEntry[];
  remoteEquipmentIdByTag: Map<string, string>;
  remoteAssignmentById: Map<string, HydratedAssignment>;
}

const ASSIGNMENT_SELECT_COLUMNS =
  'id, equipment_id, charger_id, linked_fixed_equipment_id, borrower_name, ra, class_or_sector, profile_type, mode, reason, active, photo_path, signature_path, signature_timestamp, notes, delivered_by, returned_at, retention_expires_at, client_mutation_id, version, deleted_at, created_at, updated_at, delivery_contract_accepted, delivery_contract_version, return_condition, return_charger_returned, return_box_returned, return_notes, return_contract_accepted, return_contract_version, return_signature_path, return_signature_timestamp, returned_by';

interface SupabaseLikeError {
  code?: string;
  message?: string;
}

const NETWORK_ERROR_REGEX =
  /(failed to fetch|networkerror|network request failed|load failed|offline)/i;

function extractNetworkErrorMessage(err: unknown): string | null {
  const msg =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
          ? (err as { message: string }).message
          : '';
  return msg && NETWORK_ERROR_REGEX.test(msg) ? msg : null;
}

function mapRpcError<T>(
  error: SupabaseLikeError | null | undefined,
  fallbackMessage: string
): DeliveryMutationResult<T> {
  if (!error) {
    return { ok: false, error: fallbackMessage };
  }

  const networkMsg = extractNetworkErrorMessage(error);
  if (networkMsg) {
    return { ok: false, error: networkMsg };
  }

  if (error.code === '40001') {
    return {
      ok: false,
      conflict: true,
      error:
        error.message ||
        'Conflito de versão ou disponibilidade: outro operador alterou este registro.',
    };
  }

  if (error.code === '42501') {
    return {
      ok: false,
      error: 'Permissão insuficiente para executar esta operação.',
    };
  }

  if (error.code === 'P0002') {
    return {
      ok: false,
      error: 'Registro não encontrado ou já encerrado.',
    };
  }

  if (error.code === '22023') {
    return {
      ok: false,
      error: error.message || 'Dados inválidos informados na operação.',
    };
  }

  return { ok: false, error: fallbackMessage };
}

function normalizeRemoteProfileType(
  profileType: RemoteAssignmentRow['profile_type']
): ProfileType {
  if (profileType === 'teacher') return 'staff';
  return profileType;
}

function readStringField(
  record: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  if (!record) return null;
  const val = record[key];
  return typeof val === 'string' ? val : null;
}

function readBooleanField(
  record: Record<string, unknown> | null | undefined,
  key: string
): boolean | null {
  if (!record) return null;
  const val = record[key];
  return typeof val === 'boolean' ? val : null;
}

function mapAuditLogToHistoryEntry(
  log: RemoteDetailedAuditLogRow,
  equipmentTagByUuid: Map<string, string>
): HistoryEntry | null {
  const operator = log.actor_email ?? log.actor_id ?? 'sistema';
  const before = log.before_data;
  const after = log.after_data;

  if (log.entity === 'equipments') {
    const tag =
      readStringField(after, 'tag') ??
      readStringField(before, 'tag') ??
      log.entity_id;
    const displayCode =
      readStringField(after, 'code') ??
      readStringField(before, 'code') ??
      (extractEquipmentCode(tag) || tag);

    let action: HistoryAction = 'edited';
    let details = `Equipamento ${displayCode} atualizado.`;

    if (log.action === 'INSERT') {
      action = 'created';
      details = `Equipamento ${displayCode} cadastrado no inventário.`;
    } else if (log.action === 'SOFT_DELETE') {
      action = 'edited';
      details = `Equipamento ${displayCode} excluído do inventário.`;
    } else {
      const beforeStatus = readStringField(before, 'status');
      const afterStatus = readStringField(after, 'status');
      const afterNotes = readStringField(after, 'notes')?.trim();
      if (afterStatus === 'maintenance' && beforeStatus !== 'maintenance') {
        action = 'sent_maintenance';
        details = `Enviado para manutenção${afterNotes ? `: ${afterNotes}` : '.'}`;
      } else if (beforeStatus === 'maintenance' && afterStatus !== 'maintenance') {
        action = 'maintenance_finished';
        details = `Manutenção concluída (${displayCode}).`;
      }
    }

    return {
      id: log.id,
      timestamp: log.created_at,
      action,
      equipmentId: tag,
      details,
      operator,
    };
  }

  if (log.entity === 'assignments') {
    const eqUuid =
      readStringField(after, 'equipment_id') ??
      readStringField(before, 'equipment_id');
    const eqTag = (eqUuid ? equipmentTagByUuid.get(eqUuid) : undefined) ?? eqUuid ?? 'SYSTEM';
    const eqDisplay = extractEquipmentCode(eqTag) || eqTag;
    const chUuid =
      readStringField(after, 'charger_id') ??
      readStringField(before, 'charger_id');
    const chTag = chUuid ? equipmentTagByUuid.get(chUuid) ?? null : null;
    const chDisplay = chTag ? extractEquipmentCode(chTag) || chTag : null;
    const borrowerName =
      readStringField(after, 'borrower_name') ??
      readStringField(before, 'borrower_name') ??
      undefined;

    let action: HistoryAction = 'edited';
    let details = `Cadastro atualizado${borrowerName ? ` para ${borrowerName}` : ''} (${eqDisplay}).`;

    if (log.action === 'INSERT') {
      const mode = readStringField(after, 'mode');
      action = mode === 'fixed' ? 'fixed_assigned' : 'reserve_assigned';
      details = `${mode === 'fixed' ? 'Entrega de Kit Fixo' : 'Empréstimo Reserva'}: ${eqDisplay}${chDisplay ? ` + ${chDisplay}` : ''}${borrowerName ? ` para ${borrowerName}` : ''}.`;
    } else if (log.action === 'SOFT_DELETE') {
      action = 'edited';
      details = `Vínculo de ${borrowerName ?? eqDisplay} excluído.`;
    } else {
      const wasActive = readBooleanField(before, 'active');
      const isActive = readBooleanField(after, 'active');
      if (wasActive === true && isActive === false) {
        const linkedFixedUuid = readStringField(after, 'linked_fixed_equipment_id');
        action = linkedFixedUuid ? 'reserve_returned_fixed_restored' : 'returned';
        details = `Devolução de ${eqDisplay}${chDisplay ? ` + ${chDisplay}` : ''}${borrowerName ? ` por ${borrowerName}` : ''}.`;
      }
    }

    return {
      id: log.id,
      timestamp: log.created_at,
      action,
      equipmentId: eqTag,
      chargerId: chTag,
      borrowerName,
      details,
      operator,
    };
  }

  return null;
}

const ASSIGNMENTS_PAGE_SIZE = 1000;
const MAX_ASSIGNMENTS_PAGES = 50;

export async function listRemoteAssignments(
  client: SupabaseClient
): Promise<{ ok: true; data: RemoteAssignmentRow[] } | { ok: false; error: string }> {
  const allRows: RemoteAssignmentRow[] = [];

  for (let page = 0; page < MAX_ASSIGNMENTS_PAGES; page += 1) {
    const from = page * ASSIGNMENTS_PAGE_SIZE;
    const to = from + ASSIGNMENTS_PAGE_SIZE - 1;
    const { data, error } = await client
      .from('assignments')
      .select(ASSIGNMENT_SELECT_COLUMNS)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      return { ok: false, error: 'Não foi possível carregar os registros de entregas.' };
    }

    const batch = (data ?? []) as RemoteAssignmentRow[];
    allRows.push(...batch);
    if (batch.length < ASSIGNMENTS_PAGE_SIZE) {
      break;
    }
  }

  return { ok: true, data: allRows };
}

export async function listRecentRemoteAuditLogs(
  client: SupabaseClient,
  limit = 100
): Promise<{ ok: true; data: RemoteDetailedAuditLogRow[] } | { ok: false; error: string }> {
  const safeLimit = Math.max(1, Math.min(limit, 500));
  const { data, error } = await client
    .from('audit_logs')
    .select('id, actor_id, actor_email, entity, entity_id, action, before_data, after_data, created_at')
    .in('entity', ['equipments', 'assignments'])
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (error) {
    return { ok: false, error: 'Não foi possível carregar o histórico de auditoria.' };
  }

  return { ok: true, data: (data ?? []) as RemoteDetailedAuditLogRow[] };
}

/**
 * Pure state hydrator deriving `currentAssignmentId`, `fixedOwnerAssignmentId`,
 * `linkedReserveEquipmentId`, `version`, and audit history from remote rows.
 */
export function hydrateRemoteState(
  equipments: RemoteEquipmentRow[],
  assignments: RemoteAssignmentRow[],
  auditLogs: RemoteDetailedAuditLogRow[] = []
): HydratedRemoteState {
  const remoteEquipmentIdByTag = new Map<string, string>();
  const equipmentTagByUuid = new Map<string, string>();

  for (const eq of equipments) {
    if (eq.deleted_at) continue;
    remoteEquipmentIdByTag.set(eq.tag, eq.id);
    equipmentTagByUuid.set(eq.id, eq.tag);
  }

  const deliveredByEmailByAssignmentId = new Map<string, string>();
  for (const log of auditLogs) {
    if (log.entity === 'assignments' && log.action === 'INSERT' && log.actor_email) {
      deliveredByEmailByAssignmentId.set(log.entity_id, log.actor_email);
    }
  }

  const activeAssignmentByEqUuid = new Map<string, string>();
  const activeFixedOwnerByEqUuid = new Map<string, string>();
  const linkedReserveTagByFixedUuid = new Map<string, string>();

  const hydratedAssignments: HydratedAssignment[] = [];
  const remoteAssignmentById = new Map<string, HydratedAssignment>();

  for (const row of assignments) {
    if (row.deleted_at) continue;

    const eqTag = equipmentTagByUuid.get(row.equipment_id) ?? row.equipment_id;
    const chargerTag = row.charger_id
      ? equipmentTagByUuid.get(row.charger_id) ?? row.charger_id
      : null;
    const linkedFixedTag = row.linked_fixed_equipment_id
      ? equipmentTagByUuid.get(row.linked_fixed_equipment_id) ?? row.linked_fixed_equipment_id
      : null;

    const mapped: HydratedAssignment = {
      id: row.id,
      mode: row.mode,
      equipmentId: eqTag,
      chargerId: chargerTag,
      borrowerName: row.borrower_name,
      ra: row.ra,
      classOrSector: row.class_or_sector,
      profile: normalizeRemoteProfileType(row.profile_type),
      photoDataUrl: null,
      signatureDataUrl: null,
      signatureTimestamp: row.signature_timestamp,
      notes: row.notes,
      reason: row.reason,
      linkedFixedEquipmentId: linkedFixedTag,
      deliveredAt: row.created_at,
      returnedAt: row.returned_at,
      active: row.active,
      deliveredBy:
        deliveredByEmailByAssignmentId.get(row.id) ?? row.delivered_by,
      version: row.version,
      remoteEquipmentId: row.equipment_id,
      remoteChargerId: row.charger_id,
      remoteLinkedFixedEquipmentId: row.linked_fixed_equipment_id,
      photoPath: row.photo_path,
      signaturePath: row.signature_path,
      deliveryContractAccepted: row.delivery_contract_accepted ?? false,
      deliveryContractVersion: row.delivery_contract_version ?? '',
      returnCondition: row.return_condition ?? '',
      returnChargerReturned: row.return_charger_returned ?? null,
      returnBoxReturned: row.return_box_returned ?? null,
      returnNotes: row.return_notes ?? '',
      returnContractAccepted: row.return_contract_accepted ?? false,
      returnContractVersion: row.return_contract_version ?? '',
      returnSignaturePath: row.return_signature_path ?? null,
      returnSignatureDataUrl: null,
      returnSignatureTimestamp: row.return_signature_timestamp ?? null,
      returnedBy: row.returned_by ?? null,
    };

    hydratedAssignments.push(mapped);
    remoteAssignmentById.set(mapped.id, mapped);

    if (row.active) {
      if (!activeAssignmentByEqUuid.has(row.equipment_id)) {
        activeAssignmentByEqUuid.set(row.equipment_id, row.id);
      }
      if (row.mode === 'fixed' && !activeFixedOwnerByEqUuid.has(row.equipment_id)) {
        activeFixedOwnerByEqUuid.set(row.equipment_id, row.id);
      }

      if (row.charger_id) {
        if (!activeAssignmentByEqUuid.has(row.charger_id)) {
          activeAssignmentByEqUuid.set(row.charger_id, row.id);
        }
        if (row.mode === 'fixed' && !activeFixedOwnerByEqUuid.has(row.charger_id)) {
          activeFixedOwnerByEqUuid.set(row.charger_id, row.id);
        }
      }

      if (row.mode === 'reserve' && row.linked_fixed_equipment_id) {
        const reserveTag = equipmentTagByUuid.get(row.equipment_id);
        if (reserveTag && !linkedReserveTagByFixedUuid.has(row.linked_fixed_equipment_id)) {
          linkedReserveTagByFixedUuid.set(row.linked_fixed_equipment_id, reserveTag);
        }
      }
    }
  }

  const hydratedEquipments: HydratedEquipment[] = equipments
    .filter((row) => !row.deleted_at)
    .map((row) => {
      const base = mapRemoteRowToEquipment(row);
      const currentAssignmentId =
        row.status === 'available'
          ? null
          : activeAssignmentByEqUuid.get(row.id) ?? null;
      const fixedOwnerAssignmentId =
        row.status === 'fixed_in_use' || row.status === 'maintenance'
          ? activeFixedOwnerByEqUuid.get(row.id) ?? null
          : null;
      const linkedReserveEquipmentId =
        row.status === 'maintenance'
          ? linkedReserveTagByFixedUuid.get(row.id) ?? null
          : null;

      return {
        ...base,
        currentAssignmentId,
        fixedOwnerAssignmentId,
        linkedReserveEquipmentId,
        version: row.version,
        remoteId: row.id,
      };
    });

  const history: HistoryEntry[] = [];
  for (const log of auditLogs) {
    const entry = mapAuditLogToHistoryEntry(log, equipmentTagByUuid);
    if (entry) {
      history.push(entry);
    }
  }

  return {
    equipments: hydratedEquipments,
    assignments: hydratedAssignments,
    history,
    remoteEquipmentIdByTag,
    remoteAssignmentById,
  };
}

/**
 * Uploads any pending custody media (photo/signature) and calls `deliver_equipment` RPC.
 * Rolls back newly uploaded Storage files if the RPC fails so no orphan media remains.
 */
export async function deliverRemoteEquipment(
  client: SupabaseClient,
  input: DeliverEquipmentInput
): Promise<DeliveryMutationResult<string>> {
  const parsed = deliverEquipmentInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para entrega.',
    };
  }

  const data = parsed.data;
  if (data.clientMutationId) {
    const { data: existing } = await client
      .from('assignments')
      .select('id')
      .eq('client_mutation_id', data.clientMutationId)
      .is('deleted_at', null)
      .maybeSingle();

    if (existing?.id) {
      return { ok: true, data: existing.id };
    }
  }

  const uploadedPaths: string[] = [];
  const assignmentMediaId = crypto.randomUUID();
  const clientMutationId = data.clientMutationId ?? crypto.randomUUID();

  let photoPath: string | null = data.photoPath ?? null;
  let signaturePath: string | null = data.signaturePath ?? null;

  if (data.photoDataUrl) {
    const uploadPhoto = await uploadCustodyMedia(
      client,
      assignmentMediaId,
      'photo',
      data.photoDataUrl
    );
    if (!uploadPhoto.ok) {
      return { ok: false, error: uploadPhoto.error };
    }
    photoPath = uploadPhoto.path;
    uploadedPaths.push(uploadPhoto.path);
  }

  if (data.signatureDataUrl) {
    const uploadSignature = await uploadCustodyMedia(
      client,
      assignmentMediaId,
      'signature',
      data.signatureDataUrl
    );
    if (!uploadSignature.ok) {
      if (uploadedPaths.length > 0) {
        await deleteCustodyMediaPaths(client, uploadedPaths);
      }
      return { ok: false, error: uploadSignature.error };
    }
    signaturePath = uploadSignature.path;
    uploadedPaths.push(uploadSignature.path);
  }

  const signatureTimestamp = signaturePath
    ? data.signatureTimestamp ?? new Date().toISOString()
    : null;

  try {
    const { data: assignmentId, error } = await client.rpc('deliver_equipment', {
      p_mode: data.mode,
      p_equipment_code: data.equipmentCode,
      p_charger_code: data.chargerCode?.trim() ? data.chargerCode.trim() : null,
      p_borrower_name: data.borrowerName,
      p_ra: data.ra,
      p_class_or_sector: data.classOrSector,
      p_profile_type: data.profileType,
      p_reason: data.mode === 'fixed' ? 'fixed_kit' : data.reason,
      p_linked_fixed_code: data.linkedFixedCode?.trim()
        ? data.linkedFixedCode.trim()
        : null,
      p_notes: data.notes,
      p_photo_path: photoPath,
      p_signature_path: signaturePath,
      p_signature_timestamp: signatureTimestamp,
      p_client_mutation_id: clientMutationId,
      p_expected_equipment_version: data.expectedEquipmentVersion ?? null,
      p_expected_charger_version: data.expectedChargerVersion ?? null,
      p_delivery_contract_accepted: data.deliveryContractAccepted ?? false,
      p_delivery_contract_version: data.deliveryContractVersion ?? '',
    });

    if (error || typeof assignmentId !== 'string') {
      if (uploadedPaths.length > 0) {
        await deleteCustodyMediaPaths(client, uploadedPaths);
      }
      return mapRpcError(error, 'Não foi possível concluir a entrega no servidor.');
    }

    return { ok: true, data: assignmentId };
  } catch (err) {
    if (uploadedPaths.length > 0) {
      await deleteCustodyMediaPaths(client, uploadedPaths);
    }
    const networkMsg = extractNetworkErrorMessage(err);
    if (networkMsg) {
      return { ok: false, error: networkMsg };
    }
    return { ok: false, error: 'Erro inesperado ao registrar entrega no servidor.' };
  }
}

export async function returnRemoteEquipment(
  client: SupabaseClient,
  equipmentUuid: string,
  restoreFixed = true,
  expectedVersion: number | null = null,
  returnContract?: ReturnContractPayload,
  mode?: AssignmentMode
): Promise<DeliveryMutationResult<string>> {
  const parsed = returnEquipmentInputSchema.safeParse({
    equipmentId: equipmentUuid,
    ...(mode ? { mode } : {}),
    restoreFixed,
    expectedVersion,
    returnCondition: returnContract?.condition ?? '',
    returnChargerReturned: returnContract?.chargerReturned ?? null,
    returnBoxReturned: returnContract?.boxReturned ?? null,
    returnNotes: returnContract?.notes ?? '',
    returnContractAccepted: returnContract?.contractAccepted ?? false,
    returnContractVersion: returnContract?.contractVersion ?? '',
    returnSignatureDataUrl: returnContract?.signatureDataUrl ?? null,
    returnSignatureTimestamp: returnContract?.signatureTimestamp ?? null,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para devolução.',
    };
  }

  const input = parsed.data;
  const uploadedPaths: string[] = [];
  let returnSignaturePath: string | null = input.returnSignaturePath ?? null;

  if (
    returnContract?.signatureDataUrl != null &&
    returnContract.signatureDataUrl !== ''
  ) {
    const uploadSig = await uploadCustodyMedia(
      client,
      crypto.randomUUID(),
      'return_signature',
      input.returnSignatureDataUrl ?? returnContract.signatureDataUrl
    );
    if (!uploadSig.ok) {
      return { ok: false, error: uploadSig.error };
    }
    returnSignaturePath = uploadSig.path;
    uploadedPaths.push(uploadSig.path);
  }

  const returnSignatureTimestamp = returnSignaturePath
    ? input.returnSignatureTimestamp ?? new Date().toISOString()
    : null;

  try {
    const { data, error } = await client.rpc('return_equipment', {
      p_equipment_id: input.equipmentId,
      p_restore_fixed: input.restoreFixed,
      p_expected_version: input.expectedVersion ?? null,
      p_return_condition: input.returnCondition,
      p_return_charger_returned: input.returnChargerReturned,
      p_return_notes: input.returnNotes,
      p_return_contract_accepted: input.returnContractAccepted,
      p_return_contract_version: input.returnContractVersion,
      p_return_signature_path: returnSignaturePath,
      p_return_signature_timestamp: returnSignatureTimestamp,
      p_return_box_returned: input.returnBoxReturned,
    });

    if (error || typeof data !== 'string') {
      if (uploadedPaths.length > 0) {
        await deleteCustodyMediaPaths(client, uploadedPaths);
      }
      return mapRpcError(error, 'Não foi possível registrar a devolução no servidor.');
    }

    return { ok: true, data };
  } catch (err) {
    if (uploadedPaths.length > 0) {
      await deleteCustodyMediaPaths(client, uploadedPaths);
    }
    const networkMsg = extractNetworkErrorMessage(err);
    if (networkMsg) {
      return { ok: false, error: networkMsg };
    }
    return { ok: false, error: 'Erro inesperado ao registrar devolução no servidor.' };
  }
}

export async function sendRemoteToMaintenance(
  client: SupabaseClient,
  equipmentUuid: string,
  reasonNote = '',
  expectedVersion: number | null = null
): Promise<DeliveryMutationResult<string>> {
  const parsedId = uuidSchema.safeParse(equipmentUuid);
  if (!parsedId.success) {
    return { ok: false, error: 'Identificador de equipamento inválido.' };
  }

  const parsedNote = maintenanceNoteSchema.safeParse(reasonNote);
  if (!parsedNote.success) {
    return {
      ok: false,
      error: parsedNote.error.issues[0]?.message ?? 'Observação de manutenção inválida.',
    };
  }

  const { data, error } = await client.rpc('send_to_maintenance', {
    p_equipment_id: parsedId.data,
    p_reason_note: parsedNote.data,
    p_expected_version: expectedVersion,
  });

  if (error || typeof data !== 'string') {
    return mapRpcError(error, 'Não foi possível enviar o equipamento para manutenção.');
  }

  return { ok: true, data };
}

export async function finishRemoteMaintenance(
  client: SupabaseClient,
  equipmentUuid: string,
  returnToFixedOwner = true,
  expectedVersion: number | null = null
): Promise<DeliveryMutationResult<string>> {
  const parsedId = uuidSchema.safeParse(equipmentUuid);
  if (!parsedId.success) {
    return { ok: false, error: 'Identificador de equipamento inválido.' };
  }

  const { data, error } = await client.rpc('finish_maintenance', {
    p_equipment_id: parsedId.data,
    p_return_to_fixed_owner: returnToFixedOwner,
    p_expected_version: expectedVersion,
  });

  if (error || typeof data !== 'string') {
    return mapRpcError(error, 'Não foi possível concluir a manutenção no servidor.');
  }

  return { ok: true, data };
}

function extractUpdateAssignmentResult(
  raw: unknown
): { assignmentId: string; replacedPaths: string[] } | null {
  if (typeof raw === 'string') {
    return { assignmentId: raw, replacedPaths: [] };
  }

  const row = Array.isArray(raw) ? raw[0] : raw;
  if (row && typeof row === 'object') {
    const record = row as { assignment_id?: unknown; replaced_paths?: unknown };
    if (typeof record.assignment_id === 'string') {
      const replacedPaths = Array.isArray(record.replaced_paths)
        ? record.replaced_paths.filter((item): item is string => typeof item === 'string')
        : [];
      return { assignmentId: record.assignment_id, replacedPaths };
    }
  }

  return null;
}

/**
 * Uploads any newly captured photo/signature data URL and updates assignment details via RPC.
 * Rolls back newly uploaded Storage files if the RPC fails, and removes replaced Storage files after commit.
 */
export async function updateRemoteAssignmentDetails(
  client: SupabaseClient,
  input: UpdateAssignmentInput
): Promise<DeliveryMutationResult<string>> {
  const parsed = updateAssignmentInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para edição do vínculo.',
    };
  }

  const data = parsed.data;
  const uploadedPaths: string[] = [];
  const mediaFolderUuid = crypto.randomUUID();

  let photoPath: string | null = data.photoPath ?? null;
  let signaturePath: string | null = data.signaturePath ?? null;

  if (data.photoDataUrl) {
    if (!data.photoDataUrl.startsWith('data:image/')) {
      return { ok: false, error: 'Formato de foto inválido para envio.' };
    }
    const uploadPhoto = await uploadCustodyMedia(
      client,
      mediaFolderUuid,
      'photo',
      data.photoDataUrl
    );
    if (!uploadPhoto.ok) {
      return { ok: false, error: uploadPhoto.error };
    }
    photoPath = uploadPhoto.path;
    uploadedPaths.push(uploadPhoto.path);
  }

  if (data.signatureDataUrl) {
    if (!data.signatureDataUrl.startsWith('data:image/')) {
      if (uploadedPaths.length > 0) {
        await deleteCustodyMediaPaths(client, uploadedPaths);
      }
      return { ok: false, error: 'Formato de assinatura inválido para envio.' };
    }
    const uploadSignature = await uploadCustodyMedia(
      client,
      mediaFolderUuid,
      'signature',
      data.signatureDataUrl
    );
    if (!uploadSignature.ok) {
      if (uploadedPaths.length > 0) {
        await deleteCustodyMediaPaths(client, uploadedPaths);
      }
      return { ok: false, error: uploadSignature.error };
    }
    signaturePath = uploadSignature.path;
    uploadedPaths.push(uploadSignature.path);
  }

  const signatureTimestamp = signaturePath
    ? data.signatureTimestamp ?? new Date().toISOString()
    : null;

  try {
    const { data: rpcData, error } = await client.rpc('update_assignment_details', {
      p_assignment_id: data.assignmentId,
      p_borrower_name: data.borrowerName,
      p_ra: data.ra,
      p_class_or_sector: data.classOrSector,
      p_profile_type: data.profileType,
      p_charger_code: data.chargerCode?.trim() ? data.chargerCode.trim() : null,
      p_notes: data.notes,
      p_photo_path: photoPath,
      p_signature_path: signaturePath,
      p_signature_timestamp: signatureTimestamp,
      p_expected_version: data.expectedVersion ?? null,
    });

    const parsedResult = error ? null : extractUpdateAssignmentResult(rpcData);

    if (error || !parsedResult) {
      if (uploadedPaths.length > 0) {
        await deleteCustodyMediaPaths(client, uploadedPaths);
      }
      return mapRpcError(error, 'Não foi possível atualizar o registro de entrega.');
    }

    if (parsedResult.replacedPaths.length > 0) {
      try {
        await deleteCustodyMediaPaths(client, parsedResult.replacedPaths);
      } catch {
        // DB update already committed; ignore best-effort cleanup failure
      }
    }

    return { ok: true, data: parsedResult.assignmentId };
  } catch (err) {
    if (uploadedPaths.length > 0) {
      await deleteCustodyMediaPaths(client, uploadedPaths);
    }
    const networkMsg = extractNetworkErrorMessage(err);
    if (networkMsg) {
      return { ok: false, error: networkMsg };
    }
    return { ok: false, error: 'Erro inesperado ao atualizar registro no servidor.' };
  }
}

export async function softDeleteRemoteAssignment(
  client: SupabaseClient,
  assignmentUuid: string
): Promise<DeliveryMutationResult<string>> {
  const parsedId = uuidSchema.safeParse(assignmentUuid);
  if (!parsedId.success) {
    return { ok: false, error: 'Identificador do vínculo inválido.' };
  }

  const { data, error } = await client.rpc('soft_delete_assignment', {
    p_assignment_id: parsedId.data,
  });

  if (error || typeof data !== 'string') {
    return mapRpcError(error, 'Não foi possível excluir o registro de entrega.');
  }

  return { ok: true, data };
}

export async function purgeExpiredRemoteCustodyMedia(
  client: SupabaseClient
): Promise<DeliveryMutationResult<string[]>> {
  const { data, error } = await client.rpc('purge_expired_custody_media');
  if (error) {
    return mapRpcError(error, 'Não foi possível expurgar mídias expiradas.');
  }

  const paths = Array.isArray(data) ? (data as string[]) : [];
  if (paths.length > 0) {
    const delRes = await deleteCustodyMediaPaths(client, paths);
    if (!delRes.ok) {
      return {
        ok: false,
        error:
          delRes.error ||
          'Registros atualizados no banco, mas falhou ao remover arquivos do Storage.',
      };
    }
  }

  return { ok: true, data: paths };
}

export async function anonymizeRemoteReturnedAssignment(
  client: SupabaseClient,
  assignmentUuid: string
): Promise<DeliveryMutationResult<string[]>> {
  const parsedId = uuidSchema.safeParse(assignmentUuid);
  if (!parsedId.success) {
    return { ok: false, error: 'Identificador do vínculo inválido.' };
  }

  const { data, error } = await client.rpc('anonymize_returned_assignment', {
    p_assignment_id: parsedId.data,
  });

  if (error) {
    return mapRpcError(error, 'Não foi possível anonimizar o registro selecionado.');
  }

  const paths = Array.isArray(data) ? (data as string[]) : [];
  if (paths.length > 0) {
    const delRes = await deleteCustodyMediaPaths(client, paths);
    if (!delRes.ok) {
      return {
        ok: false,
        error:
          delRes.error ||
          'Registros atualizados no banco, mas falhou ao remover arquivos do Storage.',
      };
    }
  }

  return { ok: true, data: paths };
}

const returnedAssignmentIdsSchema = z
  .array(uuidSchema)
  .min(1, 'Nenhum contrato devolvido selecionado para exclusão.')
  .max(500, 'Limite máximo de 500 contratos por limpeza.');

export async function softDeleteReturnedRemoteAssignments(
  client: SupabaseClient,
  assignmentIds: string[]
): Promise<
  | { ok: true; data: { deleted: number; mediaPaths: string[] } }
  | { ok: false; error: string; conflict?: boolean; deleted?: number }
> {
  const parsed = returnedAssignmentIdsSchema.safeParse(assignmentIds);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Lista de contratos inválida para limpeza.',
    };
  }

  const uniqueIds = Array.from(new Set(parsed.data));
  const { data, error } = await client.rpc('soft_delete_returned_assignments', {
    p_assignment_ids: uniqueIds,
  });

  if (error) {
    return mapRpcError(error, 'Não foi possível excluir os contratos devolvidos.');
  }

  const row = Array.isArray(data) ? data[0] : data;
  const deleted =
    row &&
    typeof row === 'object' &&
    typeof (row as { deleted_count?: unknown }).deleted_count === 'number'
      ? (row as { deleted_count: number }).deleted_count
      : 0;
  const mediaPaths =
    row &&
    typeof row === 'object' &&
    Array.isArray((row as { media_paths?: unknown }).media_paths)
      ? ((row as { media_paths: unknown[] }).media_paths).filter(
          (p): p is string => typeof p === 'string'
        )
      : [];

  if (mediaPaths.length > 0) {
    const delRes = await deleteCustodyMediaPaths(client, mediaPaths);
    if (!delRes.ok) {
      return {
        ok: false,
        deleted,
        error:
          delRes.error ||
          'Contratos removidos no banco, mas falhou ao excluir arquivos do Storage.',
      };
    }
  }

  return { ok: true, data: { deleted, mediaPaths } };
}
