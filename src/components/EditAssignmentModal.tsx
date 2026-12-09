import React, { useEffect, useRef, useState } from 'react';
import { QrCode, Save } from 'lucide-react';
import { Modal } from '../shared/components/Modal';
import { getCustodyImage } from '../shared/lib/workspaceApi';
import { MAX_EQUIPMENT_CODE_LENGTH } from '../shared/schemas/inventory';
import { EditAssignmentPayload } from '../store/useAppStore';
import { Assignment, ProfileType } from '../types';
import { extractEquipmentCode, parseScannedCode } from '../utils/formatters';
import { PhotoCapture } from './PhotoCapture';
import { QrScannerModal } from './QrScannerModal';
import { SignaturePad } from './SignaturePad';

interface EditAssignmentModalProps {
  assignment: Assignment | null;
  onClose: () => void;
  onSave: (
    payload: EditAssignmentPayload
  ) =>
    | Promise<{ ok: boolean; error?: string; conflict?: boolean }>
    | { ok: boolean; error?: string; conflict?: boolean };
}

export const EditAssignmentModal: React.FC<EditAssignmentModalProps> = ({
  assignment,
  onClose,
  onSave,
}) => {
  const [borrowerName, setBorrowerName] = useState(assignment?.borrowerName ?? '');
  const [ra, setRa] = useState(assignment?.ra ?? '');
  const [classOrSector, setClassOrSector] = useState(assignment?.classOrSector ?? '');
  const [profile, setProfile] = useState<ProfileType>(assignment?.profile ?? '');
  const [chargerCode, setChargerCode] = useState(
    assignment?.chargerId ? extractEquipmentCode(assignment.chargerId) : ''
  );
  const [notes, setNotes] = useState(assignment?.notes ?? '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(
    assignment?.photoDataUrl ?? null
  );
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(
    assignment?.signatureDataUrl ?? null
  );
  const [loadedMedia, setLoadedMedia] = useState<{
    assignmentId: string;
    error: string | null;
  } | null>(null);
  const photoDirtyRef = useRef(false);
  const signatureDirtyRef = useRef(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const assignmentId = assignment?.id ?? null;
  const initialPhotoPath = assignment?.photoPath ?? null;
  const initialSignaturePath = assignment?.signaturePath ?? null;
  const hasInlinePhoto = Boolean(assignment?.photoDataUrl);
  const hasInlineSignature = Boolean(assignment?.signatureDataUrl);

  const needsPhoto = Boolean(initialPhotoPath && !hasInlinePhoto);
  const needsSignature = Boolean(initialSignaturePath && !hasInlineSignature);
  const loadingMedia = Boolean(
    (needsPhoto || needsSignature) && loadedMedia?.assignmentId !== assignmentId
  );
  const mediaError =
    loadedMedia?.assignmentId === assignmentId ? loadedMedia.error : null;

  useEffect(() => {
    if (!assignmentId || (!needsPhoto && !needsSignature)) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      const [photoRes, sigRes] = await Promise.all([
        needsPhoto && initialPhotoPath
          ? getCustodyImage(initialPhotoPath)
          : Promise.resolve(null),
        needsSignature && initialSignaturePath
          ? getCustodyImage(initialSignaturePath)
          : Promise.resolve(null),
      ]);

      if (cancelled) return;

      if (photoRes && !photoDirtyRef.current) setPhotoDataUrl(photoRes);
      if (sigRes && !signatureDirtyRef.current) setSignatureDataUrl(sigRes);

      setLoadedMedia({
        assignmentId,
        error: (needsPhoto && !photoRes) || (needsSignature && !sigRes)
          ? 'Não foi possível carregar todas as mídias deste registro.'
          : null,
      });
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    assignmentId,
    needsPhoto,
    needsSignature,
    initialPhotoPath,
    initialSignaturePath,
  ]);

  if (!assignment) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || loadingMedia) return;
    setSubmitting(true);
    setError(null);
    try {
      const nextPhotoPath = photoDirtyRef.current ? null : initialPhotoPath;
      const nextSignaturePath = signatureDirtyRef.current ? null : initialSignaturePath;
      const nextPhotoDataUrl = nextPhotoPath ? null : photoDataUrl;
      const nextSignatureDataUrl = nextSignaturePath ? null : signatureDataUrl;
      const signatureTimestamp = signatureDirtyRef.current
        ? nextSignatureDataUrl ? new Date().toISOString() : null
        : assignment.signatureTimestamp;

      const res = await onSave({
        assignmentId: assignment.id,
        borrowerName,
        ra,
        classOrSector,
        profile,
        chargerCode,
        notes,
        photoDataUrl: nextPhotoDataUrl,
        signatureDataUrl: nextSignatureDataUrl,
        photoPath: nextPhotoPath,
        signaturePath: nextSignaturePath,
        signatureTimestamp,
        expectedVersion: assignment.version,
      });
      if (!res.ok) {
        setError(res.error ?? 'Erro ao atualizar registro.');
      } else {
        onClose();
      }
    } catch {
      setError('Erro inesperado ao atualizar registro.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={`Editar / Completar Cadastro: Chromebook ${extractEquipmentCode(assignment.equipmentId)}`}
        subtitle="Complete RA, turma, perfil, carregador, foto ou assinatura pendente."
        titleId="edit-assignment-modal-title"
        closeLabel="Fechar modal de edição"
        maxWidthClass="max-w-3xl"
        zIndexClass="z-[55]"
        hasChildModalOpen={scannerOpen}
        disableClose={submitting}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-signal bg-sunken px-3.5 py-2.5 text-xs font-semibold text-signal"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-borrower-name"
                className="mb-1 block text-xs font-bold text-ink"
              >
                Nome da Pessoa *
              </label>
              <input
                id="edit-borrower-name"
                name="borrowerName"
                type="text"
                required
                autoComplete="name"
                value={borrowerName}
                onChange={(e) => setBorrowerName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-line-strong px-3 py-2 text-sm placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
              />
            </div>

            <div>
              <label
                htmlFor="edit-profile"
                className="mb-1 block text-xs font-bold text-ink"
              >
                Perfil
              </label>
              <select
                id="edit-profile"
                name="profile"
                value={profile}
                onChange={(e) => setProfile(e.target.value as ProfileType)}
                className="min-h-[44px] w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
              >
                <option value="">Não informado</option>
                <option value="student">Aluno</option>
                <option value="staff">Funcionário / Professor</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-ra"
                className="mb-1 block text-xs font-bold text-ink"
              >
                RA
              </label>
              <input
                id="edit-ra"
                name="ra"
                type="text"
                spellCheck={false}
                autoComplete="off"
                value={ra}
                onChange={(e) => setRa(e.target.value)}
                placeholder="Ex.: 20260142"
                className="min-h-[44px] w-full rounded-xl border border-line-strong px-3 py-2 text-sm placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
              />
            </div>

            <div>
              <label
                htmlFor="edit-class-sector"
                className="mb-1 block text-xs font-bold text-ink"
              >
                Turma / Setor
              </label>
              <input
                id="edit-class-sector"
                name="classOrSector"
                type="text"
                autoComplete="off"
                value={classOrSector}
                onChange={(e) => setClassOrSector(e.target.value)}
                placeholder="Ex.: 3º EM A"
                className="min-h-[44px] w-full rounded-xl border border-line-strong px-3 py-2 text-sm placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
              />
            </div>

            <div>
              <label
                htmlFor="edit-charger-code"
                className="mb-1 block text-xs font-bold text-ink"
              >
                Código do Carregador
              </label>
              <div className="flex gap-2">
                <input
                  id="edit-charger-code"
                  name="chargerCode"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={MAX_EQUIPMENT_CODE_LENGTH}
                  value={chargerCode}
                  onChange={(e) => setChargerCode(e.target.value)}
                  placeholder="Código do carregador…"
                  className="min-h-[44px] min-w-0 w-full rounded-xl border border-line-strong px-3 py-2 font-mono text-sm placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  aria-label="Ler QR Code do carregador"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-line-strong bg-sunken px-3 py-2 text-xs font-bold text-ink transition-colors duration-150 hover:bg-sunken active:scale-[0.98]"
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  QR
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-notes"
                className="mb-1 block text-xs font-bold text-ink"
              >
                Observações
              </label>
              <input
                id="edit-notes"
                name="notes"
                type="text"
                autoComplete="off"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-line-strong px-3 py-2 text-sm placeholder:text-ink-2 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/25"
              />
            </div>
          </div>

          {loadingMedia && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-line bg-sunken px-3.5 py-2 text-xs font-medium text-ink"
            >
              Carregando foto e assinatura do armazenamento seguro…
            </div>
          )}

          {mediaError && (
            <div
              role="alert"
              className="rounded-xl border border-line bg-sunken px-3.5 py-2 text-xs font-medium text-ink"
            >
              {mediaError}
            </div>
          )}

          <PhotoCapture
            value={photoDataUrl}
            disabled={submitting || loadingMedia}
            onChange={(next) => {
              photoDirtyRef.current = true;
              setPhotoDataUrl(next);
            }}
          />
          <SignaturePad
            value={signatureDataUrl}
            disabled={submitting || loadingMedia}
            onChange={(next) => {
              signatureDirtyRef.current = true;
              setSignatureDataUrl(next);
            }}
          />

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-xs font-bold text-ink transition-colors duration-150 hover:bg-sunken active:scale-[0.98]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || loadingMedia}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-inverse px-5 py-2.5 text-xs font-bold text-on-inverse transition-colors duration-150 hover:bg-inverse/85 active:scale-[0.98] disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Salvando…' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </Modal>

      <QrScannerModal
        open={scannerOpen}
        title="Ler QR Code do Carregador"
        onClose={() => setScannerOpen(false)}
        onDetected={(raw) => {
          const parsed = parseScannedCode(raw);
          if (!parsed.valid) return;
          setChargerCode(parsed.code);
        }}
      />
    </>
  );
};
