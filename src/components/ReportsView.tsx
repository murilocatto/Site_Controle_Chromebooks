import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { Assignment, Equipment, HistoryEntry } from '../types';
import { extractEquipmentCode } from '../utils/formatters';
import {
  exportByClassExcel,
  exportByClassPdf,
  exportGeneralExcel,
  exportGeneralPdf,
  exportIndividualPdf,
} from '../utils/reports';

interface ReportsViewProps {
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
  canDelete?: boolean;
  onDeleteAssignmentPrompt: (asg: Assignment) => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  equipments,
  assignments,
  history,
  canDelete = false,
  onDeleteAssignmentPrompt,
}) => {
  const [selectedClass, setSelectedClass] = useState('ALL');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const classesList = useMemo(() => {
    const set = new Set<string>();
    assignments
      .filter((a) => a.active)
      .forEach((a) => {
        set.add(a.classOrSector.trim() || 'Sem Turma / Setor');
      });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [assignments]);

  const peopleAssignments = useMemo(() => {
    return assignments.filter((a) => a.active);
  }, [assignments]);

  const runAsync = async (key: string, fn: () => Promise<void> | void) => {
    if (busyKey) return;
    setExportError(null);
    setBusyKey(key);
    try {
      await fn();
    } catch (err) {
      setExportError(
        err instanceof Error && err.message
          ? `Não foi possível gerar o relatório: ${err.message}`
          : 'Não foi possível gerar o relatório. Tente novamente.'
      );
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
            Exportação de Relatórios
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Planilhas Excel (.xlsx) sanitizadas e documentos PDF oficiais do Colégio Anglo Emílio Ribas.
          </p>
        </div>
        <p className="text-xs font-semibold text-slate-600">
          {equipments.length} item(ns) no inventário • {peopleAssignments.length} vínculo(s) ativo(s)
        </p>
      </div>

      {exportError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900"
        >
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="inline-flex min-h-[44px] items-center rounded-xl px-3 py-2 text-xs font-bold text-rose-900 hover:bg-rose-100"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Destaque principal: Inventário Geral (faixa completa) */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-anglo-navy text-white">
              <Layers className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="max-w-2xl">
              <h3 className="text-lg font-extrabold text-slate-900">
                Relatório Geral do Inventário
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Exporta todos os Chromebooks e carregadores com Código, Tipo, Status,
                Responsável, Turma/Setor, Vínculo e Assinatura (imagem no PDF ou status com data no Excel). Sem fotos.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row lg:shrink-0">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runAsync('gen-xlsx', () =>
                  exportGeneralExcel({ equipments, assignments, history })
                )
              }
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'gen-xlsx' ? 'Gerando Excel...' : 'Exportar Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runAsync('gen-pdf', () =>
                  exportGeneralPdf({ equipments, assignments, history })
                )
              }
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'gen-pdf' ? 'Gerando PDF...' : 'Exportar PDF'}
            </button>
          </div>
        </div>
      </section>

      {/* Divisão assimétrica: Turma (7 cols) e Ficha Individual (5 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 lg:col-span-7">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
                <GraduationCap className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900">
                Relatório por Turma ou Setor
              </h3>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              Agrupa os vínculos ativos por sala ou setor com Nº, Nome, RA, Códigos Fixo/Reserva,
              Status, Carregador, Observações e Assinatura. No Excel, gera uma aba separada por turma.
            </p>

            <div className="mt-4">
              <label
                htmlFor="reports-class-filter"
                className="mb-1.5 block text-xs font-bold text-slate-800"
              >
                Filtrar Turma / Setor
              </label>
              <select
                id="reports-class-filter"
                name="selectedClass"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              >
                <option value="ALL">Todas as Turmas (uma aba/página por turma)</option>
                {classesList.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runAsync('cls-xlsx', () =>
                  exportByClassExcel({ equipments, assignments, history }, selectedClass)
                )
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'cls-xlsx'
                ? 'Gerando Excel...'
                : 'Exportar Excel (Abas por Turma)'}
            </button>
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runAsync('cls-pdf', () =>
                  exportByClassPdf({ equipments, assignments, history }, selectedClass)
                )
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'cls-pdf' ? 'Gerando PDF...' : 'Exportar PDF por Turma'}
            </button>
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-slate-50 p-5 shadow-sm sm:p-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-anglo-red">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900">
                Ficha Individual (PDF 1 Página)
              </h3>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              Documento individual com dados cadastrais, códigos Fixo e Reserva, carregador,
              histórico, fotografia na entrega e assinatura digital com data e hora.
            </p>

            <div className="mt-4">
              <label
                htmlFor="reports-assignment-select"
                className="mb-1.5 block text-xs font-bold text-slate-800"
              >
                Selecione o Aluno ou Funcionário
              </label>
              <select
                id="reports-assignment-select"
                name="selectedAssignmentId"
                value={selectedAssignmentId}
                onChange={(e) => setSelectedAssignmentId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              >
                <option value="">Escolha um cadastro ativo</option>
                {peopleAssignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.borrowerName} - Chromebook {extractEquipmentCode(a.equipmentId)} (
                    {a.classOrSector || 'Sem turma'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={!selectedAssignmentId || busyKey !== null}
              onClick={() => {
                const target = peopleAssignments.find(
                  (a) => a.id === selectedAssignmentId
                );
                if (!target) return;
                void runAsync('ind-pdf', () =>
                  exportIndividualPdf({ equipments, assignments, history }, target)
                );
              }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-anglo-red px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {busyKey === 'ind-pdf'
                ? 'Gerando Ficha PDF...'
                : 'Gerar Ficha Individual (PDF)'}
            </button>

            {canDelete && (
              <button
                type="button"
                disabled={!selectedAssignmentId || busyKey !== null}
                onClick={() => {
                  const target = peopleAssignments.find(
                    (a) => a.id === selectedAssignmentId
                  );
                  if (!target) return;
                  onDeleteAssignmentPrompt(target);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-xs font-bold text-rose-800 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Excluir Cadastro Selecionado
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
