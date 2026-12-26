// 서버(Firestore)에는 암호문(blob), 버전 번호, 저장 시각만 보냅니다.
import * as F from './vendor/firebase.js';
export function connect(config, onUser) {
  const app = F.initializeApp(config), auth = F.getAuth(app), db = F.getFirestore(app);
  if (config.emulator && location.hostname === 'localhost') {
    F.connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
    F.connectFirestoreEmulator(db, 'localhost', 8080);
    window.testLogin = t => F.signInWithCredential(auth, F.GoogleAuthProvider.credential(t));
  }
  const ref = id => F.doc(db, 'users', auth.currentUser.uid, 'vault', id);
  F.onAuthStateChanged(auth, onUser);
  return {
    login() { const p = new F.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return F.signInWithPopup(auth, p); },
    logout: () => F.signOut(auth),
    async load() { const s = await F.getDoc(ref('main')); return s.exists() ? s.data() : null; },
    // base: 내가 마지막으로 본 버전. 서버가 더 새것이면 덮어쓰지 않고 conflict.
    save: (blob, base) => F.runTransaction(db, async t => {
      const s = await t.get(ref('main')), old = s.exists() ? s.data() : null, at = Date.now();
      if ((old?.rev ?? 0) !== base) throw Object.assign(Error('conflict'), { code: 'conflict' });
      // 그날 첫 저장이면 직전 내용을 요일별 백업(최대 7개)으로 남긴다.
      if (old && new Date(old.at).toDateString() !== new Date(at).toDateString()) t.set(ref('backup' + new Date(old.at).getDay()), old);
      t.set(ref('main'), { rev: base + 1, at, blob });
      return base + 1;
    }),
    async backups() { const s = await F.getDocs(F.collection(db, 'users', auth.currentUser.uid, 'vault')); return s.docs.filter(d => d.id !== 'main').map(d => d.data()).sort((a, b) => b.at - a.at); }
  };
}
