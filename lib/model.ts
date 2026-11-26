// Token Launch Radar — model "radar-2".
//
// One sealed DefiLlama snapshot in, one ranked board out. The board covers every slug on the
// snapshot's watchlist (the floor, never the ceiling) and adds the strongest pre-token protocols
// below that floor — the early rows a radar exists to find. Protocols whose token already trades
// are never ranked: they are shown apart, at the market's own value, and they do a different job
// in this model — they are the evidence the implied values are read from.
//
// The implied value of a pre-token protocol, from the snapshot's own figures only:
//
//   peers      = the tokenised protocols in the same category (market cap and TVL both recorded)
//   multiple   = the median market-cap / TVL ratio of those peers
//                (the global median when the category has fewer than MIN_PEERS peers)
//   base       = tvl_usd x multiple
//   growth     = clamp(change_7d, -60, +120) per cent;  growthMult = 1 + growth/100 x 0.5
//   maturity   = 0.6 + min(age_days, 1095)/1095 x 0.4   (age unknown: 365 days)
//   implied    = max(1, round(base x growthMult x maturity))
//
// The range beside each value swaps the median for the peers' lower and upper quartiles, so a
// reader sees the spread of what comparable launches actually trade at, not a false point of
// precision. Confidence is the peer count behind the multiple: a category with many tokenised
// peers prices its pre-token rows better than one with almost none. No protocol name is ever
// special-cased: one function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated in the dashboard so a reader can re-run the board by hand. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  min_peers: number;
  early_rows: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  min_peers: 5,
  early_rows: 160,
};

/** The model's version label: the dashboard names it and the board's rows carry its figures. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One row of board.json: the ranked board's row, in the gate's shape. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: the row plus its value range and pricing confidence. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  peer_multiple: number;
  peer_count: number;
  basis: 'category' | 'global';
  confidence: 'Deep' | 'Solid' | 'Thin';
  watchlist: boolean;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

/** What one category's tokenised peers say a unit of TVL trades for. */
export interface CategoryStat {
  category: string;
  peers: number;
  median: number;
  q1: number;
  q3: number;
}

/** A live-token protocol: it already trades, so the board shows the market's value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard renders: the board, the live set, the peer evidence and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_peers: number;
  global_median: number;
  categories: CategoryStat[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when a date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word that marks a product of another token, in any case. */
const PRODUCT_NAME = /\b(wrapped|staked|staking)\b/i;

/** Whether the board may rank a protocol: pre-token, and not a product of one that already trades. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || PRODUCT_NAME.test(p.name)) return false;
  return true;
}

/** The quantile of a sorted array, by nearest rank. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * sorted.length)));
  return sorted[at]!;
}

/** The peer evidence: per-category and global quartiles of market-cap / TVL among tokenised protocols. */
export function peerStats(snapshot: Snapshot): { byCategory: Map<string, CategoryStat>; global: CategoryStat } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const r = p.mcap_usd / p.tvl_usd;
    all.push(r);
    const key = p.category ?? 'Uncategorised';
    const list = ratios.get(key);
    if (list === undefined) ratios.set(key, [r]);
    else list.push(r);
  }
  const stat = (category: string, values: number[]): CategoryStat => {
    const s = [...values].sort((a, b) => a - b);
    return { category, peers: s.length, median: quantile(s, 0.5), q1: quantile(s, 0.25), q3: quantile(s, 0.75) };
  };
  const byCategory = new Map<string, CategoryStat>();
  for (const [key, values] of ratios) byCategory.set(key, stat(key, values));
  return { byCategory, global: stat('All categories', all) };
}

/** The multiple a protocol is priced with, its range, the peers behind it and which set priced it. */
function pricing(p: SnapshotProtocol, stats: { byCategory: Map<string, CategoryStat>; global: CategoryStat }, model: ModelConstants): { multiple: number; low: number; high: number; peers: number; basis: 'category' | 'global' } {
  const own = p.category === null ? undefined : stats.byCategory.get(p.category);
  if (own !== undefined && own.peers >= model.min_peers) {
    return { multiple: own.median, low: own.q1, high: own.q3, peers: own.peers, basis: 'category' };
  }
  return { multiple: stats.global.median, low: stats.global.q1, high: stats.global.q3, peers: stats.global.peers, basis: 'global' };
}

/** One protocol's implied value, range and multipliers under the model. */
export function impliedValue(p: SnapshotProtocol, asOf: string, stats: { byCategory: Map<string, CategoryStat>; global: CategoryStat }, model: ModelConstants): { implied: number; low: number; high: number; multiple: number; peers: number; basis: 'category' | 'global'; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const price = pricing(p, stats, model);
  const at = (multiple: number): number => Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult));
  return { implied: at(price.multiple), low: at(price.low), high: at(price.high), multiple: price.multiple, peers: price.peers, basis: price.basis, growthPct, growthMult, maturityMult, age };
}

function confidenceFor(peers: number): 'Deep' | 'Solid' | 'Thin' {
  if (peers >= 15) return 'Deep';
  if (peers >= 5) return 'Solid';
  return 'Thin';
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug on it is ranked, whatever the model thinks of it.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the floor, the largest first, capped.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, model.early_rows);
  for (const p of early) chosen.set(p.slug, p);

  const stats = peerStats(snapshot);
  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, stats, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      peer_multiple: round4(s.v.multiple),
      peer_count: s.v.peers,
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay, so both sides of the market see the wallet`;
  if (c.includes('dex') || c.includes('aggregator')) return `Swap about $${capital} through ${name} on ${chain} in three separate trades, then provide the remainder as liquidity in its main pool`;
  if (c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in one app on the far side`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the wallet`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade, then close it a day later`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and take one position in its most liquid market`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} through ${name} and hold it`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy to expiry`;
  if (c.includes('launchpad')) return `Take part in one ${name} launch on ${chain} with about $${capital} and hold the allocation`;
  if (c.includes('nft') || c.includes('gaming') || c.includes('game')) return `Use ${name} on ${chain} as a player would: one purchase or mint of about $${capital}, then weekly activity`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open`;
}

/** A step that reads the protocol's own week: what its 7-day TVL change tells the farmer to do. */
function trendStep(p: SnapshotProtocol): string {
  const change = p.change_7d;
  if (change === null) return `The snapshot reports no 7-day TVL change for ${p.name}, so treat its size as unconfirmed: start with the smallest position and scale only after a second week of activity. Cost: no extra capital. Time: 5 minutes to note in the log.`;
  if (change <= -20) return `${p.name}'s TVL fell ${Math.abs(change).toFixed(1)}% in the week to the snapshot, so split the entry into three weekly tranches instead of one deposit, and stop if TVL falls another 20%. Cost: the same capital, spread over three weeks. Time: 10 minutes a week.`;
  if (change >= 20) return `${p.name}'s TVL grew ${change.toFixed(1)}% in the week to the snapshot, so move promptly but keep the planned size: fast-growing farms dilute points across more wallets. Cost: about $2 of gas to act this week. Time: 15 minutes.`;
  return `${p.name}'s TVL moved ${change >= 0 ? '+' : ''}${change.toFixed(1)}% in the week to the snapshot, a steady tape: enter at the planned size in one deposit. Cost: about $2 of gas. Time: 15 minutes.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time, derived from the
 * protocol's own record — its category, chains, TVL, age and 7-day change — never from a
 * hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  const steps = [
    `Set up a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline and never typed into a site. Cost: under $3 of gas for its first transaction. Time: 5 minutes.`,
    `${actionFor(p, capital, chain)}. Cost: $${capital} of capital and about $${gas} of gas. Time: 15 minutes to set up.`,
    trendStep(p),
    `Repeat one qualifying action every week — a deposit, a borrow, a swap or a vote — so the wallet reads as a user and not a one-off. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, and do not empty the wallet in between. Cost: the $${capital} stays in the position. Time: ${hold} days.`,
    `Check for a claim only on the protocol's own page, and never pay a fee or sign a permit to claim. Write the wallet, the dates and every transaction in a farm log so the position can be repeated or unwound. Cost: nothing but the log. Time: 10 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const stats = peerStats(snapshot);
  const watch = new Set(snapshot.watchlist);
  const index = bySlug(snapshot.protocols);
  const rows: RadarRow[] = board.map((r) => {
    const p = index.get(r.slug)!;
    const v = impliedValue(p, snapshot.as_of, stats, model);
    return {
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      implied_low_usd: v.low,
      implied_high_usd: v.high,
      peer_multiple: round4(v.multiple),
      peer_count: v.peers,
      basis: v.basis,
      confidence: confidenceFor(v.peers),
      watchlist: watch.has(r.slug),
      growth_multiplier: round4(v.growthMult),
      maturity_multiplier: round4(v.maturityMult),
      farm_steps: r.farm_steps,
    };
  });
  const categories = [...stats.byCategory.values()]
    .filter((c) => c.peers >= model.min_peers)
    .sort((a, b) => b.peers - a.peers)
    .map((c) => ({ ...c, median: round4(c.median), q1: round4(c.q1), q3: round4(c.q3) }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.length - snapshot.watchlist.length,
    live_size: liveRows(snapshot).length,
    global_peers: stats.global.peers,
    global_median: round4(stats.global.median),
    categories,
    rows,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, spread and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows: the gate wants at least 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
