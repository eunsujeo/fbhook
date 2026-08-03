# fbhook — Fireblocks 웹훅 v2 수신 PoC

블록체인 매니저 감지 설계(waas-wiki `blockchain-manager/docs/BC/설계/99-detection-detail.md`)의 **수신 경로를 축소 구현해 실물로 검증**하는 PoC.
단순 "받아서 로그"가 아니라 설계 모양 그대로 만든다 — 테스트가 곧 설계 검증이 되도록.

## 설계 방향 (원 설계의 축소판)

| 원 설계 | 이 PoC |
|---|---|
| 수신부는 요청당 딱 3단계 — 서명 검증 → 인박스 적재 → 200 | `POST /webhook` 이 그대로 3단계. 판단·발행은 수신에서 하지 않는다 |
| 수신 인박스 `bcm_whk_l` — `noti_id` PK 가 중복 수신 방어 | MySQL(bank_service) 동일 테이블·컬럼 — 설계 DDL 그대로 (사본 docs/bcm_whk_l.mysql.sql). `INSERT IGNORE` → 중복도 200 |
| 판단 워커 — 미처리를 오래된 순으로 집기 | `Worker` 코루틴이 2초 주기 집기 → 로그 → 처리 표시 (분류·귀속·전이 비교·outbox 는 범위 밖 — 스텁) |
| 서명 검증 — `Fireblocks-Webhook-Signature`, detached JWS RS512, JWKS 자동 로테이션 | nimbus-jose-jwt 로 동일 검증. JWKS 는 캐시 + 실패 시 1회 재조회(로테이션 대응) |
| 장애 시 500 → 벤더 재시도(지수 백오프) | `FAIL_INGEST=true` 스위치로 500 을 강제해 재시도를 관찰 |

**범위 밖** (일부러 뺌): 분류·귀속, `bcm_tx_l` 전이 비교, outbox·relay 발행, tx 대사 — 이 PoC 는 "웹훅이 우리 문 앞까지 오는 경로"만 검증한다.

## 실행

```bash
cp .env.example .env            # 값 채우기
set -a; source .env; set +a
./gradlew run                   # http://localhost:3000
```

공개 HTTPS (Fireblocks 가 push 하려면 필요) — **AWS EKS 배포**. 사내망이 터널류(trycloudflare·localtunnel)를 차단해서, fireblocks-learning 과 같은 클러스터(`dev-temp-business` · namespace `poc` · 공개 ALB)에 올린다:

```bash
aws login                       # 세션 만료 시 재인증
./k8s/deploy.sh                 # ECR 빌드·푸시 → kubectl apply → rollout
# endpoint: https://bank-webhook.a3o18.cloud/webhook ← Fireblocks 콘솔 웹훅 v2 에 등록
```

공개 경로는 `/webhook`·`/health`·`/inbox` — `/inbox` 도 열어둔다 (ALB 앞단 IP 제어 전제):

```bash
curl -s https://bank-webhook.a3o18.cloud/inbox
curl -s https://bank-webhook.a3o18.cloud/inbox/<notiId>   # payload 원본
```

## 엔드포인트

| | |
|---|---|
| `POST /webhook` | 수신 3단계. 서명 실패 401 · 중복 200 · `FAIL_INGEST` 시 500 |
| `GET /inbox?limit=20` | 인박스 최근 수신분 JSON (noti_id · eventType · txId · 수신일시 · 처리여부). `&full=true` 면 각 행에 payload 원본 포함 |
| `GET /inbox/{notiId}` | 해당 알림의 payload 원본 JSON — v2 실물 구조 확인용. 없으면 404 |
| `GET /health` | ok |
| `GET /fb/transactions` | 벤더 tx 이력 프록시 (점검용) — 쿼리를 `GET /v1/transactions` 에 그대로 통과 (limit·after·before·status …). API user 자격 없으면 503 |

## 환경 변수

`.env.example` 참조. 핵심:

- `FIREBLOCKS_JWKS_URL` — 서명 검증용 JWKS 엔드포인트. **환경별 값이라 하드코딩하지 않는다** (공식 문서 · CSM 확인).
- `SKIP_SIGNATURE_VERIFY=true` — 벤더 없이 curl 모의 테스트할 때만. 기본은 검증 켜짐.
- `FAIL_INGEST=true` — 적재 대신 500 반환 (벤더 재시도 관찰용).

## 테스트 시나리오

**0. 모의 수신 (벤더 없이)** — `SKIP_SIGNATURE_VERIFY=true` 로 띄우고:

```bash
curl -s -X POST localhost:3000/webhook -H 'Content-Type: application/json' \
  -d '{"id":"n-0001","eventType":"transaction.status.updated","data":{"id":"tx-91c","status":"CONFIRMING"}}'
curl -s localhost:3000/inbox
```

**1. 서명 검증** — sandbox 웹훅을 실제로 받아 JWKS 검증 통과 확인. 본문을 1바이트라도 바꾼 재전송(curl)은 401 이어야 한다.

**2. 중복 방어** — 같은 `id` 로 두 번 보내기 → 두 번째는 `DUPLICATE` 로그 + 여전히 200. 인박스에는 1행.

**3. 벤더 재시도 관찰** — `FAIL_INGEST=true` 로 재기동 → sandbox 에서 이벤트 발생 → 500 응답 → 벤더가 지수 백오프(10초 → 30 → 120 → …)로 재시도하는 간격을 로그로 확인. 이후 `false` 로 재기동하면 다음 재시도에 적재되는지 확인.

**4. resend_failed 회수** — 수신기를 끈 채 이벤트를 흘려보내고(재시도 소진 전이라도 됨), 재기동 후 `POST /v1/webhooks/{id}/notifications/resend_failed` 호출 → 실패분이 다시 오는지 확인 (원 이벤트로부터 30일 · 같은 이벤트 5분 1회).

**+ 관찰 항목** — v2 payload 실물 구조(알림 id·eventType·tx 객체 필드가 설계 가정과 맞는지)를 `payload` 원본 컬럼으로 확인한다. `Main.kt` 의 `extractFields` 가 흔한 키 이름을 방어적으로 시도하므로, 실물 확인 후 확정 키로 고친다.

## 설계 원본

- 감지 상세(수신 3단계·인박스·워커·복구 3겹): waas-wiki `blockchain-manager/docs/BC/설계/99-detection-detail.md`
- 인박스 테이블 정의: 같은 폴더 `03-bcm-db.md` (`bcm_whk_l`)
- 벤더 확답 모음: `blockchain-manager/docs/BC/Fireblocks QnA/01-qna.md`
