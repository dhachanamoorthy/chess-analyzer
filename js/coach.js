// Claude coach: builds the prompt from the engine results and validates Claude's JSON reply.
// The call itself is made in app.js through the artifact `sample` capability (only available inside Claude).
import { KEY, win, evLabel, pvSan, moveNo, opening } from './analysis.js';

const QUIET = new Set(['book', 'best', 'excellent', 'good']);

/** Prompt for Claude. `side` is 'w' or 'b': the player being coached. */
export function buildPrompt(g, side){
  const H = g.headers, me = side === 'w' ? 'White' : 'Black';
  const moves = g.moves.map((m, i) => (m.color === 'w' ? `${i / 2 + 1}. ` : '') + m.san + (g.cls[i] && !QUIET.has(g.cls[i]) ? `(${g.cls[i]})` : '')).join(' ');
  const picks = g.moves
    .map((m, i) => ({ i, k: g.cls[i], d: Math.abs(win(g.ev[i].cp) - win(g.ev[i + 1].cp)) }))
    .filter(x => KEY.has(x.k)).sort((a, b) => b.d - a.d).slice(0, 10).sort((a, b) => a.i - b.i);
  const km = picks.map(({ i, k }) => {
    const top = g.lines[i]?.[0];
    return `- ply ${i + 1}: ${moveNo(g, i)} ${g.moves[i].san} by ${g.moves[i].color === 'w' ? 'White' : 'Black'} = ${k}; eval ${evLabel(g.ev[i])} -> ${evLabel(g.ev[i + 1])} (White's view); engine best: ${top ? pvSan(g.fens[i], top.pv, 1) : 'n/a'}; best line: ${top ? pvSan(g.fens[i], top.pv, 6) : 'n/a'}; FEN before: ${g.fens[i]}`;
  }).join('\n');
  return `You are a friendly, concrete chess coach reviewing a game for the player who had ${me}. Stockfish already evaluated every move; trust its evaluations and lines and do not invent variations beyond them. Speak to the player as "you".

Game: ${H.White || 'White'} (${H.WhiteElo || '?'}) vs ${H.Black || 'Black'} (${H.BlackElo || '?'}), result ${H.Result || '*'}, time control ${H.TimeControl || '?'}, opening ${opening(H) || 'unknown'}${H.Termination ? ', ' + H.Termination : ''}.
Moves with engine labels: ${moves}

Key moments (ply numbers count half-moves from 1):
${km || '- none'}

Reply with JSON only, no markdown fences, exactly this shape:
{"summary":"2-3 sentences on how the game went for ${me}","phases":{"opening":"1-2 sentences","middlegame":"1-2 sentences","endgame":"1-2 sentences, or empty if no endgame"},"moments":[{"ply":<ply number from the list>,"text":"1-3 sentences: what the move missed or achieved, the idea behind the better move, in plain words"}],"lessons":["3 short, practical take-aways for ${me}"]}
Give one "moments" entry per key moment listed.`;
}

/**
 * Turn Claude's reply (any shape) into a safe review object. Everything stays plain text:
 * the UI renders it with textContent, never as HTML.
 * Result: { summary, phases: { opening, middlegame, endgame }, moments: { [ply]: text }, lessons: string[] }
 */
export function normalizeCoach(v){
  const str = x => typeof x === 'string' ? x : '';
  const moments = {};
  for (const m of Array.isArray(v?.moments) ? v.moments : []) if (Number.isInteger(+m?.ply) && str(m.text)) moments[+m.ply] = m.text;
  return {
    summary: str(v?.summary),
    phases: { opening: str(v?.phases?.opening), middlegame: str(v?.phases?.middlegame), endgame: str(v?.phases?.endgame) },
    moments,
    lessons: (Array.isArray(v?.lessons) ? v.lessons : []).filter(x => typeof x === 'string').slice(0, 5),
  };
}

/** Pull the JSON object out of a free-text reply (fallback when `sample.json` is unavailable). */
export const extractJson = text => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
