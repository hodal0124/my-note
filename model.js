export const TYPES = ['예금', '적금', 'CMA', '연금저축', 'ISA', '주식·ETF', '주택청약', '가상자산', '현금', '기타 자산', '부채'];
export const blank = () => ({ accounts: [], companies: [], clients: [], results: [], camps: [], goals: [] });
export const ym = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
export const shift = (m, n) => { const [y, k] = m.split('-').map(Number); return ym(new Date(y, k - 1 + n, 1)); };
const upto = (map, m) => Object.entries(map).reduce((t, [k, v]) => k <= m ? t + v : t, 0);
// 잔액 = 시작 잔액 + 월별 입금 합계 + 보정(이자·수익·출금). 부채는 입금(상환)만큼 줄어든다.
export const balance = (a, m) => m < a.from || (a.closed && m >= a.closed) ? 0 : a.open + (a.type === '부채' ? -1 : 1) * upto(a.dep, m) + upto(a.adj, m);
export const total = (S, m) => S.accounts.reduce((t, a) => t + (a.type === '부채' ? -1 : 1) * balance(a, m), 0);
export const deposited = (S, m) => S.accounts.reduce((t, a) => t + (a.dep[m] ?? 0), 0);
export const active = (a, m) => m >= a.from && !(a.closed && m >= a.closed);
export const first = S => S.accounts.map(a => a.from).sort()[0] ?? null;
// 전월 대비. 전월 값이 없거나 0 이하이면 비율을 만들지 않는다.
export const change = (now, prev) => prev == null || now == null ? null : { d: now - prev, p: prev > 0 ? (now - prev) / prev * 100 : null };
export const series = (S, end, n = 12) => { const f = first(S), o = []; if (f) for (let i = n - 1; i >= 0; i--) { const m = shift(end, -i); if (m >= f) o.push([m, total(S, m)]); } return o; };
// 만기까지 남은 일수. 만기가 없으면 null.
export const dday = (s, now = new Date()) => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5); };
