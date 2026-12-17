import { useEffect, useMemo, useRef, useState } from 'react';
import type { Category, CustomQuestionInput, Level } from '../protocol';
import { CATEGORY_LABELS } from '../categories';
import { LEVEL_OPTIONS } from '../levels';
import {
  buildPackKakaoShareText,
  createEmptyPack,
  exportQuizPackJson,
  parseBulkQuestions,
  parseQuizPackJson,
  sanitizeCustomQuestion,
  STARTER_TEMPLATES,
  type QuizPack,
} from '../quizPacks';
import '../styles/viral-kit.css';

type EditorTab = 'edit' | 'bulk' | 'templates';

const BULK_SAMPLE = [
  '1. 다윗은 물맷돌로 골리앗을 이겼다 | O | 사무엘상 17장 말씀이에요',
  '2. 성경은 모두 50권으로 되어 있다 (X) - 구약 39권, 신약 27권으로 총 66권이에요',
  '3. 예수님은 베들레헴에서 태어나셨다 | O | 성탄절에 기념하는 말씀이에요',
].join('\n');

const CATEGORY_CHOICES: { value: '' | Category; label: string }[] = [
  { value: '', label: '분류 없음' },
  { value: 'bible', label: CATEGORY_LABELS.bible },
  { value: 'season', label: CATEGORY_LABELS.season },
  { value: 'nonsense', label: CATEGORY_LABELS.nonsense },
  { value: 'nature', label: CATEGORY_LABELS.nature },
  { value: 'korean', label: CATEGORY_LABELS.korean },
  { value: 'current', label: CATEGORY_LABELS.current },
];

interface Props {
  open: boolean;
  initialPack?: QuizPack | null;
  defaultChurchName?: string;
  defaultLevel?: Level;
  savedPacks?: QuizPack[];
  onClose: () => void;
  onSave: (pack: QuizPack) => void;
  onDelete?: (packId: string) => void;
}

export function QuizPackEditor({
  open,
  initialPack,
  defaultChurchName,
  defaultLevel = 'elementary',
  savedPacks = [],
  onClose,
  onSave,
  onDelete,
}: Props) {
  const [tab, setTab] = useState<EditorTab>('edit');
  const [packId, setPackId] = useState('');
  const [title, setTitle] = useState('');
  const [authorChurch, setAuthorChurch] = useState('');
  const [level, setLevel] = useState<Level>(defaultLevel);
  const [questions, setQuestions] = useState<CustomQuestionInput[]>([]);
  const [bulkText, setBulkText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const base = initialPack
      ? {
          ...initialPack,
          questions: initialPack.questions.map((q) => ({ ...q })),
        }
      : createEmptyPack('우리 교회 OX 퀴즈팩', defaultChurchName, defaultLevel);
    setPackId(base.id);
    setTitle(base.title);
    setAuthorChurch(base.authorChurch ?? defaultChurchName ?? '');
    setLevel(base.level ?? defaultLevel);
    setQuestions(base.questions.length > 0 ? base.questions : [{ text: '', answer: 'O', explanation: '', category: 'bible' }]);
    setTab('edit');
    setBulkText('');
    setNotice(null);
    setError(null);
  }, [open, initialPack, defaultChurchName, defaultLevel]);

  const bulkResult = useMemo(() => parseBulkQuestions(bulkText), [bulkText]);
  const validQuestions = useMemo(
    () => questions.map((q) => sanitizeCustomQuestion(q)).filter((q): q is CustomQuestionInput => q !== null),
    [questions],
  );

  if (!open) return null;

  function flashNotice(msg: string) {
    setError(null);
    setNotice(msg);
    window.setTimeout(() => setNotice((cur) => (cur === msg ? null : cur)), 2800);
  }

  function updateQuestion(index: number, patch: Partial<CustomQuestionInput>) {
    setQuestions((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addQuestion() {
    if (questions.length >= 50) {
      setError('한 퀴즈팩은 최대 50문제까지 넣을 수 있어요.');
      return;
    }
    setQuestions((prev) => [...prev, { text: '', answer: 'O', explanation: '', category: 'bible' }]);
  }

  function removeQuestion(index: number) {
    setQuestions((prev) => {
      if (prev.length <= 1) return [{ text: '', answer: 'O', explanation: '', category: 'bible' }];
      return prev.filter((_, i) => i !== index);
    });
  }

  function moveQuestion(index: number, dir: -1 | 1) {
    setQuestions((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function applyBulk(mode: 'append' | 'replace') {
    if (bulkResult.questions.length === 0) {
      setError('인식된 문제가 없어요. "질문 | O | 해설" 또는 "1. 질문 (O) - 해설" 형식으로 붙여 넣어 주세요.');
      return;
    }
    setQuestions((prev) => {
      const existing = mode === 'replace' ? [] : prev.filter((q) => q.text.trim().length > 0);
      return [...existing, ...bulkResult.questions].slice(0, 50);
    });
    setBulkText('');
    setTab('edit');
    flashNotice(`${bulkResult.questions.length}문제를 가져왔어요!`);
  }

  function loadTemplate(tpl: QuizPack) {
    setTitle(tpl.title.replace(/\s*템플릿$/, ''));
    if (tpl.level) setLevel(tpl.level);
    setQuestions(tpl.questions.map((q) => ({ ...q })));
    setTab('edit');
    flashNotice(`「${tpl.title}」 ${tpl.questions.length}문제를 채웠어요. 자유롭게 수정해 보세요!`);
  }

  function buildDraftPack(): QuizPack | null {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('퀴즈팩 제목을 입력해 주세요.');
      return null;
    }
    if (validQuestions.length === 0) {
      setError('문제를 1개 이상 입력해 주세요 (질문 2글자 이상).');
      return null;
    }
    return {
      id: packId,
      title: cleanTitle.slice(0, 50),
      ...(authorChurch.trim() ? { authorChurch: authorChurch.trim().slice(0, 30) } : {}),
      level,
      createdAt: Date.now(),
      questions: validQuestions,
    };
  }

  function handleSave() {
    const draft = buildDraftPack();
    if (!draft) return;
    onSave(draft);
  }

  async function handleCopyShareLink() {
    const draft = buildDraftPack();
    if (!draft) return;
    const shareText = buildPackKakaoShareText(draft);
    if (shareText.length > 6000) {
      setError('문제가 많아 링크가 너무 길어졌어요. 15~20문제 이하로 나누거나 JSON 파일로 공유해 주세요.');
      return;
    }
    try {
      await navigator.clipboard.writeText(shareText);
      flashNotice('카톡 공유 링크를 복사했어요! 사역자방·교사방에 바로 붙여 넣으세요.');
    } catch {
      setError('클립보드 복사에 실패했어요. 브라우저 권한을 확인해 주세요.');
    }
  }

  function handleExportJson() {
    const draft = buildDraftPack();
    if (!draft) return;
    const blob = new Blob([exportQuizPackJson(draft)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.title.replace(/[^\w가-힣-]+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashNotice('JSON 파일로 저장했어요.');
  }

  function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseQuizPackJson(String(reader.result ?? ''));
      if (!parsed) {
        setError('올바른 퀴즈팩 JSON 파일이 아니에요.');
        return;
      }
      setTitle(parsed.title);
      if (parsed.authorChurch) setAuthorChurch(parsed.authorChurch);
      if (parsed.level) setLevel(parsed.level);
      setQuestions(parsed.questions);
      setTab('edit');
      flashNotice(`「${parsed.title}」 ${parsed.questions.length}문제를 불러왔어요!`);
    };
    reader.readAsText(file, 'utf-8');
  }

  const isExistingSaved = !!initialPack && savedPacks.some((p) => p.id === initialPack.id);

  return (
    <div className="vk-modal-backdrop" role="dialog" aria-modal="true" aria-label="우리 교회 퀴즈팩 편집기">
      <div className="vk-modal">
        <div className="vk-modal-head">
          <h2 className="vk-modal-title">📦 우리 교회 퀴즈팩 만들기 · 편집</h2>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            닫기
          </button>
        </div>

        <div className="vk-modal-meta">
          <input
            className="input input-sm"
            placeholder="퀴즈팩 제목 (예: 이번 주 설교 복습)"
            maxLength={50}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            className="input input-sm"
            placeholder="만든 교회/부서 (선택)"
            maxLength={30}
            value={authorChurch}
            onChange={(e) => setAuthorChurch(e.target.value)}
          />
          <select className="vk-select" aria-label="추천 난이도" value={level} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVEL_OPTIONS.map((lv) => (
              <option key={lv.value} value={lv.value}>
                {lv.label} 추천
              </option>
            ))}
          </select>
        </div>

        <div className="vk-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'edit'} className={`vk-tab ${tab === 'edit' ? 'on' : ''}`} onClick={() => setTab('edit')}>
            카드 편집 ({validQuestions.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'bulk'} className={`vk-tab ${tab === 'bulk' ? 'on' : ''}`} onClick={() => setTab('bulk')}>
            카톡·메모 붙여넣기
          </button>
          <button type="button" role="tab" aria-selected={tab === 'templates'} className={`vk-tab ${tab === 'templates' ? 'on' : ''}`} onClick={() => setTab('templates')}>
            템플릿·불러오기
          </button>
        </div>

        <div className="vk-modal-body">
          {error && <p className="form-error" style={{ margin: 0 }}>{error}</p>}
          {notice && <p className="share-kit-feedback">{notice}</p>}

          {tab === 'edit' && (
            <>
              {questions.map((q, i) => (
                <div key={i} className="vk-q-card">
                  <div className="vk-q-card-top">
                    <span className="vk-q-num">문제 {i + 1}</span>
                    <div className="row" style={{ gap: 4 }}>
                      <button type="button" className="chip" disabled={i === 0} onClick={() => moveQuestion(i, -1)} aria-label="위로">
                        ↑
                      </button>
                      <button type="button" className="chip" disabled={i === questions.length - 1} onClick={() => moveQuestion(i, 1)} aria-label="아래로">
                        ↓
                      </button>
                      <button type="button" className="chip" onClick={() => removeQuestion(i)}>
                        삭제
                      </button>
                    </div>
                  </div>
                  <div className="vk-q-main">
                    <input
                      className="input input-sm"
                      placeholder="OX 질문을 입력하세요 (최대 160자)"
                      maxLength={160}
                      value={q.text}
                      onChange={(e) => updateQuestion(i, { text: e.target.value })}
                    />
                    <div className="vk-ox-toggle">
                      <button
                        type="button"
                        className={`vk-ox-btn o ${q.answer === 'O' ? 'on' : ''}`}
                        onClick={() => updateQuestion(i, { answer: 'O' })}
                      >
                        O
                      </button>
                      <button
                        type="button"
                        className={`vk-ox-btn x ${q.answer === 'X' ? 'on' : ''}`}
                        onClick={() => updateQuestion(i, { answer: 'X' })}
                      >
                        X
                      </button>
                    </div>
                  </div>
                  <div className="vk-q-sub">
                    <input
                      className="input input-sm"
                      placeholder="정답 해설 또는 성경 구절 (선택, 최대 200자)"
                      maxLength={200}
                      value={q.explanation ?? ''}
                      onChange={(e) => updateQuestion(i, { explanation: e.target.value })}
                    />
                    <select
                      className="vk-select"
                      aria-label="문제 분류"
                      value={q.category ?? ''}
                      onChange={(e) => updateQuestion(i, { category: (e.target.value || undefined) as Category | undefined })}
                    >
                      {CATEGORY_CHOICES.map((c) => (
                        <option key={c.value || 'none'} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-sm" onClick={addQuestion} disabled={questions.length >= 50}>
                + 문제 추가 ({questions.length}/50)
              </button>
            </>
          )}

          {tab === 'bulk' && (
            <>
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <p className="fine-print" style={{ margin: 0 }}>
                  ChatGPT나 카톡·메모장에 적어 둔 문제를 그대로 붙여 넣으세요!
                  <br />
                  지원 형식: <code>질문 | O | 해설</code> 또는 <code>1. 질문 (X) - 해설</code>
                </p>
                <button type="button" className="btn btn-sm" onClick={() => setBulkText(BULK_SAMPLE)}>
                  예시 채우기
                </button>
              </div>
              <textarea
                className="vk-bulk-textarea"
                placeholder={'1. 오늘 설교 주인공은 다윗이다 | O | 사무엘상 17장\n2. 성경은 모두 50권이다 (X) - 총 66권이에요'}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
              />
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span className="fine-print" style={{ margin: 0 }}>
                  인식됨: <b>{bulkResult.questions.length}문제</b>
                  {bulkResult.skippedLines > 0 && ` · 건너뛴 줄 ${bulkResult.skippedLines}개`}
                </span>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="btn btn-sm" disabled={bulkResult.questions.length === 0} onClick={() => applyBulk('append')}>
                    기존 문제에 추가
                  </button>
                  <button type="button" className="btn btn-sm btn-primary" disabled={bulkResult.questions.length === 0} onClick={() => applyBulk('replace')}>
                    이 목록으로 덮어쓰기
                  </button>
                </div>
              </div>
              {bulkResult.questions.length > 0 && (
                <div className="vk-bulk-preview">
                  {bulkResult.questions.map((q, idx) => (
                    <div key={idx} className="vk-bulk-row">
                      <span className={`ox-mini ${q.answer.toLowerCase()}`}>{q.answer}</span>
                      <div>
                        <div>
                          <b>{idx + 1}.</b> {q.text}
                        </div>
                        {q.explanation && <div className="fine-print">{q.explanation}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'templates' && (
            <>
              <p className="picker-label" style={{ margin: 0 }}>
                30초 만에 시작하는 추천 템플릿
              </p>
              <div className="vk-template-grid">
                {STARTER_TEMPLATES.map((tpl) => (
                  <div key={tpl.id} className="vk-template-card">
                    <div>
                      <h4>{tpl.title}</h4>
                      <p>{tpl.questions.length}문제 · 바로 수정해서 사용</p>
                    </div>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => loadTemplate(tpl)}>
                      이 템플릿 채우기
                    </button>
                  </div>
                ))}
              </div>

              <p className="picker-label" style={{ margin: '8px 0 0' }}>
                파일로 백업 · 다른 선생님과 주고받기
              </p>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
                  JSON 파일 불러오기
                </button>
                <button type="button" className="btn btn-sm" onClick={handleExportJson} disabled={validQuestions.length === 0}>
                  현재 팩 JSON 저장
                </button>
                <input ref={fileInputRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImportJson} />
              </div>

              {savedPacks.length > 0 && (
                <>
                  <p className="picker-label" style={{ margin: '8px 0 0' }}>
                    내 브라우저에 저장된 퀴즈팩 ({savedPacks.length})
                  </p>
                  <div className="pack-list-chips">
                    {savedPacks.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`pack-chip ${p.id === packId ? 'on' : ''}`}
                        onClick={() => {
                          setPackId(p.id);
                          setTitle(p.title);
                          setAuthorChurch(p.authorChurch ?? '');
                          if (p.level) setLevel(p.level);
                          setQuestions(p.questions.map((q) => ({ ...q })));
                          setTab('edit');
                        }}
                      >
                        <span>{p.title}</span>
                        <small>{p.questions.length}문제</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="vk-modal-foot">
          <span className="badge">총 {validQuestions.length}문제</span>
          <div className="vk-foot-actions">
            {isExistingSaved && onDelete && (
              <button
                type="button"
                className="btn btn-sm vk-btn-danger"
                onClick={() => {
                  onDelete(packId);
                  onClose();
                }}
              >
                삭제
              </button>
            )}
            <button type="button" className="btn btn-sm vk-btn-kakao" onClick={handleCopyShareLink} disabled={validQuestions.length === 0}>
              💬 카톡 공유 링크 복사
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={handleSave} disabled={validQuestions.length === 0}>
              저장하고 사용하기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
