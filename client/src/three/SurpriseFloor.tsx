// 이변 라운드(깜짝 무대)의 3D 바닥 효과. 채점 구역(O/X 바닥)은 얼음·젤리일 때 늘 비쳐 보이게 둔다.
//  - ice   : 바닥 전체에 서리 낀 하늘색 얼음판(균열·가장자리 서리·비스듬한 반짝임) + 눈송이 + 가장자리 얼음 결정.
//            마지막 3초에 녹아 사라진다. 이미지 파일 없이 CanvasTexture 로 그린다.
//  - jelly : 바닥이 분홍 젤리처럼 살짝 출렁인다. 마지막 3초에 사라진다.
//  - fog   : 불투명한 뭉게구름이 무대 바닥을 빈틈없이 덮는다. 캐릭터·이름표는 HostScene3D 에서 아예 그리지 않는다.
//            무섭지 않게 밝은 흰색·연하늘색 구름만 쓴다. 높은 O/X 간판은 구름 위로 남는다.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SurpriseKind } from '../protocol';
import { coneGeometry } from './shared';

// Terrain 블록이 덮는 범위 (x -8.5..8.5, z -1.5..9.5)
const FLOOR = { x: 0, z: 4, w: 17, d: 11 };

function useFade(target: number, speed = 2.5) {
  const v = useRef(0);
  return (dt: number) => {
    v.current += (target - v.current) * Math.min(1, dt * speed);
    return v.current;
  };
}

/** 결정되는 난수 (같은 모양이 매번 나오게). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ───────── 얼음 ─────────

function makeIceTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = Math.round((W * FLOOR.d) / FLOOR.w); // 바닥 비율 그대로
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  if (!g) return tex;
  const rand = rng(1217);

  // 바탕: 하늘색 → 청록 대각선 그라데이션
  const base = g.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, '#62c3ff');
  base.addColorStop(0.5, '#a6e6ff');
  base.addColorStop(1, '#4fb8f0');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);

  // 결정 조각 (살짝 다른 색의 큰 다각형들)
  for (let i = 0; i < 70; i++) {
    const cx = rand() * W;
    const cy = rand() * H;
    const r = 30 + rand() * 90;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rand() * 0.6;
      const rr = r * (0.55 + rand() * 0.5);
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(60,150,220,0.12)';
    g.fill();
  }

  // 균열: 가운데에서 갈라지는 하얀 선 + 진한 파랑 그림자 선
  const crack = (x: number, y: number, ang: number, len: number, width: number, depth: number) => {
    g.beginPath();
    g.moveTo(x, y);
    const pts: [number, number][] = [[x, y]];
    let cx = x;
    let cy = y;
    let a = ang;
    const steps = Math.max(4, Math.round(len / 28));
    for (let i = 0; i < steps; i++) {
      a += (rand() - 0.5) * 0.9;
      cx += Math.cos(a) * (len / steps);
      cy += Math.sin(a) * (len / steps);
      pts.push([cx, cy]);
      g.lineTo(cx, cy);
      if (depth > 0 && rand() < 0.28) crack(cx, cy, a + (rand() > 0.5 ? 0.9 : -0.9), len * 0.45, width * 0.7, depth - 1);
    }
    g.strokeStyle = 'rgba(30,100,170,0.55)';
    g.lineWidth = width + 2;
    g.lineCap = 'round';
    g.stroke();
    g.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px - 1, py - 1) : g.lineTo(px - 1, py - 1)));
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = width;
    g.stroke();
  };
  for (let i = 0; i < 9; i++) crack(rand() * W, rand() * H, rand() * Math.PI * 2, 160 + rand() * 220, 2.4, 2);

  // 가장자리 서리: 바깥으로 갈수록 하얗고 불투명한 테두리
  const frost = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.52);
  frost.addColorStop(0, 'rgba(255,255,255,0)');
  frost.addColorStop(0.65, 'rgba(235,250,255,0.18)');
  frost.addColorStop(1, 'rgba(255,255,255,0.78)');
  g.fillStyle = frost;
  g.fillRect(0, 0, W, H);
  // 서리 알갱이
  for (let i = 0; i < 1400; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const edge = Math.min(x, W - x, y, H - y) / (H * 0.5);
    if (rand() < 0.15 + (1 - Math.min(1, edge)) * 0.8) {
      g.fillStyle = 'rgba(255,255,255,' + (0.25 + rand() * 0.5).toFixed(2) + ')';
      g.fillRect(x, y, 1 + rand() * 2.5, 1 + rand() * 2.5);
    }
  }

  // 비스듬한 윤기(번쩍이는 띠)
  g.save();
  g.rotate(-0.42);
  for (const [off, wd, al] of [[W * 0.12, 90, 0.5], [W * 0.46, 150, 0.4], [W * 0.78, 60, 0.55]] as const) {
    const sheen = g.createLinearGradient(off - wd, 0, off + wd, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,' + al + ')');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen;
    g.fillRect(off - wd, -H, wd * 2, H * 3);
  }
  g.restore();

  // 반짝이는 별 모양 결정
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 4 + rand() * 9;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x - r, y);
    g.lineTo(x + r, y);
    g.moveTo(x, y - r);
    g.lineTo(x, y + r);
    g.stroke();
    g.beginPath();
    g.arc(x, y, r * 0.22, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
  }

  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeFlakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  if (!g) return tex;
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.35, 'rgba(235,248,255,0.85)');
  rg.addColorStop(1, 'rgba(200,235,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    g.beginPath();
    g.moveTo(32 - Math.cos(a) * 26, 32 - Math.sin(a) * 26);
    g.lineTo(32 + Math.cos(a) * 26, 32 + Math.sin(a) * 26);
    g.stroke();
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const FLAKE_COUNT = 260;
const FLAKE_TOP = 11;
const EDGE_CRYSTALS = (() => {
  const r = rng(77);
  const list: { x: number; z: number; h: number; w: number; tilt: number }[] = [];
  const add = (x: number, z: number) => list.push({ x, z, h: 0.7 + r() * 1.1, w: 0.35 + r() * 0.3, tilt: (r() - 0.5) * 0.5 });
  for (let x = -8.4; x <= 8.5; x += 0.95) {
    add(x + (r() - 0.5) * 0.3, -1.45 + r() * 0.2); // 뒤쪽 가장자리는 간판 뒤쪽이라 낮게
    add(x + (r() - 0.5) * 0.3, 9.45 - r() * 0.2);
  }
  for (let z = 0; z <= 9; z += 1.1) {
    add(-8.55 + r() * 0.15, z);
    add(8.55 - r() * 0.15, z);
  }
  return list;
})();

function IceFloor({ calm }: { calm: boolean }) {
  const tex = useMemo(makeIceTexture, []);
  const flakeTex = useMemo(makeFlakeTexture, []);
  const plateMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        opacity: 0,
        roughness: 0.12,
        metalness: 0.25,
        emissive: '#58b8f0',
        emissiveIntensity: 0.3,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    [tex],
  );
  const crystalMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#c9f3ff', emissive: '#7fd8ff', emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0, depthWrite: false }),
    [],
  );
  const flakeMat = useMemo(
    () => new THREE.PointsMaterial({ map: flakeTex, color: '#ffffff', size: 0.55, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true }),
    [flakeTex],
  );
  const flakes = useMemo(() => {
    const r = rng(4242);
    const pos = new Float32Array(FLAKE_COUNT * 3);
    const meta = new Float32Array(FLAKE_COUNT * 3); // 낙하 속도, 흔들림 위상, 흔들림 폭
    for (let i = 0; i < FLAKE_COUNT; i++) {
      pos[i * 3] = (r() - 0.5) * 19;
      pos[i * 3 + 1] = r() * FLAKE_TOP;
      pos[i * 3 + 2] = -2 + r() * 13;
      meta[i * 3] = 0.8 + r() * 1.4;
      meta[i * 3 + 1] = r() * Math.PI * 2;
      meta[i * 3 + 2] = 0.2 + r() * 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { geo, meta };
  }, []);
  const tintRef = useRef<THREE.AmbientLight>(null);
  const crystalRef = useRef<THREE.InstancedMesh>(null);
  const fade = useFade(calm ? 0 : 1);

  useEffect(() => {
    const mesh = crystalRef.current;
    if (!mesh) return;
    const d = new THREE.Object3D();
    EDGE_CRYSTALS.forEach((c, i) => {
      d.position.set(c.x, c.h / 2 * 0.9, c.z);
      d.rotation.set(c.tilt, i * 0.7, -c.tilt * 0.6);
      d.scale.set(c.w, c.h, c.w);
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  // 정리: 만든 텍스처·재질·지오메트리를 모두 반환
  useEffect(
    () => () => {
      tex.dispose();
      flakeTex.dispose();
      plateMat.dispose();
      crystalMat.dispose();
      flakeMat.dispose();
      flakes.geo.dispose();
    },
    [tex, flakeTex, plateMat, crystalMat, flakeMat, flakes],
  );

  useFrame((state, dt) => {
    const f = fade(dt);
    const t = state.clock.elapsedTime;
    plateMat.opacity = 0.72 * f;
    plateMat.emissiveIntensity = 0.28 + Math.sin(t * 2.4) * 0.08;
    crystalMat.opacity = 0.9 * f;
    crystalMat.emissiveIntensity = 0.45 + Math.sin(t * 3) * 0.2;
    flakeMat.opacity = 0.95 * f;
    if (tintRef.current) tintRef.current.intensity = 0.45 * f;
    const pa = flakes.geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = pa.array as Float32Array;
    for (let i = 0; i < FLAKE_COUNT; i++) {
      const sp = flakes.meta[i * 3];
      const ph = flakes.meta[i * 3 + 1];
      const am = flakes.meta[i * 3 + 2];
      let y = arr[i * 3 + 1] - dt * sp;
      if (y < 0.1) y += FLAKE_TOP;
      arr[i * 3 + 1] = y;
      arr[i * 3] += Math.sin(t * 0.9 + ph) * am * dt;
    }
    pa.needsUpdate = true;
  });

  return (
    <group>
      <ambientLight ref={tintRef} color="#8fd8ff" intensity={0} />
      <mesh position={[FLOOR.x, 0.05, FLOOR.z]} rotation={[-Math.PI / 2, 0, 0]} material={plateMat} renderOrder={2}>
        <planeGeometry args={[FLOOR.w, FLOOR.d]} />
      </mesh>
      <instancedMesh ref={crystalRef} args={[coneGeometry, crystalMat, EDGE_CRYSTALS.length]} frustumCulled={false} />
      <points geometry={flakes.geo} material={flakeMat} frustumCulled={false} renderOrder={3} />
    </group>
  );
}

// ───────── 젤리 ─────────

function JellyFloor({ calm }: { calm: boolean }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ff9fd0', transparent: true, opacity: 0, roughness: 0.4, depthWrite: false }), []);
  const ref = useRef<THREE.Mesh>(null);
  const fade = useFade(calm ? 0 : 1);
  useFrame((state, dt) => {
    const f = fade(dt);
    const t = state.clock.elapsedTime;
    mat.opacity = (0.32 + Math.sin(t * 4) * 0.06) * f;
    if (ref.current) ref.current.position.y = 0.02 + Math.max(0, Math.sin(t * 4)) * 0.05 * f;
  });
  return (
    <mesh ref={ref} position={[FLOOR.x, 0.02, FLOOR.z]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
      <planeGeometry args={[FLOOR.w, FLOOR.d]} />
    </mesh>
  );
}

// ───────── 구름 안개 ─────────
// 불투명(transparent:false) 구름 덩어리를 두 겹으로 촘촘히 깔아 바닥·캐릭터 자리를 완전히 가린다.
// 나타날 때는 투명도가 아니라 크기가 자라며 올라온다 (중간에도 비쳐 보이지 않음).

const CLOUD_X = { min: -8.9, max: 8.9 };
const CLOUD_Z = { min: 0.2, max: 9.9 }; // 뒤쪽 O/X 간판(z -1.15)은 구름 밖에 남긴다

interface FogPuff {
  x: number;
  y: number;
  z: number;
  r: number;
  ph: number;
  amp: number;
  sp: number;
}

const FOG_PUFFS: FogPuff[] = (() => {
  const r = rng(909);
  const list: FogPuff[] = [];
  const layer = (stepX: number, stepZ: number, y: number, rad: number, offX: number) => {
    for (let z = CLOUD_Z.min; z <= CLOUD_Z.max + 0.01; z += stepZ) {
      for (let x = CLOUD_X.min + offX; x <= CLOUD_X.max + 0.01; x += stepX) {
        list.push({ x: x + (r() - 0.5) * 0.5, y: y + (r() - 0.5) * 0.18, z: z + (r() - 0.5) * 0.4, r: rad * (0.85 + r() * 0.4), ph: r() * 6.28, amp: 0.1 + r() * 0.12, sp: 0.5 + r() * 0.5 });
      }
    }
  };
  layer(1.5, 1.4, 0.95, 1.5, 0); // 아래 층: 크고 촘촘
  layer(1.7, 1.5, 1.55, 1.25, 0.8); // 위 층: 어긋나게 올려 뭉게뭉게
  layer(2.4, 2.2, 2.05, 0.95, 0.4); // 꼭대기 몽실
  return list;
})();

const cloudGeometry = new THREE.IcosahedronGeometry(1, 2);

function FogLayer() {
  const matA = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, emissive: '#ffffff', emissiveIntensity: 0.55, transparent: false }), []);
  const matB = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f2f8ff', roughness: 1, metalness: 0, emissive: '#eaf4ff', emissiveIntensity: 0.5, transparent: false }), []);
  const baseMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#f4f9ff', transparent: false }), []);
  const refA = useRef<THREE.InstancedMesh>(null);
  const refB = useRef<THREE.InstancedMesh>(null);
  const baseRef = useRef<THREE.Mesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const fade = useFade(1, 2.2);
  const aList = useMemo(() => FOG_PUFFS.filter((_, i) => i % 2 === 0), []);
  const bList = useMemo(() => FOG_PUFFS.filter((_, i) => i % 2 === 1), []);

  useEffect(
    () => () => {
      matA.dispose();
      matB.dispose();
      baseMat.dispose();
    },
    [matA, matB, baseMat],
  );

  useFrame((state, dt) => {
    const f = fade(dt);
    const grow = f * f * (3 - 2 * f); // 부드럽게 커지며 올라온다
    const t = state.clock.elapsedTime;
    const place = (mesh: THREE.InstancedMesh | null, list: FogPuff[]) => {
      if (!mesh) return;
      list.forEach((p, i) => {
        const drift = Math.sin(t * 0.25 * p.sp + p.ph) * 0.45; // 좌우로 느리게 떠다님 (빈틈이 안 생기는 폭)
        const bob = Math.sin(t * 0.8 * p.sp + p.ph) * p.amp;
        dummy.position.set(p.x + drift, p.y * grow + bob - 0.2 * (1 - grow), p.z + Math.cos(t * 0.2 * p.sp + p.ph) * 0.25);
        const s = p.r * grow;
        dummy.scale.set(s * 1.1, s * 0.62, s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    };
    place(refA.current, aList);
    place(refB.current, bList);
    if (baseRef.current) baseRef.current.visible = f > 0.5; // 구름이 어느 정도 자란 뒤에 바닥 덮개를 깐다
  });

  return (
    <group>
      {/* 구름 사이로 아래 바닥이 새지 않게 받치는 불투명 덮개 */}
      <mesh ref={baseRef} position={[0, 0.75, (CLOUD_Z.min + CLOUD_Z.max) / 2]} rotation={[-Math.PI / 2, 0, 0]} material={baseMat} visible={false}>
        <planeGeometry args={[CLOUD_X.max - CLOUD_X.min, CLOUD_Z.max - CLOUD_Z.min]} />
      </mesh>
      <instancedMesh ref={refA} args={[cloudGeometry, matA, aList.length]} frustumCulled={false} />
      <instancedMesh ref={refB} args={[cloudGeometry, matB, bList.length]} frustumCulled={false} />
    </group>
  );
}

export function SurpriseFloor({ kind, calm }: { kind: SurpriseKind; calm: boolean }) {
  if (kind === 'ice') return <IceFloor calm={calm} />;
  if (kind === 'jelly') return <JellyFloor calm={calm} />;
  return <FogLayer />;
}
