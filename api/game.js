// Vercel serverless function: GET /api/game?url=<chess.com game link>  →  { pgn, url, white, black }
// Errors: { error } with status 400 (bad link), 404 (not found), 409 (game in progress) or 502 (chess.com trouble).
// Finished games never change, so successful answers are cached at the edge for a day.
import { parseGameLink, fetchGamePgn, LookupError } from '../js/chesscom.js';

const HEADERS = { 'User-Agent': 'chess-game-review/0.1 (open-source game review app; PGN lookup)', Accept: 'application/json' };

const json = (body, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache } });

export async function GET(request){
  const link = parseGameLink(new URL(request.url).searchParams.get('url'));
  if (!link) return json({ error: 'That isn’t a chess.com game link. It should look like https://www.chess.com/game/live/123456789.' }, 400);
  try {
    const game = await fetchGamePgn(link, { headers: HEADERS });
    return json(game, 200, 'public, max-age=3600, s-maxage=86400');
  } catch (e) {
    if (e instanceof LookupError) return json({ error: e.message }, e.status);
    return json({ error: 'Couldn’t reach chess.com. Try again, or paste the PGN.' }, 502);
  }
}
