// 이변 라운드(깜짝 무대) 배너. 송출 화면·진행자 화면(무대 위)과 학생 폰(문제 카드 안)에서 쓴다.
import { useEffect, useRef, useState } from 'react';
import type { RoomSnapshot, SurpriseKind } from '../protocol';
import { serverNowMs } from '../questionTime';
import { surpriseLine, surpriseState } from '../surprise';

/**
 * 지금 이변 상태({ kind, calm })를 돌려준다. 값이 바뀔 때만 다시 그리게 해서
 * 3D 무대처럼 무거운 화면이 0.2초마다 다시 그려지지 않게 한다.
 */
export function useSurpriseState(room: RoomSnapshot | null): { kind: SurpriseKind; calm: boolean } | null {
  const roomRef = useRef(room);
  roomRef.current = room;
  const read = () => surpriseState(roomRef.current, serverNowMs());
  const [state, setState] = useState(read);
  const key = (s: ReturnType<typeof read>) => (s ? `${s.kind}:${s.calm}` : '');
  const active = !!room?.question?.surprise && room?.status === 'question';
  useEffect(() => {
    const update = () => {
      const next = read();
      setState((prev) => (key(prev) === key(next) ? prev : next));
    };
    update();
    if (!active) return;
    const id = setInterval(update, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, room?.question?.index, room?.question?.deadline, room?.question?.paused, room?.question?.remainingMs, room?.status]);
  return state;
}

/** 이변 안내 띠. variant="stage" 는 큰 화면 무대 위, "phone" 은 학생 폰 문제 카드 안. */
export function SurpriseBanner({ room, variant }: { room: RoomSnapshot; variant: 'stage' | 'phone' }) {
  const st = useSurpriseState(room);
  if (!st) return null;
  const line = surpriseLine(room, serverNowMs());
  if (!line) return null;
  return (
    <div className={`surprise-banner surprise-${variant} surprise-${st.kind} ${st.calm ? 'calm' : ''}`} role="status" aria-live="polite">
      <b className="surprise-title">{line.title}</b>
      <span className="surprise-text">{line.text}</span>
    </div>
  );
}

/** 정답 공개 중에 보여 주는 "다음 문제는 이변 라운드!" 예고 (종류는 비밀). */
export function SurpriseTeaser({ room, className }: { room: RoomSnapshot; className?: string }) {
  if (room.status !== 'reveal' || !room.question?.nextIsSurprise) return null;
  return <div className={`surprise-teaser ${className ?? ''}`}>두근두근, 다음 문제는 이변 라운드!</div>;
}
