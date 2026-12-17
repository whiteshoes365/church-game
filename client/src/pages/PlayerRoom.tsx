import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { gameSocket } from '../ws';
import { QuestionReportButton } from '../components/QuestionReport';
import { getDeviceId } from '../deviceId';
import { BODY_COLORS, DEFAULT_AVATAR_CONFIG, HATS, SKIN_TONES, decodeAvatar, encodeAvatar, type AvatarConfig } from '../avatars';
import { AvatarIcon } from '../components/AvatarIcon';
import { isWebGLAvailable } from '../three/webgl';
import { EMOTE_ITEMS, type EmoteId, type Gait, type GaitStatus, type PlayerPosition, type RoomSnapshot } from '../protocol';
import { PlayerMap } from '../components/PlayerMap';
import { CATEGORY_CLASS, CATEGORY_LABELS } from '../categories';
import { ShopPanel, type ShopTab } from '../components/ShopPanel';
import { ArkAnimalIcon, ArkEggIcon } from '../components/ArkAnimalIcon';
import { speciesName } from '../ark';
import { LegalFooter } from '../components/LegalFooter';
import { QuestionTimerBar } from '../components/QuestionTimerBar';
import { questionLeftMs, useQuestionClock } from '../roomTime';
import { ControlModeSelector } from '../components/ControlModeSelector';
import { chooseDir, loadControlMode, newInputState, saveControlMode, usesJoystick, usesMapDrag, type ControlMode, type InputState, type Vec2 } from '../controlMode';
import '../styles/player-upgrades.css';

const AvatarPreview3D = lazy(() => import('../three/AvatarPreview3D'));

const MOVE_SEND_INTERVAL_MS = 83; // ~12 Hz, as specified for the input throttle
const JOYSTICK_MAX_RADIUS = 66;
const EMOTE_COOLDOWN_MS = 2000;

const PROFILE_KEY = 'church_game_player_profile_v1';
const ACTIVE_SESSION_KEY = 'church_game_active_session_v1';

interface SavedProfile {
  nickname: string;
  avatarConfig: AvatarConfig;
}

interface ActiveSession {
  roomId: string;
  nickname: string;
  avatar: string;
  pin: string;
}

function clampAvatarConfig(raw: Partial<AvatarConfig> | null | undefined): AvatarConfig {
  const clampIdx = (v: unknown, len: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < len ? v : 0);
  return {
    skin: clampIdx(raw?.skin, SKIN_TONES.length),
    body: clampIdx(raw?.body, BODY_COLORS.length),
    hat: clampIdx(raw?.hat, HATS.length),
  };
}

function loadSavedProfile(): SavedProfile {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null');
    if (parsed && typeof parsed === 'object') {
      const nickname = typeof parsed.nickname === 'string' ? parsed.nickname.slice(0, 12) : '';
      const avatarConfig = clampAvatarConfig(parsed.avatarConfig);
      return { nickname, avatarConfig };
    }
  } catch {
    /* ignore storage errors */
  }
  return { nickname: '', avatarConfig: DEFAULT_AVATAR_CONFIG };
}

function saveProfile(profile: SavedProfile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({
      nickname: profile.nickname.slice(0, 12),
      avatarConfig: clampAvatarConfig(profile.avatarConfig),
    }));
  } catch {
    /* ignore storage errors */
  }
}

function loadActiveSession(roomId?: string): ActiveSession | null {
  if (!roomId) return null;
  try {
    const parsed = JSON.parse(sessionStorage.getItem(ACTIVE_SESSION_KEY) || 'null');
    if (parsed && typeof parsed === 'object' && parsed.roomId === roomId && typeof parsed.nickname === 'string') {
      return {
        roomId: parsed.roomId,
        nickname: parsed.nickname.slice(0, 12),
        avatar: typeof parsed.avatar === 'string' ? parsed.avatar : encodeAvatar(DEFAULT_AVATAR_CONFIG),
        pin: typeof parsed.pin === 'string' ? parsed.pin.replace(/\D/g, '').slice(0, 4) : '',
      };
    }
  } catch {
    /* ignore storage errors */
  }
  return null;
}

function saveActiveSession(session: ActiveSession) {
  try {
    sessionStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    /* ignore storage errors */
  }
}

function clearActiveSession() {
  try {
    sessionStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function randomAvatarConfig(current: AvatarConfig): AvatarConfig {
  for (let i = 0; i < 8; i++) {
    const next: AvatarConfig = {
      skin: Math.floor(Math.random() * SKIN_TONES.length),
      body: Math.floor(Math.random() * BODY_COLORS.length),
      hat: Math.floor(Math.random() * HATS.length),
    };
    if (next.skin !== current.skin || next.body !== current.body || next.hat !== current.hat) return next;
  }
  return {
    skin: (current.skin + 1) % SKIN_TONES.length,
    body: (current.body + 1) % BODY_COLORS.length,
    hat: (current.hat + 1) % HATS.length,
  };
}

function Joystick({ onChange }: { onChange: (dir: { x: number; z: number }) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  function updateFromEvent(e: ReactPointerEvent<HTMLDivElement>) {
    const base = baseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    // The base is smaller on small phones, so the travel radius follows its real size.
    const radius = Math.min(JOYSTICK_MAX_RADIUS, rect.width / 2 - 14);
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) {
      dx = (dx / dist) * radius;
      dy = (dy / dist) * radius;
    }
    setKnob({ x: dx, y: dy });
    onChange({ x: dx / radius, z: dy / radius });
  }

  // Released only by pointerup/pointercancel of the finger that started the
  // drag. The base holds pointer capture, so the drag keeps tracking even when
  // the finger slides far outside the circle (no pointerleave release).
  function release(e: ReactPointerEvent<HTMLDivElement>) {
    if (pointerIdRef.current !== e.pointerId) return;
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onChange({ x: 0, z: 0 });
  }

  // If the controls unmount mid-drag (question ends), stop moving.
  useEffect(() => () => onChange({ x: 0, z: 0 }), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={baseRef}
      className="joystick-base"
      onPointerDown={(e) => {
        e.preventDefault();
        if (pointerIdRef.current !== null) return;
        pointerIdRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* capture is best-effort */
        }
        updateFromEvent(e);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        updateFromEvent(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

// ---- 조이스틱 자리 (이 기기에만 저장) ----
// 가로: 왼쪽 / 가운데 / 오른쪽, 세로: 아래(지도 밑, 기본) / 위(문제 바로 밑, 지도 위).
// 어느 자리든 조작판은 문제 카드와 겹치지 않는 자기 줄에 놓인다.
type DockSide = 'left' | 'center' | 'right';
type DockRow = 'bottom' | 'top';
interface DockPlace {
  side: DockSide;
  row: DockRow;
}
const DEFAULT_DOCK: DockPlace = { side: 'left', row: 'bottom' };
const DOCK_KEY = 'church-game:joystick-dock';
const DOCK_SIDES: DockSide[] = ['left', 'center', 'right'];
const DOCK_LABELS: Record<DockSide, string> = { left: '왼쪽', center: '가운데', right: '오른쪽' };
const DRAG_START_PX = 8; // 이보다 적게 움직이면 "누르기"(다음 자리로)로 본다

function loadDock(): DockPlace {
  try {
    const raw = JSON.parse(localStorage.getItem(DOCK_KEY) || 'null');
    if (raw && DOCK_SIDES.includes(raw.side) && (raw.row === 'bottom' || raw.row === 'top')) return { side: raw.side, row: raw.row };
  } catch {
    /* fall through */
  }
  return DEFAULT_DOCK;
}

function saveDock(place: DockPlace) {
  try {
    if (place.side === DEFAULT_DOCK.side && place.row === DEFAULT_DOCK.row) localStorage.removeItem(DOCK_KEY);
    else localStorage.setItem(DOCK_KEY, JSON.stringify(place));
  } catch {
    /* 저장이 안 되면 이번 화면에서만 유지 */
  }
}

// ---- 조작 방식별 안내 문구 ----
const PLAY_HINT: Record<ControlMode, string> = {
  stick: '지도의 O/X 를 누르면 걸어가요. 조이스틱으로 직접 움직여도 돼요.',
  drag: '지도를 손가락으로 끌면 따라 걸어가요. O/X 를 톡 누르면 그 자리로 가요.',
  both: '지도를 끌거나 조이스틱으로 움직여요. O/X 를 톡 누르면 걸어가요.',
};
const PLAY_HINT_ANSWERED: Record<ControlMode, string> = {
  stick: '선택 중! 다른 쪽 버튼을 누르거나 조이스틱으로 언제든 바꿀 수 있어요.',
  drag: '선택 중! 지도를 톡 누르거나 끌어서 언제든 바꿀 수 있어요.',
  both: '선택 중! 버튼·지도·조이스틱으로 언제든 바꿀 수 있어요.',
};
const CONTROL_MODE_DESC: Record<ControlMode, string> = {
  stick: '왼쪽 조이스틱으로 움직이고, 지도의 O/X 를 누르면 걸어가요.',
  drag: '조이스틱 없이 지도를 손가락으로 끌어 움직여요. 화면이 깔끔해요.',
  both: '조이스틱과 지도 끌기를 같이 써요. 나중에 닿은 쪽이 먼저예요.',
};

// ---- 조이스틱 감도 (손으로 움직일 때의 속도 배율. 1.0 = 예전 속도, 서버가 0.8~2.0 으로 한 번 더 자른다) ----
const SENS_KEY = 'church-game:joystick-sens';
const SENS_OPTIONS = [0.8, 1, 1.5, 2];

function loadSens(): number {
  try {
    const v = Number(localStorage.getItem(SENS_KEY));
    if (SENS_OPTIONS.includes(v)) return v;
  } catch {
    /* fall through */
  }
  return 1;
}

function saveSens(v: number) {
  try {
    if (v === 1) localStorage.removeItem(SENS_KEY);
    else localStorage.setItem(SENS_KEY, String(v));
  } catch {
    /* 저장이 안 되면 이번 화면에서만 유지 */
  }
}

// 입력이 있을 때만 move 를 보내고, 손을 떼면 정지({x:0, z:0})를 딱 한 번 보낸다 (대기 중 패킷 낭비 방지).
function useMoveLoop(
  roomId: string | undefined,
  inputRef: { current: InputState },
  modeRef: { current: ControlMode },
  meRef: { current: Vec2 | null },
  sensRef: { current: number },
) {
  useEffect(() => {
    if (!roomId) return;
    let wasMoving = false;
    const id = setInterval(() => {
      const dir = chooseDir(inputRef.current, modeRef.current, meRef.current);
      const moving = Math.abs(dir.x) > 0.001 || Math.abs(dir.z) > 0.001;
      if (moving) {
        wasMoving = true;
        gameSocket.send('move', { roomId, dir, sens: sensRef.current });
      } else if (wasMoving) {
        wasMoving = false;
        gameSocket.send('move', { roomId, dir: { x: 0, z: 0 }, sens: sensRef.current });
      }
    }, MOVE_SEND_INTERVAL_MS);
    return () => {
      clearInterval(id);
      if (wasMoving) {
        gameSocket.send('move', { roomId, dir: { x: 0, z: 0 }, sens: sensRef.current });
      }
    };
  }, [roomId, inputRef, modeRef, meRef, sensRef]);
}

// ---- 안전 1탭 빠른 이모트 바 (로비·문제·정답·종료 공통, 2초 로컬 쿨타임) ----
function QuickEmoteBar({ roomId, compact = false }: { roomId?: string; compact?: boolean }) {
  const [cooling, setCooling] = useState(false);
  const [cooldownKey, setCooldownKey] = useState(0);
  const [lastSent, setLastSent] = useState<EmoteId | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  function trigger(emote: EmoteId) {
    if (!roomId || cooling) return;
    gameSocket.send('emote', { roomId, emote });
    setLastSent(emote);
    setCooling(true);
    setCooldownKey((k) => k + 1);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCooling(false);
    }, EMOTE_COOLDOWN_MS);
  }

  const lastItem = lastSent ? EMOTE_ITEMS.find((it) => it.id === lastSent) : null;

  return (
    <div className={`emote-bar-wrap ${compact ? 'compact' : ''}`} role="group" aria-label="빠른 이모트 보내기">
      {!compact && (
        <div className="emote-bar-head">
          <span>화면으로 리액션 보내기</span>
          {cooling && lastItem && (
            <span className="emote-sent-pill">
              {lastItem.emoji} {lastItem.label} 보냈어요
            </span>
          )}
        </div>
      )}
      <div className="emote-bar">
        {EMOTE_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`emote-btn ${cooling && lastSent === item.id ? 'just-sent' : ''}`}
            disabled={cooling}
            aria-label={`${item.label} 이모트 보내기`}
            onClick={() => trigger(item.id)}
          >
            <span className="emote-emoji" aria-hidden="true">{item.emoji}</span>
            <span className="emote-label">{item.label}</span>
          </button>
        ))}
      </div>
      {cooling && (
        <div className="emote-cd-track" aria-hidden="true">
          <div key={cooldownKey} className="emote-cd-fill" />
        </div>
      )}
    </div>
  );
}

// ---- 대기 화면(로비) 미니 놀이터: 시작 전에도 걸어 다니고 점프할 수 있어요 ----
function LobbyPlayground({
  roomId,
  room,
  positions,
  deviceId,
  mode,
  inputRef,
  meRef,
  onDragTarget,
}: {
  roomId?: string;
  room: RoomSnapshot;
  positions: Record<string, PlayerPosition>;
  deviceId: string;
  mode: ControlMode;
  inputRef: { current: InputState };
  meRef: { current: Vec2 | null };
  onDragTarget: (target: Vec2 | null) => void;
}) {
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const sensRef = useRef(loadSens());
  useMoveLoop(roomId, inputRef, modeRef, meRef, sensRef);

  return (
    <div className="lobby-playground">
      <PlayerMap
        className="lobby-map"
        bounds={room.bounds}
        zones={room.zones}
        players={room.players}
        positions={positions}
        meId={deviceId}
        dragEnabled={usesMapDrag(mode)}
        onDragTarget={onDragTarget}
      />
      <div className={`lobby-controls-row ${usesJoystick(mode) ? '' : 'drag-only'}`}>
        {usesJoystick(mode) && (
          <div className="lobby-joy-wrap">
            <Joystick
              onChange={(dir) => {
                const input = inputRef.current;
                const wasOn = Math.hypot(input.joy.x, input.joy.z) > 0.05;
                input.joy = dir;
                if (!wasOn && Math.hypot(dir.x, dir.z) > 0.05) input.joyAt = performance.now();
              }}
            />
          </div>
        )}
        <div className="lobby-jump-col">
          <button
            type="button"
            className="lobby-jump-btn"
            onPointerDown={(e) => {
              e.preventDefault();
              gameSocket.send('jump', { roomId });
            }}
          >
            점프!
          </button>
          <p className="lobby-play-tip">
            {usesJoystick(mode)
              ? '기다리는 동안 조이스틱이나 지도로 움직이고 점프해 보세요!'
              : '기다리는 동안 지도를 손가락으로 끌고 점프해 보세요!'}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---- 뛰기 · 기어가기 (서버가 시간을 정한다. 여기서는 남은 시간을 보여 주기만 한다) ----
interface GaitView {
  mode: Gait | null;
  activeUntil: number; // performance.now() 기준
  readyAt: Record<Gait, number>;
  durationMs: number;
  cooldownTotalMs: number;
}
const INITIAL_GAIT: GaitView = { mode: null, activeUntil: 0, readyAt: { run: 0, crawl: 0 }, durationMs: 3000, cooldownTotalMs: 10000 };
const GAIT_NAMES: Record<Gait, string> = { run: '뛰기', crawl: '기어가기' };

function gaitFromServer(msg: GaitStatus): GaitView {
  const t = performance.now();
  const activeUntil = msg.mode ? t + msg.activeMs : 0;
  const readyAt = { run: 0, crawl: 0 };
  for (const key of ['run', 'crawl'] as const) {
    // 쿨타임은 기술이 끝난 뒤부터 센다.
    readyAt[key] = (msg.mode === key ? activeUntil : t) + (msg.cooldownMs?.[key] ?? 0);
  }
  return { mode: msg.mode, activeUntil, readyAt, durationMs: msg.durationMs, cooldownTotalMs: msg.cooldownTotalMs };
}

function GaitButton({ kind, gait, now, roomId }: { kind: Gait; gait: GaitView; now: number; roomId?: string }) {
  const active = gait.mode === kind && now < gait.activeUntil;
  const activeLeft = active ? gait.activeUntil - now : 0;
  const coolLeft = active ? 0 : Math.max(0, gait.readyAt[kind] - now);
  const otherActive = !active && gait.mode !== null && now < gait.activeUntil;
  const cooling = coolLeft > 0;
  const pressedAt = useRef(0);
  // 남은 양 막대: 켜진 동안은 줄어들고, 쿨타임 동안은 다시 차오른다.
  const fill = active ? activeLeft / gait.durationMs : cooling ? 1 - coolLeft / gait.cooldownTotalMs : 0;
  return (
    <button
      type="button"
      className={`action-btn gait-btn ${kind}-btn ${active ? 'active' : ''} ${cooling ? 'cooling' : ''} ${otherActive ? 'waiting' : ''}`}
      aria-disabled={cooling || otherActive}
      aria-label={active ? `${GAIT_NAMES[kind]} 중, ${Math.ceil(activeLeft / 1000)}초 남음` : cooling ? `${GAIT_NAMES[kind]} 쿨타임 ${Math.ceil(coolLeft / 1000)}초` : GAIT_NAMES[kind]}
      onPointerDown={(e) => {
        e.preventDefault();
        if (cooling || otherActive) return;
        if (active) {
          // 켜진 버튼을 다시 누르면 일찍 끈다 (방금 누른 두 번 누르기는 무시).
          if (performance.now() - pressedAt.current > 500) gameSocket.send('gait', { roomId, mode: 'walk' });
          return;
        }
        pressedAt.current = performance.now();
        gameSocket.send('gait', { roomId, mode: kind });
      }}
    >
      <span className="gait-btn-fill" style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }} aria-hidden />
      <span className="gait-btn-label">{GAIT_NAMES[kind]}</span>
      <span className="gait-btn-time">{active ? `${(activeLeft / 1000).toFixed(1)}초 남음` : cooling ? `${Math.ceil(coolLeft / 1000)}초 뒤` : `${Math.round(gait.durationMs / 1000)}초 동안`}</span>
    </button>
  );
}

function MovementControls({
  roomId,
  gait,
  mode,
  onModeChange,
  inputRef,
  meRef,
  children,
}: {
  roomId?: string;
  gait: GaitView;
  mode: ControlMode;
  onModeChange: (mode: ControlMode) => void;
  inputRef: { current: InputState };
  meRef: { current: Vec2 | null };
  children?: ReactNode;
}) {
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [sens, setSens] = useState<number>(loadSens);
  const sensRef = useRef(sens);
  sensRef.current = sens;
  const [dock, setDock] = useState<DockPlace>(loadDock);
  const [drag, setDrag] = useState<{ dx: number; dy: number; target: DockPlace } | null>(null);
  const dragRef = useRef<{ pointerId: number; x0: number; y0: number; moved: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => performance.now());

  useMoveLoop(roomId, inputRef, modeRef, meRef, sensRef);

  // 버튼의 남은 시간 숫자를 갱신한다 (켜져 있거나 쿨타임일 때만 돈다).
  const busyUntil = Math.max(gait.activeUntil, gait.readyAt.run, gait.readyAt.crawl);
  useEffect(() => {
    setNow(performance.now());
    if (busyUntil <= performance.now()) return;
    const id = setInterval(() => {
      const t = performance.now();
      setNow(t);
      if (t > busyUntil + 150) clearInterval(id);
    }, 100);
    return () => clearInterval(id);
  }, [busyUntil]);

  function place(next: DockPlace) {
    setDock(next);
    saveDock(next);
  }

  // 손가락 위치로 놓을 자리를 고른다: 화면을 가로로 3등분, 세로는 화면 가운데보다 위/아래.
  function targetAt(clientX: number, clientY: number): DockPlace {
    const w = window.innerWidth;
    const side: DockSide = clientX < w / 3 ? 'left' : clientX > (w * 2) / 3 ? 'right' : 'center';
    const row: DockRow = clientY < window.innerHeight * 0.5 ? 'top' : 'bottom';
    return { side, row };
  }

  function endDrag(e: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDrag(null);
    if (cancelled) return;
    if (d.moved) place(targetAt(e.clientX, e.clientY));
    // 끌지 않고 누르기만 하면 다음 자리로 (왼쪽 → 가운데 → 오른쪽)
    else place({ side: DOCK_SIDES[(DOCK_SIDES.indexOf(dock.side) + 1) % DOCK_SIDES.length], row: dock.row });
  }

  const walking = !(gait.mode && now < gait.activeUntil);
  const isDefault = dock.side === DEFAULT_DOCK.side && dock.row === DEFAULT_DOCK.row;

  return (
    <div ref={rootRef} className={`movement-controls dock-${dock.side} dock-row-${dock.row} ${drag ? 'dragging' : ''}`} data-dock={`${dock.side}-${dock.row}`}>
      <ControlModeSelector mode={mode} onChange={onModeChange} className="control-mode-dock" />
      <div className="joy-slot" style={drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined}>
        {usesJoystick(mode) && (
          <div className="joy-tools">
            <button
              type="button"
              className="joy-grip"
              aria-label={`조이스틱 자리 옮기기 (지금: ${DOCK_LABELS[dock.side]} ${dock.row === 'top' ? '위' : '아래'})`}
              onPointerDown={(e) => {
                e.preventDefault();
                if (dragRef.current) return;
                dragRef.current = { pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false };
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  /* best-effort */
                }
              }}
              onPointerMove={(e) => {
                const d = dragRef.current;
                if (!d || d.pointerId !== e.pointerId) return;
                e.preventDefault();
                const dx = e.clientX - d.x0;
                const dy = e.clientY - d.y0;
                if (!d.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
                d.moved = true;
                setDrag({ dx, dy, target: targetAt(e.clientX, e.clientY) });
              }}
              onPointerUp={(e) => endDrag(e, false)}
              onPointerCancel={(e) => endDrag(e, true)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span className="joy-grip-dots" aria-hidden />
              옮기기
            </button>
            <button type="button" className="joy-reset" disabled={isDefault} onClick={() => place(DEFAULT_DOCK)}>
              초기화
            </button>
          </div>
        )}
        {usesJoystick(mode) && (
          <Joystick
            onChange={(dir) => {
              const input = inputRef.current;
              const wasOn = Math.hypot(input.joy.x, input.joy.z) > 0.05;
              input.joy = dir;
              if (!wasOn && Math.hypot(dir.x, dir.z) > 0.05) input.joyAt = performance.now();
            }}
          />
        )}
        <div className="joy-sens" role="group" aria-label="이동 속도 배율">
          <span className="joy-sens-label">속도</span>
          {SENS_OPTIONS.map((v) => (
            <button
              key={v}
              type="button"
              className={'joy-sens-btn' + (v === sens ? ' on' : '')}
              aria-pressed={v === sens}
              onClick={() => {
                setSens(v);
                saveSens(v);
              }}
            >
              {v.toFixed(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="ox-slot">{children}</div>
      <div className="action-slot">
        <div className="action-buttons">
          <button
            type="button"
            className="action-btn jump-btn"
            onPointerDown={(e) => {
              e.preventDefault();
              gameSocket.send('jump', { roomId });
            }}
          >
            점프
          </button>
          <GaitButton kind="run" gait={gait} now={now} roomId={roomId} />
          <GaitButton kind="crawl" gait={gait} now={now} roomId={roomId} />
        </div>
        <p className={`gait-status ${walking ? '' : gait.mode ?? ''}`}>
          지금: <b>{walking ? '걷기' : GAIT_NAMES[gait.mode as Gait]}</b>
        </p>
      </div>
      {drag && (
        <div className="dock-drop-hint" role="status">
          놓으면 <b>{DOCK_LABELS[drag.target.side]} {drag.target.row === 'top' ? '위' : '아래'}</b>로 옮겨요
        </div>
      )}
    </div>
  );
}

export function PlayerRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const joinState = (location.state as { pinPrefill?: string; roomTitle?: string } | null) ?? null;
  const deviceId = useMemo(() => getDeviceId(), []);

  const initialProfile = useMemo(() => loadSavedProfile(), []);
  const initialSession = useMemo(() => loadActiveSession(roomId), [roomId]);
  const hasQrPin = /^\d{4}$/.test(joinState?.pinPrefill ?? '');

  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [positions, setPositions] = useState<Record<string, PlayerPosition>>({});
  const [joined, setJoined] = useState(false);
  const [autoRejoining, setAutoRejoining] = useState(() => Boolean(initialSession));
  const [nickname, setNickname] = useState(() => initialSession?.nickname || initialProfile.nickname || '');
  const [pin, setPin] = useState(() => (hasQrPin ? joinState!.pinPrefill! : initialSession?.pin || ''));
  const [pinEditing, setPinEditing] = useState(() => !hasQrPin);
  const [shopOpen, setShopOpen] = useState<ShopTab | null>(null);
  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig>(() =>
    initialSession ? decodeAvatar(initialSession.avatar) : initialProfile.avatarConfig,
  );
  const avatar = useMemo(() => encodeAvatar(avatarConfig), [avatarConfig]);
  const [error, setError] = useState<string | null>(null);
  const [kickedMessage, setKickedMessage] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [reconnectToast, setReconnectToast] = useState(false);
  const [pickedSide, setPickedSide] = useState<'O' | 'X' | null>(null);
  const now = useQuestionClock(room);
  const [attendance, setAttendance] = useState<AttendanceResult | null>(null);
  const [gait, setGait] = useState<GaitView>(INITIAL_GAIT);
  const webglAvailable = useMemo(() => isWebGLAvailable(), []);
  // 조작 방식 (이 기기에만 저장). 대기 화면과 게임 중 조작판 어디서 바꿔도 같은 값이다.
  const [controlMode, setControlModeState] = useState<ControlMode>(loadControlMode);
  const inputRef = useRef<InputState>(newInputState());
  const meRef = useRef<Vec2 | null>(null);
  meRef.current = positions[deviceId] ? { x: positions[deviceId].x, z: positions[deviceId].z } : null;

  const joinedRef = useRef(joined);
  joinedRef.current = joined;
  const autoRejoiningRef = useRef(autoRejoining);
  autoRejoiningRef.current = autoRejoining;
  const kickedRef = useRef(Boolean(kickedMessage));
  kickedRef.current = Boolean(kickedMessage);
  const sessionRef = useRef({ nickname, avatar, pin });
  sessionRef.current = { nickname: nickname.trim() || '친구', avatar, pin };
  const pendingReconnectToastRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const lastVibratedRevealRef = useRef<string | null>(null);

  // 다음 주일에도 닉네임과 아바타를 바로 이어서 쓸 수 있도록 로컬에 기억한다.
  useEffect(() => {
    saveProfile({ nickname, avatarConfig });
  }, [nickname, avatarConfig]);

  // 단계가 바뀌면 남아 있던 이동 입력을 비운다.
  useEffect(() => {
    inputRef.current.joy = { x: 0, z: 0 };
    inputRef.current.map = null;
  }, [room?.status]);

  function changeControlMode(next: ControlMode) {
    // 방식을 바꾸면 손에 닿아 있던 입력은 모두 놓은 것으로 본다 (움직임이 남지 않게).
    inputRef.current.joy = { x: 0, z: 0 };
    inputRef.current.map = null;
    setControlModeState(next);
    saveControlMode(next);
  }
  function setMapTarget(target: Vec2 | null) {
    const input = inputRef.current;
    if (target && !input.map) input.mapAt = performance.now();
    input.map = target;
  }

  useEffect(() => {
    gameSocket.connect();
    const offJoined = gameSocket.on('joined', (msg) => {
      const nextRoom = msg.room as RoomSnapshot;
      const myInfo = nextRoom.players.find((p) => p.id === deviceId);
      const resolvedNick = myInfo?.nickname || sessionRef.current.nickname;
      const resolvedAvatar = myInfo?.avatar || sessionRef.current.avatar;

      setJoined(true);
      setAutoRejoining(false);
      setReconnecting(false);
      setKickedMessage(null);
      setError(null);
      setRoom(nextRoom);
      if (myInfo?.nickname) setNickname(myInfo.nickname);
      if (roomId) {
        saveActiveSession({
          roomId,
          nickname: resolvedNick,
          avatar: resolvedAvatar,
          pin: sessionRef.current.pin,
        });
      }
      if (pendingReconnectToastRef.current) {
        pendingReconnectToastRef.current = false;
        setReconnectToast(true);
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => {
          toastTimerRef.current = null;
          setReconnectToast(false);
        }, 2400);
      }
      if (msg.attendance) setAttendance(msg.attendance);
      // 새로고침·재접속 뒤에도 남은 쿨타임을 이어서 보여 준다.
      gameSocket.send('gait', { roomId, mode: 'status' });
    });
    const offGait = gameSocket.on('gait', (msg: GaitStatus) => {
      if (msg.roomId === roomId) setGait(gaitFromServer(msg));
    });
    const offState = gameSocket.on('roomState', (msg) => {
      if (msg.room.id === roomId) setRoom(msg.room);
    });
    const offKicked = gameSocket.on('kicked', (msg) => {
      if (msg.roomId && msg.roomId !== roomId) return;
      clearActiveSession();
      pendingReconnectToastRef.current = false;
      setJoined(false);
      setAutoRejoining(false);
      setReconnecting(false);
      setKickedMessage(typeof msg.message === 'string' && msg.message.trim() ? msg.message : '선생님이 방에서 내보냈어요.');
    });
    const offSocketClose = gameSocket.on('socketClose', () => {
      if (joinedRef.current && !kickedRef.current) setReconnecting(true);
    });
    const offSocketOpen = gameSocket.on('socketOpen', () => {
      setReconnecting(false);
    });
    const offReconnect = gameSocket.onReconnect(() => {
      if (!joinedRef.current || kickedRef.current || !roomId) return;
      pendingReconnectToastRef.current = true;
      gameSocket.send('joinRoom', {
        roomId,
        deviceId,
        nickname: sessionRef.current.nickname,
        avatar: sessionRef.current.avatar,
        pin: sessionRef.current.pin,
      });
    });
    const offError = gameSocket.on('error', (msg) => {
      if (autoRejoiningRef.current) {
        clearActiveSession();
        setAutoRejoining(false);
      }
      setError(msg.message);
    });
    const offPositions = gameSocket.on('positions', (msg) => {
      if (msg.roomId !== roomId) return;
      const next: Record<string, PlayerPosition> = {};
      for (const p of msg.players as PlayerPosition[]) next[p.id] = p;
      setPositions(next);
    });

    // 같은 방에서 새로고침한 경우 저장된 세션으로 바로 자동 재입장을 시도한다 (서버가 deviceId로 PIN 없이 복구).
    const saved = loadActiveSession(roomId);
    if (saved && roomId) {
      setAutoRejoining(true);
      gameSocket.send('joinRoom', {
        roomId,
        deviceId,
        nickname: saved.nickname,
        avatar: saved.avatar,
        pin: saved.pin,
      });
    }

    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      offGait();
      offPositions();
      offJoined();
      offState();
      offKicked();
      offSocketClose();
      offSocketOpen();
      offReconnect();
      offError();
    };
  }, [roomId, deviceId]);

  const me = room ? room.players.find((p) => p.id === deviceId) : undefined;

  // 서버의 선택 상태 및 새 문제 전환과 버튼 하이라이트를 동기화한다.
  useEffect(() => {
    if (room?.status !== 'question') {
      setPickedSide(null);
      return;
    }
    setPickedSide(me?.side ?? null);
  }, [me?.side, room?.question?.index, room?.status]);

  // 정답 공개 때 맞히면 짧은 진동 피드백 (지원 기기에서만, 문제당 1회).
  useEffect(() => {
    if (room?.status !== 'reveal' || !room.lastResult || !me) return;
    const key = `${room.id}:${room.question?.index ?? -1}:${room.lastResult.questionText}`;
    if (lastVibratedRevealRef.current === key) return;
    lastVibratedRevealRef.current = key;
    if (room.lastResult.correctPlayerIds.includes(me.id)) {
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(40);
        }
      } catch {
        /* ignore vibration errors */
      }
    }
  }, [room?.status, room?.id, room?.question?.index, room?.lastResult, me]);

  function join() {
    const trimmed = nickname.trim();
    if (!trimmed) return;
    if (!/^\d{4}$/.test(pin)) {
      setError('선생님이 알려 준 방 PIN 숫자 4자리를 입력해 주세요.');
      return;
    }
    setError(null);
    saveProfile({ nickname: trimmed, avatarConfig });
    gameSocket.send('joinRoom', { roomId, deviceId, nickname: trimmed, avatar, pin });
  }

  function answer(choice: 'O' | 'X') {
    if (room?.status !== 'question' || room.question?.paused) return;
    setPickedSide(choice);
    gameSocket.send('answer', { roomId, choice });
  }

  function leaveRoom() {
    clearActiveSession();
    navigate('/');
  }

  if (kickedMessage) {
    return (
      <div className="screen">
        <div className="screen-narrow stack">
          <div className="card stack kicked-card">
            <div className="kicked-icon" aria-hidden="true">🚪</div>
            <h1 className="title">선생님이 방에서 내보냈어요</h1>
            <p className="subtitle">{kickedMessage}</p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>
              홈으로 돌아가기
            </button>
          </div>
          <LegalFooter />
        </div>
      </div>
    );
  }

  if (!joined || !room) {
    const showVerifiedPin = !pinEditing && /^\d{4}$/.test(pin) && joinState?.pinPrefill === pin;
    return (
      <div className="screen">
        <div className="screen-narrow stack">
          <h1 className="title">닉네임과 아바타를 골라주세요</h1>
          <p className="subtitle">{joinState?.roomTitle ? `「${joinState.roomTitle}」 방이에요` : '실명이나 전화번호는 필요 없어요'}</p>

          {autoRejoining && (
            <div className="rejoin-status-card" role="status">
              방에 다시 연결하는 중이에요…
            </div>
          )}

          {showVerifiedPin ? (
            <div className="pin-verified-badge">
              <span className="pin-verified-text">방 PIN {pin} ✓</span>
              <button type="button" className="pin-edit-btn" onClick={() => setPinEditing(true)}>
                바꾸기
              </button>
            </div>
          ) : (
            <div className="pin-entry card">
              <p className="picker-label">방 PIN (학생용, 숫자 4자리)</p>
              <input
                className="input pin-input"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0000"
                maxLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
              <p className="fine-print">
                {/^\d{4}$/.test(pin) && joinState?.pinPrefill === pin
                  ? 'QR에서 방 PIN을 미리 채웠어요. 맞는지 확인하고 입장해요.'
                  : '선생님 화면에 크게 나와 있어요.'}
              </p>
            </div>
          )}

          {error && <p className="form-error join-error">{error}</p>}

          <input
            className="input"
            placeholder="닉네임 (예: 꼬마사자)"
            maxLength={12}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />

          <div className="avatar-builder card">
            <div className="avatar-builder-head">
              <p className="picker-label">내 블록 아바타</p>
              <button
                type="button"
                className="avatar-random-btn"
                onClick={() => setAvatarConfig((c) => randomAvatarConfig(c))}
              >
                🎲 랜덤 꾸미기
              </button>
            </div>
            <div className="avatar-preview">
              {webglAvailable ? (
                <div className="avatar-preview-3d">
                  <Suspense fallback={<AvatarIcon avatarId={avatar} size={72} />}>
                    <AvatarPreview3D avatarId={avatar} />
                  </Suspense>
                </div>
              ) : (
                <AvatarIcon avatarId={avatar} size={72} />
              )}
            </div>

            <p className="picker-label">피부색</p>
            <div className="swatch-row">
              {SKIN_TONES.map((color, i) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`피부색 ${i + 1}`}
                  className={`swatch ${avatarConfig.skin === i ? 'selected' : ''}`}
                  style={{ background: color }}
                  onClick={() => setAvatarConfig((c) => ({ ...c, skin: i }))}
                />
              ))}
            </div>

            <p className="picker-label">옷 색깔</p>
            <div className="swatch-row">
              {BODY_COLORS.map((color, i) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`옷 색깔 ${i + 1}`}
                  className={`swatch ${avatarConfig.body === i ? 'selected' : ''}`}
                  style={{ background: color }}
                  onClick={() => setAvatarConfig((c) => ({ ...c, body: i }))}
                />
              ))}
            </div>

            <p className="picker-label">모자</p>
            <div className="hat-row">
              {HATS.map((h, i) => (
                <button
                  key={h.id}
                  type="button"
                  className={`hat-pick ${avatarConfig.hat === i ? 'selected' : ''}`}
                  onClick={() => setAvatarConfig((c) => ({ ...c, hat: i }))}
                >
                  <AvatarIcon avatarId={encodeAvatar({ ...avatarConfig, hat: i })} size={36} />
                  <span>{h.label}</span>
                </button>
              ))}
            </div>
          </div>

          <p className="fine-print join-privacy-note">
            입장하면 <b>닉네임(최대 12자)</b>, <b>블록 아바타</b>, <b>기기 식별값</b>(출석·상점 아이템 확인용, 문제 신고 때는 변환한 값만)만 써요. 실명·전화번호·이메일·생일은 받지 않아요. 닉네임에 실명을 쓰지 마세요. 문제를 신고하면 사유와 짧은 메모만 남고, 닉네임은 남기지 않아요.{' '}
            <Link to="/privacy" target="_blank" rel="noopener noreferrer" className="join-privacy-link">
              개인정보처리방침
            </Link>
          </p>
          <button className="btn btn-primary" onClick={join} disabled={!nickname.trim() || pin.length !== 4}>
            입장하기
          </button>
          <LegalFooter newTab />
        </div>
      </div>
    );
  }

  const playing = room.status === 'question' && !!room.question;
  const paused = !!room.question?.paused;
  const canPick = playing && !paused;
  const selectedSide = playing ? (pickedSide ?? me?.side ?? null) : null;
  const answered = !!selectedSide && playing;
  const myStreak = me?.streak ?? 0;

  return (
    <div className={`screen ${playing ? 'play-screen' : ''}`}>
      {reconnectToast && (
        <div className="reconnect-toast" role="status" aria-live="polite">
          다시 연결됐어요 ✓
        </div>
      )}
      <div className="screen-narrow stack">
        <h1 className="title">{room.title}</h1>
        {reconnecting && (
          <span className="reconnecting-pill" role="status">
            다시 연결하는 중…
          </span>
        )}

        {(() => {
          const myTeam = room.team?.enabled ? room.team.teams.find((t) => t.id === me?.teamId) : undefined;
          if (!myTeam && !attendance) return null;
          return (
            <div className="player-chips">
              {myTeam && (
                <span className="team-chip" style={{ background: myTeam.color }}>
                  우리 팀: {myTeam.name}
                  {(room.status === 'question' || room.status === 'reveal') && ` · 합계 ${myTeam.total}점 · 평균 ${myTeam.average}점`}
                </span>
              )}
              {attendance && (
                <span className="team-chip attend-chip">
                  출석 완료{attendance.streak >= 2 ? ` · ${attendance.streak}주 연속!` : ''}
                  {attendance.streakBonus > 0 ? ` +${attendance.streakBonus} 달란트` : ''}
                </span>
              )}
              {attendance?.ark && <ArkChip ark={attendance.ark} onOpen={me?.recorded ? () => setShopOpen('ark') : undefined} />}
            </div>
          );
        })()}

        {room.status === 'lobby' && (
          <div className="card stack">
            {room.welcomeMessage && <p className="lobby-welcome-msg">{room.welcomeMessage}</p>}
            <div className="lobby-header-row">
              {me && (
                <div className="lobby-me-inline">
                  <AvatarIcon avatarId={me.avatar} cosmetics={me.cosmetics} size={40} />
                  <span>{me.nickname}</span>
                </div>
              )}
              <span className="lobby-count-pill">참여 인원 {room.players.length}명</span>
            </div>
            <p className="subtitle" style={{ marginBottom: 0 }}>
              선생님이 퀴즈를 시작하면 바로 시작해요! 기다리는 동안 움직여 보세요.
            </p>
            <LobbyPlayground
              roomId={roomId}
              room={room}
              positions={positions}
              deviceId={deviceId}
              mode={controlMode}
              inputRef={inputRef}
              meRef={meRef}
              onDragTarget={setMapTarget}
            />
            <QuickEmoteBar roomId={roomId} />
            <div className="control-mode-lobby">
              <p className="picker-label">조작 방식을 골라요</p>
              <ControlModeSelector mode={controlMode} onChange={changeControlMode} />
              <p className="play-hint">{CONTROL_MODE_DESC[controlMode]}</p>
            </div>
          </div>
        )}

        {room.status === 'question' && room.question && (
          <>
            <div className="card play-question">
              <div className="play-question-badges">
                <span className="badge">
                  문제 {room.question.index + 1} / {room.question.total}
                </span>
                {room.question.category && (
                  <span className={`badge badge-category ${CATEGORY_CLASS[room.question.category]}`}>
                    {CATEGORY_LABELS[room.question.category]}
                  </span>
                )}
                {room.question.isCustom && <span className="badge badge-custom-q">우리 교회 문제</span>}
                {room.question.isFinalDouble && (
                  <span className="badge badge-final-double">🔥 마지막 문제 2배 찬스!</span>
                )}
                {myStreak >= 2 && (
                  <span className="badge badge-streak">🔥 {myStreak}연속 정답 중!</span>
                )}
                {room.question.paused && (
                  <span className="badge badge-paused">잠깐 멈춤 · {Math.ceil(questionLeftMs(room, now) / 1000)}초 남음</span>
                )}
              </div>
              <p className="question-text">{room.question.text}</p>
              <QuestionTimerBar room={room} />
            </div>

            <PlayerMap
              className="player-map-fill"
              bounds={room.bounds}
              zones={room.zones}
              players={room.players}
              positions={positions}
              meId={deviceId}
              onPickZone={canPick ? answer : undefined}
              dragEnabled={usesMapDrag(controlMode)}
              onDragTarget={setMapTarget}
            />

            <p className="play-hint">{(answered ? PLAY_HINT_ANSWERED : PLAY_HINT)[controlMode]}</p>
            <p className="play-hint play-rule">정답 공개 때 서 있는 O/X 자리로 채점해요. 끝까지 바꿀 수 있어요!</p>

            <MovementControls roomId={roomId} gait={gait} mode={controlMode} onModeChange={changeControlMode} inputRef={inputRef} meRef={meRef}>
              <div className="ox-buttons">
                <button
                  type="button"
                  className={`ox-button o ${selectedSide === 'O' ? 'ox-selected' : ''}`}
                  disabled={!canPick}
                  aria-pressed={selectedSide === 'O'}
                  onClick={() => answer('O')}
                >
                  <span>O</span>
                  {selectedSide === 'O' && <span className="ox-selected-tag">선택 중</span>}
                </button>
                <button
                  type="button"
                  className={`ox-button x ${selectedSide === 'X' ? 'ox-selected' : ''}`}
                  disabled={!canPick}
                  aria-pressed={selectedSide === 'X'}
                  onClick={() => answer('X')}
                >
                  <span>X</span>
                  {selectedSide === 'X' && <span className="ox-selected-tag">선택 중</span>}
                </button>
              </div>
            </MovementControls>

            <QuickEmoteBar roomId={roomId} compact />
          </>
        )}

        {room.status === 'reveal' && room.lastResult && (() => {
          const isCorrect = !!me && room.lastResult.correctPlayerIds.includes(me.id);
          const pts = room.lastResult.pointsAwarded ?? (room.lastResult.isFinalDouble ? 2 : 1);
          const revealStreak = me?.streak ?? 0;
          return (
            <div className="card stack">
              <p className="question-text">{room.lastResult.questionText}</p>
              <div className="play-question-badges">
                {room.lastResult.category && (
                  <span className={`badge badge-category ${CATEGORY_CLASS[room.lastResult.category]}`}>
                    {CATEGORY_LABELS[room.lastResult.category]}
                  </span>
                )}
                {room.lastResult.isFinalDouble && (
                  <span className="badge badge-final-double">🔥 2배 역전 문제</span>
                )}
              </div>
              <div className="reveal-banner">정답은 {room.lastResult.correctAnswer} 예요!</div>
              <PlayerMap
                bounds={room.bounds}
                zones={room.zones}
                players={room.players}
                positions={positions}
                meId={deviceId}
                correctAnswer={room.lastResult.correctAnswer}
                correctPlayerIds={room.lastResult.correctPlayerIds}
              />
              {room.lastResult.explanation && <p className="explanation-text">{room.lastResult.explanation}</p>}
              {me && (
                <div className={`reveal-feedback-card ${isCorrect ? 'is-correct' : 'is-wrong'}`}>
                  <div className="reveal-feedback-row">
                    <p className={isCorrect ? 'result-correct' : 'result-wrong'}>
                      {isCorrect ? '정답이에요! 최고예요! 🎉' : '아쉬워요! 다음 문제에서 역전해요 💪'}
                    </p>
                    {isCorrect && (
                      <span className={`reveal-points-pill ${room.lastResult.isFinalDouble ? 'double' : ''}`}>
                        +{pts}점!
                      </span>
                    )}
                  </div>
                  {isCorrect && revealStreak >= 2 && (
                    <span className="reveal-streak-banner">🔥 {revealStreak}연속 정답! 멋져요!</span>
                  )}
                </div>
              )}
              <p className="reveal-score-line">내 현재 점수: {me?.score ?? 0}점</p>
              <QuickEmoteBar roomId={roomId} />
              <p className="subtitle" style={{ marginBottom: 0 }}>선생님이 다음 문제를 준비하고 있어요.</p>
              {room.question && room.question.text && (
                <QuestionReportButton
                  roomId={room.id}
                  questionIndex={room.question.index}
                  questionText={room.question.text}
                  variant="student"
                />
              )}
            </div>
          );
        })()}

        {room.status === 'finished' && (() => {
          const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);
          const totalPlayers = sortedPlayers.length;
          const myScore = me?.score ?? 0;
          const myRank = me ? sortedPlayers.filter((p) => p.score > me.score).length + 1 : totalPlayers;
          const totalQuestions = room.finalResult?.totalQuestions ?? room.question?.total ?? 0;
          const correctCount =
            typeof me?.correctCount === 'number'
              ? me.correctCount
              : Math.min(myScore, totalQuestions);
          const accuracyPct = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
          const bestStreak = Math.max(me?.bestStreak ?? 0, me?.streak ?? 0);
          const isMvp =
            !!me &&
            (Boolean(room.finalResult?.mvpIds?.includes(me.id)) ||
              (myRank === 1 && myScore > 0));
          const isPerfect = totalQuestions > 0 && correctCount >= totalQuestions;
          const personalBadge = isMvp
            ? '🏆 오늘의 MVP'
            : isPerfect
              ? '🌟 만점 천재'
              : bestStreak >= 3
                ? '🔥 불꽃 연속왕'
                : myRank <= 3 && totalPlayers >= 3 && myScore > 0
                  ? '⭐ TOP 3 퀴즈 스타'
                  : '🙌 성실 탐험가';
          const myAward = room.finalResult?.awards.find((a) => a.id === me?.id);

          return (
            <div className="card stack">
              <h2 className="title">퀴즈 종료!</h2>

              {me && (
                <div className="summary-hero-card">
                  <div className="summary-hero-top">
                    <h3 className="summary-heading">오늘의 내 기록</h3>
                    <span className="summary-title-badge">{personalBadge}</span>
                  </div>

                  <div className="summary-avatar-row">
                    <AvatarIcon avatarId={me.avatar} cosmetics={me.cosmetics} size={56} />
                    <div className="summary-identity">
                      <span className="summary-nickname">{me.nickname}</span>
                      <span className="summary-rank-line">
                        전체 {totalPlayers}명 중 {myRank}등
                      </span>
                    </div>
                  </div>

                  <div className="summary-stats-grid">
                    <div className="summary-stat-box">
                      <span className="summary-stat-label">최종 점수</span>
                      <span className="summary-stat-value">{myScore}점</span>
                    </div>
                    <div className="summary-stat-box">
                      <span className="summary-stat-label">정답률</span>
                      <span className="summary-stat-value">
                        {totalQuestions > 0 ? `${correctCount} / ${totalQuestions}` : `${correctCount}개`}
                      </span>
                      {totalQuestions > 0 && <span className="summary-stat-sub">{accuracyPct}%</span>}
                    </div>
                    <div className="summary-stat-box">
                      <span className="summary-stat-label">최고 연속</span>
                      <span className="summary-stat-value">최고 {bestStreak}연속</span>
                    </div>
                    <div className="summary-stat-box">
                      <span className="summary-stat-label">받은 달란트</span>
                      <span className="summary-stat-value">
                        {myAward ? `+${myAward.delta}` : '참여 완료!'}
                      </span>
                    </div>
                  </div>

                  {myAward && (
                    <p className="player-award" style={{ margin: 0 }}>
                      달란트 +{myAward.delta}{' '}
                      <small>
                        (
                        {myAward.parts
                          .filter((x) => x.delta > 0)
                          .map((x) => `${x.reason} +${x.delta}`)
                          .join(', ') || '지급 없음'}
                        )
                      </small>
                      {myAward.capped && (
                        <span className="cap-note">
                          이번 주 상한({myAward.weeklyCap}개)이라 {myAward.requested}개 중 {myAward.delta}개만 받았어요.
                        </span>
                      )}
                    </p>
                  )}

                  {me.recorded && (
                    <div className="summary-quick-actions">
                      <button type="button" className="btn shop-open-btn" onClick={() => setShopOpen('shop')}>
                        <span className="talent-coin" aria-hidden /> 상점 열기
                      </button>
                      <button type="button" className="btn shop-open-btn" onClick={() => setShopOpen('ark')}>
                        방주 도감 보기
                      </button>
                    </div>
                  )}
                </div>
              )}

              {room.finalResult?.team &&
                me?.teamId &&
                (() => {
                  const fr = room.finalResult!.team!;
                  const mine = fr.teams.find((t) => t.id === me.teamId);
                  if (!mine) return null;
                  const won = fr.winnerTeamIds.includes(mine.id);
                  return (
                    <p className="player-team-result" style={{ borderColor: mine.color }}>
                      <span className="team-dot" style={{ background: mine.color }} />
                      {mine.name} {won ? (fr.tie ? '무승부!' : '승리!') : '아쉽지만 잘했어요!'}
                      <small className="player-team-score">
                        합계 {mine.total}점 · 평균 {mine.average}점 · {mine.size}명
                      </small>
                    </p>
                  );
                })()}

              <QuickEmoteBar roomId={roomId} />

              <div className="stack">
                {sortedPlayers.map((p, i) => (
                  <div key={p.id} className={`scoreboard-row ${p.id === deviceId ? 'is-me' : ''}`}>
                    <span>
                      {i + 1}. {p.nickname}{p.id === deviceId ? ' (나)' : ''}
                    </span>
                    <span>{p.score}점</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {me?.recorded && room.status === 'lobby' && (
          <div className="shop-open-row">
            <button className="btn shop-open-btn" onClick={() => setShopOpen('shop')}>
              <span className="talent-coin" aria-hidden /> 달란트 상점
            </button>
            <button className="btn shop-open-btn" onClick={() => setShopOpen('ark')}>
              방주 도감 · 내 기록
            </button>
          </div>
        )}

        <button className="link-btn" onClick={leaveRoom}>
          나가기
        </button>
      </div>
      {shopOpen && me && roomId && <ShopPanel roomId={roomId} avatarId={me.avatar} initialTab={shopOpen} onClose={() => setShopOpen(null)} />}
    </div>
  );
}

type AttendanceResult = {
  streak: number;
  streakBonus: number;
  ark?: {
    hatched: string[];
    eggProgress: number;
    weeksPerEgg: number;
    weeksToHatch: number;
    next: string | null;
    complete: boolean;
    collectedCount: number;
  };
};

// 출석하면 보이는 방주 알 소식: 부화했으면 새 동물, 아니면 알이 몇 주 남았는지
function ArkChip({ ark, onOpen }: { ark: NonNullable<AttendanceResult['ark']>; onOpen?: () => void }) {
  const hatched = ark.hatched[ark.hatched.length - 1];
  const body = hatched ? (
    <>
      <ArkAnimalIcon species={hatched} size={22} />
      <span>알이 부화했어요! {speciesName(hatched)} 한 쌍이 방주에 탔어요</span>
    </>
  ) : ark.complete ? (
    <span>방주 도감을 다 채웠어요!</span>
  ) : (
    <>
      <ArkEggIcon progress={ark.eggProgress} per={ark.weeksPerEgg} size={22} />
      <span>
        방주 알 {ark.eggProgress}/{ark.weeksPerEgg} · {ark.weeksToHatch}주 더 오면 부화
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" className={`team-chip ark-chip ${hatched ? 'hatched' : ''}`} onClick={onOpen}>
      {body}
    </button>
  ) : (
    <span className={`team-chip ark-chip ${hatched ? 'hatched' : ''}`}>{body}</span>
  );
}
