import { useEffect, useRef, useState } from 'react';
import type { RoomSnapshot } from '../protocol';
import { questionLeftMs, questionLeftPercent, serverNowMs } from '../questionTime';
import '../styles/stage-upgrades.css';

interface QuestionTimerBarProps {
  room: RoomSnapshot;
  /** 남은 시간이 5, 4, 3, 2, 1초에 들어설 때 초당 한 번 호출된다 (멈춤 중에는 호출되지 않음). */
  onUrgentTick?: (sec: number) => void;
}

/**
 * 문제 시간 게이지. 학생 폰·송출 PC·진행자 화면이 모두 이 컴포넌트를 쓴다.
 * 매 프레임 "서버 마감 시각 - 보정한 지금"으로 폭을 직접 정한다 (CSS 전환 없음).
 * 그래서 어느 기기든 같은 순간에는 같은 폭이 된다. 멈춘 동안에는 남은 시간에서 멈춰 있다.
 */
export function QuestionTimerBar({ room, onUrgentTick }: QuestionTimerBarProps) {
  const fillRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const onUrgentTickRef = useRef(onUrgentTick);
  onUrgentTickRef.current = onUrgentTick;
  const lastTickedSecRef = useRef<number | null>(null);
  const lastDisplayedSecRef = useRef<number>(-1);

  const ticking = room.status === 'question' && !room.question?.paused;
  const paused = room.status === 'question' && !!room.question?.paused;

  const [secLeft, setSecLeft] = useState<number>(() => Math.ceil(questionLeftMs(room, serverNowMs()) / 1000));

  // 새 문제로 넘어가거나 멈추면 초당 똑딱 기록을 초기화한다.
  useEffect(() => {
    lastTickedSecRef.current = null;
  }, [room.question?.index, ticking]);

  useEffect(() => {
    const paint = () => {
      const el = fillRef.current;
      const now = serverNowMs();
      const currentRoom = roomRef.current;
      const pct = questionLeftPercent(currentRoom, now);
      if (el) {
        el.style.width = `${pct.toFixed(2)}%`;
        el.dataset.percent = pct.toFixed(2);
      }
      const nextSec = Math.max(0, Math.ceil(questionLeftMs(currentRoom, now) / 1000));
      if (nextSec !== lastDisplayedSecRef.current) {
        lastDisplayedSecRef.current = nextSec;
        setSecLeft(nextSec);
      }
      if (ticking && nextSec >= 1 && nextSec <= 5 && lastTickedSecRef.current !== nextSec) {
        lastTickedSecRef.current = nextSec;
        onUrgentTickRef.current?.(nextSec);
      }
    };
    paint();
    if (!ticking) return;
    let raf = requestAnimationFrame(function loop() {
      paint();
      raf = requestAnimationFrame(loop);
    });
    // 탭이 가려져 rAF 가 멈췄다가 돌아와도 바로 맞는 폭이 되게 한다.
    const timer = setInterval(paint, 500);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, [ticking, room.question?.index, room.question?.deadline, room.question?.remainingMs, room.questionDurationMs]);

  const urgent = ticking && secLeft > 0 && secLeft <= 5;

  return (
    <div className={`timer-bar-wrap ${urgent ? 'urgent' : ''}`}>
      <div className={`timer-bar ${urgent ? 'urgent' : ''}`}>
        <div ref={fillRef} className={`timer-bar-fill ${urgent ? 'urgent' : ''}`} />
      </div>
      <span className={`timer-sec-badge ${urgent ? 'urgent' : paused ? 'paused' : ''}`} aria-live="off">
        {urgent ? `⏰ ${secLeft}!` : `${secLeft}초`}
      </span>
    </div>
  );
}
