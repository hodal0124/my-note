# my-note

개인용 자산·커리어 기록 사이트. 이 저장소에는 코드만 있고 개인정보는 없습니다.

- 데이터는 브라우저에서 AES-256-GCM으로 암호화한 뒤 Firestore에 저장됩니다.
- `config.js`: Firebase 웹 설정값 (공개용)
- `firestore.rules`: 보안 규칙 틀. 실제 사용자 ID는 Firebase 콘솔에만 넣습니다.
- `src/firebase.js`: `npx esbuild src/firebase.js --bundle --format=esm --minify --outfile=vendor/firebase.js` (firebase 13.5.1)
- 주소 뒤에 `#demo`를 붙이면 가상 데이터로 화면을 볼 수 있습니다.
