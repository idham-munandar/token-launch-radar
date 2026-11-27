// Token Radar: a pre-token protocol board, priced by comparable launches.
//
//   node main.ts [--input <snapshot.json|dir>] [--output <dir>]
//
// The program reads the sealed snapshot (at /input/snapshot.json in the grader's
// container; the repository's own input/ copy elsewhere, or wherever --input points),
// prices every protocol that records no token with the comps model in lib/model.ts,
// and writes the hand-in to the output directory (MAKEFUN_OUTPUT_DIR, or /output):
//
//   board.json    the ranked board: slug, rank, implied value, farm plan per row
//   data.js       the same board as a script the dashboard reads — page and file agree
//   dashboard/    this repository's static page, copied
//   screenshots/  this repository's renders of it, copied
//   dossier.json  the judge's summary, written last with vendor/makefun-board.ts
//
// Node 22, standard library only. The run is a pure function of the snapshot and this
// repository's files: two runs write the same bytes.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, buildComps, buildRadarData, dataScript } from './lib/model.ts';
import { parseSnapshot } from './lib/snapshot.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The gate's caps, restated so the program refuses what the scorer would refuse. */
const CAPS = {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
  dossier_max_bytes: 1_572_864,
};
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** A --name value out of the arguments, or the fallback. */
function option(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && process.argv[at + 1] !== undefined) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(1);
}

// The snapshot: /input in the grader, this repository's input/ at home, --input anywhere.
const inputArg = option('input', '');
const candidates = [
  ...(inputArg === '' ? [] : [inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json')]),
  '/input/snapshot.json',
  join(here, 'input', 'snapshot.json'),
];
const inputFile = candidates.find((c) => existsSync(c));
if (inputFile === undefined) fail('no snapshot found: pass --input <snapshot.json|directory>, or keep a copy at input/snapshot.json');

const out = option('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const comps = buildComps(snapshot);
const board = buildBoard(snapshot, comps);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(buildRadarData(snapshot, comps, board)));

/** Copy one directory's regular files into the output, skipping dot-names; returns the names copied. */
function copyFlat(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFlat(join(here, 'dashboard'), join(out, 'dashboard'));
if (!dashFiles.includes('index.html')) fail('dashboard/ holds no index.html: the page is half the entry');

const shots = copyFlat(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > CAPS.screenshots.max) {
  fail(`screenshots/ holds ${shots.length} images: hand in 3 or 4 — the board, a detail view, a filtered view`);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const size = statSync(join(out, 'screenshots', name)).size;
  if (size > CAPS.screenshots.max_bytes) fail(`screenshots/${name} is ${size} bytes, over the ${CAPS.screenshots.max_bytes} cap`);
}

// The dossier goes last: the scorer rebuilds it from this output and compares bytes.
const dossier = buildDossier(out, CAPS);
if (dossier.length > CAPS.dossier_max_bytes) {
  fail(`dossier.json would be ${dossier.length} bytes, over the gate's ${CAPS.dossier_max_bytes}: shrink the screenshots`);
}
writeFileSync(join(out, 'dossier.json'), dossier);

const watchlistRows = board.filter((r) => r.watchlist).length;
process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols read, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows ranked (${watchlistRows} watchlist, ${board.length - watchlistRows} early)\n` +
    `token-radar: comps from ${comps.token_protocols} launched tokens, global median mcap/TVL ${comps.global_ratio}\n` +
    `token-radar: wrote board.json, data.js, dashboard/ (${dashFiles.length} files), screenshots/ (${shots.length} images), dossier.json (${dossier.length} bytes) to ${out}\n`,
);
