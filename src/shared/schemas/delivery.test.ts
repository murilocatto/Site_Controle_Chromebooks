import { describe, expect, it } from 'vitest';
import {
  custodyMediaPathSchema,
  deliverEquipmentInputSchema,
  maintenanceNoteSchema,
  returnEquipmentInputSchema,
  updateAssignmentInputSchema,
  uuidSchema,
} from './delivery';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('delivery Zod schemas', () => {
  it('validates custodyMediaPathSchema and rejects path traversal and external URLs', () => {
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/photo.jpg`).success
    ).toBe(true);
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/signature.png`).success
    ).toBe(true);
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/photo.webp`).success
    ).toBe(true);
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/return_signature.png`).success
    ).toBe(true);
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/return_signature.webp`).success
    ).toBe(true);

    expect(custodyMediaPathSchema.safeParse('../secret.png').success).toBe(false);
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/../secret.png`).success
    ).toBe(false);
    expect(
      custodyMediaPathSchema.safeParse('https://evil.example.com/photo.png').success
    ).toBe(false);
    expect(
      custodyMediaPathSchema.safeParse(`assignments/${VALID_UUID}/photo.svg`).success
    ).toBe(false);
    expect(
      custodyMediaPathSchema.safeParse('assignments/not-a-uuid/photo.png').success
    ).toBe(false);
  });

  it('accepts normalized alphanumeric codes and rejects dangerous or empty codes and short borrowerName', () => {
    const validAlpha = deliverEquipmentInputSchema.safeParse({
      mode: 'reserve',
      equipmentCode: '  nxh8yal001 ',
      chargerCode: '5cd2410klm',
      borrowerName: 'Ana Clara',
    });
    expect(validAlpha.success).toBe(true);
    if (validAlpha.success) {
      expect(validAlpha.data.equipmentCode).toBe('NXH8YAL001');
      expect(validAlpha.data.chargerCode).toBe('5CD2410KLM');
    }

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'reserve',
        equipmentCode: '1024',
        chargerCode: 'A1-B2/3',
        borrowerName: 'Ana Clara',
      }).success
    ).toBe(true);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'reserve',
        equipmentCode: '',
        borrowerName: 'Ana Clara',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'reserve',
        equipmentCode: '-5',
        borrowerName: 'Ana Clara',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'reserve',
        equipmentCode: '=SUM(1)',
        borrowerName: 'Ana Clara',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'reserve',
        equipmentCode: 'NXH8YAL001',
        chargerCode: '=CMD',
        borrowerName: 'Ana Clara',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'reserve',
        equipmentCode: 'A'.repeat(41),
        borrowerName: 'Ana Clara',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'fixed',
        equipmentCode: '015',
        borrowerName: 'A',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'fixed',
        equipmentCode: '015',
        borrowerName: '   ',
      }).success
    ).toBe(false);
  });

  it('rejects external URLs and path traversal in photoPath / signaturePath', () => {
    const extRes = deliverEquipmentInputSchema.safeParse({
      mode: 'reserve',
      equipmentCode: '010',
      borrowerName: 'Carlos Eduardo',
      photoPath: 'https://cdn.example.com/photo.jpg',
    });
    expect(extRes.success).toBe(false);

    const traversalRes = deliverEquipmentInputSchema.safeParse({
      mode: 'reserve',
      equipmentCode: '010',
      borrowerName: 'Carlos Eduardo',
      signaturePath: '../secret.png',
    });
    expect(traversalRes.success).toBe(false);
  });

  it('enforces linkedFixedCode when mode is reserve and reason is fixed_broken', () => {
    const missingFixed = deliverEquipmentInputSchema.safeParse({
      mode: 'reserve',
      equipmentCode: '020',
      borrowerName: 'João Pedro',
      reason: 'fixed_broken',
    });
    expect(missingFixed.success).toBe(false);

    const sameAsReserve = deliverEquipmentInputSchema.safeParse({
      mode: 'reserve',
      equipmentCode: '020',
      borrowerName: 'João Pedro',
      reason: 'fixed_broken',
      linkedFixedCode: '020',
    });
    expect(sameAsReserve.success).toBe(false);

    const validSwap = deliverEquipmentInputSchema.safeParse({
      mode: 'reserve',
      equipmentCode: '020',
      borrowerName: 'João Pedro',
      reason: 'fixed_broken',
      linkedFixedCode: '005',
      photoPath: `assignments/${VALID_UUID}/photo.webp`,
    });
    expect(validSwap.success).toBe(true);
  });

  it('validates updateAssignmentInputSchema, uuidSchema and maintenanceNoteSchema', () => {
    expect(uuidSchema.safeParse('invalid-uuid').success).toBe(false);
    expect(uuidSchema.safeParse(VALID_UUID).success).toBe(true);

    expect(
      updateAssignmentInputSchema.safeParse({
        assignmentId: VALID_UUID,
        borrowerName: 'Mariana Souza',
        chargerCode: '045',
        photoPath: `assignments/${VALID_UUID}/photo.png`,
      }).success
    ).toBe(true);

    expect(
      updateAssignmentInputSchema.safeParse({
        assignmentId: VALID_UUID,
        borrowerName: 'Mariana Souza',
        photoPath: '../evil.png',
      }).success
    ).toBe(false);

    expect(maintenanceNoteSchema.safeParse('Tela com linha vertical').success).toBe(true);
    expect(maintenanceNoteSchema.safeParse('x'.repeat(501)).success).toBe(false);
  });

  it('validates returnEquipmentInputSchema and deliveryContract fields', () => {
    const validDelivery = deliverEquipmentInputSchema.safeParse({
      mode: 'fixed',
      equipmentCode: 'NXH8YAL001',
      borrowerName: 'Ana Clara',
      deliveryContractAccepted: true,
      deliveryContractVersion: 'v1.0',
    });
    expect(validDelivery.success).toBe(true);
    if (validDelivery.success) {
      expect(validDelivery.data.deliveryContractAccepted).toBe(true);
      expect(validDelivery.data.deliveryContractVersion).toBe('v1.0');
    }

    const validReturn = returnEquipmentInputSchema.safeParse({
      equipmentId: VALID_UUID,
      restoreFixed: false,
      expectedVersion: 2,
      returnCondition: 'missing_charger',
      returnChargerReturned: false,
      returnBoxReturned: true,
      returnNotes: 'Carregador não entregue',
      returnContractAccepted: true,
      returnContractVersion: 'v2.0',
      returnSignaturePath: `assignments/${VALID_UUID}/return_signature.png`,
    });
    expect(validReturn.success).toBe(true);
    if (validReturn.success) {
      expect(validReturn.data.returnBoxReturned).toBe(true);
    }

    const defaultBoxReturn = returnEquipmentInputSchema.safeParse({
      equipmentId: VALID_UUID,
    });
    expect(defaultBoxReturn.success).toBe(true);
    if (defaultBoxReturn.success) {
      expect(defaultBoxReturn.data.returnBoxReturned).toBeNull();
    }

    expect(
      returnEquipmentInputSchema.safeParse({
        equipmentId: VALID_UUID,
        returnCondition: 'invalid_condition',
      }).success
    ).toBe(false);

    expect(
      returnEquipmentInputSchema.safeParse({
        equipmentId: VALID_UUID,
        returnSignaturePath: '../evil.png',
      }).success
    ).toBe(false);

    // Rejects fixed delivery without contract acceptance or version
    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'fixed',
        equipmentCode: 'NXH8YAL001',
        borrowerName: 'Ana Clara',
        deliveryContractAccepted: false,
        deliveryContractVersion: 'v1.0',
      }).success
    ).toBe(false);

    expect(
      deliverEquipmentInputSchema.safeParse({
        mode: 'fixed',
        equipmentCode: 'NXH8YAL001',
        borrowerName: 'Ana Clara',
        deliveryContractAccepted: true,
        deliveryContractVersion: '   ',
      }).success
    ).toBe(false);

    // Rejects fixed return without contract acceptance, version or condition
    expect(
      returnEquipmentInputSchema.safeParse({
        equipmentId: VALID_UUID,
        mode: 'fixed',
        returnCondition: 'good',
        returnContractAccepted: false,
        returnContractVersion: 'v1.0',
      }).success
    ).toBe(false);

    expect(
      returnEquipmentInputSchema.safeParse({
        equipmentId: VALID_UUID,
        mode: 'fixed',
        returnCondition: 'good',
        returnContractAccepted: true,
        returnContractVersion: '',
      }).success
    ).toBe(false);

    expect(
      returnEquipmentInputSchema.safeParse({
        equipmentId: VALID_UUID,
        mode: 'fixed',
        returnCondition: '',
        returnContractAccepted: true,
        returnContractVersion: 'v1.0',
      }).success
    ).toBe(false);

    // Rejects malformed returnSignatureDataUrl
    for (const badDataUrl of [
      'https://evil.example/sig.png',
      'data:image/svg+xml;base64,PHN2Zz4=',
      'not-a-data-url',
      '',
    ]) {
      expect(
        returnEquipmentInputSchema.safeParse({
          equipmentId: VALID_UUID,
          returnSignatureDataUrl: badDataUrl,
        }).success
      ).toBe(false);
    }

    expect(
      returnEquipmentInputSchema.safeParse({
        equipmentId: VALID_UUID,
        returnSignatureDataUrl:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      }).success
    ).toBe(true);
  });
});
