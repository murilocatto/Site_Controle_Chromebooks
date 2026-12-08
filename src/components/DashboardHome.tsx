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

const toLocalDayKey = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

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

  const now = new Date();
  const todayKey = toLocalDayKey(now);
  const todayMidnightMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();

  const overdueReserves = activeAssignments
    .filter((a) => a.mode === 'reserve')
    .map((a) => {
      const deliveredDate = new Date(a.deliveredAt);
      if (Number.isNaN(deliveredDate.getTime())) return null;
      if (toLocalDayKey(deliveredDate) >= todayKey) return null;
      const deliveredMidnightMs = new Date(
        deliveredDate.getFullYear(),
        deliveredDate.getMonth(),
        deliveredDate.getDate()
      ).getTime();
      const daysOverdue = Math.max(
        1,
        Math.round((todayMidnightMs - deliveredMidnightMs) / 86_400_000)
      );
      return { assignment: a, daysOverdue };
    })
    .filter(
      (entry): entry is { assignment: Assignment; daysOverdue: number } => entry !== null
    )
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

  return (
    <div className="space-y-6">
      {/* Resumo em números */}
      <section aria-label="Resumo do inventário">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('inventory', 'available')}
            className="group min-h-[44px] rounded-2xl border border-emerald-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Chromes Disponíveis
              </span>
              <span className="rounded-xl bg-emerald-50 p-2 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-emerald-700">
              {kpis.availableChromes}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              de {kpis.totalChromes} Chromebooks cadastrados
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('fixed')}
            className="group min-h-[44px] rounded-2xl border border-blue-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Kits Fixos / Em Uso
              </span>
              <span className="rounded-xl bg-blue-50 p-2 text-anglo-blue">
                <PackageCheck className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-anglo-navy">
              {kpis.fixedInUse}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Alunos e funcionários/professores
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reserve')}
            className="group min-h-[44px] rounded-2xl border border-amber-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Reservas em Uso
              </span>
              <span className="rounded-xl bg-amber-50 p-2 text-amber-700">
                <Clock className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-amber-800">
              {kpis.reserveInUse}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Empréstimos diários ou substitutos
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory', 'maintenance')}
            className="group min-h-[44px] rounded-2xl border border-rose-200/80 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Em Manutenção
              </span>
              <span className="rounded-xl bg-rose-50 p-2 text-rose-700">
                <Wrench className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 text-3xl font-extrabold text-rose-700">
              {kpis.maintenance}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {kpis.totalChargers} carregadores no inventário
            </p>
          </button>
        </div>
      </section>

      {/* Ações Principais + Relatórios */}
      <section aria-label="Ações principais">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate('fixed')}
            className="flex min-h-[44px] items-start gap-4 rounded-2xl bg-anglo-navy p-5 text-left text-white shadow-md transition hover:bg-anglo-blue active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Laptop className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                Kits Anuais / Fixos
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
            className="flex min-h-[44px] items-start gap-4 rounded-2xl bg-anglo-red p-5 text-left text-white shadow-md transition hover:bg-anglo-redHover active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <ArrowLeftRight className="h-6 w-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-red-100">
                Balcão Rápido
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
            className="flex min-h-[44px] items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-anglo-blue hover:shadow-md active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-anglo-navy">
              <ClipboardList className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Inventário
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
            className="flex min-h-[44px] items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-anglo-blue hover:shadow-md active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
          >
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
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

      {/* Empréstimos Reserva em Atraso */}
      {overdueReserves.length > 0 && (
        <section
          role="region"
          aria-label="Empréstimos Reserva em Atraso"
          className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-extrabold text-rose-950">
                <AlertTriangle className="h-5 w-5 shrink-0 text-rose-700" aria-hidden="true" />
                Empréstimos Reserva em Atraso
              </h3>
              <p className="text-xs font-medium text-rose-900">
                Empréstimos diários ou reservas entregues em dias anteriores ainda sem devolução.
              </p>
            </div>
            <span className="rounded-full bg-rose-800 px-3 py-1 text-xs font-extrabold text-white">
              {overdueReserves.length} em atraso
            </span>
          </div>

          <div className="mt-3 space-y-2.5">
            {overdueReserves.map(({ assignment: asg, daysOverdue }) => {
              const eq = equipments.find((e) => e.id === asg.equipmentId);
              const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);
              return (
                <div
                  key={asg.id}
                  className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-extrabold text-slate-900">
                        {asg.borrowerName}
                      </p>
                      <span className="rounded-full border border-rose-300 bg-rose-100 px-2.5 py-0.5 text-[11px] font-extrabold text-rose-900">
                        {daysOverdue} dia(s) em atraso
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {asg.classOrSector || 'Sem turma/setor'} • Chromebook{' '}
                      <span className="font-mono font-bold text-anglo-navy">{code}</span> •
                      Entregue em {formatDateTimeBR(asg.deliveredAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      disabled={!eq}
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                    >
                      Abrir Ficha
                    </button>
                    <button
                      type="button"
                      disabled={!eq || returningId !== null}
                      onClick={async () => {
                        if (!eq || returningId) return;
                        setReturningId(eq.id);
                        try {
                          await onReturnReserveAndRestoreFixed(
                            eq.id,
                            Boolean(asg.linkedFixedEquipmentId)
                          );
                        } finally {
                          setReturningId(null);
                        }
                      }}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-anglo-red px-3.5 py-2 text-xs font-bold text-white transition hover:bg-anglo-redHover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Registrar Devolução
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Painéis de acompanhamento rápido: Fixo <-> Reserva + Cadastros Incompletos */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Ligações Fixo <-> Reserva ativas */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ArrowLeftRight className="h-4 w-4 text-anglo-red" aria-hidden="true" />
                Trocas Ativas (Fixo em Manutenção ↔ Reserva)
              </h3>
              <p className="text-xs text-slate-600">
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
                            className="inline-flex min-h-[44px] items-center rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                          >
                            Fixo {fixedEq.code} (Manutenção)
                          </button>
                        )}
                        {reserveEq && (
                          <button
                            type="button"
                            onClick={() => onOpenEquipment(reserveEq)}
                            className="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-amber-100 px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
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
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Devolver Reserva / Retornar Fixo
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteAssignmentPrompt(swap)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                Cadastros Incompletos para Atualizar Depois
              </h3>
              <p className="text-xs text-slate-600">
                Entregas rápidas sem trava que ainda precisam de RA, foto ou assinatura.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory', 'incomplete')}
              className="inline-flex min-h-[44px] items-center rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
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
                const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);
                const tags = getIncompleteTags(asg);
                return (
                  <div
                    key={asg.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 p-3 transition hover:border-anglo-blue hover:bg-slate-50"
                  >
                    <button
                      type="button"
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="min-h-[44px] min-w-0 flex-1 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900">
                          {asg.borrowerName}
                        </p>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-anglo-navy">
                          Chromebook {code}
                        </span>
                      </div>
                      <div className="mt-2">
                        <IncompleteTags tags={tags} />
                      </div>
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        aria-label={`Excluir registro de ${asg.borrowerName}`}
                        title="Excluir registro ou equipamento"
                        onClick={() => onDeleteAssignmentPrompt(asg)}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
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
