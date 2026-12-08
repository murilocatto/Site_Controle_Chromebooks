import React, { useState } from 'react';
import { BatteryCharging, Laptop, Loader2, Trash2, UserX } from 'lucide-react';
import { Modal } from '../shared/components/Modal';
import { Assignment } from '../types';
import { extractEquipmentCode } from '../utils/formatters';

interface DeleteAssignmentModalProps {
  assignment: Assignment | null;
  canDelete?: boolean;
  onClose: () => void;
  onDeleteRecordOnly: (assignmentId: string) => Promise<void> | void;
  onDeleteEquipments: (equipmentIds: string[]) => Promise<void> | void;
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
  onDeleteRecordOnly: (assignmentId: string) => Promise<void> | void;
  onDeleteEquipments: (equipmentIds: string[]) => Promise<void> | void;
}

const DeleteAssignmentDialog: React.FC<DeleteAssignmentDialogProps> = ({
  assignment,
  canDelete,
  onClose,
  onDeleteRecordOnly,
  onDeleteEquipments,
}) => {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const chromeLabel = `Chromebook ${extractEquipmentCode(assignment.equipmentId)}`;
  const chargerLabel = assignment.chargerId
    ? `Carregador ${extractEquipmentCode(assignment.chargerId)}`
    : null;

  const runAction = async (key: string, fn: () => Promise<void> | void) => {
    if (busyAction) return;
    setBusyAction(key);
    setErrorMsg(null);
    try {
      await fn();
      onClose();
    } catch {
      setErrorMsg('Não foi possível concluir a exclusão. Tente novamente.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="O que deseja excluir?"
      titleId="delete-assignment-modal-title"
      closeLabel="Fechar modal de exclusão"
      headerVariant="danger"
      maxWidthClass="max-w-md"
      zIndexClass="z-[55]"
      disableClose={busyAction !== null}
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors duration-150 hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p className="font-bold text-slate-900">{assignment.borrowerName}</p>
          <p className="mt-0.5">
            {chromeLabel}
            {chargerLabel ? ` · ${chargerLabel}` : ''}
            {assignment.classOrSector ? ` · ${assignment.classOrSector}` : ''}
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-900"
          >
            {errorMsg}
          </div>
        )}

        {!canDelete ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            Apenas administradores da TI podem excluir registros ou equipamentos do inventário.
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('record', () => onDeleteRecordOnly(assignment.id))}
              className="flex min-h-[44px] w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-colors duration-150 hover:border-amber-400 hover:bg-amber-50 active:scale-[0.99] disabled:opacity-50"
            >
              {busyAction === 'record' ? (
                <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-amber-700" aria-hidden="true" />
              ) : (
                <UserX className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              )}
              <div>
                <p className="text-xs font-extrabold text-slate-900">
                  Excluir só este empréstimo / registro
                </p>
                <p className="text-xs text-slate-600">
                  Remove a ficha desta pessoa e libera {chromeLabel}
                  {chargerLabel ? ` e ${chargerLabel}` : ''} (sem alterar itens em manutenção).
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void runAction('chrome', () => onDeleteEquipments([assignment.equipmentId]))
              }
              className="flex min-h-[44px] w-full items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 text-left transition-colors duration-150 hover:border-anglo-red hover:bg-rose-50 active:scale-[0.99] disabled:opacity-50"
            >
              {busyAction === 'chrome' ? (
                <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-anglo-red" aria-hidden="true" />
              ) : (
                <Laptop className="mt-0.5 h-5 w-5 shrink-0 text-anglo-red" aria-hidden="true" />
              )}
              <div>
                <p className="text-xs font-extrabold text-rose-900">
                  Excluir {chromeLabel} do inventário
                </p>
                <p className="text-xs text-rose-800">
                  Encerra vínculos ativos e faz baixa do Chromebook no inventário.
                </p>
              </div>
            </button>

            {assignment.chargerId && (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction('charger', () => onDeleteEquipments([assignment.chargerId!]))
                  }
                  className="flex min-h-[44px] w-full items-start gap-3 rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 text-left transition-colors duration-150 hover:border-anglo-red hover:bg-rose-50 active:scale-[0.99] disabled:opacity-50"
                >
                  {busyAction === 'charger' ? (
                    <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-anglo-red" aria-hidden="true" />
                  ) : (
                    <BatteryCharging className="mt-0.5 h-5 w-5 shrink-0 text-anglo-red" aria-hidden="true" />
                  )}
                  <div>
                    <p className="text-xs font-extrabold text-rose-900">
                      Excluir só {chargerLabel} do inventário
                    </p>
                    <p className="text-xs text-rose-800">
                      Remove apenas o carregador e mantém o Chromebook ativo.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runAction('both', () =>
                      onDeleteEquipments([assignment.equipmentId, assignment.chargerId!])
                    )
                  }
                  className="flex min-h-[44px] w-full items-start gap-3 rounded-xl border border-rose-300 bg-anglo-red p-3.5 text-left text-white transition-colors duration-150 hover:bg-anglo-redHover active:scale-[0.99] disabled:opacity-50"
                >
                  {busyAction === 'both' ? (
                    <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  )}
                  <div>
                    <p className="text-xs font-extrabold">
                      Excluir {chromeLabel} + {chargerLabel} do inventário
                    </p>
                    <p className="text-xs text-red-100">
                      Faz baixa de ambos os equipamentos e encerra este registro.
                    </p>
                  </div>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
