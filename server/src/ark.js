// 방주 동물 도감 (출석 알 → 부화 → 동행 동물)
//
// 규칙 (RESULT.md 에 문서화):
// - 출석한 주마다 알이 한 칸씩 자라요. 출석 3주가 모이면 알이 부화해서 동물 "한 쌍"이 태어나요.
//   노아의 방주처럼 한 쌍이 태어나면 도감의 그 동물 칸이 채워져요.
// - 무작위 뽑기·확률이 없어요. 알 속 동물은 학생이 직접 골라요(안 고르면 도감 순서대로 다음 동물).
// - 달란트로 살 수 없고 출석으로만 얻어요. 남의 동물을 가져가는 기능도 없어요.
// - 부화한 동물은 학생이 고른 한 마리가 아바타 옆을 따라다녀요(꾸미기 전용, 게임 점수와 무관).
// - 선생님이 출석을 지워도 이미 태어난 동물은 그대로 둬요(아이들 것을 뺏지 않기).
// 동물 모양은 전부 직접 만든 블록 도형이에요. 다른 게임의 캐릭터·그림을 쓰지 않아요.

export const ARK_RULES = {
  weeksPerEgg: 3, // 출석 몇 주마다 알 하나가 부화하는지
};

// 도감 순서 = 고르지 않았을 때 태어나는 순서. note 는 학생 화면에 보이는 한 줄 설명.
export const ARK_SPECIES = [
  { id: 'dove', name: '비둘기', note: '올리브 잎을 물고 방주로 돌아온 새 (창세기 8장)' },
  { id: 'sheep', name: '양', note: '"여호와는 나의 목자시니" (시편 23편)' },
  { id: 'lion', name: '사자', note: '다니엘을 해치지 못한 사자굴의 사자 (다니엘 6장)' },
  { id: 'camel', name: '낙타', note: '긴 사막길도 거뜬한 든든한 친구' },
  { id: 'cow', name: '소', note: '밭을 갈아 주는 부지런한 친구' },
  { id: 'rabbit', name: '토끼', note: '귀가 쫑긋, 깡충깡충 빠른 친구' },
  { id: 'elephant', name: '코끼리', note: '방주에서 가장 무거운 손님' },
  { id: 'giraffe', name: '기린', note: '방주 창문 밖을 제일 먼저 본 키다리' },
  { id: 'turtle', name: '거북', note: '느려도 끝까지 가는 친구' },
  { id: 'bear', name: '곰', note: '포근하고 힘센 친구' },
  { id: 'penguin', name: '펭귄', note: '추운 곳에서 온 뒤뚱뒤뚱 친구' },
  { id: 'zebra', name: '얼룩말', note: '줄무늬 옷을 입고 온 친구' },
];

const BY_ID = new Map(ARK_SPECIES.map((s) => [s.id, s]));

export function getSpecies(id) {
  return BY_ID.get(String(id)) || null;
}

function ensureArk(member) {
  member.ark ||= {};
  member.ark.hatched ||= []; // [{ species, at, week }] 태어난 순서대로
  return member.ark;
}

export function collectedIds(member) {
  return (member.ark?.hatched || []).map((h) => h.species);
}

function firstUncollected(collected) {
  const have = new Set(collected);
  return ARK_SPECIES.find((s) => !have.has(s.id))?.id || null;
}

// 지금 품고 있는 알에서 태어날 동물 (학생이 고른 것, 없으면 도감 순서대로 다음)
export function nextSpecies(member) {
  const collected = collectedIds(member);
  const chosen = member.ark?.next;
  if (chosen && getSpecies(chosen) && !collected.includes(chosen)) return chosen;
  return firstUncollected(collected);
}

// 출석 수에 맞춰 부화해야 할 알을 부화시킨다. 반환: 이번에 새로 태어난 동물 id 목록.
// 출석 기록만 보고 계산하므로, 이 기능이 생기기 전 출석도 그대로 알로 쳐 준다.
export function syncArk(member, { now = Date.now(), week = null } = {}) {
  const attendCount = Object.keys(member.attendance || {}).length;
  const due = Math.floor(attendCount / ARK_RULES.weeksPerEgg);
  const born = [];
  if (due <= (member.ark?.hatched?.length || 0)) return born;
  const ark = ensureArk(member);
  while (ark.hatched.length < due) {
    const species = nextSpecies(member);
    if (!species) break; // 도감 완성
    ark.hatched.push({ species, at: now, week });
    born.push(species);
    if (ark.next === species) delete ark.next;
  }
  // 처음 태어난 동물은 바로 따라다니게 (학생이 '혼자 다니기'를 고른 적이 없을 때만)
  if (born.length > 0 && !ark.follow) ark.follow = born[0];
  return born;
}

// 학생 화면에 보낼 내 도감 상태
export function arkView(member) {
  const collected = collectedIds(member);
  const attendCount = Object.keys(member.attendance || {}).length;
  const per = ARK_RULES.weeksPerEgg;
  const complete = collected.length >= ARK_SPECIES.length;
  // 이미 태어난 쌍 수만큼의 출석을 뺀 나머지가 지금 알의 진행도 (출석을 지운 경우 0 아래로 내려가지 않게)
  const progress = complete ? 0 : Math.max(0, Math.min(per - 1, attendCount - collected.length * per));
  const follow = member.ark?.follow && member.ark.follow !== 'none' && collected.includes(member.ark.follow) ? member.ark.follow : null;
  return {
    weeksPerEgg: per,
    attendCount,
    eggProgress: progress, // 0 ~ weeksPerEgg-1
    weeksToHatch: complete ? 0 : per - progress,
    next: complete ? null : nextSpecies(member),
    nextChosen: !!(member.ark?.next && member.ark.next === nextSpecies(member)),
    collected: (member.ark?.hatched || []).map((h) => ({ species: h.species, week: h.week || null })),
    follow,
    complete,
  };
}

// 학생이 알 속 동물을 고른다 (아직 없는 동물만)
export function chooseNext(member, speciesId) {
  const s = getSpecies(speciesId);
  if (!s) throw new Error('도감에 없는 동물이에요.');
  if (collectedIds(member).includes(s.id)) throw new Error(`${s.name}은(는) 이미 도감에 있어요. 다른 동물을 골라 주세요.`);
  ensureArk(member).next = s.id;
}

// 따라다닐 동물을 고른다. null 이면 혼자 다니기.
export function chooseFollow(member, speciesId) {
  const ark = ensureArk(member);
  if (speciesId === null || speciesId === undefined || speciesId === '' || speciesId === 'none') {
    ark.follow = 'none';
    return;
  }
  const s = getSpecies(speciesId);
  if (!s) throw new Error('도감에 없는 동물이에요.');
  if (!collectedIds(member).includes(s.id)) throw new Error(`${s.name}은(는) 아직 태어나지 않았어요.`);
  ark.follow = s.id;
}

export function followOf(member) {
  const f = member.ark?.follow;
  return f && f !== 'none' && collectedIds(member).includes(f) ? f : null;
}

// 반 전체 방주: 동물마다 몇 명이 모았는지
export function classArk(members) {
  const count = new Map(ARK_SPECIES.map((s) => [s.id, 0]));
  for (const m of members) for (const id of new Set(collectedIds(m))) if (count.has(id)) count.set(id, count.get(id) + 1);
  const species = ARK_SPECIES.map((s) => ({ id: s.id, owners: count.get(s.id) }));
  return { species, filled: species.filter((s) => s.owners > 0).length, total: ARK_SPECIES.length };
}
