import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ARK_MODELS, modelBounds } from '../ark';
import { getMaterial, unitBoxGeometry } from './shared';

// 아바타 옆을 따라다니는 방주 동물 (직접 만든 블록 모양).
// 캐릭터 기준 왼쪽 옆 땅 위에 서서 통통 뛰고, 캐릭터가 도는 대로 같이 돈다.
const TARGET_SIZE = 0.87; // 가장 긴 변(키 또는 몸길이)을 이 길이로 맞춘다 (캐릭터 키 약 1.5, 송출 화면에서 잘 보이게 약 1.4배)

export function ArkAnimal3D({ species, position = [-0.92, 0, 0.12] }: { species: string; position?: [number, number, number] }) {
  const boxes = ARK_MODELS[species];
  const hop = useRef<THREE.Group>(null);
  const seed = useRef(Math.random() * Math.PI * 2);
  const unit = useMemo(() => {
    if (!boxes) return 0.05;
    const b = modelBounds(boxes);
    return TARGET_SIZE / Math.max(b.y1 - b.y0, b.z1 - b.z0);
  }, [boxes]);
  useFrame((state) => {
    const t = state.clock.elapsedTime + seed.current;
    if (hop.current) {
      hop.current.position.y = Math.abs(Math.sin(t * 2.6)) * 0.07;
      hop.current.rotation.y = Math.sin(t * 0.9) * 0.25;
    }
  });
  if (!boxes) return null;
  return (
    <group position={position}>
      <group ref={hop}>
        <group scale={unit}>
          {boxes.map(([color, w, h, d, x, y, z], i) => (
            <mesh key={i} geometry={unitBoxGeometry} material={getMaterial(color)} scale={[w, h, d]} position={[x, y, z]} castShadow />
          ))}
        </group>
      </group>
    </group>
  );
}
