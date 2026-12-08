import React from 'react';

interface WorkspaceSkeletonProps {
  label?: string;
}

export const WorkspaceSkeleton: React.FC<WorkspaceSkeletonProps> = ({
  label = 'Carregando…',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120]"
    >
      <span className="sr-only">{label}</span>
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D1424] lg:block">
        <div className="h-8 w-36 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-10 w-full animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800/70"
            />
          ))}
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-5 py-8 sm:px-8">
        <div className="h-8 w-44 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-14 animate-pulse rounded-xl bg-white dark:bg-slate-900"
            />
          ))}
        </div>
      </main>
    </div>
  );
};
