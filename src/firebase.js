// 이 파일을 묶은 결과가 vendor/firebase.js 입니다.
export { initializeApp } from 'firebase/app';
export { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, connectAuthEmulator, signInWithCredential } from 'firebase/auth';
export { getFirestore, doc, collection, getDoc, getDocs, runTransaction, connectFirestoreEmulator } from 'firebase/firestore/lite';
