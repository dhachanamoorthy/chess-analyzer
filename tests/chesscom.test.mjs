// Tests for chess.com link handling. chess.com is mocked: no network needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGameLink, fetchGamePgn, LookupError } from '../js/chesscom.js';
import { GET } from '../api/game.js';

test('parseGameLink understands the common link forms', () => {
  const id = '188730765968';
  for (const [text, type] of [
    [`https://www.chess.com/game/live/${id}`, 'live'],
    [`https://www.chess.com/game/daily/${id}`, 'daily'],
    [`https://www.chess.com/game/${id}?move=12`, null],
    [`https://chess.com/live/game/${id}`, 'live'],
    [`https://www.chess.com/daily/game/${id}`, 'daily'],
    [`https://www.chess.com/analysis/game/live/${id}?tab=review`, 'live'],
    [`https://www.chess.com/de/game/live/${id}`, 'live'],
    [`Check out this #chess game: A vs B https://www.chess.com/game/live/${id} via @chesscom`, 'live'],
  ]) assert.deepEqual(parseGameLink(text), { type, id }, text);
  assert.equal(parseGameLink('https://www.chess.com/member/hikaru'), null);
  assert.equal(parseGameLink('https://lichess.org/abcdef'), null);
  assert.equal(parseGameLink(''), null);
});

// Minimal fake of the two chess.com endpoints.
function fakeChessCom({ finished = true, archive = true } = {}){
  const calls = [];
  const fetch = async url => {
    calls.push(url);
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (url === 'https://www.chess.com/callback/live/game/111111') return ok({
      game: { isFinished: finished, endTime: Date.UTC(2026, 11, 4) / 1000, pgnHeaders: { White: 'Alice', Black: 'Bob' } },
      players: { top: { username: 'Bob' }, bottom: { username: 'Alice' } },
    });
    if (url === 'https://api.chess.com/pub/player/alice/games/2026/12' && archive) return ok({ games: [
      { url: 'https://www.chess.com/game/live/999', pgn: 'other' },
      { url: 'https://www.chess.com/game/live/111111', pgn: '[White "Alice"]\n\n1. e4 *', white: { username: 'Alice' }, black: { username: 'Bob' } },
    ] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetch, calls };
}

test('fetchGamePgn finds the game in the white player\'s monthly archive', async () => {
  const { fetch, calls } = fakeChessCom();
  const g = await fetchGamePgn({ type: null, id: '111111' }, { fetch });
  assert.equal(g.white, 'Alice');
  assert.match(g.pgn, /1\. e4/);
  assert.equal(calls[0], 'https://www.chess.com/callback/live/game/111111');
});

test('fetchGamePgn explains in-progress and missing games', async () => {
  await assert.rejects(fetchGamePgn({ type: 'live', id: '111111' }, fakeChessCom({ finished: false })), e => e instanceof LookupError && e.status === 409);
  await assert.rejects(fetchGamePgn({ type: 'live', id: '222222' }, fakeChessCom()), e => e.status === 404 && /not found/i.test(e.message));
  await assert.rejects(fetchGamePgn({ type: 'live', id: '111111' }, fakeChessCom({ archive: false })), /hasn’t published/);
});

test('GET /api/game rejects non-links with 400', async () => {
  const r = await GET(new Request('http://x/api/game?url=hello'));
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /chess\.com game link/);
});
