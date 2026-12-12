// 학생 폰의 조작 방식 (조이스틱 / 지도 드래그 / 함께 쓰기)과 지도 드래그 계산.
// React·DOM 을 쓰지 않는 순수 계산만 담는다 (verify 가 이 파일을 직접 불러 검사한다).

export type ControlMode = 'stick' | 'drag' | 'both';

export const CONTROL_MODE_KEY = 'church-game:control-mode';
export const DEFAULT_CONTROL_MODE: ControlMode = 'both';

export const CONTROL_MODES: { id: ControlMode; label: string; short: string }[] = [
  { id: 'stick', label: '조이스틱', short: '조이스틱' },
  { id: 'drag', label: '지도 드래그', short: '지도 드래그' },
  { id: 'both', label: '함께 쓰기', short: '함께 쓰기' },
];

export function normalizeControlMode(value: unknown): ControlMode {
  return value === 'stick' || value === 'drag' || value === 'both' ? value : DEFAULT_CONTROL_MODE;
}

export function loadControlMode(): ControlMode {
  try {
    return normalizeControlMode(localStorage.getItem(CONTROL_MODE_KEY));
  } catch {
    return DEFAULT_CONTROL_MODE;
  }
}

export function saveControlMode(mode: ControlMode) {
  try {
    if (mode === DEFAULT_CONTROL_MODE) localStorage.removeItem(CONTROL_MODE_KEY);
    else localStorage.setItem(CONTROL_MODE_KEY, mode);
  } catch {
    /* 저장이 안 되면 이번 화면에서만 유지 */
  }
}

export const usesJoystick = (mode: ControlMode) => mode !== 'drag';
export const usesMapDrag = (mode: ControlMode) => mode !== 'stick';

export interface Vec2 {
  x: number;
  z: number;
}

/** 지금 손이 닿아 있는 입력. at 은 닿기 시작한 시각(ms): 나중에 닿은 쪽이 이긴다. */
export interface InputState {
  joy: Vec2;
  joyAt: number;
  map: Vec2 | null;
  mapAt: number;
}

export function newInputState(): InputState {
  return { joy: { x: 0, z: 0 }, joyAt: 0, map: null, mapAt: 0 };
}

/** 손가락이 이만큼(px) 움직이면 "탭"이 아니라 "드래그"로 본다. */
export const DRAG_START_PX = 10;

/** 따라가던 점에 이만큼(월드 단위) 가까우면 멈춘다 / 이만큼 멀면 최고 속도. */
export const STEER_STOP_DIST = 0.2;
export const STEER_FULL_DIST = 1.0;

export function isDragMove(dxPx: number, dyPx: number): boolean {
  return Math.hypot(dxPx, dyPx) >= DRAG_START_PX;
}

/** 지도 위 화면 좌표(px) → 월드 좌표 (x: 왼쪽→오른쪽, z: 위→아래). 지도 밖은 가장자리로 자른다. */
export function mapPointToWorld(
  rect: { left: number; top: number; width: number; height: number },
  bounds: { xmin: number; xmax: number; zmin: number; zmax: number },
  clientX: number,
  clientY: number,
): Vec2 {
  const fx = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0.5;
  const fz = rect.height > 0 ? Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) : 0.5;
  return { x: bounds.xmin + fx * (bounds.xmax - bounds.xmin), z: bounds.zmin + fz * (bounds.zmax - bounds.zmin) };
}

/** 내 자리에서 손가락 자리로 향하는 방향(크기 0~1). 가까우면 0 = 멈춤. */
export function steerDir(pos: Vec2 | null | undefined, target: Vec2 | null | undefined): Vec2 {
  if (!pos || !target) return { x: 0, z: 0 };
  const dx = target.x - pos.x;
  const dz = target.z - pos.z;
  const dist = Math.hypot(dx, dz);
  if (dist < STEER_STOP_DIST) return { x: 0, z: 0 };
  const mag = Math.min(1, dist / STEER_FULL_DIST);
  return { x: (dx / dist) * mag, z: (dz / dist) * mag };
}

/** 이번에 서버로 보낼 방향. 조작 방식이 허용한 입력 중 가장 최근에 닿은 쪽이 이긴다. */
export function chooseDir(input: InputState, mode: ControlMode, pos: Vec2 | null | undefined): Vec2 {
  const joyOn = usesJoystick(mode) && Math.hypot(input.joy.x, input.joy.z) > 0.05;
  const mapOn = usesMapDrag(mode) && input.map !== null;
  if (joyOn && (!mapOn || input.joyAt >= input.mapAt)) return input.joy;
  if (mapOn) return steerDir(pos, input.map);
  return { x: 0, z: 0 };
}
