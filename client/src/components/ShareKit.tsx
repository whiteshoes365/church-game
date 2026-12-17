import { useState } from 'react';
import type { RoomSnapshot } from '../protocol';
import { hashUrl, joinQrUrl, joinTextUrl } from '../joinLink';
import { QrCode } from './QrCode';
import '../styles/viral-kit.css';

interface Props {
  room: RoomSnapshot;
  compact?: boolean;
  dark?: boolean;
}

function todayKoreanDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}.${m}.${day}`;
}

function buildInviteMessage(room: RoomSnapshot, includePin: boolean): string {
  const church = room.churchName && room.churchName !== '송출 PC' ? `[${room.churchName}] ` : '';
  const url =
    includePin && room.joinPath
      ? joinQrUrl(room)
      : room.joinPathNoPin
        ? hashUrl(room.joinPathNoPin)
        : joinQrUrl(room) ?? window.location.href;
  const lines = [`${church}${room.title} 🎉`];
  if (room.welcomeMessage) lines.push(`"${room.welcomeMessage}"`);
  if (url) lines.push(`👉 입장 링크: ${url}`);
  if (room.joinCode) lines.push(`🔑 방 코드: ${room.joinCode}`);
  if (includePin && room.pin) lines.push(`🔢 방 PIN: ${room.pin}`);
  lines.push('설치·가입 없이 링크 누르면 바로 참여할 수 있어요!');
  return lines.join('\n');
}

function buildResultRecapMessage(room: RoomSnapshot): string {
  const church = room.churchName && room.churchName !== '송출 PC' ? room.churchName : '우리 교회';
  const sorted = [...room.players].sort((a, b) => b.score - a.score);
  const top3 = sorted.slice(0, 3);
  const final = room.finalResult;
  const lines: string[] = [
    `🏆 [${church}] ${room.title} 결과 요약 (${todayKoreanDate()})`,
    `👥 참여 인원: ${room.players.length}명${room.practiceMode ? ' (혼자 체험 모드)' : ''}`,
  ];

  if (final?.team) {
    const winners = final.team.teams.filter((t) => final.team!.winnerTeamIds.includes(t.id));
    if (winners.length > 0) {
      const label = final.team.tie ? '무승부' : '우승 팀';
      lines.push(`🚩 ${label}: ${winners.map((w) => `${w.name}(평균 ${w.average}점)`).join(', ')}`);
    }
  }

  if (final?.mvpIds && final.mvpIds.length > 0) {
    const mvpNames = room.players.filter((p) => final.mvpIds.includes(p.id)).map((p) => p.nickname);
    if (mvpNames.length > 0) lines.push(`👑 MVP: ${mvpNames.join(', ')}`);
  }

  if (top3.length > 0) {
    const medals = ['🥇', '🥈', '🥉'];
    lines.push('📊 상위 점수 (닉네임):');
    top3.forEach((p, idx) => {
      lines.push(`  ${medals[idx] ?? `${idx + 1}.`} ${p.nickname} — ${p.score}점`);
    });
  }

  const bestStreak = final?.topStreaks?.[0];
  if (bestStreak && bestStreak.bestStreak >= 2) {
    lines.push(`🔥 최고 연속 정답: ${bestStreak.nickname} (${bestStreak.bestStreak}연속!)`);
  }

  if (room.classArk) {
    lines.push(`🚢 우리 반 방주 도감: ${room.classArk.filled} / ${room.classArk.total}종`);
  }

  lines.push('— 교회학교 3D OX 퀴즈 (닉네임 기준 요약)');
  return lines.join('\n');
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawResultCardPng(room: RoomSnapshot): string {
  const size = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const fontSans = `'Galmuri11', 'Pretendard', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;

  // 1) Sky grid backdrop
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#bfe3f7');
  grad.addColorStop(1, '#eef7fc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(49, 130, 246, 0.12)';
  ctx.lineWidth = 2;
  for (let p = 0; p < size; p += 48) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // 2) Main stone card frame
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(46, 46, size - 92, size - 92);
  ctx.fillStyle = '#f8f5ec';
  ctx.fillRect(54, 54, size - 108, size - 108);

  // Stained-glass top accent bar
  const barColors = ['#3182f6', '#45b35c', '#f5c518', '#e2483d'];
  const segW = (size - 108) / barColors.length;
  barColors.forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.fillRect(54 + idx * segW, 54, segW + 1, 18);
  });

  // 3) Header: Church pill + Date + Room Title
  const church = room.churchName && room.churchName !== '송출 PC' ? room.churchName : '우리 교회';
  ctx.font = `700 28px ${fontSans}`;
  const pillText = `${church} · ${todayKoreanDate()}`;
  const pillW = Math.min(size - 200, Math.max(280, ctx.measureText(pillText).width + 64));
  const pillX = (size - pillW) / 2;
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(pillX, 108, pillW, 56);
  ctx.fillStyle = '#3182f6';
  ctx.fillRect(pillX + 4, 112, pillW - 8, 48);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, size / 2, 136);

  ctx.fillStyle = '#0d1117';
  ctx.font = `800 50px ${fontSans}`;
  const displayTitle = room.title.length > 18 ? `${room.title.slice(0, 17)}…` : room.title;
  ctx.fillText(displayTitle, size / 2, 224);

  ctx.fillStyle = '#5a6472';
  ctx.font = `700 26px ${fontSans}`;
  ctx.fillText(`참여 ${room.players.length}명 · OX 퀴즈 결과`, size / 2, 276);

  // 4) Center stage: Winning Team OR Top-3 Podium
  const final = room.finalResult;
  const sorted = [...room.players].sort((a, b) => b.score - a.score);

  if (final?.team && final.team.teams.length > 0) {
    const teamsSorted = [...final.team.teams].sort((a, b) => b.average - a.average);
    const winners = teamsSorted.filter((t) => final.team!.winnerTeamIds.includes(t.id));
    const bannerLabel = final.team.tie
      ? `🤝 무승부! ${winners.map((w) => w.name).join(' · ')}`
      : `🏆 우승 팀: ${winners.map((w) => w.name).join(' · ')}`;

    ctx.fillStyle = '#0d1117';
    ctx.fillRect(110, 324, size - 220, 88);
    ctx.fillStyle = '#f5c518';
    ctx.fillRect(116, 330, size - 232, 76);
    ctx.fillStyle = '#0d1117';
    ctx.font = `800 36px ${fontSans}`;
    ctx.fillText(bannerLabel, size / 2, 368);

    const maxAvg = Math.max(1, ...teamsSorted.map((t) => t.average));
    teamsSorted.slice(0, 4).forEach((t, idx) => {
      const y = 452 + idx * 88;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0d1117';
      ctx.lineWidth = 4;
      ctx.fillRect(110, y, size - 220, 68);
      ctx.strokeRect(110, y, size - 220, 68);

      const barW = Math.max(24, ((size - 228) * t.average) / maxAvg);
      ctx.fillStyle = t.color;
      ctx.globalAlpha = 0.24;
      ctx.fillRect(114, y + 4, barW, 60);
      ctx.globalAlpha = 1;

      ctx.fillStyle = t.color;
      ctx.fillRect(114, y + 4, 18, 60);

      ctx.fillStyle = '#0d1117';
      ctx.font = `800 28px ${fontSans}`;
      ctx.textAlign = 'left';
      ctx.fillText(`${t.name} (${t.size}명)`, 152, y + 35);

      ctx.textAlign = 'right';
      ctx.fillText(`평균 ${t.average}점 · 합계 ${t.total}점`, size - 134, y + 35);
    });
    ctx.textAlign = 'center';
  } else {
    // 3-tier podium: 2nd (left), 1st (center), 3rd (right)
    const podiumSlots = [
      { idx: 1, x: 130, w: 244, h: 210, color: '#b8c2cc', medal: '🥈 2등' },
      { idx: 0, x: 418, w: 244, h: 285, color: '#f5c518', medal: '👑 1등 MVP' },
      { idx: 2, x: 706, w: 244, h: 170, color: '#d58c44', medal: '🥉 3등' },
    ];
    const baseY = 768;

    podiumSlots.forEach((slot) => {
      const player = sorted[slot.idx];
      const topY = baseY - slot.h;
      // Block pedestal
      ctx.fillStyle = '#0d1117';
      ctx.fillRect(slot.x, topY, slot.w, slot.h);
      ctx.fillStyle = slot.color;
      ctx.fillRect(slot.x + 6, topY + 6, slot.w - 12, slot.h - 12);
      // Top highlight
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(slot.x + 6, topY + 6, slot.w - 12, 16);

      // Medal label inside pedestal
      ctx.fillStyle = '#0d1117';
      ctx.font = `800 28px ${fontSans}`;
      ctx.fillText(slot.medal, slot.x + slot.w / 2, topY + 56);

      if (player) {
        ctx.font = `800 34px ${fontSans}`;
        ctx.fillText(`${player.score}점`, slot.x + slot.w / 2, topY + 110);

        // Name plate above pedestal
        const name = player.nickname.length > 9 ? `${player.nickname.slice(0, 8)}…` : player.nickname;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0d1117';
        ctx.lineWidth = 4;
        roundRect(ctx, slot.x + 8, topY - 76, slot.w - 16, 58, 0);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0d1117';
        ctx.font = `800 30px ${fontSans}`;
        ctx.fillText(name, slot.x + slot.w / 2, topY - 47);
      } else {
        ctx.fillStyle = 'rgba(13,17,23,0.45)';
        ctx.font = `700 24px ${fontSans}`;
        ctx.fillText('-', slot.x + slot.w / 2, topY + 110);
      }
    });
  }

  // 5) Highlight chips row (streak, class ark)
  const chips: string[] = [];
  const topStreak = final?.topStreaks?.[0];
  if (topStreak && topStreak.bestStreak >= 2) {
    chips.push(`🔥 최고 연속: ${topStreak.nickname} (${topStreak.bestStreak}연속)`);
  }
  if (room.classArk) {
    chips.push(`🚢 우리 반 방주 ${room.classArk.filled}/${room.classArk.total}종`);
  }
  if (chips.length === 0) {
    chips.push(`⭐ 총 ${final?.totalQuestions ?? room.questionCount ?? 10}문제 완주!`);
  }

  const chipLine = chips.join('   ·   ');
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(110, 816, size - 220, 72);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(114, 820, size - 228, 64);
  ctx.fillStyle = '#1c2330';
  ctx.font = `700 26px ${fontSans}`;
  ctx.fillText(chipLine, size / 2, 852);

  // 6) Footer branding with O/X badges
  ctx.fillStyle = '#45b35c';
  ctx.fillRect(110, 926, 46, 46);
  ctx.strokeStyle = '#0d1117';
  ctx.lineWidth = 4;
  ctx.strokeRect(110, 926, 46, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 28px ${fontSans}`;
  ctx.fillText('O', 133, 950);

  ctx.fillStyle = '#e2483d';
  ctx.fillRect(166, 926, 46, 46);
  ctx.strokeRect(166, 926, 46, 46);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('X', 189, 950);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#384354';
  ctx.font = `700 24px ${fontSans}`;
  ctx.fillText('교회학교 3D OX 퀴즈', 230, 949);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5a6472';
  ctx.font = `700 22px ${fontSans}`;
  ctx.fillText('설치·가입 없이 무료로 함께해요', size - 110, 949);

  return canvas.toDataURL('image/png');
}

export function ShareKit({ room, compact = false, dark = false }: Props) {
  const [includePin, setIncludePin] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [posterOpen, setPosterOpen] = useState(false);

  const qrUrl = joinQrUrl(room);
  const textUrl = joinTextUrl(room);
  const finished = room.status === 'finished';

  function notify(msg: string) {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 2500);
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(buildInviteMessage(room, includePin));
      notify(includePin ? '카톡 초대 문구(PIN 포함)를 복사했어요!' : '카톡 초대 문구를 복사했어요!');
    } catch {
      notify('복사에 실패했어요. 브라우저 권한을 확인해 주세요.');
    }
  }

  async function copyResultRecap() {
    try {
      await navigator.clipboard.writeText(buildResultRecapMessage(room));
      notify('결과 요약을 복사했어요! 학부모·교사 카톡방에 붙여 넣으세요.');
    } catch {
      notify('복사에 실패했어요.');
    }
  }

  function downloadResultPng() {
    const dataUrl = drawResultCardPng(room);
    if (!dataUrl) {
      notify('결과 이미지를 만들지 못했어요.');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `church-ox-result-${todayKoreanDate().replace(/\./g, '')}.png`;
    a.click();
    notify('결과 카드(1080×1080 PNG)를 저장했어요!');
  }

  const posterQr =
    includePin && qrUrl
      ? qrUrl
      : room.joinPathNoPin
        ? hashUrl(room.joinPathNoPin)
        : qrUrl;

  return (
    <>
      <div className={`share-kit ${dark ? 'dark' : ''}`}>
        <div className="share-kit-head">
          <b>{finished ? '🎉 결과 카톡 공유 · 저장' : '💬 카톡 초대 · 인쇄용 QR'}</b>
          {!finished && room.pin && (
            <label className="share-pin-toggle">
              <input type="checkbox" checked={includePin} onChange={(e) => setIncludePin(e.target.checked)} />
              <span>방 PIN 포함</span>
            </label>
          )}
        </div>

        <div className="share-kit-actions">
          {finished ? (
            <>
              <button type="button" className="btn btn-sm vk-btn-kakao" onClick={copyResultRecap}>
                💬 결과 카톡 복사
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={downloadResultPng}>
                🖼 결과 카드 저장 (PNG)
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sm vk-btn-kakao" onClick={copyInvite}>
                💬 카톡 초대 복사
              </button>
              {posterQr && (
                <button type="button" className="btn btn-sm" onClick={() => setPosterOpen(true)}>
                  🖨 인쇄용 QR 포스터
                </button>
              )}
            </>
          )}
        </div>

        {!compact && finished && posterQr && (
          <div className="share-kit-actions">
            <button type="button" className="btn btn-sm" onClick={copyInvite}>
              초대 문구 복사
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setPosterOpen(true)}>
              인쇄용 QR 포스터
            </button>
          </div>
        )}

        {feedback && <p className="share-kit-feedback">{feedback}</p>}
      </div>

      {posterOpen && posterQr && (
        <div className="qr-poster-backdrop" role="dialog" aria-modal="true" aria-label="인쇄용 QR 포스터">
          <div className="qr-poster-dialog qr-poster-print-root">
            <div className="qr-poster-sheet">
              <span className="qr-poster-church">{room.churchName && room.churchName !== '송출 PC' ? room.churchName : '우리 교회'}</span>
              <h2 className="qr-poster-title">{room.title}</h2>
              {room.welcomeMessage && <p className="qr-poster-welcome">“{room.welcomeMessage}”</p>}

              <QrCode value={posterQr} label="인쇄용 학생 입장 QR" className="qr-poster-code" />

              {textUrl && <p className="join-text-url" style={{ margin: 0 }}>{textUrl}</p>}

              <div className="qr-poster-codes">
                {room.joinCode && (
                  <div className="qr-poster-code-pill">
                    <span>방 코드</span>
                    <strong>{room.joinCode}</strong>
                  </div>
                )}
                {room.pin && (
                  <div className="qr-poster-code-pill">
                    <span>학생 입장 PIN</span>
                    <strong>{room.pin}</strong>
                  </div>
                )}
              </div>

              <ol className="qr-poster-steps">
                <li>
                  <b>1단계.</b> 휴대폰 카메라로 위 QR 코드를 찍어요 (앱 설치·회원가입 없음!)
                </li>
                <li>
                  <b>2단계.</b> 내 닉네임과 귀여운 3D 아바타를 골라 입장해요
                </li>
                <li>
                  <b>3단계.</b> 문제가 나오면 O / X 구역으로 신나게 달려가요!
                </li>
              </ol>

              <p className="qr-poster-foot">교회학교 3D OX 퀴즈 · 실명·연락처를 받지 않는 안전한 예배 활동</p>
            </div>

            <div className="qr-poster-actions">
              <button type="button" className="btn btn-sm" onClick={() => setPosterOpen(false)}>
                닫기
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()}>
                🖨 인쇄하기 (A4)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
