# Chess Game Review

**Live: https://mychess-analyzer.vercel.app**

Free, private game review for your chess.com games. **Stockfish** finds the mistakes on your own device, and **Claude** explains them like a coach.

- **Paste or share a chess.com game link** (or a PGN) and get each side's **accuracy**, a label for every move (**brilliant**, great, best, excellent, good, book, inaccuracy, mistake, miss, **blunder**) and an **eval graph**.
- **Jump straight to the moments that matter:** tap the Brilliant, Great, Miss, Blunder, Mistake or Inaccuracy chips (each tap goes to the next one), or tap a count in the summary table to see one side's moves of that type.
- Best-move arrows, step-by-step **review mode** and the top 3 engine lines for any position.
- A written review from Claude: summary, notes on opening, middlegame and endgame, an explanation of every key moment, and take-aways.
- No account and no ads. Visits are counted anonymously with Google Analytics on the website only (visitors in Europe are asked first); games and usernames are never sent. The engine runs in your browser as WebAssembly. The only server code is one small function that turns a game link into its PGN.

## Use it

1. In the chess.com app or website, open a finished game, tap **Share** and copy the link.
2. Paste the link into the app. The analysis starts by itself. (A PGN works too: **Share → PGN → Copy**.)
3. Set **You played** in the Review tab. Your username is remembered, so next time your side is picked automatically.
4. Step through with ← → (on a phone: swipe the board, or use the controls pinned to the bottom of the screen), or click **Start Review** to jump between the key moments.

**Install it as an app:** after your first review, the site offers to install itself. On Android and desktop Chrome or Edge, tap **Install** in the bar (or the header) to open the browser's install dialog. On iPhone it shows how to use Share → Add to Home Screen. **Share straight from the chess.com app (Android):** once installed, "Game Review" appears in the share sheet: Share → Game Review. iOS doesn't let web apps receive shares, so on iPhone copy the link and paste it.

You can also open a game directly: `https://<your-app>.vercel.app/?url=https://www.chess.com/game/live/123456789`.

Don't have a game handy? Click **Try a sample game** to load Morphy's *Opera Game* (1858).

### Where the Claude coach works

| Where you open it | Engine review | Game links and sharing | Claude coach |
|---|---|---|---|
| As a **Claude artifact** (claude.ai web, Claude desktop app) | ✅ | ➖ paste the PGN (artifacts can't contact other sites) | ✅ uses the viewer's own Claude plan; no API key needed |
| The **Vercel** deployment or `npm run dev` | ✅ | ✅ | ➖ the panel explains that the coach needs Claude |

## Run locally

Needs Node 20 or later. There are no dependencies to install for development.

```bash
git clone https://github.com/<you>/chess-game-review.git
cd chess-game-review
npm run dev            # → http://localhost:3000  (also serves /api/game)
```

## Test

```bash
npm test                                   # unit tests (Node test runner)
npm install && npx playwright install chromium
npm run test:e2e                           # full run in headless Chromium with the real engine
```

## Deploy

### Vercel

It's a static site with no build step, plus one serverless function (`api/game.js`).

1. Import the GitHub repo in Vercel.
2. Keep the defaults: framework "Other", with no build command and no output directory. `vercel.json` already sets these, plus the `.wasm` headers, caching and the function's timeout. It fits the free Hobby plan.
3. Optional: to count visits, create a Google Analytics 4 property (Admin → Data streams → Web) and add its measurement ID (`G-…`) as the environment variable `GA_MEASUREMENT_ID` in Vercel → Settings → Environment Variables. Without it, analytics stays off.
4. Deploy.

Or use the CLI: `npx vercel --prod`.

### As a Claude artifact (enables the coach)

1. Publish `index.html`, `css/`, `js/`, `engine/` and `lib/` as one multi-file artifact.
2. Declare the capabilities `{ "sample": {}, "desktop": {} }`. In Claude Code with the artifacts connector, ask: *"publish this repo as an artifact with sample and desktop capabilities"*.

## SEO and AI search

- **Search engines:**
  - keyword-focused title and description;
  - canonical URL;
  - Open Graph and Twitter cards with `og.png`;
  - `sitemap.xml`;
  - JSON-LD (`WebApplication` + `FAQPage`) generated from the visible FAQ.
- **AI assistants** (ChatGPT, Claude, Perplexity, Google AI Overviews):
  - the guide, move-classification table and FAQ are plain HTML, readable without JavaScript;
  - `robots.txt` explicitly allows the AI crawlers;
  - `llms.txt` gives a fact-dense summary with absolute links.
- **Domain:** absolute URLs use `https://mychess-analyzer.vercel.app` (the live site). On Vercel, the build (`npm run build`) swaps in your production domain automatically (`VERCEL_PROJECT_PRODUCTION_URL`), or set `SITE_URL` to use a custom domain. To make the change permanent in the repo, run `SITE_URL=https://your.domain npm run seo` and commit the result.
- **After editing the FAQ or description:** run `npm run seo` to regenerate the JSON-LD (a test fails if you forget). Run `npm run og` to re-render the share image.
- **After the first deploy:** submit `https://<domain>/sitemap.xml` in [Google Search Console](https://search.google.com/search-console) and [Bing Webmaster Tools](https://www.bing.com/webmasters). Bing's index also feeds ChatGPT search and Copilot.

## How it works

```
game link ─▶ /api/game (Vercel function) ─▶ chess.com ─▶ PGN
PGN ─▶ chess.js (parse) ─▶ Stockfish WASM worker (eval each position)
    ─▶ backfill + classify (js/analysis.js) ─▶ UI (js/app.js)
    ─▶ prompt (js/coach.js) ─▶ Claude via artifact `sample` ─▶ coach notes
```

- **Engine:** Stockfish 17.1 lite, the single-threaded build. It runs at a fixed depth (Fast 10, Standard 13 or Deep 16) with MultiPV 2, which is used to spot "only moves".
- **Labels:** each move's label comes from the drop in the mover's win chance, using the Lichess win-chance and accuracy formulas.
  - A **brilliant** move is a best-quality move that leaves material where it can be taken.
  - A **great** move is the only move that holds the position.
- **Game links:** chess.com's official API can't look a game up by its ID; it lists games per player and month. So `/api/game` does two steps:
  1. It reads the players and the end time from chess.com's undocumented `callback/{live|daily}/game/{id}` endpoint, which can't be called from a browser.
  2. It takes the PGN from the official monthly archive (`api.chess.com/pub/player/{name}/games/{YYYY}/{MM}`).

  If chess.com changes that undocumented endpoint, link import stops working (pasting a PGN always works); the fix belongs in `lookupGameInfo()` in `js/chesscom.js`. Answers are cached at Vercel's edge for a day.
- **Horizon fix:** after the full pass, evaluations are carried backwards along the moves that were played. This catches mates the engine missed at low depth.

The code map and contribution rules (written for people and AI agents) are in [AGENTS.md](AGENTS.md).

## Contributing

Issues and PRs are welcome. Please run `npm test` and `npm run test:e2e` before opening a PR. AI-assisted contributions are fine: point your agent at `AGENTS.md`.

## License and credits

- This project: **GPL-3.0-or-later** (see [LICENSE](LICENSE)), as required by Stockfish.
- [Stockfish](https://stockfishchess.org) 17.1, via [stockfish.js](https://github.com/nmrugg/stockfish.js): GPL-3.0.
- [chess.js](https://github.com/jhlywa/chess.js) 1.4.0: BSD-2-Clause ([lib/chess.js.LICENSE](lib/chess.js.LICENSE)).
- Pieces: "cburnett" set by Colin M.L. Burnett, CC BY-SA 3.0, via Lichess chessground.

Details are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

*Not affiliated with or endorsed by Chess.com. "chess.com" is used only to say where PGNs come from.*
