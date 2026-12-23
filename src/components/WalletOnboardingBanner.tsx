import React from 'react';
import { CreditCard } from 'lucide-react';
import { CardProfile } from '../types';
import { USER_CARDS } from '../data/catalogMeta';

interface WalletOnboardingBannerProps {
  cards?: CardProfile[];
  onCustomize: () => void;
  onConfirmDefaults: () => void;
}

function getBannerHeading(activeCount: number): string {
  if (activeCount === 0) {
    return 'No active cards selected';
  }
  return `Using ${activeCount} default ${activeCount === 1 ? 'card' : 'cards'}`;
}

function getBannerSummary(activeCards: CardProfile[]): string {
  if (activeCards.length === 0) {
    return 'No cards are currently active. Customize your wallet to include card rewards alongside dining programs.';
  }

  const cardNames = activeCards.map((card) => card.name.trim()).filter(Boolean);
  if (cardNames.length === 0) {
    return 'Rewards assume your active wallet cards. Pick the cards you carry for accurate returns.';
  }

  let formattedCards: string;
  if (cardNames.length === 1) {
    formattedCards = cardNames[0];
  } else if (cardNames.length === 2) {
    formattedCards = `${cardNames[0]} and ${cardNames[1]}`;
  } else if (cardNames.length <= 4) {
    formattedCards = `${cardNames.slice(0, -1).join(', ')}, and ${cardNames[cardNames.length - 1]}`;
  } else {
    const listedNames = cardNames.slice(0, 3);
    const remainingCount = activeCards.length - listedNames.length;
    formattedCards = `${listedNames.join(', ')}, and ${remainingCount} more`;
  }

  return `Rewards assume ${formattedCards}. Pick the cards you carry for accurate returns.`;
}

export const WalletOnboardingBanner: React.FC<WalletOnboardingBannerProps> = ({
  cards = USER_CARDS,
  onCustomize,
  onConfirmDefaults,
}) => {
  const activeCards = cards.filter((card) => card.enabled !== false);
  const heading = getBannerHeading(activeCards.length);
  const summary = getBannerSummary(activeCards);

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
          {heading}
        </h2>
      </div>

      <p className="text-xs text-text-muted leading-relaxed mb-3 text-pretty">
        {summary}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onCustomize}
          className="min-h-9 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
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
