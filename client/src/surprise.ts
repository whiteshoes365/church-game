// 이변 라운드(깜짝 무대) 글자와 계산. 학생 폰·송출 화면·진행자 화면·리모컨이 함께 쓴다.
// React 를 쓰지 않는다 (verify 가 이 파일을 그대로 불러와 검사한다).
import type { RoomSnapshot, SurpriseKind } from './protocol';
import { questionLeftMs } from './questionTime';

export interface SurpriseText {
  title: string; // 큰 배너 제목
  rule: string; // 지금 무엇이 달라졌는지
  calm: string | null; // 마지막 3초에 바뀌는 글 (안개는 공개 때까지 그대로라 없음)
  short: string; // 리모컨·작은 배지용
}

export const SURPRISE_TEXT: Record<SurpriseKind, SurpriseText> = {
  ice: {
    title: '꽁꽁 얼음 바닥',
    rule: '미끄러워요! 미리 멈춰요. 마지막 3초에는 얼음이 녹아요.',
    calm: '얼음이 녹았어요! 이제 안 미끄러워요.',
    short: '얼음 바닥',
  },
  fog: {
    title: '구름 안개',
    rule: '친구들이 안 보여요. 내 폰 지도에서 내 자리를 보고 스스로 골라요!',
    calm: null,
    short: '구름 안개',
  },
  jelly: {
    title: '통통 젤리 바닥',
    rule: '점프가 아주 높아져요! 마지막 3초에는 젤리가 굳어요.',
    calm: '젤리가 굳었어요! 점프가 원래대로예요.',
    short: '젤리 바닥',
  },
};

type SurpriseRoom = Pick<RoomSnapshot, 'status' | 'question' | 'questionDurationMs'>;

/** 지금 문제의 이변 종류와, 움직임 효과가 꺼진 마지막 구간(calm)인지. 문제 중이 아니면 null. */
export function surpriseState(room: SurpriseRoom | null, now: number): { kind: SurpriseKind; calm: boolean } | null {
  const s = room?.question?.surprise;
  if (!room || !s || room.status !== 'question') return null;
  const calm = s.kind !== 'fog' && questionLeftMs(room, now) <= s.calmMs;
  return { kind: s.kind, calm };
}

/** 지금 화면에 보여 줄 이변 안내 글. */
export function surpriseLine(room: SurpriseRoom | null, now: number): { kind: SurpriseKind; title: string; text: string; calm: boolean } | null {
  const st = surpriseState(room, now);
  if (!st) return null;
  const t = SURPRISE_TEXT[st.kind];
  return { kind: st.kind, title: st.calm ? '평소 무대로!' : `이변 라운드! ${t.title}`, text: st.calm && t.calm ? t.calm : t.rule, calm: st.calm };
}
