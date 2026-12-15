// 선생님 로그인과 학생 명부 (여러 교회 공개용, 시험 중).
//
// 쉬운 설명
// - 선생님은 이메일을 넣고, 메일로 온 로그인 링크를 누르면 이 화면으로 돌아와 로그인된다 (Supabase 로그인).
// - 로그인되면 브라우저가 받은 "로그인 표"를 게임 서버에 보내고, 서버가 확인한 뒤 교회·반·학생 명부를 보여 준다.
// - 명부는 브라우저가 직접 읽지 않는다. 늘 게임 서버를 거친다 (서버가 이 교회 담당자인지 확인).
// - 서버에 공개용 설정이 없으면 "준비 중" 안내만 보인다. 지금 쓰는 화면들은 그대로다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { gameSocket } from '../ws';
import { LegalFooter } from '../components/LegalFooter';

type Church = { id: string; name: string; plan: 'trial' | 'paid' | 'paused'; freeUsesLimit: number; usedCount?: number; role: 'owner' | 'teacher' };
type Roster = {
  churchId: string;
  departments: { id: string; name: string }[];
  classes: { id: string; departmentId: string; name: string; consentConfirmed: boolean; gameCode: string | null; unmatchedNames: string[] }[];
  students: { id: string; classId: string; displayName: string; grade: string | null; active: boolean }[];
};

const PLATFORM_TYPES = new Set([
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

const PLAN_LABEL: Record<Church['plan'], string> = { trial: '무료 시범', paid: '이용 중', paused: '멈춤' };

export function TeacherHome() {
  const [config, setConfig] = useState<{ enabled: boolean; url?: string; publishableKey?: string } | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [linkSent, setLinkSent] = useState(false);
  const [teacher, setTeacher] = useState<{ email: string } | null>(null);
  const [churches, setChurches] = useState<Church[]>([]);
  const [churchId, setChurchId] = useState<string | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const supabaseRef = useRef<SupabaseClient | null>(null);

  // 1) 서버에서 공개용 설정(주소·공개 키)을 받는다.
  useEffect(() => {
    document.title = '선생님 · 교회학교 게임 플랫폼';
    gameSocket.connect();
    const offs = [
      gameSocket.on('platformConfig', (m) => setConfig(m)),
      gameSocket.on('teacherSession', (m) => {
        setBusy(false);
        setTeacher(m.user);
        setChurches(m.churches || []);
      }),
      gameSocket.on('roster', (m: Roster & { type: string }) => {
        setBusy(false);
        setError(null);
        setRoster(m);
        setChurchId(m.churchId);
      }),
      gameSocket.on('error', (m) => {
        if (!PLATFORM_TYPES.has(m.for)) return;
        setBusy(false);
        setError(m.message);
      }),
    ];
    gameSocket.send('platformConfig');
    return () => offs.forEach((off) => off());
  }, []);

  // 2) 설정이 오면 Supabase 로그인 도구를 만들고, 로그인 상태를 지켜본다 (메일 링크로 돌아오면 여기서 로그인됨).
  useEffect(() => {
    if (!config?.enabled || !config.url || !config.publishableKey || supabaseRef.current) return;
    const supabase = createClient(config.url, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    supabaseRef.current = supabase;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, [config]);

  // 3) 로그인 표가 생기거나 바뀌면 게임 서버에 알린다. 연결이 끊겼다 붙어도 다시 알린다.
  const token = session?.access_token ?? null;
  useEffect(() => {
    if (!token) return;
    const announce = () => gameSocket.send('teacherAuth', { accessToken: token });
    announce();
    return gameSocket.onReconnect(() => {
      announce();
      if (churchId) gameSocket.send('rosterGet', { churchId });
    });
  }, [token, churchId]);

  const sendLink = async () => {
    const supabase = supabaseRef.current;
    if (!supabase) return;
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('이메일 주소를 확인해 주세요.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithOtp({
      email: value,
      options: { emailRedirectTo: `${location.origin}/teacher` },
    });
    setBusy(false);
    if (err) setError('로그인 메일을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    else setLinkSent(true);
  };

  const logout = async () => {
    await supabaseRef.current?.auth.signOut();
    gameSocket.send('teacherLogout');
    setSession(null);
    setTeacher(null);
    setChurches([]);
    setRoster(null);
    setChurchId(null);
  };

  const act = (type: string, payload: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    gameSocket.send(type, payload);
  };

  if (!config) {
    return (
      <main className="page">
        <p className="subtitle">불러오는 중…</p>
      </main>
    );
  }

  if (!config.enabled) {
    return (
      <main className="page">
        <div className="card stack">
          <h1 className="title">선생님 로그인</h1>
          <p className="subtitle">여러 교회용 선생님 로그인은 아직 준비 중이에요.</p>
        </div>
        <LegalFooter />
      </main>
    );
  }

  return (
    <main className="page teacher-page">
      <div className="row teacher-head">
        <h1 className="title">선생님</h1>
        {teacher && (
          <span className="row">
            <span className="fine-print">{teacher.email}</span>
            <button className="btn btn-sm" onClick={logout}>로그아웃</button>
          </span>
        )}
      </div>
      {error && <p className="form-error form-error-banner">{error}</p>}

      {!session && (
        <div className="card stack">
          <p className="subtitle">이메일로 로그인 링크를 보내 드려요. 비밀번호는 없어요.</p>
          {linkSent ? (
            <p>메일함을 열어 로그인 링크를 눌러 주세요. 이 화면으로 돌아오면 로그인돼요.</p>
          ) : (
            <>
              <input
                className="input"
                type="email"
                autoComplete="email"
                placeholder="이메일 주소"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendLink()}
              />
              <button className="btn" disabled={busy} onClick={sendLink}>로그인 링크 받기</button>
            </>
          )}
        </div>
      )}

      {session && !teacher && <p className="subtitle">로그인 확인 중…</p>}

      {teacher && !churchId && (
        <ChurchList churches={churches} busy={busy} onOpen={(id) => act('rosterGet', { churchId: id })} onCreate={(name) => act('churchCreate', { name })} />
      )}

      {teacher && churchId && roster && (
        <RosterView
          church={churches.find((c) => c.id === churchId)}
          roster={roster}
          busy={busy}
          onBack={() => {
            setChurchId(null);
            setRoster(null);
          }}
          act={(type, payload) => act(type, { churchId, ...payload })}
        />
      )}
      <LegalFooter />
    </main>
  );
}

function ChurchList({ churches, busy, onOpen, onCreate }: { churches: Church[]; busy: boolean; onOpen: (id: string) => void; onCreate: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <div className="stack">
      {churches.length > 0 && (
        <div className="card stack">
          <h2 className="subtitle">내 교회</h2>
          {churches.map((c) => (
            <button key={c.id} className="btn" onClick={() => onOpen(c.id)}>
              {c.name} <span className="badge">{PLAN_LABEL[c.plan]}</span>
              {c.plan === 'trial' && <span className="badge">시범 {c.usedCount ?? 0}/{c.freeUsesLimit}회</span>}
            </button>
          ))}
        </div>
      )}
      <div className="card stack">
        <h2 className="subtitle">{churches.length ? '교회 하나 더 만들기' : '먼저 교회를 만들어 주세요'}</h2>
        <input className="input" maxLength={60} placeholder="교회 이름" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          className="btn"
          disabled={busy || !name.trim()}
          onClick={() => {
            onCreate(name);
            setName('');
          }}
        >
          교회 만들기
        </button>
        <p className="fine-print">새 교회는 무료 시범으로 시작해요. 끝까지 마친 게임 한 판을 1회로 세요.</p>
      </div>
    </div>
  );
}

function RosterView({
  church,
  roster,
  busy,
  onBack,
  act,
}: {
  church: Church | undefined;
  roster: Roster;
  busy: boolean;
  onBack: () => void;
  act: (type: string, payload: Record<string, unknown>) => void;
}) {
  const [deptName, setDeptName] = useState('');
  const [classDraft, setClassDraft] = useState<Record<string, string>>({});
  const [openClass, setOpenClass] = useState<string | null>(null);
  const classesByDept = useMemo(() => {
    const map = new Map<string, Roster['classes']>();
    for (const c of roster.classes) map.set(c.departmentId, [...(map.get(c.departmentId) || []), c]);
    return map;
  }, [roster.classes]);

  return (
    <div className="stack">
      <div className="row">
        <button className="btn btn-sm" onClick={onBack}>← 교회 목록</button>
        <h2 className="title">{church?.name ?? '교회'}</h2>
      </div>

      {roster.departments.map((d) => (
        <div key={d.id} className="card stack">
          <h3 className="subtitle">{d.name}</h3>
          {(classesByDept.get(d.id) || []).map((c) => (
            <ClassBlock
              key={c.id}
              cls={c}
              students={roster.students.filter((s) => s.classId === c.id)}
              open={openClass === c.id}
              onToggle={() => setOpenClass(openClass === c.id ? null : c.id)}
              busy={busy}
              act={act}
            />
          ))}
          <div className="row">
            <input
              className="input"
              maxLength={30}
              placeholder="새 반 이름 (예: 3학년 1반)"
              value={classDraft[d.id] || ''}
              onChange={(e) => setClassDraft({ ...classDraft, [d.id]: e.target.value })}
            />
            <button
              className="btn btn-sm"
              disabled={busy || !(classDraft[d.id] || '').trim()}
              onClick={() => {
                act('classAdd', { departmentId: d.id, name: classDraft[d.id] });
                setClassDraft({ ...classDraft, [d.id]: '' });
              }}
            >
              반 추가
            </button>
          </div>
        </div>
      ))}

      <div className="card stack">
        <h3 className="subtitle">부서 추가</h3>
        <div className="row">
          <input className="input" maxLength={30} placeholder="예: 초등부, 중고등부, 청년부" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
          <button
            className="btn btn-sm"
            disabled={busy || !deptName.trim()}
            onClick={() => {
              act('departmentAdd', { name: deptName });
              setDeptName('');
            }}
          >
            추가
          </button>
        </div>
      </div>
    </div>
  );
}

function ClassBlock({
  cls,
  students,
  open,
  onToggle,
  busy,
  act,
}: {
  cls: Roster['classes'][number];
  students: Roster['students'];
  open: boolean;
  onToggle: () => void;
  busy: boolean;
  act: (type: string, payload: Record<string, unknown>) => void;
}) {
  const [names, setNames] = useState('');
  const [agree, setAgree] = useState(false);
  const active = students.filter((s) => s.active);
  return (
    <div className="stack teacher-class">
      <button className="btn btn-sm" onClick={onToggle}>
        {open ? '▾' : '▸'} {cls.name} <span className="badge">{active.length}명</span>
      </button>
      {open && (
        <div className="stack">
          {!cls.consentConfirmed ? (
            <div className="stack">
              <p className="fine-print">
                만 14세 미만 학생의 이름을 넣으려면 보호자 동의가 필요해요. 동의를 받은 뒤 아래를 체크해 주세요. 이름 대신 별명을 써도 돼요.
              </p>
              <label className="row">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                이 반 학생들의 보호자 동의를 받았어요
              </label>
              <button className="btn btn-sm" disabled={busy || !agree} onClick={() => act('classConsent', { classId: cls.id, confirmed: true })}>
                동의 확인 저장
              </button>
            </div>
          ) : (
            <>
              <div className="stack">
                {cls.gameCode ? (
                  <p>
                    게임 반 코드: <strong>{cls.gameCode}</strong>
                  </p>
                ) : (
                  <button className="btn btn-sm" disabled={busy} onClick={() => act('classGameCode', { classId: cls.id })}>
                    게임 반 코드 받기
                  </button>
                )}
                <p className="fine-print">
                  게임에서 방을 만들 때 이 반 코드로 반을 연결하면, 출석·달란트·게임 기록이 이 명부에도 저장돼요. 게임 닉네임이 명부 이름과 같아야 해요.
                </p>
                {cls.unmatchedNames.length > 0 && (
                  <p className="fine-print">
                    명부에 없는 이름 (넣으면 기록이 이어져요): {cls.unmatchedNames.join(', ')}
                  </p>
                )}
              </div>
              {students.map((s) => (
                <div key={s.id} className="row">
                  <span style={{ opacity: s.active ? 1 : 0.5 }}>
                    {s.displayName}
                    {s.grade ? ` · ${s.grade}` : ''}
                  </span>
                  <button
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => {
                      const next = window.prompt('새 이름 (20자까지)', s.displayName);
                      if (next && next.trim() && next.trim() !== s.displayName) act('studentUpdate', { studentId: s.id, displayName: next });
                    }}
                  >
                    이름 고치기
                  </button>
                  <button className="btn btn-sm" disabled={busy} onClick={() => act('studentUpdate', { studentId: s.id, active: !s.active })}>
                    {s.active ? '쉬게 하기' : '다시 넣기'}
                  </button>
                </div>
              ))}
              <textarea
                className="input"
                rows={4}
                placeholder={'학생 이름을 한 줄에 한 명씩 (별명 가능)\n예)\n민준\n서연'}
                value={names}
                onChange={(e) => setNames(e.target.value)}
              />
              <button
                className="btn btn-sm"
                disabled={busy || !names.trim()}
                onClick={() => {
                  act('studentsAdd', { classId: cls.id, names: names.split(/\r?\n|,/) });
                  setNames('');
                }}
              >
                학생 넣기
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
