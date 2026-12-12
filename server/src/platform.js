// 여러 교회 공개용: 선생님 로그인과 학생 명부.
//
// 쉬운 설명
// - 선생님은 Supabase 로그인(이메일 링크, 나중에 구글)으로 들어온다. 브라우저가 받은 "로그인 표(access token)"를
//   게임 서버에 보내면, 서버가 Supabase 에 "이 표가 진짜인지" 물어보고 선생님을 확인한다.
// - 교회·부서·반·학생 명부는 공개용 Supabase 프로젝트의 church_platform 스키마에 저장한다.
//   브라우저는 이 표를 직접 못 읽는다. 게임 서버가 "이 선생님이 이 교회 담당자인지" 확인한 뒤에만 읽고 쓴다.
// - 아래 두 환경 변수가 있을 때만 켜진다. 없으면 지금 서비스는 예전과 똑같이 움직인다.
//     PLATFORM_SUPABASE_URL                 공개용 프로젝트 주소
//     PLATFORM_SUPABASE_SERVICE_ROLE_KEY    서버 전용 비밀 키 (로그·파일에 절대 쓰지 않음)
//     PLATFORM_SUPABASE_PUBLISHABLE_KEY     브라우저 로그인용 공개 키 (비밀 아님, 로그인 화면이 씀)
// - church_platform 스키마는 Supabase 화면의 Settings → API → Exposed schemas 에 추가해야 서버가 읽을 수 있다.
//   (anon/authenticated 권한은 막혀 있으므로 노출해도 브라우저는 못 읽는다.)

const SCHEMA = 'church_platform';
const MAX_CHURCHES_PER_TEACHER = 3;
const MAX_STUDENTS_PER_ADD = 100;
const TOKEN_CACHE_MS = 60_000;

export const PLATFORM_MESSAGES = new Set([
  'platformConfig',
  'teacherAuth',
  'teacherLogout',
  'churchCreate',
  'rosterGet',
  'departmentAdd',
  'classAdd',
  'classConsent',
  'studentsAdd',
  'studentUpdate',
]);

export function platformEnabled() {
  return Boolean(process.env.PLATFORM_SUPABASE_URL && process.env.PLATFORM_SUPABASE_SERVICE_ROLE_KEY);
}

function baseUrl() {
  return String(process.env.PLATFORM_SUPABASE_URL || '').replace(/\/$/, '');
}

function serviceHeaders(extra = {}) {
  const key = process.env.PLATFORM_SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, 'Content-Type': 'application/json', ...extra };
  // 예전 JWT 형식 키는 Authorization 도 필요하다. 새 sb_secret_ 키는 apikey 만.
  if (typeof key === 'string' && key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  return headers;
}

class PlatformError extends Error {}

// PostgREST 요청 (church_platform 스키마). 실패하면 사람이 읽을 수 있는 오류를 던진다.
async function db({ method = 'GET', path, body, prefer = 'return=representation' }) {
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
    if (code === '23505') throw new PlatformError('같은 이름이 이미 있어요.');
    if (code === '23514') throw new PlatformError('이름 길이나 값이 맞지 않아요.');
    console.error(`[platform] ${method} ${path.split('?')[0]} 실패 (HTTP ${res.status}${code ? `, ${code}` : ''})`);
    throw new PlatformError('명부 저장소에 문제가 있어요. 잠시 뒤 다시 시도해 주세요.');
  }
  return text ? JSON.parse(text) : null;
}

const q = encodeURIComponent;

// ---- 선생님 확인 ----
const tokenCache = new Map(); // access token -> { user, at }

async function verifyAccessToken(token) {
  const cached = tokenCache.get(token);
  if (cached && Date.now() - cached.at < TOKEN_CACHE_MS) return cached.user;
  const res = await fetch(`${baseUrl()}/auth/v1/user`, {
    headers: { apikey: process.env.PLATFORM_SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new PlatformError('로그인이 끝났거나 맞지 않아요. 다시 로그인해 주세요.');
  const data = await res.json();
  if (!data?.id) throw new PlatformError('로그인 정보를 읽지 못했어요. 다시 로그인해 주세요.');
  const user = { id: data.id, email: String(data.email || '') };
  if (tokenCache.size > 2000) tokenCache.clear();
  tokenCache.set(token, { user, at: Date.now() });
  return user;
}

function requireTeacher(socket) {
  if (!socket.teacher) throw new PlatformError('선생님 로그인이 필요해요.');
  return socket.teacher;
}

function cleanName(value, max, label) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new PlatformError(`${label}을(를) 입력해 주세요.`);
  if ([...name].length > max) throw new PlatformError(`${label}은(는) ${max}자까지예요.`);
  return name;
}

function isUuid(v) {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

function requireId(v, label) {
  if (!isUuid(v)) throw new PlatformError(`${label} 정보가 맞지 않아요.`);
  return v;
}

// 이 선생님이 이 교회 담당자인지 확인하고 역할을 돌려준다. 아니면 거절(교회가 있는지도 알려 주지 않음).
async function requireStaff(socket, churchId) {
  const teacher = requireTeacher(socket);
  requireId(churchId, '교회');
  const rows = await db({ path: `church_staff?select=role&church_id=eq.${q(churchId)}&user_id=eq.${q(teacher.id)}` });
  if (!rows?.length) throw new PlatformError('이 교회의 담당자가 아니에요.');
  return rows[0].role;
}

async function churchesOf(userId) {
  const rows = await db({
    path: `church_staff?select=role,churches(id,name,plan,free_uses_limit)&user_id=eq.${q(userId)}&order=created_at.asc`,
  });
  return (rows || [])
    .filter((r) => r.churches)
    .map((r) => ({
      id: r.churches.id,
      name: r.churches.name,
      plan: r.churches.plan,
      freeUsesLimit: r.churches.free_uses_limit,
      role: r.role,
    }));
}

async function roster(churchId) {
  const [departments, classes, students] = await Promise.all([
    db({ path: `departments?select=id,name&church_id=eq.${q(churchId)}&order=created_at.asc` }),
    db({
      path: `classes?select=id,department_id,name,consent_confirmed_at&church_id=eq.${q(churchId)}&order=created_at.asc`,
    }),
    db({
      path: `students?select=id,class_id,display_name,grade,active&church_id=eq.${q(churchId)}&order=created_at.asc`,
    }),
  ]);
  return {
    churchId,
    departments: departments || [],
    classes: (classes || []).map((c) => ({
      id: c.id,
      departmentId: c.department_id,
      name: c.name,
      consentConfirmed: Boolean(c.consent_confirmed_at),
    })),
    students: (students || []).map((s) => ({
      id: s.id,
      classId: s.class_id,
      displayName: s.display_name,
      grade: s.grade,
      active: s.active,
    })),
  };
}

async function sendRoster(socket, send, churchId) {
  send(socket, 'roster', await roster(churchId));
}

async function sendSession(socket, send) {
  const teacher = socket.teacher;
  send(socket, 'teacherSession', { user: { email: teacher.email }, churches: await churchesOf(teacher.id) });
}

// index.js 가 PLATFORM_MESSAGES 에 있는 메시지를 여기로 보낸다 (비동기, 같은 접속의 순서는 지킴).
export async function handlePlatformMessage(socket, msg, send) {
  if (msg.type === 'platformConfig') {
    // 로그인 화면이 쓸 공개 정보만 보낸다 (비밀 키는 절대 보내지 않음).
    const publishableKey = String(process.env.PLATFORM_SUPABASE_PUBLISHABLE_KEY || '');
    const enabled = platformEnabled() && Boolean(publishableKey);
    send(socket, 'platformConfig', enabled ? { enabled, url: baseUrl(), publishableKey } : { enabled: false });
    return;
  }
  if (!platformEnabled()) throw new PlatformError('선생님 로그인은 아직 준비 중이에요.');
  switch (msg.type) {
    case 'teacherAuth': {
      const token = typeof msg.accessToken === 'string' ? msg.accessToken : '';
      if (!token || token.length > 4096) throw new PlatformError('로그인 정보가 없어요. 다시 로그인해 주세요.');
      socket.teacher = await verifyAccessToken(token);
      await sendSession(socket, send);
      return;
    }
    case 'teacherLogout': {
      socket.teacher = null;
      send(socket, 'teacherSession', { user: null, churches: [] });
      return;
    }
    case 'churchCreate': {
      const teacher = requireTeacher(socket);
      const name = cleanName(msg.name, 60, '교회 이름');
      const owned = await db({ path: `church_staff?select=church_id&user_id=eq.${q(teacher.id)}&role=eq.owner` });
      if ((owned?.length || 0) >= MAX_CHURCHES_PER_TEACHER) {
        throw new PlatformError(`교회는 한 사람이 ${MAX_CHURCHES_PER_TEACHER}곳까지 만들 수 있어요.`);
      }
      const [church] = await db({ method: 'POST', path: 'churches', body: { name } });
      await db({
        method: 'POST',
        path: 'church_staff',
        body: { church_id: church.id, user_id: teacher.id, role: 'owner' },
        prefer: 'return=minimal',
      });
      await sendSession(socket, send);
      await sendRoster(socket, send, church.id);
      return;
    }
    case 'rosterGet': {
      await requireStaff(socket, msg.churchId);
      await sendRoster(socket, send, msg.churchId);
      return;
    }
    case 'departmentAdd': {
      await requireStaff(socket, msg.churchId);
      const name = cleanName(msg.name, 30, '부서 이름');
      await db({ method: 'POST', path: 'departments', body: { church_id: msg.churchId, name }, prefer: 'return=minimal' });
      await sendRoster(socket, send, msg.churchId);
      return;
    }
    case 'classAdd': {
      await requireStaff(socket, msg.churchId);
      requireId(msg.departmentId, '부서');
      const name = cleanName(msg.name, 30, '반 이름');
      // 부서가 이 교회 것인지는 DB 의 (church_id, department_id) 묶음 외래 키가 한 번 더 막는다.
      await db({
        method: 'POST',
        path: 'classes',
        body: { church_id: msg.churchId, department_id: msg.departmentId, name },
        prefer: 'return=minimal',
      });
      await sendRoster(socket, send, msg.churchId);
      return;
    }
    case 'classConsent': {
      await requireStaff(socket, msg.churchId);
      requireId(msg.classId, '반');
      if (msg.confirmed !== true) throw new PlatformError('보호자 동의를 받았다는 확인이 필요해요.');
      const rows = await db({
        method: 'PATCH',
        path: `classes?id=eq.${q(msg.classId)}&church_id=eq.${q(msg.churchId)}`,
        body: { consent_confirmed_at: new Date().toISOString(), consent_confirmed_by: socket.teacher.id },
      });
      if (!rows?.length) throw new PlatformError('반을 찾지 못했어요.');
      await sendRoster(socket, send, msg.churchId);
      return;
    }
    case 'studentsAdd': {
      await requireStaff(socket, msg.churchId);
      requireId(msg.classId, '반');
      const list = Array.isArray(msg.names) ? msg.names : [];
      const names = [...new Set(list.map((n) => String(n ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean))];
      if (!names.length) throw new PlatformError('학생 이름을 한 명 이상 입력해 주세요.');
      if (names.length > MAX_STUDENTS_PER_ADD) throw new PlatformError(`한 번에 ${MAX_STUDENTS_PER_ADD}명까지 넣을 수 있어요.`);
      const tooLong = names.find((n) => [...n].length > 20);
      if (tooLong) throw new PlatformError(`이름은 20자까지예요: ${tooLong.slice(0, 20)}…`);
      const [cls] =
        (await db({ path: `classes?select=id,consent_confirmed_at&id=eq.${q(msg.classId)}&church_id=eq.${q(msg.churchId)}` })) ||
        [];
      if (!cls) throw new PlatformError('반을 찾지 못했어요.');
      if (!cls.consent_confirmed_at) {
        throw new PlatformError('학생을 넣기 전에 이 반의 보호자 동의 확인을 먼저 해 주세요.');
      }
      // 이미 있는 이름은 건너뛴다 (같은 반에 같은 이름은 한 명).
      await db({
        method: 'POST',
        path: 'students?on_conflict=class_id,display_name',
        body: names.map((display_name) => ({ church_id: msg.churchId, class_id: msg.classId, display_name })),
        prefer: 'return=minimal,resolution=ignore-duplicates',
      });
      await sendRoster(socket, send, msg.churchId);
      return;
    }
    case 'studentUpdate': {
      await requireStaff(socket, msg.churchId);
      requireId(msg.studentId, '학생');
      const patch = {};
      if (msg.displayName !== undefined) patch.display_name = cleanName(msg.displayName, 20, '학생 이름');
      if (msg.grade !== undefined) {
        const grade = msg.grade === null ? null : String(msg.grade).trim();
        if (grade && [...grade].length > 10) throw new PlatformError('학년은 10자까지예요.');
        patch.grade = grade || null;
      }
      if (msg.active !== undefined) patch.active = Boolean(msg.active);
      if (!Object.keys(patch).length) throw new PlatformError('바꿀 내용이 없어요.');
      const rows = await db({
        method: 'PATCH',
        path: `students?id=eq.${q(msg.studentId)}&church_id=eq.${q(msg.churchId)}`,
        body: patch,
      });
      if (!rows?.length) throw new PlatformError('학생을 찾지 못했어요.');
      await sendRoster(socket, send, msg.churchId);
      return;
    }
    default:
      throw new PlatformError('알 수 없는 요청이에요.');
  }
}

// 테스트용
export function _clearTokenCache() {
  tokenCache.clear();
}
