// 브라우저 안에서만 암호화·복호화합니다. (PBKDF2-SHA256 → AES-256-GCM)
const ITER = 1000000;
const b64 = u => { let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
const un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const random = n => b64(crypto.getRandomValues(new Uint8Array(n)));
export async function derive(password, salt) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: un(salt), iterations: ITER }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(state, key, salt) {
  const iv = random(12), d = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: un(iv) }, key, new TextEncoder().encode(JSON.stringify(state)));
  return JSON.stringify({ v: 2, salt, iv, data: b64(new Uint8Array(d)) });
}
export function saltOf(blob) { let o; try { o = JSON.parse(blob); } catch {} if (o?.v !== 2 || typeof o.salt !== 'string') throw Error('이 사이트의 데이터가 아닙니다.'); return o.salt; }
export async function open(blob, key) {
  const o = JSON.parse(blob);
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(o.iv) }, key, un(o.data)))); }
  catch { throw Error('비밀번호가 다릅니다.'); }
}
export function checkPassword(a, b) {
  if (a.length < 14) throw Error('비밀번호는 14자 이상이어야 합니다.');
  if (new Set(a).size < 6) throw Error('같은 글자가 너무 많이 반복됩니다.');
  if (a !== b) throw Error('두 비밀번호가 서로 다릅니다.');
}
