import type { Category, CustomQuestionInput, Level } from './protocol';
import { hashUrl } from './joinLink';

export interface QuizPack {
  id: string;
  title: string;
  authorChurch?: string;
  level?: Level;
  createdAt: number;
  questions: CustomQuestionInput[];
}

export interface RecentChurch {
  id?: string;
  name: string;
  lastUsedAt: number;
}

const PACKS_STORAGE_KEY = 'church_game_quiz_packs_v1';
const RECENT_CHURCHES_KEY = 'church_game_recent_churches_v1';
const CHURCH_NAME_MAP_KEY = 'church_game_church_names_v1';
const MAX_CUSTOM_QUESTIONS = 50;
const VALID_CATEGORIES = new Set<Category>(['bible', 'season', 'nature', 'korean', 'current', 'nonsense']);
const VALID_LEVELS = new Set<Level>(['elementary', 'middle', 'high', 'youth']);

export const STARTER_TEMPLATES: QuizPack[] = [
  {
    id: 'template-sermon-5',
    title: '오늘 설교 복습 5문제 템플릿',
    authorChurch: '기본 템플릿',
    level: 'elementary',
    createdAt: 0,
    questions: [
      {
        text: '오늘 말씀의 주인공은 하나님께 기도하며 용기를 얻었다.',
        answer: 'O',
        explanation: '오늘 설교 본문 내용을 떠올리며 선생님께서 문장을 바꿔 보세요!',
        category: 'bible',
      },
      {
        text: '하나님은 우리가 어릴 때보다 어른이 된 뒤의 기도만 들으신다.',
        answer: 'X',
        explanation: '하나님은 어린이와 청소년의 작은 기도도 모두 기쁘게 들으세요.',
        category: 'bible',
      },
      {
        text: '오늘 배운 말씀을 한 주 동안 가정과 학교에서 실천하기로 약속했다.',
        answer: 'O',
        explanation: '듣기만 하는 것이 아니라 삶으로 실천할 때 말씀이 살아나요!',
        category: 'bible',
      },
      {
        text: '어려운 일이 생겼을 때 혼자 숨기는 것이 가장 좋은 방법이다.',
        answer: 'X',
        explanation: '하나님께 기도하고 부모님·선생님과 나누면 함께 이겨낼 수 있어요.',
        category: 'bible',
      },
      {
        text: '예수님은 우리를 조건 없이 사랑하시고 언제나 함께해 주신다.',
        answer: 'O',
        explanation: '마태복음 28:20 — 볼지어다 내가 세상 끝날까지 너희와 항상 함께 있으리라.',
        category: 'bible',
      },
    ],
  },
  {
    id: 'template-welcome-5',
    title: '새친구 환영 아이스브레이커 5문제',
    authorChurch: '기본 템플릿',
    level: 'elementary',
    createdAt: 0,
    questions: [
      {
        text: '오늘 처음 교회학교에 온 친구는 우리 모두의 VIP 손님이다!',
        answer: 'O',
        explanation: '환영합니다! 옆 친구와 반갑게 인사해 주세요.',
        category: 'season',
      },
      {
        text: '노아의 방주에 모기는 한 쌍도 타지 못해서 지금 세상에 모기가 없다.',
        answer: 'X',
        explanation: '아쉽게도(?) 모기는 여전히 여름마다 우리를 찾아옵니다!',
        category: 'nonsense',
      },
      {
        text: '우리 부서에서 가장 웃음이 많은 사람은 바로 지금 내 옆에 있는 친구다!',
        answer: 'O',
        explanation: '옆 친구 얼굴을 보며 활짝 웃어 주세요!',
        category: 'nonsense',
      },
      {
        text: '성경은 모두 10권으로 되어 있는 아주 얇은 책이다.',
        answer: 'X',
        explanation: '성경은 구약 39권 + 신약 27권, 총 66권으로 이루어져 있어요.',
        category: 'bible',
      },
      {
        text: '교회에 올 때 성경책이 없어도, 예배를 처음 드려도 언제든 환영받는다.',
        answer: 'O',
        explanation: '누구든지 기쁜 마음으로 함께 예배하고 친구가 될 수 있어요!',
        category: 'season',
      },
    ],
  },
  {
    id: 'template-vbs-season-6',
    title: '여름성경학교·절기 특집 6문제',
    authorChurch: '기본 템플릿',
    level: 'elementary',
    createdAt: 0,
    questions: [
      {
        text: '성탄절은 예수님이 베들레헴에서 태어나신 날을 기념하는 절기이다.',
        answer: 'O',
        explanation: '온 인류를 구원하러 오신 예수님의 탄생을 기뻐하는 날이에요.',
        category: 'season',
      },
      {
        text: '부활절은 예수님이 십자가에서 돌아가신 지 10일 만에 살아나신 날이다.',
        answer: 'X',
        explanation: '예수님은 돌아가신 지 사흘(3일) 만에 다시 살아나셨어요.',
        category: 'season',
      },
      {
        text: '추수감사절은 한 해 동안 지켜 주신 하나님께 감사드리는 절기이다.',
        answer: 'O',
        explanation: '작은 일상과 열매에 감사하며 이웃과 나누는 감사 절기예요.',
        category: 'season',
      },
      {
        text: '다윗이 골리앗과 싸울 때 사용한 무기는 칼과 창이 아니라 물맷돌이었다.',
        answer: 'O',
        explanation: '다윗은 하나님을 의지하며 시냇가에서 고른 매끄러운 돌로 승리했어요.',
        category: 'bible',
      },
      {
        text: '여름성경학교(수련회)에서 친구를 배려하고 질서를 지키는 것도 예배이다.',
        answer: 'O',
        explanation: '서로 사랑하고 돕는 모습이 하나님이 기뻐하시는 산 예배예요!',
        category: 'season',
      },
      {
        text: '하나님이 홍수 후에 다시는 물로 심판하지 않겠다고 주신 약속의 징표는 별똥별이다.',
        answer: 'X',
        explanation: '하나님이 구름 속에 두신 약속의 징표는 아름다운 무지개예요(창 9:13).',
        category: 'bible',
      },
    ],
  },
];

export function makePackId(): string {
  return `pack_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeCustomQuestion(raw: Partial<CustomQuestionInput> | null | undefined): CustomQuestionInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const text = String(raw.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  const ans = String(raw.answer ?? '').trim().toUpperCase();
  if (text.length < 2 || (ans !== 'O' && ans !== 'X')) return null;
  const explanation = typeof raw.explanation === 'string' ? raw.explanation.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  const category = raw.category && VALID_CATEGORIES.has(raw.category) ? raw.category : undefined;
  return {
    text,
    answer: ans,
    ...(explanation ? { explanation } : {}),
    ...(category ? { category } : {}),
  };
}

export function sanitizeQuizPack(raw: Partial<QuizPack> | null | undefined): QuizPack | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title ?? '').trim().slice(0, 50) || '우리 교회 퀴즈팩';
  const authorChurch = typeof raw.authorChurch === 'string' ? raw.authorChurch.trim().slice(0, 30) : undefined;
  const level = raw.level && VALID_LEVELS.has(raw.level) ? raw.level : undefined;
  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  const questions: CustomQuestionInput[] = [];
  for (const item of rawQuestions) {
    const clean = sanitizeCustomQuestion(item);
    if (clean) questions.push(clean);
    if (questions.length >= MAX_CUSTOM_QUESTIONS) break;
  }
  if (questions.length === 0) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : makePackId(),
    title,
    ...(authorChurch ? { authorChurch } : {}),
    ...(level ? { level } : {}),
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    questions,
  };
}

export function createEmptyPack(title = '우리 교회 퀴즈팩', authorChurch?: string, level: Level = 'elementary'): QuizPack {
  return {
    id: makePackId(),
    title,
    ...(authorChurch?.trim() ? { authorChurch: authorChurch.trim().slice(0, 30) } : {}),
    level,
    createdAt: Date.now(),
    questions: [{ text: '', answer: 'O', explanation: '', category: 'bible' }],
  };
}

export function loadQuizPacks(): QuizPack[] {
  try {
    const raw = localStorage.getItem(PACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => sanitizeQuizPack(item))
      .filter((p): p is QuizPack => p !== null)
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function saveQuizPacks(packs: QuizPack[]): void {
  try {
    localStorage.setItem(PACKS_STORAGE_KEY, JSON.stringify(packs.slice(0, 40)));
  } catch {
    // localStorage quota or private browsing
  }
}

export function upsertQuizPack(pack: QuizPack): QuizPack[] {
  const clean = sanitizeQuizPack(pack);
  if (!clean) return loadQuizPacks();
  const list = loadQuizPacks().filter((p) => p.id !== clean.id);
  const next = [{ ...clean, createdAt: Date.now() }, ...list];
  saveQuizPacks(next);
  return next;
}

export function deleteQuizPack(id: string): QuizPack[] {
  const next = loadQuizPacks().filter((p) => p.id !== id);
  saveQuizPacks(next);
  return next;
}

// ---- Bulk Paste Parser ("카톡·메모 붙여넣기") ----

function parseAnswerToken(token: string): 'O' | 'X' | null {
  const t = token.trim().toUpperCase().replace(/^정답\s*[:=]?\s*/, '');
  if (t === 'O' || t === '○' || t === '⭕' || t === 'TRUE' || t === '참' || t === '맞다' || t === '예') return 'O';
  if (t === 'X' || t === '×' || t === '❌' || t === 'FALSE' || t === '거짓' || t === '틀리다' || t === '아니오') return 'X';
  return null;
}

function stripLeadingNumber(line: string): string {
  return line
    .replace(/^\s*(?:Q\s*\d+|문제\s*\d+|\d+)\s*[.)\-:]\s*/i, '')
    .replace(/^\s*[-•*·]\s+/, '')
    .trim();
}

export function parseBulkQuestions(raw: string): { questions: CustomQuestionInput[]; skippedLines: number } {
  const lines = raw.split(/\r?\n/);
  const questions: CustomQuestionInput[] = [];
  let skippedLines = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (questions.length >= MAX_CUSTOM_QUESTIONS) break;

    const line = stripLeadingNumber(trimmed);
    let parsed: CustomQuestionInput | null = null;

    // 1) Pipe or Tab separated: 질문 | O | 해설
    if (line.includes('|') || line.includes('\t')) {
      const parts = line.split(line.includes('|') ? '|' : '\t').map((s) => s.trim());
      if (parts.length >= 2) {
        const ans = parseAnswerToken(parts[1]);
        if (ans) {
          parsed = sanitizeCustomQuestion({
            text: parts[0],
            answer: ans,
            explanation: parts.slice(2).join(' ').trim() || undefined,
          });
        }
      }
    }

    // 2) Parenthesized / bracketed answer: 질문 (O) - 해설  or  질문 [X] : 해설
    if (!parsed) {
      const m = line.match(/^(.+?)\s*[([【]\s*(정답\s*[:=]?\s*)?([OoXx○×⭕❌]|참|거짓)\s*[\])】]\s*(?:[-–—:/|]\s*)?(.*)$/);
      if (m) {
        const ans = parseAnswerToken(m[3]);
        if (ans) {
          parsed = sanitizeCustomQuestion({
            text: m[1],
            answer: ans,
            explanation: m[4]?.trim() || undefined,
          });
        }
      }
    }

    // 3) Trailing separator with O/X: 질문 - O  or  질문 : X (해설)
    if (!parsed) {
      const m = line.match(/^(.+?)\s*[-–—:/]\s*([OoXx○×⭕❌])(?:\s*[-–—:/(]\s*(.+?)\)?)?\s*$/);
      if (m) {
        const ans = parseAnswerToken(m[2]);
        if (ans) {
          parsed = sanitizeCustomQuestion({
            text: m[1],
            answer: ans,
            explanation: m[3]?.trim() || undefined,
          });
        }
      }
    }

    if (parsed) questions.push(parsed);
    else skippedLines += 1;
  }

  return { questions, skippedLines };
}

// ---- Viral Pack Share Link (URL-safe UTF-8 Base64) & JSON Export/Import ----

interface CompactPackWire {
  v: 1;
  t: string;
  c?: string;
  l?: Level;
  q: ([string, 'O' | 'X'] | [string, 'O' | 'X', string] | [string, 'O' | 'X', string, Category])[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeQuizPack(pack: QuizPack): string {
  const clean = sanitizeQuizPack(pack);
  if (!clean) return '';
  const wire: CompactPackWire = {
    v: 1,
    t: clean.title,
    ...(clean.authorChurch ? { c: clean.authorChurch } : {}),
    ...(clean.level ? { l: clean.level } : {}),
    q: clean.questions.map((item) => {
      if (item.category) return [item.text, item.answer, item.explanation ?? '', item.category];
      if (item.explanation) return [item.text, item.answer, item.explanation];
      return [item.text, item.answer];
    }),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(wire));
  return bytesToBase64Url(bytes);
}

export function decodeQuizPack(encoded: string): QuizPack | null {
  try {
    if (!encoded || encoded.length > 24000) return null;
    const bytes = base64UrlToBytes(encoded.trim());
    const json = new TextDecoder().decode(bytes);
    const wire = JSON.parse(json) as Partial<CompactPackWire>;
    if (!wire || !Array.isArray(wire.q)) return null;
    const questions: CustomQuestionInput[] = [];
    for (const tuple of wire.q) {
      if (!Array.isArray(tuple) || tuple.length < 2) continue;
      const q = sanitizeCustomQuestion({
        text: tuple[0],
        answer: tuple[1],
        explanation: tuple[2] || undefined,
        category: tuple[3] as Category | undefined,
      });
      if (q) questions.push(q);
      if (questions.length >= MAX_CUSTOM_QUESTIONS) break;
    }
    return sanitizeQuizPack({
      id: makePackId(),
      title: wire.t ?? '공유받은 퀴즈팩',
      authorChurch: wire.c,
      level: wire.l,
      createdAt: Date.now(),
      questions,
    });
  } catch {
    return null;
  }
}

export function buildPackShareUrl(pack: QuizPack): string {
  const encoded = encodeQuizPack(pack);
  return hashUrl(`/host?pack=${encoded}`);
}

export function buildPackKakaoShareText(pack: QuizPack): string {
  const url = buildPackShareUrl(pack);
  const from = pack.authorChurch ? `${pack.authorChurch}에서 만든 ` : '';
  return [
    `📦 [교회학교 3D OX 퀴즈팩 공유]`,
    `${from}「${pack.title}」 (${pack.questions.length}문제)`,
    `👉 링크를 열면 바로 우리 교회 방을 만들 수 있어요!`,
    url,
  ].join('\n');
}

export function exportQuizPackJson(pack: QuizPack): string {
  const clean = sanitizeQuizPack(pack) ?? pack;
  return JSON.stringify(
    {
      format: 'church-game-quiz-pack-v1',
      title: clean.title,
      authorChurch: clean.authorChurch ?? '',
      level: clean.level ?? 'elementary',
      questions: clean.questions,
    },
    null,
    2,
  );
}

export function parseQuizPackJson(raw: string): QuizPack | null {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return sanitizeQuizPack({ title: '불러온 퀴즈팩', questions: parsed });
    }
    return sanitizeQuizPack({
      title: parsed?.title,
      authorChurch: parsed?.authorChurch,
      level: parsed?.level,
      questions: parsed?.questions,
    });
  } catch {
    return null;
  }
}

// ---- Multi-Church Persistence (recent churches + churchId -> churchName map) ----

export function loadRecentChurches(): RecentChurch[] {
  try {
    const raw = localStorage.getItem(RECENT_CHURCHES_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((c): c is RecentChurch => !!c && typeof c.name === 'string' && c.name.trim().length > 0)
      .sort((a, b) => (b.lastUsedAt || 0) - (a.lastUsedAt || 0))
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function rememberChurch(name: string, id?: string): RecentChurch[] {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed || trimmed === '송출 PC' || trimmed === '우리 교회') return loadRecentChurches();
  try {
    if (id) {
      const mapRaw = localStorage.getItem(CHURCH_NAME_MAP_KEY);
      const map: Record<string, string> = mapRaw ? JSON.parse(mapRaw) : {};
      map[id] = trimmed;
      localStorage.setItem(CHURCH_NAME_MAP_KEY, JSON.stringify(map));
    }
    const existing = loadRecentChurches().filter((c) => c.name !== trimmed);
    const next: RecentChurch[] = [{ id, name: trimmed, lastUsedAt: Date.now() }, ...existing].slice(0, 6);
    localStorage.setItem(RECENT_CHURCHES_KEY, JSON.stringify(next));
    return next;
  } catch {
    return loadRecentChurches();
  }
}

export function getRememberedChurchName(churchId?: string): string | null {
  if (!churchId) return null;
  try {
    const raw = localStorage.getItem(CHURCH_NAME_MAP_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[churchId] === 'string' && map[churchId].trim() ? map[churchId].trim() : null;
  } catch {
    return null;
  }
}

export function getLastChurchName(): string {
  return loadRecentChurches()[0]?.name ?? '';
}
