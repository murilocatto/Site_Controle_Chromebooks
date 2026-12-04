import React, { useState } from 'react';
import { QrCode, Save, X } from 'lucide-react';
import { EditAssignmentPayload } from '../store/useAppStore';
import { Assignment, ProfileType } from '../types';
import { formatCode3, parseScannedCode } from '../utils/formatters';
import { PhotoCapture } from './PhotoCapture';
import { QrScannerModal } from './QrScannerModal';
import { SignaturePad } from './SignaturePad';

interface EditAssignmentModalProps {
  assignment: Assignment | null;
  onClose: () => void;
  onSave: (payload: EditAssignmentPayload) => { ok: boolean; error?: string };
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
    assignment?.chargerId ? formatCode3(assignment.chargerId) : ''
  );
  const [notes, setNotes] = useState(assignment?.notes ?? '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(
    assignment?.photoDataUrl ?? null
  );
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(
    assignment?.signatureDataUrl ?? null
  );
  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!assignment) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const res = onSave({
      assignmentId: assignment.id,
      borrowerName,
      ra,
      classOrSector,
      profile,
      chargerCode,
      notes,
      photoDataUrl,
      signatureDataUrl,
      signatureTimestamp:
        signatureDataUrl === assignment.signatureDataUrl
          ? assignment.signatureTimestamp
          : signatureDataUrl
            ? new Date().toISOString()
            : null,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error ?? 'Erro ao atualizar registro.');
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 backdrop-blur-sm sm:p-5">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-anglo-navy px-5 py-4 text-white">
          <div>
            <h3 className="text-base font-extrabold">
              Editar / Completar Cadastro — Chrome {formatCode3(assignment.equipmentId)}
            </h3>
            <p className="text-xs text-blue-100">
              Complete RA, turma, perfil, carregador, foto ou assinatura pendente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 sm:p-6">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Nome da Pessoa *
              </label>
              <input
                type="text"
                required
                value={borrowerName}
                onChange={(e) => setBorrowerName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">Perfil</label>
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as ProfileType)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none"
              >
                <option value="">Não informado</option>
                <option value="student">Aluno</option>
                <option value="staff">Funcionário / Professor</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">RA</label>
              <input
                type="text"
                value={ra}
                onChange={(e) => setRa(e.target.value)}
                placeholder="Ex: 20260142"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Turma / Setor
              </label>
              <input
                type="text"
                value={classOrSector}
                onChange={(e) => setClassOrSector(e.target.value)}
                placeholder="Ex: 3º EM A"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Nº do Carregador (001–500)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={chargerCode}
                  onChange={(e) => setChargerCode(e.target.value)}
                  placeholder="Ex: 012"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm focus:border-anglo-blue focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <QrCode className="h-4 w-4" />
                  QR
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                Observações
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-anglo-blue focus:outline-none"
              />
            </div>
          </div>

          <PhotoCapture value={photoDataUrl} onChange={setPhotoDataUrl} />
          <SignaturePad value={signatureDataUrl} onChange={setSignatureDataUrl} />

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-anglo-navy px-5 py-2.5 text-xs font-bold text-white hover:bg-anglo-blue disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {submitting ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </div>

      <QrScannerModal
        open={scannerOpen}
        title="Ler QR Code do Carregador"
        onClose={() => setScannerOpen(false)}
        onDetected={(raw) => {
          const parsed = parseScannedCode(raw);
          setChargerCode(parsed.valid ? parsed.code : raw.replace(/\D/g, '').slice(0, 3));
        }}
      />
    </div>
  );
};
