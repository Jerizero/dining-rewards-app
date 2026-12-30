# Dining Rewards Arbitrage (NYC)

Web app for finding the highest-value credit card and rewards stack across NYC restaurants participating in **inKind**, **Seated**, **Bilt Dining**, and **Blackbird**.

## Your places and visits

Save a restaurant to keep it on top, ranked by today's best reward. "I went" logs a meal in one tap, then tracks each program reward until it posts. Both live only in the browser's `localStorage`; the Visits screen can save and load a backup file. Posting windows and their sources are in `src/utils/visits.ts`.

## Development

```bash
npm install
npm run dev       # http://localhost:3030
npm run build     # Type-check + Vite production bundle
npm test          # Calculator, hours, distance & storage tests
```
