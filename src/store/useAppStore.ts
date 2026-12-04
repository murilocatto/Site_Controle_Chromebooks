import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  clearAllData,
  loadAppState,
  loadSavedSession,
  PersistedAppState,
  resetToSeedData,
  saveAppState,
  saveSession,
} from '../db/storage';
import {
  Assignment,
  AssignmentMode,
  Equipment,
  EquipmentType,
  HistoryEntry,
  ITUser,
  LoanReason,
  ProfileType,
  UndoSnapshot,
} from '../types';
import {
  createId,
  formatCode3,
  getEquipmentLabel,
  makeEquipmentId,
} from '../utils/formatters';

export interface DeliveryPayload {
  mode: AssignmentMode;
  equipmentCode: string;
  chargerCode?: string;
  borrowerName: string;
  ra?: string;
  classOrSector?: string;
  profile?: ProfileType;
  photoDataUrl?: string | null;
  signatureDataUrl?: string | null;
  notes?: string;
  reason?: LoanReason;
  linkedFixedCode?: string;
  autoCreateIfMissing?: boolean;
}

export interface EditAssignmentPayload {
  assignmentId: string;
  borrowerName: string;
  ra: string;
  classOrSector: string;
  profile: ProfileType;
  chargerCode: string;
  notes: string;
  photoDataUrl: string | null;
  signatureDataUrl: string | null;
  signatureTimestamp: string | null;
}

const VALID_IT_USERS: Array<{ email: string; password: string; name: string; role: string }> = [
  {
    email: 'ti@anglopinda.com.br',
    password: '***REMOVIDO***',
    name: 'Equipe de TI — Anglo Pinda',
    role: 'Administrador de TI',
  },
  {
    email: 'suporte@anglopinda.com.br',
    password: '***REMOVIDO***',
    name: 'Suporte Escolar TI',
    role: 'Técnico de TI',
  },
];

function cloneStateForUndo(
  state: PersistedAppState,
  description: string
): UndoSnapshot {
  return {
    id: createId('undo'),
    timestamp: new Date().toISOString(),
    description,
    equipments: structuredClone(state.equipments),
    assignments: structuredClone(state.assignments),
    history: structuredClone(state.history),
  };
}

export function useAppStore() {
  const [user, setUser] = useState<ITUser | null>(() => loadSavedSession());
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<PersistedAppState>({
    equipments: [],
    assignments: [],
    history: [],
    undoStack: [],
  });

  useEffect(() => {
    let active = true;
    loadAppState().then((loaded) => {
      if (active) {
        setState(loaded);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const persistNext = useCallback((next: PersistedAppState) => {
    setState(next);
    void saveAppState(next);
  }, []);

  const login = useCallback((email: string, password: string): { ok: boolean; error?: string } => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password.trim()) {
      return { ok: false, error: 'Informe o e-mail e a senha da equipe de TI.' };
    }
    const found = VALID_IT_USERS.find(
      (u) => u.email.toLowerCase() === cleanEmail && u.password === password
    );
    if (!found) {
      return {
        ok: false,
        error: 'E-mail ou senha inválidos. Verifique os dados de acesso da TI.',
      };
    }
    const sessionUser: ITUser = {
      email: found.email,
      name: found.name,
      role: found.role,
    };
    setUser(sessionUser);
    saveSession(sessionUser);
    return { ok: true };
  }, []);

  const logout = useCallback(() => {
    setUser(null);
    saveSession(null);
  }, []);

  const operatorEmail = user?.email ?? 'ti@anglopinda.com.br';

  const commitWithUndo = useCallback(
    (
      description: string,
      mutator: (draft: {
        equipments: Equipment[];
        assignments: Assignment[];
        history: HistoryEntry[];
      }) => void
    ) => {
      const snapshot = cloneStateForUndo(state, description);
      const draft = {
        equipments: structuredClone(state.equipments),
        assignments: structuredClone(state.assignments),
        history: structuredClone(state.history),
      };
      mutator(draft);
      const next: PersistedAppState = {
        ...draft,
        undoStack: [snapshot, ...state.undoStack].slice(0, 15),
      };
      persistNext(next);
    },
    [state, persistNext]
  );

  const undoLastAction = useCallback((): { ok: boolean; description?: string } => {
    if (state.undoStack.length === 0) {
      return { ok: false };
    }
    const [latest, ...rest] = state.undoStack;
    const next: PersistedAppState = {
      equipments: latest.equipments,
      assignments: latest.assignments,
      history: latest.history,
      undoStack: rest,
    };
    persistNext(next);
    return { ok: true, description: latest.description };
  }, [state.undoStack, persistNext]);

  const batchCreateEquipments = useCallback(
    (
      type: EquipmentType,
      startNum: number,
      endNum: number,
      model: string
    ): { created: number; skipped: number; error?: string } => {
      if (Number.isNaN(startNum) || Number.isNaN(endNum) || startNum < 1 || startNum > endNum) {
        return {
          created: 0,
          skipped: 0,
          error: 'Informe um intervalo válido a partir de 001 (inicial menor ou igual ao final).',
        };
      }
      if (endNum - startNum + 1 > 5000) {
        return {
          created: 0,
          skipped: 0,
          error: 'Para manter o navegador rápido, gere no máximo 5.000 itens por lote.',
        };
      }
      const existingIds = new Set(state.equipments.map((e) => e.id));
      const now = new Date().toISOString();
      const newItems: Equipment[] = [];
      let skipped = 0;

      for (let n = startNum; n <= endNum; n++) {
        const code = formatCode3(n);
        const id = makeEquipmentId(type, code);
        if (existingIds.has(id)) {
          skipped++;
          continue;
        }
        newItems.push({
          id,
          code,
          type,
          status: 'available',
          model:
            model.trim() ||
            (type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
          serialNumber: `ANGLO-${id}`,
          currentAssignmentId: null,
          fixedOwnerAssignmentId: null,
          linkedReserveEquipmentId: null,
          notes: '',
          createdAt: now,
          updatedAt: now,
        });
      }

      if (newItems.length === 0) {
        return { created: 0, skipped };
      }

      const label = type === 'chromebook' ? 'Chromebooks' : 'Carregadores';
      commitWithUndo(
        `Cadastro em lote de ${newItems.length} ${label} (${formatCode3(startNum)}–${formatCode3(endNum)})`,
        (draft) => {
          draft.equipments.push(...newItems);
          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'batch_created',
            equipmentId: newItems[0].id,
            details: `Cadastro em lote: ${newItems.length} ${label} de ${formatCode3(startNum)} até ${formatCode3(endNum)}.`,
            operator: operatorEmail,
          });
        }
      );

      return { created: newItems.length, skipped };
    },
    [state.equipments, commitWithUndo, operatorEmail]
  );

  const createSingleEquipment = useCallback(
    (
      type: EquipmentType,
      rawCode: string,
      model: string,
      serialNumber: string,
      notes: string
    ): { ok: boolean; equipment?: Equipment; error?: string } => {
      const code = formatCode3(rawCode);
      const num = parseInt(code, 10);
      if (!code || Number.isNaN(num) || num < 1) {
        return { ok: false, error: 'Informe um código numérico válido (a partir de 001).' };
      }
      const id = makeEquipmentId(type, code);
      if (state.equipments.some((e) => e.id === id)) {
        return { ok: false, error: `O item ${id} já está cadastrado no inventário.` };
      }
      const now = new Date().toISOString();
      const created: Equipment = {
        id,
        code,
        type,
        status: 'available',
        model:
          model.trim() ||
          (type === 'chromebook' ? 'Chromebook Escolar' : 'Carregador USB-C'),
        serialNumber: serialNumber.trim() || `ANGLO-${id}`,
        currentAssignmentId: null,
        fixedOwnerAssignmentId: null,
        linkedReserveEquipmentId: null,
        notes: notes.trim(),
        createdAt: now,
        updatedAt: now,
      };

      commitWithUndo(`Cadastro de ${getEquipmentLabel(created)}`, (draft) => {
        draft.equipments.push(created);
        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'created',
          equipmentId: created.id,
          details: `Equipamento ${getEquipmentLabel(created)} cadastrado no inventário.`,
          operator: operatorEmail,
        });
      });

      return { ok: true, equipment: created };
    },
    [state.equipments, commitWithUndo, operatorEmail]
  );

  const deliverEquipment = useCallback(
    (payload: DeliveryPayload): { ok: boolean; error?: string; assignmentId?: string } => {
      const code = formatCode3(payload.equipmentCode);
      const num = parseInt(code, 10);
      if (!code || Number.isNaN(num) || num < 1) {
        return { ok: false, error: 'Informe um código de Chromebook válido.' };
      }
      if (!payload.borrowerName.trim()) {
        return { ok: false, error: 'Informe o nome da pessoa que está retirando o equipamento.' };
      }

      const eqId = makeEquipmentId('chromebook', code);
      const existingEq = state.equipments.find((e) => e.id === eqId);

      if (existingEq && existingEq.status !== 'available') {
        const holder = state.assignments.find((a) => a.id === existingEq.currentAssignmentId);
        const holderInfo = holder ? ` (${holder.borrowerName})` : '';
        return {
          ok: false,
          error: `Bloqueado: ${getEquipmentLabel(existingEq)} não está disponível (${existingEq.status === 'maintenance' ? 'Em Manutenção' : 'já emprestado'}${holderInfo}).`,
        };
      }

      let chargerId: string | null = null;
      if (payload.chargerCode && payload.chargerCode.trim()) {
        const chCode = formatCode3(payload.chargerCode);
        const chNum = parseInt(chCode, 10);
        if (!chCode || Number.isNaN(chNum) || chNum < 1) {
          return { ok: false, error: 'Código do carregador inválido.' };
        }
        chargerId = makeEquipmentId('charger', chCode);
        const existingCharger = state.equipments.find((e) => e.id === chargerId);
        if (existingCharger && existingCharger.status !== 'available') {
          const chHolder = state.assignments.find(
            (a) => a.id === existingCharger.currentAssignmentId
          );
          return {
            ok: false,
            error: `Bloqueado: Carregador ${chCode} já está vinculado ou em manutenção${chHolder ? ` (${chHolder.borrowerName})` : ''}.`,
          };
        }
      }

      let linkedFixedEqId: string | null = null;
      if (payload.mode === 'reserve' && payload.reason === 'fixed_broken') {
        if (!payload.linkedFixedCode || !payload.linkedFixedCode.trim()) {
          return {
            ok: false,
            error:
              'Para o motivo "Fixo quebrou / Manutenção", informe o código do Chromebook Fixo que entrará em manutenção.',
          };
        }
        const fixedCode = formatCode3(payload.linkedFixedCode);
        const candidateFixedId = makeEquipmentId('chromebook', fixedCode);
        const fixedEq = state.equipments.find((e) => e.id === candidateFixedId);
        if (!fixedEq) {
          return {
            ok: false,
            error: `Chromebook Fixo ${fixedCode} não foi encontrado no inventário.`,
          };
        }
        if (fixedEq.id === eqId) {
          return {
            ok: false,
            error: 'O Chromebook Reserva não pode ter o mesmo código do Chromebook Fixo.',
          };
        }
        if (fixedEq.status !== 'fixed_in_use') {
          return {
            ok: false,
            error: `O Chrome ${fixedCode} não está marcado como "Fixo em Uso" no momento.`,
          };
        }
        linkedFixedEqId = fixedEq.id;
      }

      const now = new Date().toISOString();
      const assignmentId = createId('asg');
      const targetStatus = payload.mode === 'fixed' ? 'fixed_in_use' : 'reserve_in_use';
      const reason: LoanReason =
        payload.mode === 'fixed'
          ? 'fixed_kit'
          : payload.reason ?? 'class_single';

      commitWithUndo(
        `Entrega de Chrome ${code} (${payload.mode === 'fixed' ? 'Fixo' : 'Reserva'}) para ${payload.borrowerName.trim()}`,
        (draft) => {
          let eq = draft.equipments.find((e) => e.id === eqId);
          if (!eq) {
            eq = {
              id: eqId,
              code,
              type: 'chromebook',
              status: targetStatus,
              model: 'Chromebook Escolar',
              serialNumber: `ANGLO-${eqId}`,
              currentAssignmentId: assignmentId,
              fixedOwnerAssignmentId: payload.mode === 'fixed' ? assignmentId : null,
              linkedReserveEquipmentId: null,
              notes: '',
              createdAt: now,
              updatedAt: now,
            };
            draft.equipments.push(eq);
          } else {
            eq.status = targetStatus;
            eq.currentAssignmentId = assignmentId;
            if (payload.mode === 'fixed') {
              eq.fixedOwnerAssignmentId = assignmentId;
            }
            eq.updatedAt = now;
          }

          if (chargerId) {
            const chCode = formatCode3(payload.chargerCode ?? '');
            let ch = draft.equipments.find((e) => e.id === chargerId);
            if (!ch) {
              ch = {
                id: chargerId,
                code: chCode,
                type: 'charger',
                status: targetStatus,
                model: 'Carregador USB-C',
                serialNumber: `ANGLO-${chargerId}`,
                currentAssignmentId: assignmentId,
                fixedOwnerAssignmentId: payload.mode === 'fixed' ? assignmentId : null,
                linkedReserveEquipmentId: null,
                notes: '',
                createdAt: now,
                updatedAt: now,
              };
              draft.equipments.push(ch);
            } else {
              ch.status = targetStatus;
              ch.currentAssignmentId = assignmentId;
              if (payload.mode === 'fixed') {
                ch.fixedOwnerAssignmentId = assignmentId;
              }
              ch.updatedAt = now;
            }
          }

          if (linkedFixedEqId) {
            const fixedEq = draft.equipments.find((e) => e.id === linkedFixedEqId);
            if (fixedEq) {
              fixedEq.status = 'maintenance';
              fixedEq.linkedReserveEquipmentId = eqId;
              fixedEq.fixedOwnerAssignmentId =
                fixedEq.fixedOwnerAssignmentId ?? fixedEq.currentAssignmentId;
              fixedEq.updatedAt = now;

              draft.history.unshift({
                id: createId('hist'),
                timestamp: now,
                action: 'sent_maintenance',
                equipmentId: fixedEq.id,
                borrowerName: payload.borrowerName.trim(),
                details: `Chrome Fixo ${fixedEq.code} movido automaticamente para Manutenção (vínculo com Reserva ${code}).`,
                operator: operatorEmail,
              });
            }
          }

          const newAssignment: Assignment = {
            id: assignmentId,
            mode: payload.mode,
            equipmentId: eqId,
            chargerId,
            borrowerName: payload.borrowerName.trim(),
            ra: (payload.ra ?? '').trim(),
            classOrSector: (payload.classOrSector ?? '').trim(),
            profile: payload.profile ?? '',
            photoDataUrl: payload.photoDataUrl ?? null,
            signatureDataUrl: payload.signatureDataUrl ?? null,
            signatureTimestamp: payload.signatureDataUrl ? now : null,
            notes: (payload.notes ?? '').trim(),
            reason,
            linkedFixedEquipmentId: linkedFixedEqId,
            deliveredAt: now,
            returnedAt: null,
            active: true,
            deliveredBy: operatorEmail,
          };

          draft.assignments.unshift(newAssignment);

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: payload.mode === 'fixed' ? 'fixed_assigned' : 'reserve_assigned',
            equipmentId: eqId,
            chargerId,
            borrowerName: newAssignment.borrowerName,
            details: `${payload.mode === 'fixed' ? 'Entrega de Kit Fixo' : 'Empréstimo Reserva'} — Chrome ${code}${chargerId ? ` + Carregador ${formatCode3(chargerId)}` : ''} para ${newAssignment.borrowerName}${linkedFixedEqId ? ` (substituindo Fixo ${formatCode3(linkedFixedEqId)})` : ''}.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true, assignmentId };
    },
    [state.equipments, state.assignments, commitWithUndo, operatorEmail]
  );

  /**
   * Devolve uma reserva e, se vinculada a um Fixo em manutenção, restaura o Fixo para o dono original.
   */
  const returnReserveAndRestoreFixed = useCallback(
    (reserveEquipmentId: string, alsoRestoreFixed = true): { ok: boolean; error?: string } => {
      const reserveEq = state.equipments.find((e) => e.id === reserveEquipmentId);
      if (!reserveEq || !reserveEq.currentAssignmentId) {
        return { ok: false, error: 'Equipamento ou vínculo ativo não encontrado.' };
      }

      const activeAsg = state.assignments.find((a) => a.id === reserveEq.currentAssignmentId);
      if (!activeAsg) {
        return { ok: false, error: 'Registro de entrega não localizado.' };
      }

      const now = new Date().toISOString();
      const linkedFixedId = activeAsg.linkedFixedEquipmentId;

      commitWithUndo(
        alsoRestoreFixed && linkedFixedId
          ? `Devolução do Reserva ${reserveEq.code} e retorno do Fixo ${formatCode3(linkedFixedId)}`
          : `Devolução de ${getEquipmentLabel(reserveEq)} (${activeAsg.borrowerName})`,
        (draft) => {
          const rEq = draft.equipments.find((e) => e.id === reserveEq.id);
          if (rEq) {
            rEq.status = 'available';
            rEq.currentAssignmentId = null;
            if (rEq.fixedOwnerAssignmentId === activeAsg.id) {
              rEq.fixedOwnerAssignmentId = null;
            }
            rEq.updatedAt = now;
          }

          if (activeAsg.chargerId) {
            const ch = draft.equipments.find((e) => e.id === activeAsg.chargerId);
            if (ch && ch.currentAssignmentId === activeAsg.id) {
              ch.status = 'available';
              ch.currentAssignmentId = null;
              if (ch.fixedOwnerAssignmentId === activeAsg.id) {
                ch.fixedOwnerAssignmentId = null;
              }
              ch.updatedAt = now;
            }
          }

          const asg = draft.assignments.find((a) => a.id === activeAsg.id);
          if (asg) {
            asg.active = false;
            asg.returnedAt = now;
          }

          if (linkedFixedId) {
            const fixedEq = draft.equipments.find((e) => e.id === linkedFixedId);
            if (fixedEq) {
              fixedEq.linkedReserveEquipmentId = null;
              if (alsoRestoreFixed) {
                fixedEq.status = 'fixed_in_use';
                fixedEq.currentAssignmentId = fixedEq.fixedOwnerAssignmentId;
                fixedEq.updatedAt = now;

                draft.history.unshift({
                  id: createId('hist'),
                  timestamp: now,
                  action: 'reserve_returned_fixed_restored',
                  equipmentId: fixedEq.id,
                  borrowerName: activeAsg.borrowerName,
                  details: `Reserva ${reserveEq.code} devolvido e Kit Fixo ${fixedEq.code} retornado da manutenção para ${activeAsg.borrowerName}.`,
                  operator: operatorEmail,
                });
              }
            }
          }

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'returned',
            equipmentId: reserveEq.id,
            chargerId: activeAsg.chargerId,
            borrowerName: activeAsg.borrowerName,
            details: `Devolução de ${getEquipmentLabel(reserveEq)}${activeAsg.chargerId ? ` + Carregador ${formatCode3(activeAsg.chargerId)}` : ''} por ${activeAsg.borrowerName}.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true };
    },
    [state.equipments, state.assignments, commitWithUndo, operatorEmail]
  );

  const sendToMaintenance = useCallback(
    (equipmentId: string, reasonNote: string): { ok: boolean; error?: string } => {
      const eq = state.equipments.find((e) => e.id === equipmentId);
      if (!eq) return { ok: false, error: 'Equipamento não encontrado.' };
      if (eq.status === 'maintenance') {
        return { ok: false, error: 'Este equipamento já está em manutenção.' };
      }

      const now = new Date().toISOString();
      commitWithUndo(`Envio de ${getEquipmentLabel(eq)} para manutenção`, (draft) => {
        const target = draft.equipments.find((e) => e.id === equipmentId);
        if (!target) return;
        // Se era um reserva avulso em uso, encerra o empréstimo ao entrar em manutenção;
        // Se era kit fixo, preserva o dono original em fixedOwnerAssignmentId!
        if (target.status === 'reserve_in_use' && target.currentAssignmentId) {
          const asg = draft.assignments.find((a) => a.id === target.currentAssignmentId);
          if (asg) {
            asg.active = false;
            asg.returnedAt = now;
          }
          target.currentAssignmentId = null;
        } else if (target.status === 'fixed_in_use' && target.currentAssignmentId) {
          target.fixedOwnerAssignmentId =
            target.fixedOwnerAssignmentId ?? target.currentAssignmentId;
        }
        target.status = 'maintenance';
        if (reasonNote.trim()) {
          target.notes = reasonNote.trim();
        }
        target.updatedAt = now;

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'sent_maintenance',
          equipmentId: target.id,
          details: `Enviado para manutenção${reasonNote.trim() ? `: ${reasonNote.trim()}` : '.'}`,
          operator: operatorEmail,
        });
      });

      return { ok: true };
    },
    [state.equipments, commitWithUndo, operatorEmail]
  );

  const finishMaintenance = useCallback(
    (equipmentId: string, returnToFixedOwner = true): { ok: boolean; error?: string } => {
      const eq = state.equipments.find((e) => e.id === equipmentId);
      if (!eq) return { ok: false, error: 'Equipamento não encontrado.' };
      if (eq.status !== 'maintenance') {
        return { ok: false, error: 'Este equipamento não está em manutenção.' };
      }

      const now = new Date().toISOString();
      const hasFixedOwner =
        returnToFixedOwner &&
        eq.fixedOwnerAssignmentId &&
        state.assignments.some((a) => a.id === eq.fixedOwnerAssignmentId && a.active);

      commitWithUndo(
        `Retorno de manutenção de ${getEquipmentLabel(eq)}`,
        (draft) => {
          const target = draft.equipments.find((e) => e.id === equipmentId);
          if (!target) return;
          if (hasFixedOwner) {
            target.status = 'fixed_in_use';
            target.currentAssignmentId = target.fixedOwnerAssignmentId;
          } else {
            target.status = 'available';
            target.currentAssignmentId = null;
            target.fixedOwnerAssignmentId = null;
          }
          target.updatedAt = now;

          const owner = hasFixedOwner
            ? draft.assignments.find((a) => a.id === target.fixedOwnerAssignmentId)
            : null;

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'maintenance_finished',
            equipmentId: target.id,
            borrowerName: owner?.borrowerName,
            details: hasFixedOwner
              ? `Manutenção concluída; Chrome Fixo ${target.code} retornado para ${owner?.borrowerName}.`
              : `Manutenção concluída; ${getEquipmentLabel(target)} disponível no estoque.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true };
    },
    [state.equipments, state.assignments, commitWithUndo, operatorEmail]
  );

  const updateAssignmentDetails = useCallback(
    (payload: EditAssignmentPayload): { ok: boolean; error?: string } => {
      const targetAsg = state.assignments.find((a) => a.id === payload.assignmentId);
      if (!targetAsg) return { ok: false, error: 'Registro de entrega não encontrado.' };
      if (!payload.borrowerName.trim()) {
        return { ok: false, error: 'O nome da pessoa não pode ficar em branco.' };
      }

      let nextChargerId: string | null = null;
      if (payload.chargerCode.trim()) {
        const chCode = formatCode3(payload.chargerCode);
        const chNum = parseInt(chCode, 10);
        if (!chCode || Number.isNaN(chNum) || chNum < 1) {
          return { ok: false, error: 'Número de carregador inválido.' };
        }
        nextChargerId = makeEquipmentId('charger', chCode);
        const existingCh = state.equipments.find((e) => e.id === nextChargerId);
        if (
          existingCh &&
          existingCh.status !== 'available' &&
          existingCh.currentAssignmentId !== targetAsg.id
        ) {
          return {
            ok: false,
            error: `Carregador ${chCode} já está em uso por outro cadastro.`,
          };
        }
      }

      const now = new Date().toISOString();
      commitWithUndo(`Edição de cadastro de ${payload.borrowerName.trim()}`, (draft) => {
        const asg = draft.assignments.find((a) => a.id === payload.assignmentId);
        if (!asg) return;

        // Libera carregador anterior caso tenha mudado
        if (asg.chargerId && asg.chargerId !== nextChargerId) {
          const oldCh = draft.equipments.find((e) => e.id === asg.chargerId);
          if (oldCh && oldCh.currentAssignmentId === asg.id) {
            oldCh.status = 'available';
            oldCh.currentAssignmentId = null;
            oldCh.fixedOwnerAssignmentId = null;
            oldCh.updatedAt = now;
          }
        }

        // Vincula novo carregador se informado
        if (nextChargerId) {
          const chCode = formatCode3(payload.chargerCode);
          const chStatus = asg.mode === 'fixed' ? 'fixed_in_use' : 'reserve_in_use';
          let newCh = draft.equipments.find((e) => e.id === nextChargerId);
          if (!newCh) {
            newCh = {
              id: nextChargerId,
              code: chCode,
              type: 'charger',
              status: chStatus,
              model: 'Carregador USB-C',
              serialNumber: `ANGLO-${nextChargerId}`,
              currentAssignmentId: asg.id,
              fixedOwnerAssignmentId: asg.mode === 'fixed' ? asg.id : null,
              linkedReserveEquipmentId: null,
              notes: '',
              createdAt: now,
              updatedAt: now,
            };
            draft.equipments.push(newCh);
          } else {
            newCh.status = chStatus;
            newCh.currentAssignmentId = asg.id;
            if (asg.mode === 'fixed') newCh.fixedOwnerAssignmentId = asg.id;
            newCh.updatedAt = now;
          }
        }

        asg.borrowerName = payload.borrowerName.trim();
        asg.ra = payload.ra.trim();
        asg.classOrSector = payload.classOrSector.trim();
        asg.profile = payload.profile;
        asg.chargerId = nextChargerId;
        asg.notes = payload.notes.trim();
        asg.photoDataUrl = payload.photoDataUrl;
        asg.signatureDataUrl = payload.signatureDataUrl;
        asg.signatureTimestamp = payload.signatureDataUrl
          ? payload.signatureTimestamp ?? now
          : null;

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'edited',
          equipmentId: asg.equipmentId,
          chargerId: nextChargerId,
          borrowerName: asg.borrowerName,
          details: `Cadastro atualizado para ${asg.borrowerName} (${formatCode3(asg.equipmentId)}).`,
          operator: operatorEmail,
        });
      });

      return { ok: true };
    },
    [state.assignments, state.equipments, commitWithUndo, operatorEmail]
  );

  const deleteAssignment = useCallback(
    (assignmentId: string): { ok: boolean; error?: string } => {
      const target = state.assignments.find((a) => a.id === assignmentId);
      if (!target) {
        return { ok: false, error: 'Registro de entrega não encontrado.' };
      }

      const now = new Date().toISOString();
      commitWithUndo(
        `Exclusão do registro de ${target.borrowerName} (${formatCode3(target.equipmentId)})`,
        (draft) => {
          draft.assignments = draft.assignments.filter((a) => a.id !== assignmentId);

          const eq = draft.equipments.find((e) => e.id === target.equipmentId);
          if (eq && (eq.currentAssignmentId === assignmentId || eq.fixedOwnerAssignmentId === assignmentId)) {
            eq.status = 'available';
            eq.currentAssignmentId = null;
            eq.fixedOwnerAssignmentId = null;
            eq.linkedReserveEquipmentId = null;
            eq.updatedAt = now;
          }

          if (target.chargerId) {
            const ch = draft.equipments.find((e) => e.id === target.chargerId);
            if (ch && (ch.currentAssignmentId === assignmentId || ch.fixedOwnerAssignmentId === assignmentId)) {
              ch.status = 'available';
              ch.currentAssignmentId = null;
              ch.fixedOwnerAssignmentId = null;
              ch.updatedAt = now;
            }
          }

          if (target.linkedFixedEquipmentId) {
            const fixedEq = draft.equipments.find((e) => e.id === target.linkedFixedEquipmentId);
            if (fixedEq) {
              fixedEq.linkedReserveEquipmentId = null;
              if (fixedEq.status === 'maintenance' && fixedEq.fixedOwnerAssignmentId) {
                fixedEq.status = 'fixed_in_use';
                fixedEq.currentAssignmentId = fixedEq.fixedOwnerAssignmentId;
              }
              fixedEq.updatedAt = now;
            }
          }

          draft.history.unshift({
            id: createId('hist'),
            timestamp: now,
            action: 'edited',
            equipmentId: target.equipmentId,
            borrowerName: target.borrowerName,
            details: `Registro de entrega de ${target.borrowerName} excluído; equipamento liberado.`,
            operator: operatorEmail,
          });
        }
      );

      return { ok: true };
    },
    [state.assignments, commitWithUndo, operatorEmail]
  );

  const deleteHistoryEntry = useCallback(
    (historyId: string): { ok: boolean } => {
      const target = state.history.find((h) => h.id === historyId);
      if (!target) return { ok: false };

      commitWithUndo(`Exclusão de linha do histórico (${target.equipmentId})`, (draft) => {
        draft.history = draft.history.filter((h) => h.id !== historyId);
      });

      return { ok: true };
    },
    [state.history, commitWithUndo]
  );

  const deleteEquipments = useCallback(
    (equipmentIds: string[]): { deleted: number; error?: string } => {
      const idSet = new Set(equipmentIds);
      const targets = state.equipments.filter((e) => idSet.has(e.id));
      if (targets.length === 0) {
        return { deleted: 0, error: 'Nenhum equipamento encontrado para exclusão.' };
      }

      const now = new Date().toISOString();
      const summary =
        targets.length === 1
          ? `Exclusão de ${getEquipmentLabel(targets[0])}`
          : `Exclusão em lote de ${targets.length} equipamento(s)`;

      commitWithUndo(summary, (draft) => {
        draft.equipments = draft.equipments.filter((e) => !idSet.has(e.id));

        // Limpa referências cruzadas nos equipamentos restantes
        for (const eq of draft.equipments) {
          if (eq.linkedReserveEquipmentId && idSet.has(eq.linkedReserveEquipmentId)) {
            eq.linkedReserveEquipmentId = null;
            eq.updatedAt = now;
          }
        }

        // Remove vínculos cujo Chromebook principal foi excluído e desvincula carregadores excluídos
        draft.assignments = draft.assignments
          .filter((a) => !idSet.has(a.equipmentId))
          .map((a) => {
            const next = { ...a };
            if (next.chargerId && idSet.has(next.chargerId)) {
              next.chargerId = null;
            }
            if (next.linkedFixedEquipmentId && idSet.has(next.linkedFixedEquipmentId)) {
              next.linkedFixedEquipmentId = null;
            }
            return next;
          });

        draft.history.unshift({
          id: createId('hist'),
          timestamp: now,
          action: 'edited',
          equipmentId: targets[0].id,
          details:
            targets.length === 1
              ? `${getEquipmentLabel(targets[0])} excluído do inventário.`
              : `${targets.length} equipamentos excluídos do inventário (${targets
                  .slice(0, 5)
                  .map((t) => t.id)
                  .join(', ')}${targets.length > 5 ? '...' : ''}).`,
          operator: operatorEmail,
        });
      });

      return { deleted: targets.length };
    },
    [state.equipments, commitWithUndo, operatorEmail]
  );

  const importBackupJson = useCallback(
    (jsonText: string): { ok: boolean; error?: string } => {
      try {
        const parsed = JSON.parse(jsonText) as Partial<PersistedAppState>;
        if (!Array.isArray(parsed.equipments) || !Array.isArray(parsed.assignments)) {
          return { ok: false, error: 'Arquivo de backup inválido.' };
        }
        persistNext({
          equipments: parsed.equipments,
          assignments: parsed.assignments,
          history: Array.isArray(parsed.history) ? parsed.history : [],
          undoStack: [],
        });
        return { ok: true };
      } catch {
        return { ok: false, error: 'Não foi possível ler o arquivo JSON.' };
      }
    },
    [persistNext]
  );

  const resetDemo = useCallback(async () => {
    const next = await resetToSeedData();
    setState(next);
  }, []);

  const clearDatabase = useCallback(async () => {
    const next = await clearAllData();
    setState(next);
  }, []);

  const kpis = useMemo(() => {
    const chromebooks = state.equipments.filter((e) => e.type === 'chromebook');
    return {
      availableChromes: chromebooks.filter((e) => e.status === 'available').length,
      fixedInUse: chromebooks.filter((e) => e.status === 'fixed_in_use').length,
      reserveInUse: chromebooks.filter((e) => e.status === 'reserve_in_use').length,
      maintenance: chromebooks.filter((e) => e.status === 'maintenance').length,
      totalChromes: chromebooks.length,
      totalChargers: state.equipments.filter((e) => e.type === 'charger').length,
    };
  }, [state.equipments]);

  return {
    user,
    loading,
    equipments: state.equipments,
    assignments: state.assignments,
    history: state.history,
    undoStack: state.undoStack,
    kpis,
    login,
    logout,
    undoLastAction,
    batchCreateEquipments,
    createSingleEquipment,
    deliverEquipment,
    returnReserveAndRestoreFixed,
    sendToMaintenance,
    finishMaintenance,
    updateAssignmentDetails,
    deleteAssignment,
    deleteHistoryEntry,
    deleteEquipments,
    importBackupJson,
    resetDemo,
    clearDatabase,
  };
}
