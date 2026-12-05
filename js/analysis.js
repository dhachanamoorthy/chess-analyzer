// Pure game-analysis logic: PGN parsing, evaluation maths, move classification.
// No DOM access here, so this module runs in Node for tests (see tests/analysis.test.mjs).
//
// Shared data shape ("game", called `g` below), filled by parsePgn() and the engine pass:
//   g.moves[i]  chess.js verbose move for half-move i (0-based). Fields used: san, lan, color, piece, captured, promotion, from, to, before, after
//   g.fens[p]   FEN of position p; p = 0 is the start, p = i + 1 is the position after move i
//   g.ev[p]     evaluation of position p from WHITE's point of view: { cp, mate? }
//               cp is centipawns; for a forced mate cp is ±(10000 - 10·|mate|) and mate is signed (+ = White mates)
//   g.lines[p]  engine lines for position p: [{ cp, mate?, pv: ['e2e4', ...] }], best first
//   g.cls[i]    classification of move i (one of ORDER)
//   g.acc[i]    accuracy 0..100 of move i
import { Chess } from '../lib/chess.js';

export const ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
export const LABEL = { brilliant: 'Brilliant', great: 'Great', best: 'Best', excellent: 'Excellent', good: 'Good', book: 'Book', inaccuracy: 'Inaccuracy', mistake: 'Mistake', miss: 'Miss', blunder: 'Blunder' };
/** Classes that mean "worse than the engine's move". */
export const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
/** Classes worth stopping at in review mode and sending to the coach. */
export const KEY = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder']);
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Win chance 0..100 for the side the centipawns favour (Lichess formula). */
export const win = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
/** Accuracy 0..100 of one move from the drop in win chance (Lichess formula). */
export const moveAccuracy = drop => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
/** Evaluation as text: "+1.4", "-0.3", "M3", "-M2", "1-0". */
export const evLabel = e => !e ? '' : e.mate != null
  ? (e.mate === 0 ? (e.cp > 0 ? '1-0' : '0-1') : (e.cp > 0 ? 'M' : '-M') + Math.abs(e.mate))
  : (e.cp > 0 ? '+' : '') + (e.cp / 100).toFixed(1);
export const mateEval = mate => ({ mate, cp: Math.sign(mate || 1) * (10000 - Math.abs(mate) * 10) });

/** Parse the first game of a PGN. Throws an Error with a user-facing message. */
export function parsePgn(text){
  text = (text || '').trim();
  if (!text) throw new Error('Paste a PGN first.');
  if (/^https?:\/\//i.test(text)) throw new Error('That link isn’t a chess.com game. Paste a chess.com game link or a PGN.');
  const first = text.split(/\n\s*\n(?=\[Event )/)[0];
  const c = new Chess();
  try { c.loadPgn(first); } catch (e) { throw new Error('That PGN couldn’t be read: ' + (e.message || 'invalid format')); }
  const moves = c.history({ verbose: true });
  if (!moves.length) throw new Error('No moves found in that PGN.');
  const clkByFen = new Map();
  for (const { fen, comment } of c.getComments()) {
    const m = /%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(comment || '');
    if (m) clkByFen.set(fen, +m[1] * 3600 + +m[2] * 60 + +m[3]);
  }
  return {
    moves,
    headers: c.getHeaders(),
    fens: [moves[0].before, ...moves.map(m => m.after)],
    clk: [null, ...moves.map(m => clkByFen.get(m.after) ?? null)], // seconds left for the mover after move p-1
  };
}

/** Evaluation of a finished position without asking the engine, or null if play continues. */
export function terminalEval(fen){
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: (c.turn() === 'w' ? -1 : 1) * 10000, mate: 0 };
  if (c.isStalemate() || c.isInsufficientMaterial()) return { cp: 0 };
  return null;
}

/**
 * Engine horizon fix, run once after every position has an evaluation.
 * Walking backwards, a position is worth at least what the move actually played reached,
 * and exactly that when the played move was the engine's own first choice.
 * Example: at depth 13 Stockfish misses 16.Qb8+! in the Opera Game; this pass carries the mate back.
 */
export function backfill(g){
  for (let p = g.moves.length - 1; p >= 0; p--) {
    const s = g.moves[p].color === 'w' ? 1 : -1, a = g.ev[p + 1], b = g.ev[p];
    const isBest = g.lines[p]?.[0]?.pv?.[0] === g.moves[p].lan;
    if (!a || !b || !(isBest || s * a.cp > s * b.cp + 20)) continue;
    if (a.mate != null) {
      const sg = Math.sign(a.cp), mating = sg === s, m = Math.abs(a.mate) + (mating ? 1 : 0);
      g.ev[p] = { mate: sg * m, cp: sg * (10000 - m * 10) };
    } else g.ev[p] = { cp: a.cp };
  }
}

/**
 * Classify move i and set g.cls[i] and g.acc[i]. Needs g.ev[i], g.ev[i+1] and g.lines[i].
 * Thresholds are drops in the mover's win chance (percentage points).
 */
export function classify(g, i){
  const m = g.moves[i], s = m.color === 'w' ? 1 : -1;
  const wb = win(s * g.ev[i].cp), wa = win(s * g.ev[i + 1].cp), drop = Math.max(0, wb - wa);
  const top = g.lines[i] || [], isBest = top[0] && top[0].pv[0] === m.lan;
  const prevBad = i > 0 && ['mistake', 'blunder'].includes(g.cls[i - 1]);
  const inBook = i < 12 && drop <= 3 && g.cls.slice(0, i).every(x => x === 'book');
  let k;
  if (inBook) k = 'book';
  else if (isBest || drop < 0.6) {
    k = 'best';
    if (isSacrifice(m) && wa >= 45) k = 'brilliant';
    else if (top[1] && win(s * top[0].cp) - win(s * top[1].cp) >= 12 && wb < 88 && !isRecapture(g, i)) k = 'great';
  }
  else if (drop < 2) k = 'excellent';
  else if (drop < 5) k = 'good';
  else if (prevBad && drop >= 8 && wa >= 30) k = 'miss';
  else if (drop < 10) k = 'inaccuracy';
  else if (drop < 20) k = 'mistake';
  else k = 'blunder';
  g.cls[i] = k;
  g.acc[i] = k === 'book' ? 100 : moveAccuracy(drop);
  return k;
}

export function classifyAll(g){ for (let i = 0; i < g.moves.length; i++) classify(g, i); }

/** A non-pawn piece left where a cheaper piece can take it, or undefended and attacked. */
export function isSacrifice(m){
  if (m.piece === 'p' || m.piece === 'k' || m.promotion) return false;
  const v = VAL[m.piece], got = m.captured ? VAL[m.captured] : 0;
  if (got >= v) return false;
  const c = new Chess(m.after), opp = m.color === 'w' ? 'b' : 'w';
  if (c.isCheckmate()) return false;
  const att = c.attackers(m.to, opp);
  if (!att.length) return false;
  const defended = c.attackers(m.to, m.color).length > 0;
  return att.some(sq => VAL[c.get(sq).type] + got < v) || !defended;
}
export const isRecapture = (g, i) => i > 0 && !!g.moves[i - 1].captured && g.moves[i].to === g.moves[i - 1].to;

/** Average accuracy of one side ('w' | 'b'). */
export function sideAccuracy(g, color){
  const xs = g.acc.filter((a, i) => a != null && g.moves[i].color === color);
  return xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : 0;
}

/** UCI line ("e2e4 e7e5 …") from a FEN to numbered SAN ("1. e4 e5 …"). Stops at the first illegal move. */
export function pvSan(fen, pv, max = 6){
  const c = new Chess(fen), out = [];
  for (const u of (pv || []).slice(0, max)) {
    let mv; try { mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    const no = mv.before.split(' ')[5];
    out.push(mv.color === 'w' ? `${no}. ${mv.san}` : (out.length ? mv.san : `${no}… ${mv.san}`));
  }
  return out.join(' ');
}
export const moveNo = (g, i) => `${Math.floor(i / 2) + 1}${g.moves[i].color === 'w' ? '.' : '…'}`;

/** Opening name from the PGN headers (Lichess "Opening" or chess.com "ECOUrl"). */
export function opening(H){
  if (H.Opening) return H.Opening;
  const s = decodeURIComponent((H.ECOUrl || '').split('/').pop() || '');
  return s ? s.replace(/-/g, ' ').replace(/\.\.\./g, '…') : (H.ECO || '');
}
