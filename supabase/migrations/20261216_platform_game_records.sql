-- 여러 교회 공개용 (1단계): 게임 기록을 church_platform 표에 옮겨 적기 위한 작은 추가.
-- 시험용 공개 프로젝트(church-quiz-public)에만 적용. 운영 DB(church_game)는 건드리지 않는다.
--
-- 1) classes.game_code: 게임에서 쓰는 "반 코드". 선생님 화면에서 서버가 무작위 6자로 만들어 준다.
--    게임 쪽 반 기록(출석·달란트·게임)이 이 코드로 저장되면, 서버가 같은 내용을 이 반의 표에도 적는다.
-- 2) talent_ledger.source_id: 게임 서버 장부의 줄 번호(uuid). 같은 줄을 두 번 적지 않게 한다.

ALTER TABLE church_platform.classes
  ADD COLUMN IF NOT EXISTS game_code text CHECK (game_code IS NULL OR game_code ~ '^[a-z0-9]{6}$');
CREATE UNIQUE INDEX IF NOT EXISTS classes_game_code_key ON church_platform.classes (game_code);

ALTER TABLE church_platform.talent_ledger
  ADD COLUMN IF NOT EXISTS source_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS talent_ledger_source_id_key ON church_platform.talent_ledger (source_id);
