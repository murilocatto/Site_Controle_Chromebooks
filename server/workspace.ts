import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  deliverRemoteEquipment,
  finishRemoteMaintenance,
  hydrateRemoteState,
  listRecentRemoteAuditLogs,
  listRemoteAssignments,
  returnRemoteEquipment,
  sendRemoteToMaintenance,
  updateRemoteAssignmentDetails,
} from '../src/features/deliveries/deliveryRepository';
import { downloadCustodyImage } from '../src/features/deliveries/custodyMediaService';
import {
  batchCreateRemoteEquipments,
  createRemoteEquipment,
  importRemoteEquipmentsBatch,
  listRemoteEquipments,
  mapRemoteRowToEquipment,
  updateRemoteEquipmentDetails,
} from '../src/features/inventory/inventoryRepository';
import {
  custodyMediaPathSchema,
  deliverEquipmentInputSchema,
  maintenanceNoteSchema,
  returnEquipmentInputSchema,
  updateAssignmentInputSchema,
  uuidSchema,
} from '../src/shared/schemas/delivery';
import {
  batchCreateEquipmentsInputSchema,
  createEquipmentInputSchema,
  MAX_BATCH_CREATE_SIZE,
  updateEquipmentDetailsInputSchema,
} from '../src/shared/schemas/inventory';

const version = z.number().int().positive();
const equipmentVersion = { equipmentId: uuidSchema, expectedVersion: version };
const actionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('load') }),
  z.strictObject({ action: z.literal('media'), input: z.strictObject({ path: custodyMediaPathSchema }) }),
  z.strictObject({
    action: z.literal('deliver'),
    input: deliverEquipmentInputSchema.refine((value) => !value.photoPath && !value.signaturePath),
  }),
  z.strictObject({
    action: z.literal('return'),
    input: returnEquipmentInputSchema.refine((value) => !value.returnSignaturePath && !!value.expectedVersion),
  }),
  z.strictObject({
    action: z.literal('updateAssignment'),
    input: updateAssignmentInputSchema.extend({ expectedVersion: version }),
  }),
  z.strictObject({ action: z.literal('createEquipment'), input: createEquipmentInputSchema }),
  z.strictObject({ action: z.literal('batchCreate'), input: batchCreateEquipmentsInputSchema }),
  z.strictObject({
    action: z.literal('importEquipment'),
    input: z.array(createEquipmentInputSchema.omit({ serialNumber: true })).min(1).max(MAX_BATCH_CREATE_SIZE),
  }),
  z.strictObject({
    action: z.literal('updateEquipment'),
    input: updateEquipmentDetailsInputSchema.extend({ expectedVersion: version }),
  }),
  z.strictObject({
    action: z.literal('sendMaintenance'),
    input: z.strictObject({ ...equipmentVersion, reasonNote: maintenanceNoteSchema }),
  }),
  z.strictObject({
    action: z.literal('finishMaintenance'),
    input: z.strictObject({ ...equipmentVersion, returnToFixedOwner: z.boolean() }),
  }),
]);

export function parseWorkspaceAction(raw: unknown) {
  return actionSchema.safeParse(raw);
}

function succeeded<T>(data: T) {
  return { ok: true as const, data };
}

function failed(error: string) {
  return { ok: false as const, error };
}

type Action = z.infer<typeof actionSchema>;

export async function runWorkspaceAction(client: SupabaseClient, request: Action) {
  switch (request.action) {
    case 'load': {
      const [equipment, assignments, audit] = await Promise.all([
        listRemoteEquipments(client),
        listRemoteAssignments(client),
        listRecentRemoteAuditLogs(client, 150),
      ]);
      if (!equipment.ok) return equipment;
      if (!assignments.ok) return assignments;
      if (!audit.ok) return audit;
      const snapshot = hydrateRemoteState(equipment.data, assignments.data, audit.data);
      return succeeded({
        equipments: snapshot.equipments, assignments: snapshot.assignments, history: snapshot.history,
      });
    }
    case 'media': {
      const path = request.input.path;
      const kind = path.split('/').at(-1)?.split('.')[0];
      const column = kind === 'photo' ? 'photo_path'
        : kind === 'signature' ? 'signature_path' : 'return_signature_path';
      const { data: assignment, error } = await client.from('assignments')
        .select('id').eq(column, path).is('deleted_at', null).limit(1).maybeSingle();
      if (error || !assignment) return failed('Imagem indisponível.');
      const dataUrl = await downloadCustodyImage(client, path);
      return dataUrl ? succeeded(dataUrl) : failed('Imagem indisponível.');
    }
    case 'deliver': {
      const result = await deliverRemoteEquipment(client, { ...request.input, signatureTimestamp: null });
      return result.ok ? succeeded({ assignmentId: result.data }) : result;
    }
    case 'return': {
      const input = request.input;
      const result = await returnRemoteEquipment(client, input.equipmentId, input.restoreFixed, input.expectedVersion, {
        condition: input.returnCondition,
        chargerReturned: input.returnChargerReturned,
        boxReturned: input.returnBoxReturned,
        notes: input.returnNotes,
        contractAccepted: input.returnContractAccepted,
        contractVersion: input.returnContractVersion,
        signatureDataUrl: input.returnSignatureDataUrl ?? null,
      }, input.mode);
      return result.ok ? succeeded({ assignmentId: result.data }) : result;
    }
    case 'updateAssignment': {
      const input = request.input;
      const { data: current, error } = await client.from('assignments')
        .select('photo_path, signature_path, signature_timestamp, version')
        .eq('id', input.assignmentId).is('deleted_at', null).maybeSingle();
      if (error || !current) return failed('Vínculo indisponível.');
      if (current.version !== input.expectedVersion) {
        return { ...failed('O vínculo foi alterado em outro balcão. Confira os dados e tente novamente.'), conflict: true };
      }
      if ((input.photoPath && input.photoPath !== current.photo_path) ||
          (input.signaturePath && input.signaturePath !== current.signature_path)) {
        return failed('A foto ou assinatura precisa pertencer a este vínculo.');
      }
      return updateRemoteAssignmentDetails(client, {
        ...input,
        photoPath: input.photoDataUrl ? null : input.photoPath === null ? null : current.photo_path,
        signaturePath: input.signatureDataUrl ? null : input.signaturePath === null ? null : current.signature_path,
        signatureTimestamp: input.signatureDataUrl ? null : current.signature_timestamp,
      });
    }
    case 'createEquipment': {
      const result = await createRemoteEquipment(client, request.input);
      return result.ok ? succeeded(mapRemoteRowToEquipment(result.data)) : result;
    }
    case 'batchCreate': {
      const result = await batchCreateRemoteEquipments(client, request.input);
      return result.ok ? succeeded({ created: result.created, skipped: result.skipped }) : result;
    }
    case 'importEquipment': {
      const result = await importRemoteEquipmentsBatch(client, request.input);
      return result.ok ? succeeded({ created: result.created, skipped: result.skipped }) : result;
    }
    case 'updateEquipment':
      return updateRemoteEquipmentDetails(client, request.input);
    case 'sendMaintenance':
      return sendRemoteToMaintenance(client, request.input.equipmentId, request.input.reasonNote, request.input.expectedVersion);
    case 'finishMaintenance':
      return finishRemoteMaintenance(client, request.input.equipmentId, request.input.returnToFixedOwner, request.input.expectedVersion);
  }
}
