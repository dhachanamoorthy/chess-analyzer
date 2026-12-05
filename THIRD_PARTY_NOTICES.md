# Third-party notices

| Component | Version | Files | License | Source |
|---|---|---|---|---|
| Stockfish (via stockfish.js) | 17.1, lite single-threaded build (`stockfish-17.1-lite-single-03e3232`) | `engine/stockfish.js`, `engine/stockfish.wasm` | GPL-3.0 ([LICENSE](LICENSE)) | npm `stockfish@17.1.0`, https://github.com/nmrugg/stockfish.js; engine: https://github.com/official-stockfish/Stockfish |
| chess.js | 1.4.0 (ESM build) | `lib/chess.js` | BSD-2-Clause ([lib/chess.js.LICENSE](lib/chess.js.LICENSE)) | npm `chess.js@1.4.0`, https://github.com/jhlywa/chess.js |
| cburnett chess pieces | from chessground 9.1.1 | `lib/pieces.css` (SVG data URIs) | CC BY-SA 3.0 (also GPLv2+) | Colin M.L. Burnett, via https://github.com/lichess-org/chessground |
| Figtree font | latest | loaded from Google Fonts | SIL Open Font License 1.1 | https://fonts.google.com/specimen/Figtree |

Stockfish's source code is available at the links above, as GPL-3.0 section 6 requires.

## Updating vendored files

```bash
npm pack stockfish@<ver> && tar xzf stockfish-<ver>.tgz
cp package/src/stockfish-<ver>-lite-single-*.js   engine/stockfish.js
cp package/src/stockfish-<ver>-lite-single-*.wasm engine/stockfish.wasm
```

Use a **single-threaded** build: the multi-threaded builds need SharedArrayBuffer and cross-origin isolation, which a Claude artifact can't provide.
