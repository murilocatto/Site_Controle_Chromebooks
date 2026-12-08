import type { jsPDF as JsPDFType } from 'jspdf';
import {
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
import { Assignment, Equipment, HistoryEntry } from '../types';
import {
  compareEquipmentCodes,
  extractEquipmentCode,
  formatDateTimeBR,
  getProfileLabel,
  getStatusLabel,
} from './formatters';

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
      (code >= 0x0e && code <= 0x1f)
    ) {
      continue;
    }
    cleaned += raw[i];
  }

  if (
    cleaned.startsWith('\t') ||
    cleaned.startsWith('\r') ||
    /^[=+\-@]/.test(cleaned.trimStart())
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
  doc.setFillColor(15, 41, 74); // #0F294A
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setFillColor(200, 16, 46); // #C8102E
  doc.rect(0, 24, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Colégio Anglo Emílio Ribas | Anglo Pindamonhangaba', 14, 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(title, 14, 18);

  doc.setFontSize(8.5);
  doc.text(subtitle, pageWidth - 14, 18, { align: 'right' });
  doc.setTextColor(15, 23, 42);
}

/* ============================================================================
 * 1. RELATÓRIO GERAL (Excel .xlsx e PDF)
 * ============================================================================ */

export async function exportGeneralExcel({
  equipments,
  assignments,
}: ReportContext): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const sorted = sortEquipments(equipments);

  const headerRow = [
    'Código / Nº',
    'Tipo',
    'Status',
    'Responsável',
    'Turma ou Cargo/Setor',
    'Vínculo (Aluno/Funcionário)',
    'Assinatura',
  ].map((label) => ({
    value: sanitizeSpreadsheetCell(label),
    type: String,
    fontWeight: 'bold' as const,
  }));

  const dataRows = sorted.map((eq) => {
    const asg = getHolderAssignment(eq, assignments);
    const cells = [
      eq.code,
      eq.type === 'chromebook' ? 'Chromebook' : 'Carregador',
      getStatusLabel(eq.status),
      asg ? asg.borrowerName : 'Nenhum',
      asg ? asg.classOrSector || 'Não informado' : '',
      asg ? getProfileLabel(asg.profile) : '',
      getSignatureExcelText(asg),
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

export async function exportGeneralPdf({
  equipments,
  assignments,
}: ReportContext): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const sorted = sortEquipments(equipments);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  addSchoolHeaderPdf(
    doc,
    'Relatório Geral de Chromebooks e Carregadores',
    `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
  );

  const signatureCache = new Map<number, PreparedPdfImage>();
  const bodyRows = await Promise.all(
    sorted.map(async (eq, index) => {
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

      return [
        eq.code,
        eq.type === 'chromebook' ? 'Chromebook' : 'Carregador',
        getStatusLabel(eq.status),
        asg ? asg.borrowerName : 'Nenhum',
        asg ? asg.classOrSector || 'Não informado' : '',
        asg ? getProfileLabel(asg.profile) : '',
        sigStatus,
      ];
    })
  );

  autoTable(doc, {
    startY: 30,
    head: [
      [
        'Código / Nº',
        'Tipo',
        'Status',
        'Responsável',
        'Turma ou Cargo/Setor',
        'Vínculo',
        'Assinatura',
      ],
    ],
    body: bodyRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      valign: 'middle',
      minCellHeight: 11,
    },
    headStyles: {
      fillColor: [15, 41, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 22, halign: 'center' },
      1: { cellWidth: 26 },
      2: { cellWidth: 32 },
      3: { cellWidth: 52 },
      4: { cellWidth: 46 },
      5: { cellWidth: 36 },
      6: { cellWidth: 48, halign: 'center' },
    },
    didDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 6) {
        const img = signatureCache.get(data.row.index);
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
    const body = await Promise.all(
      rows.map(async (r, rowIdx) => {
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
      })
    );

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

  const personActive = ctx.assignments.filter((a) => {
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
  doc.text(`Nome: ${assignment.borrowerName}`, 18, 43.5);
  doc.text(`Vínculo: ${getProfileLabel(assignment.profile)}`, 18, 50);
  doc.text(`RA: ${assignment.ra || 'Não informado'}`, 112, 43.5);
  doc.text(`Turma / Setor: ${assignment.classOrSector || 'Não informado'}`, 112, 50);
  doc.text(`Data/Hora de Entrega: ${formatDateTimeBR(assignment.deliveredAt)}`, 18, 56.5);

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

function getExactEquipmentCode(
  equipmentId: string | null | undefined,
  equipments: Equipment[]
): string {
  if (!equipmentId) return '';
  const found = equipments.find((e) => e.id === equipmentId);
  if (found?.code) return found.code;
  return extractEquipmentCode(equipmentId) || equipmentId;
}

/* ============================================================================
 * 4. TERMOS INSTITUCIONAIS DE ENTREGA E DEVOLUÇÃO DE CHROMEBOOK FIXO (PDF A4)
 * ============================================================================ */

export async function exportFixedDeliveryContractPdf(
  assignment: Assignment,
  ctx: ReportContext
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const version = assignment.deliveryContractVersion || FIXED_CONTRACT_VERSION;

  addSchoolHeaderPdf(
    doc,
    FIXED_DELIVERY_CONTRACT.title,
    `Versão ${version}`
  );

  const chromeCode = getExactEquipmentCode(assignment.equipmentId, ctx.equipments);
  const chargerCode = assignment.chargerId
    ? getExactEquipmentCode(assignment.chargerId, ctx.equipments)
    : '';

  // Bloco 1: Identificação do Titular e Equipamento
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 30, pageWidth - 28, 38, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('1. IDENTIFICAÇÃO DO TITULAR E EQUIPAMENTO', 18, 36.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Nome: ${assignment.borrowerName}`, 18, 43);
  doc.text(`Vínculo: ${getProfileLabel(assignment.profile)}`, 18, 49);
  doc.text(`RA: ${assignment.ra || 'Não informado'}`, 112, 43);
  doc.text(`Turma / Setor: ${assignment.classOrSector || 'Não informado'}`, 112, 49);
  doc.text(`Chromebook: ${chromeCode || 'Não informado'}`, 18, 55);
  doc.text(
    `Carregador: ${chargerCode || 'Sem carregador'}`,
    112,
    55
  );
  doc.text(
    `Data / Hora de Entrega: ${formatDateTimeBR(assignment.deliveredAt)}`,
    18,
    61
  );
  doc.text(
    `Emitido em: ${formatDateTimeBR(new Date().toISOString())}`,
    112,
    61
  );

  // Bloco 2: Cláusulas do Termo e Confirmação de Ciência
  const clausesStartY = 72;
  const clausesBoxH = 78;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, clausesStartY, pageWidth - 28, clausesBoxH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('2. CLÁUSULAS DO TERMO DE RESPONSABILIDADE', 18, clausesStartY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  let cursorY = clausesStartY + 12.5;
  FIXED_DELIVERY_CONTRACT.clauses.forEach((clause, idx) => {
    const lines = doc.splitTextToSize(`${idx + 1}. ${clause}`, pageWidth - 36);
    doc.text(lines, 18, cursorY);
    cursorY += lines.length * 4 + 2.2;
  });

  const acceptanceLabel = assignment.deliveryContractAccepted
    ? `Aceito digitalmente (${version})`
    : 'Pendente';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(
    assignment.deliveryContractAccepted ? 21 : 180,
    assignment.deliveryContractAccepted ? 128 : 83,
    assignment.deliveryContractAccepted ? 61 : 9
  );
  doc.text(`Confirmação de ciência: ${acceptanceLabel}`, 18, clausesStartY + clausesBoxH - 4.5);

  // Bloco 3: Foto na Entrega + Assinatura Digital de Retirada
  const mediaY = 155;
  const mediaH = 66;
  const colW = (pageWidth - 34) / 2;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, mediaY, colW, mediaH, 2.5, 2.5, 'FD');
  doc.roundedRect(14 + colW + 6, mediaY, colW, mediaH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 41, 74);
  doc.text('3. FOTO NA ENTREGA', 18, mediaY + 6.5);
  doc.text('ASSINATURA DIGITAL DE RETIRADA', 18 + colW + 6, mediaY + 6.5);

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
      mediaH - 14
    );
    doc.addImage(
      photoPrepared.dataUrl,
      photoPrepared.format,
      18 + fit.xOffset,
      mediaY + 10 + fit.yOffset,
      fit.width,
      fit.height
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text('Sem fotografia registrada', 14 + colW / 2, mediaY + 35, {
      align: 'center',
    });
  }

  if (sigPrepared) {
    const fit = fitImageInBox(
      sigPrepared.naturalWidth,
      sigPrepared.naturalHeight,
      colW - 8,
      38
    );
    doc.addImage(
      sigPrepared.dataUrl,
      sigPrepared.format,
      18 + colW + 6 + fit.xOffset,
      mediaY + 10 + fit.yOffset,
      fit.width,
      fit.height
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Assinado em: ${formatDateTimeBR(assignment.signatureTimestamp ?? assignment.deliveredAt)}`,
      18 + colW + 6,
      mediaY + 58
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text('Assinatura pendente', 14 + colW + 6 + colW / 2, mediaY + 35, {
      align: 'center',
    });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    FIXED_DELIVERY_CONTRACT.subtitle,
    14,
    234
  );
  doc.text(
    `Responsável pelo registro (TI): ${assignment.deliveredBy || 'Equipe de TI'}`,
    14,
    240
  );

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
  const pageWidth = doc.internal.pageSize.getWidth();
  const version = assignment.returnContractVersion || FIXED_CONTRACT_VERSION;

  addSchoolHeaderPdf(
    doc,
    FIXED_RETURN_CONTRACT.title,
    `Versão ${version}`
  );

  const chromeCode = getExactEquipmentCode(assignment.equipmentId, ctx.equipments);
  const chargerCode = assignment.chargerId
    ? getExactEquipmentCode(assignment.chargerId, ctx.equipments)
    : '';
  const chargerSummary = !assignment.chargerId
    ? 'Sem carregador'
    : assignment.returnChargerReturned === true
      ? `${chargerCode} (Devolvido)`
      : assignment.returnChargerReturned === false
        ? `${chargerCode} (Não devolvido)`
        : chargerCode;

  // Bloco 1: Identificação do Titular, Equipamento e Datas
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 30, pageWidth - 28, 38, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('1. IDENTIFICAÇÃO DO TITULAR, EQUIPAMENTO E DATAS', 18, 36.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Nome: ${assignment.borrowerName}`, 18, 43);
  doc.text(`Vínculo: ${getProfileLabel(assignment.profile)}`, 18, 49);
  doc.text(`RA: ${assignment.ra || 'Não informado'}`, 112, 43);
  doc.text(`Turma / Setor: ${assignment.classOrSector || 'Não informado'}`, 112, 49);
  doc.text(`Chromebook: ${chromeCode || 'Não informado'}`, 18, 55);
  doc.text(`Carregador: ${chargerSummary}`, 112, 55);
  doc.text(`Data Entrega: ${formatDateTimeBR(assignment.deliveredAt)}`, 18, 61);
  doc.text(`Data Devolução: ${formatDateTimeBR(assignment.returnedAt)}`, 112, 61);

  // Bloco 2: Conferência de Estado e Observações
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, 72, pageWidth - 28, 34, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('2. CONFERÊNCIA DE ESTADO E OBSERVAÇÕES', 18, 78.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Estado verificado: ${getReturnConditionLabel(assignment.returnCondition)}`,
    18,
    85
  );
  doc.text(
    `Termo confirmado: ${assignment.returnContractAccepted ? `Aceito digitalmente (${version})` : 'Pendente'}`,
    112,
    85
  );
  const notesText = assignment.returnNotes?.trim() || 'Sem observações registradas.';
  const obsLines = doc.splitTextToSize(`Observações: ${notesText}`, pageWidth - 36);
  doc.setFontSize(8.5);
  doc.text(obsLines.slice(0, 3), 18, 91.5);

  // Bloco 3: Cláusulas do Termo de Devolução
  const clausesY = 110;
  const clausesH = 56;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, clausesY, pageWidth - 28, clausesH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('3. CLÁUSULAS DO TERMO DE DEVOLUÇÃO', 18, clausesY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  let cursorY = clausesY + 12.5;
  FIXED_RETURN_CONTRACT.clauses.forEach((clause, idx) => {
    const lines = doc.splitTextToSize(`${idx + 1}. ${clause}`, pageWidth - 36);
    doc.text(lines, 18, cursorY);
    cursorY += lines.length * 4 + 2;
  });

  // Bloco 4: Assinatura Digital na Devolução + Conferência TI
  const sigBlockY = 171;
  const sigBlockH = 66;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(14, sigBlockY, pageWidth - 28, sigBlockH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 41, 74);
  doc.text('4. ASSINATURA DIGITAL NA DEVOLUÇÃO E CONFERÊNCIA TI', 18, sigBlockY + 6.5);

  const resolvedReturnSig = await resolveMediaForPdf(
    assignment.returnSignatureDataUrl,
    assignment.returnSignaturePath
  );
  const returnSigPrepared = await preparePdfImage(resolvedReturnSig);

  if (returnSigPrepared) {
    const fit = fitImageInBox(
      returnSigPrepared.naturalWidth,
      returnSigPrepared.naturalHeight,
      88,
      36
    );
    doc.addImage(
      returnSigPrepared.dataUrl,
      returnSigPrepared.format,
      18 + fit.xOffset,
      sigBlockY + 10 + fit.yOffset,
      fit.width,
      fit.height
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Assinado na devolução em: ${formatDateTimeBR(assignment.returnSignatureTimestamp ?? assignment.returnedAt)}`,
      18,
      sigBlockY + 52
    );
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.8);
    doc.setTextColor(100, 116, 139);
    doc.text('Assinatura na devolução não registrada', 18, sigBlockY + 30);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Conferência Setor de TI:', 114, sigBlockY + 34);
  doc.line(114, sigBlockY + 46, pageWidth - 18, sigBlockY + 46);
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text('Assinatura / Carimbo TI', 114, sigBlockY + 51);

  doc.setFontSize(8);
  doc.text(FIXED_RETURN_CONTRACT.subtitle, 14, 246);

  doc.save(
    `Anglo_Termo_Devolucao_${buildSafePdfFileName(assignment.borrowerName)}_${formatLocalDateStamp()}.pdf`
  );
}
