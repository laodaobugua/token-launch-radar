# Token Launch Radar

[![token-radar-01 on make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/laodaobugua/token-launch-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/laodaobugua/token-launch-radar/reward.svg)](https://make.fun/c/token-radar-01)

A make.fun **token-radar-01** entry. It reads the competition's sealed DefiLlama snapshot,
finds the protocols whose token does not exist yet, prices each one from the snapshot's own
evidence, and ranks them on a static dashboard with a farm plan for every row.

## The model (radar-2)

- **Peers price the board.** For each category, take the tokenised protocols (market cap and
  TVL both recorded) and their market-cap / TVL ratios. A pre-token protocol's base value is
  its TVL times its category's **median** ratio; the board also shows the quartile range.
  Categories with fewer than 5 priced peers fall back to the global median and are badged Thin.
- **Growth** adjusts by half the protocol's clamped 7-day TVL change (−60%…+120%).
- **Maturity** scales 0.60–1.00 with how long the protocol has run with no token (full at
  three years; unknown age counts as one year).
- The board covers **every watchlist slug** plus the 160 largest rankable pre-token protocols
  below the watchlist floor. Protocols whose token already trades are never ranked — the
  dashboard's Live view shows them at market value, as the peer evidence.
- **Farm plans** are generated per protocol from its category, chains, TVL, age and 7-day
  trend: six steps, each with a dollar cost and a time.

No protocol name is special-cased anywhere: one function scores every row.

## Run it

Node 22.18+, standard library only.

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to>/snapshot.json
```

Writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the
output directory. Open `dashboard/index.html` from the output directory to read the board;
`#/protocol/<slug>` opens one protocol, `#/live` the live set, and the board accepts
`?cat=`, `?chain=`, `?set=`, `?sort=` and `?q=` filters in its hash.

## Layout

- `main.ts` — the entry program: snapshot in, board + dashboard + dossier out.
- `lib/model.ts` — the peer-multiple model, the farm-plan generator, the gate self-check.
- `dashboard/` — the static page (no network, no framework).
- `screenshots/` — the board, a detail view and a filtered view, shot from the real page.
- `vendor/makefun-board.ts` — the kit's dossier library, vendored unmodified.
