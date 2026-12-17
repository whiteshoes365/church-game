import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { gameSocket } from '../ws';
import type { ChurchRef } from '../protocol';
import { ClassGuide } from '../components/ClassGuide';
import { LegalFooter } from '../components/LegalFooter';
import { loadGroupSession, normalizeGroupCode, saveGroupSession } from '../groupSession';
import { saveHostKey } from '../hostKeys';
import {
  decodeQuizPack,
  loadRecentChurches,
  rememberChurch,
  upsertQuizPack,
  type QuizPack,
  type RecentChurch,
} from '../quizPacks';
import '../styles/viral-kit.css';

export function HostHome() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ChurchRef[]>([]);
  const [recentChurches, setRecentChurches] = useState<RecentChurch[]>(() => loadRecentChurches());
  const [groupCode, setGroupCode] = useState(() => loadGroupSession()?.code ?? '');
  const [groupPin, setGroupPin] = useState(() => loadGroupSession()?.pin ?? '');
  const [groupError, setGroupError] = useState<string | null>(null);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const [packSavedMsg, setPackSavedMsg] = useState<string | null>(null);
  const [dismissedPack, setDismissedPack] = useState(false);

  const pendingActionRef = useRef<null | { type: 'practice' } | { type: 'openWithPack'; packId: string; packTitle: string }>(null);

  const rawPackParam = useMemo(() => {
    return searchParams.get('pack') || new URLSearchParams(window.location.search).get('pack') || '';
  }, [searchParams]);

  const sharedPack: QuizPack | null = useMemo(() => {
    if (!rawPackParam || dismissedPack) return null;
    return decodeQuizPack(rawPackParam);
  }, [rawPackParam, dismissedPack]);

  useEffect(() => {
    gameSocket.connect();
    const offList = gameSocket.on('churchList', (msg) => setResults(msg.churches));
    const offJoined = gameSocket.on('churchJoined', (msg) => {
      const pending = pendingActionRef.current;
      if (pending?.type === 'practice') {
        gameSocket.send('createRoom', {
          churchId: msg.church.id,
          title: '🧪 10초 혼자 체험 OX 퀴즈',
          map: 'sanctuary',
          capacity: 'unlimited',
          level: 'elementary',
          questionCount: 5,
          questionSeconds: 20,
          finalDouble: true,
          practiceBots: 4,
        });
        return;
      }
      setRecentChurches(rememberChurch(msg.church.name, msg.church.id));
      if (pending?.type === 'openWithPack') {
        pendingActionRef.current = null;
        navigate(`/host/rooms/${msg.church.id}`, {
          state: { churchName: msg.church.name, selectedPackId: pending.packId, presetTitle: pending.packTitle },
        });
        return;
      }
      navigate(`/host/rooms/${msg.church.id}`, { state: { churchName: msg.church.name } });
    });
    const offRoomCreated = gameSocket.on('roomCreated', (msg) => {
      if (pendingActionRef.current?.type !== 'practice') return;
      pendingActionRef.current = null;
      setPracticeLoading(false);
      if (msg.hostKey) saveHostKey(msg.room.id, msg.hostKey);
      navigate(`/host/room/${msg.room.id}`);
    });
    const offGroup = gameSocket.on('groupData', (msg) => {
      navigate(`/host/group/${encodeURIComponent(msg.group.code)}`);
    });
    const offError = gameSocket.on('error', (msg) => {
      pendingActionRef.current = null;
      setPracticeLoading(false);
      setGroupError(msg.message);
    });
    return () => {
      offList();
      offJoined();
      offRoomCreated();
      offGroup();
      offError();
    };
  }, [navigate]);

  // 글자를 넣었을 때만 검색한다 (빈 검색어로는 교회 목록이 뜨지 않는다).
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    gameSocket.send('searchChurches', { query: query.trim() });
  }, [query]);

  function selectChurch(church: ChurchRef) {
    setRecentChurches(rememberChurch(church.name, church.id));
    navigate(`/host/rooms/${church.id}`, { state: { churchName: church.name } });
  }

  function tapRecentChurch(name: string) {
    setGroupError(null);
    pendingActionRef.current = null;
    gameSocket.send('findOrCreateChurch', { name });
  }

  function createOrJoin() {
    if (!query.trim()) return;
    setGroupError(null);
    pendingActionRef.current = null;
    gameSocket.send('findOrCreateChurch', { name: query.trim() });
  }

  function startSoloPractice() {
    setGroupError(null);
    setPracticeLoading(true);
    pendingActionRef.current = { type: 'practice' };
    const churchLabel = query.trim() || recentChurches[0]?.name || '혼자 체험 교회';
    gameSocket.send('findOrCreateChurch', { name: churchLabel });
  }

  function saveSharedPackOnly() {
    if (!sharedPack) return;
    upsertQuizPack(sharedPack);
    setPackSavedMsg(`「${sharedPack.title}」 (${sharedPack.questions.length}문제)을 저장했어요!`);
    if (searchParams.has('pack')) {
      const next = new URLSearchParams(searchParams);
      next.delete('pack');
      setSearchParams(next, { replace: true });
    }
  }

  function saveSharedPackAndOpenRoom() {
    if (!sharedPack) return;
    upsertQuizPack(sharedPack);
    setGroupError(null);
    pendingActionRef.current = {
      type: 'openWithPack',
      packId: sharedPack.id,
      packTitle: sharedPack.title,
    };
    const churchName = query.trim() || recentChurches[0]?.name || sharedPack.authorChurch || '우리 교회';
    gameSocket.send('findOrCreateChurch', { name: churchName });
  }

  function openGroup(create: boolean) {
    const code = normalizeGroupCode(groupCode);
    if (!/^[0-9a-z가-힣_-]{2,20}$/.test(code)) {
      setGroupError('반 코드는 한글·영문·숫자 2~20자로 정해 주세요.');
      return;
    }
    if (!/^\d{4,8}$/.test(groupPin)) {
      setGroupError('교사 PIN은 숫자 4~8자리예요.');
      return;
    }
    setGroupError(null);
    saveGroupSession({ code, pin: groupPin });
    gameSocket.send('groupOpen', { code, pin: groupPin, create });
  }

  return (
    <div className="screen">
      <h1 className="title host-home-title">호스트 (교사용)</h1>
      <ClassGuide className="host-home-guide" />

      {sharedPack && (
        <section className="pack-arrival-card" aria-label="공유받은 퀴즈팩">
          <div className="pack-arrival-head">
            <div>
              <h2 className="pack-arrival-title">
                📦 {sharedPack.title} ({sharedPack.questions.length}문제)
                {sharedPack.authorChurch ? ` — ${sharedPack.authorChurch} 공유` : ' — 공유받은 퀴즈팩'}
              </h2>
              <p className="pack-arrival-meta">다른 교회에서 공유한 OX 퀴즈팩이에요. 저장하고 바로 우리 교회 방을 열 수 있어요!</p>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setDismissedPack(true)}>
              닫기
            </button>
          </div>
          <div className="pack-arrival-preview">
            {sharedPack.questions.slice(0, 3).map((q, idx) => (
              <div key={idx} className="pack-arrival-q">
                <span className={`ox-mini ${q.answer.toLowerCase()}`}>{q.answer}</span>
                <span>{q.text}</span>
              </div>
            ))}
            {sharedPack.questions.length > 3 && (
              <span className="fine-print" style={{ margin: 0 }}>
                외 {sharedPack.questions.length - 3}문제 더 포함
              </span>
            )}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn btn-sm btn-primary" onClick={saveSharedPackAndOpenRoom}>
              저장하고 바로 방 만들기
            </button>
            <button type="button" className="btn btn-sm" onClick={saveSharedPackOnly}>
              내 퀴즈팩에만 저장
            </button>
          </div>
          {packSavedMsg && <p className="share-kit-feedback" style={{ marginTop: 8 }}>{packSavedMsg}</p>}
        </section>
      )}

      <section className="practice-hero" aria-label="10초 혼자 체험하기">
        <div className="practice-hero-copy">
          <strong>토요일 밤 미리 리허설해 보실래요?</strong>
          <span>가상 학생 4명이 3D O/X 무대를 뛰어다니는 체험 방을 버튼 한 번으로 바로 열어 드려요.</span>
        </div>
        <button type="button" className="btn btn-practice" disabled={practiceLoading} onClick={startSoloPractice}>
          {practiceLoading ? '체험 방 여는 중…' : '🧪 10초 혼자 체험하기 (가상 학생 4명)'}
        </button>
      </section>

      <div className="host-home-grid">
        <div className="card stack">
          <h2 className="card-title">
            <span className="title-block block-blue" aria-hidden />
            OX 퀴즈 방 열기
          </h2>
          <p className="subtitle">교회를 검색하거나 새로 만들어요</p>

          {recentChurches.length > 0 && (
            <div className="recent-churches" aria-label="최근 사용한 교회">
              <span className="recent-label">최근 교회</span>
              {recentChurches.map((c) => (
                <button key={c.name} type="button" className="church-pill" onClick={() => tapRecentChurch(c.name)}>
                  ⛪ {c.name}
                </button>
              ))}
            </div>
          )}

          <input
            className="input"
            placeholder="교회 이름을 입력하세요 (예: 은혜교회 초등부)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && createOrJoin()}
          />

          {results.length > 0 && (
            <div className="stack">
              {results.map((c) => (
                <div key={c.id} className="church-result" onClick={() => selectChurch(c)}>
                  <span>{c.name}</span>
                  <span className="badge">선택</span>
                </div>
              ))}
            </div>
          )}

          <button className="btn btn-primary" onClick={createOrJoin} disabled={!query.trim()}>
            {results.some((c) => c.name === query.trim()) ? '이 교회로 계속하기' : '이 이름으로 교회 만들기 · 계속하기'}
          </button>
          <p className="fine-print">같은 이름의 교회가 있으면 그 교회로 들어가고, 없으면 새로 만들어요.</p>
        </div>

        <div className="card stack">
          <h2 className="card-title">
            <span className="title-block block-gold" aria-hidden />
            우리 반 출석 · 달란트
          </h2>
          <p className="subtitle">반 코드와 교사 PIN으로 출석부와 달란트 장부를 열어요</p>
          <input
            className="input"
            placeholder="반 코드 (예: 사랑반)"
            maxLength={20}
            value={groupCode}
            onChange={(e) => setGroupCode(e.target.value)}
          />
          <p className="picker-label">교사 PIN (반 기록용, 숫자 4~8자리)</p>
          <input
            className="input"
            type="password"
            inputMode="numeric"
            placeholder="숫자 4~8자리"
            value={groupPin}
            onChange={(e) => setGroupPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
          />
          {groupError && <p className="form-error">{groupError}</p>}
          <div className="row">
            <button className="btn btn-primary" onClick={() => openGroup(false)} disabled={!groupCode.trim() || !groupPin}>
              반 기록 열기
            </button>
            <button className="btn" onClick={() => openGroup(true)} disabled={!groupCode.trim() || !groupPin}>
              새 반 만들기
            </button>
          </div>
          <p className="fine-print">닉네임만 기록해요. 실명·연락처·생일은 받지 않아요.</p>
        </div>
      </div>

      <div className="card stack host-home-links">
        <h2 className="card-title">
          <span className="title-block block-blue" aria-hidden />
          송출 PC · 폰 리모컨
        </h2>
        <p className="subtitle" style={{ textAlign: 'left', margin: 0 }}>
          프로젝터·TV용 PC는 송출 화면을 열고, 선생님 폰은 방에서 안내하는 리모컨 주소로 들어가세요. 진행자 비밀번호는 송출 PC에 넣지 않아요.
        </p>
        <button className="btn btn-primary" type="button" onClick={() => navigate('/display')}>
          송출 화면 열기
        </button>
        <p className="fine-print">방을 만든 뒤 진행자 화면에서 PC 짝 코드·리모컨 QR을 확인할 수 있어요.</p>
      </div>

      <button className="link-btn" onClick={() => navigate('/')}>
        학생 화면으로 이동
      </button>
      <LegalFooter />
    </div>
  );
}
