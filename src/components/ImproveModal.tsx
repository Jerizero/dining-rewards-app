import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Flag, LoaderCircle, MessageSquarePlus, TriangleAlert, X } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import {
  FEEDBACK_APP_ID,
  FeedbackPayload,
  FeedbackSurface,
  MAX_TEXT_LENGTH,
  MIN_TEXT_LENGTH,
  QUICK_CHIPS_BY_SURFACE,
  buildFeedbackFallbackUrl,
  buildFeedbackPayload,
  buildFeedbackText,
  formatReportForCopy,
} from '../utils/feedback';
import { formatFeedbackTarget } from '../utils/copy';

interface ImproveModalProps {
  isOpen: boolean;
  onClose: () => void;
  app?: string;
  surface: FeedbackSurface;
  itemId: string;
  itemLabel?: string;
  itemMeta?: string;
  quickChips?: readonly string[];
  endpoint?: string;
}

interface SubmittedIssue {
  identifier: string;
  url?: string;
  title?: string;
}

const isAbortError = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'name' in err &&
  (err as { name?: unknown }).name === 'AbortError';

export function getImproveValidationError(textLength: number): string | null {
  if (textLength < MIN_TEXT_LENGTH) {
    return `Select a quick option or enter at least ${MIN_TEXT_LENGTH} characters before submitting.`;
  }
  if (textLength > MAX_TEXT_LENGTH) {
    return `Feedback must be ${MAX_TEXT_LENGTH} characters or fewer.`;
  }
  return null;
}

export const ImproveModal: React.FC<ImproveModalProps> = ({
  isOpen,
  onClose,
  app = FEEDBACK_APP_ID,
  surface,
  itemId,
  itemLabel,
  itemMeta,
  quickChips,
  endpoint = '/api/feedback',
}) => {
  const [selectedChips, setSelectedChips] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedIssue, setSubmittedIssue] = useState<SubmittedIssue | null>(null);
  const [failedState, setFailedState] = useState<{
    reason: string;
    report: string;
    fallbackUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [statusAnnouncement, setStatusAnnouncement] = useState<{ text: string; seq: number }>({
    text: '',
    seq: 0,
  });
  const [showValidation, setShowValidation] = useState(false);

  const announceStatus = (text: string) => {
    setStatusAnnouncement((prev) => ({ text, seq: prev.seq + 1 }));
  };
  const clearStatus = () => {
    setStatusAnnouncement((prev) => (prev.text ? { text: '', seq: prev.seq } : prev));
  };

  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);
  const copyButtonRef = useRef<HTMLButtonElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyAttemptIdRef = useRef(0);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chips = quickChips ?? QUICK_CHIPS_BY_SURFACE[surface];

  const cancelPendingCopy = () => {
    copyAttemptIdRef.current += 1;
    if (copyTimeoutRef.current !== null) {
      clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = null;
    }
  };

  const cancelPendingRequest = () => {
    requestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    cancelPendingCopy();
  };

  const { backdropProps } = useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
    initialFocusRef: textareaRef,
  });

  // Reset modal form state whenever opened for a new target, and cancel any pending request
  // on close, target change, or unmount.
  useEffect(() => {
    cancelPendingRequest();

    if (!isOpen) {
      setSubmitting(false);
      setSubmittedIssue(null);
      setFailedState(null);
      setCopied(false);
      setCopyFailed(false);
      clearStatus();
      setShowValidation(false);
      return () => {
        cancelPendingRequest();
      };
    }

    setSelectedChips([]);
    setNote('');
    setSubmitting(false);
    setSubmittedIssue(null);
    setFailedState(null);
    setCopied(false);
    setCopyFailed(false);
    clearStatus();
    setShowValidation(false);

    return () => {
      cancelPendingRequest();
    };
  }, [isOpen, surface, itemId]);

  useEffect(() => {
    if (!isOpen || !submittedIssue) return;
    if (doneButtonRef.current?.isConnected) {
      doneButtonRef.current.focus();
    }
  }, [isOpen, submittedIssue]);

  useEffect(() => {
    if (!isOpen || !failedState) return;
    const container = dialogRef.current;
    if (!container) return;
    const active = document.activeElement;
    if (active && container.contains(active)) return;
    if (copyButtonRef.current?.isConnected) {
      copyButtonRef.current.focus();
    } else if (submitButtonRef.current?.isConnected) {
      submitButtonRef.current.focus();
    }
  }, [isOpen, failedState]);

  if (!isOpen) return null;

  const combinedText = buildFeedbackText(selectedChips, note);
  const isTextTooShort = combinedText.length < MIN_TEXT_LENGTH;
  const isTextTooLong = combinedText.length > MAX_TEXT_LENGTH;
  const isSubmitDisabled = submitting || isTextTooLong;
  const validationError = showValidation ? getImproveValidationError(combinedText.length) : null;
  const hasValidationError = validationError !== null;

  const toggleChip = (chip: string) => {
    setSelectedChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    );
    setCopied(false);
  };

  const makeCurrentPayload = (): FeedbackPayload =>
    buildFeedbackPayload({
      app,
      surface,
      itemId,
      itemName: itemLabel,
      selectedChips,
      note,
      timestamp: new Date().toISOString(),
      url: typeof window !== 'undefined' ? window.location.href : undefined,
      viewport:
        typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : undefined,
    });

  const handleSubmit = async (e?: React.SyntheticEvent<HTMLFormElement>) => {
    if (e) e.preventDefault();
    if (submitting || abortControllerRef.current !== null) return;
    if (isTextTooShort || isTextTooLong) {
      setShowValidation(true);
      textareaRef.current?.focus();
      return;
    }

    cancelPendingRequest();
    const requestId = requestIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const payload = makeCurrentPayload();
    setShowValidation(false);
    setSubmitting(true);
    setFailedState(null);
    setSubmittedIssue(null);
    setCopied(false);
    setCopyFailed(false);
    clearStatus();

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (requestIdRef.current !== requestId) return;

      const contentType = res.headers.get('content-type') || '';
      const json = contentType.includes('application/json')
        ? ((await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: string;
            issue?: SubmittedIssue;
          } | null)
        : null;

      if (requestIdRef.current !== requestId) return;

      if (!res.ok || !json || json.ok !== true || !json.issue?.identifier) {
        const reason =
          json?.error ||
          (res.status === 404 || !contentType.includes('application/json')
            ? 'Feedback API is unavailable in this environment.'
            : `Server returned HTTP ${res.status}.`);
        setFailedState({
          reason,
          report: formatReportForCopy(payload),
          fallbackUrl: buildFeedbackFallbackUrl(payload),
        });
        return;
      }

      setSubmittedIssue(json.issue);
      announceStatus(`Submitted as ${json.issue.identifier}`);
    } catch (err) {
      if (
        requestIdRef.current !== requestId ||
        controller.signal.aborted ||
        isAbortError(err)
      ) {
        return;
      }
      setFailedState({
        reason: 'Network error while sending report.',
        report: formatReportForCopy(payload),
        fallbackUrl: buildFeedbackFallbackUrl(payload),
      });
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (requestIdRef.current === requestId) {
        setSubmitting(false);
      }
    }
  };

  const handleCopyReport = async () => {
    if (!failedState) return;
    cancelPendingCopy();
    const copyAttemptId = copyAttemptIdRef.current;
    setCopyFailed(false);
    clearStatus();

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        let timerId: ReturnType<typeof setTimeout> | null = null;
        try {
          await Promise.race([
            navigator.clipboard.writeText(failedState.report),
            new Promise<never>((_, reject) => {
              timerId = setTimeout(() => reject(new Error('Clipboard write timed out')), 500);
              copyTimeoutRef.current = timerId;
            }),
          ]);
        } finally {
          if (timerId !== null) {
            clearTimeout(timerId);
            if (copyTimeoutRef.current === timerId) {
              copyTimeoutRef.current = null;
            }
          }
        }
        if (copyAttemptIdRef.current !== copyAttemptId) return;
        setCopied(true);
        announceStatus('Copied report');
        return;
      }
    } catch {
      if (copyAttemptIdRef.current !== copyAttemptId) return;
      // Fall through to execCommand fallback below.
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    try {
      const el = document.createElement('textarea');
      el.value = failedState.report;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(el);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
      if (ok) {
        setCopied(true);
        announceStatus('Copied report');
        return;
      }
    } catch {
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
      // Fall through to honest inline notice.
    }

    setCopyFailed(true);
    announceStatus('Could not copy report. Select text above and press Cmd/Ctrl+C.');
  };

  const isVenueSurface = surface === 'venue-card';
  const targetLabel = formatFeedbackTarget(surface, itemLabel);
  const titleText = isVenueSurface ? `Flag ${targetLabel}` : 'Improve Dining Arbitrage';
  const subtitleText = isVenueSurface
    ? itemMeta || 'Report wrong hours, cuisine, or rewards info'
    : 'Report a bug, missing spot, or feature idea';

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="improve-modal-title"
      {...backdropProps}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06080C]/85 backdrop-blur-sm"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full sm:max-w-md bg-[#141923] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden focus:outline-none"
      >
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {statusAnnouncement.text ? (
            <span key={statusAnnouncement.seq}>{statusAnnouncement.text}</span>
          ) : null}
        </div>

        {/* Header */}
        <div className="px-4 py-3.5 bg-[#10141D] border-b border-slate-800/90 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="improve-modal-title"
              className="font-display text-xl tracking-wide text-slate-50 leading-tight flex items-center gap-2 truncate text-balance"
            >
              {isVenueSurface ? (
                <Flag className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
              ) : (
                <MessageSquarePlus className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{titleText}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 truncate text-pretty">{subtitleText}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close feedback modal"
            className="select-none p-2 -mr-1 -mt-1 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors duration-150 shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        {submittedIssue ? (
          <div className="p-4 space-y-4">
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/40 p-3.5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
                <Check className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                <span>
                  Submitted as{' '}
                  {submittedIssue.url ? (
                    <a
                      href={submittedIssue.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline decoration-emerald-400/60 underline-offset-2 hover:text-white inline-flex items-center gap-1 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 rounded"
                    >
                      {submittedIssue.identifier}
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  ) : (
                    submittedIssue.identifier
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed text-pretty">
                Thanks — your feedback for <span className="font-medium text-slate-100">{targetLabel}</span> has been received.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                ref={doneButtonRef}
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition-[background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <div className="p-4 space-y-3.5 overflow-y-auto">
              {/* 1-tap Quick Chips */}
              <fieldset className="border-0 p-0 m-0">
                <legend className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-2">
                  Quick options
                </legend>
                <div className="flex flex-wrap gap-2">
                  {chips.map((chip) => {
                    const active = selectedChips.includes(chip);
                    return (
                      <button
                        key={chip}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleChip(chip)}
                        className={`select-none px-3 py-1.5 rounded-lg text-xs font-medium control-toggle motion-safe:active:scale-95 min-h-[34px] inline-flex items-center gap-1.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                          active
                            ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                            : 'bg-[#0B0E14] text-slate-300 hover:text-slate-100'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 text-amber-300 shrink-0" aria-hidden="true" />}
                        <span>{chip}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Free-text note */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="improve-note-input"
                    className="text-[11px] font-medium uppercase tracking-wider text-slate-400"
                  >
                    Note {selectedChips.length > 0 ? '(optional)' : ''}
                  </label>
                  {note.length > MAX_TEXT_LENGTH - 300 && (
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {combinedText.length}/{MAX_TEXT_LENGTH}
                    </span>
                  )}
                </div>
                <textarea
                  id="improve-note-input"
                  ref={textareaRef}
                  rows={3}
                  maxLength={MAX_TEXT_LENGTH}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !submitting) {
                      e.preventDefault();
                      handleSubmit();
                    }
                  }}
                  aria-describedby={
                    hasValidationError ? 'improve-note-error improve-note-hint' : 'improve-note-hint'
                  }
                  aria-invalid={hasValidationError ? 'true' : undefined}
                  aria-required={selectedChips.length === 0 ? 'true' : undefined}
                  placeholder={
                    isVenueSurface
                      ? 'Add details (e.g. actually Thai, moved to SoHo, Bilt dropped to 3x)...'
                      : 'What is broken, missing, or annoying?'
                  }
                  className={`w-full rounded-xl bg-[#0B0E14] control-field px-3 py-2.5 text-base sm:text-sm text-slate-100 placeholder:text-text-muted focus-visible:outline-hidden focus-visible:ring-2 resize-none ${
                    hasValidationError
                      ? 'border-rose-400/70 hover:border-rose-400 focus-visible:border-rose-400 focus-visible:ring-rose-400'
                      : 'focus-visible:ring-emerald-400'
                  }`}
                />
                <p id="improve-note-hint" className="mt-1.5 text-xs text-slate-400">
                  Select a quick option above or enter at least {MIN_TEXT_LENGTH} characters.
                </p>
                {validationError && (
                  <p
                    id="improve-note-error"
                    role="alert"
                    className="mt-1.5 text-xs font-medium text-rose-300"
                  >
                    {validationError}
                  </p>
                )}
              </div>

              {/* Plain diner context line */}
              <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                <span className="truncate">
                  Feedback for: <span className="text-slate-200 font-medium">{targetLabel}</span>
                </span>
              </div>

              {/* Honest fallback notice when direct submit fails */}
              {failedState && (
                <div
                  role="alert"
                  className="rounded-xl bg-amber-950/50 border border-amber-500/50 p-3 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <TriangleAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-amber-200">
                        Could not submit directly — copy or send below
                      </p>
                      <p className="text-[11px] text-amber-200/80 mt-0.5 text-pretty">{failedState.reason}</p>
                    </div>
                  </div>

                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label="Fallback feedback report"
                    className="text-[11px] font-mono text-slate-200 bg-[#0B0E14] border border-slate-700/80 rounded-lg p-2.5 whitespace-pre-wrap wrap-break-word max-h-32 overflow-y-auto select-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    {failedState.report}
                  </pre>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      ref={copyButtonRef}
                      type="button"
                      onClick={handleCopyReport}
                      className={`select-none inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-[color,background-color,border-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        copied
                          ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-slate-100'
                      }`}
                    >
                      {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>{copied ? 'Copied report' : 'Copy report'}</span>
                    </button>

                    <a
                      href={failedState.fallbackUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/50 text-emerald-200 transition-[color,background-color,border-color] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                    >
                      <span>Open GitHub issue</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>

                    {copyFailed && (
                      <span className="text-[11px] text-amber-300">
                        Select text above and press Cmd/Ctrl+C
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 bg-[#10141D] border-t border-slate-800/90 flex items-center justify-between gap-2">
              <span className="hidden sm:inline text-[11px] text-text-muted">
                Cmd/Ctrl+Enter to send
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  Cancel
                </button>
                <button
                  ref={submitButtonRef}
                  type="submit"
                  aria-disabled={isSubmitDisabled || undefined}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold text-xs transition-[color,background-color,transform] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    isSubmitDisabled
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 motion-safe:active:scale-95'
                  }`}
                >
                  {submitting && <LoaderCircle className="w-3.5 h-3.5 motion-safe:animate-spin" aria-hidden="true" />}
                  <span>
                    {submitting ? 'Sending...' : failedState ? 'Retry submit' : 'Submit'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : null;
};
