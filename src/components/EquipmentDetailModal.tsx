import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  History,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import { getReturnConditionLabel } from '../features/deliveries/contractTemplates';
import {
  fetchSignedImageAsDataUrl,
  getSignedCustodyMediaUrl,
} from '../features/deliveries/custodyMediaService';
import { ConfirmDialog, type ConfirmDialogState } from '../shared/components/ConfirmDialog';
import { Modal } from '../shared/components/Modal';
import { getSupabaseClient } from '../shared/lib/supabase';
import { Assignment, Equipment, HistoryEntry } from '../types';
import {
  extractEquipmentCode,
  formatDateTimeBR,
  getEquipmentLabel,
  getIncompleteTags,
  getProfileLabel,
  getStatusBadgeClasses,
  getStatusLabel,
} from '../utils/formatters';
import { exportIndividualPdf } from '../utils/reports';
import { IncompleteTags } from './IncompleteTags';

interface EquipmentDetailModalProps {
  equipment: Equipment | null;
  equipments: Equipment[];
  assignments: Assignment[];
  history: HistoryEntry[];
  onClose: () => void;
  onReturn: (equipmentId: string, restoreFixed: boolean) => Promise<void> | void;
  onSendMaintenance: (equipmentId: string, reasonNote: string) => Promise<void> | void;
  onFinishMaintenance: (
    equipmentId: string,
    returnToFixedOwner: boolean
  ) => Promise<void> | void;
  onEditAssignment: (asg: Assignment) => void;
  onUpdateEquipment?: (
    equipmentId: string,
    payload: { model: string; wmac: string; notes: string }
  ) => Promise<{ ok: boolean; error?: string; conflict?: boolean }>;
  onDeleteEquipment: (equipmentId: string) => Promise<void> | void;
  onDeleteAssignment: (assignmentId: string) => Promise<void> | void;
  onAnonymizeAssignment?: (assignmentId: string) => Promise<void> | void;
  onRequestFixedReturn?: (asg: Assignment) => void;
  onExportDeliveryContract?: (asg: Assignment) => Promise<void> | void;
  onExportReturnContract?: (asg: Assignment) => Promise<void> | void;
  canDelete?: boolean;
  hasChildModalOpen?: boolean;
}

export const EquipmentDetailModal: React.FC<EquipmentDetailModalProps> = ({
  equipment,
  equipments,
  assignments,
  history,
  onClose,
  onReturn,
  onSendMaintenance,
  onFinishMaintenance,
  onEditAssignment,
  onUpdateEquipment,
  onDeleteEquipment,
  onDeleteAssignment,
  onAnonymizeAssignment,
  onRequestFixedReturn,
  onExportDeliveryContract,
  onExportReturnContract,
  canDelete = false,
  hasChildModalOpen = false,
}) => {
  const [maintPromptForEquipmentId, setMaintPromptForEquipmentId] = useState<string | null>(null);
  const [maintNote, setMaintNote] = useState('');
  const [editingForEquipmentId, setEditingForEquipmentId] = useState<string | null>(null);
  const [editModel, setEditModel] = useState('');
  const [editWmac, setEditWmac] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEquipment, setSavingEquipment] = useState(false);
  const [busyPdf, setBusyPdf] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [returnedSigUrls, setReturnedSigUrls] = useState<Record<string, string>>({});
  const [signedMedia, setSignedMedia] = useState<{
    assignmentId: string;
    photoPath: string | null;
    signaturePath: string | null;
    photoUrl: string | null;
    signatureUrl: string | null;
    photoError: string | null;
    signatureError: string | null;
  } | null>(null);

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const assignmentById = useMemo(
    () => new Map(assignments.map((item) => [item.id, item])),
    [assignments]
  );

  const activeAssignment = equipment
    ? equipment.currentAssignmentId
      ? assignmentById.get(equipment.currentAssignmentId) ?? null
      : equipment.fixedOwnerAssignmentId
        ? assignmentById.get(equipment.fixedOwnerAssignmentId) ?? null
        : null
    : null;

  const activeAssignmentId = activeAssignment?.id ?? null;
  const activePhotoPath = activeAssignment?.photoPath ?? null;
  const activeSignaturePath = activeAssignment?.signaturePath ?? null;
  const hasInlinePhoto = Boolean(activeAssignment?.photoDataUrl);
  const hasInlineSignature = Boolean(activeAssignment?.signatureDataUrl);

  const client = getSupabaseClient();
  const needsPhoto = Boolean(client && activeAssignmentId && activePhotoPath && !hasInlinePhoto);
  const needsSignature = Boolean(
    client && activeAssignmentId && activeSignaturePath && !hasInlineSignature
  );

  useEffect(() => {
    if (!client || !activeAssignmentId || (!needsPhoto && !needsSignature)) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      const [photoRes, sigRes] = await Promise.all([
        needsPhoto && activePhotoPath
          ? getSignedCustodyMediaUrl(client, activePhotoPath)
          : Promise.resolve(null),
        needsSignature && activeSignaturePath
          ? getSignedCustodyMediaUrl(client, activeSignaturePath)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setSignedMedia({
        assignmentId: activeAssignmentId,
        photoPath: activePhotoPath,
        signaturePath: activeSignaturePath,
        photoUrl: photoRes && photoRes.ok ? photoRes.url : null,
        signatureUrl: sigRes && sigRes.ok ? sigRes.url : null,
        photoError: photoRes && !photoRes.ok ? photoRes.error : null,
        signatureError: sigRes && !sigRes.ok ? sigRes.error : null,
      });
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    client,
    activeAssignmentId,
    needsPhoto,
    needsSignature,
    activePhotoPath,
    activeSignaturePath,
  ]);

  const equipmentId = equipment?.id ?? null;
  const maintPrompt = Boolean(equipmentId) && maintPromptForEquipmentId === equipmentId;
  const editingEquipment = Boolean(equipmentId) && editingForEquipmentId === equipmentId;

  const returnedWithSigPaths = useMemo(
    () =>
      equipment
        ? assignments.filter(
            (a) =>
              !a.active &&
              (a.equipmentId === equipment.id ||
                a.chargerId === equipment.id ||
                a.linkedFixedEquipmentId === equipment.id) &&
              Boolean(a.returnSignaturePath) &&
              !a.returnSignatureDataUrl
          )
        : [],
    [assignments, equipment]
  );

  useEffect(() => {
    if (!client || returnedWithSigPaths.length === 0) return;
    let cancelled = false;
    const loadReturnedSigs = async () => {
      const entries = await Promise.all(
        returnedWithSigPaths.map(async (asg) => {
          if (!asg.returnSignaturePath) return null;
          const res = await getSignedCustodyMediaUrl(client, asg.returnSignaturePath);
          if (!res.ok) return null;
          return [`${asg.id}:${asg.returnSignaturePath}`, res.url] as const;
        })
      );
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      if (Object.keys(next).length > 0) {
        setReturnedSigUrls((prev) => ({ ...prev, ...next }));
      }
    };
    void loadReturnedSigs();
    return () => {
      cancelled = true;
    };
  }, [client, returnedWithSigPaths]);

  if (!equipment) return null;

  const currentMedia =
    signedMedia &&
    activeAssignment &&
    signedMedia.assignmentId === activeAssignment.id &&
    signedMedia.photoPath === (activeAssignment.photoPath ?? null) &&
    signedMedia.signaturePath === (activeAssignment.signaturePath ?? null)
      ? signedMedia
      : null;
  const displayPhotoUrl = activeAssignment?.photoDataUrl ?? currentMedia?.photoUrl ?? null;
  const displaySignatureUrl =
    activeAssignment?.signatureDataUrl ?? currentMedia?.signatureUrl ?? null;
  const isLoadingPhoto = Boolean(needsPhoto && !currentMedia);
  const isLoadingSignature = Boolean(needsSignature && !currentMedia);

  const returnedAssignments = assignments.filter(
    (a) =>
      !a.active &&
      (a.equipmentId === equipment.id ||
        a.chargerId === equipment.id ||
        a.linkedFixedEquipmentId === equipment.id)
  );

  const linkedReserveEq = equipment.linkedReserveEquipmentId
    ? equipmentById.get(equipment.linkedReserveEquipmentId)
    : undefined;

  const linkedFixedEq = activeAssignment?.linkedFixedEquipmentId
    ? equipmentById.get(activeAssignment.linkedFixedEquipmentId)
    : undefined;

  const itemHistory = history.filter(
    (h) =>
      h.equipmentId === equipment.id ||
      h.chargerId === equipment.id ||
      (linkedReserveEq && h.equipmentId === linkedReserveEq.id) ||
      (linkedFixedEq && h.equipmentId === linkedFixedEq.id) ||
      (activeAssignment &&
        h.borrowerName &&
        h.borrowerName.toLowerCase() === activeAssignment.borrowerName.toLowerCase() &&
        h.equipmentId === activeAssignment.equipmentId)
  );

  const tags = getIncompleteTags(activeAssignment);

  const runBusy = async (fn: () => Promise<void> | void, closeAfter = false) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await fn();
      if (closeAfter) {
        onClose();
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    await runBusy(async () => {
      await onSendMaintenance(equipment.id, maintNote);
      setMaintPromptForEquipmentId(null);
      setMaintNote('');
    });
  };

  const handleToggleEditEquipment = () => {
    if (editingEquipment) {
      setEditingForEquipmentId(null);
      setEditError(null);
      return;
    }
    setEditModel(equipment.model);
    setEditWmac(equipment.wmac ?? '');
    setEditNotes(equipment.notes);
    setEditError(null);
    setEditingForEquipmentId(equipment.id);
  };

  const handleSaveEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateEquipment || savingEquipment) return;
    setEditError(null);
    setSavingEquipment(true);
    try {
      const res = await onUpdateEquipment(equipment.id, {
        model: editModel,
        wmac: equipment.type === 'chromebook' ? editWmac : '',
        notes: editNotes,
      });
      if (!res.ok) {
        setEditError(res.error ?? 'Não foi possível atualizar os dados do equipamento.');
        return;
      }
      setEditingForEquipmentId(null);
    } finally {
      setSavingEquipment(false);
    }
  };

  const handleExportPdf = async (fn: () => Promise<void> | void) => {
    if (busyPdf) return;
    setBusyPdf(true);
    try {
      await fn();
    } finally {
      setBusyPdf(false);
    }
  };

  const handleIndividualPdf = async () => {
    if (!activeAssignment || busyPdf) return;
    setBusyPdf(true);
    try {
      const needPhotoDataUrl =
        Boolean(activeAssignment.photoPath) &&
        !activeAssignment.photoDataUrl &&
        Boolean(displayPhotoUrl);
      const needSigDataUrl =
        Boolean(activeAssignment.signaturePath) &&
        !activeAssignment.signatureDataUrl &&
        Boolean(displaySignatureUrl);

      const [resolvedPhoto, resolvedSignature] = await Promise.all([
        needPhotoDataUrl && displayPhotoUrl
          ? fetchSignedImageAsDataUrl(displayPhotoUrl)
          : Promise.resolve(null),
        needSigDataUrl && displaySignatureUrl
          ? fetchSignedImageAsDataUrl(displaySignatureUrl)
          : Promise.resolve(null),
      ]);

      const assignmentForPdf: Assignment = {
        ...activeAssignment,
        photoDataUrl: activeAssignment.photoDataUrl ?? resolvedPhoto ?? null,
        signatureDataUrl: activeAssignment.signatureDataUrl ?? resolvedSignature ?? null,
      };
      const assignmentsForPdf = assignments.map((a) =>
        a.id === assignmentForPdf.id ? assignmentForPdf : a
      );

      await exportIndividualPdf(
        { equipments, assignments: assignmentsForPdf, history },
        assignmentForPdf
      );
    } finally {
      setBusyPdf(false);
    }
  };

  return (
    <>
      <Modal
        open={Boolean(equipment)}
        onClose={onClose}
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
              {equipment.code}
            </span>
            <span className="truncate">{getEquipmentLabel(equipment)}</span>
          </span>
        }
        subtitle={
          <span>
            {equipment.model} • Série: <span className="font-mono">{equipment.serialNumber}</span>
            {equipment.wmac ? (
              <>
                {' '}
                • WMAC: <span className="font-mono">{equipment.wmac}</span>
              </>
            ) : null}
          </span>
        }
        titleId="equipment-detail-modal-title"
        closeLabel="Fechar ficha do equipamento"
        maxWidthClass="max-w-4xl"
        hasChildModalOpen={hasChildModalOpen || Boolean(confirmDialog)}
      >
        <div className="space-y-6">
          {/* Status + Botões de Ação */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`rounded border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClasses(
                  equipment.status
                )}`}
              >
                {getStatusLabel(equipment.status)}
              </span>
              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                Atualizado em {formatDateTimeBR(equipment.updatedAt)}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {onUpdateEquipment && (
                <button
                  type="button"
                  aria-expanded={editingEquipment}
                  disabled={busyAction || savingEquipment}
                  onClick={handleToggleEditEquipment}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-100 active:scale-[0.98] disabled:opacity-50"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Editar Equipamento
                </button>
              )}

              {activeAssignment && (
                <>
                  <button
                    type="button"
                    onClick={() => onEditAssignment(activeAssignment)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-100 active:scale-[0.98]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Editar
                  </button>

                  <button
                    type="button"
                    disabled={busyPdf}
                    onClick={handleIndividualPdf}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-anglo-navy transition-colors duration-150 hover:bg-blue-100 active:scale-[0.98] disabled:opacity-50"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {busyPdf ? 'Gerando PDF…' : 'PDF Individual (1 pág.)'}
                  </button>

                  {activeAssignment.mode === 'fixed' && onExportDeliveryContract && (
                    <button
                      type="button"
                      disabled={busyPdf}
                      onClick={() =>
                        void handleExportPdf(() => onExportDeliveryContract(activeAssignment))
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-anglo-navy transition-colors duration-150 hover:bg-blue-100 active:scale-[0.98] disabled:opacity-50"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {busyPdf ? 'Gerando PDF…' : 'Termo Entrega (PDF)'}
                    </button>
                  )}
                </>
              )}

              {/* Ação Devolver / Retornar Fixo */}
              {equipment.type === 'chromebook' &&
                (equipment.status === 'reserve_in_use' && linkedFixedEq ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void runBusy(() => onReturn(equipment.id, true), true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Devolver Reserva / Retornar Fixo
                  </button>
                ) : linkedReserveEq ? (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runBusy(() => onReturn(linkedReserveEq.id, true), true)
                    }
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Devolver Reserva / Retornar Fixo
                  </button>
                ) : (
                  (equipment.status === 'fixed_in_use' ||
                    equipment.status === 'reserve_in_use') && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        if (activeAssignment?.mode === 'fixed' && onRequestFixedReturn) {
                          onRequestFixedReturn(activeAssignment);
                        } else {
                          void runBusy(() => onReturn(equipment.id, false), true);
                        }
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 transition-colors duration-150 hover:bg-emerald-100 active:scale-[0.98] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Devolver
                    </button>
                  )
                ))}

              {/* Ação Manutenção */}
              {equipment.status === 'maintenance' ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void runBusy(() => onFinishMaintenance(equipment.id, true), true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white transition-colors duration-150 hover:bg-emerald-800 active:scale-[0.98] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Finalizar Manutenção
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    setMaintNote('');
                    setMaintPromptForEquipmentId((cur) =>
                      cur === equipment.id ? null : equipment.id
                    );
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 transition-colors duration-150 hover:bg-rose-100 active:scale-[0.98] disabled:opacity-50"
                >
                  <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                  Manutenção
                </button>
              )}

              {canDelete && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => {
                    setConfirmDialog({
                      title: 'Excluir equipamento',
                      description: `Deseja excluir ${getEquipmentLabel(equipment)} do inventário?`,
                      consequence:
                        equipment.status !== 'available'
                          ? 'Este item possui um vínculo ou status ativo que também será encerrado (o carregador vinculado será liberado).'
                          : 'A exclusão remove o item permanentemente do inventário.',
                      confirmLabel: 'Excluir equipamento',
                      tone: 'danger',
                      onConfirm: () => runBusy(() => onDeleteEquipment(equipment.id), true),
                    });
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-800 transition-colors duration-150 hover:bg-rose-50 active:scale-[0.98] disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Excluir
                </button>
              )}
            </div>
          </div>

          {maintPrompt && (
            <form
              onSubmit={handleConfirmMaintenance}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5"
            >
              <input
                id="equipment-maint-note"
                type="text"
                aria-label="Motivo da manutenção"
                value={maintNote}
                onChange={(e) => setMaintNote(e.target.value)}
                placeholder="Descreva o defeito (ex: tecla solta, tela, bateria)…"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20"
              />
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  setMaintPromptForEquipmentId(null);
                  setMaintNote('');
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-red px-4 py-2 text-xs font-bold text-white transition-colors duration-150 hover:bg-anglo-redHover active:scale-[0.98] disabled:opacity-50"
              >
                Confirmar Manutenção
              </button>
            </form>
          )}

          {editingEquipment && onUpdateEquipment && (
            <form
              onSubmit={handleSaveEquipment}
              className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/50 p-4"
            >
              <h3 className="text-sm font-extrabold text-anglo-navy">
                Editar Dados do Equipamento
              </h3>

              {editError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900"
                >
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-eq-model"
                    className="mb-1 block text-xs font-bold text-slate-800"
                  >
                    Modelo
                  </label>
                  <input
                    id="edit-eq-model"
                    type="text"
                    maxLength={100}
                    value={editModel}
                    onChange={(e) => setEditModel(e.target.value)}
                    placeholder="Ex.: Acer C733"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20"
                  />
                </div>

                {equipment.type === 'chromebook' && (
                  <div>
                    <label
                      htmlFor="edit-eq-wmac"
                      className="mb-1 block text-xs font-bold text-slate-800"
                    >
                      Endereço MAC (WMAC) (opcional)
                    </label>
                    <input
                      id="edit-eq-wmac"
                      type="text"
                      maxLength={40}
                      spellCheck={false}
                      value={editWmac}
                      onChange={(e) => setEditWmac(e.target.value)}
                      placeholder="Ex.: AA:BB:CC:DD:EE:FF"
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20"
                    />
                  </div>
                )}

                <div className={equipment.type === 'chromebook' ? 'sm:col-span-2' : ''}>
                  <label
                    htmlFor="edit-eq-notes"
                    className="mb-1 block text-xs font-bold text-slate-800"
                  >
                    Observações do equipamento (opcional)
                  </label>
                  <input
                    id="edit-eq-notes"
                    type="text"
                    maxLength={500}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Anotações gerais sobre o equipamento…"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20"
                  />
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={savingEquipment}
                  onClick={() => {
                    setEditingForEquipmentId(null);
                    setEditError(null);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEquipment}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-navy px-4 py-2 text-xs font-bold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:opacity-50"
                >
                  {savingEquipment ? 'Salvando…' : 'Salvar Dados'}
                </button>
              </div>
            </form>
          )}

          {/* Dados do Responsável */}
          <div className="space-y-4">
            {activeAssignment ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Responsável Atual / Vínculo
                    </h3>
                    <IncompleteTags tags={tags} />
                  </div>
                  {canDelete && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => {
                        setConfirmDialog({
                          title: 'Excluir registro de empréstimo',
                          description: `Excluir apenas o registro de empréstimo de ${activeAssignment.borrowerName}?`,
                          consequence:
                            'O equipamento e eventual carregador vinculado voltarão ao status Disponível no inventário.',
                          confirmLabel: 'Excluir registro',
                          tone: 'danger',
                          onConfirm: () => runBusy(() => onDeleteAssignment(activeAssignment.id)),
                        });
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 transition-colors duration-150 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Excluir registro
                    </button>
                  )}
                </div>

                <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-slate-600">Nome</dt>
                    <dd className="font-bold text-slate-900">{activeAssignment.borrowerName}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">Perfil</dt>
                    <dd className="font-semibold text-slate-800">
                      {getProfileLabel(activeAssignment.profile)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">RA</dt>
                    <dd className="font-semibold tabular-nums text-slate-800">
                      {activeAssignment.ra || 'Não informado'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">Turma / Setor</dt>
                    <dd className="font-semibold text-slate-800">
                      {activeAssignment.classOrSector || 'Não informado'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">Carregador Vinculado</dt>
                    <dd className="font-mono font-bold text-anglo-navy">
                      {activeAssignment.chargerId
                        ? `Carregador ${extractEquipmentCode(activeAssignment.chargerId)}`
                        : 'Nenhum'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">Data / Hora da Entrega</dt>
                    <dd className="font-semibold tabular-nums text-slate-800">
                      {formatDateTimeBR(activeAssignment.deliveredAt)}
                    </dd>
                  </div>
                </dl>

                {linkedReserveEq && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                    Equipamento ligado ao Reserva{' '}
                    <strong className="font-mono">{linkedReserveEq.code}</strong> atualmente com
                    este titular.
                  </div>
                )}

                {linkedFixedEq && (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900">
                    Substituindo o Kit Fixo{' '}
                    <strong className="font-mono">{linkedFixedEq.code}</strong> (em manutenção).
                  </div>
                )}

                {activeAssignment.notes && (
                  <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <strong>Observações:</strong> {activeAssignment.notes}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-400">
                Este equipamento está sem vínculo ativo no momento.
                {equipment.notes ? (
                  <p className="mt-2 text-slate-700 dark:text-slate-300">
                    <strong>Obs.:</strong> {equipment.notes}
                  </p>
                ) : null}
              </div>
            )}

            {/* Foto + Assinatura */}
            {activeAssignment && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 p-3">
                  <p className="mb-2 text-xs font-bold text-slate-800">Foto Capturada na Entrega</p>
                  {displayPhotoUrl ? (
                    <img
                      src={displayPhotoUrl}
                      alt={`Foto da entrega de ${activeAssignment.borrowerName}`}
                      className="h-36 w-full rounded-xl object-cover"
                    />
                  ) : isLoadingPhoto ? (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-700">
                      Carregando foto segura…
                    </div>
                  ) : currentMedia?.photoError ? (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-amber-50 px-3 text-center text-xs text-amber-900">
                      Não foi possível carregar a foto.
                    </div>
                  ) : activeAssignment.photoPath ? (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 px-3 text-center text-xs text-slate-700">
                      Foto armazenada com acesso restrito.
                    </div>
                  ) : (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-600">
                      Sem foto cadastrada
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 p-3">
                  <p className="mb-2 text-xs font-bold text-slate-800">Assinatura Digital</p>
                  {displaySignatureUrl ? (
                    <div>
                      <img
                        src={displaySignatureUrl}
                        alt={`Assinatura digital de ${activeAssignment.borrowerName}`}
                        className="h-28 w-full rounded-xl border border-slate-100 bg-white object-contain"
                      />
                      <p className="mt-1.5 text-[11px] tabular-nums text-slate-600">
                        Assinado em{' '}
                        {formatDateTimeBR(
                          activeAssignment.signatureTimestamp ?? activeAssignment.deliveredAt
                        )}
                      </p>
                    </div>
                  ) : isLoadingSignature ? (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-700">
                      Carregando assinatura segura…
                    </div>
                  ) : currentMedia?.signatureError ? (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-amber-50 px-3 text-center text-xs text-amber-900">
                      Não foi possível carregar a assinatura.
                    </div>
                  ) : activeAssignment.signaturePath ? (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 px-3 text-center text-xs text-slate-700">
                      Assinatura armazenada com acesso restrito.
                    </div>
                  ) : (
                    <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-600">
                      Assinatura pendente
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Vínculos Encerrados (Devolvidos) e LGPD */}
          {returnedAssignments.length > 0 && (
            <div>
              <h3 className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <ShieldAlert className="h-4 w-4 text-anglo-navy" aria-hidden="true" />
                Vínculos Encerrados (Devolvidos)
              </h3>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                {returnedAssignments.map((retAsg) => {
                  const isAnonymized = retAsg.borrowerName === 'TITULAR ANONIMIZADO';
                  const sigMapKey = retAsg.returnSignaturePath
                    ? `${retAsg.id}:${retAsg.returnSignaturePath}`
                    : '';
                  const returnSigUrl =
                    retAsg.returnSignatureDataUrl ??
                    (sigMapKey ? returnedSigUrls[sigMapKey] ?? null : null);
                  const hasReturnSignature = Boolean(
                    retAsg.returnSignatureDataUrl || retAsg.returnSignaturePath
                  );
                  return (
                    <div
                      key={retAsg.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-900">
                            {retAsg.borrowerName}
                            {retAsg.classOrSector ? ` (${retAsg.classOrSector})` : ''}
                          </p>
                          {retAsg.returnCondition && (
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-anglo-navy">
                              {getReturnConditionLabel(retAsg.returnCondition)}
                            </span>
                          )}
                          {retAsg.mode === 'fixed' && retAsg.returnBoxReturned === true && (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">
                              Caixa original devolvida
                            </span>
                          )}
                          {retAsg.mode === 'fixed' && retAsg.returnBoxReturned === false && (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                              Sem caixa original
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] tabular-nums text-slate-600">
                          Entregue em {formatDateTimeBR(retAsg.deliveredAt)} • Devolvido em{' '}
                          {formatDateTimeBR(retAsg.returnedAt)}
                        </p>
                        {retAsg.returnNotes && (
                          <p className="text-[11px] text-slate-700">
                            <strong>Obs. devolução:</strong> {retAsg.returnNotes}
                          </p>
                        )}
                        {hasReturnSignature && (
                          <div className="flex items-center gap-2.5 pt-1">
                            {returnSigUrl ? (
                              <img
                                src={returnSigUrl}
                                alt={`Assinatura na devolução de ${retAsg.borrowerName}`}
                                className="h-10 w-24 rounded-lg border border-slate-200 bg-white object-contain"
                              />
                            ) : null}
                            <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-900">
                              Assinatura na devolução registrada
                              {retAsg.returnSignatureTimestamp
                                ? ` (${formatDateTimeBR(retAsg.returnSignatureTimestamp)})`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {retAsg.mode === 'fixed' && onExportDeliveryContract && (
                          <button
                            type="button"
                            disabled={busyPdf}
                            onClick={() =>
                              void handleExportPdf(() => onExportDeliveryContract(retAsg))
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-bold text-anglo-navy transition-colors duration-150 hover:bg-blue-100 disabled:opacity-50"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            {busyPdf ? 'Gerando PDF…' : 'Termo Entrega (PDF)'}
                          </button>
                        )}
                        {retAsg.mode === 'fixed' && onExportReturnContract && (
                          <button
                            type="button"
                            disabled={busyPdf}
                            onClick={() =>
                              void handleExportPdf(() => onExportReturnContract(retAsg))
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-bold text-anglo-navy transition-colors duration-150 hover:bg-blue-100 disabled:opacity-50"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            {busyPdf ? 'Gerando PDF…' : 'Termo Devolução (PDF)'}
                          </button>
                        )}
                        {isAnonymized ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                            Anonimizado (LGPD)
                          </span>
                        ) : (
                          canDelete &&
                          onAnonymizeAssignment && (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => {
                                setConfirmDialog({
                                  title: 'Anonimizar dados (LGPD)',
                                  description: `Anonimizar dados pessoais de ${retAsg.borrowerName} neste vínculo devolvido?`,
                                  consequence:
                                    'Nome, RA, foto e assinatura serão removidos permanentemente em conformidade com a LGPD. Esta ação não pode ser desfeita.',
                                  confirmLabel: 'Confirmar anonimização',
                                  tone: 'warning',
                                  onConfirm: () => runBusy(() => onAnonymizeAssignment(retAsg.id)),
                                });
                              }}
                              className="inline-flex min-h-[44px] items-center rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-950 transition-colors duration-150 hover:bg-amber-100 disabled:opacity-50"
                            >
                              Anonimizar (LGPD)
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Histórico */}
          <div>
            <h3 className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <History className="h-4 w-4 text-anglo-primary dark:text-blue-400" aria-hidden="true" />
              Histórico de Movimentações
            </h3>
            {itemHistory.length === 0 ? (
              <p className="rounded-xl border border-slate-200 py-4 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                Nenhuma movimentação registrada ainda.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {itemHistory.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-medium text-slate-800 dark:text-slate-200">{h.details}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Operador: {h.operator}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {formatDateTimeBR(h.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
    </>
  );
};
