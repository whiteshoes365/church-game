-- 여러 교회 공개용 데이터 구조 (1단계 설계안).
-- 새 스키마 church_platform 에 표를 새로 만든다. 지금 쓰는 church_game 스키마와 표, 행은 건드리지 않는다.
-- 운영 DB 적용은 승인 후. 지금 서버 코드는 아직 이 표를 쓰지 않는다 (옮기는 작업은 다음 단계).
--
-- 구조: 교회 > 부서 > 반 > 학생 명부 > 주별 기록(출석·게임·달란트·방주)
-- 로그인: 교사는 Supabase Auth 계정(auth.users)으로, 학생은 계정 없이 기기 + 교사 승인.
-- 학생 개인정보는 최소: 표시 이름(별명 가능)과 학년만. 생일·연락처·사진은 받지 않는다.
-- 만 14세 미만은 보호자 동의가 필요하므로, 반마다 "동의 받음" 확인 시각과 확인한 교사를 남긴다.
-- 권한: RLS 켜짐, 정책 없음, service_role 과 postgres 만 (지금 church_game 과 같은 방식).
--        브라우저가 직접 읽고 쓰지 않고, 게임 서버가 교회 범위를 확인한 뒤에만 접근한다.

CREATE SCHEMA IF NOT EXISTS church_platform;

-- 교회 (가입 단위). plan: trial(무료 시범) / paid / paused
CREATE TABLE IF NOT EXISTS church_platform.churches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  plan text NOT NULL DEFAULT 'trial' CHECK (plan IN ('trial', 'paid', 'paused')),
  free_uses_limit integer NOT NULL DEFAULT 10 CHECK (free_uses_limit >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 교회 담당자: owner(교회 관리자) / teacher(반 담당 교사)
CREATE TABLE IF NOT EXISTS church_platform.church_staff (
  church_id uuid NOT NULL REFERENCES church_platform.churches (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'teacher')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (church_id, user_id)
);
CREATE INDEX IF NOT EXISTS church_staff_user_idx ON church_platform.church_staff (user_id);

-- 교사 초대 링크. 토큰 원문은 저장하지 않고 해시만.
CREATE TABLE IF NOT EXISTS church_platform.church_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES church_platform.churches (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'teacher' CHECK (role IN ('owner', 'teacher')),
  token_hash text NOT NULL UNIQUE,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

-- 부서 (초등부, 중고등부, 청년부 …)
CREATE TABLE IF NOT EXISTS church_platform.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES church_platform.churches (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (church_id, name),
  UNIQUE (church_id, id)
);

-- 반. 지금의 "반 코드 + 교사 PIN" 한 덩어리를 대신한다.
CREATE TABLE IF NOT EXISTS church_platform.classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL,
  department_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  weekly_cap integer NOT NULL DEFAULT 20 CHECK (weekly_cap BETWEEN 0 AND 1000),
  consent_confirmed_at timestamptz, -- 만 14세 미만 보호자 동의를 받았다고 교사가 확인한 시각
  consent_confirmed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (church_id, department_id) REFERENCES church_platform.departments (church_id, id) ON DELETE CASCADE,
  UNIQUE (department_id, name),
  UNIQUE (church_id, id)
);

-- 학생 명부. 표시 이름(별명 가능)과 학년만.
CREATE TABLE IF NOT EXISTS church_platform.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL,
  class_id uuid NOT NULL,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 20),
  grade text CHECK (grade IS NULL OR char_length(grade) <= 10),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (church_id, class_id) REFERENCES church_platform.classes (church_id, id) ON DELETE CASCADE,
  UNIQUE (class_id, display_name),
  UNIQUE (church_id, id)
);

-- 학생 기기 (계정 없이 이 기기 = 이 학생). 기기 ID 원문 대신 해시. 교사가 승인해야 연결.
CREATE TABLE IF NOT EXISTS church_platform.student_devices (
  device_hash text NOT NULL,
  church_id uuid NOT NULL,
  student_id uuid NOT NULL,
  approved_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  approved_at timestamptz,
  last_seen_at timestamptz,
  FOREIGN KEY (church_id, student_id) REFERENCES church_platform.students (church_id, id) ON DELETE CASCADE,
  PRIMARY KEY (church_id, device_hash)
);

-- 주별 출석. week_id 는 지금 코드와 같은 형식(예: 2026-W50, 한국 시간 기준).
CREATE TABLE IF NOT EXISTS church_platform.attendance (
  student_id uuid NOT NULL REFERENCES church_platform.students (id) ON DELETE CASCADE,
  week_id text NOT NULL CHECK (week_id ~ '^[0-9]{4}-W[0-9]{2}$'),
  via text NOT NULL DEFAULT 'join' CHECK (via IN ('join', 'game', 'teacher')),
  marked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, week_id)
);

-- 게임 한 판 기록과 참가자 점수
CREATE TABLE IF NOT EXISTS church_platform.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES church_platform.churches (id) ON DELETE CASCADE,
  class_id uuid,
  week_id text NOT NULL CHECK (week_id ~ '^[0-9]{4}-W[0-9]{2}$'),
  room_title text NOT NULL DEFAULT '' CHECK (char_length(room_title) <= 60),
  level text,
  total_questions integer NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
  team jsonb,
  played_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (church_id, class_id) REFERENCES church_platform.classes (church_id, id) ON DELETE SET NULL (class_id)
);
CREATE INDEX IF NOT EXISTS games_church_played_idx ON church_platform.games (church_id, played_at DESC);

CREATE TABLE IF NOT EXISTS church_platform.game_players (
  game_id uuid NOT NULL REFERENCES church_platform.games (id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES church_platform.students (id) ON DELETE CASCADE,
  score integer NOT NULL DEFAULT 0 CHECK (score >= 0),
  team_id text,
  mvp boolean NOT NULL DEFAULT false,
  PRIMARY KEY (game_id, student_id)
);

-- 달란트 장부 (지급·차감·상점)
CREATE TABLE IF NOT EXISTS church_platform.talent_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES church_platform.students (id) ON DELETE CASCADE,
  week_id text NOT NULL CHECK (week_id ~ '^[0-9]{4}-W[0-9]{2}$'),
  kind text NOT NULL CHECK (kind IN ('attendance', 'game', 'mvp', 'team', 'manual', 'shop')),
  delta integer NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 60),
  game_id uuid REFERENCES church_platform.games (id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS talent_ledger_student_idx ON church_platform.talent_ledger (student_id, created_at DESC);

-- 학생별 누적 합계·꾸미기·방주 진행 (자주 바뀌는 묶음이라 한 줄에 jsonb 로)
CREATE TABLE IF NOT EXISTS church_platform.student_progress (
  student_id uuid PRIMARY KEY REFERENCES church_platform.students (id) ON DELETE CASCADE,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  cosmetics jsonb NOT NULL DEFAULT '{}'::jsonb,
  ark jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 비밀번호·PIN 틀린 횟수 (서버를 다시 켜도 잠금이 풀리지 않게)
CREATE TABLE IF NOT EXISTS church_platform.pin_failures (
  scope text NOT NULL,        -- 예: 'room-join', 'teacher-pin'
  subject_hash text NOT NULL, -- 기기·접속 주소 등의 해시 (원문 저장 안 함)
  fail_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, subject_hash)
);

-- 시범 이용 횟수. 1회 = 끝까지 마친 게임 한 판 (시범 무료 10회 계산용).
CREATE TABLE IF NOT EXISTS church_platform.church_usage (
  church_id uuid NOT NULL REFERENCES church_platform.churches (id) ON DELETE CASCADE,
  game_id uuid NOT NULL REFERENCES church_platform.games (id) ON DELETE CASCADE,
  counted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (church_id, game_id)
);

-- ---- 권한: 브라우저(anon/authenticated)는 직접 못 읽고 못 씀. 게임 서버(service_role)만. ----
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'churches', 'church_staff', 'church_invites', 'departments', 'classes', 'students',
    'student_devices', 'attendance', 'games', 'game_players', 'talent_ledger',
    'student_progress', 'pin_failures', 'church_usage'
  ] LOOP
    EXECUTE format('ALTER TABLE church_platform.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE church_platform.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE church_platform.%I TO postgres, service_role', t);
  END LOOP;
END $$;

REVOKE ALL ON SCHEMA church_platform FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA church_platform TO postgres, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA church_platform TO postgres, service_role;
