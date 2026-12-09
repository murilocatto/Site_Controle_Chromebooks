import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  FileSpreadsheet,
  Laptop,
  Moon,
  Package,
  PlugZap,
  Plus,
  Repeat,
  Search,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useDialogFocus } from '../shared/components/useDialogFocus';
import type { Assignment, Equipment } from '../types';
import {
  compareEquipmentCodes,
  getEquipmentLabel,
  getStatusBadgeClasses,
  getStatusLabel,
} from '../utils/formatters';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  equipments: Equipment[];
  assignments: Assignment[];
  isDark: boolean;
  onToggleTheme: () => void;
  onSelectEquipment: (eq: Equipment) => void;
  onQuickAction: (
    action: 'new_fixed' | 'new_reserve' | 'inventory' | 'reports'
  ) => void;
}

interface PaletteItem {
  id: string;
  group: 'Ações rápidas' | 'Equipamentos' | 'Pessoas com equipamento';
  title: string;
  subtitle?: string;
  badge?: { label: string; classes: string };
  icon: React.ReactNode;
  onSelect: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = (props) => {
  if (!props.open) return null;
  return <CommandPaletteDialog {...props} />;
};

const CommandPaletteDialog: React.FC<CommandPaletteProps> = ({
  onClose,
  equipments,
  assignments,
  isDark,
  onToggleTheme,
  onSelectEquipment,
  onQuickAction,
}) => {
  const dialogRef = useDialogFocus({ open: true, onClose });
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const equipmentById = useMemo(
    () => new Map(equipments.map((item) => [item.id, item])),
    [equipments]
  );

  const assignmentById = useMemo(
    () => new Map(assignments.map((item) => [item.id, item])),
    [assignments]
  );

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: PaletteItem[] = [
      {
        id: 'act-fixed',
        group: 'Ações rápidas',
        title: 'Entregar kit fixo',
        subtitle: 'Abrir formulário de entrega anual com termo',
        icon: <Plus className="h-4 w-4 text-ink" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onQuickAction('new_fixed');
        },
      },
      {
        id: 'act-reserve',
        group: 'Ações rápidas',
        title: 'Emprestar reserva',
        subtitle: 'Empréstimo diário ou substituição de manutenção',
        icon: <Repeat className="h-4 w-4 text-ink" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onQuickAction('new_reserve');
        },
      },
      {
        id: 'act-inventory',
        group: 'Ações rápidas',
        title: 'Abrir inventário',
        subtitle: 'Consultar Chromebooks, carregadores e WMAC',
        icon: <Package className="h-4 w-4 text-ink-2" aria-hidden="true" />,
        onSelect: () => {
          onClose();
          onQuickAction('inventory');
        },
      },
      {
        id: 'act-reports',
        group: 'Ações rápidas',
        title: 'Abrir relatórios e contratos',
        subtitle: 'Exportar PDF, ZIP e planilhas Excel',
        icon: (
          <FileSpreadsheet
            className="h-4 w-4 text-ink-2"
            aria-hidden="true"
          />
        ),
        onSelect: () => {
          onClose();
          onQuickAction('reports');
        },
      },
      {
        id: 'act-theme',
        group: 'Ações rápidas',
        title: isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro',
        subtitle: 'Alternar aparência do painel',
        icon: isDark ? (
          <Sun className="h-4 w-4 text-ink-2" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4 text-ink-2" aria-hidden="true" />
        ),
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
    ];

    if (!q) {
      const recentActive = assignments
        .filter((a) => a.active)
        .slice(0, 4)
        .map<PaletteItem | null>((asg) => {
          const eq = equipmentById.get(asg.equipmentId);
          if (!eq) return null;
          return {
            id: `asg-${asg.id}`,
            group: 'Pessoas com equipamento',
            title: asg.borrowerName,
            subtitle: `${getEquipmentLabel(eq)}${asg.classOrSector ? ` · ${asg.classOrSector}` : ''}`,
            badge: {
              label: getStatusLabel(eq.status),
              classes: getStatusBadgeClasses(eq.status),
            },
            icon: <User className="h-4 w-4 text-ink-2" aria-hidden="true" />,
            onSelect: () => {
              onClose();
              onSelectEquipment(eq);
            },
          };
        })
        .filter((item): item is PaletteItem => item !== null);

      return [...quickActions, ...recentActive];
    }

    const matchedActions = quickActions.filter(
      (a) => a.title.toLowerCase().includes(q) || (a.subtitle?.toLowerCase().includes(q) ?? false)
    );

    const matchedPeople: PaletteItem[] = assignments
      .filter(
        (a) =>
          a.active &&
          (a.borrowerName.toLowerCase().includes(q) ||
            a.ra.toLowerCase().includes(q) ||
            a.classOrSector.toLowerCase().includes(q))
      )
      .slice(0, 6)
      .map<PaletteItem | null>((asg) => {
        const eq = equipmentById.get(asg.equipmentId);
        if (!eq) return null;
        return {
          id: `asg-${asg.id}`,
          group: 'Pessoas com equipamento',
          title: asg.borrowerName,
          subtitle: `${getEquipmentLabel(eq)}${asg.classOrSector ? ` · ${asg.classOrSector}` : ''}${asg.ra ? ` · RA ${asg.ra}` : ''}`,
          badge: {
            label: getStatusLabel(eq.status),
            classes: getStatusBadgeClasses(eq.status),
          },
          icon: <User className="h-4 w-4 text-ink-2" aria-hidden="true" />,
          onSelect: () => {
            onClose();
            onSelectEquipment(eq);
          },
        };
      })
      .filter((item): item is PaletteItem => item !== null);

    const matchedEquipments: PaletteItem[] = [...equipments]
      .filter((eq) => {
        const asg = eq.currentAssignmentId
          ? assignmentById.get(eq.currentAssignmentId)
          : eq.fixedOwnerAssignmentId
            ? assignmentById.get(eq.fixedOwnerAssignmentId)
            : undefined;
        return (
          eq.code.toLowerCase().includes(q) ||
          eq.serialNumber.toLowerCase().includes(q) ||
          (eq.wmac ?? '').toLowerCase().includes(q) ||
          eq.model.toLowerCase().includes(q) ||
          (asg?.borrowerName.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const aExact = a.code.toLowerCase() === q ? 0 : 1;
        const bExact = b.code.toLowerCase() === q ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        return compareEquipmentCodes(a.code, b.code);
      })
      .slice(0, 8)
      .map((eq) => {
        const asg = eq.currentAssignmentId
          ? assignmentById.get(eq.currentAssignmentId)
          : eq.fixedOwnerAssignmentId
            ? assignmentById.get(eq.fixedOwnerAssignmentId)
            : undefined;
        return {
          id: `eq-${eq.id}`,
          group: 'Equipamentos',
          title: getEquipmentLabel(eq),
          subtitle: [
            eq.model,
            asg ? `com ${asg.borrowerName}` : null,
            eq.wmac ? `WMAC ${eq.wmac}` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          badge: {
            label: getStatusLabel(eq.status),
            classes: getStatusBadgeClasses(eq.status),
          },
          icon:
            eq.type === 'chromebook' ? (
              <Laptop className="h-4 w-4 text-ink-2" aria-hidden="true" />
            ) : (
              <PlugZap className="h-4 w-4 text-ink-2" aria-hidden="true" />
            ),
          onSelect: () => {
            onClose();
            onSelectEquipment(eq);
          },
        };
      });

    return [...matchedEquipments, ...matchedPeople, ...matchedActions];
  }, [
    query,
    equipments,
    assignments,
    equipmentById,
    assignmentById,
    isDark,
    onToggleTheme,
    onClose,
    onQuickAction,
    onSelectEquipment,
  ]);

  const safeIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);

  function handleNavigation(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    const fromSearch = event.target instanceof HTMLInputElement;
    if (fromSearch && event.key === 'Enter' && items[safeIndex]) {
      event.preventDefault();
      items[safeIndex].onSelect();
      return;
    }
    if (!items.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-result]');
    const index = Array.from(buttons).findIndex(button => button === document.activeElement);
    const next = event.key === 'ArrowDown'
      ? (index + 1) % items.length
      : (index <= 0 ? items.length - 1 : index - 1);
    buttons[next]?.focus();
  }

  let renderedIndex = 0;
  const groups = Array.from(new Set(items.map((item) => item.group)));

  return (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-[3px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        onKeyDown={handleNavigation}
        role="dialog"
        aria-modal="true"
        aria-label="Busca rápida e comandos"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-overlay"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Search
            className="h-4 w-4 shrink-0 text-ink-2"
            aria-hidden="true"
          />
          <input
            data-dialog-focus
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Buscar código, aluno, RA, WMAC ou comando…"
            aria-label="Buscar equipamento, pessoa ou ação"
            className="min-h-[36px] w-full bg-transparent text-sm text-ink placeholder:text-ink-2 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar busca rápida"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-sunken hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-ink-2">
              Nenhum equipamento, aluno ou comando encontrado para &ldquo;{query}&rdquo;.
            </p>
          ) : (
            groups.map((group) => {
              const groupItems = items.filter((item) => item.group === group);
              return (
                <div key={group} className="mb-2 last:mb-0">
                  <p className="px-3 py-1.5 text-[11px] font-medium text-ink-2">
                    {group}
                  </p>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const idx = renderedIndex++;
                      const selected = idx === safeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-result
                          onFocus={() => setActiveIndex(idx)}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={item.onSelect}
                          className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                            selected
                              ? 'bg-sunken text-ink'
                              : 'text-ink-2 hover:bg-sunken'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface">
                              {item.icon}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-ink">
                                {item.title}
                              </p>
                              {item.subtitle && (
                                <p className="truncate text-xs text-ink-2">
                                  {item.subtitle}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {item.badge && (
                              <span
                                className={`rounded border px-2 py-0.5 text-[11px] font-medium ${item.badge.classes}`}
                              >
                                {item.badge.label}
                              </span>
                            )}
                            {selected && (
                              <ArrowRight
                                className="h-3.5 w-3.5 text-ink-2"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-sunken px-4 py-2 text-[11px] text-ink-2">
          <span>↑↓ navegar · Enter abrir</span>
          <span>Esc fechar</span>
        </div>
      </div>
    </div>
  );
};
