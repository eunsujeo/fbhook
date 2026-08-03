-- bcm_whk_l — 수신 웹훅 인박스 (설계 원본: waas-wiki BC/설계/03-bcm-db.md — PostgreSQL JSONB → MySQL JSON 번역)
-- 실제 테이블 생성은 DBA/담당자 몫 — 이 파일은 사본(참조용)이다. 2026-08-03 bank_service 에 적용됨.
CREATE TABLE bcm_whk_l (
  noti_id       VARCHAR(64)  PRIMARY KEY  COMMENT '웹훅 알림 id — 벤더 v2 UUID. unique 가 중복 수신 방어',
  evnt_typ      VARCHAR(64)  NOT NULL     COMMENT '벤더 eventType (transaction.status.updated 등) — 벤더 값 그대로',
  vndr_tx_id    VARCHAR(64)  NULL         COMMENT '벤더 tx id — 이 알림이 가리키는 거래',
  payload       JSON         NOT NULL     COMMENT '알림 원본 그대로 — 판단·원본 보관의 입력',
  rcv_dttm      VARCHAR(16)  NOT NULL     COMMENT '수신 일시 (yyyyMMddHHmmss)',
  prcs_yn       VARCHAR(1)   NOT NULL DEFAULT 'N'  COMMENT '판단 처리 여부 (Y/N)',
  prcs_dttm     VARCHAR(16)  NULL         COMMENT '처리 일시',
  -- 감사 4컬럼 (코어 규약 — 자동 처리 행은 시스템 센티넬. brcd 센티넬 '0000' 은 임의값 — 코어 관례 확인 필요)
  frst_reg_empno  VARCHAR(6) NOT NULL DEFAULT 'SYSTEM',
  frst_reg_brcd   VARCHAR(4) NOT NULL DEFAULT '0000',
  last_chng_empno VARCHAR(6) NOT NULL DEFAULT 'SYSTEM',
  last_chng_brcd  VARCHAR(4) NOT NULL DEFAULT '0000',
  INDEX idx_bcm_whk_pick (prcs_yn, rcv_dttm)  -- 판단 워커의 집기 — 미처리 오래된 순
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
