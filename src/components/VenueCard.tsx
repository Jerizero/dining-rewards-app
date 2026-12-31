import React, { useId, useState } from 'react';
import {
  MapPin,
  Clock,
  EyeOff,
  Flag,
  CreditCard,
  ChevronDown,
  ChevronUp,
  CalendarCheck,
  Smartphone,
  Radio,
  Star,
  Check,
  ExternalLink
} from 'lucide-react';
import { ProgramBadge } from './ProgramBadge';
import { Venue, CardProfile, Recommendation, PointValuations } from '../types';
import {
  DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  isOpenNow,
  hasEstimatedHours,
  formatSchedule,
  formatDistance,
  calculateBestStack,
  getPlatformDisplayName,
  getEffectiveCardMultiplier,
  isRentDayBoosted,
  isBiltPointsCard,
  getCardShortName,
  sanitizeVenueDescription,
  formatPercent,
  formatStackEquation,
  formatMarginLabel,
  formatRewardBadge,
  getRentDayCrossoverInfo,
  isVerifiedBilt,
  clampTipPercent,
  DEFAULT_TIP_PERCENT,
  NYC_SALES_TAX_RATE,
  REFERENCE_CHECK_DOLLARS,
} from '../utils/calculator';
import { evaluateVenueFreshness } from '../utils/freshness';
import { extractRewardAlerts } from '../utils/rewardAlerts';
import { CATALOG_AS_OF, CATALOG_CHANGED_AT } from '../data/venues';
import { validateHttpUrl } from '../utils/nextActions';
import { RewardAlertDetails, RewardAlertPills } from './RewardAlerts';

interface VenueCardProps {
  venue: Venue;
  userCards: CardProfile[];
  isRentDay: boolean;
  checkDollars?: number;
  includeUnverifiedBilt?: boolean;
  valuations?: PointValuations;
  inKindCreditDiscountPct?: number;
  tipPercent?: number;
  distance?: number;
  stack?: Recommendation;
  higherOverallStack?: Recommendation;
  isOpen?: boolean;
  onHideVenue: (id: string) => void;
  onFlagVenue?: (venue: Venue) => void;
  onShowDetails?: (venue: Venue) => void;
  asOf?: string | Date;
  now?: Date;
}

export const VenueCard: React.FC<VenueCardProps> = React.memo(({
  venue,
  userCards,
  isRentDay,
  checkDollars,
  includeUnverifiedBilt = false,
  valuations,
  inKindCreditDiscountPct = DEFAULT_INKIND_CREDIT_DISCOUNT_PCT,
  tipPercent = DEFAULT_TIP_PERCENT,
  distance,
  stack: precomputedStack,
  higherOverallStack,
  isOpen,
  onHideVenue,
  onFlagVenue,
  onShowDetails,
  asOf = CATALOG_AS_OF,
  now,
}) => {
  const [expanded, setExpanded] = useState(false);
  const headingId = useId();
  const estimatedHours = hasEstimatedHours(venue);
  const open = estimatedHours ? false : (isOpen ?? isOpenNow(venue.hours, now));
  const {
    freshness,
    effectiveVerifiedAt: verifiedDate,
    termsLine,
    visibleOffers: {
      inKind: inKindVisible,
      seated: seatedVisible,
      bilt: biltVisible,
      blackbird: blackbirdVisible,
      resyRewards: resyVisible,
    },
  } = evaluateVenueFreshness(venue, asOf, now, asOf === CATALOG_AS_OF ? CATALOG_CHANGED_AT : undefined);
  const stack =
    precomputedStack ??
    calculateBestStack(venue, userCards, isRentDay, {
      asOf,
      now,
      valuations,
      checkDollars,
      inKindCreditDiscountPct,
      includeUnverifiedBilt,
      tipPercent,
    });
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue.name + ' ' + venue.address)}`;
  const safeBookingUrl = validateHttpUrl(venue.bookingUrl);
  const activeCards = userCards.filter((c) => c.enabled !== false);
  const winningCard = stack.recommendedCardId
    ? activeCards.find((c) => c.id === stack.recommendedCardId)
    : activeCards.find((c) => c.name === stack.recommendedCard);
  const usingWinningBiltCard = Boolean(
    winningCard &&
      isBiltPointsCard(winningCard) &&
      stack.primaryPlatform !== 'inKind'
  );
  const neighborhood = (venue.neighborhood || '').trim();

  const visibleProgramCount =
    Number(inKindVisible) +
    Number(seatedVisible) +
    Number(biltVisible) +
    Number(blackbirdVisible) +
    Number(resyVisible);
  const detailsButtonLabel =
    visibleProgramCount >= 2 ? 'All programs' : 'Details';
  // Determine the primary payment/claim mechanic
  const getMechanicBadge = () => {
    switch (stack.primaryPlatform) {
      case 'inKind':
        return {
          icon: <Smartphone className="w-3 h-3 text-emerald-400" aria-hidden="true" />,
          label: 'Pay In-App at Table',
          desc: 'Open inKind when check arrives, enter check #, and pay balance',
          bg: 'bg-emerald-950/60 border-emerald-800/40 text-emerald-300',
        };
      case 'Seated': {
        const requiresBooking = venue.seated?.bookingRequired === true;
        return {
          icon: requiresBooking
            ? <CalendarCheck className="w-3 h-3 text-sky-400" aria-hidden="true" />
            : <CreditCard className="w-3 h-3 text-sky-400" aria-hidden="true" />,
          label: requiresBooking ? 'Book in Seated + Linked Card' : 'Activate Monthly + Linked Card',
          desc: requiresBooking
            ? 'Book through the Seated app and pay with a linked card — third-party booking links forfeit Seated rewards'
            : 'Link a card and activate this restaurant for the month in Seated, then pay normally (no receipt upload)',
          bg: 'bg-sky-950/60 border-sky-800/40 text-sky-300',
        };
      }
      case 'Bilt': {
        const isProxy = !isVerifiedBilt(venue.bilt);
        return {
          icon: <CreditCard className="w-3 h-3 text-amber-400" aria-hidden="true" />,
          label: isProxy ? 'Confirm in Bilt App + Linked Card' : 'Swipe Any Linked Card',
          desc: isProxy
            ? 'Imported from Rewards Network proxy data. Confirm enrollment in the Bilt app, then pay with any linked card'
            : 'Automatic background earn. No in-app booking or scanning required',
          bg: 'bg-amber-950/60 border-amber-800/40 text-amber-300',
        };
      }
      case 'Blackbird':
        return {
          icon: <Radio className="w-3 h-3 text-purple-400" aria-hidden="true" />,
          label: 'NFC Puck Tap / In-App Pay',
          desc: 'Tap phone to Blackbird puck at host/table or pay via Blackbird Pay',
          bg: 'bg-purple-950/60 border-purple-800/40 text-purple-300',
        };
      case 'Resy Rewards': {
        const resyCardName = winningCard ? getCardShortName(winningCard).trim() : '';
        const resyCardPhrase = resyCardName
          ? /\bcard$/i.test(resyCardName)
            ? `your enrolled ${resyCardName}`
            : `your enrolled ${resyCardName} card`
          : 'an enrolled Amex card';
        return {
          icon: <CalendarCheck className="w-3 h-3 text-rose-400" aria-hidden="true" />,
          label: 'Book in Resy Rewards Tab',
          desc: `Book through the Resy iOS Rewards tab and pay with ${resyCardPhrase}`,
          bg: 'bg-rose-950/60 border-rose-800/40 text-rose-300',
        };
      }
      default:
        return {
          icon: <CreditCard className="w-3 h-3 text-slate-400" aria-hidden="true" />,
          label: 'Pay Directly with Card',
          desc: 'Standard dining transaction',
          bg: 'bg-slate-800/60 border-slate-700/60 text-slate-300',
        };
    }
  };

  const mechanic = getMechanicBadge();

  // JER-788: reward numbers always carry their data age and source; too-stale terms
  // are withheld instead of shown as bare numbers.
  const verifiedDateStr = typeof verifiedDate === 'string'
    ? verifiedDate
    : verifiedDate.toISOString().slice(0, 10);
  const showBiltRentDay = Boolean(
    usingWinningBiltCard && isRentDayBoosted(winningCard, isRentDay, now)
  );
  const resolvedTipPercent = clampTipPercent(tipPercent);
  const billMultiplier = 1 + NYC_SALES_TAX_RATE + resolvedTipPercent / 100;
  const effectiveTotalBillDollars =
    (stack.checkDollarsUsed ?? checkDollars ?? REFERENCE_CHECK_DOLLARS) * billMultiplier;
  const rentDayCrossover =
    stack.primaryPlatform === 'Direct Card'
      ? getRentDayCrossoverInfo(
          winningCard,
          activeCards,
          isRentDay,
          valuations,
          NYC_SALES_TAX_RATE,
          tipPercent,
          now
        )
      : null;
  const showRentDayCrossoverNote = Boolean(
    rentDayCrossover && effectiveTotalBillDollars >= rentDayCrossover.totalBillDollars - 1e-9
  );
  // Hide synthetic boilerplate descriptions and clean truncated Seated copy.
  const editorialDesc = sanitizeVenueDescription(venue.description);
  const compactTerms = freshness === 'hidden'
    ? termsLine
    : `Terms ${verifiedDateStr.slice(5, 10).replace('-', '/')}${freshness === 'muted' ? ' · re-verify' : ''}`;

  const alerts = extractRewardAlerts(stack);
  const breakdown = stack.breakdown ?? [];
  const stackEquation = formatStackEquation(stack);
  const expandedMarginSummary =
    stack.runnerUpPlatform && stack.marginVsNextPct !== undefined && stack.marginVsNextPct >= 0
      ? formatMarginLabel(stack, true)
      : null;
  const marginCueLabel =
    !higherOverallStack && stack.marginVsNextPct !== undefined && stack.marginVsNextPct >= 0 && stack.marginVsNextPct <= 2
      ? stack.isExactTie
        ? (expandedMarginSummary ?? 'Tied for best (0pp)')
        : expandedMarginSummary
          ? `Close call · ${expandedMarginSummary}`
          : null
      : null;

  const stackComponents = stack.stackComponents ?? [];

  return (
    <article
      aria-labelledby={headingId}
      tabIndex={-1}
      data-venue-item={venue.id}
      className="flex flex-col bg-[#141923] border border-slate-700/60 rounded-xl overflow-hidden shadow-sm transition-colors duration-150 hover:border-slate-500/80 focus:outline-none focus:ring-2 focus:ring-emerald-400"
    >
      {/* Top Best-Play Header Strip: tells you the highest return & action in one glance */}
      <div className="bg-[#0d131d] border-b border-slate-800/90 px-3.5 py-2.5">
        {freshness === 'hidden' ? (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-medium text-slate-400 italic">
              Reward terms withheld — re-verify before paying
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            className="w-full min-h-[44px] min-w-[44px] -m-1.5 p-1.5 rounded-lg flex items-start justify-between gap-2.5 text-left hover:bg-white/[0.04] transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <div className="flex flex-col gap-1.5 flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-xs font-mono font-bold px-2 py-0.5 rounded border shrink-0 tabular-nums ${
                    freshness === 'muted'
                      ? 'text-amber-300/90 bg-amber-500/10 border-amber-500/30'
                      : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35'
                  }`}
                >
                  {formatRewardBadge(stack)}
                </span>
                {showRentDayCrossoverNote && rentDayCrossover && (
                  <>
                    {' '}
                    <span className="text-[11px] font-medium text-amber-300/90 leading-tight">
                      {rentDayCrossover.winnerShortName} beats capped Bilt above ${rentDayCrossover.checkDollars} check
                    </span>
                  </>
                )}
                {' '}
                <span className="text-[11px] text-slate-400 font-medium">
                  {mechanic.label}
                </span>
                {marginCueLabel && (
                  <>
                    {' '}
                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                        stack.isExactTie
                          ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                      }`}
                    >
                      {marginCueLabel}
                    </span>
                  </>
                )}
              </div>
              {' '}
              <span className="text-xs font-semibold text-slate-50 leading-snug">
                {stack.directive}
              </span>
              {stackComponents.length > 0 && (
                <div
                  data-stack-pills="true"
                  className="flex flex-wrap items-center gap-1 pt-0.5"
                  aria-label="Stack breakdown"
                >
                  {stackComponents.map((comp, idx) => (
                    <React.Fragment key={`${comp.kind}-${comp.label}-${idx}`}>
                      {idx > 0 && (
                        <span className="text-[10px] font-mono text-slate-500" aria-hidden="true">
                          +
                        </span>
                      )}
                      <data
                        className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-mono font-medium leading-none ${
                          comp.rentDay
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                            : comp.unverified
                              ? 'bg-amber-950/40 border-amber-700/50 text-amber-300'
                              : comp.kind === 'platform'
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                                : comp.kind === 'bonus'
                                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                                  : 'bg-slate-800/90 border-slate-700/80 text-slate-200'
                        }`}
                      >
                        {comp.label}
                      </data>
                    </React.Fragment>
                  ))}
                </div>
              )}
              {stackEquation && (
                <>
                  {' '}
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums leading-snug wrap-break-word">
                    {stackEquation}
                  </span>
                </>
              )}
              {alerts.pills.length > 0 && (
                <>
                  {' '}
                  <RewardAlertPills pills={alerts.pills} />
                </>
              )}
            </div>
            <span className="sr-only">{`, ${venue.name} reward details`}</span>

            <span className="text-zinc-400 p-1 shrink-0" aria-hidden="true">
              {expanded ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
            </span>
          </button>
        )}

        {/* Compact secondary arbitrage callout when a competing program beats the filtered program */}
        {higherOverallStack && freshness !== 'hidden' && (
          <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 flex-wrap text-[11px]">
            <span className={freshness === 'muted' ? 'text-amber-300/80' : 'text-zinc-400'}>
              Higher offer:{' '}
              <strong className={freshness === 'muted' ? 'text-amber-200 font-semibold' : 'text-emerald-300 font-semibold'}>
                {getPlatformDisplayName(higherOverallStack.primaryPlatform)} ({formatRewardBadge(higherOverallStack)})
              </strong>
            </span>
            {onShowDetails && (
              <button
                type="button"
                onClick={() => onShowDetails(venue)}
                aria-label={`${detailsButtonLabel} for ${venue.name}`}
                className="inline-flex items-center gap-1 font-semibold text-zinc-200 hover:text-white px-2 py-0.5 rounded bg-white/[0.07] hover:bg-white/[0.12] transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {detailsButtonLabel}
              </button>
            )}
          </div>
        )}

        {/* Expandable Step-by-Step Breakdown */}
        {expanded && freshness !== 'hidden' && (
          <div className="mt-3 pt-3 border-t border-white/[0.06] space-y-2 text-xs text-zinc-300">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded border ${mechanic.bg}`}>
                {mechanic.icon}
                <span>{mechanic.label}</span>
              </span>
            </div>

            <RewardAlertDetails details={alerts.details} variant="card" />

            <p className="text-zinc-200 text-xs leading-relaxed text-pretty">
              {mechanic.desc}
            </p>

            {breakdown.length > 0 && (
              <div className="rounded-lg bg-slate-900/70 border border-slate-800/90 px-2.5 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>Stack math</span>
                  {expandedMarginSummary && (
                    <span className="normal-case font-medium text-sky-300 tabular-nums">
                      {expandedMarginSummary}
                    </span>
                  )}
                </div>
                <ul className="space-y-1">
                  {breakdown.map((layer, idx) => (
                    <li key={`${layer.kind}-${layer.label}-${idx}`} className="flex items-baseline justify-between gap-2 text-[11px]">
                      <span className="text-zinc-300 min-w-0 wrap-break-word">
                        <span className="font-medium text-slate-100">{layer.label}</span>
                        <span className="text-zinc-400"> · {layer.formula}</span>
                      </span>
                      <span className="font-mono text-emerald-300 shrink-0 tabular-nums">
                        +{formatPercent(layer.percentValue)}%
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-slate-300">Total estimated return</span>
                  <span className="font-mono text-emerald-300 tabular-nums">~{formatPercent(stack.rawPercentValue)}%</span>
                </div>
                <p className="pt-1 text-[10px] leading-relaxed text-zinc-400 tabular-nums text-pretty">
                  Effective return on total bill ({(NYC_SALES_TAX_RATE * 100).toFixed(3)}% NYC tax + {formatPercent(tipPercent)}% tip).
                  {stack.primaryPlatform === 'inKind'
                    ? ' inKind covers pre-tax F&B only; card earn applies to tax & tip.'
                    : stack.primaryPlatform === 'Seated' || stack.primaryPlatform === 'Resy Rewards'
                      ? ` ${stack.primaryPlatform} earns on pre-tax F&B only; card & Bilt earn on total bill.`
                      : ''}
                </p>
              </div>
            )}

            <div className="space-y-1">
              {stack.details
                .map((detail, idx) => (
                  <p key={idx} className="flex items-start gap-1.5 text-zinc-400 text-[11px] text-pretty">
                    <Check className="w-3.5 h-3.5 text-amber-400/90 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{detail}</span>
                  </p>
                ))}
            </div>

            <div className="pt-2.5 flex items-center justify-between border-t border-white/[0.06] text-[11px] text-zinc-400">
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-zinc-500" aria-hidden="true" />
                {estimatedHours ? 'Hours unverified' : formatSchedule(venue.hours)}
              </span>

              {onShowDetails && (
                <button
                  type="button"
                  onClick={() => onShowDetails(venue)}
                  aria-label={`${detailsButtonLabel} for ${venue.name}`}
                  className="inline-flex items-center gap-1 font-semibold text-zinc-200 hover:text-white min-h-6 min-w-6 px-2.5 py-1.5 rounded bg-white/[0.08] hover:bg-white/[0.12] transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  {detailsButtonLabel}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Card Body: Venue & Meta */}
      <div className="flex-1 flex flex-col p-3.5 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="flex-1 min-w-[180px]">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h2 id={headingId} className="leading-tight">
                {onShowDetails ? (
                  <button
                    type="button"
                    onClick={() => onShowDetails(venue)}
                    data-venue-primary-link={venue.id}
                    className="text-left font-display text-2xl tracking-wide text-slate-50 leading-tight hover:text-emerald-300 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 rounded text-balance cursor-pointer"
                    title={`View details and programs for ${venue.name}`}
                  >
                    {venue.name}
                  </button>
                ) : (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-venue-primary-link={venue.id}
                    className="text-left font-display text-2xl tracking-wide text-slate-50 leading-tight hover:text-emerald-300 underline decoration-slate-600 underline-offset-4 hover:decoration-emerald-300 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400 rounded text-balance"
                    title={`Open ${venue.name} in Google Maps`}
                  >
                    {venue.name}
                  </a>
                )}
              </h2>
              <span className="text-xs text-slate-400 font-mono font-medium">{venue.priceRange}</span>
              <span className="text-[11px] font-medium tracking-wide uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700/80">
                {venue.cuisine}
              </span>
              {venue.rating !== undefined && venue.rating > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                  <span>
                    {venue.rating.toFixed(1)}
                    {venue.reviewCount ? ` (${venue.reviewCount})` : ''}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 mt-2 text-xs text-zinc-400 flex-wrap">
              {neighborhood && (
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <MapPin className="w-3.5 h-3.5 text-amber-400/80 shrink-0" aria-hidden="true" />
                  {neighborhood}
                </span>
              )}

              {distance !== undefined && (
                <>
                  {neighborhood && <span className="text-zinc-700" aria-hidden="true">•</span>}
                  <span className="text-zinc-300 font-mono text-[11px] tabular-nums">{formatDistance(distance)}</span>
                </>
              )}

              {(neighborhood || distance !== undefined) && (
                <span className="text-zinc-700" aria-hidden="true">•</span>
              )}
              {estimatedHours ? (
                <span className="inline-flex items-center gap-1 font-medium text-slate-400">
                  <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                  Hours unverified
                </span>
              ) : (
                <span className={`inline-flex items-center gap-1.5 font-medium ${open ? 'text-emerald-400' : 'text-text-muted'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${open ? 'bg-emerald-400' : 'bg-zinc-600'}`} aria-hidden="true" />
                  {open ? 'Open Now' : 'Closed'}
                </span>
              )}
              {onShowDetails && (
                <button
                  type="button"
                  onClick={() => onShowDetails(venue)}
                  aria-label={`View details for ${venue.name}`}
                  className="inline-flex items-center gap-1 min-h-6 min-w-6 px-2 py-0.5 rounded-md border border-slate-700/80 bg-white/[0.03] text-slate-200 hover:text-emerald-300 hover:border-slate-500/80 hover:bg-white/[0.06] transition-colors duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                >
                  <span>View details</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 max-w-full">
            {onShowDetails && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${venue.name} in Google Maps`}
                title={`Open ${venue.name} in Google Maps`}
                className="inline-flex items-center gap-1 min-h-6 px-2 py-1 text-[11px] font-medium rounded-md bg-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700/70 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>Maps</span>
              </a>
            )}
            {safeBookingUrl && (
              <a
                href={safeBookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Book a table at ${venue.name}`}
                title={`Book a table at ${venue.name}`}
                className="inline-flex items-center gap-1 min-h-6 px-2 py-1 text-[11px] font-medium rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 hover:text-emerald-200 border border-emerald-500/30 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>Book</span>
                <ExternalLink className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
              </a>
            )}
            {onFlagVenue && (
              <button
                type="button"
                onClick={() => onFlagVenue(venue)}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-400 hover:text-amber-300 hover:bg-white/[0.05] rounded-lg transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
                title="Flag wrong data or improve"
                aria-label={`Flag ${venue.name}`}
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Flag</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onHideVenue(venue.id)}
              className="p-1.5 text-text-muted hover:text-zinc-300 hover:bg-white/[0.05] rounded-lg transition-[color,background-color,transform] duration-150 motion-safe:active:scale-95 shrink-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-400"
              title="Hide this place"
              aria-label={`Hide ${venue.name}`}
            >
              <EyeOff className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {editorialDesc && (
          <p className="text-xs text-zinc-400 mt-2 leading-relaxed line-clamp-2 text-pretty">
            {editorialDesc}
          </p>
        )}

        {/* Platform Offer Badges & Freshness Terms */}
        <div className="flex items-center gap-1.5 flex-wrap mt-auto pt-2.5 border-t border-slate-800/80">
          {freshness === 'hidden' ? (
            <span className="text-[11px] text-slate-400 italic">{termsLine}</span>
          ) : (
          <>
          {inKindVisible && venue.inKind && (
            <ProgramBadge
              program="inKind"
              label={`inKind ${venue.inKind.bonusPercentage}%`}
            />
          )}

          {seatedVisible && venue.seated && (() => {
            const base = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage;
            const max = venue.seated.maxRewardPercentage;
            const rateLabel = max !== undefined && max > base ? `${base}% to ${max}%` : `${base}%`;
            return (
              <ProgramBadge
                program="Seated"
                label={`Seated ${rateLabel}`}
              />
            );
          })()}

          {biltVisible && venue.bilt && (() => {
            const isProxy = !isVerifiedBilt(venue.bilt);
            const biltCardMultiplier =
              usingWinningBiltCard && winningCard
                ? getEffectiveCardMultiplier(winningCard, isRentDay, now)
                : 0;
            const rawMultText = usingWinningBiltCard && winningCard
              ? showBiltRentDay
                ? `${venue.bilt.baseMultiplier + biltCardMultiplier}x Rent Day`
                : `${venue.bilt.baseMultiplier + biltCardMultiplier}x`
              : `+${venue.bilt.baseMultiplier}x`;
            const multText = `${isProxy ? '~' : ''}${rawMultText}`;
            const tone = showBiltRentDay ? 'rent-day' : isProxy ? 'proxy' : 'default';
            return (
              <ProgramBadge
                program="Bilt"
                label={`Bilt ${multText}${isProxy ? ' · Unverified' : ''}`}
                tone={tone}
                title={isProxy ? 'Unverified Rewards Network proxy listing — confirm enrollment in the Bilt app' : undefined}
              />
            );
          })()}

          {blackbirdVisible && venue.blackbird && (
            <ProgramBadge
              program="Blackbird"
              label={`Blackbird ${venue.blackbird.flyEarn} $FLY`}
            />
          )}
          {resyVisible && venue.resyRewards && (
            <ProgramBadge
              program="Resy Rewards"
              label={`Resy Rewards +${venue.resyRewards.bonusMultiplier || 4}x MR`}
            />
          )}
          <span
            className={`ml-auto text-[10px] font-mono ${freshness === 'muted' ? 'text-amber-400' : 'text-text-muted'}`}
            title={termsLine}
          >
            {compactTerms}
          </span>
          </>
          )}
        </div>
      </div>
    </article>
  );
});

VenueCard.displayName = 'VenueCard';
