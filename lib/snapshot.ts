// Reading the sealed snapshot: the one input the radar is allowed to see.
//
// The file is DefiLlama's protocol list frozen at fetch time (see input/README.md in this
// repository). It carries exactly ten fields per protocol and no opinion: no ranking, no
// score, no hint of what a launch would be worth. Everything the board claims is derived
// from these fields by lib/model.ts, so this module's whole job is to hand the model a
// clean, checked copy of the record — and to refuse a file that is not that record.

/** One protocol as the snapshot records it. `null` always means "the record carries none". */
export interface Protocol {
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

/** The snapshot document: a header, the protocol list, and the house's watchlist. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

/** The snapshot is not the record this radar reads. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A value that is a finite number, else null. */
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A value that is a string, else null. */
function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** One raw entry checked into a Protocol, or a refusal naming its position in the file. */
function protocol(value: unknown, at: number): Protocol {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SnapshotError(`protocols[${at}] is not an object`);
  }
  const p = value as Record<string, unknown>;
  const slug = str(p.slug);
  const name = str(p.name);
  const tvl = num(p.tvl_usd);
  if (slug === null || name === null || tvl === null) {
    throw new SnapshotError(`protocols[${at}] lacks a slug, a name or a TVL`);
  }
  const listed = str(p.listed_at);
  return {
    slug,
    name,
    category: str(p.category),
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: tvl,
    change_7d: num(p.change_7d),
    mcap_usd: num(p.mcap_usd),
    listed_at: listed !== null && DATE.test(listed) ? listed : null,
    gecko_id: str(p.gecko_id),
    symbol: str(p.symbol),
  };
}

/** The snapshot out of a file's text, refused unless it is the shape the radar scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !DATE.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols: o.protocols.map((v, i) => protocol(v, i)),
    watchlist: o.watchlist as string[],
  };
}

const DAY_MS = 86_400_000;

/**
 * Whole days a protocol has been tracked by the snapshot's date, clamped at zero (a
 * listed_at after as_of counts as no track record yet); null when the record names no day.
 */
export function trackedDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol records no token when all three token fields are null in its record. */
export function recordsNoToken(p: Protocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
