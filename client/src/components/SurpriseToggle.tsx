// 이변 라운드 켜기/끄기 줄. 진행자 화면과 선생님 리모컨의 준비 화면(대기·끝)에서만 보인다.
import type { RoomSnapshot } from '../protocol';
import { gameSocket } from '../ws';

export function SurpriseToggle({ room }: { room: RoomSnapshot }) {
  // 예전 서버(이 기능이 없는 서버)라면 room.surprise 가 없으니 줄을 숨긴다.
  if (!room.surprise) return null;
  const on = room.surprise.enabled;
  return (
    <div className="surprise-toggle">
      <div className="setup-row">
        <b>이변 라운드</b>
        <button
          type="button"
          className={`btn btn-sm ${on ? 'btn-primary' : ''}`}
          onClick={() => gameSocket.send('setSurpriseMode', { roomId: room.id, enabled: !on })}
        >
          {on ? '켜짐' : '꺼짐'}
        </button>
      </div>
      <p className="fine-print">
        {room.surprise.every}문제마다 한 번 얼음 바닥·구름 안개·젤리 바닥 중 하나가 나와요. 마지막 3초에는 바닥이 원래대로 돌아와요.
      </p>
    </div>
  );
}
