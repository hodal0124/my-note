// 엑셀에서 복사한 표를 브라우저 안에서 요약합니다. 원본 행(이름, 링크 등)은 돌려주지 않습니다.
export function parse(text) {
  text = text.replace(/^\uFEFF/, ''); const sep = text.includes('\t') ? '\t' : ',', rows = []; let row = [], c = '', q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"' && c === '') q = true;
    else if (ch === sep) { row.push(c.trim()); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(c.trim()); rows.push(row); row = []; c = ''; }
    else c += ch; }
  row.push(c.trim()); rows.push(row);
  return rows.filter(r => r.some(Boolean));
}
// 숫자가 아니면 null. 빈칸은 0이 아니라 '값 없음'이다.
export function number(s) {
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(만|천|k|m)?\s*(회|개|건|명)?$/i.exec(s || ''); if (!m) return null;
  return Math.round(Number(m[1].replace(/,/g, '') + (m[2] || '')) * ({ 만: 1e4, 천: 1e3, k: 1e3, m: 1e6 }[m[3]?.toLowerCase()] || 1) * 100) / 100;
}
const METRIC = /조회|좋아요|댓글|저장|공유|도달|노출|재생|방문|공감|스크랩|반응|관심|채팅|문의|단골|클릭|view|like|comment|save|share|reach|impression/i;
const NOT = /일자|날짜|여부|순위|링크|url|키워드/i, TOTAL = /^(총\s*)?(합계|총합|총계|소계|평균|계|total|sum|average|avg)$/i;
export function read(text) {
  const all = parse(text); if (!all.length) return null;
  const w = Math.max(...all.map(r => r.length));
  // 제목 줄: 앞쪽 5줄 안에서 지표 이름이 있는 첫 줄. 없으면 숫자가 전혀 없는 첫 줄.
  let h = all.slice(0, 5).findIndex(r => r.some(x => METRIC.test(x) && x.length < 30 && !/^https?:/i.test(x)));
  if (h < 0 && all.length > 1 && all[0].every(x => number(x) == null)) h = 0;
  const body = all.slice(h + 1), rows = body.filter(r => !r.some(x => TOTAL.test(x)));
  const cols = [...Array(w)].map((_, i) => { const v = rows.map(r => r[i]).filter(Boolean), k = v.filter(x => number(x) != null).length, name = (h >= 0 && all[h][i] || `${i + 1}번째 열`).replace(/\s+/g, ' ').slice(0, 30);
    return { i, name, count: k, ok: k > 0 && k >= v.length * .5, on: h >= 0 && METRIC.test(name) && !NOT.test(name) }; }).filter(c => c.ok);
  return { rows, cols, skipped: body.length - rows.length };
}
const sum = a => a.reduce((t, x) => t + x, 0);
const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
export function summarize(rows, cols) {
  const data = rows.map(r => cols.map(c => number(r[c.i]))), posted = data.filter(r => r.some(x => x != null));
  const stats = cols.map((c, i) => { const v = data.map(r => r[i]).filter(x => x != null); return { name: c.name, n: v.length, sum: sum(v), avg: sum(v) / v.length, med: median(v), max: Math.max(...v) }; });
  const key = Math.max(0, cols.findIndex(c => /조회|재생|view/i.test(c.name))), re = cols.flatMap((c, i) => /좋아요|댓글|저장|공유|공감|스크랩|like|comment|save|share/i.test(c.name) ? [i] : []);
  const seen = /조회|재생|view/i.test(cols[key].name) ? data.filter(r => r[key] > 0) : [], base = sum(seen.map(r => r[key]));
  return { people: rows.length, posts: posted.length, stats, key, rate: base && re.length ? sum(seen.map(r => sum(re.map(i => r[i] ?? 0)))) / base * 100 : null,
    top: posted.filter(r => r[key] != null).sort((a, b) => b[key] - a[key]).slice(0, 10) };
}

/* ---------- 통장 표 붙여넣기 ---------- */
const GUESS = [['주택청약', /청약/], ['가상자산', /코인|비트|가상자산|crypto/i], ['연금저축', /연금|irp/i], ['ISA', /isa/i], ['CMA', /cma/i], ['적금', /적금/], ['주식·ETF', /주식|etf|증권/i], ['부채', /대출|부채/], ['현금', /현금/]];
const day = s => { const m = /(?<!\d)(\d{4}|\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?!\d)/.exec(s || ''); if (!m) return ''; const y = +m[1] + (m[1].length === 2 ? 2000 : 0), d = new Date(Date.UTC(y, m[2] - 1, +m[3])); return d.getUTCMonth() + 1 === +m[2] && d.getUTCDate() === +m[3] ? d.toISOString().slice(0, 10) : ''; };
const money = s => number((s || '').replace(/원$/, '').trim());
export function readAccounts(text, types) {
  const all = parse(text), h = all.slice(0, 5).findIndex(r => r.some(x => /잔액|금액/.test(x)) && r.some(x => /계좌|통장|이름/.test(x)));
  if (h < 0) return null;
  const col = re => all[h].findIndex(x => re.test(x)), c = { name: col(/계좌|통장|이름/), type: col(/종류|유형/), open: col(/잔액/) < 0 ? col(/금액/) : col(/잔액/), plan: col(/매달|매월|월\s*납입|월\s*입금/), day: col(/입금일|납입일/), end: col(/만기/), memo: col(/비고|메모/) };
  const ok = [], bad = [];
  for (const r of all.slice(h + 1)) { const get = k => c[k] < 0 ? '' : r[c[k]] || '', name = get('name'), memo = get('memo'); if (TOTAL.test(name) || !name) continue;
    const open = money(get('open')); if (open == null) { bad.push(name); continue; }
    // 따로 열이 없으면 비고의 '27.04.19 만기', '월 50만'에서 읽는다.
    const inMemo = /월\s*([\d,.]+\s*[만천]?)\s*원?/.exec(memo.replace(/\d{2,4}[.\-/]\d{1,2}[.\-/]\d{1,2}/g, '')), d = Number(get('day').replace(/[^\d]/g, ''));
    ok.push({ name: name.slice(0, 60), type: types.includes(get('type')) ? get('type') : GUESS.find(([, re]) => re.test(name))?.[0] ?? '예금', open, plan: (c.plan >= 0 ? money(get('plan')) : inMemo && money(inMemo[1])) ?? 0, day: d >= 1 && d <= 31 ? d : '', end: day(get('end')) || (/만기/.test(memo) ? day(memo) : ''), memo: memo.slice(0, 200) }); }
  return { ok, bad };
}
