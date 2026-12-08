import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileText,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  FIXED_CONTRACT_VERSION,
  FIXED_DELIVERY_CONTRACT,
} from '../features/deliveries/contractTemplates';
import {
  isValidEquipmentCode,
  MAX_EQUIPMENT_CODE_LENGTH,
  normalizeEquipmentCode,
} from '../shared/schemas/inventory';
import { DeliveryPayload } from '../store/useAppStore';
import {
  Assignment,
  AssignmentMode,
  Equipment,
  LoanReason,
  ProfileType,
} from '../types';
import {
  compareEquipmentCodes,
  extractEquipmentCode,
  formatDateTimeBR,
  getIncompleteTags,
  getProfileLabel,
  getReasonLabel,
  getStatusBadgeClasses,
  getStatusLabel,
  parseScannedCode,
} from '../utils/formatters';
import { IncompleteTags } from './IncompleteTags';
import { PhotoCapture } from './PhotoCapture';
import { QrScannerModal } from './QrScannerModal';
import { SignaturePad } from './SignaturePad';

interface DeliveryFormViewProps {
  mode: AssignmentMode;
  initialFormOpen?: boolean;
  prefillEquipmentCode?: string;
  equipments: Equipment[];
  assignments: Assignment[];
  canDelete?: boolean;
  onDeliver: (
    payload: DeliveryPayload
  ) =>
    | Promise<{ ok: boolean; error?: string; queued?: boolean }>
    | { ok: boolean; error?: string; queued?: boolean };
  onReturnEquipment: (equipmentId: string, restoreFixed: boolean) => Promise<void> | void;
  onOpenEquipment: (eq: Equipment) => void;
  onEditAssignment: (asg: Assignment) => void;
  onDeleteAssignmentPrompt: (asg: Assignment) => void;
  onRequestFixedReturn?: (asg: Assignment) => void;
  onExportDeliveryContract?: (asg: Assignment) => Promise<void> | void;
}

type ScannerTarget = 'chrome' | 'charger' | 'linkedFixed' | null;

export const DeliveryFormView: React.FC<DeliveryFormViewProps> = ({
  mode,
  initialFormOpen = false,
  prefillEquipmentCode = '',
  equipments,
  assignments,
  canDelete = false,
  onDeliver,
  onReturnEquipment,
  onOpenEquipment,
  onEditAssignment,
  onDeleteAssignmentPrompt,
  onRequestFixedReturn,
  onExportDeliveryContract,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(initialFormOpen || Boolean(prefillEquipmentCode));
  const formHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const borrowerInputRef = useRef<HTMLInputElement | null>(null);
  const contractCheckboxRef = useRef<HTMLInputElement | null>(null);
  const shouldFocusFormRef = useRef(false);

  const [equipmentCode, setEquipmentCode] = useState(prefillEquipmentCode);
  const [chargerCode, setChargerCode] = useState(() => {
    if (!prefillEquipmentCode || mode !== 'fixed') return '';
    const matchingCharger = equipments.find(
      (e) =>
        e.type === 'charger' &&
        e.status === 'available' &&
        e.code.toLowerCase() === prefillEquipmentCode.trim().toLowerCase()
    );
    return matchingCharger?.code ?? '';
  });
  const [borrowerName, setBorrowerName] = useState('');
  const [ra, setRa] = useState('');
  const [classOrSector, setClassOrSector] = useState('');
  const [profile, setProfile] = useState<ProfileType>('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState<LoanReason>(
    mode === 'fixed' ? 'fixed_kit' : 'class_single'
  );
  const [linkedFixedCode, setLinkedFixedCode] = useState('');
  const [selectedFixedOwnerId, setSelectedFixedOwnerId] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [deliveryContractAccepted, setDeliveryContractAccepted] = useState(false);
  const [showFullContract, setShowFullContract] = useState(false);
  const [contractError, setContractError] = useState<string | null>(null);

  const [scannerTarget, setScannerTarget] = useState<ScannerTarget>(null);
  const [submitting, setSubmitting] = useState(false);
  const [returningId, setReturningId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);

  useEffect(() => {
    if (prefillEquipmentCode && isFormOpen) {
      borrowerInputRef.current?.focus();
    }
  }, [prefillEquipmentCode, isFormOpen]);

  useEffect(() => {
    if (isFormOpen && shouldFocusFormRef.current) {
      shouldFocusFormRef.current = false;
      formHeadingRef.current?.focus();
    }
  }, [isFormOpen]);

  const handleToggleForm = () => {
    setIsFormOpen((prev) => {
      const next = !prev;
      if (next) {
        shouldFocusFormRef.current = true;
      }
      return next;
    });
  };

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const assignmentById = useMemo(
    () => new Map(assignments.map((item) => [item.id, item])),
    [assignments]
  );

  const fixedOwners = useMemo(() => {
    return assignments.filter((a) => {
      if (!a.active || a.mode !== 'fixed') return false;
      const eq = equipmentById.get(a.equipmentId);
      return eq?.status === 'fixed_in_use';
    });
  }, [assignments, equipmentById]);

  const chromeConflict = useMemo(() => {
    const code = normalizeEquipmentCode(equipmentCode);
    if (!isValidEquipmentCode(code)) return null;
    const eq = equipments.find((e) => e.type === 'chromebook' && e.code === code);
    if (!eq || eq.status === 'available') return null;
    const holder = eq.currentAssignmentId ? assignmentById.get(eq.currentAssignmentId) : undefined;
    return { eq, holder };
  }, [equipmentCode, equipments, assignmentById]);

  const chargerConflict = useMemo(() => {
    const code = normalizeEquipmentCode(chargerCode);
    if (!isValidEquipmentCode(code)) return null;
    const eq = equipments.find((e) => e.type === 'charger' && e.code === code);
    if (!eq || eq.status === 'available') return null;
    const holder = eq.currentAssignmentId ? assignmentById.get(eq.currentAssignmentId) : undefined;
    return { eq, holder };
  }, [chargerCode, equipments, assignmentById]);

  const handleSelectFixedOwner = (assignmentId: string) => {
    setSelectedFixedOwnerId(assignmentId);
    const found = fixedOwners.find((a) => a.id === assignmentId);
    if (!found) return;
    setBorrowerName(found.borrowerName);
    setRa(found.ra);
    setClassOrSector(found.classOrSector);
    setProfile(found.profile);
    setLinkedFixedCode(extractEquipmentCode(found.equipmentId));
  };

  const handleQrDetected = (raw: string) => {
    const parsed = parseScannedCode(raw);
    if (!parsed.valid) return;
    const val = parsed.code;
    if (scannerTarget === 'chrome') {
      setEquipmentCode(val);
    } else if (scannerTarget === 'charger') {
      setChargerCode(val);
    } else if (scannerTarget === 'linkedFixed') {
      setLinkedFixedCode(val);
      const fxEq = equipments.find((e) => e.type === 'chromebook' && e.code === val);
      const ownerAsg = fxEq?.currentAssignmentId
        ? assignmentById.get(fxEq.currentAssignmentId)
        : undefined;
      if (ownerAsg) {
        setSelectedFixedOwnerId(ownerAsg.id);
        setBorrowerName(ownerAsg.borrowerName);
        setRa(ownerAsg.ra);
        setClassOrSector(ownerAsg.classOrSector);
        setProfile(ownerAsg.profile);
      }
    }
    setScannerTarget(null);
  };

  const resetForm = () => {
    setEquipmentCode('');
    setChargerCode('');
    setBorrowerName('');
    setRa('');
    setClassOrSector('');
    setProfile('');
    setNotes('');
    setLinkedFixedCode('');
    setSelectedFixedOwnerId('');
    setPhotoDataUrl(null);
    setSignatureDataUrl(null);
    setDeliveryContractAccepted(false);
    setShowFullContract(false);
    setContractError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (mode === 'fixed' && !deliveryContractAccepted) {
      setContractError('Confirme a ciência do Termo de Entrega para registrar o Kit Fixo.');
      contractCheckboxRef.current?.focus();
      contractCheckboxRef.current?.scrollIntoView?.({
        behavior: 'smooth',
        block: 'center',
      });
      return;
    }
    setContractError(null);
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await onDeliver({
        mode,
        equipmentCode,
        chargerCode,
        borrowerName,
        ra,
        classOrSector,
        profile,
        photoDataUrl,
        signatureDataUrl,
        notes,
        reason: mode === 'fixed' ? 'fixed_kit' : reason,
        linkedFixedCode:
          mode === 'reserve' && reason === 'fixed_broken' ? linkedFixedCode : undefined,
        deliveryContractAccepted: mode === 'fixed' ? deliveryContractAccepted : false,
        deliveryContractVersion: mode === 'fixed' ? FIXED_CONTRACT_VERSION : '',
      });

      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error ?? 'Erro ao salvar entrega.' });
      } else {
        const displayCode = normalizeEquipmentCode(equipmentCode) || equipmentCode.trim();
        const displayFixedCode =
          normalizeEquipmentCode(linkedFixedCode) || linkedFixedCode.trim();
        setFeedback({
          type: 'success',
          text: res.queued
            ? 'Sem conexão: entrega salva na fila offline.'
            : mode === 'fixed'
              ? `Kit Fixo ${displayCode} entregue para ${borrowerName.trim()}.`
              : reason === 'fixed_broken'
                ? `Reserva ${displayCode} entregue para ${borrowerName.trim()} e Fixo ${displayFixedCode} enviado para manutenção.`
                : `Reserva ${displayCode} entregue para ${borrowerName.trim()}.`,
        });
        resetForm();
        setIsFormOpen(false);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Erro inesperado ao salvar entrega.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnClick = async (equipmentId: string, restoreFixed: boolean) => {
    if (returningId) return;
    setReturningId(equipmentId);
    try {
      await onReturnEquipment(equipmentId, restoreFixed);
    } finally {
      setReturningId(null);
    }
  };

  const handleExportDeliveryClick = async (asg: Assignment) => {
    if (!onExportDeliveryContract || exportingPdfId) return;
    setExportingPdfId(asg.id);
    try {
      await onExportDeliveryContract(asg);
    } finally {
      setExportingPdfId(null);
    }
  };

  const activeList = useMemo(() => {
    return assignments
      .filter((a) => a.active && a.mode === mode)
      .filter((a) => {
        if (onlyIncomplete && getIncompleteTags(a).length === 0) return false;
        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        const eq = equipmentById.get(a.equipmentId);
        return (
          a.borrowerName.toLowerCase().includes(q) ||
          a.ra.toLowerCase().includes(q) ||
          a.classOrSector.toLowerCase().includes(q) ||
          a.equipmentId.toLowerCase().includes(q) ||
          (eq?.code.toLowerCase().includes(q) ?? false) ||
          (a.chargerId ?? '').toLowerCase().includes(q)
        );
      });
  }, [assignments, equipmentById, mode, onlyIncomplete, searchTerm]);

  const availableChromesHint = useMemo(
    () =>
      equipments
        .filter((e) => e.type === 'chromebook' && e.status === 'available')
        .sort((a, b) => compareEquipmentCodes(a.code, b.code))
        .slice(0, 8),
    [equipments]
  );

  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-slate-50">
            {mode === 'fixed' ? 'Kits fixos' : 'Reservas'}
          </h1>
          <p className="mt-0.5 text-sm tabular-nums text-slate-600 dark:text-slate-400">
            {activeList.length} {mode === 'fixed' ? 'em uso anual' : 'empréstimo(s) ativo(s)'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleForm}
          aria-expanded={isFormOpen}
          aria-controls="delivery-form-panel"
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors duration-150 active:scale-[0.98] ${
            isFormOpen
              ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
              : 'bg-anglo-navy text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)] hover:bg-anglo-blue dark:bg-blue-600 dark:hover:bg-blue-500'
          }`}
        >
          {isFormOpen ? (
            <>
              <X className="h-4 w-4" aria-hidden="true" />
              Fechar formulário
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {mode === 'fixed' ? 'Nova entrega' : 'Novo empréstimo'}
            </>
          )}
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400"
              aria-hidden="true"
            />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Formulário sob demanda */}
      {isFormOpen && (
        <section
          id="delivery-form-panel"
          aria-labelledby="delivery-form-heading"
          className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 sm:p-6"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800">
            <h2
              id="delivery-form-heading"
              ref={formHeadingRef}
              tabIndex={-1}
              className="text-base font-semibold text-slate-950 focus:outline-none dark:text-slate-50"
            >
              {mode === 'fixed' ? 'Entregar kit fixo' : 'Emprestar reserva'}
            </h2>

            {availableChromesHint.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Disponíveis:</span>
                {availableChromesHint.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setEquipmentCode(c.code)}
                    className="inline-flex min-h-[34px] items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-medium text-slate-800 hover:border-anglo-primary hover:bg-white hover:text-anglo-navy dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:text-white"
                  >
                    {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {mode === 'reserve' && (
              <div className="space-y-3">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Motivo
                </span>
                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                  role="group"
                  aria-label="Motivo do empréstimo reserva"
                >
                  {(
                    [
                      ['fixed_broken', 'Fixo em manutenção'],
                      ['forgot_home', 'Esqueceu em casa'],
                      ['class_single', 'Uso em aula'],
                    ] as Array<[LoanReason, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={reason === val}
                      onClick={() => setReason(val)}
                      className={`min-h-[44px] rounded-lg border px-3.5 text-left text-xs font-medium transition-colors duration-150 ${
                        reason === val
                          ? 'border-anglo-navy bg-anglo-navy text-white dark:border-blue-600 dark:bg-blue-600'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {reason === 'fixed_broken' && (
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/30 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="delivery-fixed-owner"
                        className="mb-1 block text-xs font-medium text-slate-800 dark:text-slate-200"
                      >
                        Titular com kit fixo
                      </label>
                      <select
                        id="delivery-fixed-owner"
                        name="selectedFixedOwnerId"
                        aria-label="Selecionar titular com kit fixo"
                        value={selectedFixedOwnerId}
                        onChange={(e) => handleSelectFixedOwner(e.target.value)}
                        className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      >
                        <option value="">Selecionar…</option>
                        {fixedOwners.map((owner) => (
                          <option key={owner.id} value={owner.id}>
                            {extractEquipmentCode(owner.equipmentId)} — {owner.borrowerName}{' '}
                            {owner.classOrSector ? `(${owner.classOrSector})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="delivery-linked-fixed-code"
                        className="mb-1 block text-xs font-medium text-slate-800 dark:text-slate-200"
                      >
                        Código do fixo com defeito *
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="delivery-linked-fixed-code"
                          name="linkedFixedCode"
                          type="text"
                          spellCheck={false}
                          maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                          value={linkedFixedCode}
                          onChange={(e) => setLinkedFixedCode(e.target.value)}
                          placeholder="Código do fixo"
                          className="min-h-[44px] min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          onClick={() => setScannerTarget('linkedFixed')}
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          title="Ler QR do Chromebook fixo"
                        >
                          <QrCode className="h-4 w-4" aria-hidden="true" />
                          QR
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="delivery-equipment-code"
                  className="mb-1.5 block text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  Código do Chromebook *
                </label>
                <div className="flex gap-2">
                  <input
                    id="delivery-equipment-code"
                    name="equipmentCode"
                    type="text"
                    required
                    spellCheck={false}
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={equipmentCode}
                    onChange={(e) => setEquipmentCode(e.target.value)}
                    placeholder="Ex.: 010"
                    className="min-h-[44px] min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('chrome')}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    QR
                  </button>
                </div>
                {chromeConflict && (
                  <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
                    Alerta: Chromebook {chromeConflict.eq.code} já está{' '}
                    {getStatusLabel(chromeConflict.eq.status)}
                    {chromeConflict.holder ? ` com ${chromeConflict.holder.borrowerName}` : ''}.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="delivery-charger-code"
                  className="mb-1.5 block text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  Carregador <span className="text-slate-400 dark:text-slate-500">(opcional)</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="delivery-charger-code"
                    name="chargerCode"
                    type="text"
                    spellCheck={false}
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={chargerCode}
                    onChange={(e) => setChargerCode(e.target.value)}
                    placeholder="Ex.: 010"
                    className="min-h-[44px] min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('charger')}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    aria-label="Ler QR do carregador"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {chargerConflict && (
                  <p className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">
                    Carregador {chargerConflict.eq.code} já está em uso
                    {chargerConflict.holder ? ` (${chargerConflict.holder.borrowerName})` : ''}.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="delivery-borrower-name"
                  className="mb-1.5 block text-xs font-medium text-slate-800 dark:text-slate-200"
                >
                  Nome da pessoa *
                </label>
                <input
                  ref={borrowerInputRef}
                  id="delivery-borrower-name"
                  name="borrowerName"
                  type="text"
                  required
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  placeholder="Nome completo"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="delivery-profile"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Perfil
                </label>
                <select
                  id="delivery-profile"
                  name="profile"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value as ProfileType)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="">Informar depois</option>
                  <option value="student">Aluno</option>
                  <option value="staff">Funcionário ou professor</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="delivery-ra"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  RA
                </label>
                <input
                  id="delivery-ra"
                  name="ra"
                  type="text"
                  spellCheck={false}
                  value={ra}
                  onChange={(e) => setRa(e.target.value)}
                  placeholder="Ex.: 20260142"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <div>
                <label
                  htmlFor="delivery-class-sector"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Turma ou setor
                </label>
                <input
                  id="delivery-class-sector"
                  name="classOrSector"
                  type="text"
                  value={classOrSector}
                  onChange={(e) => setClassOrSector(e.target.value)}
                  placeholder="Ex.: 9º Ano B"
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="delivery-notes"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Observações
              </label>
              <textarea
                id="delivery-notes"
                name="notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Avarias prévias, capa protetora ou detalhes da entrega"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <PhotoCapture value={photoDataUrl} onChange={setPhotoDataUrl} />
              <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />
            </div>

            {mode === 'fixed' && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {FIXED_DELIVERY_CONTRACT.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Versão {FIXED_CONTRACT_VERSION}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showFullContract}
                    aria-controls="delivery-full-contract-clauses"
                    onClick={() => setShowFullContract((prev) => !prev)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {showFullContract
                      ? 'Ocultar cláusulas completas (1 a 7)'
                      : 'Ver texto completo das cláusulas (1 a 7)'}
                  </button>
                </div>

                <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {FIXED_DELIVERY_CONTRACT.clauses.map((clause, index) => (
                    <li key={index}>{clause}</li>
                  ))}
                </ol>

                {showFullContract && (
                  <div
                    id="delivery-full-contract-clauses"
                    tabIndex={0}
                    role="region"
                    aria-label="Texto completo das cláusulas do Termo de Comodato"
                    className="max-h-64 space-y-2.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {FIXED_DELIVERY_CONTRACT.subtitle}
                    </p>
                    {FIXED_DELIVERY_CONTRACT.preamble.map((paragraph, idx) => (
                      <p key={idx}>{paragraph}</p>
                    ))}
                    {FIXED_DELIVERY_CONTRACT.sections.map((section) => (
                      <div key={section.heading} className="space-y-1">
                        <h4 className="font-semibold text-slate-900 dark:text-slate-100">
                          {section.heading}
                        </h4>
                        {section.items.map((item, idx) => (
                          <p key={idx}>{item}</p>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                <label
                  htmlFor="delivery-contract-accepted"
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <input
                    ref={contractCheckboxRef}
                    id="delivery-contract-accepted"
                    type="checkbox"
                    checked={deliveryContractAccepted}
                    onChange={(e) => {
                      setDeliveryContractAccepted(e.target.checked);
                      if (e.target.checked) setContractError(null);
                    }}
                    className="h-4 w-4 shrink-0 rounded border-slate-400 text-anglo-navy"
                  />
                  <span>
                    Li e concordo com o Termo de Comodato do Chromebook Fixo (Cláusulas 1 a 7).
                  </span>
                </label>

                {contractError && (
                  <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-400">
                    {contractError}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || Boolean(chromeConflict) || Boolean(chargerConflict)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-anglo-navy px-5 text-sm font-medium text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                {submitting
                  ? 'Salvando…'
                  : mode === 'fixed'
                    ? 'Registrar entrega'
                    : 'Registrar empréstimo'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Barra de busca e filtro */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
            aria-hidden="true"
          />
          <input
            id="delivery-search-active"
            name="searchTerm"
            type="text"
            aria-label="Buscar nome, RA, turma ou código"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar nome, RA, turma ou código…"
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Limpar busca"
              className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          aria-pressed={onlyIncomplete}
          onClick={() => setOnlyIncomplete((v) => !v)}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-lg border px-3.5 text-xs font-medium transition-colors duration-150 ${
            onlyIncomplete
              ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          Só cadastros pendentes
        </button>
      </div>

      {/* Lista em linhas */}
      {activeList.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white py-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <p>Nenhum registro encontrado.</p>
          {(searchTerm.trim() || onlyIncomplete) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setOnlyIncomplete(false);
              }}
              className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          {activeList.map((asg) => {
            const eq = equipmentById.get(asg.equipmentId);
            const linkedFixedEq = asg.linkedFixedEquipmentId
              ? equipmentById.get(asg.linkedFixedEquipmentId)
              : undefined;
            const linkedReserveEq = eq?.linkedReserveEquipmentId
              ? equipmentById.get(eq.linkedReserveEquipmentId)
              : undefined;
            const tags = getIncompleteTags(asg);

            return (
              <div
                key={asg.id}
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-slate-50/70 dark:hover:bg-slate-800/60 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="inline-flex min-h-[32px] items-center rounded-md bg-slate-100 px-2 font-mono text-xs font-semibold text-anglo-navy hover:bg-slate-200 dark:bg-slate-800 dark:text-blue-300 dark:hover:bg-slate-700"
                    >
                      {extractEquipmentCode(asg.equipmentId)}
                    </button>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {asg.borrowerName}
                    </h3>
                    {asg.chargerId && (
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        Carregador {extractEquipmentCode(asg.chargerId)}
                      </span>
                    )}
                    {eq && (
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${getStatusBadgeClasses(
                          eq.status
                        )}`}
                      >
                        {getStatusLabel(eq.status)}
                      </span>
                    )}
                    {mode === 'reserve' && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {getReasonLabel(asg.reason)}
                      </span>
                    )}
                  </div>

                  <p className="text-xs tabular-nums text-slate-600 dark:text-slate-400">
                    {getProfileLabel(asg.profile)}
                    {asg.ra ? `, RA ${asg.ra}` : ''}
                    {asg.classOrSector ? `, ${asg.classOrSector}` : ''} —{' '}
                    {formatDateTimeBR(asg.deliveredAt)}
                  </p>

                  {linkedFixedEq && (
                    <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                      Substituindo fixo {linkedFixedEq.code} (em manutenção)
                    </p>
                  )}
                  {linkedReserveEq && (
                    <p className="text-xs font-medium text-amber-800 dark:text-amber-400">
                      Usando reserva {linkedReserveEq.code} durante manutenção
                    </p>
                  )}

                  {tags.length > 0 && <IncompleteTags tags={tags} />}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 lg:shrink-0">
                  {mode === 'fixed' && onExportDeliveryContract && (
                    <button
                      type="button"
                      disabled={exportingPdfId === asg.id}
                      onClick={() => void handleExportDeliveryClick(asg)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {exportingPdfId === asg.id ? 'Gerando…' : 'Termo PDF'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onEditAssignment(asg)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Editar
                  </button>

                  {mode === 'reserve' && linkedFixedEq ? (
                    <button
                      type="button"
                      disabled={returningId !== null}
                      onClick={() => void handleReturnClick(asg.equipmentId, true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-anglo-navy px-3 text-xs font-medium text-white hover:bg-anglo-blue disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Restaurar fixo
                    </button>
                  ) : linkedReserveEq ? (
                    <button
                      type="button"
                      disabled={returningId !== null}
                      onClick={() => void handleReturnClick(linkedReserveEq.id, true)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-anglo-navy px-3 text-xs font-medium text-white hover:bg-anglo-blue disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Restaurar fixo
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={returningId !== null}
                      onClick={() => {
                        if (mode === 'fixed' && onRequestFixedReturn) {
                          onRequestFixedReturn(asg);
                        } else {
                          void handleReturnClick(asg.equipmentId, false);
                        }
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-medium text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Devolver
                    </button>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`Excluir registro de ${asg.borrowerName}`}
                      onClick={() => onDeleteAssignmentPrompt(asg)}
                      className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <QrScannerModal
        open={scannerTarget !== null}
        title={
          scannerTarget === 'charger'
            ? 'Ler QR do carregador'
            : scannerTarget === 'linkedFixed'
              ? 'Ler QR do Chromebook fixo'
              : 'Ler QR do Chromebook'
        }
        onClose={() => setScannerTarget(null)}
        onDetected={handleQrDetected}
      />
    </div>
  );
};
