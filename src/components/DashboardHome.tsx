import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  QrCode,
  Search,
} from 'lucide-react';
import type { Assignment, Equipment, HistoryAction, HistoryEntry } from '../types';
import {
  extractEquipmentCode,
  formatDateTimeBR,
  formatRelativeTimeBR,
  parseScannedCode,
} from '../utils/formatters';
import { Modal } from '../shared/components/Modal';
import { QrScannerModal } from './QrScannerModal';

interface DashboardHomeProps {
  available: number;
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
  onBorrow: () => void;
  onReports: () => void;
  onOpenEquipment: (equipment: Equipment) => void;
  onFixedReturn: (assignment: Assignment) => void;
  onReturn: (equipmentId: string, restoreFixed: boolean) => Promise<boolean>;
}

const actions: Record<HistoryAction, string> = {
  created: 'Cadastro',
  batch_created: 'Cadastro em lote',
  fixed_assigned: 'Entrega de kit fixo',
  reserve_assigned: 'Empréstimo',
  returned: 'Devolução',
  reserve_returned_fixed_restored: 'Devolução de reserva',
  sent_maintenance: 'Envio para manutenção',
  maintenance_finished: 'Fim da manutenção',
  edited: 'Cadastro atualizado',
};

function overdue(assignment: Assignment) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return (
    assignment.mode === 'reserve' &&
    !assignment.linkedFixedEquipmentId &&
    new Date(assignment.deliveredAt) < today
  );
}

export function DashboardHome({
  available,
  equipments,
  assignments,
  history,
  onBorrow,
  onReports,
  onOpenEquipment,
  onFixedReturn,
  onReturn,
}: DashboardHomeProps) {
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState(true);
  const [scanner, setScanner] = useState(false);
  const [scanMessage, setScanMessage] = useState('');
  const byId = useMemo(() => new Map(equipments.map((eq) => [eq.id, eq])), [equipments]);
  const loans = useMemo(
    () =>
      assignments
        .filter((a) => {
          const eq = byId.get(a.equipmentId);
          return (
            a.active &&
            eq?.type === 'chromebook' &&
            eq.currentAssignmentId === a.id &&
            (eq.status === 'reserve_in_use' || eq.status === 'fixed_in_use')
          );
        })
        .sort(
          (a, b) =>
            Number(overdue(b)) - Number(overdue(a)) || b.deliveredAt.localeCompare(a.deliveredAt)
        ),
    [assignments, byId]
  );
  const selected = loans.find((a) => a.id === selectedId);
  const q = query.trim().toLocaleLowerCase('pt-BR');
  const matches = loans.filter((a) =>
    [
      a.borrowerName,
      a.equipmentId,
      a.ra,
      a.classOrSector,
      byId.get(a.equipmentId)?.serialNumber,
    ].some((field) => field?.toLocaleLowerCase('pt-BR').includes(q))
  );
  const recent = useMemo(
    () => [...history].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 4),
    [history]
  );
  const late = loans.filter(overdue).length;

  function openPicker() {
    setQuery('');
    setSelectedId('');
    setPicker(true);
  }

  async function confirmReturn() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      if (await onReturn(selected.equipmentId, Boolean(selected.linkedFixedEquipmentId) && restore))
        setPicker(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-[56rem] sm:pt-4 lg:pt-7">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[40px] font-semibold leading-none tracking-[-0.04em] text-ink sm:text-[52px]">
          Balcão
        </h1>
        <button
          type="button"
          onClick={() => {
            setScanMessage('');
            setScanner(true);
          }}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-ink-2 hover:bg-sunken"
        >
          <QrCode className="size-4" aria-hidden="true" /> Ler QR
        </button>
      </div>
      {scanMessage && (
        <p role="status" className="mt-3 text-sm text-ink-2">
          {scanMessage}
        </p>
      )}
      <div className="mt-7 grid gap-3 sm:mt-8 sm:grid-cols-2">
        <button
          type="button"
          aria-label="Emprestar"
          aria-describedby="borrow-stock"
          onClick={onBorrow}
          className="group grid min-h-28 grid-cols-[1fr_auto] items-center gap-x-3 rounded-xl bg-inverse px-5 py-5 text-left text-on-inverse transition-opacity hover:opacity-90 sm:min-h-40 sm:px-7"
        >
          <span className="self-end text-[26px] font-medium leading-tight tracking-tight sm:text-3xl">
            Emprestar
          </span>
          <ArrowUpRight className="row-span-2 size-8 stroke-[1.4] sm:size-10" aria-hidden="true" />
          <span id="borrow-stock" className="mt-1 self-start text-sm text-on-inverse/75">
            {available} {available === 1 ? 'Chromebook disponível' : 'Chromebooks disponíveis'}
          </span>
        </button>
        <button
          type="button"
          aria-label="Devolver"
          aria-describedby="return-stock"
          onClick={openPicker}
          className="grid min-h-28 grid-cols-[1fr_auto] items-center gap-x-3 rounded-xl border border-line bg-sunken px-5 py-5 text-left transition-colors hover:border-line-strong sm:min-h-40 sm:px-7"
        >
          <span className="self-end text-[26px] font-medium leading-tight tracking-tight sm:text-3xl">
            Devolver
          </span>
          <ArrowDownLeft className="row-span-2 size-8 stroke-[1.4] sm:size-10" aria-hidden="true" />
          <span id="return-stock" className="mt-1 self-start text-sm text-ink-2">
            {loans.length} {loans.length === 1 ? 'Chromebook em uso' : 'Chromebooks em uso'}
            {late > 0 && <> · {late} em atraso</>}
          </span>
        </button>
      </div>

      <section aria-labelledby="recent-title" className="mt-10 sm:mt-14">
        <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-line pb-1">
          <h2 id="recent-title" className="text-lg font-semibold tracking-tight">
            Últimas movimentações
          </h2>
          <button
            type="button"
            onClick={onReports}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-2 hover:text-ink"
          >
            Relatórios <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </div>
        {recent.length === 0 && (
          <p className="py-6 text-sm text-ink-2">Nenhuma movimentação registrada.</p>
        )}
        <ul className="divide-y divide-line">
          {recent.map((entry) => {
            const eq = byId.get(entry.equipmentId);
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  disabled={!eq}
                  onClick={() => eq && onOpenEquipment(eq)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3.5 text-left enabled:hover:bg-sunken sm:grid-cols-[minmax(0,1fr)_8rem_7rem]"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{actions[entry.action]}</span>
                    <span className="block break-words text-sm text-ink-2">
                      {entry.borrowerName || entry.details}
                    </span>
                  </span>
                  <span className="max-w-28 break-all text-right font-mono text-sm text-ink-2 sm:max-w-none sm:text-left">
                    {entry.equipmentId}
                  </span>
                  <time
                    dateTime={entry.timestamp}
                    title={formatDateTimeBR(entry.timestamp)}
                    className="col-span-2 text-xs text-ink-3 sm:col-span-1 sm:text-right"
                  >
                    {formatRelativeTimeBR(entry.timestamp)}
                  </time>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <Modal
        focusKey={selected?.id ?? 'search'}
        open={picker}
        onClose={() => setPicker(false)}
        disableClose={busy}
        title="Devolver Chromebook"
        titleId="desk-return-title"
      >
        {selected ? (
          <div className="space-y-5">
            <div>
              <p className="break-words text-lg font-semibold">{selected.borrowerName}</p>
              <p className="mt-1 text-sm text-ink-2">
                Chromebook {extractEquipmentCode(selected.equipmentId)}
                {selected.chargerId && (
                  <> · Carregador {extractEquipmentCode(selected.chargerId)}</>
                )}
              </p>
            </div>
            {selected.linkedFixedEquipmentId && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={restore}
                  onChange={(e) => setRestore(e.target.checked)}
                />{' '}
                Retornar o fixo {extractEquipmentCode(selected.linkedFixedEquipmentId)} ao titular
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                data-dialog-focus
                disabled={busy}
                onClick={() => setSelectedId('')}
                className="min-h-11 rounded-lg px-4 text-sm hover:bg-sunken"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmReturn()}
                className="min-h-11 rounded-lg bg-inverse px-4 text-sm font-medium text-on-inverse disabled:opacity-50"
              >
                {busy ? 'Salvando…' : 'Confirmar devolução'}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <label className="flex items-center gap-2 rounded-lg border border-line-strong px-3">
              <Search className="size-4 text-ink-2" aria-hidden="true" />
              <input
                data-dialog-focus
                aria-label="Buscar empréstimo"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nome, código, RA ou turma"
                className="min-h-11 min-w-0 flex-1 bg-transparent text-sm"
              />
            </label>
            <ul className="mt-3 divide-y divide-line">
              {matches.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (a.mode === 'fixed') {
                        setPicker(false);
                        onFixedReturn(a);
                      } else {
                        setSelectedId(a.id);
                        setRestore(true);
                      }
                    }}
                    className="flex min-h-14 w-full items-center gap-3 rounded px-1 py-2 text-left hover:bg-sunken"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium">
                        {a.borrowerName}
                      </span>
                      <span className="block break-words text-xs text-ink-2">
                        Chromebook {extractEquipmentCode(a.equipmentId)} ·{' '}
                        {a.mode === 'fixed' ? 'Kit fixo' : 'Reserva'}
                        {overdue(a) && ' · Em atraso'}
                      </span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  </button>
                </li>
              ))}
            </ul>
            {!matches.length && (
              <p className="py-4 text-sm text-ink-2">
                {loans.length
                  ? 'Nenhum empréstimo encontrado.'
                  : 'Nenhum Chromebook para devolver.'}
              </p>
            )}
          </div>
        )}
      </Modal>
      <QrScannerModal
        open={scanner}
        onClose={() => setScanner(false)}
        onDetected={(raw) => {
          const parsed = parseScannedCode(raw);
          const matches = equipments.filter(
            (eq) =>
              parsed.valid &&
              eq.code.toUpperCase() === parsed.code.toUpperCase() &&
              (!parsed.detectedType || eq.type === parsed.detectedType)
          );
          const eq = matches.find((item) => item.type === 'chromebook') ?? matches[0];
          if (eq) onOpenEquipment(eq);
          else setScanMessage('Equipamento não encontrado. Confira o código da etiqueta.');
        }}
      />
    </div>
  );
}
