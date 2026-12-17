// Supabase persistence for church records.
// Used only when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.
// The service role key stays in the environment; it is never written to logs or files.
// Tables live in the church_game schema (PostgREST Accept-Profile / Content-Profile).
// That schema must be listed under the project's Settings → API → Exposed schemas.
import { spawnSync } from 'node:child_process';

export function supabaseEnabled() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

// 같은 스키마(church_game)의 다른 테이블(문제 신고 등)도 이 함수를 쓴다.
export function request({ method, path, body }) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  if (!base || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase 설정이 없어요.');
  }
  const url = `${base}/rest/v1/${path}`;
  const child = `
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    const { method, url, body } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const headers = {
      apikey: key,
      'Content-Type': 'application/json',
      'Accept-Profile': 'church_game',
      'Content-Profile': 'church_game',
      Prefer: 'return=representation,resolution=merge-duplicates',
    };
    // Legacy JWT service_role keys need Authorization; new sb_secret_ keys must be apikey only.
    if (typeof key === 'string' && key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
    const res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    process.stdout.write(JSON.stringify({ ok: res.ok, status: res.status, text }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', child], {
    input: JSON.stringify({ method, url, body }),
    encoding: 'utf8',
    timeout: 20000,
    maxBuffer: 10 * 1024 * 1024,
    env: process.env,
  });
  if (r.error) throw new Error(`반 기록 저장소에 연결하지 못했어요: ${r.error.message}`);
  if (r.status !== 0) {
    const err = String(r.stderr || '').trim().slice(0, 200);
    throw new Error(`반 기록 저장소 요청이 실패했어요${err ? `: ${err}` : '.'}`);
  }
  let out;
  try {
    out = JSON.parse(r.stdout);
  } catch {
    throw new Error('반 기록 저장소 응답을 읽지 못했어요.');
  }
  if (!out.ok) {
    throw new Error(`반 기록 저장소 오류 (HTTP ${out.status}).`);
  }
  if (!out.text) return null;
  try {
    return JSON.parse(out.text);
  } catch {
    return null;
  }
}

export function loadClass(code) {
  const rows = request({
    method: 'GET',
    path: `classes?code=eq.${encodeURIComponent(code)}&select=data`,
  });
  return Array.isArray(rows) && rows[0] ? rows[0].data : null;
}

function buildClassPayload(group) {
  const weeklyCap = Number(group.settings?.weeklyCap);
  return [
    {
      code: group.code,
      pin_hash: group.pinHash,
      pin_salt: group.pinSalt,
      weekly_cap: Number.isFinite(weeklyCap) ? weeklyCap : 20,
      created_at: group.createdAt ? new Date(group.createdAt).toISOString() : new Date().toISOString(),
      updated_at: new Date().toISOString(),
      data: group,
    },
  ];
}

export function saveClass(group) {
  request({
    method: 'POST',
    path: 'classes?on_conflict=code',
    body: buildClassPayload(group),
  });
}

// 비동기 저장(운영 서버 전용): 동시 입장이 몰려도 이벤트 루프를 막지 않고,
// 같은 반 코드에 연속 쓰기가 들어오면 가장 최신 스냅샷만 합쳐서 보낸다.
const pendingSaves = new Map(); // code -> serialized JSON body
const activeFlushes = new Map(); // code -> Promise<void>

async function postClassBodyAsync(bodyJson) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) return;
  const url = `${base}/rest/v1/classes?on_conflict=code`;
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    'Accept-Profile': 'church_game',
    'Content-Profile': 'church_game',
    Prefer: 'return=representation,resolution=merge-duplicates',
  };
  if (typeof key === 'string' && key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: bodyJson,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`반 기록 저장소 오류 (HTTP ${res.status}).`);
  }
}

export function saveClassAsync(group) {
  const code = group.code;
  // 호출 시점의 스냅샷을 즉시 직렬화해 두어 이후 메모리 변경과 섞이지 않게 한다.
  pendingSaves.set(code, JSON.stringify(buildClassPayload(group)));
  if (!activeFlushes.has(code)) {
    const loop = (async () => {
      while (pendingSaves.has(code)) {
        const bodyJson = pendingSaves.get(code);
        pendingSaves.delete(code);
        try {
          await postClassBodyAsync(bodyJson);
        } catch (err) {
          console.error(`[supabase] async save failed (${code}):`, err.message);
        }
      }
    })().finally(() => {
      activeFlushes.delete(code);
    });
    activeFlushes.set(code, loop);
  }
  return activeFlushes.get(code);
}

export async function flushPendingSaves() {
  while (activeFlushes.size > 0) {
    await Promise.allSettled([...activeFlushes.values()]);
  }
}

export function deleteClass(code) {
  request({
    method: 'DELETE',
    path: `classes?code=eq.${encodeURIComponent(code)}`,
  });
}
