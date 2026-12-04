import React from 'react';
import { AlertCircle } from 'lucide-react';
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
          className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
        >
          <AlertCircle className="h-3 w-3" />
          {tag}
        </span>
      ))}
    </div>
  );
};
