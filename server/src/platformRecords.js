// 여러 교회 공개용: 게임 기록(출석·달란트·게임·방주/꾸미기)을 church_platform 표에 옮겨 적기.
//
// 쉬운 설명
// - 게임은 지금처럼 "반 코드" 기록(records.js)에 먼저 저장한다. 계산 규칙(달란트, 주간 상한, 방주)은 그대로.
// - 선생님 화면(/teacher)에서 반마다 "게임 반 코드"를 받을 수 있다. 그 코드로 저장되는 반 기록은
//   여기서 같은 내용을 공개용 DB의 그 반 표에도 적는다 (출석 attendance, 달란트 talent_ledger,
//   게임 games·game_players, 누적·꾸미기·방주 student_progress, 시범 이용 횟수 church_usage).
// - 학생은 명부의 이름과 게임 닉네임이 같을 때만 연결한다 (띄어쓰기·대소문자는 무시).
//   명부에 없는 닉네임은 옮기지 않고, 선생님 화면에 "명부에 없는 이름"으로 보여 준다. 명부에 넣으면 그때 옮긴다.
// - 시범 교회는 끝까지 마친 게임 한 판을 1회로 센다. 무료 횟수를 다 쓰면 그 반 코드로는 새 게임을 시작할 수 없다.
// - 옮겨 적기는 뒤에서 한다. 실패하면 조금 쉬었다 다시 하고, 그래도 안 되면 다음 저장 때 또 한다.
//   같은 줄을 두 번 적어도 DB가 하나만 남긴다(겹치면 건너뜀). 게임 진행은 이 작업을 기다리지 않는다.
import { db, platformEnabled } from './platformDb.js';
import { nickKey } from './records.js';

const LINK_FRESH_MS = 60_000; // 반 연결·명부 정보를 다시 읽는 간격
const ROSTER_RECHECK_MS = 15_000; // 명부에 없는 이름이 보이면 이 간격으로 명부를 다시 확인
const FLUSH_DELAY_MS = 300; // 저장이 몰리면 잠깐 모았다가 한 번에
const RETRY_DELAYS_MS = [1000, 5000, 15000];
const BATCH = 500;

const KIND_MAP = { game: 'game', team: 'team', manual: 'manual', shop: 'shop', streak: 'attendance', attendance: 'attendance', mvp: 'mvp' };
const VIA = new Set(['join', 'game', 'teacher']);

const links = new Map(); // code -> { linked, at, classId, churchId, plan, freeLimit, students: Map<nickKey, studentId> }
const loading = new Map(); // code -> Promise
const churchUsed = new Map(); // churchId -> 이번 서버가 아는 시범 사용 횟수
const syncs = new Map(); // code -> 옮겨 적기 상태
let delays = RETRY_DELAYS_MS;

const q = encodeURIComponent;
const iso = (ms) => new Date(Number(ms) || Date.now()).toISOString();

function chunks(list, size = BATCH) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// ---- 반 코드 → 공개용 반 연결 ----
async function loadLink(code) {
  const rows = await db({
    path: `classes?select=id,church_id,churches(plan,free_uses_limit)&game_code=eq.${q(code)}`,
  });
  const cls = rows?.[0];
  if (!cls) {
    const link = { linked: false, at: Date.now() };
    links.set(code, link);
    return link;
  }
  const [students, usage] = await Promise.all([
    db({ path: `students?select=id,display_name&class_id=eq.${q(cls.id)}` }),
    db({ path: `church_usage?select=game_id&church_id=eq.${q(cls.church_id)}` }),
  ]);
  const map = new Map();
  for (const s of students || []) map.set(nickKey(s.display_name), s.id);
  churchUsed.set(cls.church_id, Math.max(churchUsed.get(cls.church_id) || 0, usage?.length || 0));
  const link = {
    linked: true,
    at: Date.now(),
    classId: cls.id,
    churchId: cls.church_id,
    plan: cls.churches?.plan || 'trial',
    freeLimit: Number(cls.churches?.free_uses_limit ?? 10),
    students: map,
  };
  links.set(code, link);
  return link;
}

async function getLink(code, { force = false } = {}) {
  const cached = links.get(code);
  if (!force && cached && Date.now() - cached.at < LINK_FRESH_MS) return cached;
  if (loading.has(code)) return loading.get(code);
  const p = loadLink(code).finally(() => loading.delete(code));
  loading.set(code, p);
  return p;
}

// 방을 반에 연결하거나 반 장부를 열 때 미리 불러 둔다 (게임 시작 검사가 기다리지 않게). 실패해도 조용히.
export function preloadPlatformLink(code) {
  if (!platformEnabled() || !code) return Promise.resolve();
  return getLink(code).then(
    () => {},
    () => {},
  );
}

// 게임을 시작해도 되는지 (동기). 막아야 하면 학생·선생님이 읽을 이유를 돌려준다.
export function startBlockMessage(code) {
  if (!platformEnabled() || !code) return null;
  const link = links.get(code);
  if (!link) {
    preloadPlatformLink(code);
    return null;
  }
  if (!link.linked) return null;
  if (link.plan === 'paused') return '이 교회는 지금 이용이 멈춰 있어요. 운영자에게 문의해 주세요.';
  if (link.plan === 'trial' && (churchUsed.get(link.churchId) || 0) >= link.freeLimit) {
    return `이 교회의 무료 시범 ${link.freeLimit}회를 모두 썼어요. 계속 쓰려면 운영자에게 문의해 주세요.`;
  }
  return null;
}

// ---- 반 기록이 저장될 때마다 (records.js 가 부름) ----
export function onGroupSaved(group) {
  if (!platformEnabled() || !group?.code) return;
  let s = syncs.get(group.code);
  if (!s) {
    s = {
      group,
      dirty: false,
      running: null,
      timer: null,
      sentGames: new Set(),
      sentLedger: new Set(),
      sentAttendance: new Map(), // studentId -> Set<week>
      sentProgress: new Map(), // studentId -> JSON
      unmatched: new Set(),
      rosterCheckedAt: 0,
    };
    syncs.set(group.code, s);
  }
  s.group = group;
  s.dirty = true;
  schedule(group.code, s, FLUSH_DELAY_MS);
}

function schedule(code, s, ms) {
  if (s.running || s.timer) return;
  s.timer = setTimeout(() => {
    s.timer = null;
    s.running = run(code, s).finally(() => {
      s.running = null;
      if (s.dirty && !s.gaveUp) schedule(code, s, FLUSH_DELAY_MS);
      s.gaveUp = false;
    });
  }, ms);
  s.timer.unref?.();
}

async function run(code, s) {
  while (s.dirty) {
    s.dirty = false;
    let ok = false;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        await flushOnce(code, s);
        ok = true;
        break;
      } catch (err) {
        if (attempt < delays.length) await new Promise((r) => setTimeout(r, delays[attempt]));
        else console.error(`[platform] 반 기록 옮겨 적기 실패 (다음 저장 때 다시): ${err.message}`);
      }
    }
    if (!ok) {
      s.dirty = true; // 다음 저장 때 다시
      s.gaveUp = true;
      return;
    }
  }
}

async function flushOnce(code, s) {
  let link = await getLink(code);
  if (!link.linked) return;
  const group = s.group;
  const members = Object.entries(group.members || {});
  // 명부에 없는 닉네임이 있으면, 그새 선생님이 명부에 넣었을 수 있으니 가끔 다시 확인한다.
  if (members.some(([key]) => !link.students.has(key)) && Date.now() - s.rosterCheckedAt > ROSTER_RECHECK_MS) {
    s.rosterCheckedAt = Date.now();
    link = await getLink(code, { force: true });
    if (!link.linked) return;
  }
  const sid = (key) => link.students.get(key) || null;
  s.unmatched = new Set(members.filter(([key]) => !sid(key)).map(([, m]) => m.nickname));

  // 1) 게임 (달란트 줄이 게임을 가리키므로 먼저)
  const newGames = (group.games || []).filter((g) => g?.id && !s.sentGames.has(g.id));
  if (newGames.length) {
    for (const part of chunks(newGames)) {
      await db({
        method: 'POST',
        path: 'games?on_conflict=id',
        body: part.map((g) => ({
          id: g.id,
          church_id: link.churchId,
          class_id: link.classId,
          week_id: g.week,
          room_title: String(g.roomTitle || '').slice(0, 60),
          level: g.level || null,
          total_questions: Math.max(0, Number(g.totalQuestions) || 0),
          team: g.team || null,
          played_at: iso(g.at),
        })),
        prefer: 'return=minimal,resolution=ignore-duplicates',
      });
      const players = [];
      for (const g of part) {
        const mvp = new Set((g.mvpNicknames || []).map(nickKey));
        for (const p of g.players || []) {
          const id = sid(nickKey(p.nickname));
          if (!id) continue;
          players.push({
            game_id: g.id,
            student_id: id,
            score: Math.max(0, Number(p.score) || 0),
            team_id: p.teamId || null,
            mvp: mvp.has(nickKey(p.nickname)),
          });
        }
      }
      if (players.length) {
        await db({
          method: 'POST',
          path: 'game_players?on_conflict=game_id,student_id',
          body: players,
          prefer: 'return=minimal,resolution=ignore-duplicates',
        });
      }
      // 시범 이용 1회 = 끝까지 마친 게임 한 판. 새로 들어간 줄만 돌아오므로 그만큼만 센다.
      const counted = await db({
        method: 'POST',
        path: 'church_usage?on_conflict=church_id,game_id',
        body: part.map((g) => ({ church_id: link.churchId, game_id: g.id, counted_at: iso(g.at) })),
        prefer: 'return=representation,resolution=ignore-duplicates',
      });
      churchUsed.set(link.churchId, (churchUsed.get(link.churchId) || 0) + (counted?.length || 0));
      for (const g of part) s.sentGames.add(g.id);
    }
  }

  // 2) 달란트 장부 (명부에 있는 학생 것만. 없는 학생 줄은 나중에 명부에 들어오면 옮긴다)
  const ledger = (group.ledger || []).filter((e) => e?.id && !s.sentLedger.has(e.id) && sid(e.key));
  for (const part of chunks(ledger)) {
    await db({
      method: 'POST',
      path: 'talent_ledger?on_conflict=source_id',
      body: part.map((e) => ({
        source_id: e.id,
        student_id: sid(e.key),
        week_id: e.week,
        kind: KIND_MAP[e.kind] || 'manual',
        delta: Math.round(Number(e.delta) || 0),
        reason: String(e.reason || '').slice(0, 60),
        game_id: e.gameId && s.sentGames.has(e.gameId) ? e.gameId : null,
        created_at: iso(e.at),
      })),
      prefer: 'return=minimal,resolution=ignore-duplicates',
    });
    for (const e of part) s.sentLedger.add(e.id);
  }

  // 3) 출석 (새로 찍힌 주는 넣고, 선생님이 지운 주는 지운다)
  const addRows = [];
  const removals = [];
  for (const [key, m] of members) {
    const id = sid(key);
    if (!id) continue;
    const sent = s.sentAttendance.get(id) || new Set();
    const now = new Set(Object.keys(m.attendance || {}));
    for (const week of now) {
      if (sent.has(week)) continue;
      const a = m.attendance[week] || {};
      addRows.push({ student_id: id, week_id: week, via: VIA.has(a.via) ? a.via : 'join', marked_at: iso(a.at) });
    }
    for (const week of sent) if (!now.has(week)) removals.push([id, week]);
  }
  for (const part of chunks(addRows)) {
    await db({
      method: 'POST',
      path: 'attendance?on_conflict=student_id,week_id',
      body: part,
      prefer: 'return=minimal,resolution=ignore-duplicates',
    });
    for (const r of part) {
      if (!s.sentAttendance.has(r.student_id)) s.sentAttendance.set(r.student_id, new Set());
      s.sentAttendance.get(r.student_id).add(r.week_id);
    }
  }
  for (const [id, week] of removals) {
    await db({
      method: 'DELETE',
      path: `attendance?student_id=eq.${q(id)}&week_id=eq.${q(week)}`,
      prefer: 'return=minimal',
    });
    s.sentAttendance.get(id)?.delete(week);
  }

  // 4) 누적 기록·꾸미기·방주 (바뀐 학생만)
  const progress = [];
  for (const [key, m] of members) {
    const id = sid(key);
    if (!id) continue;
    const row = {
      student_id: id,
      stats: m.stats || {},
      cosmetics: { owned: m.owned || [], equipped: m.equipped || {} },
      ark: m.ark || {},
    };
    const snap = JSON.stringify(row);
    if (s.sentProgress.get(id) === snap) continue;
    progress.push({ row, snap });
  }
  for (const part of chunks(progress)) {
    const at = new Date().toISOString();
    await db({
      method: 'POST',
      path: 'student_progress?on_conflict=student_id',
      body: part.map((p) => ({ ...p.row, updated_at: at })),
      prefer: 'return=minimal,resolution=merge-duplicates',
    });
    for (const p of part) s.sentProgress.set(p.row.student_id, p.snap);
  }
}

// ---- 선생님 화면(platform.js)이 쓰는 것 ----

// 명부가 바뀌었을 때(학생 추가·이름 고침): 그 반 연결을 다시 읽고, 명부에 새로 들어온 학생 기록을 옮긴다.
export function forgetClassLink(classId) {
  for (const [code, link] of links) {
    if (link.classId !== classId) continue;
    link.at = 0;
    const s = syncs.get(code);
    if (s) {
      // 새로 명부에 들어온 학생의 지난 게임 점수도 넣도록 게임을 다시 보낸다 (이미 있는 줄은 DB 가 건너뜀).
      s.sentGames.clear();
      s.rosterCheckedAt = 0;
      s.dirty = true;
      schedule(code, s, FLUSH_DELAY_MS);
    }
  }
}

// 이 반 코드로 게임을 했지만 명부에 없는 닉네임 (선생님이 명부에 넣을 수 있게)
export function unmatchedNamesFor(classId) {
  for (const [code, link] of links) {
    if (link.classId === classId) return [...(syncs.get(code)?.unmatched || [])].sort();
  }
  return [];
}

// 시범 사용 횟수 (DB 에서 센 값과 이 서버가 아는 값 중 큰 쪽)
export async function churchUsageCount(churchId) {
  const rows = await db({ path: `church_usage?select=game_id&church_id=eq.${q(churchId)}` });
  const n = Math.max(rows?.length || 0, churchUsed.get(churchId) || 0);
  churchUsed.set(churchId, n);
  return n;
}

// 서버가 꺼질 때 남은 옮겨 적기를 마저 보낸다.
export async function flushPlatformRecords({ timeoutMs = 10000 } = {}) {
  const jobs = [];
  for (const [code, s] of syncs) {
    if (s.timer) {
      clearTimeout(s.timer);
      s.timer = null;
    }
    if (s.running) jobs.push(s.running);
    else if (s.dirty) {
      s.running = run(code, s).finally(() => (s.running = null));
      jobs.push(s.running);
    }
  }
  if (!jobs.length) return 0;
  const timeout = new Promise((r) => setTimeout(r, timeoutMs).unref?.());
  await Promise.race([Promise.allSettled(jobs), timeout]);
  return [...syncs.values()].filter((s) => s.dirty || s.running).length;
}

// 테스트용
export function _setRetryDelays(list) {
  delays = list;
}
