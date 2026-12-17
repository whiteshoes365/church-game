import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { HostScene3D } from './HostScene3D';
import type { EmoteId, MapTheme, PlayerPosition, PlayerSnapshot, RoomStatus, Zones } from '../protocol';

interface Props {
  players: PlayerSnapshot[];
  status: RoomStatus;
  correctAnswer: 'O' | 'X' | null;
  correctPlayerIds?: string[];
  positions: Record<string, PlayerPosition>;
  zones?: Zones;
  map?: MapTheme;
  playerEmotes?: Record<string, { emote: EmoteId; at: number }>;
  pointsAwarded?: number;
}

const SKY_BY_MAP: Record<MapTheme, { bg: string; fog: [string, number, number] }> = {
  sanctuary: { bg: '#f4e7d0', fog: ['#f4e7d0', 21, 40] },
  playground: { bg: '#a4dbff', fog: ['#c9eaff', 21, 40] },
  forest: { bg: '#bfe3f0', fog: ['#bfe3f0', 18, 35] },
};

export default function HostCanvas3D({
  players,
  status,
  correctAnswer,
  correctPlayerIds,
  positions,
  zones,
  map = 'forest',
  playerEmotes,
  pointsAwarded,
}: Props) {
  const sky = SKY_BY_MAP[map] ?? SKY_BY_MAP.forest;
  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ position: [0, 12.2, 18.2], fov: 44, near: 0.1, far: 80 }}
    >
      <color attach="background" args={[sky.bg]} />
      <fog attach="fog" args={sky.fog} />
      <Suspense fallback={null}>
        <HostScene3D
          players={players}
          status={status}
          correctAnswer={correctAnswer}
          correctPlayerIds={correctPlayerIds}
          positions={positions}
          zones={zones}
          map={map}
          playerEmotes={playerEmotes}
          pointsAwarded={pointsAwarded}
        />
      </Suspense>
    </Canvas>
  );
}
