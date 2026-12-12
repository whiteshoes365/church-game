import { gameSocket } from '../ws';
import { ArkAnimalIcon, ArkEggIcon } from './ArkAnimalIcon';
import { LEVEL_LABELS } from '../levels';
import type { ShopState } from '../protocol';

// 방주 동물 도감 탭: 지금 품은 알, 내 도감(12칸), 우리 반 방주, 따라다닐 동물 고르기
export function ArkTab({ shop, roomId }: { shop: ShopState; roomId?: string }) {
  const { ark, species, classArk } = shop;
  const have = new Set(ark.collected.map((c) => c.species));
  const nameOf = (id: string | null) => species.find((s) => s.id === id)?.name ?? '';
  const owners = new Map(classArk.species.map((s) => [s.id, s.owners]));

  return (
    <div className="ark-body">
      <section className="ark-egg-box">
        {ark.complete ? (
          <>
            <div className="ark-egg-art">
              <ArkAnimalIcon species="dove" size={72} />
            </div>
            <div className="ark-egg-text">
              <b>도감 완성!</b>
              <p>동물 {species.length}쌍이 모두 방주에 탔어요. 정말 꾸준히 왔네요!</p>
            </div>
          </>
        ) : (
          <>
            <div className="ark-egg-art">
              <ArkEggIcon progress={ark.eggProgress} per={ark.weeksPerEgg} size={76} />
            </div>
            <div className="ark-egg-text">
              <b>
                {ark.eggProgress === 0 && ark.attendCount === 0
                  ? '처음 출석하면 방주 알을 받아요'
                  : ark.eggProgress === 0
                    ? '다음 출석 때 새 알을 받아요'
                    : `알이 자라는 중 · ${ark.eggProgress}/${ark.weeksPerEgg}주`}
              </b>
              <div className="ark-steps" aria-label={`출석 ${ark.weeksPerEgg}주면 부화`}>
                {Array.from({ length: ark.weeksPerEgg }, (_, i) => (
                  <span key={i} className={`ark-step ${i < ark.eggProgress ? 'on' : ''}`} />
                ))}
              </div>
              <p>
                출석 {ark.weeksToHatch}주만 더 하면 <b>{nameOf(ark.next)}</b> 한 쌍이 태어나요.
              </p>
              <label className="ark-pick">
                <span>알 속 동물 고르기</span>
                <select
                  className="input input-sm"
                  value={ark.next ?? ''}
                  onChange={(e) => gameSocket.send('arkNext', { roomId, speciesId: e.target.value })}
                >
                  {species
                    .filter((s) => !have.has(s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </>
        )}
      </section>

      <section>
        <h3 className="shop-section-title">
          내 방주 도감 <small className="ark-count">{have.size}/{species.length}쌍</small>
        </h3>
        <div className="ark-grid">
          {species.map((s) => {
            const got = have.has(s.id);
            const following = ark.follow === s.id;
            return (
              <div key={s.id} className={`ark-card ${got ? 'got' : 'empty'} ${following ? 'following' : ''}`}>
                <div className="ark-pair">
                  <ArkAnimalIcon species={s.id} size={44} silhouette={!got} />
                  <ArkAnimalIcon species={s.id} size={44} silhouette={!got} />
                </div>
                <div className="ark-name">{got ? s.name : '???'}</div>
                {got ? (
                  <>
                    <div className="ark-note">{s.note}</div>
                    <button
                      className={`btn btn-sm shop-btn ark-follow-btn ${following ? 'btn-primary' : ''}`}
                      onClick={() => gameSocket.send('arkFollow', { roomId, speciesId: following ? null : s.id })}
                    >
                      {following ? '동행 중 · 끄기' : '같이 다니기'}
                    </button>
                  </>
                ) : (
                  <div className="ark-note">{ark.next === s.id ? '지금 알 속에 있어요' : '출석으로 만나요'}</div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="ark-class">
        <h3 className="shop-section-title">
          우리 반 방주 <small className="ark-count">{classArk.filled}/{classArk.total}종</small>
        </h3>
        <p className="fine-print">우리 반 친구 중 한 명이라도 만난 동물은 반 방주에 타요. 같이 채워 봐요!</p>
        <div className="ark-class-row">
          {species.map((s) => {
            const n = owners.get(s.id) ?? 0;
            return (
              <span key={s.id} className={`ark-class-cell ${n > 0 ? 'on' : ''}`} title={n > 0 ? `${s.name} · ${n}명` : '아직 없어요'}>
                <ArkAnimalIcon species={s.id} size={30} silhouette={n === 0} />
                {n > 0 && <small>{n}</small>}
              </span>
            );
          })}
        </div>
      </section>

      <p className="fine-print">방주 동물은 출석으로만 태어나요. 달란트로 사거나 뽑는 게 아니에요. 같이 다니는 동물은 꾸미기라 점수에는 영향이 없어요.</p>
    </div>
  );
}

function formatDay(at: number): string {
  return new Date(at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
}

// 내 기록 탭: 처음부터 지금까지 쌓인 기록 (매주 사라지지 않아요)
export function RecordTab({ shop }: { shop: ShopState }) {
  const r = shop.record;
  const st = r.stats;
  const rate = st.questions > 0 ? Math.round((st.correct / st.questions) * 100) : 0;
  const tiles: { label: string; value: string; sub?: string }[] = [
    { label: '출석', value: `${r.attendCount}주`, sub: r.firstWeekLabel ? `${r.firstWeekLabel} 주부터` : undefined },
    { label: '연속 출석', value: r.streak > 0 ? `${r.streak}주` : '-', sub: r.badge?.label },
    { label: '함께한 게임', value: `${st.games}판`, sub: st.perfect > 0 ? `만점 ${st.perfect}번` : undefined },
    { label: '맞힌 문제', value: `${st.correct}개`, sub: st.questions > 0 ? `${st.questions}문제 중 ${rate}%` : undefined },
    { label: '모은 달란트', value: `${st.earned}개`, sub: `지금 지갑 ${shop.balance}개` },
    { label: '방주 동물', value: `${shop.ark.collected.length}쌍`, sub: `${shop.species.length}쌍 중` },
  ];
  return (
    <div className="record-body">
      <p className="fine-print">처음 온 날부터 지금까지 쌓인 기록이에요. 주가 바뀌어도 사라지지 않아요.</p>
      <div className="record-tiles">
        {tiles.map((t) => (
          <div key={t.label} className="record-tile">
            <span className="record-label">{t.label}</span>
            <b className="record-value">{t.value}</b>
            {t.sub && <small className="record-sub">{t.sub}</small>}
          </div>
        ))}
      </div>
      <h3 className="shop-section-title">최근 게임</h3>
      {r.history.length === 0 ? (
        <p className="subtitle">아직 끝까지 함께한 게임이 없어요.</p>
      ) : (
        <ul className="record-history">
          {r.history.map((h, i) => (
            <li key={`${h.at}-${i}`}>
              <span className="record-day">{formatDay(h.at)}</span>
              <span className="record-room">
                {h.roomTitle || '게임'}
                {h.level ? <small> · {LEVEL_LABELS[h.level]}</small> : null}
              </span>
              <b className="record-score">
                {h.score}/{h.total}
              </b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
