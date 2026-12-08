import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  History,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { getReturnConditionLabel } from '../features/deliveries/contractTemplates';
import {
  fetchSignedImageAsDataUrl,
  getSignedCustodyMediaUrl,
} from '../features/deliveries/custodyMediaService';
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
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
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

  const activeAssignment = equipment
    ? equipment.currentAssignmentId
      ? assignments.find((a) => a.id === equipment.currentAssignmentId) ?? null
      : equipment.fixedOwnerAssignmentId
        ? assignments.find((a) => a.id === equipment.fixedOwnerAssignmentId) ?? null
        : null
    : null;

  const activeAssignmentId = activeAssignment?.id ?? null;
  const activePhotoPath = activeAssignment?.photoPath ?? null;
  const activeSignaturePath = activeAssignment?.signaturePath ?? null;
  const hasInlinePhoto = Boolean(activeAssignment?.photoDataUrl);
  const hasInlineSignature = Boolean(activeAssignment?.signatureDataUrl);

  const client = getSupabaseClient();
  const needsPhoto = Boolean(
    client && activeAssignmentId && activePhotoPath && !hasInlinePhoto
  );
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

  useEffect(() => {
    if (!equipmentId) return;
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      prev?.focus();
    };
  }, [equipmentId]);

  useEffect(() => {
    if (!equipment || hasChildModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [equipment, hasChildModalOpen]);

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
  const displayPhotoUrl =
    activeAssignment?.photoDataUrl ?? currentMedia?.photoUrl ?? null;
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
    ? equipments.find((e) => e.id === equipment.linkedReserveEquipmentId)
    : undefined;

  const linkedFixedEq = activeAssignment?.linkedFixedEquipmentId
    ? equipments.find((e) => e.id === activeAssignment.linkedFixedEquipmentId)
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-3 sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="equipment-detail-modal-title"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        {/* Cabeçalho */}
        <div className="flex shrink-0 items-center justify-between bg-anglo-navy px-5 py-4 text-white">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-xl bg-white/15 px-3 py-1 font-mono text-base font-extrabold">
              {equipment.code}
            </span>
            <div>
              <h3 id="equipment-detail-modal-title" className="text-base font-extrabold">
                {getEquipmentLabel(equipment)}
              </h3>
              <p className="text-xs text-blue-100">
                {equipment.model} • Série: {equipment.serialNumber}
                {equipment.wmac ? ` • WMAC: ${equipment.wmac}` : ''}
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            aria-label="Fechar ficha do equipamento"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
          {/* Status + Botões de Ação */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-extrabold ${getStatusBadgeClasses(
                  equipment.status
                )}`}
              >
                {getStatusLabel(equipment.status)}
              </span>
              <span className="text-xs text-slate-600">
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
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Editar
                  </button>

                  <button
                    type="button"
                    disabled={busyPdf}
                    onClick={handleIndividualPdf}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-anglo-navy hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {busyPdf ? 'Gerando PDF...' : 'PDF Individual (1 pág.)'}
                  </button>

                  {activeAssignment.mode === 'fixed' && onExportDeliveryContract && (
                    <button
                      type="button"
                      disabled={busyPdf}
                      onClick={() =>
                        void handleExportPdf(() =>
                          onExportDeliveryContract(activeAssignment)
                        )
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-anglo-navy hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {busyPdf ? 'Gerando PDF...' : 'Termo Entrega (PDF)'}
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
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                        if (
                          activeAssignment?.mode === 'fixed' &&
                          onRequestFixedReturn
                        ) {
                          onRequestFixedReturn(activeAssignment);
                        } else {
                          void runBusy(() => onReturn(equipment.id, false), true);
                        }
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                  onClick={() =>
                    void runBusy(() => onFinishMaintenance(equipment.id, true), true)
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                    const warn =
                      equipment.status !== 'available'
                        ? '\n\nAtenção: este item possui um vínculo/status ativo que também será encerrado (o carregador vinculado será liberado).'
                        : '';
                    if (
                      window.confirm(
                        `Excluir ${getEquipmentLabel(equipment)} do inventário?${warn}`
                      )
                    ) {
                      void runBusy(() => onDeleteEquipment(equipment.id), true);
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
                placeholder="Descreva o defeito (ex: tecla solta, tela, bateria)..."
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              />
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  setMaintPromptForEquipmentId(null);
                  setMaintNote('');
                }}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-red px-4 py-2 text-xs font-bold text-white hover:bg-anglo-redHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
              <h4 className="text-sm font-extrabold text-anglo-navy">
                Editar Dados do Equipamento
              </h4>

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
                    className="mb-1 block text-xs font-bold text-slate-700"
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                </div>

                {equipment.type === 'chromebook' && (
                  <div>
                    <label
                      htmlFor="edit-eq-wmac"
                      className="mb-1 block text-xs font-bold text-slate-700"
                    >
                      Endereço MAC (WMAC) (opcional)
                    </label>
                    <input
                      id="edit-eq-wmac"
                      type="text"
                      maxLength={40}
                      value={editWmac}
                      onChange={(e) => setEditWmac(e.target.value)}
                      placeholder="Ex.: AA:BB:CC:DD:EE:FF"
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                    />
                  </div>
                )}

                <div className={equipment.type === 'chromebook' ? 'sm:col-span-2' : ''}>
                  <label
                    htmlFor="edit-eq-notes"
                    className="mb-1 block text-xs font-bold text-slate-700"
                  >
                    Observações do equipamento (opcional)
                  </label>
                  <input
                    id="edit-eq-notes"
                    type="text"
                    maxLength={500}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Anotações gerais sobre o equipamento..."
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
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
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEquipment}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-anglo-navy px-4 py-2 text-xs font-bold text-white hover:bg-anglo-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                >
                  {savingEquipment ? 'Salvando...' : 'Salvar Dados'}
                </button>
              </div>
            </form>
          )}

          {/* Dados do Responsável */}
          <div className="space-y-4">
              {activeAssignment ? (
                <div className="rounded-2xl border border-slate-200 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-extrabold text-anglo-navy">
                        Responsável Atual / Vínculo
                      </h4>
                      <IncompleteTags tags={tags} />
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Excluir apenas o registro/empréstimo de ${activeAssignment.borrowerName}?\nO equipamento ficará Disponível no inventário.`
                            )
                          ) {
                            void runBusy(() => onDeleteAssignment(activeAssignment.id));
                          }
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Excluir registro
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                    <div>
                      <span className="text-slate-600">Nome</span>
                      <p className="font-bold text-slate-900">
                        {activeAssignment.borrowerName}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-600">Perfil</span>
                      <p className="font-semibold text-slate-800">
                        {getProfileLabel(activeAssignment.profile)}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-600">RA</span>
                      <p className="font-semibold text-slate-800">
                        {activeAssignment.ra || 'Não informado'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-600">Turma / Setor</span>
                      <p className="font-semibold text-slate-800">
                        {activeAssignment.classOrSector || 'Não informado'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-600">Carregador Vinculado</span>
                      <p className="font-mono font-bold text-anglo-navy">
                        {activeAssignment.chargerId
                          ? `Carregador ${extractEquipmentCode(activeAssignment.chargerId)}`
                          : 'Nenhum'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-600">Data / Hora da Entrega</span>
                      <p className="font-semibold text-slate-800">
                        {formatDateTimeBR(activeAssignment.deliveredAt)}
                      </p>
                    </div>
                  </div>

                  {linkedReserveEq && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                      Equipamento ligado ao Reserva <strong>{linkedReserveEq.code}</strong>{' '}
                      atualmente com este titular.
                    </div>
                  )}

                  {linkedFixedEq && (
                    <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                      Substituindo o Kit Fixo <strong>{linkedFixedEq.code}</strong> (em manutenção).
                    </div>
                  )}

                  {activeAssignment.notes && (
                    <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                      <strong>Observações:</strong> {activeAssignment.notes}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                  Este equipamento está sem vínculo ativo no momento.
                  {equipment.notes ? (
                    <p className="mt-2 text-slate-700">
                      <strong>Obs.:</strong> {equipment.notes}
                    </p>
                  ) : null}
                </div>
              )}

              {/* Foto + Assinatura */}
              {activeAssignment && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 p-3">
                    <p className="mb-2 text-xs font-bold text-slate-700">
                      Foto Capturada na Entrega
                    </p>
                    {displayPhotoUrl ? (
                      <img
                        src={displayPhotoUrl}
                        alt="Foto da entrega"
                        className="h-36 w-full rounded-xl object-cover"
                      />
                    ) : isLoadingPhoto ? (
                      <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-700">
                        Carregando foto segura...
                      </div>
                    ) : currentMedia?.photoError ? (
                      <div className="flex h-36 items-center justify-center rounded-xl bg-amber-50 px-3 text-center text-xs text-amber-800">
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
                    <p className="mb-2 text-xs font-bold text-slate-700">
                      Assinatura Digital
                    </p>
                    {displaySignatureUrl ? (
                      <div>
                        <img
                          src={displaySignatureUrl}
                          alt="Assinatura digital"
                          className="h-28 w-full rounded-xl border border-slate-100 bg-white object-contain"
                        />
                        <p className="mt-1.5 text-[11px] text-slate-600">
                          Assinado em{' '}
                          {formatDateTimeBR(
                            activeAssignment.signatureTimestamp ??
                              activeAssignment.deliveredAt
                          )}
                        </p>
                      </div>
                    ) : isLoadingSignature ? (
                      <div className="flex h-36 items-center justify-center rounded-xl bg-slate-100 text-xs text-slate-700">
                        Carregando assinatura segura...
                      </div>
                    ) : currentMedia?.signatureError ? (
                      <div className="flex h-36 items-center justify-center rounded-xl bg-amber-50 px-3 text-center text-xs text-amber-800">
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
              <h4 className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-slate-900">
                <ShieldAlert className="h-4 w-4 text-anglo-navy" />
                Vínculos Encerrados (Devolvidos)
              </h4>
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
                          <p className="font-semibold text-slate-800">
                            {retAsg.borrowerName}
                            {retAsg.classOrSector ? ` (${retAsg.classOrSector})` : ''}
                          </p>
                          {retAsg.returnCondition && (
                            <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-anglo-navy">
                              {getReturnConditionLabel(retAsg.returnCondition)}
                            </span>
                          )}
                          {retAsg.mode === 'fixed' && retAsg.returnBoxReturned === true && (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              Caixa original devolvida
                            </span>
                          )}
                          {retAsg.mode === 'fixed' && retAsg.returnBoxReturned === false && (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                              Sem caixa original
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600">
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
                            <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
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
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-bold text-anglo-navy hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            {busyPdf ? 'Gerando PDF...' : 'Termo Entrega (PDF)'}
                          </button>
                        )}
                        {retAsg.mode === 'fixed' && onExportReturnContract && (
                          <button
                            type="button"
                            disabled={busyPdf}
                            onClick={() =>
                              void handleExportPdf(() => onExportReturnContract(retAsg))
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-bold text-anglo-navy hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            {busyPdf ? 'Gerando PDF...' : 'Termo Devolução (PDF)'}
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
                                if (
                                  window.confirm(
                                    `Anonimizar dados pessoais de ${retAsg.borrowerName} neste vínculo devolvido (LGPD)? Esta ação não pode ser desfeita.`
                                  )
                                ) {
                                  void runBusy(() => onAnonymizeAssignment(retAsg.id));
                                }
                              }}
                              className="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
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
            <h4 className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <History className="h-4 w-4 text-anglo-blue" />
              Histórico de Movimentações
            </h4>
            {itemHistory.length === 0 ? (
              <p className="rounded-xl border border-slate-200 py-4 text-center text-xs text-slate-600">
                Nenhuma movimentação registrada ainda.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
                {itemHistory.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-800">{h.details}</p>
                      <p className="text-[11px] text-slate-600">
                        Operador: {h.operator}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-600">
                        {formatDateTimeBR(h.timestamp)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
