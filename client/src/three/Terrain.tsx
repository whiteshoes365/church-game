import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { unitBoxGeometry } from './shared';
import type { MapTheme } from '../protocol';

const COLS = 17;
const ROWS = 11;
export const BLOCK_H = 0.4;

interface VoxelBlock {
  pos: [number, number, number];
  scale: [number, number, number];
  color: string;
}

interface ThemeScene {
  solid: VoxelBlock[];
  glow: VoxelBlock[];
}

// ---- 1. 바닥 타일 색상 (플레이 영역 MAP_BOUNDS: x -8..8, z -1..9 그대로 유지) ----
function tileColor(map: MapTheme, x: number, z: number): string {
  const checker = (x + z) % 2 === 0;
  if (map === 'sanctuary') {
    // 따뜻한 예배당 원목 마루 + 크림색 복도
    if (z >= 7 || z === -1) return checker ? '#efe2c8' : '#e7d5b4';
    if (Math.abs(x) === 8) return '#d8b786';
    return Math.abs(z) % 2 === 0 ? (checker ? '#e6cfa8' : '#dfc396') : checker ? '#e2c79d' : '#d8ba8a';
  }
  if (map === 'playground') {
    // 밝고 화창한 운동장 잔디 (줄무늬 잔디 깎기 패턴)
    const stripe = Math.floor((x + 8) / 2) % 2 === 0;
    if (z >= 7) return stripe ? '#68c851' : '#74d45d';
    return stripe ? (checker ? '#62c24b' : '#69c952') : checker ? '#72d45a' : '#79da62';
  }
  // 'forest': 싱그러운 숲속 풀밭 + 외곽 디딤돌
  const isNeutralWalk = z >= 7 || z <= 0 || Math.abs(x) === 8;
  const isStone = isNeutralWalk && (Math.abs(x * 3 + z * 5) % 7 === 0);
  if (isStone) return checker ? '#a9b3a2' : '#96a18f';
  if ((Math.abs(x) + Math.abs(z)) % 6 === 0) return '#4d983e';
  return checker ? '#59ad47' : '#68be52';
}

// ---- 2. 테마별 바깥 풍경 (MAP_BOUNDS 밖: z <= -2.2, |x| >= 9.0, 앞쪽은 바닥만) ----
function buildSanctuary(): ThemeScene {
  const solid: VoxelBlock[] = [];
  const glow: VoxelBlock[] = [];

  // 바깥 크림·사암 테라스 바닥 (무대 경계선 바깥을 포근하게 감싼다)
  solid.push(
    { pos: [0, -0.22, -3.6], scale: [25, 0.36, 4.2], color: '#efe2c8' },
    { pos: [-10.6, -0.22, 4.2], scale: [4.2, 0.36, 13.4], color: '#ead8b8' },
    { pos: [10.6, -0.22, 4.2], scale: [4.2, 0.36, 13.4], color: '#ead8b8' },
    { pos: [0, -0.24, 10.2], scale: [25, 0.32, 1.4], color: '#e4cfa9' },
  );

  // 낮은 원목 몰딩 테두리 (MAP_BOUNDS 바깥쪽)
  solid.push(
    { pos: [-8.85, 0.08, 4.0], scale: [0.35, 0.16, 11.4], color: '#b98952' },
    { pos: [8.85, 0.08, 4.0], scale: [0.35, 0.16, 11.4], color: '#b98952' },
    { pos: [0, 0.08, -1.85], scale: [18.0, 0.16, 0.35], color: '#b98952' },
  );

  // 뒤쪽 예배당 아치 기둥 & 황금 장식 (z = -3.7)
  const colXs = [-9.6, -6.4, -3.2, 3.2, 6.4, 9.6];
  for (const cx of colXs) {
    solid.push(
      { pos: [cx, 0.25, -3.7], scale: [1.05, 0.5, 1.05], color: '#dcc5a1' },
      { pos: [cx, 2.55, -3.7], scale: [0.76, 4.1, 0.76], color: '#f7eedc' },
      { pos: [cx, 4.75, -3.7], scale: [1.08, 0.34, 1.08], color: '#f0be4f' },
    );
  }
  // 좌·우 아치 상단 금빛 보 (보가 기둥들을 부드럽게 잇는다)
  solid.push(
    { pos: [-6.4, 5.1, -3.7], scale: [7.6, 0.42, 0.9], color: '#f4e6c8' },
    { pos: [6.4, 5.1, -3.7], scale: [7.6, 0.42, 0.9], color: '#f4e6c8' },
    { pos: [-6.4, 5.42, -3.7], scale: [7.8, 0.22, 1.0], color: '#f0be4f' },
    { pos: [6.4, 5.42, -3.7], scale: [7.8, 0.22, 1.0], color: '#f0be4f' },
  );
  // 중앙 뒤쪽 아치 프레임을 감싸는 따뜻한 금빛 포인트 (CenterDivider 뒤쪽 z = -4.2)
  solid.push(
    { pos: [0, 5.0, -4.1], scale: [6.0, 0.44, 0.7], color: '#f4e6c8' },
    { pos: [0, 5.55, -4.1], scale: [3.8, 0.42, 0.72], color: '#f0be4f' },
    { pos: [0, 6.05, -4.1], scale: [1.8, 0.4, 0.72], color: '#f7d56b' },
  );

  // 스테인드글라스 컬러 블록 창 (기둥 사이, 부드러운 빛)
  const glassBays: { x: number; palette: [string, string, string] }[] = [
    { x: -8.0, palette: ['#6ec8ff', '#ffd452', '#7ce6b4'] },
    { x: -4.8, palette: ['#ff8fb3', '#ffd452', '#bfa2ff'] },
    { x: 4.8, palette: ['#bfa2ff', '#ffd452', '#ff8fb3'] },
    { x: 8.0, palette: ['#7ce6b4', '#ffd452', '#6ec8ff'] },
  ];
  for (const bay of glassBays) {
    // 창틀
    solid.push(
      { pos: [bay.x, 1.05, -3.95], scale: [2.2, 0.24, 0.45], color: '#c4965b' },
      { pos: [bay.x, 4.45, -3.95], scale: [2.2, 0.24, 0.45], color: '#c4965b' },
    );
    // 3단 컬러 스테인드글라스
    bay.palette.forEach((col, idx) => {
      glow.push({
        pos: [bay.x + (idx - 1) * 0.62, 2.75, -3.95],
        scale: [0.52, 3.0, 0.16],
        color: col,
      });
    });
    // 상단 아치 포인트
    glow.push({
      pos: [bay.x, 4.08, -3.92],
      scale: [0.85, 0.55, 0.2],
      color: '#ffe07a',
    });
  }

  // 양옆 따뜻한 원목 의자 & 은은한 금빛 기둥 등 (카메라를 가리지 않는 낮은 높이)
  for (const side of [-1, 1]) {
    for (const z of [1.6, 4.4, 7.0]) {
      solid.push(
        { pos: [side * 10.6, 0.36, z], scale: [1.1, 0.22, 2.0], color: '#b77f45' },
        { pos: [side * 11.15, 0.72, z], scale: [0.22, 0.68, 2.0], color: '#9c6734' },
        { pos: [side * 10.2, 0.18, z - 0.75], scale: [0.22, 0.36, 0.22], color: '#8a592b' },
        { pos: [side * 10.2, 0.18, z + 0.75], scale: [0.22, 0.36, 0.22], color: '#8a592b' },
      );
    }
    for (const z of [-0.4, 5.6]) {
      solid.push(
        { pos: [side * 9.5, 0.9, z], scale: [0.34, 1.8, 0.34], color: '#d7be96' },
        { pos: [side * 9.5, 1.88, z], scale: [0.54, 0.16, 0.54], color: '#e6b240' },
      );
      glow.push({ pos: [side * 9.5, 2.16, z], scale: [0.38, 0.42, 0.38], color: '#ffe58f' });
    }
  }

  return { solid, glow };
}

function buildPlayground(): ThemeScene {
  const solid: VoxelBlock[] = [];
  const glow: VoxelBlock[] = [];

  // 화사한 코랄/테라코타 러닝 트랙 둘레
  solid.push(
    { pos: [0, -0.22, -3.4], scale: [25.6, 0.36, 3.6], color: '#e67c55' },
    { pos: [-10.5, -0.22, 4.1], scale: [3.8, 0.36, 13.6], color: '#e67c55' },
    { pos: [10.5, -0.22, 4.1], scale: [3.8, 0.36, 13.6], color: '#e67c55' },
    { pos: [0, -0.24, 10.1], scale: [25.6, 0.32, 1.4], color: '#ef8f6b' },
  );

  // 트랙 위 파스텔 흰색 레인 점선
  for (let x = -10; x <= 10; x += 2) {
    solid.push({ pos: [x, -0.02, -2.9], scale: [1.1, 0.04, 0.18], color: '#ffffff' });
  }
  for (const side of [-1, 1]) {
    for (let z = -1; z <= 8.5; z += 2) {
      solid.push({ pos: [side * 10.1, -0.02, z], scale: [0.18, 0.04, 1.1], color: '#ffffff' });
    }
  }

  // 잔디 바깥 흰색 운동장 라인
  solid.push(
    { pos: [0, 0.02, -1.62], scale: [17.4, 0.04, 0.18], color: '#ffffff' },
    { pos: [-8.65, 0.02, 4.0], scale: [0.18, 0.04, 11.4], color: '#ffffff' },
    { pos: [8.65, 0.02, 4.0], scale: [0.18, 0.04, 11.4], color: '#ffffff' },
  );

  // 4개 모서리 파스텔 코너 깃발 (앞쪽은 낮고 가늘어 캐릭터를 가리지 않는다)
  const flags: { x: number; z: number; h: number; color: string }[] = [
    { x: -9.1, z: -1.9, h: 2.5, color: '#ff7070' },
    { x: 9.1, z: -1.9, h: 2.5, color: '#4dabf7' },
    { x: -9.1, z: 9.1, h: 1.5, color: '#ffd43b' },
    { x: 9.1, z: 9.1, h: 1.5, color: '#51cf66' },
  ];
  for (const f of flags) {
    solid.push(
      { pos: [f.x, f.h / 2, f.z], scale: [0.14, f.h, 0.14], color: '#f8fafc' },
      { pos: [f.x + (f.x < 0 ? 0.36 : -0.36), f.h - 0.26, f.z], scale: [0.68, 0.42, 0.08], color: f.color },
      { pos: [f.x, f.h + 0.08, f.z], scale: [0.22, 0.18, 0.22], color: '#ffd43b' },
    );
  }

  // 양옆 알록달록 계단식 복셀 관중석 (x = ±11.6..12.8)
  const benchColors = ['#5bc0ff', '#ffd954', '#ff8787'];
  for (const side of [-1, 1]) {
    for (let tier = 0; tier < 3; tier++) {
      const bx = side * (11.55 + tier * 0.72);
      const by = 0.45 + tier * 0.55;
      solid.push(
        { pos: [bx, by, 3.4], scale: [0.58, 0.22, 8.2], color: benchColors[tier] },
        { pos: [bx, by / 2, 0.0], scale: [0.22, by, 0.22], color: '#f1f5f9' },
        { pos: [bx, by / 2, 3.4], scale: [0.22, by, 0.22], color: '#f1f5f9' },
        { pos: [bx, by / 2, 6.8], scale: [0.22, by, 0.22], color: '#f1f5f9' },
      );
    }
  }

  // 뒤쪽 운동회 만국기 기둥 & 파스텔 깃발 줄 (z = -4.2)
  for (const px of [-9.0, 0, 9.0]) {
    solid.push(
      { pos: [px, 2.35, -4.3], scale: [0.28, 4.7, 0.28], color: '#ffffff' },
      { pos: [px, 4.82, -4.3], scale: [0.44, 0.32, 0.44], color: '#ffd43b' },
    );
  }
  const pennantColors = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff', '#ff9f43'];
  for (let i = 0; i < 16; i++) {
    const px = -8.25 + i * 1.1;
    // 중앙으로 갈수록 자연스럽게 처지는 만국기 곡선
    const seg = ((i % 8) - 3.5) / 3.5;
    const py = 4.15 + seg * seg * 0.45;
    solid.push(
      { pos: [px, py, -4.3], scale: [0.68, 0.46, 0.1], color: pennantColors[i % pennantColors.length] },
      { pos: [px, py + 0.28, -4.3], scale: [1.12, 0.06, 0.06], color: '#ffffff' },
    );
  }
  // 경기장 스포트라이트 느낌의 밝은 등 2개
  for (const lx of [-6.0, 6.0]) {
    solid.push({ pos: [lx, 2.6, -4.5], scale: [0.3, 5.2, 0.3], color: '#cbd5e1' });
    glow.push({ pos: [lx, 5.25, -4.35], scale: [1.1, 0.38, 0.26], color: '#fff8d6' });
  }

  return { solid, glow };
}

function addPineTree(solid: VoxelBlock[], x: number, z: number, scale: number) {
  const trunkH = 1.2 * scale;
  solid.push({ pos: [x, trunkH / 2, z], scale: [0.42 * scale, trunkH, 0.42 * scale], color: '#7a4f30' });
  // 3단 복셀 소나무 잎
  const tiers: { y: number; w: number; h: number; color: string }[] = [
    { y: trunkH + 0.42 * scale, w: 1.85 * scale, h: 0.88 * scale, color: '#2e7036' },
    { y: trunkH + 1.18 * scale, w: 1.38 * scale, h: 0.82 * scale, color: '#3e8c45' },
    { y: trunkH + 1.86 * scale, w: 0.86 * scale, h: 0.72 * scale, color: '#55ab56' },
    { y: trunkH + 2.38 * scale, w: 0.44 * scale, h: 0.42 * scale, color: '#6cc268' },
  ];
  for (const t of tiers) {
    solid.push({ pos: [x, t.y, z], scale: [t.w, t.h, t.w], color: t.color });
  }
}

function addLantern(solid: VoxelBlock[], glow: VoxelBlock[], x: number, z: number) {
  solid.push(
    { pos: [x, 0.75, z], scale: [0.22, 1.5, 0.22], color: '#5e3c24' },
    { pos: [x, 1.52, z], scale: [0.46, 0.14, 0.46], color: '#452b18' },
    { pos: [x, 2.02, z], scale: [0.54, 0.16, 0.54], color: '#452b18' },
    { pos: [x, 2.16, z], scale: [0.3, 0.14, 0.3], color: '#5e3c24' },
  );
  glow.push({ pos: [x, 1.78, z], scale: [0.34, 0.38, 0.34], color: '#ffd363' });
}

function buildForest(): ThemeScene {
  const solid: VoxelBlock[] = [];
  const glow: VoxelBlock[] = [];

  // 외곽 초록 숲 바닥
  solid.push(
    { pos: [0, -0.22, -3.7], scale: [26, 0.36, 4.4], color: '#478f3a' },
    { pos: [-10.7, -0.22, 4.2], scale: [4.4, 0.36, 13.6], color: '#478f3a' },
    { pos: [10.7, -0.22, 4.2], scale: [4.4, 0.36, 13.6], color: '#478f3a' },
    { pos: [0, -0.24, 10.2], scale: [26, 0.32, 1.4], color: '#4f9c41' },
  );

  // 뒤쪽 & 양옆 소나무 숲 (앞쪽으로 갈수록 아담한 나무로 시야 확보)
  const trees: [number, number, number][] = [
    [-10.6, -3.9, 1.2],
    [-7.8, -4.3, 1.35],
    [-5.1, -3.6, 1.08],
    [-2.4, -4.5, 1.25],
    [2.4, -4.5, 1.25],
    [5.1, -3.6, 1.08],
    [7.8, -4.3, 1.35],
    [10.6, -3.9, 1.2],
    [-10.4, -0.8, 1.1],
    [10.4, -0.8, 1.1],
    [-11.1, 2.2, 1.05],
    [11.1, 2.2, 1.05],
    [-10.6, 5.2, 0.88],
    [10.6, 5.2, 0.88],
    [-10.8, 7.8, 0.65],
    [10.8, 7.8, 0.65],
  ];
  for (const [tx, tz, s] of trees) addPineTree(solid, tx, tz, s);

  // 따뜻한 숲속 길 랜턴
  const lanterns: [number, number][] = [
    [-9.3, 0.6],
    [9.3, 0.6],
    [-9.3, 6.2],
    [9.3, 6.2],
    [-3.6, -2.5],
    [3.6, -2.5],
  ];
  for (const [lx, lz] of lanterns) addLantern(solid, glow, lx, lz);

  // 외곽 디딤돌 & 귀여운 야생화
  const stones: [number, number, number][] = [
    [-9.3, -2.2, 0.7],
    [-7.0, -2.3, 0.8],
    [-1.4, -2.4, 0.75],
    [1.4, -2.4, 0.75],
    [7.0, -2.3, 0.8],
    [9.3, -2.2, 0.7],
    [-9.4, 3.2, 0.75],
    [9.4, 3.2, 0.75],
    [-9.5, 8.2, 0.65],
    [9.5, 8.2, 0.65],
  ];
  for (const [sx, sz, w] of stones) {
    solid.push({ pos: [sx, 0.03, sz], scale: [w, 0.1, w * 0.85], color: '#a8b0a3' });
  }

  const flowers: [number, number, string][] = [
    [-9.4, -1.2, '#ffe066'],
    [-9.1, 2.0, '#ff99c2'],
    [-9.6, 4.4, '#fffdf5'],
    [-9.2, 7.1, '#ffe066'],
    [9.4, -1.2, '#ff99c2'],
    [9.1, 2.0, '#ffe066'],
    [9.6, 4.4, '#fffdf5'],
    [9.2, 7.1, '#ff99c2'],
    [-6.0, -2.5, '#ffe066'],
    [6.0, -2.5, '#fffdf5'],
  ];
  for (const [fx, fz, col] of flowers) {
    solid.push(
      { pos: [fx, 0.08, fz], scale: [0.1, 0.16, 0.1], color: '#3b8c42' },
      { pos: [fx, 0.2, fz], scale: [0.22, 0.14, 0.22], color: col },
    );
  }

  return { solid, glow };
}

function StaticVoxelBatch({ blocks, emissive = false }: { blocks: VoxelBlock[]; emissive?: boolean }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial(
        emissive
          ? { color: '#ffffff', roughness: 0.4, emissive: '#fff2cc', emissiveIntensity: 0.35 }
          : { color: '#ffffff', roughness: 0.88 },
      ),
    [emissive],
  );

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    blocks.forEach((b, i) => {
      dummy.position.set(b.pos[0], b.pos[1], b.pos[2]);
      dummy.scale.set(b.scale[0], b.scale[1], b.scale[2]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(b.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [blocks]);

  if (blocks.length === 0) return null;
  return (
    <instancedMesh
      ref={meshRef}
      args={[unitBoxGeometry, material, blocks.length]}
      castShadow={!emissive}
      receiveShadow
    />
  );
}

export function Terrain({ map = 'forest' }: { map?: MapTheme }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const count = COLS * ROWS;

  // Note: no `vertexColors: true` here — that flag also pulls in a per-vertex
  // `color` geometry attribute (USE_COLOR) which our shared BoxGeometry doesn't
  // have, zeroing the final color. Per-instance color (USE_INSTANCING_COLOR) is
  // enabled automatically once `instanceColor` exists on the mesh.
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94 }), []);

  const scenery = useMemo(() => {
    if (map === 'sanctuary') return buildSanctuary();
    if (map === 'playground') return buildPlayground();
    return buildForest();
  }, [map]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let i = 0;
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const x = col - (COLS - 1) / 2;
        const z = row - 1;
        dummy.position.set(x, -BLOCK_H / 2, z);
        dummy.scale.set(1, BLOCK_H, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, color.set(tileColor(map, x, z)));
        i++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [map]);

  return (
    <group>
      <instancedMesh ref={meshRef} args={[unitBoxGeometry, material, count]} receiveShadow />
      <StaticVoxelBatch key={`${map}-solid`} blocks={scenery.solid} />
      <StaticVoxelBatch key={`${map}-glow`} blocks={scenery.glow} emissive />
    </group>
  );
}
