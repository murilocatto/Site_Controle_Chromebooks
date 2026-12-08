import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  type BatchCreateEquipmentsInput,
  type CreateEquipmentInput,
} from '../../shared/schemas/inventory';
import type { Equipment, EquipmentStatus, EquipmentType } from '../../types';

const uuidSchema = z.string().uuid('Identificador de equipamento inválido.');
const equipmentIdsSchema = z
  .array(uuidSchema)
  .min(1, 'Nenhum equipamento selecionado para exclusão.')
  .max(1000, 'Limite máximo de 1000 equipamentos por exclusão.');

export interface RemoteEquipmentRow {
  id: string;
  type: EquipmentType;
  code: string;
  tag: string;
  status: EquipmentStatus;
  wmac?: string | null;
  notes: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RemoteAuditLogRow {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  entity: string;
  entity_id: string;
  action: 'INSERT' | 'UPDATE' | 'SOFT_DELETE';
  created_at: string;
}

export function mapRemoteRowToEquipment(row: RemoteEquipmentRow): Equipment {
  const modelMatch = row.notes.match(/^Modelo:\s*(.+)$/m);
  return {
    id: row.tag,
    code: row.code,
    type: row.type,
    status: row.status,
    model:
      modelMatch?.[1]?.trim() ||
      (row.type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
    serialNumber: row.code,
    wmac: (row.wmac ?? '').trim(),
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listRemoteEquipments(
  client: SupabaseClient
): Promise<{ ok: true; data: RemoteEquipmentRow[] } | { ok: false; error: string }> {
  const { data, error } = await client
    .from('equipments')
    .select('id, type, code, tag, status, wmac, notes, version, deleted_at, created_at, updated_at')
    .is('deleted_at', null)
    .order('type', { ascending: true })
    .order('code', { ascending: true });

  if (error) {
    return { ok: false, error: 'Não foi possível carregar o inventário do servidor.' };
  }

  return { ok: true, data: (data ?? []) as RemoteEquipmentRow[] };
}

export async function createRemoteEquipment(
  client: SupabaseClient,
  input: CreateEquipmentInput
): Promise<{ ok: true; data: RemoteEquipmentRow } | { ok: false; error: string }> {
  const parsed = createEquipmentInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para cadastro de equipamento.',
    };
  }

  const modelPrefix = parsed.data.model ? `Modelo: ${parsed.data.model}` : '';
  const combinedNotes = [modelPrefix, parsed.data.notes].filter(Boolean).join('\n');

  const { data, error } = await client
    .from('equipments')
    .insert({
      type: parsed.data.type,
      code: parsed.data.code,
      status: 'available',
      wmac: parsed.data.wmac,
      notes: combinedNotes,
    })
    .select('id, type, code, tag, status, wmac, notes, version, deleted_at, created_at, updated_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      return { ok: false, error: `Código ${parsed.data.code} já cadastrado.` };
    }
    return { ok: false, error: 'Não foi possível cadastrar o equipamento no servidor.' };
  }

  return { ok: true, data: data as RemoteEquipmentRow };
}

export async function batchCreateRemoteEquipments(
  client: SupabaseClient,
  input: BatchCreateEquipmentsInput
): Promise<{ ok: true; created: number; skipped: number } | { ok: false; error: string }> {
  const parsed = batchCreateEquipmentsInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        'Informe um intervalo inteiro positivo válido (máximo de 500 itens por lote).',
    };
  }

  const { data, error } = await client.rpc('batch_create_equipments', {
    p_type: parsed.data.type,
    p_start_num: parsed.data.startNum,
    p_end_num: parsed.data.endNum,
    p_notes: parsed.data.model ? `Modelo: ${parsed.data.model}` : '',
  });

  if (error) {
    return { ok: false, error: 'Não foi possível concluir o cadastro em lote no servidor.' };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const created = typeof row?.created_count === 'number' ? row.created_count : 0;
  const skipped = typeof row?.skipped_count === 'number' ? row.skipped_count : 0;
  return { ok: true, created, skipped };
}

export async function softDeleteRemoteEquipments(
  client: SupabaseClient,
  equipmentIds: string[]
): Promise<{ ok: true; deleted: number } | { ok: false; error: string }> {
  const parsed = equipmentIdsSchema.safeParse(equipmentIds);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Lista de equipamentos inválida para exclusão.',
    };
  }

  const { data, error } = await client.rpc('soft_delete_equipments', {
    p_equipment_ids: parsed.data,
  });

  if (error) {
    if (error.code === '42501') {
      return { ok: false, error: 'Apenas administradores podem excluir equipamentos.' };
    }
    return { ok: false, error: 'Não foi possível excluir os equipamentos selecionados.' };
  }

  return { ok: true, deleted: typeof data === 'number' ? data : 0 };
}

export async function listEquipmentAuditLogs(
  client: SupabaseClient,
  equipmentId: string
): Promise<{ ok: true; data: RemoteAuditLogRow[] } | { ok: false; error: string }> {
  const parsed = uuidSchema.safeParse(equipmentId);
  if (!parsed.success) {
    return { ok: false, error: 'Identificador de equipamento inválido.' };
  }

  const { data, error } = await client
    .from('audit_logs')
    .select('id, actor_id, actor_email, entity, entity_id, action, created_at')
    .eq('entity', 'equipments')
    .eq('entity_id', parsed.data)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    return { ok: false, error: 'Não foi possível carregar o log de auditoria.' };
  }

  return { ok: true, data: (data ?? []) as RemoteAuditLogRow[] };
}
