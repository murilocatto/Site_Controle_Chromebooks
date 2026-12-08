import React, { useEffect, useRef } from 'react';
import { AlertTriangle, BatteryCharging, Laptop, Trash2, UserX, X } from 'lucide-react';
import { Assignment } from '../types';
import { extractEquipmentCode } from '../utils/formatters';

interface DeleteAssignmentModalProps {
  assignment: Assignment | null;
  canDelete?: boolean;
  onClose: () => void;
  onDeleteRecordOnly: (assignmentId: string) => void;
  onDeleteEquipments: (equipmentIds: string[]) => void;
}

export const DeleteAssignmentModal: React.FC<DeleteAssignmentModalProps> = ({
  assignment,
  canDelete = false,
  onClose,
  onDeleteRecordOnly,
  onDeleteEquipments,
}) => {
  if (!assignment) return null;

  return (
    <DeleteAssignmentDialog
      key={assignment.id}
      assignment={assignment}
      canDelete={canDelete}
      onClose={onClose}
      onDeleteRecordOnly={onDeleteRecordOnly}
      onDeleteEquipments={onDeleteEquipments}
    />
  );
};

interface DeleteAssignmentDialogProps {
  assignment: Assignment;
  canDelete: boolean;
  onClose: () => void;
  onDeleteRecordOnly: (assignmentId: string) => void;
  onDeleteEquipments: (equipmentIds: string[]) => void;
}

const DeleteAssignmentDialog: React.FC<DeleteAssignmentDialogProps> = ({
  assignment,
  canDelete,
  onClose,
  onDeleteRecordOnly,
  onDeleteEquipments,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      prev?.focus();
    };
  }, []);

  const chromeLabel = `Chromebook ${extractEquipmentCode(assignment.equipmentId)}`;
  const chargerLabel = assignment.chargerId
    ? `Carregador ${extractEquipmentCode(assignment.chargerId)}`
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-assignment-modal-title"
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between bg-anglo-red px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            <h3 id="delete-assignment-modal-title" className="text-base font-extrabold">
              O que deseja excluir?
            </h3>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de exclusão"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1 text-red-100 hover:bg-white/15 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <p className="font-bold text-slate-900">{assignment.borrowerName}</p>
            <p className="mt-0.5">
              {chromeLabel}
              {chargerLabel ? ` • ${chargerLabel}` : ''}
              {assignment.classOrSector ? ` • ${assignment.classOrSector}` : ''}
            </p>
          </div>

          {!canDelete ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              Apenas administradores da TI podem excluir registros ou equipamentos do inventário.
            </div>
          ) : (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onDeleteRecordOnly(assignment.id);
                  onClose();
                }}
                className="flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-amber-400 hover:bg-amber-50"
              >
                <UserX className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="text-xs font-extrabold text-slate-900">
                    Excluir só este empréstimo / registro
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Remove a ficha desta pessoa e devolve {chromeLabel}
                    {chargerLabel ? ` e ${chargerLabel}` : ''} para Disponível.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onDeleteEquipments([assignment.equipmentId]);
                  onClose();
                }}
                className="flex w-full items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5 text-left transition hover:border-anglo-red hover:bg-rose-50"
              >
                <Laptop className="mt-0.5 h-5 w-5 shrink-0 text-anglo-red" />
                <div>
                  <p className="text-xs font-extrabold text-rose-900">
                    Excluir {chromeLabel} do inventário
                  </p>
                  <p className="text-[11px] text-rose-700">
                    Encerra vínculos ativos e faz baixa do Chromebook no inventário.
                  </p>
                </div>
              </button>

              {assignment.chargerId && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteEquipments([assignment.chargerId!]);
                      onClose();
                    }}
                    className="flex w-full items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5 text-left transition hover:border-anglo-red hover:bg-rose-50"
                  >
                    <BatteryCharging className="mt-0.5 h-5 w-5 shrink-0 text-anglo-red" />
                    <div>
                      <p className="text-xs font-extrabold text-rose-900">
                        Excluir só {chargerLabel} do inventário
                      </p>
                      <p className="text-[11px] text-rose-700">
                        Remove apenas o carregador e mantém o Chromebook ativo.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onDeleteEquipments([assignment.equipmentId, assignment.chargerId!]);
                      onClose();
                    }}
                    className="flex w-full items-start gap-3 rounded-2xl border border-rose-300 bg-anglo-red p-3.5 text-left text-white transition hover:bg-anglo-redHover"
                  >
                    <Trash2 className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="text-xs font-extrabold">
                        Excluir {chromeLabel} + {chargerLabel} do inventário
                      </p>
                      <p className="text-[11px] text-red-100">
                        Faz baixa de ambos os equipamentos e encerra este registro.
                      </p>
                    </div>
                  </button>
                </>
              )}
            </div>
          )}

          <div className="pt-2 text-right">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-anglo-navy"
            >
              Cancelar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
