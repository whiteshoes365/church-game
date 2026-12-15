// 공개용 Supabase(church_platform 스키마)에 말을 거는 공통 도구.
// platform.js(선생님 로그인·명부)와 platformRecords.js(게임 기록 옮겨 적기)가 같이 쓴다.
// 비밀 키는 환경 변수에만 있고, 로그나 오류 메시지에는 절대 넣지 않는다.

const SCHEMA = 'church_platform';

export function platformEnabled() {
  return Boolean(process.env.PLATFORM_SUPABASE_URL && process.env.PLATFORM_SUPABASE_SERVICE_ROLE_KEY);
}

export class PlatformError extends Error {}

export function baseUrl() {
  return String(process.env.PLATFORM_SUPABASE_URL || '').replace(/\/$/, '');
}

function serviceHeaders(extra = {}) {
  const key = process.env.PLATFORM_SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, 'Content-Type': 'application/json', ...extra };
  // 예전 JWT 형식 키는 Authorization 도 필요하다. 새 sb_secret_ 키는 apikey 만.
  if (typeof key === 'string' && key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

// PostgREST 요청 (church_platform 스키마). 실패하면 사람이 읽을 수 있는 오류를 던진다.
export async function db({ method = 'GET', path, body, prefer = 'return=representation' }) {
  const res = await fetch(`${baseUrl()}/rest/v1/${path}`, {
    method,
    headers: serviceHeaders({ 'Accept-Profile': SCHEMA, 'Content-Profile': SCHEMA, Prefer: prefer }),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) {
    let code = '';
    try {
      code = JSON.parse(text).code || '';
    } catch {}
    let err;
    if (code === '23505') err = new PlatformError('같은 이름이 이미 있어요.');
    else if (code === '23514') err = new PlatformError('이름 길이나 값이 맞지 않아요.');
    else {
      console.error(`[platform] ${method} ${path.split('?')[0]} 실패 (HTTP ${res.status}${code ? `, ${code}` : ''})`);
      err = new PlatformError('명부 저장소에 문제가 있어요. 잠시 뒤 다시 시도해 주세요.');
    }
    err.pgCode = code;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

