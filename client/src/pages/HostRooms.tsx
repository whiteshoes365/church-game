import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { gameSocket } from '../ws';
import type { Capacity, Level, MapTheme, QuestionFocus, QuestionSource, RoomSummary } from '../protocol';
import { loadGroupSession } from '../groupSession';
import { saveHostKey } from '../hostKeys';
import { DEFAULT_LEVEL, LEVEL_CLASS, LEVEL_LABELS, LEVEL_OPTIONS } from '../levels';
import { MusicPicker } from '../components/MusicPicker';
import { music } from '../music';
import { LegalFooter } from '../components/LegalFooter';
import { QuestionBankNote, type QuestionBankDetail } from '../components/QuestionBankNote';
import { QuizPackEditor } from '../components/QuizPackEditor';
import {
  deleteQuizPack,
  getLastChurchName,
  getRememberedChurchName,
  loadQuizPacks,
  rememberChurch,
  upsertQuizPack,
  type QuizPack,
} from '../quizPacks';
import '../styles/viral-kit.css';

const MAP_OPTIONS: { value: MapTheme; label: string }[] = [
  { value: 'sanctuary', label: '예배당' },
  { value: 'playground', label: '운동장' },
  { value: 'forest', label: '숲' },
];

const CAPACITY_OPTIONS: { value: Capacity; label: string }[] = [
  { value: 'unlimited', label: '제한 없음' },
  { value: 8, label: '8명' },
  { value: 4, label: '4명' },
];

const QUESTION_COUNT_OPTIONS = [5, 10, 20, 30] as const;
const MAX_QUESTION_COUNT = QUESTION_COUNT_OPTIONS[QUESTION_COUNT_OPTIONS.length - 1];

const TIMER_OPTIONS = [15, 20, 30] as const;

const FOCUS_OPTIONS: { value: QuestionFocus; label: string }[] = [
  { value: 'mixed', label: '전체 혼합' },
  { value: 'bible', label: '성경 집중' },
  { value: 'season', label: '절기 특집' },
  { value: 'fun', label: '넌센스·재미' },
];

const SOURCE_OPTIONS: { value: QuestionSource; label: string }[] = [
  { value: 'bank', label: '기본 문제 은행' },
  { value: 'custom', label: '우리 교회 퀴즈팩' },
  { value: 'mix', label: '퀴즈팩 + 기본 섞기' },
];

type QuestionBank = Partial<Record<Level, number>>;

// 고를 수 있는 문제 수: 그 난이도 문제 은행보다 큰 선택지는 빼고,
// 은행이 가장 큰 선택지(30)보다 작으면 "전체 N문제"를 마지막 선택지로 넣는다.
// 은행 크기를 아직 모르면(서버 응답 전) 기본 선택지를 그대로 보여 준다.
function questionCountChoices(bankSize: number | undefined): { value: number; all: boolean }[] {
  if (!bankSize) return QUESTION_COUNT_OPTIONS.map((value) => ({ value, all: false }));
  const choices: { value: number; all: boolean }[] = QUESTION_COUNT_OPTIONS.filter((n) => n < bankSize).map((value) => ({ value, all: false }));
  const cap = Math.min(bankSize, MAX_QUESTION_COUNT);
  if (!choices.some((c) => c.value === cap)) {
    choices.push({ value: cap, all: bankSize <= MAX_QUESTION_COUNT });
  }
  return choices;
}

interface HostRoomsLocationState {
  churchName?: string;
  selectedPackId?: string;
  presetTitle?: string;
}

export function HostRooms() {
  const { churchId } = useParams<{ churchId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const navState = (location.state as HostRoomsLocationState | null) ?? null;

  const [churchName, setChurchName] = useState<string>(() => {
    const resolved = navState?.churchName || getRememberedChurchName(churchId) || getLastChurchName() || '우리 교회';
    if (navState?.churchName) rememberChurch(navState.churchName, churchId);
    return resolved;
  });

  const [packs, setPacks] = useState<QuizPack[]>(() => loadQuizPacks());
  const [selectedPackId, setSelectedPackId] = useState<string>(() => {
    if (navState?.selectedPackId) return navState.selectedPackId;
    return loadQuizPacks()[0]?.id ?? '';
  });
  const [questionSource, setQuestionSource] = useState<QuestionSource>(() => (navState?.selectedPackId ? 'custom' : 'bank'));
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPack, setEditingPack] = useState<QuizPack | null>(null);

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [title, setTitle] = useState(() => navState?.presetTitle || 'OX 성경 퀴즈');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [map, setMap] = useState<MapTheme>('sanctuary');
  const [capacity, setCapacity] = useState<Capacity>('unlimited');
  const [level, setLevel] = useState<Level>(DEFAULT_LEVEL);
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [questionSeconds, setQuestionSeconds] = useState<number>(20);
  const [questionFocus, setQuestionFocus] = useState<QuestionFocus>('mixed');
  const [finalDouble, setFinalDouble] = useState<boolean>(true);
  const [questionBank, setQuestionBank] = useState<QuestionBank>({});
  const [bankDetail, setBankDetail] = useState<QuestionBankDetail>({});
  const bankSize = questionBank[level];
  const countChoices = questionCountChoices(bankSize);
  // 난이도를 바꾸거나 은행 크기를 알게 됐을 때, 고른 문제 수가 선택지에 없으면
  // (은행보다 큼 등) 고를 수 있는 가장 가까운 아래 값으로 맞춘다.
  const effectiveCount = countChoices.some((c) => c.value === questionCount)
    ? questionCount
    : ([...countChoices].reverse().find((c) => c.value <= questionCount) ?? countChoices[0]).value;
  const session = loadGroupSession();
  const [useGroup, setUseGroup] = useState<boolean>(!!session);
  const [teamMode, setTeamMode] = useState(false);
  const [pin, setPin] = useState('');
  // 진행자 비밀번호: 반 기록을 열어 둔 선생님은 교사 PIN 을 기본값으로 (바꿀 수 있음)
  const [hostPassword, setHostPassword] = useState(() => session?.pin ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  const selectedPack = packs.find((p) => p.id === selectedPackId) ?? packs[0] ?? null;

  useEffect(() => {
    if (navState?.churchName) {
      rememberChurch(navState.churchName, churchId);
      setChurchName(navState.churchName);
    } else {
      const remembered = getRememberedChurchName(churchId);
      if (remembered) setChurchName(remembered);
    }
  }, [churchId, navState?.churchName]);

  useEffect(() => {
    gameSocket.connect();
    const offList = gameSocket.on('roomList', (msg) => {
      if (msg.churchId !== churchId) return;
      setRooms(msg.rooms);
      if (msg.churchName && msg.churchName !== '송출 PC') {
        setChurchName(msg.churchName);
        rememberChurch(msg.churchName, churchId);
      }
      if (msg.questionBank) setQuestionBank(msg.questionBank);
      if (msg.questionBankDetail) setBankDetail(msg.questionBankDetail);
    });
    const offCreated = gameSocket.on('roomCreated', (msg) => {
      if (msg.hostKey) saveHostKey(msg.room.id, msg.hostKey);
      navigate(`/host/room/${msg.room.id}`);
    });
    const offError = gameSocket.on('error', (msg) => setFormError(msg.message));
    gameSocket.send('listRooms', { churchId });
    const interval = setInterval(() => gameSocket.send('listRooms', { churchId }), 3000);
    return () => {
      offList();
      offCreated();
      offError();
      clearInterval(interval);
    };
  }, [churchId, navigate]);

  // 미리 듣기를 켠 채로 화면을 떠나면 끈다 (방 화면이 열리면 거기서 다시 튼다).
  useEffect(() => () => music.stop(), []);

  function openNewPackEditor() {
    setEditingPack(null);
    setEditorOpen(true);
  }

  function openEditSelectedPack() {
    setEditingPack(selectedPack);
    setEditorOpen(true);
  }

  function handleSavePack(pack: QuizPack) {
    const next = upsertQuizPack(pack);
    setPacks(next);
    setSelectedPackId(pack.id);
    if (questionSource === 'bank') setQuestionSource('custom');
    setEditorOpen(false);
  }

  function handleDeletePack(packId: string) {
    const next = deleteQuizPack(packId);
    setPacks(next);
    if (selectedPackId === packId) setSelectedPackId(next[0]?.id ?? '');
    if (next.length === 0 && questionSource !== 'bank') setQuestionSource('bank');
  }

  function createRoom() {
    if (!title.trim()) return;
    if ((questionSource === 'custom' || questionSource === 'mix') && (!selectedPack || selectedPack.questions.length === 0)) {
      setFormError('먼저 우리 교회 퀴즈팩을 만들거나 선택해 주세요.');
      return;
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      setFormError('학생 입장 PIN은 숫자 4자리로 정해 주세요. 비워 두면 자동으로 만들어요.');
      return;
    }
    if (hostPassword && !/^[0-9A-Za-z]{4,12}$/.test(hostPassword)) {
      setFormError('선생님 리모컨 비번은 영문·숫자 4~12자로 정해 주세요. 비워 두면 자동으로 만들어요.');
      return;
    }
    if (hostPassword && hostPassword === pin) {
      setFormError('선생님 리모컨 비번은 학생 입장 PIN과 다르게 정해 주세요.');
      return;
    }
    setFormError(null);
    const useCustom = questionSource !== 'bank' && selectedPack;
    const finalCount =
      questionSource === 'custom' && selectedPack
        ? selectedPack.questions.length
        : questionSource === 'mix' && selectedPack
          ? Math.max(effectiveCount, selectedPack.questions.length)
          : effectiveCount;

    gameSocket.send('createRoom', {
      pin: pin || undefined,
      hostPassword: hostPassword || undefined,
      churchId,
      title: title.trim(),
      welcomeMessage: welcomeMessage.trim() || undefined,
      map,
      capacity,
      level,
      questionCount: finalCount,
      questionSeconds,
      questionFocus,
      questionSource,
      ...(useCustom ? { customQuestions: selectedPack.questions } : {}),
      finalDouble,
      teamMode,
      ...(useGroup && session ? { groupCode: session.code, groupPin: session.pin } : {}),
    });
  }

  return (
    <div className="screen">
      <div className="screen-narrow stack">
        <h1 className="title">{churchName}</h1>
        <p className="subtitle">새 방을 만들거나 기존 방을 열어주세요</p>

        <div className="card stack">
          <input className="input" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder="방 제목 (예: 주일학교 OX 성경 퀴즈)" />
          <input
            className="input input-sm"
            value={welcomeMessage}
            maxLength={100}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder="예: 사랑부 친구들 환영해요! (선택)"
          />

          <p className="picker-label">문제 출처</p>
          <div className="source-tabs">
            {SOURCE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`source-tab ${questionSource === opt.value ? 'on' : ''}`}
                onClick={() => setQuestionSource(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {questionSource !== 'bank' && (
            <div className="pack-selector-box">
              {packs.length > 0 ? (
                <div className="pack-list-chips">
                  {packs.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`pack-chip ${selectedPack?.id === p.id ? 'on' : ''}`}
                      onClick={() => setSelectedPackId(p.id)}
                    >
                      <span>📦 {p.title}</span>
                      <small>{p.questions.length}문제</small>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="fine-print" style={{ margin: 0 }}>
                  아직 저장된 퀴즈팩이 없어요. 30초 템플릿이나 카톡 붙여넣기로 바로 만들어 보세요!
                </p>
              )}
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm btn-primary" onClick={openNewPackEditor}>
                  + 새 퀴즈팩 만들기
                </button>
                {selectedPack && (
                  <button type="button" className="btn btn-sm" onClick={openEditSelectedPack}>
                    퀴즈팩 만들기·편집
                  </button>
                )}
              </div>
            </div>
          )}

          {questionSource === 'bank' && (
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span className="fine-print" style={{ margin: 0 }}>
                오늘 설교 복습이나 여름성경학교 문제를 직접 넣을 수도 있어요.
              </span>
              <button type="button" className="btn btn-sm" onClick={openNewPackEditor}>
                📦 퀴즈팩 만들기·편집
              </button>
            </div>
          )}

          <p className="picker-label">난이도를 골라주세요</p>
          <div className="level-picker">
            {LEVEL_OPTIONS.map((l) => (
              <button
                key={l.value}
                type="button"
                className={`level-block ${l.className} ${level === l.value ? 'selected' : ''}`}
                onClick={() => setLevel(l.value)}
              >
                {l.label}
              </button>
            ))}
          </div>

          {questionSource !== 'custom' && (
            <>
              <p className="picker-label">주제 비율</p>
              <div className="row row-wrap" style={{ gap: 6 }}>
                {FOCUS_OPTIONS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    className={`chip ${questionFocus === f.value ? 'on' : ''}`}
                    onClick={() => setQuestionFocus(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <p className="picker-label">3D 무대 배경 · 인원</p>
          <div className="row">
            {MAP_OPTIONS.map((m) => (
              <button
                key={m.value}
                type="button"
                className={`btn btn-sm ${map === m.value ? 'btn-primary' : ''}`}
                onClick={() => setMap(m.value)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="row">
            {CAPACITY_OPTIONS.map((c) => (
              <button
                key={String(c.value)}
                type="button"
                className={`btn btn-sm ${capacity === c.value ? 'btn-primary' : ''}`}
                onClick={() => setCapacity(c.value)}
              >
                {c.label}
              </button>
            ))}
          </div>

          <p className="picker-label">문제 수 · 제한 시간</p>
          {questionSource !== 'custom' ? (
            <div className="row row-wrap">
              {countChoices.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className={`btn btn-sm ${effectiveCount === c.value ? 'btn-primary' : ''}`}
                  onClick={() => setQuestionCount(c.value)}
                >
                  {c.all ? `전체 ${c.value}문제` : `${c.value}문제`}
                </button>
              ))}
            </div>
          ) : (
            <p className="fine-print" style={{ margin: 0 }}>
              선택한 퀴즈팩의 <b>{selectedPack?.questions.length ?? 0}문제</b>가 그대로 출제돼요.
            </p>
          )}
          <div className="row row-wrap" style={{ gap: 6 }}>
            {TIMER_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                className={`chip ${questionSeconds === sec ? 'on' : ''}`}
                onClick={() => setQuestionSeconds(sec)}
              >
                ⏱ {sec}초
              </button>
            ))}
          </div>

          <QuestionBankNote level={level} detail={bankDetail} selected={effectiveCount} />

          <MusicPicker preview />

          <p className="picker-label">더 재미있게</p>
          <div className="row row-wrap toggle-row">
            <button
              type="button"
              className={`btn btn-sm toggle-btn ${finalDouble ? 'btn-double-on' : ''}`}
              onClick={() => setFinalDouble((v) => !v)}
            >
              🔥 마지막 문제 2배 역전 찬스 {finalDouble ? '켜짐' : '꺼짐'}
            </button>
            <button type="button" className={`btn btn-sm toggle-btn ${teamMode ? 'btn-primary' : ''}`} onClick={() => setTeamMode((v) => !v)}>
              팀 대결 {teamMode ? '켜짐' : '꺼짐'}
            </button>
          </div>

          <details className="advanced-accordion">
            <summary>고급 설정 (학생 PIN · 리모컨 비번 · 반 기록 — 자동 생성됨)</summary>
            <div className="advanced-accordion-body">
              <div>
                <p className="picker-label" style={{ marginTop: 0 }}>
                  학생 입장 PIN (숫자 4자리)
                </p>
                <input
                  className="input input-sm"
                  inputMode="numeric"
                  placeholder="비워 두면 자동으로 만들어요"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                <p className="fine-print">학생들에게 알려 주는 입장 번호예요. QR에는 자동으로 채워져요.</p>
              </div>
              <div>
                <p className="picker-label" style={{ marginTop: 0 }}>
                  선생님 리모컨 비번 (영문·숫자 4~12자)
                </p>
                <input
                  className="input input-sm"
                  placeholder="비워 두면 자동으로 만들어요"
                  maxLength={12}
                  autoComplete="off"
                  value={hostPassword}
                  onChange={(e) => setHostPassword(e.target.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 12))}
                />
                <p className="fine-print">선생님 폰 리모컨·진행자 화면 전용이에요. 학생에게 알려 주지 마세요.</p>
              </div>
              <div>
                <p className="picker-label" style={{ marginTop: 0 }}>
                  반 출석·달란트 기록 연결
                </p>
                {session ? (
                  <button
                    type="button"
                    className={`btn btn-sm toggle-btn ${useGroup ? 'btn-primary' : ''}`}
                    onClick={() => setUseGroup((v) => !v)}
                  >
                    <span className="toggle-btn-code">{session.code}</span>
                    <span>반 출석·달란트 {useGroup ? '기록 켜짐' : '안 함'}</span>
                  </button>
                ) : (
                  <p className="fine-print">출석·달란트 기록은 호스트 홈에서 교사 PIN으로 반을 먼저 열어 두면 자동으로 연결할 수 있어요.</p>
                )}
              </div>
            </div>
          </details>

          {formError && <p className="form-error">{formError}</p>}

          <button className="btn btn-primary" onClick={createRoom} disabled={!title.trim()}>
            방 만들기
          </button>
        </div>

        <div className="room-list">
          {rooms.map((room) => (
            <div key={room.id} className="room-item" onClick={() => navigate(`/host/room/${room.id}`)}>
              <div>
                <div className="room-item-title">{room.title}</div>
                <div className="room-item-meta">참여 {room.playerCount}명</div>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <span className={`badge badge-level ${LEVEL_CLASS[room.level]}`}>{LEVEL_LABELS[room.level]}</span>
                <span className="badge">{room.status === 'lobby' ? '대기중' : '진행중'}</span>
              </div>
            </div>
          ))}
        </div>

        <button className="link-btn" onClick={() => navigate('/host')}>
          다른 교회 찾기
        </button>
        <LegalFooter />
      </div>

      <QuizPackEditor
        open={editorOpen}
        initialPack={editingPack}
        defaultChurchName={churchName !== '우리 교회' ? churchName : ''}
        defaultLevel={level}
        savedPacks={packs}
        onClose={() => setEditorOpen(false)}
        onSave={handleSavePack}
        onDelete={handleDeletePack}
      />
    </div>
  );
}
