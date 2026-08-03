# NEXT — 다음 할 일 (자기완결)

새 세션은 이 문서만 보고 이어간다. 설계 방향·규칙은 [CLAUDE.md](CLAUDE.md), 실행법·시나리오 상세는 [README.md](README.md).

## 현재 상태 (2026-08-03)

- 스캐폴딩 완료 — Kotlin 2.4.0 · Ktor 3.5.1 · `./gradlew build` 통과.
- **로컬 스모크 통과** (SKIP_SIGNATURE_VERIFY=true · 모의 payload):
  - 수신 3단계 → 200 ✓
  - 같은 `id` 재전달 → `DUPLICATE` 로그 + 200, 인박스 1행 유지 ✓
  - 워커 2초 주기 집기 → `prcs_yn=Y` 처리 표시 ✓
- **아직 안 한 것**: 실제 Fireblocks 웹훅 수신 전부 (아래 체크리스트).

## 할 일 체크리스트 (순서대로)

### 0. 준비물

- [ ] **Fireblocks sandbox(또는 testnet) 워크스페이스 접근** — 웹훅 v2 를 등록할 수 있어야 한다. 없으면 여기서 멈춤 — 발급이 선행.
- [ ] **JWKS URL 확인** — 공식 문서 developers.fireblocks.com/reference/validating-webhooks 에서 환경별(sandbox/production) JWKS 엔드포인트 값을 확인해 `.env` 의 `FIREBLOCKS_JWKS_URL` 에 넣는다. 문서에 없으면 CSM 에 문의.
- [ ] `cloudflared` 설치 (`brew install cloudflared`).

### 1. 공개 URL + 웹훅 등록

- [ ] `./gradlew run` 으로 서버 기동 → `cloudflared tunnel --url http://localhost:3000` → 공개 https URL 확보.
- [ ] Fireblocks 콘솔(웹훅 v2)에서 그 URL 을 endpoint 로 등록. **구독은 설계와 동일하게 3종만**: `transaction.created` · `transaction.status.updated` · `transaction.approval_status.updated`.

### 2. 실서명 검증 (README 시나리오 1)

- [ ] `.env` 에 `FIREBLOCKS_JWKS_URL` 설정, `SKIP_SIGNATURE_VERIFY=false` 로 재기동.
- [ ] sandbox 에서 테스트 이벤트(또는 testnet 입금) 발생 → 수신 로그에 `INSERTED` 확인 = JWKS 검증 통과.
- [ ] 받은 본문을 1바이트 바꿔 같은 서명 헤더로 curl 재전송 → **401 이어야 한다**.

### 3. payload 실물 확인 ★ 이 PoC 의 핵심 산출물

- [ ] `GET /inbox` 와 DB 의 `payload` 원본으로 v2 알림의 실물 구조 확인:
  - 알림 id 의 실제 키 이름 (지금 가정: `id`)
  - eventType 의 실제 키 이름·값 형식 (지금 가정: `eventType`)
  - tx 객체 위치·필드 (지금 가정: `data.id`, `data.status` — status·subStatus·numOfConfirmations·source·destination 이 설계 가정과 맞는지)
- [ ] 확인되면 `Main.kt` 의 `extractFields` 를 **확정 키로 고정**하고, 방어적 fallback 제거.
- [ ] **설계 가정과 다른 게 나오면 → waas-wiki 정정 목록에 기록** (아래 "결과 기록" 절).

### 4. 중복·재시도·회수 (README 시나리오 2~4)

- [ ] **중복**: 벤더가 같은 알림을 재전달하는 상황(응답 지연 등) 또는 resend 로 중복 유발 → `DUPLICATE` + 200 확인.
- [ ] **벤더 재시도 간격 실측**: `FAIL_INGEST=true` 로 재기동 → 이벤트 발생 → 500 응답이 반복될 때 **재시도 도착 시각을 로그로 기록** — 공식 문서의 10·30·120·300·900·…초와 맞는지. 이후 `false` 로 재기동 → 다음 재시도에 정상 적재되는지.
- [ ] **resend_failed**: 수신기 끈 채 이벤트 발생 → 재기동 → `POST /v1/webhooks/{webhookId}/notifications/resend_failed` 호출(API key 필요) → 실패분 재수신 확인. 제약: 원 이벤트 30일 내 · 같은 이벤트 5분 1회.

### 5. 결과 기록 (매 항목 공통)

- [ ] 관찰 결과를 이 문서 아래 "관찰 기록" 표에 append.
- [ ] **설계 가정과 다른 사실이 나오면** waas-wiki(`~/Workspace/waas-wiki`) 정정이 후속 작업이다 — 대상 문서:
  - `blockchain-manager/docs/BC/설계/99-detection-detail.md` (수신·복구 3겹·재시도 간격)
  - `blockchain-manager/docs/BC/설계/03-bcm-db.md` (`bcm_whk_l` 컬럼 — payload 실물 기준)
  - `blockchain-manager/docs/BC/Fireblocks QnA/01-qna.md` (공식 문서로 확인한 사실 절 — 실측으로 확정된 것 추가)

## 관찰 기록

| 일자 | 항목 | 관찰 | 설계 가정과 일치? |
|---|---|---|---|
| 2026-08-03 | 로컬 스모크 (모의) | 3단계·중복 방어·워커 집기 정상 | 해당 없음 (벤더 미연동) |
|  |  |  |  |

## 하지 않는 것 (범위 밖 — CLAUDE.md 참조)

분류·귀속, `bcm_tx_l` 전이 비교, outbox·relay 발행, tx 대사, 배치 sweep. 이 PoC 는 "웹훅이 우리 문 앞까지 오는 경로" 검증까지만 — 여기에 기능을 덧붙이지 않는다.
