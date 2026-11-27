# Token Radar — pre-token protocols ranked by implied launch value

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/idham-munandar/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/idham-munandar/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for make.fun's **token-radar-01** bounty. The program reads the sealed
DefiLlama snapshot in `input/`, prices every protocol that records no token, and
writes a ranked board plus the static dashboard that presents it.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22, standard library only — nothing to install. In the grader's container the
snapshot is at `/input/snapshot.json`; elsewhere the program falls back to this
repository's `input/snapshot.json`, or takes `--input <snapshot.json|directory>`.
The output directory receives `board.json`, `data.js`, `dashboard/`, `screenshots/`
and `dossier.json`. Serve the output directory with any static server and open
`dashboard/` to read the board.

## The value model

One idea: **price a protocol that records no token the way the market already
prices its launched peers.**

1. **Comps.** Every protocol whose token trades gives a ratio, market cap / TVL.
   Ratios are winsorised to [0.01, 4]; each category's median is shrunk toward the
   market-wide median (weight 4), and a category with fewer than 3 launched peers
   uses the market median outright.
2. **Float ×2.5.** A comp ratio prices circulating supply; a launch's fully
   diluted value is larger by the inverse of the float. The model states a 40%
   launch float.
3. **Momentum.** 1 + clamp(7-day TVL change, −50%, +100%) × 0.6.
4. **Track record.** A curve over days tracked with no token: 0.78× at listing,
   1.0× at one year, peaking at 1.10× around three years, fading to 0.88× by
   eight — established and overdue is worth most; silent for five years, less.
   No listing day in the record: 0.92×.
5. **Breadth.** +2% per chain beyond the first, capped at five extra chains.

`implied value = TVL × comp ratio × float × momentum × track × breadth`

**Who is ranked.** Every one of the snapshot's 40 watchlist protocols, plus every
other protocol that records no token and passes the watchlist's own product test —
not a wrapped, staked or bridged product of a token that trades, not an exchange,
not a versioned pool of another protocol — at any size. Protocols whose token
already trades are never ranked; they are the comps. No name is special-cased:
one function prices every row, and the dashboard's "How ranking works" view shows
the comp table the prices rest on.

**Farm plans.** Each row carries a six-step plan — set up, the core position, a
second qualifying action, a weekly cadence, tracking with any caution the record
calls for, and the named risk with its exit — generated from the protocol's own
category, chains, TVL and age, each step with its cost and its time.

## Layout

- `main.ts` — the program: snapshot in, board and dashboard out, dossier last.
- `lib/snapshot.ts` — the sealed record, parsed and checked.
- `lib/model.ts` — the comps table, the value model, the board, its validation.
- `lib/farm.ts` — the per-category farm playbooks and plan generator.
- `dashboard/` — the static page (board, detail view, model view); no network.
- `screenshots/` — real renders of the running dashboard.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied unchanged.
- `input/` — the sealed snapshot, copied from the competition kit.
