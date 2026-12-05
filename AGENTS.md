# AGENTS.md

Guide for AI coding agents (Claude Code, Codex, Cursor, Copilot…) working in this repo. Humans: see [README.md](README.md).

## What this is

A static, no-build web app that reviews a chess game:
1. The user pastes or shares a **chess.com game link**, or pastes a PGN. A link goes through the serverless function `api/game.js`, which returns the PGN.
2. **Stockfish 17.1** (WASM, in a Web Worker) evaluates every position in the browser.
3. Moves are classified (brilliant … blunder) and accuracy is computed.
4. **Claude** writes a coach's review. This only works when the page runs as a **Claude artifact**, through the artifact `sample` capability. On Vercel or localhost the coach panel says so, and the engine review still works.

There is **no bundler, no framework and no runtime npm dependencies**. The browser loads native ES modules straight from the repo. The only server code is `api/game.js`, a Vercel function. Everything else is static.

## Map

| Path | What it holds | Touches the DOM? |
|---|---|---|
| `index.html` | Markup only: import screen and review screen | n/a |
| `css/app.css` | All styles; theme tokens at the top (`--green`, `--<class>` colours, board colours) | n/a |
| `js/app.js` | UI layer: state object `S`, `render()`, board, eval bar, graph, tabs, review mode, jump chips (`jumpTo`, `renderJump`), link import (`submit`), Claude calls | yes |
| `js/analysis.js` | Pure logic: `parsePgn`, `win`, `evLabel`, `backfill`, `classify`, `isSacrifice`, `pvSan`, `opening` | no |
| `js/coach.js` | Pure logic: `buildPrompt` for Claude, `normalizeCoach` (validates the reply), `extractJson` | no |
| `js/engine.js` | `Engine` class: Stockfish worker, UCI protocol, request queue | worker only |
| `js/chesscom.js` | `parseGameLink` (browser and server); `fetchGamePgn` / `lookupGameInfo` (server; chess.com calls, `fetch` injectable) | no |
| `api/game.js` | Vercel function `GET /api/game?url=…` → `{ pgn, url, white, black }` or `{ error }` (400/404/409/502) | n/a |
| `js/install.js` | "Add to home screen" bar: `installMode()` (pure rule: when to offer) and `setupInstall()` (`beforeinstallprompt`, iOS hint, 21-day "Not now" snooze). Never shown in the Claude artifact or in the installed app | yes |
| `js/analytics.js` | Google Analytics 4: `analyticsEnabled()` / `needsConsent()` (pure rules) and `setupAnalytics()`, which returns `track(name, params)`. Off unless `<meta name="ga-id">` is filled (the build does that from `GA_MEASUREMENT_ID`); never in the Claude artifact, on localhost or with Global Privacy Control. Visitors in a European time zone get a consent bar first | yes |
| `manifest.webmanifest`, `icons/` | PWA manifest with `share_target` (Android share sheet → `/?text=…&url=…`) | n/a |
| `js/sample-game.js` | The demo PGN (Morphy's Opera Game, 1858) | no |
| `engine/` | Vendored Stockfish 17.1 lite single-threaded build (`stockfish.js` + `stockfish.wasm`). **Do not edit.** | |
| `lib/chess.js` | Vendored chess.js 1.4.0 ESM build (BSD-2). **Do not edit.** | |
| `lib/pieces.css` | cburnett piece SVGs as data URIs (CC BY-SA 3.0). **Do not edit by hand.** | |
| `tests/analysis.test.mjs` | Unit tests for `analysis.js` and `coach.js` (Node's built-in test runner) | |
| `tests/chesscom.test.mjs` | Link parsing and the lookup, with chess.com mocked | |
| `tests/e2e.mjs` | Headless Chromium: sample-game analysis on the real engine, plus the share-link flow (API mocked) | |
| `scripts/seo.mjs` | SEO build: JSON-LD from the FAQ, site-URL stamping, sitemap date (`npm run seo`; the Vercel build) | |
| `scripts/og-image.mjs` | Renders `og.png`, the 1200×630 share image (`npm run og`) | |
| `robots.txt`, `sitemap.xml`, `llms.txt`, `og.png` | Search and AI-search files served at the site root | |
| `tests/seo.test.mjs` | Guards for meta tags, JSON-LD/FAQ sync, robots, sitemap and llms.txt | |
| `tests/analytics.test.mjs` | When analytics runs, who is asked first, and the build's ID stamping | |
| `scripts/serve.mjs` | Zero-dependency dev server: static files (`.wasm` as `application/wasm`) plus `api/*.js` handlers, run the way Vercel runs them | |

## Commands

```bash
npm run dev        # http://localhost:3000
npm test           # unit tests, about 1 s, no browser needed
npm install && npx playwright install chromium   # once, for e2e
npm run test:e2e   # analyses the sample game in headless Chromium, about 30 s
```

Run `npm test` after any change to `js/analysis.js`, `js/coach.js`, `js/chesscom.js` or `api/`. Unit tests never touch the network. To check against live chess.com by hand: `npm run dev`, then `curl "localhost:3000/api/game?url=<link>"`. Run `npm run test:e2e` after any change to `js/app.js`, `js/engine.js`, `index.html` or `css/app.css`.

## Data model (read before touching analysis)

Indices: move `i` is 0-based. Position `p = 0` is the start and position `p = i + 1` is the position after move `i`.

- `g.moves[i]`: a chess.js verbose move (`san`, `lan` (UCI such as `e2e4`), `color`, `piece`, `captured`, `before`, `after`, …).
- `g.fens[p]`, `g.ev[p]`, `g.lines[p]`: per position.
  - `ev` is **always from White's point of view**: `{ cp }`, or `{ cp, mate }` for a forced mate.
  - For a mate, `cp = ±(10000 − 10·|mate|)` and `mate` is signed (+ means White mates).
  - Use `mateEval(n)` to build one.
- `g.cls[i]`, `g.acc[i]`: per move.
- The UI state `S` in `app.js` *is* the game object, plus UI fields (`cur`, `flip`, `tab`, `coach`, `review`, …).

Classification uses the drop in the mover's win chance, `win(cp)` (the Lichess formula):

| Drop | Class |
|---|---|
| < 0.6 or engine's move | best (or brilliant / great) |
| < 2 | excellent |
| < 5 | good |
| < 10 | inaccuracy |
| < 20 | mistake |
| ≥ 20 | blunder |

**miss** means failing to punish the opponent's mistake. **book** covers the opening moves, up to 12 half-moves, while no move loses more than 3 points.

`backfill()` runs after the full pass. It fixes Stockfish's horizon misses (e.g. 16.Qb8+ in the sample game) by carrying evaluations backwards along the moves that were actually played. Don't remove it: the e2e test checks that `Qb8+` is graded brilliant.

## Rules that must hold

1. **Escape untrusted text.** PGN headers, SAN and anything from Claude are data.
   - Use `el()` / `textContent`.
   - When building an HTML string, pass values through `esc()`.
   - Never interpolate raw values into `innerHTML`.
2. **Browser code never calls other hosts.** As a Claude artifact the page runs under a content security policy that blocks `fetch` to other origins. Only these load:
   - its own files;
   - scripts from cdnjs, jsdelivr or unpkg;
   - Google Fonts.

   Outside calls (chess.com) belong in `api/`, which the browser reaches as a same-origin `api/…` fetch. In an artifact that fetch fails, and the UI must fall back to "paste the PGN".
   - **Server:** send a descriptive `User-Agent`, call chess.com one request at a time (it rate-limits parallel requests), and never add user data to requests.
   - **Undocumented endpoint:** only `lookupGameInfo()` may use `www.chess.com/callback/…`. Use the official `api.chess.com/pub` for everything else.
3. **No build step.** Keep native ES modules with relative imports (`../lib/chess.js`).
   - Engine paths (`engine/stockfish.js`) are relative to the **page**, not the module.
   - A new runtime dependency means a vendored file under `lib/` with its licence next to it.
4. **Keep `analysis.js` and `coach.js` free of DOM access**, so they stay testable in Node.
5. **The Claude APIs are optional.**
   - `window.claude?.use('sample' | 'desktop')` may be missing (Vercel, localhost) or resolve to `null`.
   - Every Claude feature must degrade gracefully.
   - The first `sample` call shows a consent prompt, so only call it from a user click.
   - Handle the error codes `not_granted` and `rate_limited`.
6. **The look is our own.** It may feel like a familiar game-review screen, but don't copy chess.com's logo, name styling, piece set, badge artwork or coach character. The footer states that the project is not affiliated with chess.com. Keep that.
7. **Licensing.** The project is GPL-3.0-or-later because it ships Stockfish. Keep `LICENSE`, `THIRD_PARTY_NOTICES.md` and the attribution in the footer.

## SEO content (keep it true)

- The guide, classification table and FAQ in `index.html` (`<article class="about">`) are what search engines and AI assistants read and quote.
  - If you change a threshold in `js/analysis.js`, update the table, the FAQ and `llms.txt` to match.
  - If you change the engine version or depths, update them too.
- **JSON-LD:** never edit the `<script id="ld">` block by hand. Run `npm run seo`, which rebuilds it from the visible FAQ. `tests/seo.test.mjs` fails when they disagree.
- **Absolute URLs:** canonical, Open Graph, `robots.txt`, `sitemap.xml` and `llms.txt` all use one site URL. Change it only with `SITE_URL=… npm run seo`. The Vercel build does this from `VERCEL_PROJECT_PRODUCTION_URL`.
- **Analytics:** events go through `track()` in `js/app.js` and `js/install.js`. Send only counts and categories (method, class, depth, outcome): never PGNs, moves, usernames or links. Keep the privacy FAQ in `index.html` true when you add one.
- **No cloaking:** content shown to crawlers must stay visible to users too, on the landing screen below the import card.

## Two deploy targets, one codebase

- **Vercel**: static files plus `api/game.js`. See `vercel.json`: the build command `npm run build` only runs `scripts/seo.mjs` to stamp the domain, and the output directory is the repo root (`.vercelignore` drops tests; `scripts/` and `package.json` must stay deployed). Link import and the share target work here. The coach panel shows "Open this page in Claude…".
- **Claude artifact**:
  - Publish `index.html`, `css/`, `js/`, `engine/` and `lib/` as files of one artifact.
  - Declare the capabilities `{ "sample": {}, "desktop": {} }`.
  - In the Claude desktop app, users can install it as a desktop app.

## Style

- Plain modern JS (ES2022), 2-space indent, single quotes, semicolons.
- Short helper names are fine inside `app.js` (`$`, `el`, `esc`).
- Exported functions get a one-line JSDoc.
- CSS: flat selectors, with the theme tokens in `:root`. Dark is the default; the `data-theme="light"` attribute switches to the light theme.
