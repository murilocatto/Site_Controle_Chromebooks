import type { jsPDF as JsPDFType } from 'jspdf';
import {
  ANGLO_INSTITUTION,
  buildComodatoEquipmentRecital,
  FIXED_CONTRACT_VERSION,
  FIXED_DELIVERY_CONTRACT,
  FIXED_RETURN_CONTRACT,
  getReturnConditionLabel,
} from '../features/deliveries/contractTemplates';
import {
  fetchSignedImageAsDataUrl,
  getSignedCustodyMediaUrl,
} from '../features/deliveries/custodyMediaService';
import { getSupabaseClient } from '../shared/lib/supabase';
import { Assignment, Equipment, EquipmentStatus, HistoryEntry } from '../types';
import {
  compareEquipmentCodes,
  extractEquipmentCode,
  formatDateBR,
  formatDateTimeBR,
  getProfileLabel,
  getStatusLabel,
} from './formatters';
import { createZipBlob } from './zipBuilder';

export interface ReportContext {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
}

export interface ClassRowData {
  indexNum: number;
  borrowerName: string;
  ra: string;
  chromeCodes: string;
  statusText: string;
  chargerCode: string;
  notes: string;
  signatureDataUrl: string | null;
  signaturePath: string | null;
  hasSignature: boolean;
  signatureTimestamp: string | null;
  deliveredAt: string;
}

export interface FittedImageBox {
  xOffset: number;
  yOffset: number;
  width: number;
  height: number;
}

export interface PreparedPdfImage {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  naturalWidth: number;
  naturalHeight: number;
}

/**
 * Sanitizes a spreadsheet cell value against XML control chars and Excel/CSV Formula Injection.
 */
export function sanitizeSpreadsheetCell(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  let cleaned = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    cleaned += raw[i];
  }

  if (
    cleaned.startsWith('\t') ||
    cleaned.startsWith('\r') ||
    cleaned.startsWith('\n') ||
    /^[=+\-@|]/.test(cleaned.trimStart())
  ) {
    return `'${cleaned}`;
  }

  return cleaned;
}

const SAFE_PDF_DATA_URL_REGEX =
  /^data:image\/(?:jpeg|png|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

function stripAsciiControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

/**
 * Sanitizes an Excel worksheet name according to OOXML rules (max 31 chars, unique case-insensitively).
 */
export function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const base = stripAsciiControlChars(raw ?? '')
    .replace(/[\\/*?:[\]]/g, '')
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim()
    .slice(0, 31)
    .replace(/^'+|'+$/g, '')
    .trim();

  const safeBase = base || 'Sem Turma';
  let candidate = safeBase;
  let idx = 2;

  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${idx++})`;
    const maxPrefixLen = Math.max(1, 31 - suffix.length);
    const prefix =
      safeBase
        .slice(0, maxPrefixLen)
        .replace(/^'+|'+$/g, '')
        .trim() || 'Turma';
    candidate = `${prefix}${suffix}`.slice(0, 31);
  }

  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Formats a Date as YYYY-MM-DD in the local timezone.
 */
export function formatLocalDateStamp(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Fits an image proportionally inside a target box and centers it.
 */
export function fitImageInBox(
  naturalWidth: number,
  naturalHeight: number,
  boxWidth: number,
  boxHeight: number
): FittedImageBox {
  if (
    !Number.isFinite(boxWidth) ||
    !Number.isFinite(boxHeight) ||
    boxWidth <= 0 ||
    boxHeight <= 0
  ) {
    return { xOffset: 0, yOffset: 0, width: 0, height: 0 };
  }

  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return { xOffset: 0, yOffset: 0, width: boxWidth, height: boxHeight };
  }

  const scale = Math.min(boxWidth / naturalWidth, boxHeight / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  const xOffset = (boxWidth - width) / 2;
  const yOffset = (boxHeight - height) / 2;
  return { xOffset, yOffset, width, height };
}

/**
 * Resolves a local data URL or fetches a short-lived signed URL from private Supabase storage.
 */
export async function resolveMediaForPdf(
  dataUrl: string | null | undefined,
  storagePath: string | null | undefined
): Promise<string | null> {
  if (dataUrl && SAFE_PDF_DATA_URL_REGEX.test(dataUrl.trim())) {
    return dataUrl.trim();
  }

  if (!storagePath || !storagePath.trim()) {
    return null;
  }

  const client = getSupabaseClient();
  if (!client) {
    return null;
  }

  const signed = await getSignedCustodyMediaUrl(client, storagePath);
  if (!signed.ok) {
    return null;
  }

  return fetchSignedImageAsDataUrl(signed.url);
}

/**
 * Detects real image dimensions and format ('PNG' | 'JPEG') for jsPDF rendering without distortion.
 */
export async function preparePdfImage(
  dataUrl: string | null | undefined
): Promise<PreparedPdfImage | null> {
  if (!dataUrl || !SAFE_PDF_DATA_URL_REGEX.test(dataUrl.trim())) {
    return null;
  }
  const safeDataUrl = dataUrl.trim();

  const isJpeg = /^data:image\/jpeg;base64,/i.test(safeDataUrl);
  const isPng = /^data:image\/png;base64,/i.test(safeDataUrl);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const naturalWidth = img.naturalWidth || img.width || 320;
        const naturalHeight = img.naturalHeight || img.height || 100;

        if (isJpeg || isPng) {
          resolve({
            dataUrl: safeDataUrl,
            format: isJpeg ? 'JPEG' : 'PNG',
            naturalWidth,
            naturalHeight,
          });
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = naturalWidth;
        canvas.height = naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          format: 'PNG',
          naturalWidth,
          naturalHeight,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = safeDataUrl;
  });
}

function getHolderAssignment(eq: Equipment, assignments: Assignment[]): Assignment | null {
  const id = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
  if (!id) return null;
  return assignments.find((a) => a.id === id) ?? null;
}

function getSignatureExcelText(asg: Assignment | null): string {
  if (!asg) return 'Nenhum';
  if (asg.signatureDataUrl || asg.signaturePath) {
    return `Assinado em ${formatDateTimeBR(asg.signatureTimestamp ?? asg.deliveredAt)}`;
  }
  return 'Pendente';
}

function sortEquipments(list: Equipment[]): Equipment[] {
  return [...list].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'chromebook' ? -1 : 1;
    return compareEquipmentCodes(a.code, b.code);
  });
}

function addSchoolHeaderPdf(doc: JsPDFType, title: string, subtitle: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 41, 74); // #0F294A Anglo institutional navy
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setFillColor(50, 128, 193); // #3280C1 Emílio Ribas institutional blue
  doc.rect(0, 24, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text('Anglo Pinda · Colégio Emílio Ribas Educação Bilíngue', 14, 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(title, 14, 18);

  doc.setFontSize(8.5);
  doc.text(subtitle, pageWidth - 14, 18, { align: 'right' });
  doc.setTextColor(15, 23, 42);
}

async function mapInBatches<T, R>(
  items: T[],
  batchSize: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  for (let start = 0; start < items.length; start += batchSize) {
    const slice = items.slice(start, start + batchSize);
    await Promise.all(
      slice.map(async (item, offset) => {
        results[start + offset] = await mapper(item, start + offset);
      })
    );
  }
  return results;
}

/* ============================================================================
 * 1. RELATÓRIO GERAL (Excel .xlsx e PDF)
 * ============================================================================ */

export async function exportGeneralExcel(
  { equipments, assignments }: ReportContext,
  statusFilter: 'all' | EquipmentStatus = 'all'
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const filtered =
    statusFilter === 'all'
      ? equipments
      : equipments.filter((eq) => eq.status === statusFilter);
  const sorted = sortEquipments(filtered);

  const headerRow = [
    'Código / Nº',
    'Tipo',
    'Status',
    'Responsável',
    'Turma ou Cargo/Setor',
    'Vínculo (Aluno/Funcionário)',
    'Assinatura',
    'Modelo',
    'WMAC',
    'Modalidade',
    'Carregador',
    'Status Termo',
  ].map((label) => ({
    value: sanitizeSpreadsheetCell(label),
    type: String,
    fontWeight: 'bold' as const,
  }));

  const dataRows = sorted.map((eq) => {
    const asg = getHolderAssignment(eq, assignments);
    const chargerLabel = asg?.chargerId
      ? getExactEquipmentCode(asg.chargerId, equipments)
      : 'Nenhum';
    const contractLabel = !asg
      ? 'Nenhum'
      : asg.mode !== 'fixed'
        ? 'Não aplicável'
        : asg.deliveryContractAccepted
          ? `Aceito (${asg.deliveryContractVersion || FIXED_CONTRACT_VERSION})`
          : 'Pendente';
    const cells = [
      eq.code,
      eq.type === 'chromebook' ? 'Chromebook' : 'Carregador',
      getStatusLabel(eq.status),
      asg ? asg.borrowerName : 'Nenhum',
      asg ? asg.classOrSector || 'Não informado' : '',
      asg ? getProfileLabel(asg.profile) : '',
      getSignatureExcelText(asg),
      eq.model?.trim() || 'Não informado',
      eq.wmac?.trim() || 'Não informado',
      asg ? (asg.mode === 'fixed' ? 'Fixo' : 'Reserva') : 'Nenhum',
      chargerLabel,
      contractLabel,
    ];
    return cells.map((cell) => ({
      value: sanitizeSpreadsheetCell(cell),
      type: String,
    }));
  });

  const columns = [
    { width: 13 },
    { width: 14 },
    { width: 18 },
    { width: 28 },
    { width: 24 },
    { width: 24 },
    { width: 28 },
    { width: 22 },
    { width: 20 },
    { width: 14 },
    { width: 16 },
    { width: 20 },
  ];

  const stamp = formatLocalDateStamp();
  await writeXlsxFile(
    [headerRow, ...dataRows],
    {
      sheet: 'Inventário Geral',
      columns,
    },
    { worker: false }
  ).toFile(`Anglo_Relatorio_Geral_${stamp}.xlsx`);
}

export async function exportGeneralPdf(
  { equipments, assignments }: ReportContext,
  statusFilter: 'all' | EquipmentStatus = 'all'
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const filtered =
    statusFilter === 'all'
      ? equipments
      : equipments.filter((eq) => eq.status === statusFilter);
  const sorted = sortEquipments(filtered);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const filterSubtitle =
    statusFilter === 'all'
      ? `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
      : `Filtro: ${getStatusLabel(statusFilter)} | Emitido em ${formatDateTimeBR(new Date().toISOString())}`;

  addSchoolHeaderPdf(
    doc,
    'Relatório Geral de Chromebooks e Carregadores',
    filterSubtitle
  );

  const signatureCache = new Map<number, PreparedPdfImage>();
  const bodyRows = await mapInBatches(sorted, 6, async (eq, index) => {
    const asg = getHolderAssignment(eq, assignments);
    let sigStatus = 'Nenhum';
    if (asg) {
      const hasSig = Boolean(asg.signatureDataUrl || asg.signaturePath);
      if (hasSig) {
        const resolved = await resolveMediaForPdf(
          asg.signatureDataUrl,
          asg.signaturePath
        );
        const prepared = await preparePdfImage(resolved);
        if (prepared) {
          signatureCache.set(index, prepared);
          sigStatus = '';
        } else {
          sigStatus = 'Assinado';
        }
      } else {
        sigStatus = 'Pendente';
      }
    }

    const chargerLabel = asg?.chargerId
      ? getExactEquipmentCode(asg.chargerId, equipments)
      : 'Nenhum';
    const contractLabel = !asg
      ? 'Nenhum'
      : asg.mode !== 'fixed'
        ? 'N/A'
        : asg.deliveryContractAccepted
          ? `Aceito (${asg.deliveryContractVersion || FIXED_CONTRACT_VERSION})`
          : 'Pendente';

    return [
      eq.code,
      eq.type === 'chromebook' ? 'Chromebook' : 'Carregador',
      eq.model?.trim() || 'Não informado',
      eq.wmac?.trim() || 'Não informado',
      getStatusLabel(eq.status),
      asg ? (asg.mode === 'fixed' ? 'Fixo' : 'Reserva') : 'Nenhum',
      asg ? asg.borrowerName : 'Nenhum',
      asg ? asg.classOrSector || 'Não informado' : '',
      chargerLabel,
      contractLabel,
      sigStatus,
    ];
  });

  autoTable(doc, {
    startY: 30,
    head: [
      [
        'Código / Nº',
        'Tipo',
        'Modelo',
        'WMAC',
        'Status',
        'Modalidade',
        'Responsável',
        'Turma/Setor',
        'Carregador',
        'Status Termo',
        'Assinatura',
      ],
    ],
    body: bodyRows,
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      valign: 'middle',
      minCellHeight: 11,
    },
    headStyles: {
      fillColor: [15, 41, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 18, halign: 'center' },
      1: { cellWidth: 20 },
      2: { cellWidth: 26 },
      3: { cellWidth: 24 },
      4: { cellWidth: 24 },
      5: { cellWidth: 18 },
      6: { cellWidth: 36 },
      7: { cellWidth: 28 },
      8: { cellWidth: 18, halign: 'center' },
      9: { cellWidth: 24 },
      10: { cellWidth: 33, halign: 'center' },
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 10) {
        const img = signatureCache.get(data.row.index);
        if (img) {
          const pad = 1.5;
          const maxW = Math.min(data.cell.width - pad * 2, 28);
          const maxH = Math.min(data.cell.height - pad * 2, 8.5);
          const fit = fitImageInBox(
            img.naturalWidth,
            img.naturalHeight,
            maxW,
            maxH
          );
          const baseX = data.cell.x + (data.cell.width - maxW) / 2;
          const baseY = data.cell.y + (data.cell.height - maxH) / 2;
          doc.addImage(
            img.dataUrl,
            img.format,
            baseX + fit.xOffset,
            baseY + fit.yOffset,
            fit.width,
            fit.height
          );
        }
      }
    },
  });

  const stamp = formatLocalDateStamp();
  doc.save(`Anglo_Relatorio_Geral_${stamp}.pdf`);
}

/* ============================================================================
 * 2. RELATÓRIO POR TURMA (Excel com abas por turma ou PDF)
 * ============================================================================ */

function unionComponents(count: number, edges: Array<[number, number]>): number[][] {
  const parent = Array.from({ length: count }, (_, idx) => idx);
  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (const [a, b] of edges) {
    union(a, b);
  }

  const buckets = new Map<number, number[]>();
  for (let i = 0; i < count; i += 1) {
    const root = find(i);
    const list = buckets.get(root) ?? [];
    list.push(i);
    buckets.set(root, list);
  }
  return Array.from(buckets.values());
}

/**
 * Groups active assignments by class/sector without unsafe string concatenation.
 */
export function buildClassGroups(
  { equipments, assignments }: ReportContext,
  selectedClass?: string
): Map<string, ClassRowData[]> {
  const activeAssignments = assignments.filter((a) => a.active);
  const byClass = new Map<string, Assignment[]>();

  for (const asg of activeAssignments) {
    const className = asg.classOrSector.trim() || 'Sem Turma / Setor';
    if (selectedClass && selectedClass !== 'ALL' && className !== selectedClass) {
      continue;
    }
    const list = byClass.get(className) ?? [];
    list.push(asg);
    byClass.set(className, list);
  }

  const groups = new Map<string, ClassRowData[]>();

  for (const [className, classAsgs] of byClass.entries()) {
    const edges: Array<[number, number]> = [];

    // 1) Reserve linked via linkedFixedEquipmentId to an active fixed assignment in the same class
    for (let i = 0; i < classAsgs.length; i += 1) {
      const reserve = classAsgs[i];
      if (reserve.mode !== 'reserve' || !reserve.linkedFixedEquipmentId) continue;
      for (let j = 0; j < classAsgs.length; j += 1) {
        if (i === j) continue;
        const fixed = classAsgs[j];
        if (
          fixed.mode === 'fixed' &&
          fixed.equipmentId === reserve.linkedFixedEquipmentId
        ) {
          edges.push([i, j]);
        }
      }
    }

    // 2) Same non-empty RA AND same normalized borrowerName in the same class
    const byRaAndName = new Map<string, number>();
    for (let i = 0; i < classAsgs.length; i += 1) {
      const ra = classAsgs[i].ra.trim();
      const name = classAsgs[i].borrowerName.trim().toLowerCase();
      if (!ra) continue;
      let matchIdx: number | undefined;
      for (const [seenIdx] of Array.from(byRaAndName.entries()).map(([, v]) => [v])) {
        if (
          classAsgs[seenIdx].ra.trim() === ra &&
          classAsgs[seenIdx].borrowerName.trim().toLowerCase() === name
        ) {
          matchIdx = seenIdx;
          break;
        }
      }
      if (matchIdx !== undefined) {
        edges.push([matchIdx, i]);
      } else {
        byRaAndName.set(classAsgs[i].id, i);
      }
    }

    const components = unionComponents(classAsgs.length, edges);
    const rows: ClassRowData[] = [];

    for (const component of components) {
      const personAsgs = component.map((idx) => classAsgs[idx]);
      const primary = personAsgs.find((a) => a.mode === 'fixed') ?? personAsgs[0];

      const chromeParts: string[] = [];
      const statusParts: string[] = [];

      for (const asg of personAsgs) {
        const eq = equipments.find((e) => e.id === asg.equipmentId);
        const codeLabel = extractEquipmentCode(asg.equipmentId) || asg.equipmentId;
        if (asg.mode === 'fixed') {
          chromeParts.push(`Fixo ${codeLabel}`);
          statusParts.push(eq ? getStatusLabel(eq.status) : 'Fixo');
        } else {
          chromeParts.push(`Reserva ${codeLabel}`);
          statusParts.push(eq ? getStatusLabel(eq.status) : 'Reserva em Uso');
        }
      }

      const chargerIds = Array.from(
        new Set(
          personAsgs
            .map((a) => a.chargerId)
            .filter((id): id is string => Boolean(id))
            .map((id) => extractEquipmentCode(id) || id)
        )
      );

      const sigAsg =
        personAsgs.find((a) => Boolean(a.signatureDataUrl || a.signaturePath)) ??
        primary;
      const hasSignature = Boolean(sigAsg.signatureDataUrl || sigAsg.signaturePath);

      rows.push({
        indexNum: rows.length + 1,
        borrowerName: primary.borrowerName,
        ra: primary.ra || 'Não informado',
        chromeCodes: chromeParts.join(' / '),
        statusText: statusParts.join(' + '),
        chargerCode: chargerIds.length > 0 ? chargerIds.join(', ') : 'Nenhum',
        notes:
          personAsgs
            .map((a) => a.notes)
            .filter(Boolean)
            .join(' | ') || 'Sem observações',
        signatureDataUrl: sigAsg.signatureDataUrl,
        signaturePath: sigAsg.signaturePath ?? null,
        hasSignature,
        signatureTimestamp: sigAsg.signatureTimestamp,
        deliveredAt: sigAsg.deliveredAt,
      });
    }

    groups.set(className, rows);
  }

  return groups;
}

export async function exportByClassExcel(
  ctx: ReportContext,
  selectedClass?: string
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const groups = buildClassGroups(ctx, selectedClass);
  const usedNames = new Set<string>();
  const stamp = formatLocalDateStamp();

  if (groups.size === 0) {
    const emptyData = [
      [
        {
          value: sanitizeSpreadsheetCell(
            'Colégio Anglo Emílio Ribas | Anglo Pindamonhangaba'
          ),
          type: String,
          fontWeight: 'bold' as const,
        },
      ],
      [
        {
          value: sanitizeSpreadsheetCell(
            'Nenhum registro ativo encontrado para o filtro selecionado.'
          ),
          type: String,
        },
      ],
    ];
    await writeXlsxFile(
      emptyData,
      {
        sheet: sanitizeSheetName('Sem Dados', usedNames),
        columns: [{ width: 55 }],
      },
      { worker: false }
    ).toFile(`Anglo_Relatorio_Por_Turma_${stamp}.xlsx`);
    return;
  }

  const columns = [
    { width: 6 },
    { width: 28 },
    { width: 14 },
    { width: 26 },
    { width: 22 },
    { width: 15 },
    { width: 30 },
    { width: 26 },
  ];

  const sheets = Array.from(groups.entries()).map(([className, rows]) => {
    const titleRow = [
      {
        value: sanitizeSpreadsheetCell(
          'Colégio Anglo Emílio Ribas | Anglo Pindamonhangaba'
        ),
        type: String,
        fontWeight: 'bold' as const,
      },
      {
        value: sanitizeSpreadsheetCell(`Turma/Setor: ${className}`),
        type: String,
        fontWeight: 'bold' as const,
      },
    ];

    const headerRow = [
      'Nº',
      'Nome do Aluno / Responsável',
      'RA',
      'Cód. Chrome (Fixo e Reserva)',
      'Status',
      'Nº Carregador',
      'Observações',
      'Assinatura',
    ].map((label) => ({
      value: sanitizeSpreadsheetCell(label),
      type: String,
      fontWeight: 'bold' as const,
    }));

    const dataRows = rows.map((r) => {
      const cells = [
        r.indexNum,
        r.borrowerName,
        r.ra,
        r.chromeCodes,
        r.statusText,
        r.chargerCode,
        r.notes,
        r.hasSignature
          ? `Assinado em ${formatDateTimeBR(r.signatureTimestamp ?? r.deliveredAt)}`
          : 'Pendente',
      ];
      return cells.map((cell) => ({
        value: sanitizeSpreadsheetCell(cell),
        type: String,
      }));
    });

    return {
      sheet: sanitizeSheetName(className, usedNames),
      data: [titleRow, [], headerRow, ...dataRows],
      columns,
    };
  });

  await writeXlsxFile(sheets, { worker: false }).toFile(
    `Anglo_Relatorio_Por_Turma_${stamp}.xlsx`
  );
}

export async function exportByClassPdf(
  ctx: ReportContext,
  selectedClass?: string
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const groups = buildClassGroups(ctx, selectedClass);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const entries = Array.from(groups.entries());
  const stamp = formatLocalDateStamp();

  if (entries.length === 0) {
    addSchoolHeaderPdf(
      doc,
      'Relatório por Turma | Nenhum registro encontrado',
      formatDateTimeBR(new Date().toISOString())
    );
    doc.setFontSize(11);
    doc.text('Não há registros ativos para a turma selecionada.', 14, 40);
    doc.save(`Anglo_Relatorio_Por_Turma_${stamp}.pdf`);
    return;
  }

  for (let i = 0; i < entries.length; i += 1) {
    const [className, rows] = entries[i];
    if (i > 0) doc.addPage();
    addSchoolHeaderPdf(
      doc,
      `Relatório por Turma | ${className}`,
      `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
    );

    const sigCache = new Map<number, PreparedPdfImage>();
    const body = await mapInBatches(rows, 6, async (r, rowIdx) => {
      let sigText = 'Pendente';
      if (r.hasSignature) {
        const resolved = await resolveMediaForPdf(
          r.signatureDataUrl,
          r.signaturePath
        );
        const prepared = await preparePdfImage(resolved);
        if (prepared) {
          sigCache.set(rowIdx, prepared);
          sigText = '';
        } else {
          sigText = 'Assinado';
        }
      }
      return [
        String(r.indexNum),
        r.borrowerName,
        r.ra,
        r.chromeCodes,
        r.statusText,
        r.chargerCode,
        r.notes,
        sigText,
      ];
    });

    autoTable(doc, {
      startY: 30,
      head: [
        [
          'Nº',
          'Nome do Aluno',
          'RA',
          'Cód. Chrome (Fixo e Reserva)',
          'Status',
          'Nº Carregador',
          'Observações',
          'Assinatura',
        ],
      ],
      body,
      styles: {
        fontSize: 8.5,
        cellPadding: 2.3,
        valign: 'middle',
        minCellHeight: 11,
      },
      headStyles: {
        fillColor: [15, 41, 74],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        1: { cellWidth: 46 },
        2: { cellWidth: 24 },
        3: { cellWidth: 40 },
        4: { cellWidth: 32 },
        5: { cellWidth: 24, halign: 'center' },
        6: { cellWidth: 46 },
        7: { cellWidth: 45, halign: 'center' },
      },
      didDrawCell: (data) => {
        if (data.section === 'body' && data.column.index === 7) {
          const img = sigCache.get(data.row.index);
          if (img) {
            const pad = 1.5;
            const maxW = Math.min(data.cell.width - pad * 2, 34);
            const maxH = Math.min(data.cell.height - pad * 2, 8.5);
            const fit = fitImageInBox(
              img.naturalWidth,
              img.naturalHeight,
              maxW,
              maxH
            );
            const baseX = data.cell.x + (data.cell.width - maxW) / 2;
            const baseY = data.cell.y + (data.cell.height - maxH) / 2;
            doc.addImage(
              img.dataUrl,
              img.format,
              baseX + fit.xOffset,
              baseY + fit.yOffset,
              fit.width,
              fit.height
            );
          }
        }
      },
    });
  }

  doc.save(`Anglo_Relatorio_Por_Turma_${stamp}.pdf`);
}

/* ============================================================================
 * 3. RELATÓRIO INDIVIDUAL (PDF de 1 página)
 * ============================================================================ */

export async function exportIndividualPdf(
  ctx: ReportContext,
  assignment: Assignment
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  addSchoolHeaderPdf(
    doc,
    'Ficha Individual de Controle de Chromebook',
    `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
  );

  // Pareamento seguro: linkedFixedEquipmentId OU (ra não-vazio idêntico + borrowerName idêntico)
  const normalizedName = assignment.borrowerName.trim().toLowerCase();
  const normalizedRa = assignment.ra.trim();

  const personActive = !assignment.active
    ? [assignment]
    : ctx.assignments.filter((a) => {
        if (!a.active) return false;
        if (a.id === assignment.id) return true;
        if (
          assignment.mode === 'reserve' &&
          assignment.linkedFixedEquipmentId &&
          a.mode === 'fixed' &&
          a.equipmentId === assignment.linkedFixedEquipmentId
        ) {
          return true;
        }
        if (
          assignment.mode === 'fixed' &&
          a.mode === 'reserve' &&
          a.linkedFixedEquipmentId === assignment.equipmentId
        ) {
          return true;
        }
        if (
          normalizedRa !== '' &&
          a.ra.trim() === normalizedRa &&
          a.borrowerName.trim().toLowerCase() === normalizedName
        ) {
          return true;
        }
        return false;
      });

  const fixedAsg =
    personActive.find((a) => a.mode === 'fixed') ??
    (assignment.mode === 'fixed' ? assignment : null);
  const reserveAsg =
    personActive.find((a) => a.mode === 'reserve') ??
    (assignment.mode === 'reserve' ? assignment : null);

  const fixedEq = fixedAsg
    ? ctx.equipments.find((e) => e.id === fixedAsg.equipmentId)
    : assignment.linkedFixedEquipmentId
      ? ctx.equipments.find((e) => e.id === assignment.linkedFixedEquipmentId)
      : undefined;

  const reserveEq = reserveAsg
    ? ctx.equipments.find((e) => e.id === reserveAsg.equipmentId)
    : undefined;

  const chargerId = fixedAsg?.chargerId ?? reserveAsg?.chargerId ?? assignment.chargerId;

  // Bloco 1: Dados Cadastrais
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 30, pageWidth - 28, 30, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 41, 74);
  doc.text('DADOS CADASTRAIS', 18, 36.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const nameLine = doc.splitTextToSize(`Nome: ${assignment.borrowerName}`, 90)[0] ?? '';
  const classLine =
    doc.splitTextToSize(`Turma / Setor: ${assignment.classOrSector || 'Não informado'}`, 82)[0] ??
    '';
  doc.text(nameLine, 18, 43.5);
  doc.text(`Vínculo: ${getProfileLabel(assignment.profile)}`, 18, 50);
  doc.text(`RA: ${assignment.ra || 'Não informado'}`, 112, 43.5);
  doc.text(classLine, 112, 50);
  doc.text(`Data/Hora de Entrega: ${formatDateTimeBR(assignment.deliveredAt)}`, 18, 56.5);
  if (!assignment.active && assignment.returnedAt) {
    doc.text(`Data/Hora de Devolução: ${formatDateTimeBR(assignment.returnedAt)}`, 112, 56.5);
  }

  // Bloco 2: Equipamentos Vinculados & Observações
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, 64, pageWidth - 28, 34, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 41, 74);
  doc.text('EQUIPAMENTOS VINCULADOS E OBSERVAÇÕES', 18, 70.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  const fixedText = fixedEq
    ? `Chrome ${fixedEq.code} (${getStatusLabel(fixedEq.status)})`
    : 'Nenhum';
  const reserveText = reserveEq
    ? `Chrome ${reserveEq.code} (${getStatusLabel(reserveEq.status)})`
    : 'Nenhum';
  doc.text(`Chrome Fixo: ${fixedText}`, 18, 77.5);
  doc.text(`Chrome Reserva: ${reserveText}`, 112, 77.5);
  doc.text(`Carregador Nº: ${chargerId ? extractEquipmentCode(chargerId) : 'Nenhum'}`, 18, 84);

  const obsLines = doc.splitTextToSize(
    `Observações: ${assignment.notes || 'Sem observações registradas.'}`,
    pageWidth - 36
  );
  doc.setFontSize(8.8);
  doc.text(obsLines.slice(0, 2), 18, 90.5);

  // Bloco 3: Foto na Entrega + Assinatura Digital (lado a lado)
  const boxY = 102;
  const boxH = 56;
  const colW = (pageWidth - 34) / 2;

  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, boxY, colW, boxH, 2.5, 2.5, 'FD');
  doc.roundedRect(14 + colW + 6, boxY, colW, boxH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('FOTOGRAFIA NA ENTREGA', 18, boxY + 6.5);
  doc.text('ASSINATURA DIGITAL', 18 + colW + 6, boxY + 6.5);

  const [resolvedPhoto, resolvedSig] = await Promise.all([
    resolveMediaForPdf(assignment.photoDataUrl, assignment.photoPath),
    resolveMediaForPdf(assignment.signatureDataUrl, assignment.signaturePath),
  ]);
  const [photoPrepared, sigPrepared] = await Promise.all([
    preparePdfImage(resolvedPhoto),
    preparePdfImage(resolvedSig),
  ]);

  if (photoPrepared) {
    const photoBoxX = 18;
    const photoBoxY = boxY + 9.5;
    const photoBoxW = colW - 8;
    const photoBoxH = boxH - 13;
    const fit = fitImageInBox(
      photoPrepared.naturalWidth,
      photoPrepared.naturalHeight,
      photoBoxW,
      photoBoxH
    );
    doc.addImage(
      photoPrepared.dataUrl,
      photoPrepared.format,
      photoBoxX + fit.xOffset,
      photoBoxY + fit.yOffset,
      fit.width,
      fit.height
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184);
    doc.text('Sem fotografia registrada', 14 + colW / 2, boxY + 32, { align: 'center' });
  }

  if (sigPrepared) {
    const sigBoxX = 18 + colW + 6;
    const sigBoxY = boxY + 10;
    const sigBoxW = colW - 8;
    const sigBoxH = 32;
    const fit = fitImageInBox(
      sigPrepared.naturalWidth,
      sigPrepared.naturalHeight,
      sigBoxW,
      sigBoxH
    );
    doc.addImage(
      sigPrepared.dataUrl,
      sigPrepared.format,
      sigBoxX + fit.xOffset,
      sigBoxY + fit.yOffset,
      fit.width,
      fit.height
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Assinado em: ${formatDateTimeBR(assignment.signatureTimestamp ?? assignment.deliveredAt)}`,
      18 + colW + 6,
      boxY + 49
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184);
    doc.text('Assinatura pendente', 14 + colW + 6 + colW / 2, boxY + 32, {
      align: 'center',
    });
  }

  // Bloco 4: Histórico resumido na mesma página (máx 7 linhas para garantir 1 página)
  const relatedIds = new Set<string>([assignment.equipmentId]);
  if (fixedEq) relatedIds.add(fixedEq.id);
  if (reserveEq) relatedIds.add(reserveEq.id);
  if (chargerId) relatedIds.add(chargerId);

  const relatedHistory = ctx.history
    .filter(
      (h) =>
        relatedIds.has(h.equipmentId) ||
        (h.borrowerName &&
          h.borrowerName.toLowerCase() === assignment.borrowerName.toLowerCase())
    )
    .slice(0, 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 41, 74);
  doc.text('HISTÓRICO DE MOVIMENTAÇÕES', 14, 166);

  autoTable(doc, {
    startY: 169,
    head: [['Data / Hora', 'Equipamento', 'Descrição', 'Operador TI']],
    body:
      relatedHistory.length > 0
        ? relatedHistory.map((h) => [
            formatDateTimeBR(h.timestamp),
            extractEquipmentCode(h.equipmentId) || h.equipmentId,
            h.details,
            h.operator,
          ])
        : [
            [
              'Sem data',
              extractEquipmentCode(assignment.equipmentId) || assignment.equipmentId,
              'Sem movimentações adicionais',
              'Sistema',
            ],
          ],
    styles: {
      fontSize: 8,
      cellPadding: 2,
    },
    headStyles: {
      fillColor: [15, 41, 74],
      textColor: [255, 255, 255],
    },
    columnStyles: {
      0: { cellWidth: 32 },
      1: { cellWidth: 24 },
      2: { cellWidth: 88 },
      3: { cellWidth: 38 },
    },
    margin: { left: 14, right: 14, bottom: 12 },
  });

  const safeName =
    assignment.borrowerName
      .replace(/[^a-zA-Z0-9À-ÿ]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30) || 'Cadastro';
  doc.save(`Anglo_Ficha_${safeName}_${formatLocalDateStamp()}.pdf`);
}

function buildSafePdfFileName(borrowerName: string): string {
  return (
    borrowerName
      .replace(/[^a-zA-Z0-9À-ÿ]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30) || 'Titular'
  );
}

function sanitizePathSegment(value: string, fallback: string): string {
  const clean = value
    .replace(/[^a-zA-Z0-9À-ÿ]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return clean || fallback;
}

function getExactEquipmentCode(
  equipmentId: string | null | undefined,
  equipments: Equipment[]
): string {
  if (!equipmentId) return '';
  const found = equipments.find((e) => e.id === equipmentId);
  if (found?.code) return found.code;
  return extractEquipmentCode(equipmentId) || equipmentId;
}

function formatSafeDateBR(iso: string | null | undefined): string {
  const formatted = formatDateBR(iso);
  return formatted === '—' ? formatDateBR(new Date().toISOString()) : formatted;
}

function formatSafeDateTimeBR(
  iso: string | null | undefined,
  fallbackText = 'Não informado'
): string {
  if (!iso) return fallbackText;
  const formatted = formatDateTimeBR(iso);
  return formatted === '—' ? fallbackText : formatted;
}

interface PdfLayoutCursor {
  pageWidth: number;
  contentWidth: number;
  getY: () => number;
  setY: (nextY: number) => void;
  ensureSpace: (neededHeight: number) => void;
  writeWrapped: (
    text: string,
    opts?: {
      x?: number;
      maxWidth?: number;
      fontSize?: number;
      fontStyle?: 'normal' | 'bold' | 'italic';
      color?: [number, number, number];
      lineHeight?: number;
      spacingAfter?: number;
    }
  ) => void;
}

function createPdfLayoutCursor(
  doc: JsPDFType,
  headerTitle: string,
  headerSubtitle: string
): PdfLayoutCursor {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - 28;
  const bottomLimit = pageHeight - 16;
  let y = 30;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > bottomLimit) {
      doc.addPage();
      addSchoolHeaderPdf(doc, headerTitle, `${headerSubtitle} (cont.)`);
      y = 32;
    }
  };

  const writeWrapped: PdfLayoutCursor['writeWrapped'] = (text, opts = {}) => {
    const {
      x = 14,
      maxWidth = contentWidth,
      fontSize = 8.6,
      fontStyle = 'normal',
      color = [30, 41, 59],
      lineHeight = 4.1,
      spacingAfter = 1.6,
    } = opts;
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, maxWidth);
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      doc.setFont('helvetica', fontStyle);
      doc.setFontSize(fontSize);
      doc.setTextColor(color[0], color[1], color[2]);
      doc.text(line, x, y);
      y += lineHeight;
    }
    y += spacingAfter;
  };

  return {
    pageWidth,
    contentWidth,
    getY: () => y,
    setY: (nextY: number) => {
      y = nextY;
    },
    ensureSpace,
    writeWrapped,
  };
}

/* ============================================================================
 * 4. TERMOS OFICIAIS DE COMODATO E DEVOLUÇÃO (COMPARTILHADO INDIVIDUAL + LOTE)
 * ============================================================================ */

export async function appendFixedDeliveryContractPages(
  doc: JsPDFType,
  assignment: Assignment,
  ctx: ReportContext,
  startOnNewPage: boolean
): Promise<void> {
  if (startOnNewPage) {
    doc.addPage();
  }

  const version = assignment.deliveryContractVersion || FIXED_CONTRACT_VERSION;
  const headerTitle = 'COLÉGIO ANGLO EMÍLIO RIBAS - TERMO DE COMODATO';
  const headerSubtitle = `Versão ${version}`;

  addSchoolHeaderPdf(doc, headerTitle, headerSubtitle);
  const cursor = createPdfLayoutCursor(doc, headerTitle, headerSubtitle);
  const { pageWidth, contentWidth } = cursor;

  const eq = ctx.equipments.find((e) => e.id === assignment.equipmentId);
  const chromeCode = getExactEquipmentCode(assignment.equipmentId, ctx.equipments);
  const model = eq?.model?.trim() || 'Chromebook Educacional';
  const wmac = eq?.wmac?.trim() || '';
  const chargerCode = assignment.chargerId
    ? getExactEquipmentCode(assignment.chargerId, ctx.equipments)
    : '';

  // Sub-banner institucional
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, cursor.getY(), contentWidth, 12, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('TERMO DE COMODATO', 18, cursor.getY() + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    'Organização Gama Atividades Educacionais Ltda. | CNPJ 06.219.875/0001-65',
    18,
    cursor.getY() + 9.8
  );
  cursor.setY(cursor.getY() + 16);

  // Partes: Comodante & Comodatário
  cursor.writeWrapped('PARTES CONTRATANTES', {
    fontSize: 9.5,
    fontStyle: 'bold',
    color: [15, 41, 74],
    lineHeight: 4.4,
    spacingAfter: 1.5,
  });

  cursor.writeWrapped(
    `1. COMODANTE: ${ANGLO_INSTITUTION.legalName}, com sede na ${ANGLO_INSTITUTION.address}, inscrita no CNPJ/MF sob o nº ${ANGLO_INSTITUTION.cnpj}.`,
    { fontSize: 8.6, lineHeight: 4.1, spacingAfter: 2 }
  );

  cursor.writeWrapped(
    '2. COMODATÁRIO: Eu ___________________________________________, residente na ___________________________________________________, com CPF _______________________,',
    { fontSize: 8.6, lineHeight: 4.3, spacingAfter: 1.2 }
  );

  cursor.writeWrapped(
    `responsável pelo(a) titular/aluno(a): ${assignment.borrowerName} | Vínculo: ${getProfileLabel(assignment.profile)} | RA/RM: ${assignment.ra || 'Não informado'} | Turma/Setor: ${assignment.classOrSector || 'Não informado'}.`,
    { fontSize: 8.7, fontStyle: 'bold', color: [15, 23, 42], lineHeight: 4.2, spacingAfter: 3 }
  );

  // Considerandos
  cursor.writeWrapped('CONSIDERANDOS', {
    fontSize: 9.5,
    fontStyle: 'bold',
    color: [15, 41, 74],
    lineHeight: 4.4,
    spacingAfter: 1.2,
  });
  for (const paragraph of FIXED_DELIVERY_CONTRACT.preamble) {
    cursor.writeWrapped(paragraph, {
      fontSize: 8.4,
      lineHeight: 4,
      spacingAfter: 1.5,
    });
  }

  // Quadro de identificação do equipamento
  cursor.ensureSpace(22);
  const eqBoxY = cursor.getY();
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, eqBoxY, contentWidth, 20, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(15, 41, 74);
  const recitalLines = doc.splitTextToSize(
    buildComodatoEquipmentRecital(model, chromeCode, wmac),
    contentWidth - 8
  );
  doc.text(recitalLines.slice(0, 2), 18, eqBoxY + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Carregador vinculado: ${chargerCode || 'Nenhum'}`,
    18,
    eqBoxY + 14.5
  );
  doc.text(
    `Data / Hora de entrega: ${formatSafeDateTimeBR(assignment.deliveredAt)}`,
    110,
    eqBoxY + 14.5
  );
  cursor.setY(eqBoxY + 24);

  // Cláusulas 1 a 7
  for (const section of FIXED_DELIVERY_CONTRACT.sections) {
    cursor.ensureSpace(14);
    cursor.writeWrapped(section.heading, {
      fontSize: 9.2,
      fontStyle: 'bold',
      color: [15, 41, 74],
      lineHeight: 4.3,
      spacingAfter: 1,
    });
    for (const item of section.items) {
      cursor.writeWrapped(item, {
        fontSize: 8.4,
        lineHeight: 4,
        spacingAfter: 1.4,
      });
    }
    cursor.setY(cursor.getY() + 1);
  }

  // Caixa de aceite digital + fotografia + assinatura + bloco formal de assinaturas
  cursor.ensureSpace(112);

  const acceptY = cursor.getY();
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, acceptY, contentWidth, 12, 2, 2, 'FD');
  const acceptanceText = assignment.deliveryContractAccepted
    ? `Aceito digitalmente em ${formatSafeDateTimeBR(assignment.signatureTimestamp ?? assignment.deliveredAt)} (${version})`
    : 'Pendente';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(
    assignment.deliveryContractAccepted ? 21 : 180,
    assignment.deliveryContractAccepted ? 128 : 83,
    assignment.deliveryContractAccepted ? 61 : 9
  );
  doc.text(`Aceite digital: ${acceptanceText}`, 18, acceptY + 7.5);
  cursor.setY(acceptY + 15);

  const mediaY = cursor.getY();
  const mediaH = 54;
  const colW = (contentWidth - 6) / 2;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, mediaY, colW, mediaH, 2, 2, 'FD');
  doc.roundedRect(14 + colW + 6, mediaY, colW, mediaH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(15, 41, 74);
  doc.text('FOTOGRAFIA NA ENTREGA', 18, mediaY + 6);
  doc.text('ASSINATURA DIGITAL DE RETIRADA', 18 + colW + 6, mediaY + 6);

  const [resolvedPhoto, resolvedSig] = await Promise.all([
    resolveMediaForPdf(assignment.photoDataUrl, assignment.photoPath),
    resolveMediaForPdf(assignment.signatureDataUrl, assignment.signaturePath),
  ]);
  const [photoPrepared, sigPrepared] = await Promise.all([
    preparePdfImage(resolvedPhoto),
    preparePdfImage(resolvedSig),
  ]);

  if (photoPrepared) {
    const fit = fitImageInBox(
      photoPrepared.naturalWidth,
      photoPrepared.naturalHeight,
      colW - 8,
      mediaH - 13
    );
    doc.addImage(
      photoPrepared.dataUrl,
      photoPrepared.format,
      18 + fit.xOffset,
      mediaY + 9 + fit.yOffset,
      fit.width,
      fit.height
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.4);
    doc.setTextColor(100, 116, 139);
    doc.text('Sem fotografia registrada', 14 + colW / 2, mediaY + 30, {
      align: 'center',
    });
  }

  if (sigPrepared) {
    const fit = fitImageInBox(
      sigPrepared.naturalWidth,
      sigPrepared.naturalHeight,
      colW - 8,
      30
    );
    doc.addImage(
      sigPrepared.dataUrl,
      sigPrepared.format,
      18 + colW + 6 + fit.xOffset,
      mediaY + 9 + fit.yOffset,
      fit.width,
      fit.height
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Assinado em: ${formatSafeDateTimeBR(assignment.signatureTimestamp ?? assignment.deliveredAt)}`,
      18 + colW + 6,
      mediaY + 48
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.4);
    doc.setTextColor(100, 116, 139);
    doc.text('Assinatura pendente', 14 + colW + 6 + colW / 2, mediaY + 30, {
      align: 'center',
    });
  }

  cursor.setY(mediaY + mediaH + 6);

  // Bloco formal de assinaturas (Comodante, Comodatário e 2 Testemunhas)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Pindamonhangaba/SP, ${formatSafeDateBR(assignment.deliveredAt)}. Responsável TI: ${assignment.deliveredBy || 'Equipe de TI'}.`,
    14,
    cursor.getY()
  );
  const sigTopY = cursor.getY() + 12;
  const lineW = (contentWidth - 12) / 2;

  doc.setDrawColor(100, 116, 139);
  doc.line(14, sigTopY, 14 + lineW, sigTopY);
  doc.line(14 + lineW + 12, sigTopY, pageWidth - 14, sigTopY);
  doc.setFontSize(8);
  doc.text('COMODANTE (Colégio Anglo Emílio Ribas)', 14, sigTopY + 4.5);
  doc.text('COMODATÁRIO (Responsável Legal / Titular)', 14 + lineW + 12, sigTopY + 4.5);

  const witnessY = sigTopY + 15;
  doc.line(14, witnessY, 14 + lineW, witnessY);
  doc.line(14 + lineW + 12, witnessY, pageWidth - 14, witnessY);
  doc.text('TESTEMUNHA 1 (Nome / CPF)', 14, witnessY + 4.5);
  doc.text('TESTEMUNHA 2 (Nome / CPF)', 14 + lineW + 12, witnessY + 4.5);
}

export async function appendFixedReturnContractPages(
  doc: JsPDFType,
  assignment: Assignment,
  ctx: ReportContext,
  startOnNewPage: boolean
): Promise<void> {
  if (startOnNewPage) {
    doc.addPage();
  }

  const version = assignment.returnContractVersion || FIXED_CONTRACT_VERSION;
  const headerTitle = 'COLÉGIO ANGLO EMÍLIO RIBAS - TERMO DE DEVOLUÇÃO DE CHROMEBOOK';
  const headerSubtitle = `Versão ${version}`;

  addSchoolHeaderPdf(doc, headerTitle, headerSubtitle);
  const cursor = createPdfLayoutCursor(doc, headerTitle, headerSubtitle);
  const { pageWidth, contentWidth } = cursor;

  const eq = ctx.equipments.find((e) => e.id === assignment.equipmentId);
  const chromeCode = getExactEquipmentCode(assignment.equipmentId, ctx.equipments);
  const chargerCode = assignment.chargerId
    ? getExactEquipmentCode(assignment.chargerId, ctx.equipments)
    : '';

  // Subtítulo oficial
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, cursor.getY(), contentWidth, 12, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 41, 74);
  doc.text(FIXED_RETURN_CONTRACT.title, 18, cursor.getY() + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${FIXED_RETURN_CONTRACT.subtitle} | CNPJ ${ANGLO_INSTITUTION.cnpj}`,
    18,
    cursor.getY() + 9.8
  );
  cursor.setY(cursor.getY() + 16);

  // 1. IDENTIFICAÇÃO DO(A) ALUNO(A) / COMODATÁRIO(A)
  cursor.ensureSpace(32);
  const idBoxY = cursor.getY();
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, idBoxY, contentWidth, 29, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 41, 74);
  doc.text('1. IDENTIFICAÇÃO DO(A) ALUNO(A) / COMODATÁRIO(A)', 18, idBoxY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(30, 41, 59);
  const returnNameLine = doc.splitTextToSize(`Nome: ${assignment.borrowerName}`, 90)[0] ?? '';
  const returnClassLine =
    doc.splitTextToSize(`Turma / Setor: ${assignment.classOrSector || 'Não informado'}`, 82)[0] ??
    '';
  doc.text(returnNameLine, 18, idBoxY + 12.5);
  doc.text(`RA: ${assignment.ra || 'Não informado'}`, 112, idBoxY + 12.5);
  doc.text(`Vínculo: ${getProfileLabel(assignment.profile)}`, 18, idBoxY + 18.5);
  doc.text(returnClassLine, 112, idBoxY + 18.5);
  doc.text(
    `Data de Entrega: ${formatSafeDateTimeBR(assignment.deliveredAt)}`,
    18,
    idBoxY + 24.5
  );
  doc.text(
    `Data de Devolução: ${formatSafeDateTimeBR(assignment.returnedAt, 'Não devolvido')}`,
    112,
    idBoxY + 24.5
  );
  cursor.setY(idBoxY + 33);

  // 2. IDENTIFICAÇÃO DO EQUIPAMENTO
  cursor.writeWrapped('2. IDENTIFICAÇÃO DO EQUIPAMENTO', {
    fontSize: 9.2,
    fontStyle: 'bold',
    color: [15, 41, 74],
    lineHeight: 4.3,
    spacingAfter: 1.2,
  });
  cursor.writeWrapped(FIXED_RETURN_CONTRACT.declaration, {
    fontSize: 8.4,
    lineHeight: 4,
    spacingAfter: 2,
  });

  cursor.ensureSpace(20);
  const eqBoxY = cursor.getY();
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, eqBoxY, contentWidth, 18, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Marca / Modelo: ${eq?.model?.trim() || 'Chromebook Educacional'}`,
    18,
    eqBoxY + 6.5
  );
  const cleanSerial = eq?.serialNumber?.trim() ?? '';
  const serialSuffix =
    cleanSerial && cleanSerial.toUpperCase() !== (chromeCode || '').toUpperCase()
      ? ` (${cleanSerial})`
      : '';
  doc.text(
    `Código / Série: ${chromeCode || 'Não informado'}${serialSuffix}`,
    112,
    eqBoxY + 6.5
  );
  doc.text(
    `Endereço MAC (WMAC): ${eq?.wmac?.trim() || 'Não informado'}`,
    18,
    eqBoxY + 13
  );
  doc.text(
    `Carregador Vinculado: ${chargerCode || 'Sem carregador vinculado'}`,
    112,
    eqBoxY + 13
  );
  cursor.setY(eqBoxY + 22);

  // 3. CONFERÊNCIA DOS BENS E ACESSÓRIOS
  cursor.ensureSpace(44);
  cursor.writeWrapped('3. CONFERÊNCIA DOS BENS E ACESSÓRIOS', {
    fontSize: 9.2,
    fontStyle: 'bold',
    color: [15, 41, 74],
    lineHeight: 4.3,
    spacingAfter: 1.2,
  });

  const chargerCheckLine = !assignment.chargerId
    ? '(N/A) Carregador (sem carregador vinculado)'
    : assignment.returnChargerReturned === true
      ? `(X) Carregador (${chargerCode} - Devolvido)`
      : `( ) Carregador (${chargerCode} - Não devolvido)`;
  const boxCheckLine = `${assignment.returnBoxReturned === true ? '(X)' : '( )'} Embalagem original (caixa de papelão)`;
  const isGoodCondition = assignment.returnCondition === 'good';
  const hasDamageOrPending = Boolean(
    assignment.returnCondition && assignment.returnCondition !== 'good'
  );

  cursor.writeWrapped(
    `(X) Chromebook   |   ${chargerCheckLine}   |   ${boxCheckLine}`,
    { fontSize: 8.6, fontStyle: 'bold', lineHeight: 4.2, spacingAfter: 1.5 }
  );
  cursor.writeWrapped(
    `${isGoodCondition ? '(X)' : '( )'} Bom estado de conservação.     ${hasDamageOrPending ? '(X)' : '( )'} Apresenta avarias ou danos, conforme descrição abaixo:`,
    { fontSize: 8.6, lineHeight: 4.2, spacingAfter: 1.2 }
  );
  cursor.writeWrapped(
    `Estado verificado: ${getReturnConditionLabel(assignment.returnCondition)}`,
    { fontSize: 8.6, fontStyle: 'bold', lineHeight: 4.2, spacingAfter: 1.2 }
  );
  const notesText =
    assignment.returnNotes?.trim() ||
    '____________________________________________________________________________________';
  cursor.writeWrapped(`Observações: ${notesText}`, {
    fontSize: 8.4,
    lineHeight: 4,
    spacingAfter: 3,
  });

  // 4. DA FORMALIZAÇÃO DA DEVOLUÇÃO E VISTORIA TÉCNICA (15 dias úteis)
  cursor.ensureSpace(22);
  cursor.writeWrapped('4. DA FORMALIZAÇÃO DA DEVOLUÇÃO E VISTORIA TÉCNICA', {
    fontSize: 9.2,
    fontStyle: 'bold',
    color: [15, 41, 74],
    lineHeight: 4.3,
    spacingAfter: 1.2,
  });
  for (const paragraph of FIXED_RETURN_CONTRACT.formalizationParagraphs) {
    cursor.writeWrapped(paragraph, {
      fontSize: 8.4,
      lineHeight: 4,
      spacingAfter: 1.5,
    });
  }
  cursor.writeWrapped(
    `Confirmação de ciência na devolução: ${assignment.returnContractAccepted ? `Aceito digitalmente (${version})` : 'Pendente'}`,
    { fontSize: 8.5, fontStyle: 'bold', color: [15, 41, 74], lineHeight: 4.1, spacingAfter: 3 }
  );

  // 5. DATA E ASSINATURAS
  cursor.ensureSpace(68);
  cursor.writeWrapped('5. DATA E ASSINATURAS', {
    fontSize: 9.2,
    fontStyle: 'bold',
    color: [15, 41, 74],
    lineHeight: 4.3,
    spacingAfter: 1.2,
  });

  const sigBlockY = cursor.getY();
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, sigBlockY, contentWidth, 58, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Data da devolução: ${formatSafeDateTimeBR(assignment.returnedAt, 'Pendente')}`,
    18,
    sigBlockY + 6
  );
  doc.text(
    'Nome do(a) responsável pela devolução: ______________________________________   CPF: ______________________',
    18,
    sigBlockY + 12
  );

  const resolvedReturnSig = await resolveMediaForPdf(
    assignment.returnSignatureDataUrl,
    assignment.returnSignaturePath
  );
  const returnSigPrepared = await preparePdfImage(resolvedReturnSig);

  if (returnSigPrepared) {
    const fit = fitImageInBox(
      returnSigPrepared.naturalWidth,
      returnSigPrepared.naturalHeight,
      82,
      26
    );
    doc.addImage(
      returnSigPrepared.dataUrl,
      returnSigPrepared.format,
      18 + fit.xOffset,
      sigBlockY + 15 + fit.yOffset,
      fit.width,
      fit.height
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Assinado digitalmente em: ${formatSafeDateTimeBR(assignment.returnSignatureTimestamp ?? assignment.returnedAt)}`,
      18,
      sigBlockY + 46
    );
  } else {
    doc.setDrawColor(100, 116, 139);
    doc.line(18, sigBlockY + 38, 100, sigBlockY + 38);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text('Assinatura do(a) Responsável / Titular', 18, sigBlockY + 43);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Representante TI: ${assignment.returnedBy || 'Equipe de TI'}`,
    114,
    sigBlockY + 24
  );
  doc.setDrawColor(100, 116, 139);
  doc.line(114, sigBlockY + 38, pageWidth - 18, sigBlockY + 38);
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text('Assinatura / Carimbo da Instituição', 114, sigBlockY + 43);

  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Pindamonhangaba/SP, ${formatSafeDateBR(assignment.returnedAt ?? assignment.deliveredAt)}.`,
    18,
    sigBlockY + 53
  );
}

export async function exportFixedDeliveryContractPdf(
  assignment: Assignment,
  ctx: ReportContext
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await appendFixedDeliveryContractPages(doc, assignment, ctx, false);
  doc.save(
    `Anglo_Termo_Entrega_${buildSafePdfFileName(assignment.borrowerName)}_${formatLocalDateStamp()}.pdf`
  );
}

export async function exportFixedReturnContractPdf(
  assignment: Assignment,
  ctx: ReportContext
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  await appendFixedReturnContractPages(doc, assignment, ctx, false);
  doc.save(
    `Anglo_Termo_Devolucao_${buildSafePdfFileName(assignment.borrowerName)}_${formatLocalDateStamp()}.pdf`
  );
}

/* ============================================================================
 * 5. EXPORTAÇÕES EM LOTE PARA COORDENAÇÃO (PDF ÚNICO, ZIP E PLANILHA EXCEL)
 * ============================================================================ */

export type ContractsBundleType = 'both' | 'delivery' | 'return';

function selectMatchingFixedAssignments(
  targetAssignments: Assignment[],
  bundleType: ContractsBundleType
): Assignment[] {
  const fixed = targetAssignments.filter((a) => a.mode === 'fixed');
  const includeDelivery = bundleType === 'both' || bundleType === 'delivery';
  const includeReturn = bundleType === 'both' || bundleType === 'return';

  return fixed.filter(
    (a) => includeDelivery || (includeReturn && !a.active && Boolean(a.returnedAt))
  );
}

export async function exportContractsBundlePdf(
  targetAssignments: Assignment[],
  ctx: ReportContext,
  options?: { bundleType?: ContractsBundleType; filterLabel?: string }
): Promise<void> {
  const bundleType = options?.bundleType ?? 'both';
  const filterLabel = options?.filterLabel?.trim() || 'Todos os registros';
  const matching = selectMatchingFixedAssignments(targetAssignments, bundleType);

  if (matching.length === 0) {
    throw new Error('Nenhum contrato encontrado para o filtro selecionado.');
  }

  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const stamp = formatLocalDateStamp();

  addSchoolHeaderPdf(
    doc,
    'DOSSIÊ DE CONTRATOS E DEVOLUÇÕES - COORDENAÇÃO',
    `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
  );

  const activeCount = matching.filter((a) => a.active).length;
  const returnedCount = matching.filter((a) => !a.active && Boolean(a.returnedAt)).length;
  const issuesCount = matching.filter(
    (a) => !a.active && Boolean(a.returnCondition && a.returnCondition !== 'good')
  ).length;
  const unsignedCount = matching.filter(
    (a) => !a.signatureDataUrl && !a.signaturePath
  ).length;

  const bundleLabel =
    bundleType === 'both'
      ? 'Comodatos + Devoluções'
      : bundleType === 'delivery'
        ? 'Somente Termos de Comodato'
        : 'Somente Termos de Devolução';

  const contentWidth = pageWidth - 28;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const filterLines: string[] = doc.splitTextToSize(
    `Filtro aplicado: ${filterLabel}`,
    contentWidth - 8
  );
  const filterLineHeight = 4.2;
  const boxTop = 30;
  const filterStartY = 61;
  const boxHeight =
    filterStartY - boxTop + Math.max(1, filterLines.length) * filterLineHeight + 2;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, boxTop, contentWidth, boxHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('RESUMO DO LOTE PARA COORDENAÇÃO', 18, 36.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Escopo: ${bundleLabel}`, 18, 43);
  doc.text(`Total de contratos no índice: ${matching.length}`, 112, 43);
  doc.text(`Comodatos ativos: ${activeCount}`, 18, 49);
  doc.text(`Devoluções concluídas: ${returnedCount}`, 112, 49);
  doc.text(
    `Avarias/Pendências: ${issuesCount} | Sem assinatura: ${unsignedCount}`,
    18,
    55
  );
  for (let i = 0; i < filterLines.length; i += 1) {
    doc.text(filterLines[i], 18, filterStartY + i * filterLineHeight);
  }

  const indexRows = matching.map((asg, index) => {
    const code = getExactEquipmentCode(asg.equipmentId, ctx.equipments) || 'Não informado';
    const isReturned = !asg.active && Boolean(asg.returnedAt);
    return [
      String(index + 1),
      asg.borrowerName,
      asg.ra || 'Não informado',
      asg.classOrSector || 'Sem turma',
      code,
      asg.active ? 'Fixo Ativo' : 'Devolvido',
      formatSafeDateBR(asg.deliveredAt),
      isReturned ? formatSafeDateBR(asg.returnedAt) : 'Em aberto',
      isReturned ? getReturnConditionLabel(asg.returnCondition) : 'Em uso',
    ];
  });

  autoTable(doc, {
    startY: boxTop + boxHeight + 4,
    head: [
      [
        'Nº',
        'Titular',
        'RA',
        'Turma',
        'Chromebook',
        'Status',
        'Entrega',
        'Devolução',
        'Condição',
      ],
    ],
    body: indexRows,
    styles: {
      fontSize: 7.4,
      cellPadding: 1.8,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 41, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 34 },
      2: { cellWidth: 16 },
      3: { cellWidth: 20 },
      4: { cellWidth: 22 },
      5: { cellWidth: 18 },
      6: { cellWidth: 19 },
      7: { cellWidth: 19 },
      8: { cellWidth: 25 },
    },
    margin: { left: 14, right: 14, bottom: 14 },
  });

  const includeDelivery = bundleType === 'both' || bundleType === 'delivery';
  const includeReturn = bundleType === 'both' || bundleType === 'return';

  for (const asg of matching) {
    if (includeDelivery) {
      await appendFixedDeliveryContractPages(doc, asg, ctx, true);
    }
    if (includeReturn && !asg.active && Boolean(asg.returnedAt)) {
      await appendFixedReturnContractPages(doc, asg, ctx, true);
    }
  }

  doc.save(`Anglo_Contratos_Coordenacao_${stamp}.pdf`);
}

export async function exportContractsBundleZip(
  targetAssignments: Assignment[],
  ctx: ReportContext,
  options?: { bundleType?: ContractsBundleType; filterLabel?: string }
): Promise<void> {
  const bundleType = options?.bundleType ?? 'both';
  const fixed = targetAssignments.filter((a) => a.mode === 'fixed');
  const includeDelivery = bundleType === 'both' || bundleType === 'delivery';
  const includeReturn = bundleType === 'both' || bundleType === 'return';

  type BundleTask = { kind: 'delivery' | 'return'; assignment: Assignment };
  const tasks: BundleTask[] = [];
  for (const asg of fixed) {
    if (includeDelivery) {
      tasks.push({ kind: 'delivery', assignment: asg });
    }
    if (includeReturn && !asg.active && Boolean(asg.returnedAt)) {
      tasks.push({ kind: 'return', assignment: asg });
    }
  }

  if (tasks.length === 0) {
    throw new Error('Nenhum contrato encontrado para o filtro selecionado.');
  }

  const { jsPDF } = await import('jspdf');
  const entries: Array<{ filename: string; data: Uint8Array }> = new Array(tasks.length);
  const CHUNK_SIZE = 4;

  for (let start = 0; start < tasks.length; start += CHUNK_SIZE) {
    const chunk = tasks.slice(start, start + CHUNK_SIZE);
    await Promise.all(
      chunk.map(async (task, offset) => {
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        if (task.kind === 'delivery') {
          await appendFixedDeliveryContractPages(doc, task.assignment, ctx, false);
        } else {
          await appendFixedReturnContractPages(doc, task.assignment, ctx, false);
        }

        const safeTurma = sanitizePathSegment(
          task.assignment.classOrSector || 'Sem_Turma',
          'Sem_Turma'
        );
        const safeNome = buildSafePdfFileName(task.assignment.borrowerName);
        const safeCodigo = sanitizePathSegment(
          getExactEquipmentCode(task.assignment.equipmentId, ctx.equipments) || 'Equipamento',
          'Equipamento'
        );

        const filename =
          task.kind === 'delivery'
            ? `Comodatos/Termo_Comodato_${safeTurma}_${safeNome}_${safeCodigo}.pdf`
            : `Devolucoes/Termo_Devolucao_${safeTurma}_${safeNome}_${safeCodigo}.pdf`;

        const arrayBuffer = doc.output('arraybuffer') as ArrayBuffer;
        entries[start + offset] = {
          filename,
          data: new Uint8Array(arrayBuffer),
        };
      })
    );
  }

  const zipBlob = createZipBlob(entries);
  const stamp = formatLocalDateStamp();
  const url = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Anglo_Contratos_Coordenacao_${stamp}.zip`;
  link.click();
  // Defer revocation so Safari/iOS WebKit completes reading the blob URL
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function exportContractsSummaryExcel(
  targetAssignments: Assignment[],
  ctx: ReportContext
): Promise<void> {
  const fixed = targetAssignments.filter((a) => a.mode === 'fixed');
  if (fixed.length === 0) {
    throw new Error('Nenhum contrato encontrado para o filtro selecionado.');
  }

  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const returned = fixed.filter((a) => !a.active && Boolean(a.returnedAt));

  const headers = [
    'Nome',
    'RA',
    'Turma/Setor',
    'Vínculo',
    'Código Chromebook',
    'Modelo',
    'WMAC',
    'Carregador',
    'Status',
    'Data Entrega',
    'Termo Aceito',
    'Versão Termo',
    'Assinatura Entrega',
    'Data Devolução',
    'Condição Devolução',
    'Carregador Devolvido',
    'Caixa Original',
    'Assinatura Devolução',
    'Observações',
  ];

  const headerRow = headers.map((label) => ({
    value: sanitizeSpreadsheetCell(label),
    type: String,
    fontWeight: 'bold' as const,
  }));

  const buildRows = (list: Assignment[]) =>
    list.map((a) => {
      const eq = ctx.equipments.find((e) => e.id === a.equipmentId);
      const isReturned = !a.active && Boolean(a.returnedAt);
      const chargerLabel = a.chargerId
        ? getExactEquipmentCode(a.chargerId, ctx.equipments)
        : 'Nenhum';
      const chargerReturnedLabel = !a.chargerId
        ? 'Sem carregador'
        : !isReturned
          ? 'Em aberto'
          : a.returnChargerReturned === true
            ? 'Sim'
            : a.returnChargerReturned === false
              ? 'Não'
              : 'Não informado';
      const boxReturnedLabel = !isReturned
        ? 'Em aberto'
        : a.returnBoxReturned === true
          ? 'Sim'
          : a.returnBoxReturned === false
            ? 'Não'
            : 'Não informado';
      const returnSigLabel = !isReturned
        ? 'Em aberto'
        : a.returnSignatureDataUrl || a.returnSignaturePath
          ? `Assinado em ${formatSafeDateTimeBR(a.returnSignatureTimestamp ?? a.returnedAt)}`
          : 'Pendente';
      const combinedNotes =
        [a.notes?.trim(), a.returnNotes?.trim()].filter(Boolean).join(' | ') ||
        'Sem observações';

      const cells = [
        a.borrowerName,
        a.ra || 'Não informado',
        a.classOrSector || 'Sem turma',
        getProfileLabel(a.profile),
        getExactEquipmentCode(a.equipmentId, ctx.equipments) || 'Não informado',
        eq?.model?.trim() || 'Não informado',
        eq?.wmac?.trim() || 'Não informado',
        chargerLabel,
        a.active ? 'Fixo Ativo' : 'Devolvido',
        formatSafeDateTimeBR(a.deliveredAt),
        a.deliveryContractAccepted ? 'Sim' : 'Não',
        a.deliveryContractVersion || FIXED_CONTRACT_VERSION,
        getSignatureExcelText(a),
        isReturned ? formatSafeDateTimeBR(a.returnedAt) : 'Em aberto',
        isReturned ? getReturnConditionLabel(a.returnCondition) : 'Em aberto',
        chargerReturnedLabel,
        boxReturnedLabel,
        returnSigLabel,
        combinedNotes,
      ];

      return cells.map((cell) => ({
        value: sanitizeSpreadsheetCell(cell),
        type: String,
      }));
    });

  const columns = [
    { width: 26 },
    { width: 14 },
    { width: 20 },
    { width: 20 },
    { width: 18 },
    { width: 20 },
    { width: 18 },
    { width: 15 },
    { width: 14 },
    { width: 19 },
    { width: 13 },
    { width: 13 },
    { width: 24 },
    { width: 19 },
    { width: 22 },
    { width: 18 },
    { width: 15 },
    { width: 24 },
    { width: 32 },
  ];

  const stamp = formatLocalDateStamp();
  await writeXlsxFile(
    [
      {
        sheet: 'Contratos de Comodato',
        data: [headerRow, ...buildRows(fixed)],
        columns,
      },
      {
        sheet: 'Devolucoes Registradas',
        data: [headerRow, ...buildRows(returned)],
        columns,
      },
    ],
    { worker: false }
  ).toFile(`Anglo_Contratos_Coordenacao_${stamp}.xlsx`);
}

/**
 * LGPD Art. 18 portability export: downloads a structured JSON dossier scoped strictly to one assignment/titular.
 */
export function exportTitularLgpdJson(
  assignment: Assignment,
  ctx: Pick<ReportContext, 'equipments' | 'history'>
): void {
  const eq = ctx.equipments.find((e) => e.id === assignment.equipmentId);
  const charger = assignment.chargerId
    ? ctx.equipments.find((e) => e.id === assignment.chargerId)
    : null;
  const relatedHistory = ctx.history.filter(
    (entry) =>
      entry.equipmentId === assignment.equipmentId &&
      (!entry.borrowerName || entry.borrowerName === assignment.borrowerName)
  );

  const payload = {
    exportedAt: new Date().toISOString(),
    basis: 'LGPD - Art. 18 (Portabilidade e Acesso do Titular)',
    institution: ANGLO_INSTITUTION.shortName,
    holder: {
      borrowerName: assignment.borrowerName,
      ra: assignment.ra,
      classOrSector: assignment.classOrSector,
      profile: getProfileLabel(assignment.profile),
    },
    custody: {
      assignmentId: assignment.id,
      mode: assignment.mode,
      active: assignment.active,
      equipmentCode: eq?.code ?? extractEquipmentCode(assignment.equipmentId),
      equipmentModel: eq?.model ?? '',
      equipmentWmac: eq?.wmac ?? '',
      chargerCode: charger?.code ?? (assignment.chargerId ? extractEquipmentCode(assignment.chargerId) : null),
      deliveredAt: assignment.deliveredAt,
      returnedAt: assignment.returnedAt,
      deliveryContractAccepted: Boolean(assignment.deliveryContractAccepted),
      deliveryContractVersion: assignment.deliveryContractVersion ?? '',
      returnCondition: assignment.returnCondition ?? '',
      returnChargerReturned: assignment.returnChargerReturned ?? null,
      returnBoxReturned: assignment.returnBoxReturned ?? null,
      returnContractAccepted: Boolean(assignment.returnContractAccepted),
      returnContractVersion: assignment.returnContractVersion ?? '',
      notes: assignment.notes,
      returnNotes: assignment.returnNotes ?? '',
      hasPhotoStored: Boolean(assignment.photoPath || assignment.photoDataUrl),
      hasDeliverySignatureStored: Boolean(assignment.signaturePath || assignment.signatureDataUrl),
      hasReturnSignatureStored: Boolean(
        assignment.returnSignaturePath || assignment.returnSignatureDataUrl
      ),
    },
    auditEvents: relatedHistory.map((h) => ({
      timestamp: h.timestamp,
      action: h.action,
      details: h.details,
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const stamp = formatLocalDateStamp();
  const safeName = sanitizePathSegment(assignment.borrowerName, 'Titular');
  const link = document.createElement('a');
  link.href = url;
  link.download = `Anglo_LGPD_Titular_${safeName}_${stamp}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
