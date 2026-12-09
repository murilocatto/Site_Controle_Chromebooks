import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Edit3,
  FileText,
  Plus,
  QrCode,
  RotateCcw,
  Search,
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
  onDeliver: (
    payload: DeliveryPayload
  ) =>
    | Promise<{ ok: boolean; error?: string }>
    | { ok: boolean; error?: string };
  onReturnEquipment: (equipmentId: string, restoreFixed: boolean) => Promise<void> | void;
  onOpenEquipment: (eq: Equipment) => void;
  onEditAssignment: (asg: Assignment) => void;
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
  onDeliver,
  onReturnEquipment,
  onOpenEquipment,
  onEditAssignment,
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

  const [showExtras, setShowExtras] = useState(false);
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
    setShowExtras(false);
    setReason(mode === 'fixed' ? 'fixed_kit' : 'class_single');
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
          text: mode === 'fixed'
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
        const q = searchTerm.trim().toLowerCase();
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

  const availableChromes = useMemo(
    () =>
      equipments
        .filter((e) => e.type === 'chromebook' && e.status === 'available')
        .sort((a, b) => compareEquipmentCodes(a.code, b.code)),
    [equipments]
  );

  return (
    <div className="space-y-6">
      {/* Cabeçalho da página */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-ink">
            {mode === 'fixed' ? 'Kits fixos' : 'Reservas'}
          </h1>
          <p className="mt-0.5 text-sm tabular-nums text-ink-2">
            {mode === 'fixed'
              ? `${activeList.length} ${activeList.length === 1 ? 'kit em uso' : 'kits em uso'}`
              : `${activeList.length} ${activeList.length === 1 ? 'empréstimo ativo' : 'empréstimos ativos'}`}
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleForm}
          aria-expanded={isFormOpen}
          aria-controls="delivery-form-panel"
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors duration-150 active:scale-[0.98] ${
            isFormOpen
              ? 'border border-line-strong bg-surface text-ink hover:bg-sunken'
              : 'bg-inverse text-on-inverse hover:bg-inverse/85'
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
              ? 'border-line bg-sunken text-ink-2'
              : 'border-signal/30 bg-signal/5 text-signal'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-ink-2"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-signal"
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
          className="rounded-xl border border-line bg-surface p-5 sm:p-6"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <h2
              id="delivery-form-heading"
              ref={formHeadingRef}
              tabIndex={-1}
              className="text-base font-semibold text-ink focus:outline-none"
            >
              {mode === 'fixed' ? 'Entregar kit fixo' : 'Emprestar reserva'}
            </h2>

          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="delivery-equipment-code"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Código do Chromebook *
                </label>
                <div className="flex gap-2">
                  <input
                    id="delivery-equipment-code"
                    list="delivery-available-codes"
                    aria-invalid={Boolean(chromeConflict)}
                    aria-describedby={chromeConflict ? 'delivery-code-warning' : undefined}
                    name="equipmentCode"
                    type="text"
                    required
                    spellCheck={false}
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={equipmentCode}
                    onChange={(e) => setEquipmentCode(e.target.value)}
                    placeholder="Ex.: 010"
                    className="min-h-[44px] min-w-0 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm font-semibold text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('chrome')}
                    aria-label="Ler QR do Chromebook"
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-sunken"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    QR
                  </button>
                </div>
                <datalist id="delivery-available-codes">
                  {availableChromes.map((item) => <option key={item.id} value={item.code} />)}
                </datalist>
                {chromeConflict && (
                  <p id="delivery-code-warning" className="mt-1.5 text-xs font-medium text-signal">
                    Alerta: Chromebook {chromeConflict.eq.code} já está{' '}
                    {getStatusLabel(chromeConflict.eq.status)}
                    {chromeConflict.holder ? ` com ${chromeConflict.holder.borrowerName}` : ''}.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="delivery-charger-code"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Carregador <span className="text-ink-3">(opcional)</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="delivery-charger-code"
                    aria-invalid={Boolean(chargerConflict)}
                    aria-describedby={chargerConflict ? 'delivery-charger-warning' : undefined}
                    name="chargerCode"
                    type="text"
                    spellCheck={false}
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={chargerCode}
                    onChange={(e) => setChargerCode(e.target.value)}
                    placeholder="Ex.: 010"
                    className="min-h-[44px] min-w-0 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('charger')}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-sunken"
                    aria-label="Ler QR do carregador"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {chargerConflict && (
                  <p id="delivery-charger-warning" className="mt-1.5 text-xs font-medium text-signal">
                    Carregador {chargerConflict.eq.code} já está em uso
                    {chargerConflict.holder ? ` (${chargerConflict.holder.borrowerName})` : ''}.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="delivery-borrower-name"
                  className="mb-1.5 block text-sm font-medium text-ink"
                >
                  Nome da pessoa *
                </label>
                <input
                  ref={borrowerInputRef}
                  id="delivery-borrower-name"
                  name="borrowerName"
                  minLength={2}
                  maxLength={120}
                  type="text"
                  required
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  placeholder="Nome completo"
                  className="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                />
              </div>
            </div>

            {mode === 'reserve' && (
              <div className="space-y-3">
                <span className="block text-sm font-medium text-ink-2">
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
                      className={`min-h-[44px] rounded-lg border px-3.5 text-left text-sm font-medium transition-colors duration-150 ${
                        reason === val
                          ? 'border-inverse bg-inverse text-on-inverse'
                          : 'border-line-strong bg-surface text-ink hover:bg-sunken'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {reason === 'fixed_broken' && (
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-sunken p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="delivery-fixed-owner"
                        className="mb-1 block text-sm font-medium text-ink"
                      >
                        Titular com kit fixo
                      </label>
                      <select
                        id="delivery-fixed-owner"
                        name="selectedFixedOwnerId"
                        aria-label="Selecionar titular com kit fixo"
                        value={selectedFixedOwnerId}
                        onChange={(e) => handleSelectFixedOwner(e.target.value)}
                        className="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 text-xs text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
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
                        className="mb-1 block text-sm font-medium text-ink"
                      >
                        Código do fixo com defeito *
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="delivery-linked-fixed-code"
                          required
                          name="linkedFixedCode"
                          type="text"
                          spellCheck={false}
                          maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                          value={linkedFixedCode}
                          onChange={(e) => setLinkedFixedCode(e.target.value)}
                          placeholder="Código do fixo"
                          className="min-h-[44px] min-w-0 w-full rounded-lg border border-line-strong bg-surface px-3 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                        />
                        <button
                          type="button"
                          onClick={() => setScannerTarget('linkedFixed')}
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-sunken"
                          aria-label="Ler QR do Chromebook fixo"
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
                  htmlFor="delivery-profile"
                  className="mb-1.5 block text-sm font-medium text-ink-2"
                >
                  Perfil
                </label>
                <select
                  id="delivery-profile"
                  name="profile"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value as ProfileType)}
                  className="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                >
                  <option value="">Informar depois</option>
                  <option value="student">Aluno</option>
                  <option value="teacher">Professor</option>
                  <option value="staff">Funcionário</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="delivery-ra"
                  className="mb-1.5 block text-sm font-medium text-ink-2"
                >
                  RA
                </label>
                <input
                  id="delivery-ra"
                  name="ra"
                  maxLength={40}
                  type="text"
                  spellCheck={false}
                  value={ra}
                  onChange={(e) => setRa(e.target.value)}
                  placeholder="Ex.: 20260142"
                  className="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                />
              </div>

              <div>
                <label
                  htmlFor="delivery-class-sector"
                  className="mb-1.5 block text-sm font-medium text-ink-2"
                >
                  Turma ou setor
                </label>
                <input
                  id="delivery-class-sector"
                  name="classOrSector"
                  maxLength={80}
                  type="text"
                  value={classOrSector}
                  onChange={(e) => setClassOrSector(e.target.value)}
                  placeholder="Ex.: 9º Ano B"
                  className="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                />
              </div>
            </div>

            <div className="border-y border-line">
              <button
                type="button"
                onClick={() => setShowExtras((open) => !open)}
                aria-expanded={showExtras}
                aria-controls="delivery-extra-fields"
                className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-sm font-medium text-ink"
              >
                Foto, assinatura e observações
                <ChevronDown className={`h-4 w-4 shrink-0 text-ink-3 transition-transform ${showExtras ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {showExtras && (
                <div id="delivery-extra-fields" className="space-y-4 pb-4">
                  <div>
                    <label
                      htmlFor="delivery-notes"
                      className="mb-1.5 block text-sm font-medium text-ink-2"
                    >
                      Observações
                    </label>
                    <textarea
                      id="delivery-notes"
                      name="notes"
                      maxLength={500}
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Avarias prévias, capa protetora ou detalhes da entrega"
                      className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <PhotoCapture value={photoDataUrl} onChange={setPhotoDataUrl} />
                    <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />
                  </div>
                  <p className="text-xs text-ink-2">
                    A foto registra o estado do equipamento. A assinatura comprova a entrega.
                  </p>
                </div>
              )}
            </div>

            {mode === 'fixed' && (
              <div className="space-y-3 rounded-xl border border-line bg-sunken p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      {FIXED_DELIVERY_CONTRACT.title}
                    </h3>
                    <p className="text-xs text-ink-3">
                      Versão {FIXED_CONTRACT_VERSION}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showFullContract}
                    aria-controls="delivery-full-contract-clauses"
                    onClick={() => setShowFullContract((prev) => !prev)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-sunken"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    {showFullContract
                      ? 'Ocultar cláusulas completas (1 a 7)'
                      : 'Ver texto completo das cláusulas (1 a 7)'}
                  </button>
                </div>

                <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-ink-2">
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
                    className="max-h-64 space-y-2.5 overflow-y-auto rounded-lg border border-line bg-surface p-3.5 text-xs leading-relaxed text-ink-2"
                  >
                    <p className="font-semibold text-ink">
                      {FIXED_DELIVERY_CONTRACT.subtitle}
                    </p>
                    {FIXED_DELIVERY_CONTRACT.preamble.map((paragraph, idx) => (
                      <p key={idx}>{paragraph}</p>
                    ))}
                    {FIXED_DELIVERY_CONTRACT.sections.map((section) => (
                      <div key={section.heading} className="space-y-1">
                        <h4 className="font-semibold text-ink">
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
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink"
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
                    className="h-4 w-4 shrink-0 rounded border-line-strong text-ink"
                  />
                  <span>
                    Li e concordo com o Termo de Comodato do Chromebook Fixo (Cláusulas 1 a 7).
                  </span>
                </label>

                {contractError && (
                  <p role="alert" className="text-xs font-medium text-signal">
                    {contractError}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-sunken"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || Boolean(chromeConflict) || Boolean(chargerConflict)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-inverse px-5 text-sm font-medium text-on-inverse transition-colors duration-150 hover:bg-inverse/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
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

      {!isFormOpen && (
        <section aria-label={mode === 'fixed' ? 'Kits em uso' : 'Empréstimos ativos'} className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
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
            className="min-h-[44px] w-full rounded-lg border border-line-strong bg-surface pl-9 pr-9 text-sm text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none focus:ring-2 focus:ring-[#005490]/20"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Limpar busca"
              className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-ink-3 hover:bg-line hover:text-ink"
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
              ? 'border-inverse bg-inverse text-on-inverse'
              : 'border-line-strong bg-surface text-ink hover:bg-sunken'
          }`}
        >
          Só cadastros pendentes
        </button>
      </div>

      {/* Lista em linhas */}
      {activeList.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface py-10 text-center text-sm text-ink-2">
          <p>{searchTerm.trim() || onlyIncomplete
            ? 'Nenhum registro corresponde aos filtros.'
            : mode === 'fixed' ? 'Nenhum kit fixo em uso.' : 'Nenhum empréstimo ativo.'}</p>
          {(searchTerm.trim() || onlyIncomplete) && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setOnlyIncomplete(false);
              }}
              className="mt-3 inline-flex min-h-[44px] items-center rounded-lg border border-line-strong bg-surface px-3.5 text-xs font-medium text-ink hover:bg-sunken"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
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
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-sunken lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => eq && onOpenEquipment(eq)}
                      className="inline-flex min-h-[44px] items-center rounded-md border border-line bg-sunken px-2 font-mono text-xs font-semibold text-ink hover:bg-line"
                    >
                      {extractEquipmentCode(asg.equipmentId)}
                    </button>
                    <h3 className="text-sm font-semibold text-ink">
                      {asg.borrowerName}
                    </h3>
                    {asg.chargerId && (
                      <span className="font-mono text-xs text-ink-2">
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
                      <span className="text-xs text-ink-2">
                        {getReasonLabel(asg.reason)}
                      </span>
                    )}
                  </div>

                  <p className="text-xs tabular-nums text-ink-2">
                    {getProfileLabel(asg.profile)}
                    {asg.ra ? `, RA ${asg.ra}` : ''}
                    {asg.classOrSector ? `, ${asg.classOrSector}` : ''} —{' '}
                    {formatDateTimeBR(asg.deliveredAt)}
                  </p>

                  {linkedFixedEq && (
                    <p className="text-xs font-medium text-signal">
                      Substituindo fixo {linkedFixedEq.code} (em manutenção)
                    </p>
                  )}
                  {linkedReserveEq && (
                    <p className="text-xs font-medium text-ink-2">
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
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-sunken disabled:opacity-50"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {exportingPdfId === asg.id ? 'Gerando…' : 'Termo PDF'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onEditAssignment(asg)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-sunken"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Editar
                  </button>

                  {mode === 'reserve' && linkedFixedEq ? (
                    <button
                      type="button"
                      disabled={returningId !== null}
                      onClick={() => void handleReturnClick(asg.equipmentId, true)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-inverse px-3 text-xs font-medium text-on-inverse hover:bg-inverse/85 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Restaurar fixo
                    </button>
                  ) : linkedReserveEq ? (
                    <button
                      type="button"
                      disabled={returningId !== null}
                      onClick={() => void handleReturnClick(linkedReserveEq.id, true)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-inverse px-3 text-xs font-medium text-on-inverse hover:bg-inverse/85 disabled:opacity-50"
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
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-line bg-sunken px-3 text-xs font-medium text-ink-2 hover:bg-sunken disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Devolver
                    </button>
                  )}

                </div>
              </div>
            );
          })}
        </div>
      )}

        </section>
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
