// 이변 라운드(깜짝 무대)의 3D 바닥 효과. 채점 구역(O/X 바닥)은 항상 보이게 둔다.
//  - ice   : 바닥에 옅은 하늘색 얼음막 + 반짝이는 줄. 마지막 3초에 녹아 사라진다.
//  - jelly : 바닥이 분홍 젤리처럼 살짝 출렁인다. 마지막 3초에 사라진다.
//  - fog   : 하얀 구름이 낮게 떠다니고 바닥이 뿌옇다 (캐릭터는 HostScene3D 에서 숨긴다).
//            무섭지 않게 밝은 흰 구름만 쓴다.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SurpriseKind } from '../protocol';
import { unitBoxGeometry } from './shared';

// Terrain 블록이 덮는 범위 (x -8.5..8.5, z -1.5..9.5)
const FLOOR = { x: 0, z: 4, w: 17, d: 11 };

function useFade(target: number, speed = 2.5) {
  const v = useRef(0);
  return (dt: number) => {
    v.current += (target - v.current) * Math.min(1, dt * speed);
    return v.current;
  };
}

function IceFloor({ calm }: { calm: boolean }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c9f1ff', transparent: true, opacity: 0, roughness: 0.15, metalness: 0.1, depthWrite: false }), []);
  const shine = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }), []);
  const fade = useFade(calm ? 0 : 1);
  useFrame((state, dt) => {
    const f = fade(dt);
    mat.opacity = 0.42 * f;
    shine.opacity = (0.55 + Math.sin(state.clock.elapsedTime * 3) * 0.25) * f;
  });
  const streaks: [number, number, number][] = [
    [-6, 2, 0.4], [-3.5, 5.5, -0.3], [-1, 1.5, 0.5], [2.5, 4, -0.4], [5.5, 6, 0.3], [4, 1.2, 0.2], [-5, 7.8, -0.2], [0.5, 8, 0.4],
  ];
  return (
    <group>
      <mesh position={[FLOOR.x, 0.02, FLOOR.z]} rotation={[-Math.PI / 2, 0, 0]} material={mat}>
        <planeGeometry args={[FLOOR.w, FLOOR.d]} />
      </mesh>
      {streaks.map(([x, z, r], i) => (
        <mesh key={i} position={[x, 0.03, z]} rotation={[-Math.PI / 2, 0, r]} material={shine}>
          <planeGeometry args={[1.4, 0.08]} />
        </mesh>
      ))}
    </group>
  );
}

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

const FOG_PUFFS = Array.from({ length: 14 }, (_, i) => ({
  x: -9 + ((i * 37) % 18),
  y: 0.9 + ((i * 13) % 5) * 0.18,
  z: -0.5 + ((i * 29) % 10),
  sx: 1.6 + ((i * 7) % 4) * 0.35,
  sz: 1.0 + ((i * 11) % 3) * 0.3,
  speed: 0.25 + ((i * 5) % 4) * 0.08,
}));

function FogLayer() {
  const haze = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }), []);
  const puff = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0, depthWrite: false }), []);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const fade = useFade(1, 1.8);
  useFrame((state, dt) => {
    const f = fade(dt);
    // 바닥 O/X 가 비쳐 보일 만큼만 뿌옇게 (채점 구역은 늘 읽혀야 한다)
    haze.opacity = 0.35 * f; // O·X 바닥 글자가 비쳐 보일 만큼만
    puff.opacity = 0.55 * f;
    const t = state.clock.elapsedTime;
    refs.current.forEach((m, i) => {
      if (!m) return;
      const p = FOG_PUFFS[i];
      const span = 22;
      m.position.x = ((((p.x + t * p.speed + 11) % span) + span) % span) - 11;
      m.position.y = p.y + Math.sin(t * 0.7 + i) * 0.08;
    });
  });
  return (
    <group>
      <mesh position={[FLOOR.x, 1.0, FLOOR.z]} rotation={[-Math.PI / 2, 0, 0]} material={haze}>
        <planeGeometry args={[FLOOR.w + 2, FLOOR.d + 2]} />
      </mesh>
      {FOG_PUFFS.map((p, i) => (
        <mesh
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          geometry={unitBoxGeometry}
          material={puff}
          position={[p.x, p.y, p.z]}
          scale={[p.sx, 0.55, p.sz]}
        />
      ))}
    </group>
  );
}

export function SurpriseFloor({ kind, calm }: { kind: SurpriseKind; calm: boolean }) {
  if (kind === 'ice') return <IceFloor calm={calm} />;
  if (kind === 'jelly') return <JellyFloor calm={calm} />;
  return <FogLayer />;
}
