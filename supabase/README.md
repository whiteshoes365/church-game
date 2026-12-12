# church-game Supabase

운영 기록은 무료 플랜 프로젝트(ref `dilqbdgzzgrhstcytonl`, 표시 이름은 대시보드에서 `church`로 바꿔 주세요)에 저장합니다.
찬양 튜너 기존 테이블은 `public`에 그대로 두고, 교회학교 게임 기록만 스키마 `church_game`에 둡니다.

적용된 마이그레이션:
- `church_game_records` — 처음 public.`church_*` 테이블 생성
- `church_sync_search_path` — 트리거 함수 search_path 고정
- `move_church_game_schema` — 테이블을 `church_game` 스키마로 옮기고 접두어를 제거 (`classes`, `members`, `attendance`, `talent_ledger`, `shop_items`, `games`)
- `20261112_question_reports` — 문제 신고(`question_reports`)와 검토/숨김(`question_reviews`). **운영 적용은 승인 후.** 검토 비밀번호는 서버 환경 변수 `QUESTION_REVIEW_PASSWORD`(값은 커밋하지 않음).

아직 적용하지 않은 마이그레이션:
- `20261212_multi_church_schema` — 여러 교회 공개용 새 구조(교회 > 부서 > 반 > 학생 명부 > 출석·게임·달란트). 새 스키마 `church_platform`에 표를 새로 만들 뿐, `church_game`은 건드리지 않습니다. 서버 코드는 아직 이 표를 쓰지 않습니다. **운영 적용은 승인 후.** 교사 계정은 Supabase Auth(`auth.users`)를 씁니다.

권한: RLS 켜짐, 정책 없음, 스키마/테이블 권한은 `service_role`과 `postgres`만.

Data API로 쓰려면 대시보드 Settings → API → Exposed schemas에 `church_game`을 추가해야 합니다. 서버는 `Accept-Profile`/`Content-Profile: church_game` 헤더를 씁니다.

서버는 `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`가 있을 때만 Supabase를 쓰고, 없으면 로컬 JSON 파일로 동작합니다(`npm run verify`는 오프라인).

저장 방식: 반 기록은 메모리를 먼저 바꾸고, Supabase 저장은 뒤에서 차례로 보냅니다(같은 반에 몰리면 합치고, 실패하면 다시 시도). 메시지가 아직 안 불러온 반을 쓰면 먼저 비동기로 불러온 뒤 처리하므로 DB 응답을 기다리는 동안 다른 접속이 멈추지 않습니다. 서버가 꺼질 때(SIGTERM) 남은 저장을 마저 보냅니다. 가짜 DB로 확인: `npm run verify:async`.

실제 DB 검사: `npm run verify:supabase` (환경 변수 필요, 끝나면 테스트 행을 지웁니다).

## 공개용 프로젝트 (여러 교회용, 시험 중)

- 공개용은 지금 운영 프로젝트와 **다른** Supabase 프로젝트를 쓴다. `20261212_multi_church_schema.sql` 은 그 시험 프로젝트에만 적용했다. 운영 프로젝트에는 적용하지 않았다.
- 서버 설정(환경 변수, 둘 다 있을 때만 켜짐):
  - `PLATFORM_SUPABASE_URL`: 공개용 프로젝트 주소
  - `PLATFORM_SUPABASE_SERVICE_ROLE_KEY`: 공개용 프로젝트의 서버 전용 비밀 키 (깃에 넣지 말 것, 로그에 찍지 말 것)
  - `PLATFORM_SUPABASE_PUBLISHABLE_KEY`: 브라우저 로그인용 공개 키 (비밀 아님). 셋 다 있어야 `/teacher` 로그인 화면이 켜진다.
- Supabase 화면에서 할 일:
  1. Settings → API → Exposed schemas 에 `church_platform` 추가 (anon/authenticated 권한은 막혀 있어 브라우저는 그래도 못 읽음)
  2. Authentication → URL Configuration 에 게임 주소를 Site URL / Redirect URL 로 등록 (이메일 로그인 링크가 돌아올 곳)
  3. 구글 로그인은 Google Cloud 에서 OAuth 클라이언트를 만든 뒤 Authentication → Providers → Google 에 등록 (나중 단계)
- 검사: `npm run verify:platform` (가짜 저장소로 확인, 진짜 Supabase 에 연결하지 않음)
