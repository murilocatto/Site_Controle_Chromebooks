import React from 'react';

interface WorkspaceSkeletonProps {
  label?: string;
}

export const WorkspaceSkeleton: React.FC<WorkspaceSkeletonProps> = ({
  label = 'Carregando…',
}) => {
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen bg-white">
      <span className="sr-only">{label}</span>
      <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-[#F7F8FA] p-4 lg:block">
        <div className="h-6 w-32 animate-pulse rounded bg-slate-200" />
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-9 w-full animate-pulse rounded-lg bg-slate-200/70" />
          ))}
        </div>
      </aside>
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-5 py-8 sm:px-8">
        <div className="h-7 w-40 animate-pulse rounded bg-slate-200" />
        <div className="h-20 animate-pulse rounded-xl border border-slate-200 bg-slate-50" />
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="h-14 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      </main>
    </div>
  );
};
