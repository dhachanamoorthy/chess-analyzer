// chess.com game links → PGN.
// Shared by the browser (parseGameLink) and the serverless function api/game.js (fetchGamePgn).
//
// Why a server is needed: chess.com's official Published-Data API (api.chess.com/pub, CORS-enabled)
// lists games only per player and month, not by game ID. A shared link carries only the ID, so
// fetchGamePgn first asks chess.com's undocumented, CORS-less "callback" endpoint for the players
// and end time, then takes the PGN from the official monthly archive. If the callback endpoint
// changes, only lookupGameInfo() needs updating.

/**
 * Find a chess.com game link anywhere in some text (for example "Check out this game … https://…").
 * Returns { type: 'live' | 'daily' | null, id } or null. Handled forms include:
 *   /game/live/ID  /game/daily/ID  /game/ID  /live/game/ID  /daily/game/ID  /analysis/game/live/ID
 */
export function parseGameLink(text){
  const m = /chess\.com\/(?:[a-z]{2}\/)?(?:analysis\/)?(?:game\/(?:(live|daily)\/)?|(live|daily)\/game\/|live#g=)(\d{5,})/i.exec(String(text || ''));
  return m ? { type: (m[1] || m[2] || '').toLowerCase() || null, id: m[3] } : null;
}

export class LookupError extends Error {
  constructor(message, status = 502){ super(message); this.status = status; }
}

const months = endSec => {
  const d = new Date(endSec * 1000), out = [];
  for (const k of [0, -1, 1]) { // archives are by end month (UTC); check both neighbours for edge cases
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1));
    out.push(`${x.getUTCFullYear()}/${String(x.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
};

/** Players and end time from the (undocumented) callback endpoint. */
export async function lookupGameInfo({ type, id }, { fetch = globalThis.fetch, headers = {} } = {}){
  for (const t of type ? [type] : ['live', 'daily']) {
    const r = await fetch(`https://www.chess.com/callback/${t}/game/${id}`, { headers });
    if (r.status === 404) continue;
    if (!r.ok) throw new LookupError(`chess.com didn’t answer (HTTP ${r.status}). Try again in a minute, or paste the PGN.`);
    const { game, players } = await r.json();
    if (!game) continue;
    if (game.isFinished === false) throw new LookupError('This game is still in progress. Review it once it’s finished.', 409);
    const H = game.pgnHeaders || {};
    const names = [H.White, H.Black, players?.top?.username, players?.bottom?.username].filter(Boolean);
    return { type: t, id: String(id), endTime: game.endTime, names: [...new Set(names.map(n => String(n).toLowerCase()))] };
  }
  throw new LookupError('Game not found. Check the link, or paste the PGN instead.', 404);
}

/**
 * Link → { pgn, url, white, black }. Throws LookupError with a user-facing message and an HTTP status.
 * `fetch` and `headers` can be injected (tests, User-Agent).
 */
export async function fetchGamePgn(link, opts = {}){
  const { fetch = globalThis.fetch, headers = {} } = opts;
  const info = await lookupGameInfo(link, opts);
  for (const name of info.names) {
    for (const month of months(info.endTime)) {
      const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(name)}/games/${month}`, { headers });
      if (!r.ok) continue;
      const { games = [] } = await r.json();
      const g = games.find(x => String(x.url || '').endsWith('/' + info.id));
      if (g?.pgn) return { pgn: g.pgn, url: g.url, white: g.white?.username, black: g.black?.username };
    }
  }
  throw new LookupError('Found the game, but chess.com hasn’t published its PGN yet. Try again in a minute, or paste the PGN.', 404);
}
