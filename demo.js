// 주소 뒤에 #demo 를 붙이면 보이는 가상 데이터. 실제 정보가 아닙니다.
import { ym, shift } from './model.js';
import { read, summarize } from './sheet.js';
export function sample() {
  const m = ym(), h = v => Object.fromEntries(v.map((x, i) => [shift(m, i - 5), x])), y = +m.slice(0, 4);
  const a = (id, name, type, day, open, plan, dep, end, adj = {}) => ({ id, name, type, day, open, from: shift(m, -5), plan, dep: h(dep), adj, end, closed: '' });
  // 가상 체험단 320명
  const t = read('닉네임\t조회수\t좋아요\t댓글\n' + [...Array(320)].map((_, i) => { const v = i % 16 === 7 ? '' : 420 + (i * 7919) % 2600 + (i % 80 === 3 ? 21000 : 0); return `가상${i}\t${v}\t${v && Math.round(v * (.03 + i % 5 / 100))}\t${v && 4 + i % 17}`; }).join('\n')), { people, posts, ...data } = summarize(t.rows, t.cols);
  return {
    camps: [{ id: 'p1', cl: 'k2', m, title: '원어민 회화 인스타 체험단', kind: '인스타 체험단', kw: '직장인 영어회화', people, posts, rank: '', kept: '', did: '', learn: '', pf: true, data }, { id: 'p2', cl: 'k1', m: shift(m, -2), title: '지역 맘카페 바이럴', kind: '카페침투', kw: '소아 치과 추천', people: '', posts: 40, rank: '', kept: 34, did: '', learn: '', pf: false }, { id: 'p3', cl: 'k1', m: shift(m, -1), title: '지역명+치과 자동완성', kind: '네이버 자동완성', kw: '', people: '', posts: 5, rank: 4, kept: 3, did: '', learn: '', pf: false }],
    accounts: [a('1', '비상금 통장', 'CMA', 5, 1e6, 2e5, [2e5, 2e5, 2e5, 2e5, 2e5, 2e5], ''), a('2', '정기 적금', '적금', 10, 25e5, 6e5, [5e5, 5e5, 5e5, 5e5, 5e5, 6e5], `${y + 1}-04-10`), a('3', '연금 계좌', '연금저축', 25, 185e4, 3e5, [25e4, 25e4, 25e4, 25e4, 25e4], '', { [shift(m, -2)]: 8e4 })],
    goals: [{ id: 'g1', t: '자격증 취득', year: y, due: `${y}-12-31`, type: 'steps', target: '', now: '', unit: '', why: '', done: false, steps: [{ id: 's1', t: '교재 1회독', due: `${y}-10-31`, done: true }, { id: 's2', t: '모의고사 3회', due: `${y}-12-30`, done: false }] }, { id: 'g2', t: '2천만원 모으기', year: y, due: `${y + 1}-06-30`, type: 'asset', target: 2e7, now: '', unit: '', why: '', done: false, steps: [] }, { id: 'g3', t: '블로그 글 발행', year: y, due: '', type: 'number', target: 24, now: 15, unit: '건', why: '', done: false, steps: [] }],
    companies: [{ id: 'c', name: '예시 대행사', role: '콘텐츠 마케터', from: '2025-03-04', to: '' }],
    clients: [{ id: 'k1', co: 'c', name: '가상치과', ind: '치과', term: '2026.03 ~ 현재', role: '블로그 기자단, 체험단 운영' }, { id: 'k2', co: 'c', name: '가상어학원', ind: '어학원', term: '2026.06 ~ 현재', role: '인스타 체험단, 카페 바이럴' }],
    results: [{ id: 'r1', cl: 'k1', m: shift(m, -1), title: '임플란트 후기 체험단', metric: '월 예약 문의', before: 120, after: 166, unit: '건', how: '네이버 예약, 전월 대비', did: '시술 전 불안을 다루는 질문형 제목으로 원고 구성을 바꿈', learn: '가격보다 통증 질문에서 문의가 더 많이 나옴', pf: true }, { id: 'r2', cl: 'k1', m: shift(m, -3), title: '지역 키워드 기자단', metric: '월 방문', before: 3200, after: 4850, unit: '회', how: '블로그 통계', did: '', learn: '', pf: false }, { id: 'r3', cl: 'k2', m, title: '원어민 표현 릴스', metric: '평균 조회', before: 1800, after: 7400, unit: '회', how: '게시 후 7일 기준', did: '첫 3초를 틀린 표현으로 시작하는 구성 6편 기획', learn: '', pf: true }]
  };
}
