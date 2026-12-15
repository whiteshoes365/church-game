// 선생님 로그인과 학생 명부(공개용) 검사. 진짜 Supabase 는 건드리지 않는다.
// 이 프로세스 안에 가짜 Supabase(로그인 확인 + PostgREST 흉내)를 띄우고, 실제 서버(index.js)를 거기에 연결해 확인한다.
//   1) 설정이 없으면 기능이 꺼져 있고, 예전 서비스는 그대로
//   2) 로그인 표가 틀리면 거절, 맞으면 선생님 확인
//   3) 교회 만들기 → 부서 → 반 → 보호자 동의 확인 → 학생 여러 명 넣기 → 고치기
//   4) 다른 교회 선생님은 남의 교회 명부를 읽거나 고칠 수 없음
//   5) 한 사람이 만들 수 있는 교회 수 제한, 같은 이름 막기
//   6) 서버 출력에 비밀 키가 나오지 않음
//   7) 게임 반 코드로 한 게임의 출석·달란트·점수·누적 기록이 공개용 표에 옮겨지고, 시범 횟수를 셈
// 사용법: node scripts/verify-platform.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_KEY = 'fake-service-key-never-print-0042';

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
  console.log(`  ok - ${message}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 가짜 Supabase ----
const USERS = {
  'tok-a': { id: '11111111-1111-4111-8111-111111111111', email: 'teacher-a@example.com' },
  'tok-b': { id: '22222222-2222-4222-8222-222222222222', email: 'teacher-b@example.com' },
};
const tables = {
  churches: [],
  church_staff: [],
  departments: [],
  classes: [],
  students: [],
  games: [],
  game_players: [],
  talent_ledger: [],
  attendance: [],
  student_progress: [],
  church_usage: [],
};
let ledgerSeq = 1;
const DEFAULTS = {
  churches: () => ({ id: randomUUID(), plan: 'trial', free_uses_limit: 10, created_at: new Date().toISOString() }),
  church_staff: () => ({ created_at: new Date().toISOString() }),
  departments: () => ({ id: randomUUID(), created_at: new Date().toISOString() }),
  classes: () => ({ id: randomUUID(), weekly_cap: 20, consent_confirmed_at: null, consent_confirmed_by: null, game_code: null, created_at: new Date().toISOString() }),
  students: () => ({ id: randomUUID(), grade: null, active: true, created_at: new Date().toISOString() }),
  games: () => ({ id: randomUUID() }),
  game_players: () => ({}),
  talent_ledger: () => ({ id: ledgerSeq++ }),
  attendance: () => ({}),
  student_progress: () => ({}),
  church_usage: () => ({}),
};
const UNIQUE = {
  church_staff: ['church_id', 'user_id'],
  departments: ['church_id', 'name'],
  classes: ['department_id', 'name'],
  students: ['class_id', 'display_name'],
  classes_code: ['game_code'],
  games: ['id'],
  game_players: ['game_id', 'student_id'],
  talent_ledger: ['source_id'],
  attendance: ['student_id', 'week_id'],
  student_progress: ['student_id'],
  church_usage: ['church_id', 'game_id'],
};
// 표마다 남은 FK 흉내: 학생·게임이 없는 줄은 거절
const FK = {
  game_players: (r) => tables.games.some((g) => g.id === r.game_id) && tables.students.some((s) => s.id === r.student_id),
  talent_ledger: (r) => tables.students.some((s) => s.id === r.student_id) && (!r.game_id || tables.games.some((g) => g.id === r.game_id)),
  attendance: (r) => tables.students.some((s) => s.id === r.student_id),
  student_progress: (r) => tables.students.some((s) => s.id === r.student_id),
  church_usage: (r) => tables.games.some((g) => g.id === r.game_id),
};
const WEEK = /^[0-9]{4}-W[0-9]{2}$/;
const seenKeys = new Set();

function filtersOf(params) {
  const f = [];
  for (const [k, v] of params) {
    if (v.startsWith('eq.')) f.push([k, v.slice(3)]);
    else if (v === 'is.null') f.push([k, null]);
  }
  return f;
}
const match = (row, filters) => filters.every(([k, v]) => (v === null ? row[k] == null : String(row[k]) === v));

function project(table, row, select) {
  if (!select || select === '*') return { ...row };
  const out = {};
  for (const part of select.match(/[a-z_]+\([^)]*\)|[a-z_]+/g)) {
    const emb = part.match(/^([a-z_]+)\(([^)]*)\)$/);
    if (emb) {
      const [, other, cols] = emb;
      const target = tables[other].find((r) => r.id === row[`${other === 'churches' ? 'church' : other}_id`]);
      out[other] = target ? Object.fromEntries(cols.split(',').map((c) => [c, target[c]])) : null;
    } else out[part] = row[part];
  }
  return out;
}

function pgError(res, status, code, message) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code, message }));
}

const fakeServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    seenKeys.add(req.headers.apikey);
    if (url.pathname === '/auth/v1/user') {
      const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
      const user = USERS[token];
      if (!user) return pgError(res, 401, 'bad_jwt', 'invalid');
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(user));
    }
    const m = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
    if (!m || !tables[m[1]]) return pgError(res, 404, 'PGRST205', 'no table');
    if (req.headers['accept-profile'] !== 'church_platform') return pgError(res, 406, 'PGRST106', 'schema');
    const table = m[1];
    const rows = tables[table];
    const filters = filtersOf(url.searchParams);
    const prefer = String(req.headers.prefer || '');
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    if (req.method === 'GET') {
      const select = url.searchParams.get('select');
      const out = rows.filter((r) => match(r, filters)).map((r) => project(table, r, select));
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
    }
    if (req.method === 'POST') {
      const list = Array.isArray(body) ? body : [body];
      const created = [];
      for (const input of list) {
        const row = { ...DEFAULTS[table](), ...input };
        if (table === 'classes' && !tables.departments.some((d) => d.id === row.department_id && d.church_id === row.church_id)) {
          return pgError(res, 409, '23503', 'fk');
        }
        if (table === 'students' && !tables.classes.some((c) => c.id === row.class_id && c.church_id === row.church_id)) {
          return pgError(res, 409, '23503', 'fk');
        }
        if (FK[table] && !FK[table](row)) return pgError(res, 409, '23503', 'fk');
        if (row.week_id !== undefined && !WEEK.test(row.week_id)) return pgError(res, 400, '23514', 'week');
        const keys = UNIQUE[table];
        const dup = keys && rows.find((r) => keys.every((k) => r[k] === row[k]));
        if (dup) {
          if (prefer.includes('ignore-duplicates')) continue;
          if (prefer.includes('merge-duplicates')) {
            Object.assign(dup, input);
            created.push(dup);
            continue;
          }
          return pgError(res, 409, '23505', 'duplicate');
        }
        rows.push(row);
        created.push(row);
      }
      return res
        .writeHead(201, { 'Content-Type': 'application/json' })
        .end(prefer.includes('return=minimal') ? '' : JSON.stringify(created));
    }
    if (req.method === 'PATCH') {
      const hit = rows.filter((r) => match(r, filters));
      if (table === 'classes' && body.game_code && tables.classes.some((c) => c.game_code === body.game_code)) {
        return pgError(res, 409, '23505', 'duplicate');
      }
      for (const r of hit) Object.assign(r, body);
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(hit));
    }
    if (req.method === 'DELETE') {
      const keep = rows.filter((r) => !match(r, filters));
      tables[table] = keep;
      return res.writeHead(204).end();
    }
    return pgError(res, 405, 'x', 'method');
  });
});
await new Promise((r) => fakeServer.listen(0, '127.0.0.1', r));
const FAKE_URL = `http://127.0.0.1:${fakeServer.address().port}`;

// ---- 실제 서버 띄우기 ----
async function startServer(extraEnv) {
  const port = 8900 + Math.floor(Math.random() * 90);
  const recordsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'platform-verify-'));
  const env = { ...process.env, PORT: String(port), RECORDS_DIR: recordsDir, ...extraEnv };
  delete env.SUPABASE_URL;
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  const child = spawn(process.execPath, ['server/src/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const state = { out: '' };
  child.stdout.on('data', (d) => (state.out += d));
  child.stderr.on('data', (d) => (state.out += d));
  for (let i = 0; i < 50 && !state.out.includes('listening'); i += 1) await sleep(100);
  if (!state.out.includes('listening')) throw new Error(`server did not start: ${state.out}`);
  return { port, child, state };
}

function client(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const buffer = [];
    ws.on('message', (raw) => buffer.push(JSON.parse(raw.toString())));
    ws.once('open', () =>
      resolve({
        ws,
        send: (type, payload = {}) => ws.send(JSON.stringify({ type, ...payload })),
        // 다음 응답(지정한 종류 또는 오류)을 기다린다.
        async next(type, timeoutMs = 5000) {
          const start = Date.now();
          while (Date.now() - start < timeoutMs) {
            const i = buffer.findIndex((m) => m.type === type || m.type === 'error');
            if (i !== -1) return buffer.splice(i, 1)[0];
            await sleep(10);
          }
          throw new Error(`timed out waiting for ${type}`);
        },
        clear: () => buffer.splice(0),
      }),
    );
    ws.once('error', reject);
  });
}

async function call(c, type, payload, expect, timeoutMs) {
  c.clear();
  c.send(type, payload);
  return c.next(expect, timeoutMs);
}

let off;
let on;
try {
  console.log('1) 설정이 없으면 꺼져 있음');
  off = await startServer({ PLATFORM_SUPABASE_URL: '', PLATFORM_SUPABASE_SERVICE_ROLE_KEY: '' });
  const c0 = await client(off.port);
  const r0 = await call(c0, 'teacherAuth', { accessToken: 'tok-a' }, 'teacherSession');
  assert(r0.type === 'error' && /준비 중/.test(r0.message), `설정이 없으면 선생님 로그인은 준비 중 안내: ${r0.message}`);
  const cfg0 = await call(c0, 'platformConfig', {}, 'platformConfig');
  assert(cfg0.enabled === false && !('publishableKey' in cfg0), '설정이 없으면 로그인 화면에 "꺼짐"만 알림');
  const bank = await call(c0, 'getQuestionBank', {}, 'questionBank');
  assert(bank.type === 'questionBank', '예전 기능(문제 은행)은 그대로 응답');
  c0.ws.close();

  console.log('2) 로그인 확인');
  on = await startServer({
    PLATFORM_SUPABASE_URL: FAKE_URL,
    PLATFORM_SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY,
    PLATFORM_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fake',
  });
  const a = await client(on.port);
  const cfg = await call(a, 'platformConfig', {}, 'platformConfig');
  assert(cfg.enabled === true && cfg.url === FAKE_URL && cfg.publishableKey === 'sb_publishable_fake', '로그인 화면에는 주소와 공개 키만 보냄');
  assert(!JSON.stringify(cfg).includes(FAKE_KEY), '로그인 화면에 비밀 키는 절대 보내지 않음');
  const b = await client(on.port);
  const anon = await client(on.port);
  let r = await call(a, 'teacherAuth', { accessToken: 'tok-wrong' }, 'teacherSession');
  assert(r.type === 'error' && /다시 로그인/.test(r.message), `틀린 로그인 표는 거절: ${r.message}`);
  r = await call(a, 'churchCreate', { name: '몰래교회' }, 'teacherSession');
  assert(r.type === 'error' && /로그인이 필요/.test(r.message), '로그인 전에는 교회를 못 만듦');
  r = await call(a, 'teacherAuth', { accessToken: 'tok-a' }, 'teacherSession');
  assert(r.type === 'teacherSession' && r.user.email === 'teacher-a@example.com' && r.churches.length === 0, '맞는 로그인 표면 선생님 확인, 아직 교회 없음');

  console.log('3) 교회 → 부서 → 반 → 동의 → 학생');
  a.clear();
  a.send('churchCreate', { name: '  새빛   교회 ' });
  r = await a.next('teacherSession');
  assert(r.type === 'teacherSession' && r.churches.length === 1 && r.churches[0].name === '새빛 교회' && r.churches[0].role === 'owner', '교회를 만들면 만든 사람이 관리자(owner), 공백 정리');
  assert(r.churches[0].plan === 'trial' && r.churches[0].freeUsesLimit === 10, '새 교회는 시범(무료 10회)');
  const churchA = r.churches[0].id;
  r = await a.next('roster');
  assert(r.churchId === churchA && r.departments.length === 0, '빈 명부를 받음');
  r = await call(a, 'departmentAdd', { churchId: churchA, name: '초등부' }, 'roster');
  assert(r.departments.length === 1 && r.departments[0].name === '초등부', '부서 추가');
  r = await call(a, 'departmentAdd', { churchId: churchA, name: '초등부' }, 'roster');
  assert(r.type === 'error' && /같은 이름/.test(r.message), '같은 부서 이름은 막음');
  const deptA = (await call(a, 'rosterGet', { churchId: churchA }, 'roster')).departments[0].id;
  r = await call(a, 'classAdd', { churchId: churchA, departmentId: deptA, name: '1반' }, 'roster');
  assert(r.classes.length === 1 && r.classes[0].consentConfirmed === false, '반 추가, 아직 동의 확인 전');
  const classA = r.classes[0].id;
  r = await call(a, 'studentsAdd', { churchId: churchA, classId: classA, names: ['민준'] }, 'roster');
  assert(r.type === 'error' && /보호자 동의/.test(r.message), '보호자 동의 확인 전에는 학생을 못 넣음');
  r = await call(a, 'classConsent', { churchId: churchA, classId: classA }, 'roster');
  assert(r.type === 'error', '동의 확인 표시(confirmed: true) 없이는 안 됨');
  r = await call(a, 'classConsent', { churchId: churchA, classId: classA, confirmed: true }, 'roster');
  assert(r.classes[0].consentConfirmed === true, '보호자 동의 확인 기록');
  r = await call(a, 'studentsAdd', { churchId: churchA, classId: classA, names: ['민준', ' 서연 ', '민준', '  '] }, 'roster');
  assert(r.students.length === 2 && r.students.map((s) => s.displayName).join(',') === '민준,서연', '여러 명 한 번에, 중복·빈칸은 빼고');
  r = await call(a, 'studentsAdd', { churchId: churchA, classId: classA, names: ['서연', '하준'] }, 'roster');
  assert(r.students.length === 3, '이미 있는 이름은 건너뛰고 새 이름만 추가');
  r = await call(a, 'studentsAdd', { churchId: churchA, classId: classA, names: ['가'.repeat(21)] }, 'roster');
  assert(r.type === 'error' && /20자/.test(r.message), '이름은 20자까지');
  const minjun = r.type === 'error' ? (await call(a, 'rosterGet', { churchId: churchA }, 'roster')).students[0] : null;
  r = await call(a, 'studentUpdate', { churchId: churchA, studentId: minjun.id, displayName: '민준이', grade: '3학년' }, 'roster');
  const updated = r.students.find((s) => s.id === minjun.id);
  assert(updated.displayName === '민준이' && updated.grade === '3학년', '학생 이름·학년 고치기');
  r = await call(a, 'studentUpdate', { churchId: churchA, studentId: minjun.id, active: false }, 'roster');
  assert(r.students.find((s) => s.id === minjun.id).active === false, '학생을 명부에서 쉬게(비활성) 하기 (지우지 않음)');

  console.log('4) 다른 교회 선생님은 못 봄');
  r = await call(anon, 'rosterGet', { churchId: churchA }, 'roster');
  assert(r.type === 'error' && /로그인이 필요/.test(r.message), '로그인 안 한 접속은 명부를 못 봄');
  r = await call(b, 'teacherAuth', { accessToken: 'tok-b' }, 'teacherSession');
  assert(r.churches.length === 0, 'B 선생님은 A 교회가 목록에 없음');
  r = await call(b, 'rosterGet', { churchId: churchA }, 'roster');
  assert(r.type === 'error' && /담당자가 아니에요/.test(r.message), 'B 는 A 교회 명부를 못 읽음');
  r = await call(b, 'studentsAdd', { churchId: churchA, classId: classA, names: ['침입'] }, 'roster');
  assert(r.type === 'error' && /담당자가 아니에요/.test(r.message), 'B 는 A 교회에 학생을 못 넣음');
  b.clear();
  b.send('churchCreate', { name: '소망교회' });
  const churchB = (await b.next('teacherSession')).churches[0].id;
  await b.next('roster');
  r = await call(b, 'studentUpdate', { churchId: churchB, studentId: minjun.id, displayName: '바꿈' }, 'roster');
  assert(r.type === 'error' && /찾지 못했어요/.test(r.message), 'B 가 자기 교회 이름으로 A 학생을 고치려 해도 안 됨');
  r = await call(b, 'classAdd', { churchId: churchB, departmentId: deptA, name: '몰래반' }, 'roster');
  assert(r.type === 'error', 'B 교회에 A 교회 부서로 반을 만들 수 없음');
  assert(tables.students.find((s) => s.id === minjun.id).display_name === '민준이', 'A 학생 이름은 그대로');

  console.log('5) 교회 수 제한');
  for (const name of ['둘째교회', '셋째교회']) {
    a.clear();
    a.send('churchCreate', { name });
    await a.next('roster');
  }
  r = await call(a, 'churchCreate', { name: '넷째교회' }, 'teacherSession');
  assert(r.type === 'error' && /3곳까지/.test(r.message), '한 사람이 만들 수 있는 교회는 3곳까지');

  console.log('7) 게임 기록을 공개용 표에 옮겨 적기');
  const waitUntil = async (fn, label, ms = 6000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      if (fn()) return true;
      await sleep(50);
    }
    throw new Error(`timed out: ${label}`);
  };
  r = await call(b, 'classGameCode', { churchId: churchA, classId: classA }, 'roster');
  assert(r.type === 'error' && /담당자가 아니에요/.test(r.message), 'B 는 A 교회 반의 게임 반 코드를 못 만듦');
  r = await call(a, 'classGameCode', { churchId: churchA, classId: classA }, 'roster');
  const gameCode = r.classes.find((c) => c.id === classA).gameCode;
  assert(/^[a-z0-9]{6}$/.test(gameCode), `게임 반 코드는 소문자·숫자 6자: ${gameCode}`);
  r = await call(a, 'classGameCode', { churchId: churchA, classId: classA }, 'roster');
  assert(r.classes.find((c) => c.id === classA).gameCode === gameCode, '다시 눌러도 같은 코드');

  const host = await client(on.port);
  r = await call(host, 'groupOpen', { code: gameCode, pin: '2468', create: true }, 'groupData');
  assert(r.type === 'groupData', '게임 쪽에서 그 코드로 반을 만듦');
  const gChurch = (await call(host, 'findOrCreateChurch', { name: '옮겨적기교회' }, 'churchJoined')).church;
  r = await call(host, 'createRoom', { pin: '4321', churchId: gChurch.id, title: '옮겨적기방', capacity: 'unlimited', groupCode: gameCode, groupPin: '2468' }, 'roomCreated');
  const roomId = r.room.id;
  assert(r.room.groupCode === gameCode, '방이 그 반 코드에 연결됨');
  const kids = [];
  for (const nickname of ['서연', '하준', '모르는친구']) {
    const kid = await client(on.port);
    const j = await call(kid, 'joinRoom', { pin: '4321', roomId, deviceId: `dev-${nickname}`, nickname }, 'joined');
    assert(j.type === 'joined', `${nickname} 입장`);
    kids.push(kid);
  }
  host.send('startQuiz', { roomId, questionCount: 1 });
  await sleep(300);
  host.send('endQuiz', { roomId });
  await waitUntil(() => tables.games.length === 1 && tables.student_progress.length === 2, '게임 옮겨 적기');
  const game = tables.games[0];
  assert(game.class_id === classA && game.church_id === churchA && /^[0-9]{4}-W[0-9]{2}$/.test(game.week_id), '게임 한 판이 A 교회 1반으로 들어감');
  const nameOf = (id) => tables.students.find((st) => st.id === id)?.display_name;
  assert(tables.game_players.map((p) => nameOf(p.student_id)).sort().join(',') === '서연,하준', '명부에 있는 학생(서연·하준)만 점수 기록, 명부에 없는 이름은 빼고');
  assert(tables.church_usage.length === 1 && tables.church_usage[0].church_id === churchA, '시범 이용 1회로 셈');
  await waitUntil(() => tables.attendance.length === 2, '출석');
  assert(tables.attendance.every((x) => ['서연', '하준'].includes(nameOf(x.student_id))), '출석도 명부 학생만');
  const ledgerRows = tables.talent_ledger;
  assert(ledgerRows.length >= 2 && ledgerRows.every((x) => x.source_id && x.game_id === game.id && x.kind === 'game'), '게임 참가 달란트가 장부에 (게임과 연결, 원래 줄 번호 포함)');
  assert(tables.student_progress.every((x) => x.stats?.games === 1), '학생별 누적 기록(게임 수)도 저장');
  r = await call(a, 'rosterGet', { churchId: churchA }, 'roster');
  assert(r.classes.find((c) => c.id === classA).unmatchedNames.includes('모르는친구'), '명부에 없는 닉네임을 선생님 화면에 보여 줌');
  r = await call(a, 'teacherAuth', { accessToken: 'tok-a' }, 'teacherSession');
  assert(r.churches.find((c) => c.id === churchA).usedCount === 1, '교회 목록에 시범 사용 횟수(1회)');

  r = await call(a, 'studentsAdd', { churchId: churchA, classId: classA, names: ['모르는친구'] }, 'roster');
  await waitUntil(() => tables.game_players.length === 3 && tables.attendance.length === 3, '명부에 넣은 학생 기록 옮기기');
  assert(tables.church_usage.length === 1, '명부에 학생을 넣고 다시 옮겨도 이용 횟수는 그대로 1회');
  const newKid = tables.students.find((st) => st.display_name === '모르는친구').id;
  await waitUntil(() => tables.talent_ledger.some((x) => x.student_id === newKid), '새 학생 달란트');
  assert(tables.talent_ledger.some((x) => x.student_id === newKid && x.game_id === game.id), '명부에 넣은 학생의 지난 달란트도 옮겨짐');
  const ledgerCount = tables.talent_ledger.length;

  const seoyeon = tables.students.find((st) => st.display_name === '서연').id;
  host.send('groupMarkAttendance', { code: gameCode, nickname: '서연', present: false });
  await waitUntil(() => !tables.attendance.some((x) => x.student_id === seoyeon), '지운 출석');
  assert(tables.attendance.length === 2, '선생님이 지운 출석은 공개용 표에서도 지움');
  host.send('groupMarkAttendance', { code: gameCode, nickname: '서연' });
  const back = await waitUntil(() => tables.attendance.some((x) => x.student_id === seoyeon && x.via === 'teacher'), '다시 찍은 출석');
  assert(back, '선생님이 다시 찍은 출석은 "teacher" 로 들어감');
  assert(tables.talent_ledger.length >= ledgerCount, '장부 줄은 두 번 들어가지 않음(같은 줄 번호는 건너뜀)');
  const sources = tables.talent_ledger.map((x) => x.source_id);
  assert(new Set(sources).size === sources.length, '장부 줄 번호가 겹치지 않음');

  // 시범 무료 횟수를 다 쓰면 새 게임을 못 시작
  tables.churches.find((c) => c.id === churchA).free_uses_limit = 1;
  await call(a, 'studentsAdd', { churchId: churchA, classId: classA, names: ['지우'] }, 'roster');
  await sleep(800);
  r = await call(host, 'startQuiz', { roomId, questionCount: 1 }, 'error', 3000).catch(() => ({ type: 'timeout' }));
  assert(r.type === 'error' && /무료 시범 1회/.test(r.message), `시범 횟수를 다 쓰면 그 반 코드로는 게임 시작 안 됨: ${r.message || r.type}`);

  // 공개용 반과 연결 안 된 반 코드는 아무것도 옮기지 않음
  r = await call(host, 'groupOpen', { code: 'nolink77', pin: '1357', create: true }, 'groupData');
  r = await call(host, 'createRoom', { pin: '4321', churchId: gChurch.id, title: '연결없는방', capacity: 'unlimited', groupCode: 'nolink77', groupPin: '1357' }, 'roomCreated');
  const room2 = r.room.id;
  await call(kids[0], 'joinRoom', { pin: '4321', roomId: room2, deviceId: 'dev-서연', nickname: '서연' }, 'joined');
  host.send('startQuiz', { roomId: room2, questionCount: 1 });
  await sleep(300);
  host.send('endQuiz', { roomId: room2 });
  await sleep(1000);
  assert(tables.games.length === 1, '연결 안 된 반 코드의 게임은 공개용 표에 안 들어감');
  for (const c of [host, ...kids]) c.ws.close();

  console.log('6) 비밀 키');
  assert(!on.state.out.includes(FAKE_KEY), '서버 출력에 비밀 키가 나오지 않음');
  assert(seenKeys.has(FAKE_KEY), '서버는 가짜 저장소에 키를 보냄(출력에는 안 함)');
  for (const c of [a, b, anon]) c.ws.close();
  console.log('platform ok');
} finally {
  off?.child.kill('SIGTERM');
  on?.child.kill('SIGTERM');
  fakeServer.close();
}
process.exit(0);
