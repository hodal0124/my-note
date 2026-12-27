import { firebaseConfig } from './config.js';
import * as V from './vault.js';
import * as M from './model.js';
import * as T from './sheet.js';
import * as G from './goals.js';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
let store, user, S = null, key = null, salt = null, rev = 0, dirty = false, saving = null, failed = '', hidden = true, view = 'home', idle, timer, remote = null, pending = null, epoch = 0;
const demo = location.hash === '#demo';

/* ---------- 표시 ---------- */
const won = n => hidden ? '••••••원' : Math.round(n).toLocaleString('ko-KR') + '원';
const int = s => Math.min(1e13, Number(String(s).replace(/[^\d]/g, '')) || 0);
const month = m => { const [y, k] = m.split('-'); return `${y}년 ${+k}월`; };
const pct = p => (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '%';
const mom = c => !c ? '<span class="sub">전월 기록 없음</span>' : c.d === 0 ? '<span class="chip">변동 없음</span>' : `<span class="chip ${c.d > 0 ? 'up' : 'dn'}">${c.p == null ? (c.d > 0 ? '+' : '−') + won(Math.abs(c.d)) : pct(c.p)}</span>`;
const due = a => { const d = M.dday(a.end); return d == null ? '<span class="sub">없음</span>' : `${a.end.replaceAll('-', '.')} <span class="chip ${d >= 0 && d <= 30 ? 'hot' : ''}">${d > 0 ? 'D-' + d : d === 0 ? '오늘 만기' : '만기 지남'}</span>`; };
const btn = (a, l, id = '', c = '') => `<button data-a="${a}" data-id="${esc(id)}" class="${c}">${l}</button>`;
// 증권 문양(기요셰)
function rosette(svg) {
  svg.setAttribute('viewBox', '-300 -300 600 600'); let h = '';
  // [중심 반지름, 진폭, 물결 수, 겹치는 선 수]
  for (const [R, A, n, c] of [[236, 56, 12, 12], [150, 40, 16, 10], [84, 26, 12, 8]]) for (let k = 0; k < c; k++) { let d = '';
    for (let i = 0; i <= 720; i++) { const t = i / 720 * 2 * Math.PI, r = R + A * Math.sin(n * t + k / c * 2 * Math.PI) * (.72 + .28 * Math.cos(n / 2 * t)); d += (i ? 'L' : 'M') + (r * Math.cos(t)).toFixed(1) + ' ' + (r * Math.sin(t)).toFixed(1); }
    h += `<path d="${d}" fill="none" stroke="currentColor" stroke-width=".55"/>`; }
  svg.innerHTML = h;
}
rosette($('#gate .ros'));

/* ---------- 로그인·잠금 ---------- */
const ERR = { 'permission-denied': '접근 권한이 없는 계정입니다.', unavailable: '서버에 연결할 수 없습니다. 인터넷 연결을 확인하세요.', 'auth/popup-blocked': '로그인 창이 차단됐습니다. 브라우저에서 팝업을 허용하세요.', 'auth/popup-closed-by-user': '로그인이 취소됐습니다.', 'auth/cancelled-popup-request': '로그인이 취소됐습니다.', 'auth/unauthorized-domain': 'Firebase 승인 도메인에 이 사이트 주소가 없습니다.', 'auth/network-request-failed': '인터넷 연결을 확인하세요.' };
const msg = e => ERR[e.code] || (e.code ? '오류가 발생했습니다. (' + e.code + ')' : e.message);
function gate(html, run) {
  $('#app').hidden = true; $('#gate').hidden = false; $('#view').textContent = ''; $('#dlg').close(); $('#dlg').textContent = '';
  const f = document.createElement('form'); f.innerHTML = html + '<p class="err" role="alert"></p>'; $('#step').replaceChildren(f);
  f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('.p'), er = f.querySelector('.err'); if (!b || b.disabled) return; const l = b.textContent; b.disabled = true; b.textContent = '확인 중'; er.textContent = ''; try { await run(f); } catch (x) { er.textContent = msg(x); } finally { b.disabled = false; b.textContent = l; } };
  f.onclick = e => { if (e.target.dataset.out !== undefined) logout(); };
  f.querySelector('input')?.focus();
}
const OUT = '<button type="button" class="t" data-out>다른 계정으로 로그인</button>';
const loginGate = () => gate('<button class="p">구글 계정으로 로그인</button>', () => store.login());
async function enter() {
  gate('<p>불러오는 중</p>', () => {});
  const ep = epoch; let r;
  try { r = await store.load(); } catch (e) {
    if (ep !== epoch) return;
    return e.code === 'permission-denied'
      ? gate(`<p>이 계정에는 접근 권한이 없습니다.</p><p class="sub" style="margin-top:14px">사이트 주인이라면 아래 사용자 ID를 Firebase 보안 규칙에 등록하세요.</p><code>${esc(user.uid)}</code>${OUT}`, () => {})
      : gate(`<p>${esc(msg(e))}</p><button class="p">다시 시도</button>${OUT}`, enter);
  }
  if (ep !== epoch) return;
  remote = r; r ? unlockGate() : createGate();
}
function unlockGate() {
  gate(`<label>암호화 비밀번호<input name="p" type="password" autocomplete="off" required></label><button class="p">열기</button>${OUT}`, async f => {
    const p = f.p.value, ep = epoch;
    // 잠금 전에 서버로 못 보낸 변경이 있으면 그것을 먼저 연다.
    if (!pending) { const r = await store.load(); if (r) remote = r; }
    const src = pending ?? remote, sl = V.saltOf(src.blob), k = await V.derive(p, sl), st = await V.open(src.blob, k);
    if (ep !== epoch) return;
    S = st; key = k; salt = sl; rev = src.rev; dirty = !!pending; pending = null; f.reset(); start();
  });
}
function createGate() {
  gate(`<p class="sub" style="margin-bottom:18px">데이터를 잠글 비밀번호를 만드세요. 구글 비밀번호와 다르게, 관련 없는 단어 4~5개를 이어 붙이면 좋습니다. 잊으면 누구도 복구할 수 없습니다.</p><label>암호화 비밀번호 (14자 이상)<input name="a" type="password" autocomplete="off"></label><label>한 번 더 입력<input name="b" type="password" autocomplete="off"></label><button class="p">시작하기</button>${OUT}`, async f => {
    V.checkPassword(f.a.value, f.b.value); const ep = epoch, sl = V.random(16), k = await V.derive(f.a.value, sl), st = M.blank();
    const n = await store.save(await V.seal(st, k, sl), 0); if (ep !== epoch) return;
    S = st; key = k; salt = sl; rev = n; dirty = false; f.reset(); start();
  });
}
function start() { $('#step').textContent = ''; $('#gate').hidden = true; $('#app').hidden = false; failed = ''; hidden = !demo; draw(); if (dirty) queue(); kick(); }
function wipe() { epoch++; clearTimeout(timer); clearTimeout(idle); S = key = salt = null; dirty = false; hidden = true; }
async function lock() {
  if (!S || demo) return; if (dirty) await flush(); if (!S) return;
  if (dirty) { const b = await V.seal(S, key, salt); pending = { blob: b, rev }; }
  wipe(); unlockGate();
}
async function logout() {
  if (S && dirty) await flush();
  if ((dirty || pending) && !confirm('아직 저장하지 못한 변경이 있습니다. 버리고 로그아웃할까요?')) return;
  wipe(); pending = remote = null; await store.logout();
}
const kick = () => { clearTimeout(idle); if (S && !demo) idle = setTimeout(lock, 6e5); };
for (const e of ['pointerdown', 'keydown']) addEventListener(e, kick);
addEventListener('beforeunload', e => { if (dirty || pending) e.preventDefault(); });

/* ---------- 자동 저장 ---------- */
let version = 0;
function touch() { version++; dirty = true; failed = ''; draw(); queue(); }
function queue() { clearTimeout(timer); timer = setTimeout(flush, 700); }
async function flush() {
  clearTimeout(timer); if (saving) { await saving; if (!dirty || failed) return; }
  if (!S || !dirty) return; if (demo) { dirty = false; return status(); }
  const v = version, ep = epoch;
  saving = (async () => { try { const n = await store.save(await V.seal(S, key, salt), rev); if (ep !== epoch) return; rev = n; failed = ''; if (v === version) dirty = false; else queue(); } catch (e) { failed = e.code === 'conflict' ? 'conflict' : msg(e); } })();
  status(); await saving; saving = null; if (ep === epoch) status();
}
function status() {
  if (!S) return; const s = $('#st');
  if (demo) s.textContent = '예시 화면 (저장되지 않음)';
  else if (failed) s.innerHTML = failed === 'conflict' ? `다른 기기에서 먼저 수정됨 ${btn('reload', '최신 내용 불러오기')}` : `저장 실패: ${esc(failed)} ${btn('retry', '다시 저장')}`;
  else s.textContent = dirty ? '저장 중' : '저장됨';
}
async function pull() {
  const ep = epoch; try { const r = await store.load(); if (ep !== epoch || !S || !r) return;
    if (r.rev === rev) return; if (dirty && failed !== 'conflict') return;
    remote = r; if (V.saltOf(r.blob) !== salt) { wipe(); return unlockGate(); }
    const st = await V.open(r.blob, key); if (ep !== epoch) return; S = st; rev = r.rev; dirty = false; failed = ''; draw();
  } catch (e) { if (failed) { failed = msg(e); status(); } }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (dirty) flush(); } else if (S && !dirty && !demo && !$('#dlg').open) pull(); });
$('#st').onclick = e => { const a = e.target.dataset.a; if (a === 'retry') { failed = ''; flush(); } if (a === 'reload' && confirm('이 기기에서 저장하지 못한 변경은 사라집니다. 최신 내용을 불러올까요?')) pull(); };

/* ---------- 입력 창 ---------- */
function dialog(html, onsubmit) { const d = $('#dlg'); d.innerHTML = html; d.oninput = e => { if ('won' in e.target.dataset) { const v = e.target.value; e.target.value = /\d/.test(v) ? int(v).toLocaleString('ko-KR') : ''; } };
  d.querySelectorAll('[data-x]').forEach(b => b.onclick = () => d.close());
  const f = d.querySelector('form'); if (f) f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('.p'); if (b.disabled) return; b.disabled = true; try { await onsubmit(f); d.close(); } catch (x) { f.querySelector('.err').textContent = msg(x); } finally { b.disabled = false; } };
  if (!d.open) d.showModal(); return d; }
$('#dlg').addEventListener('close', () => { $('#dlg').textContent = ''; });
const wonIn = (n, v, l) => `<label>${l}<input name="${n}" inputmode="numeric" data-won autocomplete="off" value="${v == null ? '' : v.toLocaleString('ko-KR')}"></label>`;
function form(title, fields, cur, done, del) {
  const d = dialog(`<form><h2>${title}</h2><div class="f">` + fields.map(([k, l, t, h, full]) => { const v = cur?.[k] ?? '', c = full || t === 'area' || t === 'check' ? 'full' : '';
    if (t === 'won') return wonIn(k, cur?.[k], l);
    if (t === 'check') return `<label class="c full"><input type="checkbox" name="${k}" ${v ? 'checked' : ''}>${l}</label>`;
    if (Array.isArray(t)) return `<label class="${c}">${l}<select name="${k}">${t.map(o => { const [a, b] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(a)}" ${a === v ? 'selected' : ''}>${esc(b)}</option>`; }).join('')}</select></label>`;
    return `<label class="${c}">${l}` + (t === 'area' ? `<textarea name="${k}" rows="2" placeholder="${h || ''}">${esc(v)}</textarea>` : `<input name="${k}" type="${t === 'dec' ? 'text' : t}" ${t === 'dec' ? 'inputmode="decimal"' : ''} autocomplete="off" placeholder="${h || ''}" value="${esc(v)}">`) + '</label>'; }).join('') +
    `</div><p class="err" role="alert"></p><div class="row end">${del ? '<button type="button" class="t" data-del>삭제</button>' : ''}<button type="button" data-x>취소</button><button class="p">확인</button></div></form>`, async f => {
    const o = {}; for (const [k, l, t] of fields) { const i = f.elements[k]; o[k] = t === 'check' ? i.checked : t === 'won' ? (i.value === '' ? null : int(i.value)) : t === 'password' ? i.value : i.value.trim(); if (t === 'dec' && o[k] !== '') { o[k] = Number(o[k].replace(/,/g, '')); if (!Number.isFinite(o[k])) throw Error(`${l}에는 숫자만 입력하세요.`); } if (t === 'month' && o[k] && !/^\d{4}-(0[1-9]|1[0-2])$/.test(o[k])) throw Error('월은 2026-12 형식으로 입력하세요.'); }
    await done(o); });
  if (del) d.querySelector('[data-del]').onclick = () => { if (confirm(del.ask || '삭제할까요?')) { d.close(); del.run(); } };
}
const need = (v, l) => { if (!v) throw Error(l + ' 항목을 입력하세요.'); };
const find = (l, id) => S[l].find(x => x.id === id);
const put = (l, id, o) => { const x = find(l, id); x ? Object.assign(x, o) : S[l].push({ id: V.random(9), ...o }); touch(); };
// 유형별 입력 항목: [인원, 건수, 성공, 유지]. null이면 그 유형에서 쓰지 않는다.
const KIND = {
  '블로그 기자단': ['기자단 인원', '발행', '상위노출', null], '인스타 체험단': ['운영 인원', '발행', null, null], '블로그 체험단': ['운영 인원', '발행', '상위노출', null],
  '카페침투': [null, '게시글·댓글', '상위노출', '유지'], '지식인': [null, '답변 등록', '채택', '유지'], '당근 비즈니스': [null, '소식·광고 게시', null, null],
  '네이버 자동완성': [null, '진행 키워드', '노출 성공', '유지 중'], '네이버 함께찾은키워드': [null, '진행 키워드', '노출 성공', '유지 중'], '기타': ['운영 인원', '진행', '성공', '유지']
};
const KINDS = Object.keys(KIND), PART = ['people', 'posts', 'rank', 'kept'], unit = (k, i) => i === 0 ? '명' : i === 1 && k.startsWith('네이버') ? '개' : '건';
const old = v => v?.length === 7 ? ` · 기존 ${v.replace('-', '.')}` : '';
const DEL = '통장을 삭제할까요? 지난 입금 기록과 총자산 추이에서도 사라집니다. 기록을 남기려면 삭제 대신 수정에서 해지로 표시하세요.';
const remove = id => { S.accounts = S.accounts.filter(a => a.id !== id); touch(); };
let year = new Date().getFullYear();
let gy = null; // 보고 있는 목표 연도
const goalYear = () => { const y = new Date().getFullYear(), l = S.goals.map(g => g.year); return l.includes(y) || !l.some(v => v > y) ? (l.includes(y) || new Date().getMonth() < 11 ? y : y + 1) : Math.min(...l.filter(v => v > y)); };
const A = {
  gyr(d) { gy = (gy ?? goalYear()) + +d; draw(); },
  goal(id) { const x = find('goals', id); form(x ? '목표 수정' : '목표 추가', [['t', '목표', 'text', '예: 오픽 IH 이상 취득', 1], ['type', '진행률 계산 방식', G.GOAL_TYPES], ['due', '목표일', 'date'], ['target', '목표 금액', 'won'], ['now', '현재 수치', 'dec'], ['goalnum', '목표 수치', 'dec'], ['unit', '단위', 'text', '예: 건, 명, kg'], ['why', '이루고 싶은 이유', 'area', '포기하고 싶을 때 볼 한 줄']], x ? { ...x, target: x.type === 'asset' ? x.target : null, goalnum: x.type === 'number' ? x.target : '' } : { type: 'steps', due: `${gy ?? goalYear()}-12-31` }, o => {
      need(o.t, '목표'); const { goalnum, ...n } = o; n.target = o.type === 'asset' ? o.target : o.type === 'number' ? goalnum : ''; if (o.type !== 'steps' && !(n.target > 0)) throw Error('목표 금액이나 수치를 0보다 크게 입력하세요.');
      n.year = o.due ? +o.due.slice(0, 4) : x?.year ?? gy ?? goalYear(); gy = n.year; put('goals', id, x ? n : { ...n, done: false, steps: [] }); }, x && { run() { S.goals = S.goals.filter(g => g.id !== id); touch(); } });
    const f = $('#dlg form'), sync = () => { const t = f.elements.type.value; for (const [k, v] of [['target', 'asset'], ['now', 'number'], ['goalnum', 'number'], ['unit', 'number']]) f.elements[k].closest('label').hidden = t !== v; }; f.elements.type.onchange = sync; sync(); },
  gbulk() { const y = gy ?? goalYear(); dialog(`<form><h2>목표 한 번에 추가</h2><p class="sub">한 줄에 목표 하나씩 적고, 세부 단계는 아래 줄에 - 로 시작하세요. 날짜는 | 뒤에 적습니다.</p><textarea name="raw" rows="10" style="margin-top:14px" aria-label="목표 목록" placeholder="자격증 따기 | ${y}-06-30&#10;- 교재 고르기 | ${y}-01-15&#10;- 모의고사 3회"></textarea><p class="err" role="alert"></p><div class="row end"><button type="button" data-x>취소</button><button class="p">추가</button></div></form>`, f => { const l = G.parseGoals(f.raw.value, y, () => V.random(9)); if (!l.length) throw Error('목표를 한 줄 이상 입력하세요.'); S.goals.push(...l); gy = l[0].year; touch(); }); },
  gdone(id) { const g = find('goals', id); g.done = !g.done; touch(); },
  gstep(id, gid) { const x = find('goals', gid).steps.find(q => q.id === id); x.done = !x.done; touch(); },
  gsedit(id, gid) { const g = find('goals', gid), x = g.steps.find(q => q.id === id); form(x ? '세부 단계 수정' : '세부 단계 추가', [['t', '할 일', 'text', '예: 모의고사 1회 녹음해서 듣기', 1], ['due', '언제까지', 'date']], x, o => { need(o.t, '할 일'); x ? Object.assign(x, o) : g.steps.push({ id: V.random(9), ...o, done: false }); touch(); }, x && { run() { g.steps = g.steps.filter(q => q !== x); touch(); } }); },
  // 같은 연도 안에서 바로 위·아래 목표와 자리를 바꾼다.
  gmove(id, d) { const g = find('goals', id), l = S.goals.filter(q => q.year === g.year), o = l[l.indexOf(g) + +d]; if (!o) return; const i = S.goals.indexOf(g), j = S.goals.indexOf(o); S.goals[i] = o; S.goals[j] = g; touch();
    const c = [...document.querySelectorAll('[data-a=gmove]')].filter(q => q.dataset.id === id), f = c.find(q => q.dataset.p === d && !q.disabled) ?? c.find(q => !q.disabled); f?.focus({ preventScroll: true }); f?.closest('.goal').scrollIntoView({ block: 'nearest' }); },
  gnow(id) { const g = find('goals', id); form('현재 수치 기록', [['now', `${g.t} (목표 ${n(g.target)}${g.unit})`, 'dec', '', 1]], g, o => { if (o.now === '') throw Error('수치를 입력하세요.'); g.now = o.now; touch(); }); },
  acc(id) { const x = find('accounts', id), m = M.ym();
    form(x ? '통장 수정' : '통장 추가', [['name', '통장 이름 (계좌번호는 적지 마세요)', 'text', '예: 청년 적금', 1], ['type', '종류', M.TYPES], ['plan', '매달 입금 예정 금액', 'won'], ['open', '시작 잔액 (아래 시작 월 입금 전)', 'won'], ['from', '시작 월', 'month'], ['day', '입금일 (1~31)', 'dec'], ['end', '만기일 (없으면 비워두기)', 'date'], ['memo', '비고', 'text', '예: 비상금', 1], ...(x ? [['closed', '해지했거나 더 이상 쓰지 않음 (지난 기록은 유지)', 'check']] : [])],
      x ?? { type: '예금', from: m }, o => {
        need(o.name, '통장 이름'); need(o.from, '시작 월'); if (o.from > m) throw Error('시작 월은 이번 달 이전이어야 합니다.');
        if (o.day !== '' && !(Number.isInteger(o.day) && o.day >= 1 && o.day <= 31)) throw Error('입금일은 1~31 사이로 입력하세요.');
        if (x && Object.keys({ ...x.dep, ...x.adj }).some(k => k < o.from)) throw Error('시작 월보다 앞선 입금 기록이 있습니다. 시작 월을 더 이르게 정하세요.');
        const n = x ?? { id: V.random(9), dep: {}, adj: {} };
        Object.assign(n, { ...o, open: o.open ?? 0, plan: o.plan ?? 0, closed: o.closed ? (x.closed || m) : '' }); if (!x) S.accounts.push(n); touch();
      }, x && { ask: DEL, run: () => remove(id) }); },
  bulk() { let t = null; const m = M.ym();
    const d = dialog(`<form><h2>통장 표 붙여넣기</h2><p class="sub">엑셀에서 '계좌명'과 '잔액'이 들어간 제목 줄까지 복사해 붙여넣으세요. 만기일과 월 납입액은 비고에서도 찾습니다. 계좌번호는 빼고 넣으세요.</p><textarea name="raw" rows="6" aria-label="통장 표" style="margin-top:14px;white-space:pre;overflow-x:auto"></textarea><div id="rows"></div><p class="err" role="alert"></p><div class="row end"><button type="button" data-x>취소</button><button class="p">모두 추가</button></div></form>`, () => {
      if (!t?.ok.length) throw Error('추가할 통장이 없습니다. 제목 줄까지 복사했는지 확인하세요.');
      for (const { dup, ...o } of t.ok) S.accounts.push({ id: V.random(9), dep: {}, adj: {}, from: m, closed: '', ...o }); touch(); });
    d.querySelector('textarea').oninput = e => { t = T.readAccounts(e.target.value, M.TYPES); const names = new Set(S.accounts.map(a => a.name)), dup = []; if (t) t.ok = t.ok.filter(a => names.has(a.name) ? (dup.push(a.name), false) : names.add(a.name));
      const f = v => v.toLocaleString('ko-KR') + '원';
      d.querySelector('#rows').innerHTML = !t ? (e.target.value.trim() ? '<p class="err">제목 줄에서 계좌명과 잔액을 찾지 못했습니다.</p>' : '') : `<div class="scroll"><table><thead><tr><th>통장</th><th>종류</th><th class="r">시작 잔액</th><th class="r">매달 입금</th><th>만기일</th></tr></thead><tbody>${t.ok.map(a => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.type)}</td><td class="r num">${f(a.open)}</td><td class="r num">${a.plan ? f(a.plan) : '없음'}</td><td>${a.end || '없음'}</td></tr>`).join('')}</tbody></table></div><p style="margin-top:10px"><b>${t.ok.length}개, 합계 ${f(t.ok.reduce((x, a) => x + (a.type === '부채' ? -a.open : a.open), 0))}</b></p>${dup.length ? `<p class="sub">이미 있어서 제외: ${esc(dup.join(', '))}</p>` : ''}${t.bad.length ? `<p class="err">잔액을 읽지 못해 제외: ${esc(t.bad.join(', '))}</p>` : ''}`; }; },
  del(id) { if (confirm(`'${find('accounts', id).name}' ${DEL}`)) remove(id); },
  // 입금 완료 체크: 예정 금액을 이번 달 입금액으로 기록한다.
  pay(id) { const x = find('accounts', id), m = M.ym(); if (x.dep[m]) { if (x.dep[m] !== x.plan && !confirm('직접 입력한 이번 달 입금액을 지울까요?')) return draw(); delete x.dep[m]; } else x.dep[m] = x.plan; touch(); },
  fix(id) { const x = find('accounts', id), m = M.ym(), b = M.balance(x, m); form('실제 잔액과 맞추기', [['v', `${x.name}의 현재 실제 잔액`, 'won', '', 1]], { v: b }, o => { if (o.v == null) throw Error('잔액을 입력하세요.'); x.adj[m] = (x.adj[m] ?? 0) + o.v - b; if (!x.adj[m]) delete x.adj[m]; touch(); }); },
  yr(d) { year += +d; draw(); },
  com(id) { const x = find('companies', id); form(x ? '회사 수정' : '회사 추가', [['name', '회사 이름', 'text'], ['role', '직무·직급', 'text', '예: 콘텐츠 마케터'], ['from', '입사일' + old(x?.from), 'date'], ['to', '퇴사일 (재직 중이면 비워두기)' + old(x?.to), 'date']], x, o => { need(o.name, '회사 이름');
    // 일자 없이 저장된 예전 값(2025-03)은 날짜를 새로 고르기 전까지 유지한다.
    for (const k of ['from', 'to']) if (!o[k] && x?.[k]?.length === 7) o[k] = x[k];
    if (o.from.length === 10 && o.to.length === 10 && o.to < o.from) throw Error('퇴사일이 입사일보다 빠릅니다.'); put('companies', id, o); },
    x && { ask: '이 회사의 광고주, 캠페인, 성과 기록도 함께 삭제됩니다. 삭제할까요?', run() { const c = S.clients.filter(k => k.co === id).map(k => k.id); S.results = S.results.filter(r => !c.includes(r.cl)); S.camps = S.camps.filter(r => !c.includes(r.cl)); S.clients = S.clients.filter(k => k.co !== id); S.companies = S.companies.filter(k => k.id !== id); touch(); } }); },
  cli(id, co) { const x = find('clients', id); form(x ? '광고주 수정' : '광고주 추가', [['name', '광고주', 'text'], ['ind', '업종', 'text', '예: 치과, 어학원'], ['co', '회사', S.companies.map(c => [c.id, c.name])], ['term', '담당 기간', 'text', '예: 2026.03 ~ 현재'], ['role', '맡은 업무', 'area', '예: 블로그 원고, 체험단 운영, 릴스 기획']], x ?? { co }, o => { need(o.name, '광고주'); put('clients', id, o); },
    x && { ask: '이 광고주의 캠페인과 성과 기록도 함께 삭제됩니다. 삭제할까요?', run() { S.results = S.results.filter(r => r.cl !== id); S.camps = S.camps.filter(r => r.cl !== id); S.clients = S.clients.filter(k => k.id !== id); touch(); } }); },
  res(id, cl) { const x = find('results', id); form(x ? '성과 수정' : '성과 추가', [['title', '캠페인·업무', 'text', '예: 여름 체험단 캠페인', 1], ['cl', '광고주', S.clients.map(c => [c.id, c.name])], ['m', '시기', 'month'], ['metric', '지표', 'text', '예: 월 예약 문의', 1], ['before', '이전 수치', 'dec'], ['after', '이후 수치', 'dec'], ['unit', '단위', 'text', '예: 건, 회, %, 원'], ['how', '측정 기준', 'text', '예: 네이버 예약, 전월 대비'], ['did', '내가 한 일', 'area'], ['learn', '배운 점', 'area'], ['pf', '포트폴리오에 쓸 성과', 'check']], x ?? { cl, m: M.ym() }, o => { need(o.title, '캠페인·업무'); need(o.m, '시기'); if (o.before !== '' && o.after === '') throw Error('이후 수치도 입력하세요.'); put('results', id, o); }, x && { run() { S.results = S.results.filter(r => r.id !== id); touch(); } }); },
  camp(id, cl) { const x = find('camps', id); form(x ? '캠페인 수정' : '캠페인 추가', [['title', '캠페인 이름', 'text', '예: 12월 인스타 체험단', 1], ['kind', '유형', KINDS], ['m', '시기', 'month'], ['cl', '광고주', S.clients.map(c => [c.id, c.name])], ['kw', '키워드·주제', 'text'], ...PART.map(k => [k, k, 'dec', '모르면 비워두기']), ['did', '내가 한 일', 'area'], ['learn', '배운 점', 'area'], ['pf', '포트폴리오에 쓸 캠페인', 'check']], x ?? { cl, m: M.ym(), kind: KINDS[1] }, o => {
      need(o.title, '캠페인 이름'); need(o.m, '시기'); PART.forEach((k, i) => { if (!KIND[o.kind][i]) o[k] = ''; }); for (const k of PART) if (o[k] !== '' && (!Number.isInteger(o[k]) || o[k] < 0)) throw Error('인원과 건수는 0 이상의 정수로 입력하세요.');
      if (o.posts !== '' && (o.rank > o.posts || o.kept > o.posts)) throw Error('성공·유지 건수가 전체 건수보다 많습니다.');
      put('camps', id, o); if (!x) { const n = S.camps.at(-1).id; setTimeout(() => S && A.paste(n)); } }, x && { run() { S.camps = S.camps.filter(c => c.id !== id); touch(); } });
    const f = $('#dlg form'), sync = () => PART.forEach((k, i) => { const l = f.elements[k].closest('label'), t = KIND[f.elements.kind.value][i]; l.hidden = !t; if (t) l.firstChild.data = `${t} (${unit(f.elements.kind.value, i)})`; }); f.elements.kind.onchange = sync; sync(); },
  paste(id) { const x = find('camps', id); let t = null;
    const d = dialog(`<form><h2>인사이트 붙여넣기</h2><p class="sub">엑셀이나 구글 시트에서 제목 줄까지 포함해 표를 복사한 뒤 아래에 붙여넣으세요. 이름, 링크, 연락처는 저장하지 않고 수치 요약만 남깁니다.</p><textarea name="raw" rows="6" aria-label="복사한 표" style="margin-top:14px;white-space:pre;overflow-x:auto" placeholder="닉네임	조회수	좋아요	댓글"></textarea><label style="margin-top:12px">또는 CSV 파일<input type="file" name="file" accept=".csv,.tsv,.txt"></label><div id="cols"></div><p class="err" role="alert"></p><div class="row end"><button type="button" data-x>나중에</button><button class="p">요약 저장</button></div></form>`, f => {
      const on = t?.cols.filter(c => f.elements['c' + c.i].checked) ?? []; if (!on.length) throw Error('표를 붙여넣고 합산할 열을 하나 이상 선택하세요.');
      if (x.data && !confirm('저장된 인사이트를 새 내용으로 바꿀까요?')) throw Error('기존 인사이트를 그대로 두었습니다.');
      const { people, posts, ...data } = T.summarize(t.rows, on); x.data = data; if (KIND[x.kind][0]) x.people = people; x.posts = x.kind.startsWith('네이버') ? people : posts; touch(); });
    const f = d.querySelector('form'), show = v => { t = T.read(v); d.querySelector('#cols').innerHTML = !t ? '' : `<p style="margin:16px 0 4px"><b>${t.rows.length.toLocaleString()}행 인식</b>${t.skipped ? ` <span class="sub">합계·평균 줄 ${t.skipped}개 제외</span>` : ''}</p>${t.cols.length ? '<p class="sub">저장할 수치를 확인하세요.</p>' + t.cols.map(c => `<label class="c"><input type="checkbox" name="c${c.i}" ${c.on ? 'checked' : ''}><span class="g">${esc(c.name)}</span><span class="sub">숫자 ${c.count.toLocaleString()}개</span></label>`).join('') : '<p class="err">숫자로 된 열을 찾지 못했습니다.</p>'}`; };
    f.raw.oninput = () => show(f.raw.value);
    f.elements.file.onchange = async e => { const b = await e.target.files[0]?.arrayBuffer(); if (!b || !f.isConnected) return; let v; try { v = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { v = new TextDecoder('euc-kr').decode(b); } f.raw.value = v; show(v); }; },
  pf() { const all = totals(S.camps), head = all.length ? `[누적 실적: 캠페인 ${S.camps.length}개]\n` + all.map(k => `- ${k.kind}: ${[`캠페인 ${k.camps}개`, ...k.parts].join(', ')}` + k.stats.map(q => `\n  · ${q.name}: ${n0(q.n)}건 집계, 합계 ${n0(q.sum)}, 건당 평균 ${n0(q.sum / q.n)}`).join('')).join('\n') + '\n\n' : '', t = head + S.clients.map(c => { const r = S.results.filter(r => r.cl === c.id && r.pf), k = S.camps.filter(r => r.cl === c.id && r.pf); return (r.length || k.length) && `[${c.name}${c.ind ? ' / ' + c.ind : ''}]${c.role ? '\n담당 업무: ' + c.role : ''}\n` + r.map(r => `■ ${r.title} (${r.m})\n` + [(r.metric || r.after !== '') && `- 성과: ${[r.metric, line(r), fig(r) && `(${fig(r)})`].filter(Boolean).join(' ')}`, r.how && '- 측정 기준: ' + r.how, r.did && '- 실행: ' + r.did, r.learn && '- 배운 점: ' + r.learn].filter(Boolean).join('\n')).concat(k.map(r => `■ ${r.title} (${r.kind}, ${r.m})\n` + [facts(r).length && '- 규모: ' + facts(r).join(', '), ...(r.data?.stats ?? []).map(q => `- ${q.name}: ${n0(q.n)}건 집계, 합계 ${n0(q.sum)}, 평균 ${n0(q.avg)}, 중앙값 ${n0(q.med)}`), r.did && '- 실행: ' + r.did, r.learn && '- 배운 점: ' + r.learn].filter(Boolean).join('\n'))).join('\n'); }).filter(Boolean).join('\n\n');
    const d = dialog(`<h2>포트폴리오용 텍스트</h2><textarea rows="13" readonly>${esc(t)}</textarea><div class="row end"><button data-x>닫기</button><button class="p" data-c>복사</button></div>`); d.querySelector('[data-c]').onclick = async e => { try { await navigator.clipboard.writeText(t); e.target.textContent = '복사했습니다'; } catch { d.querySelector('textarea').select(); e.target.textContent = 'Ctrl+C를 누르세요'; } }; },
  go(v) { go(v); }
};
$('#view').onclick = e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b.dataset.id, b.dataset.p); };
function settings() {
  if (demo) return dialog('<h2>설정</h2><p>예시 화면에서는 설정을 쓸 수 없습니다.</p><div class="row end"><button data-x>닫기</button></div>');
  const d = dialog(`<h2>설정</h2><div class="li"><p class="g">암호화 비밀번호 변경</p><button data-k="pw">변경</button></div><div class="li"><div class="g"><p>백업 파일 받기</p><p class="sub">암호화된 상태로 저장됩니다.</p></div><button data-k="dl">받기</button></div><div class="li"><div class="g"><p>이전 내용으로 되돌리기</p><p class="sub">최근 저장본이나 백업 파일에서 복원합니다.</p></div><button data-k="re">선택</button></div><div class="li"><p class="g">${esc(user.email)}</p><button data-k="out">로그아웃</button></div><div class="row end"><button data-x>닫기</button></div>`);
  const K = { pw: () => form('암호화 비밀번호 변경', [['a', '새 비밀번호 (14자 이상)', 'password', '', 1], ['b', '한 번 더 입력', 'password', '', 1]], null, async o => { V.checkPassword(o.a, o.b); const ep = epoch, s = V.random(16), k = await V.derive(o.a, s); if (saving) await saving; if (ep !== epoch) return; salt = s; key = k; touch(); await flush(); if (failed) throw Error('새 비밀번호를 서버에 저장하지 못했습니다. 창을 닫지 말고 다시 시도하세요.'); alert('변경했습니다. 이전 저장본과 백업 파일은 예전 비밀번호로 열립니다.'); }),
    async dl() { const u = URL.createObjectURL(new Blob([await V.seal(S, key, salt)])), a = document.createElement('a'); a.href = u; a.download = `backup_${M.ym()}-${String(new Date().getDate()).padStart(2, '0')}.enc`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1e4); d.close(); },
    async re() { let l; try { l = await store.backups(); } catch (e) { return alert(msg(e)); }
      dialog(`<form><h2>이전 내용으로 되돌리기</h2><div class="f"><label class="full">저장본<select name="i"><option value="">백업 파일에서 선택</option>${l.map((b, i) => `<option value="${i}">${new Date(b.at).toLocaleString('ko-KR')}</option>`).join('')}</select></label><label class="full">백업 파일 (.enc)<input type="file" name="f"></label><label class="full">그때 쓰던 암호화 비밀번호<input type="password" name="p" autocomplete="off"></label></div><p class="err" role="alert"></p><div class="row end"><button type="button" data-x>취소</button><button class="p">되돌리기</button></div></form>`, async f => { const file = f.elements.f.files[0]; if (f.i.value === '' && !file) throw Error('저장본이나 파일을 선택하세요.'); const ep = epoch, blob = f.i.value !== '' ? l[f.i.value].blob : await file.text(), st = await V.open(blob, await V.derive(f.p.value, V.saltOf(blob))); if (ep !== epoch) return; S = st; touch(); }); },
    out: logout };
  d.querySelectorAll('[data-k]').forEach(b => b.onclick = K[b.dataset.k]);
}
// 월별 입금표: 입력 즉시 반영하고, 칸을 벗어나면 합계를 다시 그린다.
$('#view').oninput = e => { const c = e.target.dataset.cell; if (!c) return; const [id, m] = c.split('|'), x = find('accounts', id), v = e.target.value; e.target.value = /\d/.test(v) ? int(v).toLocaleString('ko-KR') : ''; v.trim() === '' || !/\d/.test(v) ? delete x.dep[m] : x.dep[m] = int(v); version++; dirty = true; failed = ''; status(); queue(); };
$('#view').onchange = e => { if (!e.target.dataset.cell) return; setTimeout(() => { if (!S || view !== 'monthly') return; const c = document.activeElement?.dataset?.cell, l = $('.grid')?.scrollLeft ?? 0; draw(); const g = $('.grid'); if (g) g.scrollLeft = l; if (c) { const i = [...document.querySelectorAll('[data-cell]')].find(q => q.dataset.cell === c); i?.focus({ preventScroll: true }); i?.select(); } }); };
$('#set').onclick = settings; $('#lock').onclick = lock; $('#hide').onclick = () => { hidden = !hidden; draw(); };
const go = v => { view = v; draw(); scrollTo(0, 0); };
$('nav').onclick = e => { const b = e.target.closest('[data-v]'); if (b) go(b.dataset.v); };

/* ---------- 화면 ---------- */
const n = x => x.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
const fig = r => r.after === '' ? '' : r.before !== '' && r.before > 0 && r.unit !== '%' ? pct((r.after - r.before) / r.before * 100) : r.before !== '' && r.unit === '%' ? (r.after >= r.before ? '+' : '−') + n(Math.abs(r.after - r.before)) + '%p' : n(r.after) + (r.unit || '');
const line = r => r.after === '' ? '' : r.before !== '' ? `${n(r.before)}${r.unit || ''} → ${n(r.after)}${r.unit || ''}` : '';
const recent = l => [...l].sort((a, b) => b.m.localeCompare(a.m));
const stat = (l, v, s, c = '') => `<div class="card stat ${c}"><p class="l">${l}</p><p class="v">${v}</p><div class="s">${s}</div></div>`;
function stats() { const m = M.ym(), p = M.shift(m, -1), f = M.first(S), dep = M.deposited(S, m), plan = S.accounts.filter(a => M.active(a, m)).reduce((t, a) => t + (a.dep[m] ?? a.plan), 0), next = S.accounts.filter(a => !a.closed && M.dday(a.end) >= 0 && a.end).sort((a, b) => a.end.localeCompare(b.end))[0], c = f && f <= p ? M.change(M.total(S, m), M.total(S, p)) : null;
  return `<div class="stats">${stat(`총자산${S.accounts.some(a => a.type === '부채') ? ' (부채 제외)' : ''}`, won(M.total(S, m)), c ? `전월 대비 ${mom(c)}` : '<span class="sub">다음 달부터 전월 대비 표시</span>', 'main')}${stat(`${+m.slice(5)}월 입금액`, won(dep), `예정 포함 전월 대비 ${mom(f && f <= p ? M.change(plan, M.deposited(S, p)) : null)}`)}${stat('이번 달 남은 입금', won(Math.max(0, plan - dep)), `<span class="sub">예정 ${won(plan)} 중</span>`)}${stat('가장 가까운 만기', next ? `D-${M.dday(next.end)}` : '없음', `<span class="sub">${next ? `${esc(next.name)} · ${next.end.replaceAll('-', '.')}` : '만기일이 있는 통장 없음'}</span>`)}</div>`; }
function deposits(full) { const m = M.ym(), p = M.shift(m, -1), l = S.accounts.filter(a => !a.closed).sort((a, b) => (a.day || 99) - (b.day || 99));
  return `<section class="card"><div class="row"><h2>${full ? '내 통장' : `${+m.slice(5)}월 입금 현황`}</h2>${full ? btn('bulk', '표로 여러 개 추가') + btn('acc', '통장 추가', '', 'p') : btn('go', '통장 관리', 'accounts')}</div>${l.length ? `<div class="scroll"><table><thead><tr><th>입금</th><th>통장</th><th>입금일</th><th class="r">이번 달 입금</th><th class="r">전월 대비</th><th class="r">잔액</th><th>만기일</th>${full ? '<th></th>' : ''}</tr></thead><tbody>${l.map(a => { const d = a.dep[m], v = d ?? a.plan; return `<tr><td>${a.plan || d ? `<input type="checkbox" data-a="pay" data-id="${esc(a.id)}" ${d ? 'checked' : ''} aria-label="${esc(a.name)} 입금 완료">` : ''}</td><td><b>${esc(a.name)}</b><br><span class="sub">${esc(a.type)}${a.memo ? `<br>${esc(a.memo)}` : ''}</span></td><td>${a.day ? `매달 ${a.day}일` : '<span class="sub">없음</span>'}</td><td class="r num">${v ? won(v) : '<span class="sub">없음</span>'}${v && !d ? '<br><span class="sub">예정</span>' : ''}</td><td class="r">${v ? mom(M.change(v, a.dep[p])) : ''}</td><td class="r num">${won(M.balance(a, m))}</td><td>${due(a)}</td>${full ? `<td class="act">${btn('fix', '잔액 맞추기', a.id, 't')}${btn('acc', '수정', a.id, 't')}${btn('del', '삭제', a.id, 't red')}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>` : `<div class="note">통장을 추가하고 매달 넣은 금액만 입력하면 잔액, 총자산, 전월 대비가 자동으로 계산됩니다.<br>${btn('acc', '첫 통장 추가', '', 'p')} ${btn('bulk', '표로 여러 개 추가')}</div>`}</section>`; }
const result = r => `<article class="re"><p class="fig">${esc(fig(r))}</p><div><h3>${esc(r.title)}</h3><p class="sub">${month(r.m)}${r.pf ? ' · 포트폴리오' : ''}</p>${r.metric || line(r) ? `<p>${esc([r.metric, line(r)].filter(Boolean).join(' '))}</p>` : ''}${r.how ? `<p class="sub">기준: ${esc(r.how)}</p>` : ''}${r.did ? `<p class="pre" style="margin-top:8px">${esc(r.did)}</p>` : ''}${r.learn ? `<p class="sub pre" style="margin-top:8px">배운 점: ${esc(r.learn)}</p>` : ''}</div><div>${btn('res', '수정', r.id)}</div></article>`;
const n0 = x => Math.round(x).toLocaleString('ko-KR');
const share = (a, b) => b > 0 ? ` (${(a / b * 100).toFixed(1)}%)` : '';
const has = v => v !== '' && v != null;
const ok = (a, b) => has(a) && has(b) && a <= b ? share(a, b) : '';
const facts = c => [...KIND[c.kind].map((l, i) => { const v = c[PART[i]]; return l && has(v) && `${l} ${n0(v)}${unit(c.kind, i)}${i === 1 ? (KIND[c.kind][0] ? ok(v, c.people) : '') : i > 1 ? ok(v, c.posts) : ''}`; }), c.data?.rate != null && `반응률 ${c.data.rate.toFixed(1)}%`].filter(Boolean);
// 누적: 합계와 건수를 더해 평균을 다시 낸다(캠페인 평균끼리 평균 내지 않음). 중앙값은 합칠 수 없어 제외.
const CANON = [['조회수', /조회|재생|view/i], ['좋아요', /좋아요|like/i], ['댓글', /댓글|comment/i], ['저장', /저장|save/i], ['공유', /공유|share/i]];
function totals(list) { return KINDS.map(kind => { const l = list.filter(c => c.kind === kind); if (!l.length) return null; const m = new Map();
  for (const c of l) for (const q of c.data?.stats ?? []) { const w = CANON.find(([, re]) => re.test(q.name) && c.data.stats.filter(z => re.test(z.name)).length === 1), k = w ? w[0] : q.name, t = m.get(k) ?? { name: k, n: 0, sum: 0 }; t.n += q.n; t.sum += q.sum; m.set(k, t); }
  return { kind, camps: l.length, parts: KIND[kind].map((t, i) => { const v = l.map(c => c[PART[i]]).filter(has); return t && v.length ? `${t} ${n0(v.reduce((a, b) => a + b, 0))}${unit(kind, i)}` : null; }).filter(Boolean), stats: [...m.values()] }; }).filter(Boolean); }
const totalCard = list => { const t = totals(list); return t.length ? `<section class="card"><h2>누적 실적</h2><p class="sub">기록한 캠페인 ${list.length}개 전체 기준입니다.</p><div class="scroll"><table><thead><tr><th>유형</th><th class="r">캠페인</th><th>규모</th><th>지표</th><th class="r">집계 건수</th><th class="r">합계</th><th class="r">건당 평균</th></tr></thead><tbody>${t.map(k => (k.stats.length ? k.stats : [null]).map((q, i, all) => `<tr>${i ? '' : `<td rowspan="${all.length}"><b>${esc(k.kind)}</b></td><td rowspan="${all.length}" class="r num">${k.camps}개</td><td rowspan="${all.length}">${k.parts.map(esc).join('<br>') || '−'}</td>`}${q ? `<td>${esc(q.name)}</td><td class="r num">${n0(q.n)}건</td><td class="r num">${n0(q.sum)}</td><td class="r num">${n0(q.sum / q.n)}</td>` : '<td colspan="4"><span class="sub">인사이트 없음</span></td>'}</tr>`).join('')).join('')}</tbody></table></div></section>` : ''; };
const camp = c => { const d = c.data; return `<article class="camp"><div class="row"><div class="g"><h3>${esc(c.title)}</h3><p class="sub">${month(c.m)}${c.kw ? ' · ' + esc(c.kw) : ''}${c.pf ? ' · 포트폴리오' : ''}</p></div><span class="chip up">${esc(c.kind)}</span>${btn('paste', d ? '인사이트 교체' : '인사이트 붙여넣기', c.id, d ? 't' : '')}${btn('camp', '수정', c.id, 't')}</div>
${facts(c).length ? `<p class="facts">${facts(c).map(f => `<span>${esc(f)}</span>`).join('')}</p>` : ''}${d ? `<div class="scroll"><table><thead><tr><th>지표</th><th class="r">집계 건수</th><th class="r">합계</th><th class="r">평균</th><th class="r">중앙값</th><th class="r">최고</th></tr></thead><tbody>${d.stats.map(q => `<tr><td><b>${esc(q.name)}</b></td><td class="r num">${n0(q.n)}건</td>${[q.sum, q.avg, q.med, q.max].map(v => `<td class="r num">${n0(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><details><summary>${esc(d.stats[d.key].name)} 상위 ${d.top.length}개 게시물 (참고용, 위 합계는 전체 기준)</summary><div class="scroll"><table><thead><tr><th>순위</th>${d.stats.map(q => `<th class="r">${esc(q.name)}</th>`).join('')}</tr></thead><tbody>${d.top.map((t, i) => `<tr><td>${i + 1}</td>${t.map(v => `<td class="r num">${v == null ? '−' : n0(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>${d.rate != null ? '<p class="sub">반응률 = (좋아요·댓글·저장·공유 등 선택한 반응 합계) ÷ 조회수</p>' : ''}` : ''}${c.did ? `<p class="pre" style="margin-top:10px">${esc(c.did)}</p>` : ''}${c.learn ? `<p class="sub pre" style="margin-top:6px">배운 점: ${esc(c.learn)}</p>` : ''}</article>`; };
const left = (s, done) => { const d = M.dday(s); return d == null ? '' : `<span class="chip ${!done && d <= 7 ? 'hot' : ''}">${done ? s.replaceAll('-', '.') : d > 0 ? 'D-' + d : d === 0 ? '오늘까지' : `${-d}일 지남`}</span>`; };
// 자산 목표: 남은 금액, 매달 필요한 금액, 지금 입금 예정액으로 언제 도달하는지
function assetNote(g) { const m = M.ym(), now = M.total(S, m), gap = g.target - now; if (gap <= 0) return '목표 금액에 도달했습니다.';
  const plan = S.accounts.filter(a => M.active(a, m)).reduce((t, a) => t + a.plan, 0), k = g.due ? (+g.due.slice(0, 4) - +m.slice(0, 4)) * 12 + +g.due.slice(5, 7) - +m.slice(5) : 0, need = k > 0 ? gap / k : null, eta = plan > 0 ? Math.ceil(gap / plan) : null;
  return `남은 금액 <b>${won(gap)}</b>${need ? ` · 매달 <b>${won(Math.ceil(need))}</b> 필요` : ''}<br>${plan ? `지금 매달 입금 예정은 ${won(plan)}${eta <= 600 ? `이고, 이대로면 <b>${month(M.shift(m, eta))}</b>쯤 도달합니다` : '입니다'}.${need && plan < need ? ` <span class="warn">목표일보다 늦습니다.</span>` : ''}` : '통장에 매달 입금 예정 금액을 넣으면 도달 시점이 계산됩니다.'}`; }
const goalCard = (g, i, all) => { const p = G.progress(g, M.total(S, M.ym())), st = [...g.steps].sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'));
  return `<section class="card goal ${g.done ? 'fin' : ''}"><div class="row"><label class="c g"><input type="checkbox" data-a="gdone" data-id="${esc(g.id)}" ${g.done ? 'checked' : ''}><h3>${esc(g.t)}</h3></label>${left(g.due, g.done)}${all.length > 1 ? [[-1, '↑', '위로', i === 0], [1, '↓', '아래로', i === all.length - 1]].map(([d, t, w, off]) => `<button class="mv" data-a="gmove" data-id="${esc(g.id)}" data-p="${d}" aria-label="${esc(g.t)} ${w} 옮기기" title="${w}" ${off ? 'disabled' : ''}>${t}</button>`).join('') : ''}${btn('goal', '수정', g.id, 't')}</div>${g.why ? `<p class="sub pre">${esc(g.why)}</p>` : ''}
<div class="row pg"><p class="bar g"><i style="width:${p}%"></i></p><b class="num">${Math.floor(p)}%</b></div>${g.type === 'asset' ? `<p class="gn">${assetNote(g)}</p>` : g.type === 'number' ? `<div class="row gn"><p class="g">현재 <b>${n(g.now || 0)}${esc(g.unit)}</b> / 목표 ${n(g.target)}${esc(g.unit)}</p>${btn('gnow', '수치 기록', g.id)}</div>` : !g.steps.length ? '<p class="sub gn">세부 단계를 추가하면 진행률이 계산됩니다.</p>' : ''}
${st.map(q => `<div class="li st ${q.done ? 'fin' : ''}"><label class="c g"><input type="checkbox" data-a="gstep" data-id="${esc(q.id)}" data-p="${esc(g.id)}" ${q.done ? 'checked' : ''}><span>${esc(q.t)}</span></label>${left(q.due, q.done)}<button class="t" data-a="gsedit" data-id="${esc(q.id)}" data-p="${esc(g.id)}">수정</button></div>`).join('')}<p style="margin-top:10px"><button class="t" data-a="gsedit" data-p="${esc(g.id)}">단계 추가</button></p></section>`; };
const PAGES = {
  goals() { const y = gy ?? goalYear(), l = S.goals.filter(g => g.year === y), t = M.total(S, M.ym()), next = l.filter(g => !g.done).flatMap(g => g.steps.filter(q => !q.done && q.due).map(q => ({ ...q, g: g.t }))).sort((a, b) => a.due.localeCompare(b.due))[0];
    return `<section class="card"><div class="row"><h2 class="co">${y}년 목표</h2>${btn('gyr', '이전 해', -1)}${btn('gyr', '다음 해', 1)}${btn('gbulk', '한 번에 추가')}${btn('goal', '목표 추가', '', 'p')}</div></section>${l.length ? `<div class="stats three">${stat('달성', `${l.filter(g => g.done).length} / ${l.length}`, '<span class="sub">완료한 목표</span>', 'main')}${stat('평균 진행률', Math.floor(l.reduce((a, g) => a + G.progress(g, t), 0) / l.length) + '%', '<span class="sub">목표별 진행률의 평균</span>')}${stat('다음 할 일', next ? esc(next.t) : '없음', next ? left(next.due) + ` <span class="sub">${esc(next.g)}</span>` : '<span class="sub">날짜가 있는 단계 없음</span>', 'txt')}</div>${l.map(goalCard).join('')}` : '<div class="card note">아직 목표가 없습니다. 목표를 추가하고 날짜가 있는 세부 단계로 나눠보세요.</div>'}`; },
  home() { const m = M.ym(), r = recent([...S.results, ...S.camps]).slice(0, 4), g = {}; for (const a of S.accounts) if (a.type !== '부채') g[a.type] = (g[a.type] || 0) + M.balance(a, m); const mix = Object.entries(g).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]), sum = mix.reduce((t, x) => t + x[1], 0);
    return stats() + `<div class="two"><section class="card"><h2>총자산 추이</h2>${M.series(S, m).length > 1 ? '<svg class="ch" role="img" aria-label="최근 12개월 총자산 추이"></svg>' : '<div class="note">두 달 이상 기록하면 그래프가 나타납니다.</div>'}</section><section class="card"><h2>자산 구성</h2><div class="mix">${mix.map(([k, v]) => `<div><div class="row"><span class="g">${esc(k)}</span><span class="num">${(v / sum * 100).toFixed(1)}%</span></div><p class="bar"><i style="width:${v / sum * 100}%"></i></p></div>`).join('') || '<div class="note">통장을 추가하면 표시됩니다.</div>'}</div></section></div>${deposits()}${(l => l.length ? `<section class="card"><div class="row"><h2>${goalYear()}년 목표</h2>${btn('go', '목표 보기', 'goals')}</div>${l.map(q => { const p = G.progress(q, M.total(S, m)); return `<div class="li"><b class="g">${esc(q.t)}</b><p class="bar mini"><i style="width:${p}%"></i></p><span class="num">${Math.floor(p)}%</span></div>`; }).join('')}</section>` : '')(S.goals.filter(q => q.year === goalYear()))}<section class="card"><div class="row"><h2>최근 성과</h2>${btn('go', '커리어 보기', 'career')}</div>${r.length ? r.map(x => `<div class="li"><div class="g"><b>${esc(find('clients', x.cl)?.name)}</b><p class="sub">${esc(x.title)}${x.kind ? (x.data ? ` · 평균 ${esc(x.data.stats[x.data.key].name)}` : ' · ' + esc(x.kind)) : x.metric ? ' · ' + esc(x.metric) : ''}</p></div><span class="fig">${x.kind ? (x.data ? n0(x.data.stats[x.data.key].avg) : has(x.posts) ? n0(x.posts) + unit(x.kind, 1) : '') : esc(fig(x))}</span></div>`).join('') : '<div class="note">커리어 메뉴에서 광고주별 성과를 기록하면 최근 순으로 보입니다.</div>'}</section>`; },
  accounts() { const cl = S.accounts.filter(a => a.closed); return stats() + deposits(true) + (cl.length ? `<section class="card"><h2>해지한 통장</h2>${cl.map(a => `<div class="li"><span class="g">${esc(a.name)} <span class="sub">${month(a.closed)} 해지</span></span>${btn('acc', '수정', a.id, 't')}${btn('del', '삭제', a.id, 't red')}</div>`).join('')}</section>` : ''); },
  monthly() { const now = M.ym(), ms = [...Array(12)].map((_, i) => `${year}-${String(i + 1).padStart(2, '0')}`), f = M.first(S), l = S.accounts, ok = m => f && m >= f && m <= now;
    if (!l.length) return deposits();
    return `<section class="card"><div class="row"><div class="g"><h2>${year}년 월별 입금</h2><p class="sub">${hidden ? '입력하려면 위의 [금액 보기]를 누르세요.' : '넣은 금액만 입력하세요. 합계, 총자산, 전월 대비는 자동으로 계산됩니다.'}</p></div>${btn('yr', '이전 해', -1)}<button data-a="yr" data-id="1" ${year >= +now.slice(0, 4) ? 'disabled' : ''}>다음 해</button></div><div class="scroll grid"><table><thead><tr><th class="fx">통장</th>${ms.map(m => `<th class="r ${m === now ? 'cur' : ''}">${+m.slice(5)}월</th>`).join('')}<th class="r">연간 합계</th></tr></thead><tbody>${l.map(a => `<tr><td class="fx"><b>${esc(a.name)}</b></td>${ms.map(m => { const v = a.dep[m]; return `<td class="r">${m > now || !M.active(a, m) && v == null ? '<span class="sub">−</span>' : hidden ? `<span class="num">${v == null ? '−' : '••••'}</span>` : `<input inputmode="numeric" autocomplete="off" data-cell="${esc(a.id)}|${m}" aria-label="${esc(a.name)} ${month(m)} 입금액" value="${v == null ? '' : v.toLocaleString('ko-KR')}" placeholder="0">`}</td>`; }).join('')}<td class="r num">${won(ms.reduce((t, m) => t + (a.dep[m] ?? 0), 0))}</td></tr>`).join('')}</tbody><tfoot>
<tr><td class="fx"><b>입금 합계</b></td>${ms.map(m => `<td class="r num">${ok(m) ? won(M.deposited(S, m)) : '−'}</td>`).join('')}<td class="r num">${won(ms.reduce((t, m) => t + M.deposited(S, m), 0))}</td></tr>
<tr><td class="fx">전월 대비</td>${ms.map(m => `<td class="r">${ok(m) && ok(M.shift(m, -1)) ? mom(M.change(M.deposited(S, m), M.deposited(S, M.shift(m, -1)))) : '−'}</td>`).join('')}<td></td></tr>
<tr><td class="fx"><b>총자산</b></td>${ms.map(m => `<td class="r num">${ok(m) ? won(M.total(S, m)) : '−'}</td>`).join('')}<td></td></tr></tfoot></table></div></section><p class="sub">이자나 투자 수익처럼 입금이 아닌 변동은 통장 관리의 [잔액 맞추기]에 실제 잔액을 넣으면 반영됩니다.</p>`; },
  career() { if (!S.companies.length) return `<section class="card"><h2>회사</h2><div class="note">다니고 있는 회사를 먼저 추가하세요. 그 아래에 광고주별 성과를 정리합니다.<br>${btn('com', '회사 추가', '', 'p')}</div></section>`;
    return `${S.companies.map(c => { const cs = S.clients.filter(k => k.co === c.id); return `<section class="card"><div class="row"><div class="g"><h2 class="co">${esc(c.name)}</h2><p class="sub">${esc([c.role, c.from && `${c.from.replaceAll('-', '.')} ~ ${c.to ? c.to.replaceAll('-', '.') : '현재'}`, `광고주 ${cs.length}곳`].filter(Boolean).join(' · '))}</p></div>${btn('com', '회사 수정', c.id)}${S.camps.length || S.results.some(r => r.pf) ? btn('pf', '포트폴리오 텍스트') : ''}<button class="p" data-a="cli" data-p="${esc(c.id)}">광고주 추가</button></div></section>${totalCard(S.camps.filter(x => cs.some(k => k.id === x.cl)))}<div>${cs.length ? cs.map(k => { const r = recent(S.results.filter(x => x.cl === k.id)); return `<div class="card cl"><div><h3>${esc(k.name)}</h3><p class="sub">${esc([k.ind, k.term].filter(Boolean).join(' · '))}</p>${k.role ? `<p class="pre" style="margin-top:10px">${esc(k.role)}</p>` : ''}<div class="row" style="margin-top:16px"><button class="p" data-a="camp" data-p="${esc(k.id)}">캠페인 추가</button><button data-a="res" data-p="${esc(k.id)}">성과 추가</button>${btn('cli', '수정', k.id, 't')}</div></div><div>${recent(S.camps.filter(x => x.cl === k.id)).map(camp).join('')}${r.map(result).join('') || (S.camps.some(x => x.cl === k.id) ? '' : '<p class="sub">체험단·기자단·카페는 [캠페인 추가], 문의 증가 같은 전후 비교는 [성과 추가]로 기록하세요.</p>')}</div></div>`; }).join('') : '<div class="card note">담당 광고주를 추가하고 캠페인마다 성과 수치를 남겨두세요. 비공개 수치는 증감률로만 적는 편이 안전합니다.</div>'}</div>`; }).join('')}<p>${btn('com', '회사 추가', '', 't')}</p>`; }
};
function chart() { const s = $('svg.ch'); if (!s || !S) return; const d = M.series(S, M.ym()), v = d.map(x => x[1]), w = s.clientWidth, lo = Math.min(...v), hi = Math.max(...v), x = i => 6 + i * (w - 12) / (d.length - 1), y = q => hi === lo ? 140 : 225 - (q - lo) / (hi - lo) * 170, pts = v.map((q, i) => x(i) + ' ' + y(q));
  s.innerHTML = `<path d="M${pts.join('L')}L${x(d.length - 1)} 245L6 245Z" fill="var(--acc)" opacity=".1"/><path d="M${pts.join('L')}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linejoin="round"/><circle cx="${x(d.length - 1)}" cy="${y(v.at(-1))}" r="5" fill="var(--acc)"/><text x="0" y="16">최고 ${won(hi)}</text><text x="${w}" y="16" text-anchor="end">최저 ${won(lo)}</text><text x="0" y="270">${month(d[0][0])}</text><text x="${w}" y="270" text-anchor="end">${month(d.at(-1)[0])}</text>`; }
addEventListener('resize', chart);
function draw() { if (!S) return; S.camps ??= []; S.goals ??= []; $('#view').innerHTML = PAGES[view](); $('#tt').textContent = { home: '대시보드', accounts: '통장 관리', monthly: '월별 입금', career: '커리어', goals: '목표' }[view]; chart(); const g = $('.grid'), cu = $('.grid .cur'); if (g && cu) g.scrollLeft = cu.offsetLeft + cu.offsetWidth - g.clientWidth; $('#hide').textContent = hidden ? '금액 보기' : '금액 가리기';
  for (const b of document.querySelectorAll('nav button')) b.dataset.v === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); status(); }

/* ---------- 시작 ---------- */
if (top !== self) document.body.textContent = '';
else if (demo) { S = (await import('./demo.js')).sample(); start(); }
else if (!crypto.subtle) gate('<p>https 주소로 접속해야 합니다.</p>', () => {});
else if (!firebaseConfig) gate('<p>Firebase 연결 전입니다.</p>', () => {});
else store = (await import('./store.js')).connect(firebaseConfig, u => { if (u?.uid === user?.uid && user !== undefined) return; wipe(); pending = remote = null; user = u; u ? enter() : loginGate(); });
addEventListener('hashchange', () => { if ((location.hash === '#demo') !== demo) location.reload(); });
