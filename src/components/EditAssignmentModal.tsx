import React, { useEffect, useRef, useState } from 'react';
import { QrCode, Save } from 'lucide-react';
import { getSignedCustodyMediaUrl } from '../features/deliveries/custodyMediaService';
import { Modal } from '../shared/components/Modal';
import { getSupabaseClient } from '../shared/lib/supabase';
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
    photoUrl: string | null;
    signatureUrl: string | null;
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

  const client = getSupabaseClient();
  const needsPhoto = Boolean(client && assignmentId && initialPhotoPath && !hasInlinePhoto);
  const needsSignature = Boolean(
    client && assignmentId && initialSignaturePath && !hasInlineSignature
  );
  const loadingMedia = Boolean(
    (needsPhoto || needsSignature) && loadedMedia?.assignmentId !== assignmentId
  );
  const loadedSignedPhotoUrl =
    loadedMedia?.assignmentId === assignmentId ? loadedMedia.photoUrl : null;
  const loadedSignedSignatureUrl =
    loadedMedia?.assignmentId === assignmentId ? loadedMedia.signatureUrl : null;
  const mediaError =
    loadedMedia?.assignmentId === assignmentId ? loadedMedia.error : null;

  useEffect(() => {
    if (!client || !assignmentId || (!needsPhoto && !needsSignature)) {
      return;
    }

    let cancelled = false;

    const load = async () => {
      const [photoRes, sigRes] = await Promise.all([
        needsPhoto && initialPhotoPath
          ? getSignedCustodyMediaUrl(client, initialPhotoPath)
          : Promise.resolve(null),
        needsSignature && initialSignaturePath
          ? getSignedCustodyMediaUrl(client, initialSignaturePath)
          : Promise.resolve(null),
      ]);

      if (cancelled) return;

      const errors: string[] = [];
      let nextPhotoUrl: string | null = null;
      let nextSigUrl: string | null = null;

      if (photoRes) {
        if (photoRes.ok) {
          nextPhotoUrl = photoRes.url;
          if (!photoDirtyRef.current) {
            setPhotoDataUrl(photoRes.url);
          }
        } else {
          errors.push(photoRes.error);
        }
      }
      if (sigRes) {
        if (sigRes.ok) {
          nextSigUrl = sigRes.url;
          if (!signatureDirtyRef.current) {
            setSignatureDataUrl(sigRes.url);
          }
        } else {
          errors.push(sigRes.error);
        }
      }

      setLoadedMedia({
        assignmentId,
        photoUrl: nextPhotoUrl,
        signatureUrl: nextSigUrl,
        error: errors.length > 0 ? errors.join(' ') : null,
      });
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    client,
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
      const hasNewPhoto =
        typeof photoDataUrl === 'string' && photoDataUrl.startsWith('data:image/');
      const photoUnchanged =
        photoDataUrl !== null &&
        loadedSignedPhotoUrl !== null &&
        photoDataUrl === loadedSignedPhotoUrl;

      const nextPhotoDataUrl = hasNewPhoto ? photoDataUrl : null;
      const nextPhotoPath = hasNewPhoto
        ? null
        : photoUnchanged || (photoDataUrl === null && !photoDirtyRef.current && assignment.photoPath)
          ? assignment.photoPath ?? null
          : null;

      const hasNewSignature =
        typeof signatureDataUrl === 'string' &&
        signatureDataUrl.startsWith('data:image/');
      const signatureUnchanged =
        signatureDataUrl !== null &&
        loadedSignedSignatureUrl !== null &&
        signatureDataUrl === loadedSignedSignatureUrl;

      const nextSignatureDataUrl = hasNewSignature ? signatureDataUrl : null;
      const nextSignaturePath = hasNewSignature
        ? null
        : signatureUnchanged ||
            (signatureDataUrl === null &&
              !signatureDirtyRef.current &&
              assignment.signaturePath)
          ? assignment.signaturePath ?? null
          : null;

      const signatureTimestamp = nextSignatureDataUrl
        ? nextSignatureDataUrl === assignment.signatureDataUrl
          ? assignment.signatureTimestamp
          : new Date().toISOString()
        : nextSignaturePath
          ? assignment.signatureTimestamp
          : null;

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
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-borrower-name"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-400 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
              />
            </div>

            <div>
              <label
                htmlFor="edit-profile"
                className="mb-1 block text-xs font-bold text-slate-800"
              >
                Perfil
              </label>
              <select
                id="edit-profile"
                name="profile"
                value={profile}
                onChange={(e) => setProfile(e.target.value as ProfileType)}
                className="min-h-[44px] w-full rounded-xl border border-slate-400 bg-white px-3 py-2 text-sm focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
              >
                <option value="">Não informado</option>
                <option value="student">Aluno</option>
                <option value="staff">Funcionário / Professor</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-ra"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-400 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
              />
            </div>

            <div>
              <label
                htmlFor="edit-class-sector"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-400 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
              />
            </div>

            <div>
              <label
                htmlFor="edit-charger-code"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                  className="min-h-[44px] min-w-0 w-full rounded-xl border border-slate-400 px-3 py-2 font-mono text-sm placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  aria-label="Ler QR Code do carregador"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-100 active:scale-[0.98]"
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  QR
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="edit-notes"
                className="mb-1 block text-xs font-bold text-slate-800"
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
                className="min-h-[44px] w-full rounded-xl border border-slate-400 px-3 py-2 text-sm placeholder:text-slate-500 focus:border-anglo-primary focus:outline-none focus:ring-2 focus:ring-anglo-primary/25"
              />
            </div>
          </div>

          {loadingMedia && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-anglo-navy"
            >
              Carregando foto e assinatura do armazenamento seguro…
            </div>
          )}

          {mediaError && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900"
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

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || loadingMedia}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-anglo-navy px-5 py-2.5 text-xs font-bold text-white transition-colors duration-150 hover:bg-anglo-blue active:scale-[0.98] disabled:opacity-50"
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
