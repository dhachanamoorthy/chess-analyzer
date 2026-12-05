// Stockfish 17.1 (lite, single-threaded WASM) in a Web Worker, spoken to over UCI.
// Files: engine/stockfish.js finds engine/stockfish.wasm next to itself.
// Paths are relative to the PAGE (index.html), not to this module.
// Requests are queued: one search at a time.
export class Engine {
  constructor(){ this.q = Promise.resolve(); this.lis = null; }
  boot(w){
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 25000);
      w.onmessage = e => this.lis && this.lis(String(e.data));
      w.onerror = e => { clearTimeout(t); rej(e); };
      this.w = w;
      this.lis = l => { if (l === 'uciok') { this.lis = l2 => { if (l2 === 'readyok') { clearTimeout(t); this.lis = null; res(); } }; w.postMessage('isready'); } };
      w.postMessage('uci');
    });
  }
  async init(){
    try { await this.boot(new Worker('engine/stockfish.js')); }
    catch {
      try { this.w?.terminate(); } catch {}
      const wasm = new URL('engine/stockfish.wasm', location.href).href;
      const src = await (await fetch('engine/stockfish.js')).text();
      const url = URL.createObjectURL(new Blob([src], {type:'text/javascript'}));
      await this.boot(new Worker(url + '#' + encodeURIComponent(wasm)));
    }
  }
  /**
   * Search a position. Resolves to lines [{ cp, mate?, pv }] from WHITE's point of view, best first,
   * or null when `stale()` returns true before the search starts (used to skip outdated requests).
   */
  analyse(fen, depth, mpv, stale){
    const p = this.q.then(() => stale && stale() ? null : new Promise(res => {
      const turn = fen.split(' ')[1], s = turn === 'w' ? 1 : -1, lines = [];
      this.lis = l => {
        if (l.startsWith('info') && l.includes(' pv ')) {
          const k = +((l.match(/ multipv (\d+)/) || [0,1])[1]), sc = l.match(/ score (cp|mate) (-?\d+)/);
          if (!sc) return;
          const v = +sc[2], pv = l.split(' pv ')[1].trim().split(/\s+/);
          let e;
          if (sc[1] === 'cp') e = { cp: v * s };
          else { const m = v * s; e = { mate: m, cp: (m > 0 || (m === 0 && s < 0) ? 1 : -1) * (10000 - Math.abs(m) * 10) }; }
          lines[k - 1] = { ...e, pv };
        } else if (l.startsWith('bestmove')) { this.lis = null; res(lines.filter(Boolean)); }
      };
      this.w.postMessage('setoption name MultiPV value ' + mpv);
      this.w.postMessage('position fen ' + fen);
      this.w.postMessage('go depth ' + depth);
    }));
    this.q = p.catch(() => {});
    return p;
  }
}
