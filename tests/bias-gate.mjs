// Bias gate (N6/N11): fail if a knowledge-free cue lets a test-taker game the bank.
// Run: node tests/bias-gate.mjs
// Scope decisions (documented in the rollout report):
// - QUIZZES: all metrics gated, subject to minimum samples (a metric with too
//   few applicable items is reported but not gated).
// - FILLS: options are single code tokens (len/get/range/...). Lengthening one
//   would change the token itself, so length is reported only, not gated.
//   Assertion/hedge words do not occur in token options either.
// (Ported from the python-app lane's gate; in this tree FILLS are exported
// from data/quizzes.js, so no app.js extraction is needed.)
import { QUIZZES, FILLS } from '../data/quizzes.js';

let failures = [];
function report(label, value, gate) {
  console.log(`${label}: ${value}${gate ? '' : ' (report only)'}`);
}
function gateCheck(label, cond, detail) {
  console.log(`${label}: ${detail} -> ${cond ? 'OK' : 'FAIL'}`);
  if (!cond) failures.push(label);
}

function uniquelyLongestRate(bank) {
  let hit = 0;
  for (const q of bank) {
    const lens = q.options.map(o => String(o).length);
    const cl = lens[q.answer];
    if (lens.every((l, i) => i === q.answer || l < cl)) hit++;
  }
  return { hit, n: bank.length, rate: hit / bank.length };
}

// --- N6: correct answer is uniquely the longest choice ---
const lb = uniquelyLongestRate(QUIZZES);
gateCheck('N6 length bias (QUIZZES)', lb.rate <= 0.40, `${lb.hit}/${lb.n} = ${(lb.rate * 100).toFixed(1)}% (threshold 40%)`);
const lbf = uniquelyLongestRate(FILLS);
report('N6 length bias (FILLS, code tokens)', `${lbf.hit}/${lbf.n} = ${(lbf.rate * 100).toFixed(1)}%`);

// --- N11: assertion / hedge word divergence between correct and wrong options ---
const ASSERT = ['必ず', '全て', 'すべて', '絶対', '決して', 'のみ', '一切', '常に'];
const HEDGE = ['場合がある', 'ことがある', 'など', 'を含む', '可能性'];
function divergence(bank, words) {
  let cHit = 0, cTot = 0, wHit = 0, wTot = 0;
  for (const q of bank) q.options.forEach((o, i) => {
    const hit = words.some(w => String(o).includes(w));
    if (i === q.answer) { cTot++; if (hit) cHit++; } else { wTot++; if (hit) wHit++; }
  });
  return { cHit, cTot, wHit, wTot, diff: Math.abs(cHit / cTot - wHit / wTot), total: cHit + wHit };
}
for (const [name, words] of [['assertion', ASSERT], ['hedge', HEDGE]]) {
  const d = divergence(QUIZZES, words);
  const detail = `correct ${d.cHit}/${d.cTot} vs wrong ${d.wHit}/${d.wTot}, divergence ${(d.diff * 100).toFixed(1)}pt`;
  if (d.total >= 10) gateCheck(`N11 ${name} divergence (QUIZZES)`, d.diff <= 0.15, detail + ' (threshold 15pt)');
  else report(`N11 ${name} divergence (QUIZZES)`, detail + ` (only ${d.total} options contain such words; below min sample 10)`);
}

// --- N11: numeric options — correct answer must not cluster at the median ---
{
  let n = 0; const ranks = [0, 0, 0, 0];
  for (const q of QUIZZES) {
    const vals = q.options.map(o => { const s = String(o).trim(); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; });
    if (vals.every(v => v !== null) && new Set(vals).size === 4) {
      n++;
      const sorted = [...vals].sort((a, b) => a - b);
      ranks[sorted.indexOf(vals[q.answer])]++;
    }
  }
  const mid = n ? (ranks[1] + ranks[2]) / n : 0;
  const detail = `n=${n}, ranks(asc)=${ranks.join('/')}, middle-two share=${(mid * 100).toFixed(1)}%`;
  if (n >= 10) gateCheck('N11 numeric median bias (QUIZZES)', mid <= 0.75, detail + ' (threshold 75%)');
  else report('N11 numeric median bias (QUIZZES)', detail + ' (below min sample 10)');
}

// --- N11: keyword overlap between question text and options ---
{
  const wordsOf = t => new Set(String(t).match(/[A-Za-z_][A-Za-z0-9_]*|[ぁ-んァ-ヶ一-龥]{2,}/g) || []);
  let applicable = 0, top = 0;
  for (const q of QUIZZES) {
    const qw = wordsOf(q.question);
    if (!qw.size) continue;
    const ov = q.options.map(o => { let c = 0; for (const w of wordsOf(o)) if (qw.has(w)) c++; return c; });
    if (Math.max(...ov) === 0) continue;
    applicable++;
    if (ov.indexOf(Math.max(...ov)) === q.answer && ov.filter(v => v === Math.max(...ov)).length === 1) top++;
  }
  const rate = applicable ? top / applicable : 0;
  const detail = `applicable=${applicable}, correct is unique top-overlap=${top} (${(rate * 100).toFixed(1)}%)`;
  if (applicable >= 10) gateCheck('N11 keyword-overlap bias (QUIZZES)', rate <= 0.50, detail + ' (threshold 50%)');
  else report('N11 keyword-overlap bias (QUIZZES)', detail + ' (below min sample 10)');
}

if (failures.length) { console.log('BIAS GATE FAIL: ' + failures.join(', ')); process.exit(1); }
console.log('BIAS GATE PASS');
