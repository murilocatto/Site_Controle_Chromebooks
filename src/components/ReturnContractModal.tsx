import React, { useRef, useState } from 'react';
import { CheckCircle2, FileText, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  ANGLO_INSTITUTION,
  FIXED_CONTRACT_VERSION,
  FIXED_RETURN_CONTRACT,
  RETURN_CONDITION_OPTIONS,
} from '../features/deliveries/contractTemplates';
import { Modal } from '../shared/components/Modal';
import type {
  Assignment,
  Equipment,
  ReturnCondition,
  ReturnContractPayload,
} from '../types';
import { extractEquipmentCode, formatDateTimeBR } from '../utils/formatters';
import { SignaturePad } from './SignaturePad';

export interface ReturnContractModalProps {
  assignment: Assignment | null;
  equipments: Equipment[];
  onClose: () => void;
  onConfirmReturn: (
    equipmentId: string,
    contract: ReturnContractPayload
  ) => Promise<{
    ok: boolean;
    error?: string;
    returnedAssignment?: Assignment;
  }>;
  onDownloadReturnPdf?: (assignment: Assignment) => Promise<void> | void;
}

export const ReturnContractModal: React.FC<ReturnContractModalProps> = ({
  assignment,
  equipments,
  onClose,
  onConfirmReturn,
  onDownloadReturnPdf,
}) => {
  if (!assignment) {
    return null;
  }

  return (
    <ReturnContractDialog
      key={assignment.id}
      assignment={assignment}
      equipments={equipments}
      onClose={onClose}
      onConfirmReturn={onConfirmReturn}
      onDownloadReturnPdf={onDownloadReturnPdf}
    />
  );
};

interface ReturnContractDialogProps {
  assignment: Assignment;
  equipments: Equipment[];
  onClose: () => void;
  onConfirmReturn: (
    equipmentId: string,
    contract: ReturnContractPayload
  ) => Promise<{
    ok: boolean;
    error?: string;
    returnedAssignment?: Assignment;
  }>;
  onDownloadReturnPdf?: (assignment: Assignment) => Promise<void> | void;
}

const ReturnContractDialog: React.FC<ReturnContractDialogProps> = ({
  assignment,
  equipments,
  onClose,
  onConfirmReturn,
  onDownloadReturnPdf,
}) => {
  const acceptCheckboxRef = useRef<HTMLInputElement | null>(null);
  const [condition, setCondition] = useState<Exclude<ReturnCondition, ''>>('good');
  const [chargerReturned, setChargerReturned] = useState<boolean>(
    Boolean(assignment.chargerId)
  );
  const [boxReturned, setBoxReturned] = useState<boolean>(false);
  const [notes, setNotes] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [contractAccepted, setContractAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completion, setCompletion] = useState<{ returned: Assignment | null } | null>(null);
  const [busyPdf, setBusyPdf] = useState(false);

  const equipmentObj = equipments.find((e) => e.id === assignment.equipmentId);
  const chargerObj = assignment.chargerId
    ? equipments.find((e) => e.id === assignment.chargerId)
    : undefined;
  const equipmentCode =
    equipmentObj?.code ??
    (extractEquipmentCode(assignment.equipmentId) || assignment.equipmentId);
  const chargerCode = assignment.chargerId
    ? chargerObj?.code ??
      (extractEquipmentCode(assignment.chargerId) || assignment.chargerId)
    : '';

  const handleConditionChange = (nextCondition: Exclude<ReturnCondition, ''>) => {
    setCondition(nextCondition);
    if (assignment.chargerId) {
      if (
        nextCondition === 'missing_charger' ||
        nextCondition === 'damaged_and_missing_charger'
      ) {
        setChargerReturned(false);
      } else if (nextCondition === 'good' || nextCondition === 'damaged') {
        setChargerReturned(true);
      }
    }
  };

  const selectedConditionDesc =
    RETURN_CONDITION_OPTIONS.find((opt) => opt.value === condition)?.description ?? '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!contractAccepted) {
      setError('Confirme o Termo de Devolução para concluir o encerramento do Kit Fixo.');
      acceptCheckboxRef.current?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const signatureTimestamp = signatureDataUrl ? new Date().toISOString() : null;
      const payload: ReturnContractPayload = {
        condition,
        chargerReturned: assignment.chargerId ? chargerReturned : null,
        boxReturned,
        notes: notes.trim(),
        contractAccepted: true,
        contractVersion: FIXED_CONTRACT_VERSION,
        signatureDataUrl,
        signatureTimestamp,
      };

      const res = await onConfirmReturn(assignment.equipmentId, payload);
      if (!res.ok) {
        setError(res.error ?? 'Não foi possível registrar a devolução.');
        return;
      }

      setCompletion({ returned: res.returnedAssignment ?? null });
    } catch {
      setError('Erro inesperado ao salvar o termo de devolução.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!completion?.returned || !onDownloadReturnPdf || busyPdf) return;
    setBusyPdf(true);
    try {
      await onDownloadReturnPdf(completion.returned);
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={FIXED_RETURN_CONTRACT.title}
      subtitle={`Chromebook ${equipmentCode} · Versão ${FIXED_CONTRACT_VERSION}`}
      titleId="return-contract-modal-title"
      closeLabel="Fechar termo de devolução"
      maxWidthClass="max-w-xl"
      zIndexClass="z-[60]"
      disableClose={submitting}
    >
      <div className="space-y-4">
          {completion ? (
            <div role="status" className="space-y-4">
              <div className="rounded-2xl border border-line bg-sunken p-4 text-ink">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-ink"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-extrabold">
                      Devolução e Termo registrados com sucesso
                    </p>
                    {completion.returned ? (
                      <p className="mt-1 text-xs text-ink">
                        O Chromebook {equipmentCode} de {assignment.borrowerName} foi devolvido.
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-ink">
                        Abra a ficha do equipamento para baixar o PDF quando os registros forem atualizados.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {completion.returned && (
                <div className="rounded-2xl border border-line bg-sunken p-4 text-xs text-ink">
                  <p className="font-bold text-ink">Resumo da Devolução</p>
                  <p className="mt-1">
                    <strong>Titular:</strong> {assignment.borrowerName}
                  </p>
                  <p>
                    <strong>Equipamento:</strong> Chromebook {equipmentCode}
                    {chargerCode
                      ? ` • Carregador ${chargerCode} (${
                          completion.returned.returnChargerReturned === false
                            ? 'Não devolvido'
                            : 'Devolvido'
                        })`
                      : ''}
                  </p>
                  <p>
                    <strong>Embalagem original:</strong>{' '}
                    {completion.returned.returnBoxReturned ? 'Devolvida' : 'Não devolvida'}
                  </p>
                  <p>
                    <strong>Data / Hora da Devolução:</strong>{' '}
                    {formatDateTimeBR(completion.returned.returnedAt)}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
                {completion.returned && onDownloadReturnPdf && (
                  <button
                    type="button"
                    disabled={busyPdf}
                    onClick={() => void handleDownloadPdf()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-inverse px-4 py-2.5 text-xs font-bold text-on-inverse transition hover:bg-inverse/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    {busyPdf ? 'Gerando PDF…' : 'Baixar PDF do Termo de Devolução'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-xs font-bold text-ink transition hover:bg-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  Concluir e Fechar
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Resumo do vínculo */}
              <div className="rounded-2xl border border-line bg-sunken p-4 text-xs text-ink">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <span className="text-ink-2">Titular</span>
                    <p className="font-bold text-ink">{assignment.borrowerName}</p>
                  </div>
                  <div>
                    <span className="text-ink-2">RA / Turma ou Setor</span>
                    <p className="font-semibold text-ink">
                      {assignment.ra || 'Sem RA'} •{' '}
                      {assignment.classOrSector || 'Não informado'}
                    </p>
                  </div>
                  <div>
                    <span className="text-ink-2">Chromebook</span>
                    <p className="font-mono font-bold text-ink">{equipmentCode}</p>
                  </div>
                  <div>
                    <span className="text-ink-2">Carregador vinculado</span>
                    <p className="font-mono font-bold text-ink">
                      {chargerCode || 'Sem carregador'}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-ink-2">Entregue em</span>
                    <p className="font-semibold text-ink">
                      {formatDateTimeBR(assignment.deliveredAt)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Cláusulas institucionais */}
              <div className="rounded-2xl border border-line bg-surface p-4">
                <div className="mb-2 flex items-center gap-2">
                  <ShieldCheck
                    className="h-4 w-4 shrink-0 text-ink"
                    aria-hidden="true"
                  />
                  <div>
                    <h4 className="text-xs font-extrabold text-ink">
                      {FIXED_RETURN_CONTRACT.title}
                    </h4>
                    <p className="text-[11px] text-ink-2">
                      {FIXED_RETURN_CONTRACT.subtitle}
                    </p>
                  </div>
                </div>
                <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-ink">
                  {FIXED_RETURN_CONTRACT.clauses.map((clause, index) => (
                    <li key={index}>{clause}</li>
                  ))}
                </ol>
                <div className="mt-3 rounded-xl border border-line bg-sunken px-3 py-2 text-xs font-semibold text-ink">
                  Revisão técnica pós-devolução: o Setor de TI disporá de{' '}
                  <strong>{ANGLO_INSTITUTION.returnReviewBusinessDays} dias úteis</strong>{' '}
                  após a devolução para realizar inspeção técnica completa e notificar
                  eventuais avarias ocultas.
                </div>
              </div>

              {/* Condição verificada */}
              <div>
                <label
                  htmlFor="return-condition"
                  className="mb-1.5 block text-xs font-bold text-ink"
                >
                  Estado físico do equipamento na devolução
                </label>
                <select
                  id="return-condition"
                  name="returnCondition"
                  value={condition}
                  onChange={(e) =>
                    handleConditionChange(
                      e.target.value as Exclude<ReturnCondition, ''>
                    )
                  }
                  className="min-h-[44px] w-full rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm font-semibold text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/20"
                >
                  {RETURN_CONDITION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {selectedConditionDesc && (
                  <p className="mt-1 text-xs text-ink-2">{selectedConditionDesc}</p>
                )}
              </div>

              {assignment.chargerId && (
                <label
                  htmlFor="return-charger-returned"
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-line bg-sunken px-3.5 py-2.5 text-xs font-semibold text-ink"
                >
                  <input
                    id="return-charger-returned"
                    type="checkbox"
                    checked={chargerReturned}
                    onChange={(e) => setChargerReturned(e.target.checked)}
                    className="h-5 w-5 shrink-0 rounded border-line-strong text-ink focus:ring-2 focus:ring-ink/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                  />
                  <span>
                    Carregador {chargerCode} devolvido junto com o Chromebook
                  </span>
                </label>
              )}

              <label
                htmlFor="return-box-returned"
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-line bg-sunken px-3.5 py-2.5 text-xs font-semibold text-ink"
              >
                <input
                  id="return-box-returned"
                  type="checkbox"
                  checked={boxReturned}
                  onChange={(e) => setBoxReturned(e.target.checked)}
                  className="h-5 w-5 shrink-0 rounded border-line-strong text-ink focus:ring-2 focus:ring-ink/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                />
                <span>Embalagem original (caixa de papelão) devolvida</span>
              </label>

              <div>
                <label
                  htmlFor="return-notes"
                  className="mb-1.5 block text-xs font-bold text-ink"
                >
                  Observações da devolução / avarias
                </label>
                <textarea
                  id="return-notes"
                  name="returnNotes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Descreva avarias identificadas, falta de carregador ou observações da conferência…"
                  className="w-full rounded-xl border border-line-strong px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/20"
                />
              </div>

              <SignaturePad
                value={signatureDataUrl}
                onChange={setSignatureDataUrl}
                label="Assinatura Digital na Devolução"
              />

              <label
                htmlFor="return-contract-accepted"
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-sunken px-3.5 py-2.5 text-xs font-bold text-ink"
              >
                <input
                  ref={acceptCheckboxRef}
                  id="return-contract-accepted"
                  name="returnContractAccepted"
                  type="checkbox"
                  checked={contractAccepted}
                  onChange={(e) => {
                    setContractAccepted(e.target.checked);
                    if (e.target.checked) setError(null);
                  }}
                  className="h-5 w-5 shrink-0 rounded border-line-strong text-ink focus:ring-2 focus:ring-ink/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                />
                <span>
                  Confirmo o Termo de Devolução e a conferência do equipamento acima.
                </span>
              </label>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-signal bg-sunken px-3.5 py-2.5 text-xs font-semibold text-signal"
                >
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-xs font-bold text-ink transition hover:bg-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-inverse px-5 py-2.5 text-xs font-extrabold text-on-inverse transition hover:bg-inverse/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {submitting
                    ? 'Registrando Devolução…'
                    : 'Confirmar Devolução e Salvar Termo'}
                </button>
              </div>
            </form>
          )}
      </div>
    </Modal>
  );
};
