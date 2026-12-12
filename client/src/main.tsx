import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { serveGroupSession } from './groupSession';

// 메일 로그인 링크의 복귀 주소는 /teacher (해시 없음)이다. HashRouter는 해시(#/...)만 보므로
// /teacher 로 들어오면 #/teacher 로 바꿔 선생님 화면이 바로 열리게 한다.
// 쿼리(?code=... 등 PKCE 값)는 그대로 두고, 해시에 로그인 토큰(#access_token=...)이나
// 오류(#error=...)가 있으면(예전 implicit 방식) 토큰을 지우지 않도록 건드리지 않는다.
function redirectTeacherPathToHash() {
  const { pathname, search, hash } = window.location;
  if (pathname !== '/teacher' && pathname !== '/teacher/') return;
  if (hash && hash !== '#' && !hash.startsWith('#/')) return;
  if (hash === '#/teacher' || hash.startsWith('#/teacher?')) return;
  window.history.replaceState(window.history.state, '', `/${search}#/teacher`);
}

redirectTeacherPathToHash();

serveGroupSession();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
