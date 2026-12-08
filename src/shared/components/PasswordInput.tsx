import React, { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';

interface PasswordInputProps {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  placeholder: string;
  minLength?: number;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  showLabel: string;
  hideLabel: string;
  inputRef?: React.Ref<HTMLInputElement>;
  helperText?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  id,
  name,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  minLength = 8,
  required = true,
  disabled = false,
  invalid = false,
  describedBy,
  showLabel,
  hideLabel,
  inputRef,
  helperText,
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-slate-800">
        {label}
      </label>
      <div
        className={`relative mt-1.5 flex h-11 items-center overflow-hidden rounded-xl border bg-white focus-within:ring-2 ${
          invalid
            ? 'border-anglo-red focus-within:border-anglo-red focus-within:ring-anglo-red/25'
            : 'border-slate-400 focus-within:border-anglo-primary focus-within:ring-anglo-primary/25'
        }`}
      >
        <Lock
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          required={required}
          disabled={disabled}
          minLength={minLength}
          autoComplete={autoComplete}
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="h-full w-full border-0 bg-transparent pl-10 pr-2 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none disabled:opacity-60"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? hideLabel : showLabel}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center text-slate-700 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-anglo-navy disabled:opacity-50"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {helperText && (
        <p className="mt-1 text-xs text-slate-600">{helperText}</p>
      )}
    </div>
  );
};
