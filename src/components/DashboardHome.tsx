import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus, RotateCcw, Trash2 } from 'lucide-react';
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

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.active),
    [assignments]
  );

  const incompleteAssignments = useMemo(
    () => activeAssignments.filter((a) => getIncompleteTags(a).length > 0),
    [activeAssignments]
  );

  const activeLinkedSwaps = useMemo(
    () =>
      activeAssignments.filter((a) => a.mode === 'reserve' && Boolean(a.linkedFixedEquipmentId)),
    [activeAssignments]
  );

  const overdueReserves = useMemo(() => {
    const now = new Date();
    const todayKey = toLocalDayKey(now);
    const todayMidnightMs = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();

    return activeAssignments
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
  }, [activeAssignments]);

  return (
    <div className="space-y-8">
      {/* Cabeçalho direto com ações primárias */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Resumo</h1>
          <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
            {kpis.totalChromes} Chromebooks e {kpis.totalChargers} carregadores cadastrados
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('reserve', 'new')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98]"
          >
            Emprestar reserva
          </button>
          <button
            type="button"
            onClick={() => onNavigate('fixed', 'new')}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-anglo-navy px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Entregar kit fixo
          </button>
        </div>
      </div>

      {/* Faixa contínua de indicadores (1 superfície, zero cards soltos) */}
      <section aria-label="Resumo do inventário">
        <div className="grid grid-cols-2 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
          <button
            type="button"
            onClick={() => onNavigate('inventory', 'available')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50"
          >
            <span className="text-xs font-medium text-slate-600">Disponíveis</span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-emerald-700">
              {kpis.availableChromes}
            </span>
            <span className="mt-0.5 text-xs tabular-nums text-slate-500">
              de {kpis.totalChromes} Chromebooks
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('fixed')}
            className="flex flex-col items-start border-l border-slate-200 px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50 lg:border-l-0"
          >
            <span className="text-xs font-medium text-slate-600">Kits fixos</span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-slate-950">
              {kpis.fixedInUse}
            </span>
            <span className="mt-0.5 text-xs text-slate-500">em uso anual</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reserve')}
            className="flex flex-col items-start px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50"
          >
            <span className="text-xs font-medium text-slate-600">Reservas</span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-amber-700">
              {kpis.reserveInUse}
            </span>
            <span className="mt-0.5 text-xs text-slate-500">empréstimos ativos</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory', 'maintenance')}
            className="flex flex-col items-start border-l border-slate-200 px-5 py-4 text-left transition-colors duration-150 hover:bg-slate-50 lg:border-l-0"
          >
            <span className="text-xs font-medium text-slate-600">Manutenção</span>
            <span className="mt-1.5 text-2xl font-semibold tabular-nums text-rose-700">
              {kpis.maintenance}
            </span>
            <span className="mt-0.5 text-xs tabular-nums text-slate-500">
              em reparo técnico
            </span>
          </button>
        </div>
      </section>

      {/* Reservas em atraso */}
      {overdueReserves.length > 0 && (
        <section role="region" aria-label="Empréstimos reserva em atraso" className="space-y-3">
          <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
            <h2 className="text-base font-semibold text-rose-900">
              Reservas em atraso ({overdueReserves.length})
            </h2>
            <span className="text-xs text-rose-700">Entregues em dias anteriores</span>
          </div>

          <div className="divide-y divide-rose-200/70 overflow-hidden rounded-xl border border-rose-200 bg-rose-50/40">
            {overdueReserves.map(({ assignment: asg, daysOverdue }) => {
              const eq = equipmentById.get(asg.equipmentId);
              const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);
              return (
                <div
                  key={asg.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-rose-900">{code}</span>
                      <span className="text-sm font-semibold text-slate-900">
                        {asg.borrowerName}
                      </span>
                      <span className="rounded-md bg-rose-100 px-2 py-0.5 text-xs font-medium tabular-nums text-rose-800">
                        {daysOverdue} dia(s) em atraso
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                      {asg.classOrSector || 'Sem turma'} — entregue em{' '}
                      {formatDateTimeBR(asg.deliveredAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      disabled={!eq}
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Abrir ficha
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
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 text-xs font-medium text-white transition-colors duration-150 hover:bg-rose-800 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Registrar devolução
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Trocas em andamento (Fixo em manutenção -> Reserva) */}
      <section className="space-y-3">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Trocas em andamento
            <span className="ml-2 text-xs font-normal tabular-nums text-slate-500">
              {activeLinkedSwaps.length}
            </span>
          </h2>
          <span className="text-xs text-slate-500">Fixo em reparo com reserva substituto</span>
        </div>

        {activeLinkedSwaps.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-500">
            Nenhuma substituição ativa no momento.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {activeLinkedSwaps.map((swap) => {
              const reserveEq = equipmentById.get(swap.equipmentId);
              const fixedEq = swap.linkedFixedEquipmentId
                ? equipmentById.get(swap.linkedFixedEquipmentId)
                : undefined;
              return (
                <div
                  key={swap.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {swap.borrowerName}
                      </span>
                      {swap.classOrSector && (
                        <span className="text-xs text-slate-500">{swap.classOrSector}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {fixedEq && (
                        <button
                          type="button"
                          onClick={() => onOpenEquipment(fixedEq)}
                          className="inline-flex min-h-[32px] items-center rounded-md bg-rose-50 px-2 py-0.5 font-mono font-medium text-rose-800 ring-1 ring-inset ring-rose-200 hover:bg-rose-100"
                        >
                          Fixo {fixedEq.code}
                        </button>
                      )}
                      {reserveEq && (
                        <button
                          type="button"
                          onClick={() => onOpenEquipment(reserveEq)}
                          className="inline-flex min-h-[32px] items-center rounded-md bg-amber-50 px-2 py-0.5 font-mono font-medium text-amber-900 ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
                        >
                          Reserva {reserveEq.code}
                        </button>
                      )}
                      <span className="tabular-nums text-slate-500">
                        desde {formatDateTimeBR(swap.deliveredAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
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
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-anglo-navy px-3.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-anglo-blue disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Devolver reserva e restaurar fixo
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        aria-label={`Excluir troca de ${swap.borrowerName}`}
                        onClick={() => onDeleteAssignmentPrompt(swap)}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors duration-150 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Cadastros pendentes */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Cadastros pendentes
            <span className="ml-2 text-xs font-normal tabular-nums text-slate-500">
              {incompleteAssignments.length}
            </span>
          </h2>
          {incompleteAssignments.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('inventory', 'incomplete')}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-anglo-primary hover:bg-slate-100"
            >
              Ver todos
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {incompleteAssignments.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-500">
            Todos os cadastros ativos estão completos.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {incompleteAssignments.slice(0, 6).map((asg) => {
              const eq = equipmentById.get(asg.equipmentId);
              const code = eq?.code ?? extractEquipmentCode(asg.equipmentId);
              const tags = getIncompleteTags(asg);
              return (
                <div
                  key={asg.id}
                  className="flex items-center justify-between gap-3 px-4 py-3 transition-colors duration-150 hover:bg-slate-50"
                >
                  <button
                    type="button"
                    onClick={() => eq && onOpenEquipment(eq)}
                    className="flex min-h-[44px] min-w-0 flex-1 flex-col items-start justify-center gap-1.5 text-left sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-16 shrink-0 font-mono text-xs font-semibold text-slate-700">
                        {code}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {asg.borrowerName}
                        </p>
                        {asg.classOrSector && (
                          <p className="truncate text-xs text-slate-500">{asg.classOrSector}</p>
                        )}
                      </div>
                    </div>
                    <IncompleteTags tags={tags} />
                  </button>

                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`Excluir registro de ${asg.borrowerName}`}
                      title="Excluir registro"
                      onClick={() => onDeleteAssignmentPrompt(asg)}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors duration-150 hover:bg-rose-50 hover:text-rose-700"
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
  );
};
