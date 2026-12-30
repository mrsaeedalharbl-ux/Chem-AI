import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface InfoTooltipProps {
  text: string;
  label?: string;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({ text, label = 'Parameter explanation' }) => {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center align-middle ms-1"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 focus:outline-none focus:ring-1 focus:ring-blue-600 rounded"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full start-1/2 -translate-x-1/2 mb-1.5 z-50 w-60 p-2.5 rounded-md bg-slate-900 dark:bg-slate-800 text-slate-50 text-[11px] leading-relaxed font-normal shadow-lg border border-slate-700 pointer-events-none text-start whitespace-normal"
        >
          {text}
        </span>
      )}
    </span>
  );
};
