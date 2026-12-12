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

// ---- 비동기 요청 (서버를 멈추지 않음) ----
// 위의 request() 는 응답이 올 때까지 서버 전체가 멈춘다(최대 20초). 그래서 반 기록을 읽고 쓰는
// 일상적인 경로는 아래 requestAsync() 를 쓰고, request() 는 드문 경로(문제 신고 등)에만 남긴다.
function headersFor(key) {
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    'Accept-Profile': 'church_game',
    'Content-Profile': 'church_game',
    Prefer: 'return=representation,resolution=merge-duplicates',
  };
  if (typeof key === 'string' && key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  return headers;
}

export async function requestAsync({ method, path, body, timeoutMs = 20000 }) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Supabase 설정이 없어요.');
  let res;
  try {
    res = await fetch(`${base}/rest/v1/${path}`, {
      method,
      headers: headersFor(key),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new Error(`반 기록 저장소에 연결하지 못했어요: ${err?.name === 'TimeoutError' ? '시간 초과' : err?.message || err}`);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`반 기록 저장소 오류 (HTTP ${res.status}).`);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function classRow(group) {
  const weeklyCap = Number(group.settings?.weeklyCap);
  return {
    code: group.code,
    pin_hash: group.pinHash,
    pin_salt: group.pinSalt,
    weekly_cap: Number.isFinite(weeklyCap) ? weeklyCap : 20,
    created_at: group.createdAt ? new Date(group.createdAt).toISOString() : new Date().toISOString(),
    updated_at: new Date().toISOString(),
    data: group,
  };
}

export async function loadClassAsync(code) {
  const rows = await requestAsync({
    method: 'GET',
    path: `classes?code=eq.${encodeURIComponent(code)}&select=data`,
  });
  return Array.isArray(rows) && rows[0] ? rows[0].data : null;
}

export async function saveClassAsync(group) {
  // 보내는 순간의 내용을 그대로 직렬화한다. 그 뒤에 바뀐 내용은 다음 저장에 실린다.
  await requestAsync({ method: 'POST', path: 'classes?on_conflict=code', body: [classRow(group)] });
}

export function loadClass(code) {
  const rows = request({
    method: 'GET',
    path: `classes?code=eq.${encodeURIComponent(code)}&select=data`,
  });
  return Array.isArray(rows) && rows[0] ? rows[0].data : null;
}

export function saveClass(group) {
  request({ method: 'POST', path: 'classes?on_conflict=code', body: [classRow(group)] });
}

export function deleteClass(code) {
  request({
    method: 'DELETE',
    path: `classes?code=eq.${encodeURIComponent(code)}`,
  });
}
