// 반 기록 저장이 서버를 멈추지 않는지 확인하는 검사 (진짜 Supabase 는 건드리지 않음).
// 이 프로세스 안에 가짜 Supabase(PostgREST 흉내) HTTP 서버를 띄우고, 거기에 연결해 확인한다.
//   1) 저장이 느려도 다른 일이 계속 돈다 (이벤트 루프가 안 멈춤)
//   2) 같은 반에 몰린 저장은 합쳐서 보낸다
//   3) 저장이 실패하면 다시 시도해 결국 저장된다
//   4) 미리 불러오기 뒤에는 동기 요청 없이 반 기록을 쓴다 (없는 반 코드 포함)
//   5) 실제 서버(index.js)에서, 한 접속이 반 기록을 느리게 불러오는 동안 다른 접속이 바로 응답받는다
//   6) 서버가 꺼질 때(SIGTERM) 남은 저장을 마저 보낸다
// 사용법: node scripts/verify-async-records.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
  console.log(`  ok - ${message}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 가짜 PostgREST: classes 테이블 하나 ----
const db = new Map(); // code -> row
const fake = { getDelayMs: 0, postDelayMs: 0, failPosts: 0, gets: 0, posts: 0 };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    if (!url.pathname.endsWith('/rest/v1/classes')) {
      res.writeHead(404).end('[]');
      return;
    }
    if (req.method === 'GET') {
      fake.gets += 1;
      await sleep(fake.getDelayMs);
      const code = (url.searchParams.get('code') || '').replace(/^eq\./, '');
      const row = db.get(code);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(row ? [{ data: row.data }] : []));
      return;
    }
    if (req.method === 'POST') {
      fake.posts += 1;
      await sleep(fake.postDelayMs);
      if (fake.failPosts > 0) {
        fake.failPosts -= 1;
        res.writeHead(500).end('{"message":"fake failure"}');
        return;
      }
      const rows = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      for (const row of rows) db.set(row.code, row);
      res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows));
      return;
    }
    res.writeHead(405).end();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

process.env.SUPABASE_URL = base;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_fake_for_local_test_only';
process.env.NO_PROXY = '127.0.0.1,localhost';
process.env.no_proxy = '127.0.0.1,localhost';

const records = await import('../server/src/records.js');
records._setSaveRetryScale(0.05);
const now = Date.parse('2026-12-13T10:00:00+09:00');

// 1) 느린 저장 중에도 이벤트 루프가 돈다
console.log('1) 느린 저장 중에도 서버가 멈추지 않음');
fake.postDelayMs = 1500;
await records.preloadGroup('asynca'); // 서버도 메시지를 처리하기 전에 이렇게 미리 불러온다
let t0 = Date.now();
records.openGroup('asynca', '2468', { create: true, now });
const openMs = Date.now() - t0;
assert(openMs < 300, `새 반 만들기가 저장을 기다리지 않고 바로 끝남 (${openMs}ms)`);
let ticks = 0;
const timer = setInterval(() => (ticks += 1), 50);
t0 = Date.now();
let left = await records.flushPendingSaves();
clearInterval(timer);
const flushMs = Date.now() - t0;
assert(left.length === 0 && db.has('asynca'), '저장이 끝나 가짜 DB 에 반이 생김');
assert(ticks >= Math.floor(flushMs / 50) - 4, `저장하는 ${flushMs}ms 동안 다른 타이머가 ${ticks}번 돌았음`);

// 2) 몰린 저장은 합쳐서 보낸다
console.log('2) 같은 반에 몰린 저장 합치기');
fake.postDelayMs = 300;
fake.posts = 0;
records.claimNickname('asynca', { nickname: '사자', deviceId: 'dev-1', now });
for (let i = 0; i < 5; i += 1) records.adjustTalent('asynca', { nickname: '사자', delta: 1, reason: `검사${i}`, now });
records.markAttendance('asynca', { nickname: '사자', now });
left = await records.flushPendingSaves();
assert(left.length === 0, '남은 저장 없음');
assert(fake.posts <= 2, `변경 7번이 저장 ${fake.posts}번으로 합쳐짐`);
const saved = db.get('asynca').data;
const key = records.nickKey('사자');
assert(saved.ledger.filter((e) => String(e.reason).startsWith('검사')).length === 5, '마지막 저장에 달란트 5번이 모두 들어 있음');
assert(saved.members[key] && Object.keys(saved.members[key].attendance || {}).length >= 1, '출석도 들어 있음');

// 3) 실패하면 다시 시도
console.log('3) 저장 실패 뒤 다시 시도');
fake.postDelayMs = 20;
fake.posts = 0;
fake.failPosts = 2;
records.adjustTalent('asynca', { nickname: '사자', delta: 3, reason: '재시도검사', now });
left = await records.flushPendingSaves();
assert(left.length === 0, '결국 저장됨');
assert(fake.posts === 3, `실패 2번 + 성공 1번 = 요청 ${fake.posts}번`);
assert(db.get('asynca').data.ledger.some((e) => e.reason === '재시도검사'), '재시도한 내용이 DB 에 있음');

// 4) 미리 불러오기 (동기 요청이 생기면 가짜 서버가 같은 프로세스라 20초 멈춘 뒤 실패한다)
console.log('4) 미리 불러오기 뒤에는 동기 요청 없음');
records._clearCache();
fake.gets = 0;
fake.getDelayMs = 200;
assert(records.needsPreload('asynca') === true, '캐시를 비운 뒤에는 불러오기가 필요함');
await records.preloadGroup('asynca');
assert(records.needsPreload('asynca') === false, '불러온 뒤에는 필요 없음');
t0 = Date.now();
const opened = records.openGroup('asynca', '2468', { now });
assert(Date.now() - t0 < 300 && opened.created === false, 'PIN 확인이 캐시만으로 바로 끝남');
assert(records.groupSummary('asynca', { now }).members.some((m) => m.nickname === '사자'), '불러온 기록에 학생이 있음');
await records.preloadGroup('nosuchclass');
t0 = Date.now();
assert(records.groupExists('nosuchclass') === false && Date.now() - t0 < 300, '없는 반 코드도 동기 요청 없이 바로 "없음"');
assert(fake.gets === 2, `GET 요청은 미리 불러오기 2번뿐 (${fake.gets})`);
fake.getDelayMs = 0;

// 5) 실제 서버: 느린 불러오기 중에도 다른 접속이 바로 응답받는다
console.log('5) 실제 서버에서 다른 접속이 기다리지 않음');
const PORT = 8800 + Math.floor(Math.random() * 100);
const child = spawn(process.execPath, ['server/src/index.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let childOut = '';
child.stdout.on('data', (d) => (childOut += d));
child.stderr.on('data', (d) => (childOut += d));
try {
  for (let i = 0; i < 50 && !childOut.includes('listening'); i += 1) await sleep(100);
  assert(childOut.includes('listening'), '서버가 켜짐');
  const connect = () =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
    });
  const nextOf = (ws, type) =>
    new Promise((resolve) => {
      const on = (raw) => {
        const m = JSON.parse(raw.toString());
        if (m.type === type || m.type === 'error') {
          ws.off('message', on);
          resolve(m);
        }
      };
      ws.on('message', on);
    });
  const teacher = await connect();
  const other = await connect();
  fake.getDelayMs = 2000; // 반 기록 불러오기가 2초 걸린다
  const t1 = Date.now();
  const groupReply = nextOf(teacher, 'groupData');
  teacher.send(JSON.stringify({ type: 'groupOpen', code: 'asynca', pin: '2468' }));
  await sleep(100);
  const t2 = Date.now();
  const bankReply = nextOf(other, 'questionBank');
  other.send(JSON.stringify({ type: 'getQuestionBank' }));
  const bank = await bankReply;
  const otherMs = Date.now() - t2;
  assert(bank.type === 'questionBank' && otherMs < 500, `다른 접속은 ${otherMs}ms 만에 응답받음 (불러오기 2초 동안)`);
  const g = await groupReply;
  assert(g.type === 'groupData' && Date.now() - t1 >= 1900, '선생님 접속은 불러오기가 끝난 뒤 반 기록을 받음');
  assert(g.group && g.group.members.some((m) => m.nickname === '사자'), '받은 반 기록이 DB 내용과 같음');
  fake.getDelayMs = 0;

  // 6) 꺼질 때 남은 저장 마무리
  console.log('6) 서버가 꺼질 때 남은 저장 마무리');
  fake.postDelayMs = 800;
  const before = db.get('asynca').data.ledger.length;
  teacher.send(JSON.stringify({ type: 'groupAdjust', code: 'asynca', nickname: '사자', delta: 2, reason: '종료검사' }));
  await sleep(150);
  const exited = new Promise((r) => child.once('exit', r));
  child.kill('SIGTERM');
  await exited;
  assert(db.get('asynca').data.ledger.length === before + 1, '꺼지기 전에 마지막 변경이 저장됨');
  teacher.close();
  other.close();
} finally {
  if (child.exitCode === null) child.kill('SIGKILL');
  server.close();
}
console.log('async records ok');
process.exit(0);
