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
      className="flex min-h-screen bg-[#F5F3EE] dark:bg-[#0E1116]"
    >
      <span className="sr-only">{label}</span>
      <aside className="hidden w-60 shrink-0 bg-[#0B1F3A] p-4 dark:border-r dark:border-[#1E2530] dark:bg-[#090C11] lg:block">
        <div className="h-8 w-36 animate-pulse rounded-lg bg-white/10" />
        <div className="mt-6 space-y-2">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-10 w-full animate-pulse rounded-lg bg-white/[0.07]"
            />
          ))}
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-5 py-8 sm:px-8">
        <div className="h-8 w-44 animate-pulse rounded-lg bg-[#E4DFD6] dark:bg-[#1C222D]" />
        <div className="h-40 animate-pulse rounded-xl border border-[#E4DFD6] bg-white dark:border-[#242B37] dark:bg-[#151921]" />
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-14 animate-pulse rounded-xl border border-[#E4DFD6] bg-white dark:border-[#242B37] dark:bg-[#151921]"
            />
          ))}
        </div>
      </main>
    </div>
  );
};
