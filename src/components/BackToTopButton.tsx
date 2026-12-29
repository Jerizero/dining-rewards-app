import React, { useEffect, useState, type RefObject } from 'react';
import { ChevronUp } from 'lucide-react';

export const BACK_TO_TOP_SCROLL_THRESHOLD = 600;

interface BackToTopButtonProps {
  hasUndoToast?: boolean;
  hidden?: boolean;
  focusTargetRef?: RefObject<HTMLElement | null>;
}

export const BackToTopButton: React.FC<BackToTopButtonProps> = ({
  hasUndoToast = false,
  hidden = false,
  focusTargetRef,
}) => {
  const [visible, setVisible] = useState(
    () => typeof window !== 'undefined' && window.scrollY > BACK_TO_TOP_SCROLL_THRESHOLD
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScroll = () => {
      const next = window.scrollY > BACK_TO_TOP_SCROLL_THRESHOLD;
      setVisible((prev) => (prev === next ? prev : next));
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  if (!visible || hidden) {
    return null;
  }

  const handleClick = () => {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
    const target = focusTargetRef?.current;
    if (target && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-back-to-top
      className={`fixed right-4 sm:right-6 ${
        hasUndoToast ? 'bottom-24' : 'bottom-6'
      } z-30 inline-flex items-center gap-1.5 px-3.5 py-2 min-h-9 text-xs font-medium text-slate-200 bg-[#161e2e]/95 hover:bg-slate-800 hover:text-white border border-slate-700/80 rounded-full shadow-lg backdrop-blur-md transition-[color,background-color,bottom,transform] duration-150 motion-safe:active:scale-95 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400`}
    >
      <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
      <span>Back to top</span>
    </button>
  );
};
