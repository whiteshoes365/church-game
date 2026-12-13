// 구름 안개(이변 라운드)에서 무대 위를 떠다니는 불투명 구름 덩어리의 자리 계산.
// 3D 구름(SurpriseFloor)과 이름표 가림 판정(VoxelCharacter)이 같은 계산을 함께 쓴다.
// 구름은 불투명해서 구름 아래 캐릭터는 3D 깊이 검사로 가려지지만, 이름표는 HTML 겹침이라
// 구름 위에 떠 버리므로 여기서 "카메라에서 이름표로 가는 시선이 구름을 지나는지" 를 따로 계산한다.

export interface FogCluster {
  x: number; // 처음 자리
  z: number;
  vx: number; // 초당 이동 (오른쪽 +, 왼쪽 -)
  vz: number;
  sx: number; // 덩어리 반너비(x)
  sz: number; // 덩어리 반깊이(z)
  y: number; // 덩어리 가운데 높이
  ry: number; // 덩어리 높이 반지름 (가림 판정용)
  ph: number;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 덩어리가 이 범위 안에서 돌고 돈다 (무대보다 조금 넓게 잡아 가장자리에서 자연스럽게 드나든다)
export const FOG_WRAP = { xMin: -12.5, xMax: 12.5, zMin: -2.4, zMax: 12.6 };
const WRAP_W = FOG_WRAP.xMax - FOG_WRAP.xMin;
const WRAP_D = FOG_WRAP.zMax - FOG_WRAP.zMin;

// 무대 바닥: x -8.5..8.5, z -1.5..9.5. 덩어리 9개가 듬성듬성 덮는다 (바닥의 약 절반).
export const FOG_CLUSTERS: FogCluster[] = (() => {
  const r = rng(5150);
  const cols = [-6.2, 0, 6.2];
  const rows = [0.9, 4.2, 7.6];
  const list: FogCluster[] = [];
  rows.forEach((z, j) => {
    cols.forEach((x, i) => {
      const dir = (i + j) % 2 === 0 ? 1 : -1;
      list.push({
        x: x + (r() - 0.5) * 1.6,
        z: z + (r() - 0.5) * 1.0,
        vx: dir * (0.6 + r() * 0.25) * 1.5,
        vz: dir * 0.08 * (r() > 0.5 ? 1 : -1) * 1.5,
        sx: 2.7 + r() * 0.4,
        sz: 2.3 + r() * 0.3,
        y: 2.2 + r() * 0.25,
        ry: 1.3,
        ph: r() * 6.28,
      });
    });
  });
  return list;
})();

function wrap(v: number, min: number, span: number) {
  return ((((v - min) % span) + span) % span) + min;
}

/** t초일 때 덩어리의 가운데 자리 (위아래 일렁임 포함). */
export function fogClusterAt(c: FogCluster, t: number): { x: number; y: number; z: number } {
  return {
    x: wrap(c.x + c.vx * t, FOG_WRAP.xMin, WRAP_W),
    y: c.y + Math.sin(t * 0.9 + c.ph) * 0.08,
    z: wrap(c.z + c.vz * t, FOG_WRAP.zMin, WRAP_D),
  };
}

/**
 * 캐릭터 자리 (x, z) 가 어느 구름 덩어리 아래(또는 바로 뒤)면 true.
 * 덩어리 반너비·반깊이보다 조금 작게 보고, 카메라 쪽(+z, 앞)으로는 조금 더 넓게 본다.
 */
export function fogCoversXZ(x: number, z: number, t: number): boolean {
  for (const c of FOG_CLUSTERS) {
    const at = fogClusterAt(c, t);
    const dx = (x - at.x) / (c.sx * 1.1);
    const dz = z >= at.z ? (z - at.z) / (c.sz * 1.1 + 3.2) : (z - at.z) / (c.sz * 1.1);
    if (dx * dx + dz * dz <= 1) return true;
  }
  return false;
}
