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
import { formatCode3 } from '../utils/formatters';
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
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="text-lg font-extrabold text-slate-900">
          Exportação de Relatórios (Excel .xlsx e PDF)
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Escolha um dos 3 níveis de detalhe oficiais do Colégio Anglo Emílio Ribas.
        </p>
      </div>

      {exportError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
        >
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="rounded-lg px-2 py-1 text-rose-700 hover:bg-rose-100"
          >
            Fechar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Nível 1: Relatório Geral */}
        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-anglo-navy">
              <Layers className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-anglo-blue">
              Nível 1 • Inventário Completo
            </span>
            <h3 className="mt-0.5 text-base font-extrabold text-slate-900">
              Relatório Geral (001–500)
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Lista todos os Chromebooks e carregadores com Código/Nº, Tipo, Status,
              Responsável, Turma/Setor, Vínculo e Assinatura (imagem no PDF / status +
              data no Excel). Sem fotos.
            </p>
          </div>

          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runAsync('gen-xlsx', () =>
                  exportGeneralExcel({ equipments, assignments, history })
                )
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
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
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              {busyKey === 'gen-pdf' ? 'Gerando PDF...' : 'Exportar PDF'}
            </button>
          </div>
        </section>

        {/* Nível 2: Relatório por Turma */}
        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
              <GraduationCap className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Nível 2 • Controle por Sala
            </span>
            <h3 className="mt-0.5 text-base font-extrabold text-slate-900">
              Relatório por Turma
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Cabeçalho Colégio Anglo Emílio Ribas e turma, com Nº, Nome, RA, Cód.
              Chrome (Fixo e Reserva), Status, Nº Carregador, Observações e Assinatura.
              Excel gera uma aba por turma. Sem fotos.
            </p>

            <div className="mt-4">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Filtrar Turma / Setor
              </label>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-anglo-blue focus:outline-none"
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

          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                runAsync('cls-xlsx', () =>
                  exportByClassExcel({ equipments, assignments, history }, selectedClass)
                )
              }
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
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
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              {busyKey === 'cls-pdf' ? 'Gerando PDF...' : 'Exportar PDF por Turma'}
            </button>
          </div>
        </section>

        {/* Nível 3: Relatório Individual */}
        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-anglo-red">
              <UserCheck className="h-5 w-5" />
            </div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-anglo-red">
              Nível 3 • Ficha Completa
            </span>
            <h3 className="mt-0.5 text-base font-extrabold text-slate-900">
              Relatório Individual (PDF 1 Página)
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Ficha individual completa com dados cadastrais, códigos Fixo/Reserva, nº do
              carregador, observações, histórico, fotografia na entrega e assinatura
              digital com data e hora.
            </p>

            <div className="mt-4">
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Selecione o Aluno ou Funcionário
              </label>
              <select
                value={selectedAssignmentId}
                onChange={(e) => setSelectedAssignmentId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-anglo-blue focus:outline-none"
              >
                <option value="">-- Escolha um cadastro ativo --</option>
                {peopleAssignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.borrowerName} - Chrome {formatCode3(a.equipmentId)} (
                    {a.classOrSector || 'Sem turma'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2">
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
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-anglo-red px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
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
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
                Excluir Cadastro Selecionado
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
