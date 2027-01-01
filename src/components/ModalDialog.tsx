import React, { RefObject, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  titleId: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  closeLabel: string;
  portal?: boolean;
  dialogRef?: RefObject<HTMLDivElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  closeButtonRef?: RefObject<HTMLButtonElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  surface?: 'default' | 'slate';
  maxWidthClassName?: string;
  headerAlign?: 'center' | 'start';
  titleClassName?: string;
  children: React.ReactNode;
}

export const ModalDialog: React.FC<ModalDialogProps> = ({
  isOpen, onClose, titleId, title, subtitle, headerActions, closeLabel, portal = false,
  dialogRef, initialFocusRef, closeButtonRef, fallbackFocusRef, surface = 'default',
  maxWidthClassName = 'sm:max-w-md', headerAlign = 'center', titleClassName,
  children,
}) => {
  const internalDialogRef = useRef<HTMLDivElement>(null);
  const resolvedDialogRef = dialogRef ?? internalDialogRef;
  const internalCloseRef = useRef<HTMLButtonElement>(null);
  const resolvedCloseRef = closeButtonRef ?? internalCloseRef;
  const { backdropProps } = useDialogA11y({ isOpen, onClose, containerRef: resolvedDialogRef, initialFocusRef: initialFocusRef ?? resolvedCloseRef, fallbackFocusRef });
  if (!isOpen) return null;

  const isSlate = surface === 'slate';
  const backdropClass = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06080C]/85 backdrop-blur-sm';
  const panelClass = `w-full ${maxWidthClassName} bg-[#141923] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl ${isSlate ? 'max-h-[90dvh]' : 'max-h-[85dvh]'} flex flex-col shadow-2xl overflow-hidden focus:outline-none`;
  const headerClass = isSlate
    ? 'shrink-0 px-4 py-3.5 bg-[#10141D] border-b border-slate-800/90 flex items-start justify-between gap-3'
    : `shrink-0 p-4 bg-[#10141D] border-b border-slate-800/90 flex ${headerAlign === 'start' ? 'items-start' : 'items-center'} justify-between gap-3`;
  const resolvedTitleClass = titleClassName ?? (isSlate
    ? 'font-display text-xl tracking-wide text-slate-50 leading-tight flex items-center gap-2 truncate text-balance'
    : 'font-display text-xl tracking-wide text-slate-50 leading-tight text-balance');
  const closeButtonClass = isSlate
    ? 'select-none p-2 -mr-1 -mt-1 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors duration-150 shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400'
    : 'select-none p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors duration-150 shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400';
  const subtitleNode = typeof subtitle === 'string' ? <p className={isSlate ? 'text-xs text-slate-400 mt-0.5 truncate text-pretty' : 'text-xs text-slate-400 mt-0.5 text-pretty'}>{subtitle}</p> : subtitle;
  const modalNode = (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} {...backdropProps} className={backdropClass}>
      <div ref={resolvedDialogRef} tabIndex={-1} className={panelClass}>
        <div className={headerClass}>
          <div className={isSlate ? 'min-w-0' : undefined}><h2 id={titleId} className={resolvedTitleClass}>{title}</h2>{subtitleNode}</div>
          {headerActions ? (
            <div className="flex items-center gap-1 shrink-0">
              {headerActions}
              <button ref={resolvedCloseRef} type="button" onClick={onClose} aria-label={closeLabel} className={closeButtonClass}><X className="w-4 h-4" aria-hidden="true" /></button>
            </div>
          ) : (
            <button ref={resolvedCloseRef} type="button" onClick={onClose} aria-label={closeLabel} className={closeButtonClass}><X className="w-4 h-4" aria-hidden="true" /></button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
  return portal ? (typeof document !== 'undefined' ? createPortal(modalNode, document.body) : null) : modalNode;
};
