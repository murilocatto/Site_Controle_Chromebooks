import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Assignment, Equipment, HistoryEntry } from '../types';
import {
  formatCode3,
  formatDateTimeBR,
  getProfileLabel,
  getStatusLabel,
} from './formatters';

interface ReportContext {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
}

/**
 * Converte qualquer dataURL (inclusive SVG de dados iniciais) em PNG compatível com jsPDF.
 */
async function ensurePngDataUrl(dataUrl: string | null | undefined): Promise<string | null> {
  if (!dataUrl) return null;
  if (dataUrl.startsWith('data:image/png') || dataUrl.startsWith('data:image/jpeg')) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 320;
      canvas.height = img.height || 100;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function getHolderAssignment(eq: Equipment, assignments: Assignment[]): Assignment | null {
  const id = eq.currentAssignmentId ?? eq.fixedOwnerAssignmentId;
  if (!id) return null;
  return assignments.find((a) => a.id === id) ?? null;
}

function getSignatureExcelText(asg: Assignment | null): string {
  if (!asg) return '—';
  if (asg.signatureDataUrl) {
    return `Assinado em ${formatDateTimeBR(asg.signatureTimestamp ?? asg.deliveredAt)}`;
  }
  return 'Pendente';
}

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = (raw || 'Sem Turma')
    .replace(/[\\/*?:[\]]/g, '-')
    .trim()
    .slice(0, 28);
  let candidate = cleaned || 'Sem Turma';
  let idx = 2;
  while (usedNames.has(candidate)) {
    candidate = `${cleaned.slice(0, 24)} (${idx++})`;
  }
  usedNames.add(candidate);
  return candidate;
}

function sortEquipments(list: Equipment[]): Equipment[] {
  return [...list].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'chromebook' ? -1 : 1;
    return Number(a.code) - Number(b.code);
  });
}

function addSchoolHeaderPdf(doc: jsPDF, title: string, subtitle: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 41, 74); // #0F294A
  doc.rect(0, 0, pageWidth, 24, 'F');

  doc.setFillColor(200, 16, 46); // #C8102E
  doc.rect(0, 24, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Colégio Anglo Emílio Ribas — Anglo Pindamonhangaba', 14, 10.5);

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

export function exportGeneralExcel({ equipments, assignments }: ReportContext): void {
  const sorted = sortEquipments(equipments);
  const rows = sorted.map((eq) => {
    const asg = getHolderAssignment(eq, assignments);
    return {
      'Código / Nº': eq.code,
      Tipo: eq.type === 'chromebook' ? 'Chromebook' : 'Carregador',
      Status: getStatusLabel(eq.status),
      Responsável: asg ? asg.borrowerName : '—',
      'Turma ou Cargo/Setor': asg ? asg.classOrSector || 'Não informado' : '—',
      'Vínculo (Aluno/Funcionário)': asg ? getProfileLabel(asg.profile) : '—',
      Assinatura: getSignatureExcelText(asg),
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 13 },
    { wch: 14 },
    { wch: 18 },
    { wch: 28 },
    { wch: 24 },
    { wch: 22 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Inventário Geral');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Anglo_Relatorio_Geral_${stamp}.xlsx`);
}

export async function exportGeneralPdf({ equipments, assignments }: ReportContext): Promise<void> {
  const sorted = sortEquipments(equipments);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  addSchoolHeaderPdf(
    doc,
    'Relatório Geral de Chromebooks e Carregadores (001–500)',
    `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
  );

  const signatureCache = new Map<number, string>();
  const bodyRows = await Promise.all(
    sorted.map(async (eq, index) => {
      const asg = getHolderAssignment(eq, assignments);
      if (asg?.signatureDataUrl) {
        const png = await ensurePngDataUrl(asg.signatureDataUrl);
        if (png) signatureCache.set(index, png);
      }
      return [
        eq.code,
        eq.type === 'chromebook' ? 'Chromebook' : 'Carregador',
        getStatusLabel(eq.status),
        asg ? asg.borrowerName : '—',
        asg ? asg.classOrSector || 'Não informado' : '—',
        asg ? getProfileLabel(asg.profile) : '—',
        asg ? (asg.signatureDataUrl ? '' : 'Pendente') : '—',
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
          const w = Math.min(data.cell.width - pad * 2, 34);
          const h = Math.min(data.cell.height - pad * 2, 8.5);
          const x = data.cell.x + (data.cell.width - w) / 2;
          const y = data.cell.y + (data.cell.height - h) / 2;
          doc.addImage(img, 'PNG', x, y, w, h);
        }
      }
    },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Anglo_Relatorio_Geral_${stamp}.pdf`);
}

/* ============================================================================
 * 2. RELATÓRIO POR TURMA (Excel com abas por turma ou PDF)
 * ============================================================================ */

interface ClassRowData {
  indexNum: number;
  borrowerName: string;
  ra: string;
  chromeCodes: string;
  statusText: string;
  chargerCode: string;
  notes: string;
  signatureDataUrl: string | null;
  signatureTimestamp: string | null;
  deliveredAt: string;
}

function buildClassGroups(
  { equipments, assignments }: ReportContext,
  selectedClass?: string
): Map<string, ClassRowData[]> {
  const activeAssignments = assignments.filter((a) => a.active);
  const groups = new Map<string, ClassRowData[]>();

  // Agrupa por pessoa dentro de cada turma/setor para mostrar Fixo + Reserva juntos se houver
  const byClassAndPerson = new Map<string, Assignment[]>();

  for (const asg of activeAssignments) {
    const className = asg.classOrSector.trim() || 'Sem Turma / Setor';
    if (selectedClass && selectedClass !== 'ALL' && className !== selectedClass) {
      continue;
    }
    const personKey = `${className}::${asg.borrowerName.toLowerCase()}::${asg.ra}`;
    const list = byClassAndPerson.get(personKey) ?? [];
    list.push(asg);
    byClassAndPerson.set(personKey, list);
  }

  for (const [key, personAsgs] of byClassAndPerson.entries()) {
    const className = key.split('::')[0];
    const primary = personAsgs.find((a) => a.mode === 'fixed') ?? personAsgs[0];
    const fixedAsg = personAsgs.find((a) => a.mode === 'fixed');
    const reserveAsg = personAsgs.find((a) => a.mode === 'reserve');

    const chromeParts: string[] = [];
    const statusParts: string[] = [];

    if (fixedAsg) {
      const fxEq = equipments.find((e) => e.id === fixedAsg.equipmentId);
      chromeParts.push(`Fixo ${formatCode3(fixedAsg.equipmentId)}`);
      statusParts.push(fxEq ? getStatusLabel(fxEq.status) : 'Fixo');
    }
    if (reserveAsg) {
      chromeParts.push(`Reserva ${formatCode3(reserveAsg.equipmentId)}`);
      statusParts.push('Reserva em Uso');
    }

    const chargerIds = personAsgs
      .map((a) => a.chargerId)
      .filter((id): id is string => Boolean(id))
      .map((id) => formatCode3(id));

    const sigAsg =
      personAsgs.find((a) => Boolean(a.signatureDataUrl)) ?? primary;

    const list = groups.get(className) ?? [];
    list.push({
      indexNum: list.length + 1,
      borrowerName: primary.borrowerName,
      ra: primary.ra || '—',
      chromeCodes: chromeParts.join(' / '),
      statusText: statusParts.join(' + '),
      chargerCode: chargerIds.length > 0 ? chargerIds.join(', ') : '—',
      notes: personAsgs
        .map((a) => a.notes)
        .filter(Boolean)
        .join(' | ') || '—',
      signatureDataUrl: sigAsg.signatureDataUrl,
      signatureTimestamp: sigAsg.signatureTimestamp,
      deliveredAt: sigAsg.deliveredAt,
    });
    groups.set(className, list);
  }

  return groups;
}

export function exportByClassExcel(ctx: ReportContext, selectedClass?: string): void {
  const groups = buildClassGroups(ctx, selectedClass);
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  if (groups.size === 0) {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Colégio Anglo Emílio Ribas — Anglo Pindamonhangaba'],
      ['Nenhum registro ativo encontrado para o filtro selecionado.'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sem Dados');
  } else {
    for (const [className, rows] of groups.entries()) {
      const sheetRows = [
        ['Colégio Anglo Emílio Ribas — Anglo Pindamonhangaba', `Turma/Setor: ${className}`],
        [],
        [
          'Nº',
          'Nome do Aluno / Responsável',
          'RA',
          'Cód. Chrome (Fixo e Reserva)',
          'Status',
          'Nº Carregador',
          'Observações',
          'Assinatura',
        ],
        ...rows.map((r) => [
          r.indexNum,
          r.borrowerName,
          r.ra,
          r.chromeCodes,
          r.statusText,
          r.chargerCode,
          r.notes,
          r.signatureDataUrl
            ? `Assinado em ${formatDateTimeBR(r.signatureTimestamp ?? r.deliveredAt)}`
            : 'Pendente',
        ]),
      ];
      const ws = XLSX.utils.aoa_to_sheet(sheetRows);
      ws['!cols'] = [
        { wch: 6 },
        { wch: 28 },
        { wch: 14 },
        { wch: 24 },
        { wch: 22 },
        { wch: 15 },
        { wch: 30 },
        { wch: 26 },
      ];
      XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(className, usedNames));
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Anglo_Relatorio_Por_Turma_${stamp}.xlsx`);
}

export async function exportByClassPdf(
  ctx: ReportContext,
  selectedClass?: string
): Promise<void> {
  const groups = buildClassGroups(ctx, selectedClass);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const entries = Array.from(groups.entries());

  if (entries.length === 0) {
    addSchoolHeaderPdf(
      doc,
      'Relatório por Turma — Nenhum registro encontrado',
      formatDateTimeBR(new Date().toISOString())
    );
    doc.setFontSize(11);
    doc.text('Não há registros ativos para a turma selecionada.', 14, 40);
    doc.save(`Anglo_Relatorio_Por_Turma_${new Date().toISOString().slice(0, 10)}.pdf`);
    return;
  }

  for (let i = 0; i < entries.length; i++) {
    const [className, rows] = entries[i];
    if (i > 0) doc.addPage();
    addSchoolHeaderPdf(
      doc,
      `Relatório por Turma — ${className}`,
      `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
    );

    const sigCache = new Map<number, string>();
    const body = await Promise.all(
      rows.map(async (r, rowIdx) => {
        if (r.signatureDataUrl) {
          const png = await ensurePngDataUrl(r.signatureDataUrl);
          if (png) sigCache.set(rowIdx, png);
        }
        return [
          String(r.indexNum),
          r.borrowerName,
          r.ra,
          r.chromeCodes,
          r.statusText,
          r.chargerCode,
          r.notes,
          r.signatureDataUrl ? '' : 'Pendente',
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
            const w = Math.min(data.cell.width - pad * 2, 34);
            const h = Math.min(data.cell.height - pad * 2, 8.5);
            const x = data.cell.x + (data.cell.width - w) / 2;
            const y = data.cell.y + (data.cell.height - h) / 2;
            doc.addImage(img, 'PNG', x, y, w, h);
          }
        }
      },
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`Anglo_Relatorio_Por_Turma_${stamp}.pdf`);
}

/* ============================================================================
 * 3. RELATÓRIO INDIVIDUAL (PDF de 1 página)
 * ============================================================================ */

export async function exportIndividualPdf(
  ctx: ReportContext,
  assignment: Assignment
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  addSchoolHeaderPdf(
    doc,
    'Ficha Individual de Controle de Chromebook',
    `Emitido em ${formatDateTimeBR(new Date().toISOString())}`
  );

  // Descobre se a pessoa possui Fixo e Reserva vinculados ao mesmo tempo
  const personActive = ctx.assignments.filter(
    (a) =>
      a.active &&
      a.borrowerName.toLowerCase() === assignment.borrowerName.toLowerCase() &&
      a.ra === assignment.ra
  );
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
  doc.text(`Carregador Nº: ${chargerId ? formatCode3(chargerId) : 'Nenhum'}`, 18, 84);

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

  const photoPng = await ensurePngDataUrl(assignment.photoDataUrl);
  if (photoPng) {
    doc.addImage(photoPng, 'JPEG', 20, boxY + 9.5, colW - 12, boxH - 14);
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184);
    doc.text('Sem fotografia registrada', 14 + colW / 2, boxY + 32, { align: 'center' });
  }

  const sigPng = await ensurePngDataUrl(assignment.signatureDataUrl);
  if (sigPng) {
    doc.addImage(sigPng, 'PNG', 18 + colW + 6, boxY + 11, colW - 8, 28);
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
            h.equipmentId,
            h.details,
            h.operator,
          ])
        : [['—', assignment.equipmentId, 'Sem movimentações adicionais', '—']],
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

  const safeName = assignment.borrowerName
    .replace(/[^a-zA-Z0-9À-ÿ]+/g, '_')
    .slice(0, 30);
  doc.save(`Anglo_Ficha_${safeName}.pdf`);
}
