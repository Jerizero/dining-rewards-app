import { CardProfile, PointType } from '../types';

export type CardIssuer =
  | 'Chase'
  | 'American Express'
  | 'Citi'
  | 'Capital One'
  | 'Bilt'
  | 'Wells Fargo'
  | 'US Bank'
  | 'Robinhood';

export const ISSUER_FILTERS = ['All', 'Chase', 'Amex', 'Citi', 'Capital One', 'Bilt', 'Other'] as const;
export type IssuerFilter = (typeof ISSUER_FILTERS)[number];

export interface CatalogCard {
  id: string;
  name: string;
  issuer: CardIssuer;
  diningMultiplier: number;
  rentDayMultiplier?: number;
  pointType: PointType;
}

export const CARD_CATALOG: readonly CatalogCard[] = [
  // Chase (6)
  { id: 'csr', name: 'Chase Sapphire Reserve', issuer: 'Chase', diningMultiplier: 3, pointType: 'Chase UR' },
  { id: 'csp', name: 'Chase Sapphire Preferred', issuer: 'Chase', diningMultiplier: 3, pointType: 'Chase UR' },
  { id: 'chase-cfu', name: 'Chase Freedom Unlimited', issuer: 'Chase', diningMultiplier: 1.5, pointType: 'Chase UR' },
  { id: 'chase-cff', name: 'Chase Freedom Flex', issuer: 'Chase', diningMultiplier: 3, pointType: 'Chase UR' },
  { id: 'chase-ink-cash', name: 'Chase Ink Business Cash', issuer: 'Chase', diningMultiplier: 2, pointType: 'Chase UR' },
  { id: 'chase-prime-visa', name: 'Chase Prime Visa', issuer: 'Chase', diningMultiplier: 2, pointType: 'Cash Back' },
  // American Express (5)
  { id: 'amex-gold', name: 'American Express Gold', issuer: 'American Express', diningMultiplier: 4, pointType: 'Amex MR' },
  { id: 'amex-green', name: 'American Express Green', issuer: 'American Express', diningMultiplier: 3, pointType: 'Amex MR' },
  { id: 'amex-biz-gold', name: 'American Express Business Gold', issuer: 'American Express', diningMultiplier: 4, pointType: 'Amex MR' },
  { id: 'amex-bbp', name: 'Amex Blue Business Plus', issuer: 'American Express', diningMultiplier: 2, pointType: 'Amex MR' },
  { id: 'amex-platinum', name: 'American Express Platinum', issuer: 'American Express', diningMultiplier: 1, pointType: 'Amex MR' },
  // Citi (3)
  { id: 'citi-custom-cash', name: 'Citi Custom Cash', issuer: 'Citi', diningMultiplier: 5, pointType: 'Citi TYP' },
  { id: 'citi-strata-premier', name: 'Citi Strata Premier', issuer: 'Citi', diningMultiplier: 3, pointType: 'Citi TYP' },
  { id: 'citi-double-cash', name: 'Citi Double Cash', issuer: 'Citi', diningMultiplier: 2, pointType: 'Cash Back' },
  // Capital One (4)
  { id: 'capone-savor', name: 'Capital One Savor', issuer: 'Capital One', diningMultiplier: 4, pointType: 'CapOne Miles' },
  { id: 'capone-savor-one', name: 'Capital One SavorOne', issuer: 'Capital One', diningMultiplier: 3, pointType: 'CapOne Miles' },
  { id: 'capone-vx', name: 'Capital One Venture X', issuer: 'Capital One', diningMultiplier: 2, pointType: 'CapOne Miles' },
  { id: 'capone-venture', name: 'Capital One Venture', issuer: 'Capital One', diningMultiplier: 2, pointType: 'CapOne Miles' },
  // Bilt (1)
  { id: 'bilt', name: 'Bilt Mastercard', issuer: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points' },
  // Wells Fargo (2)
  { id: 'wf-autograph', name: 'Wells Fargo Autograph', issuer: 'Wells Fargo', diningMultiplier: 3, pointType: 'Cash Back' },
  { id: 'wf-autograph-journey', name: 'Wells Fargo Autograph Journey', issuer: 'Wells Fargo', diningMultiplier: 4, pointType: 'Cash Back' },
  // US Bank (2)
  { id: 'usbank-altitude-go', name: 'US Bank Altitude Go', issuer: 'US Bank', diningMultiplier: 4, pointType: 'Cash Back' },
  { id: 'usbank-altitude-reserve', name: 'US Bank Altitude Reserve', issuer: 'US Bank', diningMultiplier: 3, pointType: 'Cash Back' },
  // Robinhood (1)
  { id: 'robinhood', name: 'Robinhood Gold Card', issuer: 'Robinhood', diningMultiplier: 3, pointType: 'Cash Back' },
];

const CATALOG_BY_ID = new Map<string, CatalogCard>(CARD_CATALOG.map((card) => [card.id, card]));

function mapIssuerToFilter(issuer: CardIssuer): IssuerFilter {
  if (issuer === 'American Express') return 'Amex';
  if (issuer === 'Chase' || issuer === 'Citi' || issuer === 'Capital One' || issuer === 'Bilt') return issuer;
  return 'Other';
}

export function getCardIssuerFilter(card: Pick<CardProfile, 'id' | 'name' | 'pointType'> & { issuer?: CardIssuer }): IssuerFilter {
  if (card.issuer) return mapIssuerToFilter(card.issuer);
  const catalogMatch = CATALOG_BY_ID.get(card.id);
  if (catalogMatch) return mapIssuerToFilter(catalogMatch.issuer);
  const haystack = `${card.name} ${card.pointType}`.toLowerCase();
  if (haystack.includes('chase')) return 'Chase';
  if (haystack.includes('amex') || haystack.includes('american express')) return 'Amex';
  if (haystack.includes('citi')) return 'Citi';
  if (haystack.includes('capital one') || haystack.includes('capone')) return 'Capital One';
  if (haystack.includes('bilt')) return 'Bilt';
  return 'Other';
}

export function matchesCardFilter(
  card: Pick<CardProfile, 'id' | 'name' | 'pointType'> & { issuer?: CardIssuer },
  query: string,
  issuerFilter: IssuerFilter
): boolean {
  const cardIssuerFilter = getCardIssuerFilter(card);
  if (issuerFilter !== 'All' && cardIssuerFilter !== issuerFilter) return false;
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  const catalogIssuer = card.issuer ?? CATALOG_BY_ID.get(card.id)?.issuer ?? '';
  const searchText = `${card.name} ${catalogIssuer} ${cardIssuerFilter} ${card.pointType}`.toLowerCase();
  return trimmed.split(/\s+/).every((token) => searchText.includes(token));
}
