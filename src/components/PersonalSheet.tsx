import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface PersonalSheetProps {
  titleId: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
}

/** Bottom sheet for the visit screens. Mount it to open it. */
export const PersonalSheet: React.FC<PersonalSheetProps> = ({
  titleId,
  title,
  closeLabel,
  onClose,
  children,
  footer,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const { backdropProps } = useDialogA11y({
    isOpen: true,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      {...backdropProps}
      className="personal fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center sm:p-4"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="sheet-rise flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-xl border border-rule bg-paper text-ink focus:outline-none sm:max-w-lg sm:rounded-xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-rule py-1 pl-4 pr-1">
          <h2 id={titleId} className="min-w-0 py-2 font-display text-xl leading-6 text-balance wrap-break-word">
            {title}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="btn-personal shrink-0"
            data-quiet=""
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-rule px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {footer}
        </div>
      </div>
    </div>
  );
};
