import React from 'react';
import { IncompleteTag } from '../types';

interface IncompleteTagsProps {
  tags: IncompleteTag[];
}

export const IncompleteTags: React.FC<IncompleteTagsProps> = ({ tags }) => {
  if (tags.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60"
        >
          {tag}
        </span>
      ))}
    </div>
  );
};
