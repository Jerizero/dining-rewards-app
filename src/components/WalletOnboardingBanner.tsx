import React from 'react';
import { CreditCard } from 'lucide-react';

interface WalletOnboardingBannerProps {
  onCustomize: () => void;
  onConfirmDefaults: () => void;
}

export const WalletOnboardingBanner: React.FC<WalletOnboardingBannerProps> = ({
  onCustomize,
  onConfirmDefaults,
}) => {
  return (
    <section
      aria-labelledby="wallet-onboarding-heading"
      className="w-full rounded-xl bg-[#141923] border border-blue-500/30 p-3.5 shadow-sm mb-3"
    >
      <div className="flex items-center gap-2 mb-1.5">
        <CreditCard className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
        <h2
          id="wallet-onboarding-heading"
          className="text-sm font-bold text-white leading-tight text-balance"
        >
          Using 4 default cards
        </h2>
      </div>

      <p className="text-xs text-text-muted leading-relaxed mb-3 text-pretty">
        Rewards assume Amex Gold, Bilt, Chase Sapphire Reserve, and Robinhood Gold. Pick the cards
        you carry for accurate returns.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onCustomize}
          className="min-h-9 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          Customize wallet
        </button>
        <button
          type="button"
          onClick={onConfirmDefaults}
          className="min-h-9 px-3.5 py-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 hover:text-white transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          Looks right
        </button>
      </div>
    </section>
  );
};
