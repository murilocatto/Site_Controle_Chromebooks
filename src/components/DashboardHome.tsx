import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Laptop,
  PackageCheck,
  RotateCcw,
  Trash2,
  Wrench,
} from 'lucide-react';
import { ActiveView, Assignment, Equipment } from '../types';
import {
  extractEquipmentCode,
  formatDateTimeBR,
  getIncompleteTags,
} from '../utils/formatters';
import { IncompleteTags } from './IncompleteTags';

interface DashboardHomeProps {
  kpis: {
    availableChromes: number;
    fixedInUse: number;
    reserveInUse: number;
    maintenance: number;
    totalChromes: number;
    totalChargers: number;
  };
  equipments: Equipment[];
  assignments: Assignment[];
  canDelete?: boolean;
  onNavigate: (view: ActiveView, presetFilter?: string) => void;
  onReturnReserveAndRestoreFixed: (
    reserveEqId: string,
    restoreFixed: boolean
  ) => Promise<void> | void;
  onOpenEquipment: (eq: Equipment) => void;
  onDeleteAssignmentPrompt: (asg: Assignment) => void;
}

export const DashboardHome: React.FC<DashboardHomeProps> = ({
  kpis,
  equipments,
  assignments,
  canDelete = false,
  onNavigate,
  onReturnReserveAndRestoreFixed,
  onOpenEquipment,
  onDeleteAssignmentPrompt,
}) => {
  const [returningId, setReturningId] = useState<string | null>(null);
  const activeAssignments = assignments.filter((a) => a.active);
  const incompleteAssignments = activeAssignments.filter(
    (a) => getIncompleteTags(a).length > 0
  );

  // Ligações ativas entre Fixo em Manutenção e Reserva em Uso
  const activeLinkedSwaps = activeAssignments.filter(
    (a) => a.mode === 'reserve' && Boolean(a.linkedFixedEquipmentId)
  );

  return (
    <div className="space-y-6">
      {/* Resumo em números */}
      <section aria-label="Resumo do inventário">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('inventory', 'available')}
            className="group rounded-2xl border border-emerald-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Chromes Disponíveis
              </span>
              <span className="rounded-xl bg-emerald-50 p-2 text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-emerald-700">
              {kpis.availableChromes}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              de {kpis.totalChromes} Chromebooks cadastrados
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('fixed')}
            className="group rounded-2xl border border-blue-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Kits Fixos / Em Uso
              </span>
              <span className="rounded-xl bg-blue-50 p-2 text-anglo-blue">
                <PackageCheck className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-anglo-navy">
              {kpis.fixedInUse}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Alunos e funcionários/professores
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reserve')}
            className="group rounded-2xl border border-amber-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Reservas em Uso
              </span>
              <span className="rounded-xl bg-amber-50 p-2 text-amber-600">
                <Clock className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-amber-700">
              {kpis.reserveInUse}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Empréstimos diários ou substitutos
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory', 'maintenance')}
            className="group rounded-2xl border border-rose-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Em Manutenção
              </span>
              <span className="rounded-xl bg-rose-50 p-2 text-rose-600">
                <Wrench className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-rose-700">
              {kpis.maintenance}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {kpis.totalChargers} carregadores no inventário
            </p>
          </button>
        </div>
      </section>

      {/* 3 Botões Principais + 1 Botão de Relatórios */}
      <section aria-label="Ações principais">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate('fixed')}
            className="flex items-start gap-4 rounded-2xl bg-anglo-navy p-5 text-left text-white shadow-md transition hover:bg-anglo-blue active:scale-[0.99]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Laptop className="h-6 w-6 text-white" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                Botão 1 • Kits Anuais / Fixos
              </span>
              <h2 className="mt-0.5 text-lg font-extrabold">
                Chromes e Carregadores Fixos
              </h2>
              <p className="mt-1 text-xs text-blue-100">
                Entregar ou gerenciar kits fixos de alunos, professores e funcionários.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reserve')}
            className="flex items-start gap-4 rounded-2xl bg-anglo-red p-5 text-left text-white shadow-md transition hover:bg-anglo-redHover active:scale-[0.99]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <ArrowLeftRight className="h-6 w-6 text-white" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-red-100">
                Botão 2 • Balcão Rápido
              </span>
              <h2 className="mt-0.5 text-lg font-extrabold">
                Empréstimo Diário / Reserva
              </h2>
              <p className="mt-1 text-xs text-red-50">
                Quando o Chrome fixo quebrou, foi esquecido em casa ou para uso em aula.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-anglo-blue hover:shadow-md active:scale-[0.99]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-anglo-navy">
              <ClipboardList className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Botão 3 • Inventário
              </span>
              <h2 className="mt-0.5 text-lg font-extrabold text-slate-900">
                Inventário Geral
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Lista completa de Chromebooks e carregadores, cadastro em lote e ficha detalhada.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-anglo-blue hover:shadow-md active:scale-[0.99]"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FileSpreadsheet className="h-6 w-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Relatórios Oficiais
              </span>
              <h2 className="mt-0.5 text-lg font-extrabold text-slate-900">
                Exportar Relatórios
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Gere planilhas Excel (.xlsx) e PDFs (Geral, por Turma e Ficha Individual de 1 página).
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Painéis de acompanhamento rápido: Fixo <-> Reserva + Cadastros Incompletos */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Ligações Fixo <-> Reserva ativas */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ArrowLeftRight className="h-4 w-4 text-anglo-red" />
                Trocas Ativas (Fixo em Manutenção ↔ Reserva)
              </h3>
              <p className="text-xs text-slate-500">
                Alunos/servidores usando reserva enquanto o fixo está em reparo.
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
              {activeLinkedSwaps.length}
            </span>
          </div>

          {activeLinkedSwaps.length === 0 ? (
            <p className="py-6 text-center text-xs font-medium text-slate-600">
              Nenhuma substituição Fixo ↔ Reserva em andamento no momento.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {activeLinkedSwaps.map((swap) => {
                const reserveEq = equipments.find((e) => e.id === swap.equipmentId);
                const fixedEq = equipments.find(
                  (e) => e.id === swap.linkedFixedEquipmentId
                );
                return (
                  <div
                    key={swap.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {swap.borrowerName}
                        </p>
                        <p className="text-xs text-slate-600">
                          {swap.classOrSector || 'Sem turma/setor'} • Entregue em{' '}
                          {formatDateTimeBR(swap.deliveredAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {fixedEq && (
                          <button
                            type="button"
                            onClick={() => onOpenEquipment(fixedEq)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                          >
                            Fixo {fixedEq.code} (Manutenção)
                          </button>
                        )}
                        {reserveEq && (
                          <button
                            type="button"
                            onClick={() => onOpenEquipment(reserveEq)}
                            className="rounded-lg border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-200"
                          >
                            Reserva {reserveEq.code} (Em Uso)
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={returningId !== null}
                        onClick={async () => {
                          if (returningId) return;
                          setReturningId(swap.equipmentId);
                          try {
                            await onReturnReserveAndRestoreFixed(swap.equipmentId, true);
                          } finally {
                            setReturningId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-anglo-navy px-3 py-1.5 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Devolver Reserva / Retornar Fixo
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteAssignmentPrompt(swap)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 transition hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Excluir
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Cadastros Incompletos */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Cadastros Incompletos para Atualizar Depois
              </h3>
              <p className="text-xs text-slate-500">
                Entregas rápidas sem trava que ainda precisam de RA, foto ou assinatura.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory', 'incomplete')}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-200"
            >
              Ver todos ({incompleteAssignments.length})
            </button>
          </div>

          {incompleteAssignments.length === 0 ? (
            <p className="py-6 text-center text-xs font-medium text-slate-600">
              Todos os cadastros ativos estão completos!
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {incompleteAssignments.slice(0, 4).map((asg) => {
                const eq = equipments.find((e) => e.id === asg.equipmentId);
                const tags = getIncompleteTags(asg);
                return (
                  <div
                    key={asg.id}
                    onClick={() => eq && onOpenEquipment(eq)}
                    className="cursor-pointer rounded-xl border border-slate-200 p-3 transition hover:border-anglo-blue hover:bg-slate-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900">
                        {asg.borrowerName}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-anglo-navy">
                          Chromebook {extractEquipmentCode(asg.equipmentId)}
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            title="Excluir registro ou equipamento"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteAssignmentPrompt(asg);
                            }}
                            className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-2">
                      <IncompleteTags tags={tags} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
