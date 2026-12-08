import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Edit3,
  FileText,
  Laptop,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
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
  const [isFormOpen, setIsFormOpen] = useState(false);
  const formHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const contractCheckboxRef = useRef<HTMLInputElement | null>(null);
  const shouldFocusFormRef = useRef(false);

  const [equipmentCode, setEquipmentCode] = useState('');
  const [chargerCode, setChargerCode] = useState('');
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

  // Filtros da lista
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);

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

  // Chromes Fixos ativos que podem precisar de reserva
  const fixedOwners = useMemo(() => {
    return assignments.filter((a) => {
      if (!a.active || a.mode !== 'fixed') return false;
      const eq = equipments.find((e) => e.id === a.equipmentId);
      return eq?.status === 'fixed_in_use';
    });
  }, [assignments, equipments]);

  // Verifica em tempo real se o Chromebook ou Carregador digitado já está em uso/manutenção
  const chromeConflict = useMemo(() => {
    const code = normalizeEquipmentCode(equipmentCode);
    if (!isValidEquipmentCode(code)) return null;
    const eq = equipments.find((e) => e.type === 'chromebook' && e.code === code);
    if (!eq || eq.status === 'available') return null;
    const holder = assignments.find((a) => a.id === eq.currentAssignmentId);
    return { eq, holder };
  }, [equipmentCode, equipments, assignments]);

  const chargerConflict = useMemo(() => {
    const code = normalizeEquipmentCode(chargerCode);
    if (!isValidEquipmentCode(code)) return null;
    const eq = equipments.find((e) => e.type === 'charger' && e.code === code);
    if (!eq || eq.status === 'available') return null;
    const holder = assignments.find((a) => a.id === eq.currentAssignmentId);
    return { eq, holder };
  }, [chargerCode, equipments, assignments]);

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
        ? assignments.find((a) => a.id === fxEq.currentAssignmentId)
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
      setContractError(
        'Confirme a ciência do Termo de Entrega para registrar o Kit Fixo.'
      );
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
            ? 'Sem conexão: entrega salva na fila offline para envio automático ao reconectar.'
            : mode === 'fixed'
              ? `Kit Fixo ${displayCode} entregue para ${borrowerName.trim()}!`
              : reason === 'fixed_broken'
                ? `Reserva ${displayCode} entregue para ${borrowerName.trim()} e Fixo ${displayFixedCode} movido para Manutenção!`
                : `Reserva ${displayCode} entregue para ${borrowerName.trim()}!`,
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
        const eq = equipments.find((e) => e.id === a.equipmentId);
        return (
          a.borrowerName.toLowerCase().includes(q) ||
          a.ra.toLowerCase().includes(q) ||
          a.classOrSector.toLowerCase().includes(q) ||
          a.equipmentId.toLowerCase().includes(q) ||
          (eq?.code.toLowerCase().includes(q) ?? false) ||
          (a.chargerId ?? '').toLowerCase().includes(q)
        );
      });
  }, [assignments, equipments, mode, onlyIncomplete, searchTerm]);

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
      {/* Barra superior com ação sob demanda */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-white ${
              mode === 'fixed' ? 'bg-anglo-navy' : 'bg-anglo-red'
            }`}
          >
            {mode === 'fixed' ? (
              <Laptop className="h-5 w-5" aria-hidden="true" />
            ) : (
              <ArrowLeftRight className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              {mode === 'fixed'
                ? 'Kits Fixos (Aluno / Funcionário)'
                : 'Diário / Reserva'}
            </h2>
            <p className="text-xs text-slate-600">{activeList.length} ativo(s)</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleForm}
          aria-expanded={isFormOpen}
          aria-controls="delivery-form-panel"
          className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy ${
            isFormOpen
              ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              : mode === 'fixed'
                ? 'bg-anglo-navy text-white hover:bg-anglo-blue'
                : 'bg-anglo-red text-white hover:bg-anglo-redHover'
          }`}
        >
          {isFormOpen ? (
            <>
              <X className="h-4 w-4" aria-hidden="true" />
              Fechar Formulário
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {mode === 'fixed'
                ? 'Nova Entrega: Kit Fixo'
                : 'Novo Empréstimo: Diário / Reserva'}
            </>
          )}
        </button>
      </div>

      {/* Feedback fora do painel colapsável para permanecer visível após fechamento */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-sm font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-rose-700"
              aria-hidden="true"
            />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Formulário de entrega sob demanda */}
      {isFormOpen && (
        <section
          id="delivery-form-panel"
          aria-labelledby="delivery-form-heading"
          className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3
                id="delivery-form-heading"
                ref={formHeadingRef}
                tabIndex={-1}
                className="text-lg font-extrabold text-slate-900 focus:outline-none"
              >
                {mode === 'fixed'
                  ? 'Nova Entrega: Kit Fixo (Aluno / Funcionário)'
                  : 'Novo Empréstimo Diário / Reserva'}
              </h3>
              <p className="text-xs text-slate-600">
                {mode === 'fixed' ? (
                  <>
                    Informe o <strong>Código do Chromebook</strong>, o{' '}
                    <strong>Nome do titular</strong> e confirme o{' '}
                    <strong>Termo de Entrega</strong>.
                  </>
                ) : (
                  <>
                    Atendimento sem travas: apenas <strong>Código do Chromebook</strong> e{' '}
                    <strong>Nome</strong> são obrigatórios na hora.
                  </>
                )}
              </p>
            </div>

            {availableChromesHint.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-slate-600">Disponíveis:</span>
                {availableChromesHint.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setEquipmentCode(c.code)}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-mono text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                  >
                    {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Motivo da Reserva (Botão 2) */}
            {mode === 'reserve' && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Motivo do Empréstimo Reserva
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      ['fixed_broken', 'Fixo quebrou / Manutenção'],
                      ['forgot_home', 'Esqueceu em casa'],
                      ['class_single', 'Uso avulso / Aula'],
                    ] as Array<[LoanReason, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setReason(val)}
                      className={`min-h-[44px] rounded-xl border px-3.5 py-2.5 text-left text-xs font-bold transition ${
                        reason === val
                          ? 'border-anglo-red bg-anglo-red text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {reason === 'fixed_broken' && (
                  <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="delivery-fixed-owner"
                        className="mb-1 block text-xs font-semibold text-amber-950"
                      >
                        Selecionar titular com Kit Fixo (preenche automático)
                      </label>
                      <select
                        id="delivery-fixed-owner"
                        name="selectedFixedOwnerId"
                        aria-label="Selecionar titular com Kit Fixo"
                        value={selectedFixedOwnerId}
                        onChange={(e) => handleSelectFixedOwner(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                      >
                        <option value="">-- Escolha um aluno/funcionário --</option>
                        {fixedOwners.map((owner) => (
                          <option key={owner.id} value={owner.id}>
                            Chromebook {extractEquipmentCode(owner.equipmentId)} -{' '}
                            {owner.borrowerName} ({owner.classOrSector || 'Sem turma'})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="delivery-linked-fixed-code"
                        className="mb-1 block text-xs font-semibold text-amber-950"
                      >
                        Código do Chromebook Fixo para Manutenção *
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="delivery-linked-fixed-code"
                          name="linkedFixedCode"
                          type="text"
                          maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                          value={linkedFixedCode}
                          onChange={(e) => setLinkedFixedCode(e.target.value)}
                          placeholder="Código do fixo"
                          className="min-h-[44px] min-w-0 w-full rounded-xl border border-amber-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                        />
                        <button
                          type="button"
                          onClick={() => setScannerTarget('linkedFixed')}
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-xl bg-anglo-navy px-3 py-2 text-xs font-bold text-white hover:bg-anglo-blue"
                          title="Ler QR Code do Chromebook Fixo"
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

            {/* Campos Obrigatórios mínimos */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="delivery-equipment-code"
                  className="mb-1.5 block text-xs font-bold text-slate-800"
                >
                  Código do Chromebook <span className="text-anglo-red">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="delivery-equipment-code"
                    name="equipmentCode"
                    type="text"
                    required
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={equipmentCode}
                    onChange={(e) => setEquipmentCode(e.target.value)}
                    placeholder="Código ou leia o QR"
                    className="min-h-[44px] min-w-0 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm font-bold text-anglo-navy placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('chrome')}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-anglo-blue"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    Ler QR
                  </button>
                </div>
                {chromeConflict && (
                  <div className="mt-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                    Alerta: Chromebook {chromeConflict.eq.code} já está{' '}
                    {getStatusLabel(chromeConflict.eq.status)}
                    {chromeConflict.holder
                      ? ` com ${chromeConflict.holder.borrowerName}`
                      : ''}
                    !
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="delivery-charger-code"
                  className="mb-1.5 block text-xs font-bold text-slate-800"
                >
                  Código do Carregador{' '}
                  <span className="font-normal text-slate-600">(opcional)</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="delivery-charger-code"
                    name="chargerCode"
                    type="text"
                    maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                    value={chargerCode}
                    onChange={(e) => setChargerCode(e.target.value)}
                    placeholder="Código do carregador"
                    className="min-h-[44px] min-w-0 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                  />
                  <button
                    type="button"
                    onClick={() => setScannerTarget('charger')}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-100"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    QR
                  </button>
                </div>
                {chargerConflict && (
                  <div className="mt-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                    Alerta: Carregador {chargerConflict.eq.code} já está em uso
                    {chargerConflict.holder
                      ? ` (${chargerConflict.holder.borrowerName})`
                      : ''}
                    !
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="delivery-borrower-name"
                  className="mb-1.5 block text-xs font-bold text-slate-800"
                >
                  Nome da Pessoa <span className="text-anglo-red">*</span>
                </label>
                <input
                  id="delivery-borrower-name"
                  name="borrowerName"
                  type="text"
                  required
                  value={borrowerName}
                  onChange={(e) => setBorrowerName(e.target.value)}
                  placeholder="Nome completo do aluno ou servidor"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>
            </div>

            {/* Campos Opcionais */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="delivery-profile"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Perfil (opcional)
                </label>
                <select
                  id="delivery-profile"
                  name="profile"
                  value={profile}
                  onChange={(e) => setProfile(e.target.value as ProfileType)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                >
                  <option value="">Informar depois...</option>
                  <option value="student">Aluno</option>
                  <option value="staff">Funcionário / Professor</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="delivery-ra"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  RA (opcional)
                </label>
                <input
                  id="delivery-ra"
                  name="ra"
                  type="text"
                  value={ra}
                  onChange={(e) => setRa(e.target.value)}
                  placeholder="Ex: 20260142"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>

              <div>
                <label
                  htmlFor="delivery-class-sector"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Turma ou Cargo/Setor (opcional)
                </label>
                <input
                  id="delivery-class-sector"
                  name="classOrSector"
                  type="text"
                  value={classOrSector}
                  onChange={(e) => setClassOrSector(e.target.value)}
                  placeholder="Ex: 9º Ano B ou Coordenação"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="delivery-notes"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Observações (opcional)
              </label>
              <textarea
                id="delivery-notes"
                name="notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Avarias prévias, detalhes da entrega, capa protetora, etc."
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <PhotoCapture value={photoDataUrl} onChange={setPhotoDataUrl} />
              <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />
            </div>

            {mode === 'fixed' && (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className="h-4 w-4 shrink-0 text-anglo-navy"
                      aria-hidden="true"
                    />
                    <div>
                      <h4 className="text-xs font-extrabold text-anglo-navy">
                        Contrato / Termo de Entrega (Kit Fixo)
                      </h4>
                      <p className="text-[11px] font-semibold text-slate-700">
                        {FIXED_DELIVERY_CONTRACT.title}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                    Versão {FIXED_CONTRACT_VERSION}
                  </span>
                </div>

                <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-700">
                  {FIXED_DELIVERY_CONTRACT.clauses.map((clause, index) => (
                    <li key={index}>{clause}</li>
                  ))}
                </ol>

                <div>
                  <button
                    type="button"
                    aria-expanded={showFullContract}
                    aria-controls="delivery-full-contract-clauses"
                    onClick={() => setShowFullContract((prev) => !prev)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-anglo-navy transition hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {showFullContract
                      ? 'Ocultar cláusulas completas (1 a 7)'
                      : 'Ver texto completo das cláusulas (1 a 7)'}
                  </button>

                  {showFullContract && (
                    <div
                      id="delivery-full-contract-clauses"
                      tabIndex={0}
                      role="region"
                      aria-label="Texto completo das cláusulas do Termo de Comodato"
                      className="mt-3 max-h-72 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                    >
                      <p className="font-bold text-slate-900">
                        {FIXED_DELIVERY_CONTRACT.subtitle}
                      </p>
                      <div className="space-y-1.5">
                        {FIXED_DELIVERY_CONTRACT.preamble.map((paragraph, idx) => (
                          <p key={idx}>{paragraph}</p>
                        ))}
                      </div>
                      <div className="space-y-2.5">
                        {FIXED_DELIVERY_CONTRACT.sections.map((section) => (
                          <div key={section.heading} className="space-y-1">
                            <h5 className="font-extrabold text-anglo-navy">
                              {section.heading}
                            </h5>
                            {section.items.map((item, idx) => (
                              <p key={idx}>{item}</p>
                            ))}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <label
                  htmlFor="delivery-contract-accepted"
                  className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-900"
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
                    className="h-5 w-5 shrink-0 scroll-mt-28 rounded border-slate-400 text-anglo-navy focus:ring-2 focus:ring-anglo-blue/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
                  />
                  <span>
                    Li e concordo com o Termo de Comodato do Chromebook Fixo (Cláusulas 1 a 7).
                  </span>
                </label>

                {contractError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900"
                  >
                    {contractError}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="text-xs text-slate-600">
                Campos vazios ganham tags discretas (ex.: <em>Falta RA</em>,{' '}
                <em>Falta Assinatura</em>) para completar depois.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-2xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting || Boolean(chromeConflict) || Boolean(chargerConflict)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-6 py-3 text-sm font-extrabold text-white shadow-md transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 ${
                    mode === 'fixed'
                      ? 'bg-anglo-navy hover:bg-anglo-blue'
                      : 'bg-anglo-red hover:bg-anglo-redHover'
                  }`}
                >
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                  {submitting
                    ? 'Salvando...'
                    : mode === 'fixed'
                      ? 'Registrar Entrega de Kit Fixo'
                      : 'Registrar Empréstimo Reserva'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Lista dos vínculos ativos */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              {mode === 'fixed'
                ? 'Kits Fixos Ativos (Alunos e Funcionários)'
                : 'Empréstimos Reserva em Andamento'}
            </h3>
            <p className="text-xs text-slate-600">
              {activeList.length} registro(s) exibido(s)
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                id="delivery-search-active"
                name="searchTerm"
                type="text"
                aria-label="Buscar nome, RA, turma ou código"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar nome, RA, turma ou código..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-500 focus:border-anglo-blue focus:outline-none focus:ring-2 focus:ring-anglo-blue/20"
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyIncomplete((v) => !v)}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                onlyIncomplete
                  ? 'border-amber-400 bg-amber-100 text-amber-950'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              Cadastros Incompletos
            </button>
          </div>
        </div>

        {activeList.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-10 text-center text-sm font-medium text-slate-600">
            Nenhum registro encontrado para os filtros selecionados.
          </div>
        ) : (
          <div className="space-y-3">
            {activeList.map((asg) => {
              const eq = equipments.find((e) => e.id === asg.equipmentId);
              const linkedFixedEq = asg.linkedFixedEquipmentId
                ? equipments.find((e) => e.id === asg.linkedFixedEquipmentId)
                : undefined;
              const linkedReserveEq = eq?.linkedReserveEquipmentId
                ? equipments.find((e) => e.id === eq.linkedReserveEquipmentId)
                : undefined;
              const tags = getIncompleteTags(asg);

              return (
                <div
                  key={asg.id}
                  className="rounded-2xl border border-slate-200 p-4 transition hover:border-slate-300"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => eq && onOpenEquipment(eq)}
                          className="inline-flex min-h-[44px] items-center rounded-xl bg-anglo-navy px-3 py-2 font-mono text-xs font-bold text-white hover:bg-anglo-blue"
                        >
                          Chromebook {extractEquipmentCode(asg.equipmentId)}
                        </button>
                        {asg.chargerId && (
                          <span className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                            Carregador {extractEquipmentCode(asg.chargerId)}
                          </span>
                        )}
                        {eq && (
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getStatusBadgeClasses(
                              eq.status
                            )}`}
                          >
                            {getStatusLabel(eq.status)}
                          </span>
                        )}
                        {mode === 'reserve' && (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            {getReasonLabel(asg.reason)}
                          </span>
                        )}
                      </div>

                      <h4 className="text-sm font-extrabold text-slate-900">
                        {asg.borrowerName}
                      </h4>
                      <p className="text-xs text-slate-600">
                        {getProfileLabel(asg.profile)}
                        {asg.ra ? ` • RA: ${asg.ra}` : ''}
                        {asg.classOrSector ? ` • ${asg.classOrSector}` : ''} • Entregue em{' '}
                        {formatDateTimeBR(asg.deliveredAt)}
                      </p>

                      {linkedFixedEq && (
                        <p className="text-xs font-semibold text-rose-700">
                          Vínculo: Fixo {linkedFixedEq.code} está em Manutenção aguardando retorno.
                        </p>
                      )}
                      {linkedReserveEq && (
                        <p className="text-xs font-semibold text-amber-800">
                          Vínculo: Usando Reserva {linkedReserveEq.code} enquanto este Fixo está em manutenção.
                        </p>
                      )}

                      <IncompleteTags tags={tags} />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {mode === 'fixed' && onExportDeliveryContract && (
                        <button
                          type="button"
                          disabled={exportingPdfId === asg.id}
                          onClick={() => void handleExportDeliveryClick(asg)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-anglo-navy transition hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy disabled:opacity-50"
                        >
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          {exportingPdfId === asg.id ? 'Gerando PDF...' : 'Termo Entrega (PDF)'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onEditAssignment(asg)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Editar / Completar
                      </button>

                      {mode === 'reserve' && linkedFixedEq ? (
                        <button
                          type="button"
                          disabled={returningId !== null}
                          onClick={() => void handleReturnClick(asg.equipmentId, true)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Devolver Reserva / Retornar Fixo
                        </button>
                      ) : linkedReserveEq ? (
                        <button
                          type="button"
                          disabled={returningId !== null}
                          onClick={() => void handleReturnClick(linkedReserveEq.id, true)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-3.5 py-2 text-xs font-bold text-white transition hover:bg-anglo-blue disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Devolver Reserva / Retornar Fixo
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
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Devolver
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => onDeleteAssignmentPrompt(asg)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Excluir
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <QrScannerModal
        open={scannerTarget !== null}
        title={
          scannerTarget === 'charger'
            ? 'Ler QR Code do Carregador'
            : scannerTarget === 'linkedFixed'
              ? 'Ler QR Code do Chromebook Fixo'
              : 'Ler QR Code do Chromebook'
        }
        onClose={() => setScannerTarget(null)}
        onDetected={handleQrDetected}
      />
    </div>
  );
};
