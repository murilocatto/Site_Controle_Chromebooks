import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  MAX_BATCH_CREATE_SIZE,
  updateEquipmentDetailsInputSchema,
  type BatchCreateEquipmentsInput,
  type CreateEquipmentInput,
  type UpdateEquipmentDetailsInput,
} from '../../shared/schemas/inventory';
import type { Equipment, EquipmentStatus, EquipmentType } from '../../types';
import type { EquipmentImportRow } from '../../utils/spreadsheetImport';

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

export function extractModelAndCleanNotes(rawNotes: string): {
  model: string;
  notes: string;
} {
  const lines = (rawNotes ?? '').split(/\r?\n/);
  let model = '';
  const remaining: string[] = [];

  for (const line of lines) {
    const match = line.match(/^Modelo:\s*(.*)$/i);
    if (match) {
      if (!model) {
        model = match[1].trim();
      }
      continue;
    }
    remaining.push(line);
  }

  return {
    model,
    notes: remaining.join('\n').trim(),
  };
}

export function encodeEquipmentNotes(model: string, notes: string): string {
  const cleanModel = model.trim();
  const cleanNotes = extractModelAndCleanNotes(notes).notes;
  const modelPrefix = cleanModel ? `Modelo: ${cleanModel}` : '';
  return [modelPrefix, cleanNotes].filter(Boolean).join('\n').slice(0, 500);
}

export function mapRemoteRowToEquipment(row: RemoteEquipmentRow): Equipment {
  const extracted = extractModelAndCleanNotes(row.notes);
  return {
    id: row.tag,
    code: row.code,
    type: row.type,
    status: row.status,
    model:
      extracted.model ||
      (row.type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
    serialNumber: row.code,
    wmac: (row.wmac ?? '').trim(),
    currentAssignmentId: null,
    fixedOwnerAssignmentId: null,
    linkedReserveEquipmentId: null,
    notes: extracted.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const REMOTE_PAGE_SIZE = 1000;
const MAX_REMOTE_PAGES = 50;

export async function listRemoteEquipments(
  client: SupabaseClient
): Promise<{ ok: true; data: RemoteEquipmentRow[] } | { ok: false; error: string }> {
  const allRows: RemoteEquipmentRow[] = [];

  for (let page = 0; page < MAX_REMOTE_PAGES; page += 1) {
    const from = page * REMOTE_PAGE_SIZE;
    const to = from + REMOTE_PAGE_SIZE - 1;
    const { data, error } = await client
      .from('equipments')
      .select('id, type, code, tag, status, wmac, notes, version, deleted_at, created_at, updated_at')
      .is('deleted_at', null)
      .order('type', { ascending: true })
      .order('code', { ascending: true })
      .range(from, to);

    if (error) {
      return { ok: false, error: 'Não foi possível carregar o inventário do servidor.' };
    }

    const batch = (data ?? []) as RemoteEquipmentRow[];
    allRows.push(...batch);
    if (batch.length < REMOTE_PAGE_SIZE) {
      break;
    }
  }

  return { ok: true, data: allRows };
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

  const combinedNotes = encodeEquipmentNotes(parsed.data.model, parsed.data.notes);
  const safeWmac = parsed.data.type === 'chromebook' ? parsed.data.wmac : '';

  const { data, error } = await client.rpc('create_equipment', {
    p_type: parsed.data.type,
    p_code: parsed.data.code,
    p_wmac: safeWmac,
    p_notes: combinedNotes,
  });

  if (error) {
    if (error.code === '23505') {
      return { ok: false, error: `Código ${parsed.data.code} já cadastrado.` };
    }
    if (error.code === '42501') {
      return { ok: false, error: 'Apenas membros ativos da TI podem cadastrar equipamentos.' };
    }
    if (error.code === '22023') {
      return { ok: false, error: error.message || 'Dados inválidos para cadastro de equipamento.' };
    }
    return { ok: false, error: 'Não foi possível cadastrar o equipamento no servidor.' };
  }

  const row = (Array.isArray(data) ? data[0] : data) as RemoteEquipmentRow | null;
  if (!row) {
    return { ok: false, error: 'Não foi possível cadastrar o equipamento no servidor.' };
  }

  return { ok: true, data: row };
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

export type UpdateEquipmentDetailsResult =
  | { ok: true; version: number }
  | { ok: false; error: string; conflict?: boolean };

export async function updateRemoteEquipmentDetails(
  client: SupabaseClient,
  input: UpdateEquipmentDetailsInput
): Promise<UpdateEquipmentDetailsResult> {
  const parsed = updateEquipmentDetailsInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Dados inválidos para edição do equipamento.',
    };
  }

  const combinedNotes = encodeEquipmentNotes(parsed.data.model, parsed.data.notes);
  const { data, error } = await client.rpc('update_equipment_details', {
    p_equipment_id: parsed.data.equipmentId,
    p_wmac: parsed.data.wmac,
    p_notes: combinedNotes,
    p_expected_version: parsed.data.expectedVersion ?? null,
  });

  if (error) {
    if (error.code === '40001') {
      return {
        ok: false,
        conflict: true,
        error:
          error.message ||
          'Conflito de versão: outro operador alterou este equipamento.',
      };
    }
    if (error.code === '42501') {
      return { ok: false, error: 'Apenas membros ativos da TI podem editar equipamentos.' };
    }
    if (error.code === 'P0002') {
      return { ok: false, error: 'Equipamento não encontrado no servidor.' };
    }
    if (error.code === '22023') {
      return { ok: false, error: error.message || 'Dados inválidos para edição do equipamento.' };
    }
    return { ok: false, error: 'Não foi possível atualizar o equipamento no servidor.' };
  }

  return { ok: true, version: typeof data === 'number' ? data : 1 };
}

export async function importRemoteEquipmentsBatch(
  client: SupabaseClient,
  items: EquipmentImportRow[]
): Promise<{ ok: true; created: number; skipped: number } | { ok: false; error: string }> {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_BATCH_CREATE_SIZE) {
    return {
      ok: false,
      error: `Envie entre 1 e ${MAX_BATCH_CREATE_SIZE} equipamentos por importação.`,
    };
  }

  const rpcItems: Array<{
    type: EquipmentType;
    code: string;
    wmac: string;
    notes: string;
  }> = [];

  for (const item of items) {
    const parsed = createEquipmentInputSchema.safeParse({
      type: item.type,
      code: item.code,
      model: item.model,
      serialNumber: '',
      wmac: item.type === 'chromebook' ? item.wmac : '',
      notes: item.notes,
    });
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Item inválido na lista de importação.',
      };
    }
    rpcItems.push({
      type: parsed.data.type,
      code: parsed.data.code,
      wmac: parsed.data.type === 'chromebook' ? parsed.data.wmac : '',
      notes: encodeEquipmentNotes(parsed.data.model, parsed.data.notes),
    });
  }

  const { data, error } = await client.rpc('import_equipments_batch', {
    p_items: rpcItems,
  });

  if (error) {
    if (error.code === '42501') {
      return { ok: false, error: 'Apenas membros ativos da TI podem importar equipamentos.' };
    }
    if (error.code === '22023') {
      return { ok: false, error: error.message || 'Dados inválidos na importação em lote.' };
    }
    return { ok: false, error: 'Não foi possível concluir a importação no servidor.' };
  }

  const row = Array.isArray(data) ? data[0] : data;
  const created = typeof row?.created_count === 'number' ? row.created_count : 0;
  const skipped = typeof row?.skipped_count === 'number' ? row.skipped_count : 0;
  return { ok: true, created, skipped };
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
