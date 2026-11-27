// The radar's value model: what a launch would be worth, argued from the snapshot alone.
//
// The model has one idea: a protocol that records no token is priced the way the market
// already prices its launched peers. Everything else is an adjustment to that anchor,
// and every input is a field of the snapshot — TVL, category, the seven-day change, the
// day tracking began, the chains it runs on. No name is ever special-cased.
//
//   1. Comps. Every protocol whose token trades gives a ratio, market cap over TVL.
//      Ratios are winsorised to [0.01, 4] so one meme outlier cannot bend the scale,
//      and each category's median is shrunk toward the global median with weight
//      SHRINK_K: a category with many launched peers speaks for itself, a thin one
//      borrows the market's average. A category with under MIN_PEERS peers uses the
//      global median outright.
//   2. Float. A comp ratio prices the circulating supply; a launch's fully diluted
//      value is larger by the inverse of the float. FLOAT_FACTOR 2.5 states a 40%
//      launch float, the middle of the range recent DeFi launches print.
//   3. Momentum. A protocol gaining TVL is worth more than the same TVL standing
//      still, and one bleeding TVL less: factor 1 + clamp(change_7d) x GROWTH_WEIGHT.
//   4. Track record. Worth rises as a protocol proves itself with no token, peaks
//      around two to three years tracked — established, and overdue — then fades:
//      a protocol silent for five years may simply never launch. AGE_POINTS is the
//      curve, read off in the dashboard so a reader can disagree with it.
//   5. Breadth. Each chain beyond the first adds distribution a launch can sell
//      into, worth BREADTH_STEP each, capped.
//
//   implied_value_usd = TVL x comp ratio x FLOAT_FACTOR x momentum x track x breadth
//
// The board is the snapshot's watchlist (every slug, always) plus every other protocol
// that records no token and passes the same product test the watchlist states — not a
// wrapped, staked or bridged product of a token that trades, not an exchange, not a
// versioned pool of another protocol — at any size. The radar exists to find the early
// ones below the floor; the floor is where the house started reading, not where it stops.

import { farmPlan } from './farm.ts';
import { recordsNoToken, trackedDays, type Protocol, type Snapshot } from './snapshot.ts';

/** The model's stated constants. The dashboard prints them; change them and the board moves. */
export const MODEL = {
  version: 'comps-2',
  winsor_low: 0.01,
  winsor_high: 4,
  shrink_k: 4,
  min_peers: 3,
  float_factor: 2.5,
  growth_weight: 0.6,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  breadth_step: 0.02,
  breadth_max_extra_chains: 5,
} as const;

/** Track-record curve: [days tracked, factor] points, interpolated linearly between them. */
export const AGE_POINTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.78],
  [90, 0.88],
  [365, 1.0],
  [730, 1.08],
  [1095, 1.1],
  [1825, 0.98],
  [2920, 0.88],
];

/** The factor for a protocol whose record names no listing day: a slight discount for the unknown. */
export const UNKNOWN_AGE_FACTOR = 0.92;

/** One category's comp evidence: how many launched peers, their median ratio, the ratio the model uses. */
export interface CompRow {
  category: string;
  peers: number;
  median_ratio: number;
  used_ratio: number;
}

/** The whole comp table the model priced from, plus the global median it shrinks toward. */
export interface Comps {
  global_ratio: number;
  token_protocols: number;
  by_category: Map<string, CompRow>;
  table: CompRow[];
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The comp table: launched protocols' winsorised market-cap/TVL ratios, by category and overall. */
export function buildComps(snapshot: Snapshot): Comps {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  let tokenProtocols = 0;
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    tokenProtocols++;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, MODEL.winsor_low, MODEL.winsor_high);
    all.push(ratio);
    const key = p.category ?? '(uncategorised)';
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const global = median(all);
  const byCategory = new Map<string, CompRow>();
  for (const [category, ratios] of ratiosByCategory) {
    const med = median(ratios);
    const used =
      ratios.length >= MODEL.min_peers
        ? (ratios.length * med + MODEL.shrink_k * global) / (ratios.length + MODEL.shrink_k)
        : global;
    byCategory.set(category, { category, peers: ratios.length, median_ratio: round4(med), used_ratio: round4(used) });
  }
  const table = [...byCategory.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  return { global_ratio: round4(global), token_protocols: tokenProtocols, by_category: byCategory, table };
}

/** The comp ratio one protocol is priced with: its category's, or the market's when the category is thin. */
function ratioFor(comps: Comps, category: string | null): number {
  if (category === null) return comps.global_ratio;
  return comps.by_category.get(category)?.used_ratio ?? comps.global_ratio;
}

/** Momentum: the seven-day TVL change as a multiplier, clamped so one week cannot carry a valuation. */
export function momentumFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  const pct = clamp(change7d, MODEL.growth_floor_pct, MODEL.growth_cap_pct);
  return clamp(1 + (pct / 100) * MODEL.growth_weight, 0.55, 1.6);
}

/** Track record: the AGE_POINTS curve at a protocol's age; the stated unknown-age factor when it has none. */
export function trackFactor(ageDays: number | null): number {
  if (ageDays === null) return UNKNOWN_AGE_FACTOR;
  const pts = AGE_POINTS;
  if (ageDays <= pts[0]![0]) return pts[0]![1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    if (ageDays <= x1) {
      const [x0, y0] = pts[i - 1]!;
      return y0 + ((y1 - y0) * (ageDays - x0)) / (x1 - x0);
    }
  }
  return pts[pts.length - 1]![1];
}

/** Breadth: a small premium per extra chain, capped — distribution a launch can sell into. */
export function breadthFactor(chainCount: number): number {
  return 1 + MODEL.breadth_step * Math.min(Math.max(chainCount - 1, 0), MODEL.breadth_max_extra_chains);
}

/** The five factors one protocol is priced with, kept apart so the dashboard can show the working. */
export interface Factors {
  comp_ratio: number;
  float_factor: number;
  momentum: number;
  track: number;
  breadth: number;
}

/** One protocol's implied launch value and the factors that produced it. */
export function impliedValue(p: Protocol, asOf: string, comps: Comps): { implied: number; factors: Factors; ageDays: number | null } {
  const ageDays = trackedDays(asOf, p.listed_at);
  const factors: Factors = {
    comp_ratio: ratioFor(comps, p.category),
    float_factor: MODEL.float_factor,
    momentum: round4(momentumFactor(p.change_7d)),
    track: round4(trackFactor(ageDays)),
    breadth: round4(breadthFactor(p.chains.length)),
  };
  const raw = p.tvl_usd * factors.comp_ratio * factors.float_factor * factors.momentum * factors.track * factors.breadth;
  return { implied: Math.max(1, Math.round(raw)), factors, ageDays };
}

// ---------------------------------------------------------------- board membership

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped or staked product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** Names that begin with an exchange's name are that exchange's product, not a launch of their own. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
/** Categories that are a wrapped, staked or bridged product of another asset, or an exchange itself. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'Anchor BTC',
  'Decentralized BTC',
  'CEX',
]);

/**
 * The product test, stated once and applied at every size: a board row is a protocol that
 * records no token and is not a wrapped, staked or bridged product of one that trades.
 * The watchlist's members pass it by the house's own construction; this extends the same
 * reading below the floor instead of stopping at it.
 */
export function isRadarSubject(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

// ---------------------------------------------------------------- the board

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  factors: Factors;
  farm_steps: string[];
}

/** The board: every watchlist slug, plus every other radar subject, ranked by implied value. */
export function buildBoard(snapshot: Snapshot, comps: Comps): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRadarSubject(p));
  const scored = chosen.map((p) => {
    const { implied, factors, ageDays } = impliedValue(p, snapshot.as_of, comps);
    return { p, implied, factors, ageDays };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.ageDays,
    watchlist: watch.has(s.p.slug),
    implied_value_usd: s.implied,
    factors: s.factors,
    farm_steps: farmPlan(s.p, s.ageDays),
  }));
}

/** Why a board is not one the gate takes, or null: coverage, ranks, order, spread, steps, values. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) if (byRank[i]!.rank !== i + 1) return `rank ${i + 1} is ${byRank[i]!.rank}`;
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${i + 1} outvalues rank ${i}`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'every row carries the same implied value: a board that ranks nothing by value is not a ranking';
  }
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) {
    if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e12) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const step of r.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} characters`;
    }
  }
  return null;
}

// ---------------------------------------------------------------- the dashboard's data

/** A launched protocol shown beside the board as comp evidence: the market's own figures, no model. */
export interface LiveRow {
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** Everything the dashboard renders: the board, the comps it was priced from, and the model stated. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  universe_size: number;
  model: {
    version: string;
    float_factor: number;
    growth_weight: number;
    shrink_k: number;
    min_peers: number;
    winsor: [number, number];
    global_ratio: number;
    token_protocols: number;
    unknown_age_factor: number;
    age_points: ReadonlyArray<readonly [number, number]>;
  };
  comps: CompRow[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

/** The dashboard's dataset, from the same board board.json carries, so page and file cannot disagree. */
export function buildRadarData(snapshot: Snapshot, comps: Comps, board: BoardRow[]): RadarData {
  const live = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 16)
    .map((p) => ({
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
    }));
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    universe_size: snapshot.protocols.length,
    model: {
      version: MODEL.version,
      float_factor: MODEL.float_factor,
      growth_weight: MODEL.growth_weight,
      shrink_k: MODEL.shrink_k,
      min_peers: MODEL.min_peers,
      winsor: [MODEL.winsor_low, MODEL.winsor_high],
      global_ratio: comps.global_ratio,
      token_protocols: comps.token_protocols,
      unknown_age_factor: UNKNOWN_AGE_FACTOR,
      age_points: AGE_POINTS,
    },
    comps: comps.table,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    rows: board,
    live,
  };
}

/** The data.js the dashboard reads: the whole dataset as one script, no fetch, no network. */
export function dataScript(data: RadarData): string {
  return `window.RADAR=${JSON.stringify(data)};\n`;
}
