import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileText, RotateCcw, ShieldCheck, X } from 'lucide-react';
import {
  ANGLO_INSTITUTION,
  FIXED_CONTRACT_VERSION,
  FIXED_RETURN_CONTRACT,
  RETURN_CONDITION_OPTIONS,
} from '../features/deliveries/contractTemplates';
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
    queued?: boolean;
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
    queued?: boolean;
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
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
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
  const [completed, setCompleted] = useState<{
    assignment: Assignment;
    queued: boolean;
  } | null>(null);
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

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      prev?.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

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

      const fallbackReturned: Assignment = {
        ...assignment,
        active: false,
        returnedAt: new Date().toISOString(),
        returnCondition: payload.condition,
        returnChargerReturned: payload.chargerReturned,
        returnBoxReturned: payload.boxReturned,
        returnNotes: payload.notes,
        returnContractAccepted: payload.contractAccepted,
        returnContractVersion: payload.contractVersion,
        returnSignatureDataUrl: payload.signatureDataUrl,
        returnSignatureTimestamp: signatureTimestamp,
      };

      setCompleted({
        assignment: res.returnedAssignment ?? fallbackReturned,
        queued: Boolean(res.queued),
      });
    } catch {
      setError('Erro inesperado ao salvar o termo de devolução.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!completed || !onDownloadReturnPdf || busyPdf) return;
    setBusyPdf(true);
    try {
      await onDownloadReturnPdf(completed.assignment);
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/75 p-3 sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="return-contract-modal-title"
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between bg-anglo-navy px-5 py-4 text-white">
          <div className="min-w-0">
            <h3 id="return-contract-modal-title" className="text-base font-extrabold">
              {FIXED_RETURN_CONTRACT.title}
            </h3>
            <p className="text-xs text-blue-100">
              Chromebook {equipmentCode} • Versão {FIXED_CONTRACT_VERSION}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar termo de devolução"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-blue-100 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {completed ? (
            <div role="status" className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-extrabold">
                      Devolução e Termo registrados com sucesso
                    </p>
                    <p className="mt-1 text-xs text-emerald-900">
                      {completed.queued
                        ? 'Sem conexão: devolução salva na fila offline para sincronização automática.'
                        : `O Chromebook ${equipmentCode} de ${assignment.borrowerName} foi devolvido e o termo foi gravado.`}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                <p className="font-bold text-slate-900">Resumo da Devolução</p>
                <p className="mt-1">
                  <strong>Titular:</strong> {assignment.borrowerName}
                </p>
                <p>
                  <strong>Equipamento:</strong> Chromebook {equipmentCode}
                  {chargerCode
                    ? ` • Carregador ${chargerCode} (${
                        completed.assignment.returnChargerReturned === false
                          ? 'Não devolvido'
                          : 'Devolvido'
                      })`
                    : ''}
                </p>
                <p>
                  <strong>Embalagem original:</strong>{' '}
                  {completed.assignment.returnBoxReturned ? 'Devolvida' : 'Não devolvida'}
                </p>
                <p>
                  <strong>Data / Hora da Devolução:</strong>{' '}
                  {formatDateTimeBR(completed.assignment.returnedAt)}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                {onDownloadReturnPdf && (
                  <button
                    type="button"
                    disabled={busyPdf}
                    onClick={() => void handleDownloadPdf()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-4 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    {busyPdf ? 'Gerando PDF...' : 'Baixar PDF do Termo de Devolução'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                >
                  Concluir e Fechar
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Resumo do vínculo */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <span className="text-slate-600">Titular</span>
                    <p className="font-bold text-slate-900">{assignment.borrowerName}</p>
                  </div>
                  <div>
                    <span className="text-slate-600">RA / Turma ou Setor</span>
                    <p className="font-semibold text-slate-800">
                      {assignment.ra || 'Sem RA'} •{' '}
                      {assignment.classOrSector || 'Não informado'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-600">Chromebook</span>
                    <p className="font-mono font-bold text-anglo-navy">{equipmentCode}</p>
                  </div>
                  <div>
                    <span className="text-slate-600">Carregador vinculado</span>
                    <p className="font-mono font-bold text-slate-900">
                      {chargerCode || 'Sem carregador'}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-slate-600">Entregue em</span>
                    <p className="font-semibold text-slate-800">
                      {formatDateTimeBR(assignment.deliveredAt)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Cláusulas institucionais */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="mb-2 flex items-center gap-2">
                  <ShieldCheck
                    className="h-4 w-4 shrink-0 text-anglo-navy"
                    aria-hidden="true"
                  />
                  <div>
                    <h4 className="text-xs font-extrabold text-anglo-navy">
                      {FIXED_RETURN_CONTRACT.title}
                    </h4>
                    <p className="text-[11px] text-slate-600">
                      {FIXED_RETURN_CONTRACT.subtitle}
                    </p>
                  </div>
                </div>
                <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700">
                  {FIXED_RETURN_CONTRACT.clauses.map((clause, index) => (
                    <li key={index}>{clause}</li>
                  ))}
                </ol>
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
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
                  className="mb-1.5 block text-xs font-bold text-slate-800"
                >
                  Estado físico do equipamento na devolução
                </label>
                <select
                  id="return-condition"
                  value={condition}
                  onChange={(e) =>
                    handleConditionChange(
                      e.target.value as Exclude<ReturnCondition, ''>
                    )
                  }
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                >
                  {RETURN_CONDITION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {selectedConditionDesc && (
                  <p className="mt-1 text-xs text-slate-600">{selectedConditionDesc}</p>
                )}
              </div>

              {assignment.chargerId && (
                <label
                  htmlFor="return-charger-returned"
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800"
                >
                  <input
                    id="return-charger-returned"
                    type="checkbox"
                    checked={chargerReturned}
                    onChange={(e) => setChargerReturned(e.target.checked)}
                    className="h-5 w-5 shrink-0 rounded border-slate-300 text-anglo-navy focus:ring-2 focus:ring-anglo-blue/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  />
                  <span>
                    Carregador {chargerCode} devolvido junto com o Chromebook
                  </span>
                </label>
              )}

              <label
                htmlFor="return-box-returned"
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800"
              >
                <input
                  id="return-box-returned"
                  type="checkbox"
                  checked={boxReturned}
                  onChange={(e) => setBoxReturned(e.target.checked)}
                  className="h-5 w-5 shrink-0 rounded border-slate-300 text-anglo-navy focus:ring-2 focus:ring-anglo-blue/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                />
                <span>Embalagem original (caixa de papelão) devolvida</span>
              </label>

              <div>
                <label
                  htmlFor="return-notes"
                  className="mb-1.5 block text-xs font-bold text-slate-800"
                >
                  Observações da devolução / avarias
                </label>
                <textarea
                  id="return-notes"
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Descreva avarias identificadas, falta de carregador ou observações da conferência..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              <SignaturePad
                value={signatureDataUrl}
                onChange={setSignatureDataUrl}
                label="Assinatura Digital na Devolução"
              />

              <label
                htmlFor="return-contract-accepted"
                className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-900"
              >
                <input
                  id="return-contract-accepted"
                  type="checkbox"
                  checked={contractAccepted}
                  onChange={(e) => {
                    setContractAccepted(e.target.checked);
                    if (e.target.checked) setError(null);
                  }}
                  className="h-5 w-5 shrink-0 rounded border-slate-400 text-anglo-navy focus:ring-2 focus:ring-anglo-blue/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                />
                <span>
                  Confirmo o Termo de Devolução e a conferência do equipamento acima.
                </span>
              </label>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-900"
                >
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-anglo-navy px-5 py-2.5 text-xs font-extrabold text-white transition hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {submitting
                    ? 'Registrando Devolução...'
                    : 'Confirmar Devolução e Salvar Termo'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
