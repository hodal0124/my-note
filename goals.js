// 목표 유형: steps(세부 단계), number(숫자), asset(총자산 자동 연결)
export const GOAL_TYPES = [['steps', '세부 단계 체크'], ['number', '숫자로 측정'], ['asset', '총자산과 자동 연결']];
export function amount(s) { // 5천만, 1억 2천만, 50,000,000
  s = String(s).replace(/[,\s원]/g, ''); if (!s) return null; let t = 0, m;
  if ((m = /^(\d+(?:\.\d+)?)억/.exec(s))) { t += m[1] * 1e8; s = s.slice(m[0].length); }
  if ((m = /^(\d+(?:\.\d+)?)천만/.exec(s))) { t += m[1] * 1e7; s = s.slice(m[0].length); }
  if ((m = /^(\d+(?:\.\d+)?)만/.exec(s))) { t += m[1] * 1e4; s = s.slice(m[0].length); }
  if (s && !/^\d+$/.test(s)) return null; return Math.round(t + Number(s || 0));
}
const DATE = /^(20\d\d)-(\d\d)-(\d\d)$/;
const real = s => { const m = DATE.exec(s); if (!m) return false; const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3])); return d.toISOString().slice(0, 10) === s; };
// '목표 | 2027-06-30' 아래에 '- 단계 | 2027-02-28'. '자산 5천만', '숫자 0/24 건'도 칸으로 쓸 수 있다.
export function parseGoals(text, year, id) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) { const l = raw.trim(); if (!l) continue; const sub = /^[-•*]\s*/.exec(l), p = l.slice(sub ? sub[0].length : 0).split('|').map(x => x.trim()), due = p.slice(1).find(real) || '';
    if (sub && out.length) { if (p[0]) out.at(-1).steps.push({ id: id(), t: p[0], due, done: false }); continue; }
    const t = p[0].replace(/^\d+\s*[.)]\s*/, ''); if (!t) continue;
    const g = { id: id(), t, due, year: due ? +due.slice(0, 4) : year, type: 'steps', target: '', now: '', unit: '', done: false, steps: [] };
    for (const x of p.slice(1)) { let m; if ((m = /^자산\s*(.+)$/.exec(x)) && amount(m[1])) { g.type = 'asset'; g.target = amount(m[1]); } else if ((m = /^숫자\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(.*)$/.exec(x)) && +m[2]) Object.assign(g, { type: 'number', now: +m[1], target: +m[2], unit: m[3] }); }
    out.push(g); }
  return out;
}
export function progress(g, total) {
  if (g.done) return 100;
  const r = g.type === 'asset' ? total / g.target : g.type === 'number' ? (g.now || 0) / g.target : g.steps.length ? g.steps.filter(s => s.done).length / g.steps.length : 0;
  return Math.max(0, Math.min(100, r * 100 || 0));
}
