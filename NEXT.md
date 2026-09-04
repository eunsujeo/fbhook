# NEXT — 다음 할 일 (자기완결)

새 세션은 이 문서만 보고 이어간다. 설계 방향·규칙은 [CLAUDE.md](CLAUDE.md), 실행법·시나리오 상세는 [README.md](README.md).

## 배경 — Fireblocks 웹훅이 처음이라면 (이것만 알면 된다)

- **웹훅 = 벤더가 우리에게 push.** Fireblocks 는 트랜잭션 상태가 바뀔 때마다 우리가 등록한 공개 HTTPS URL 로 알림(JSON)을 POST 한다. 우리가 폴링하지 않는다. **v2** 로 쓴다(v1 은 지원 종료).
- **2xx 응답이 수신 확인이다.** 우리가 2xx 를 못 주면 벤더가 **지수 백오프로 총 10회(~8시간) 재시도**한다. 그래서 수신은 가볍게(3단계) 하고 무거운 일은 뒤로 뺀다.
- **오류율이 높으면 벤더가 웹훅을 꺼버린다**(circuit breaker) — 즉시 200 이 중요한 이유.
- **위조 방어는 서명 검증** — `Fireblocks-Webhook-Signature` 헤더(detached JWS, RS512)를 벤더의 공개키(JWKS 엔드포인트, 자동 로테이션)로 검증한다. 공개 URL 이라 아무나 POST 할 수 있기 때문.
- **같은 알림이 두 번 올 수 있다**(재시도·재전송) — 알림 id(PK)로 걸러내고 중복이어도 200 을 준다.
- 더 깊은 배경(폭주·유실 복구·대사)은 waas-wiki `blockchain-manager/docs/BC/설계/99-detection-detail.md`.

## 현재 상태 (2026-08-03)

- 스캐폴딩 완료 — Kotlin 2.4.0 · Ktor 3.5.1 · `./gradlew build` 통과.
- **공개 URL 은 AWS EKS 로 확정** — 사내망이 터널류(trycloudflare·localtunnel)를 차단해서 cloudflared 방식 폐기. fireblocks-learning 과 같은 클러스터(`dev-temp-business` · namespace `poc` · 공개 ALB `stf-dev-public-v2`)에 배포한다. `Dockerfile`·`k8s/`(bank-webhook.yaml·ingress.yaml·deploy.sh) 준비 완료. DNS 는 `*.a3o18.cloud` 와일드카드가 이미 공개 ALB 를 가리켜서 ingress 적용만 하면 된다.
- **JWKS URL 확정** — fireblocks-learning 이 `api.fireblocks.io`(US 프로덕션 스택)를 쓰므로 `https://keys.fireblocks.io/.well-known/jwks.json`. (sandbox 워크스페이스라면 `https://sandbox-keys.fireblocks.io/.well-known/jwks.json`.)
- **로컬 스모크 통과** (SKIP_SIGNATURE_VERIFY=true · 모의 payload):
  - 수신 3단계 → 200 ✓
  - 같은 `id` 재전달 → `DUPLICATE` 로그 + 200, 인박스 1행 유지 ✓
  - 워커 2초 주기 집기 → `prcs_yn=Y` 처리 표시 ✓
- **아직 안 한 것**: 실제 Fireblocks 웹훅 수신 전부 (아래 체크리스트).

## 할 일 체크리스트 (순서대로)

### 0. 준비물

- [ ] **Fireblocks sandbox(또는 testnet) 워크스페이스 접근** — 웹훅 v2 를 등록할 수 있어야 한다. 없으면 여기서 멈춤 — 발급이 선행.
- [x] **JWKS URL 확인** — `https://keys.fireblocks.io/.well-known/jwks.json` (위 "현재 상태" 참조). `k8s/bank-webhook.yaml` env 에 반영됨.
- [ ] **AWS 인증** — `aws login` (세션 만료 시). kubectl 컨텍스트는 `dev-temp-business` 로 이미 설정돼 있다.

**env 는 이게 전부다** — 이 서버는 수신 전용이라 Fireblocks 를 호출하지 않으므로 **API key 가 필요 없다**. 서명 검증도 공개키(JWKS)로만 한다. 채울 값은 사실상 `FIREBLOCKS_JWKS_URL` 하나(비밀값 아님 — 공개키 조회 주소).

### 1. EKS 배포 + 웹훅 등록

- [ ] `./k8s/deploy.sh` — ECR 빌드·푸시 → kubectl apply → rollout. 끝나면 `curl https://bank-webhook.a3o18.cloud/health` 로 확인 (ALB 그룹에 룰 반영까지 1~2분).
- [x] **Fireblocks 웹훅 소스 IP 허용 신청** — 완료 (선행 작업으로 처리됨). 공개 ALB(stf-dev-eks-public)의 SG 443 은 prefix list 로만 열려 있어 벤더 IP 허용이 필요했던 것. 만약 웹훅 등록 후 이벤트가 전혀 안 들어오면 이 허용 대역과 Fireblocks egress IP 목록을 재대조한다.
- [ ] Fireblocks 콘솔(웹훅 v2)에서 `https://bank-webhook.a3o18.cloud/webhook` 을 endpoint 로 등록. **구독은 설계와 동일하게 3종만**: `transaction.created` · `transaction.status.updated` · `transaction.approval_status.updated` (콘솔에서 Transactions 그룹을 펼쳐 3개만 체크 — 그룹 전체 체크 금지).

### 2. 실서명 검증 (README 시나리오 1)

- [x] **JWKS 아웃바운드 = 사내 proxy 경유로 해결** — pod 직접 egress 는 차단이 정상(신청 불필요). 클러스터 규약대로 사내 proxy(`bank-service-config` ConfigMap 의 proxy-host/proxy-port, 10.232.221.91:3128)를 `JAVA_TOOL_OPTIONS` 의 `-Dhttps.proxyHost/Port` 로 주입 → `JWKSet.load` 가 자동으로 proxy 를 탄다. 위조 서명 401 + "JWKS 로드 — 키 2개" 로그로 검증 완료.
- [x] JWKS·`SKIP_SIGNATURE_VERIFY=false` 는 `k8s/bank-webhook.yaml` 에 기본 반영.
- [ ] sandbox 에서 테스트 이벤트(또는 testnet 입금) 발생 → 수신 로그에 `INSERTED` 확인 = JWKS 검증 통과.
- [ ] 받은 본문을 1바이트 바꿔 같은 서명 헤더로 curl 재전송 → **401 이어야 한다**.

### 3. payload 실물 확인 ★ 이 PoC 의 핵심 산출물

- [x] v2 실물 구조 확인 완료 (2026-08-03, 실입금 이벤트 2건 — **원본은 `docs/payload-samples/` 에 보존**):
  - 알림 id = 최상위 `id` (UUID) ✅ · eventType = `eventType` (`transaction.created` 등 구독형식 그대로) ✅
  - tx = `data.id`·`data.status` ✅ — `subStatus`·`numOfConfirmations`·`source`/`destination`(`{id,type,name,subType}` 객체) 전부 설계 가정과 일치
  - 추가 발견: 최상위 `resourceId`(tx id 와 동일)·`webhookId`·`workspaceId`·`createdAt`(epoch ms), `data.txHash`·`blockInfo`·`amountInfo`(문자열 금액)·`assetType`. `transaction.created` 가 이미 `CONFIRMING`+txHash 를 담고 옴 — 입금 이벤트는 체인 감지 시점부터 시작.
- [x] `extractFields` 확정 키로 고정 — 대체 키(fallback) 제거, 규격 밖 payload 만 해시 적재 유지.
- [x] 설계 가정과 다른 것 **없음** → waas-wiki 정정 불요. 단 "추가 발견" 사실들은 QnA 문서(01-qna.md) 실측 확정 절에 추가할 후보.

### 4. 중복·재시도 (README 시나리오 2~3)

- [x] **중복** (2026-08-03): 수신 시 로그로 남긴 원문 바이트+원 서명을 재전송해 벤더 재전달을 재연 — `DUPLICATE` 로그 + **200** + 인박스 행 수 불변·기처리 행 재처리 없음. 설계 가정(중복이어도 200) 그대로. ※ DB(JSON 컬럼)에서 꺼낸 본문은 정규화 때문에 서명이 깨져 재연 재료가 못 된다 — 원문은 수신 시점에 확보해야 함.
- [x] **벤더 재시도 간격 실측** (2026-08-03): FAIL_INGEST=true 로 500 반복 → 알림 2건의 재시도 도착 시각 기록 → false 복귀 → 다음 재시도에 두 건 모두 INSERTED (유실 없음). **실측 간격은 공식 가정(10·30·120·300·900초)과 다름** — 아래 관찰 기록 참조. waas-wiki 정정 후보.

### ~~보류~~ → 완료

- [x] **resend_failed 회수 테스트** (2026-08-03, 시나리오 4) — bank-fireblocks-keys 자격으로 실행. FAIL_INGEST 로 실패 적립 → 복귀 → `POST /v1/webhooks/{webhookId}/notifications/resend_failed` → **202 `{"total":1}`** → 51초 뒤(분 tick) 재수신 INSERTED. `total` 은 호출 시점에 실패 상태인 알림 수만 센다(이미 자연 회복한 건 제외). 나머지 1건은 자연 재시도(+3분)로 회수 — 두 경로 모두 실증.

### 5. 결과 기록 (매 항목 공통)

- [x] 관찰 결과를 이 문서 아래 "관찰 기록" 표에 append — 전 시나리오 완료.
- [x] **waas-wiki 정정 완료** (2026-08-03, 커밋 c49d70d) + 결과보고서 `설계/97-webhook-poc-result.md` (6c9b8ee):
  - `99-detection-detail.md` — 재시도 간격 실측(분 단위 배증·분 tick), JWKS 조회 타임아웃·스레드 분리 요건, resend total 집계 노트
  - `03-bcm-db.md` — payload_hash 는 수신 시점 와이어 바이트로, payload 는 의미 수준 원본
  - `01-qna.md` — "PoC 실측으로 확정한 사실 (2026-08)" 절 신설 (4문답)

## 관찰 기록

| 일자 | 항목 | 관찰 | 설계 가정과 일치? |
|---|---|---|---|
| 2026-09-04 | ★ vault→vault 이동의 거래·웹훅 형태 실측 — 일회성 스크립트(scratch, 앱 범위 밖) · 원문 `docs/payload-samples/vault-to-vault/` | 이더리움 Sepolia · KBKRW 10 · vault 82 → 83 두 방식. **(A) destination=`VAULT_ACCOUNT:83`** → 거래 **1건**(`7199bafd`), source·destination 모두 vault 로 채워짐, 웹훅 created 1 + status.updated 6 = 7건, 83 쪽 별도 입금 거래 없음. **(B) destination=`ONE_TIME_ADDRESS`(83 의 입금 주소)** → 같은 txHash 로 거래 **2건**: 출금 `c8d1f63c`(src vault 82 · dst ONE_TIME_ADDRESS · externalTxId 있음) + 입금 `faf5338f`(src `UNKNOWN/External` · dst VAULT_ACCOUNT 83 · externalTxId 없음 · 출금 created 44초 뒤 생성). 웹훅 7 + 2 = 9건. Fireblocks 는 자기 주소를 vault 로 되돌려 인식하지 않는다. 인박스 16행 = `GET /v1/webhooks/{id}/notifications` 16건 일치(누락 0). vault-to-vault 도 conf 3 에서 COMPLETED(0 conf 아님) | **(A) 일치** — 내부 이체는 source 기준 판정으로 충분. **(B) 주의** — 주소로 보내면 받는 vault 에 외부 입금과 구별 불가한 입금 거래가 생겨 `deposit-events` 오발행 위험. 내부 이동은 반드시 VAULT_ACCOUNT 지정 → waas-wiki 04·99·QnA 반영 후속 |
| 2026-08-10 | ★ 외부발 인출 실측 (approve + 제3자 `transferFrom`) — 일회성 스크립트 `scripts/approve-pull/` | 이더리움 Sepolia · KBKRW · vault 82(owner) → EOA spender. EOA 가 `transferFrom(vault82, vault12, 100)` 직접 호출. **빠지는 vault(82)는 거래 레코드·웹훅 없음 · 잔액만 1000→900.** 생긴 것은 받는 vault(12) 입금 1건(`operation=TRANSFER`·COMPLETED)이고 웹훅도 그것만(`created`→`status.updated`). 그 레코드의 `source` 는 같은 워크스페이스 주소인데도 `{type:UNKNOWN, name:External}`, 단 **`sourceAddress` 는 채워짐**. `networkRecords` 는 비어 있음(단건) | **다름** — 설계는 "기록·웹훅이 안 나오면 배치 전체가 닫힌다"고 봤는데 실제는 중간. 옴니버스 입금 기준 총액 대사는 되고, **원천 vault 귀속은 주소→vault 매핑으로 우리가 복원**해야 함. waas-wiki 98(5·8·9·10절)·06·01-qna 정정 완료 |
| 2026-08-11 | value 를 실은 CONTRACT_CALL — `ValueSink` 배포 후 vault 84 에서 0.001 ETH 호출 | 레코드 1개. `netAmount` 가 **우리가 실은 value 그대로**(0.001) — 배치의 ETH 행이 가스가 아니라 호출 value 임이 확인됨. 가스는 행이 아니라 `networkFee` 필드. 부수 관찰 둘: **`networkFee` 가 CONFIRMING 0.000087 → COMPLETED 0.0000459 로 바뀜**, `netAmount` 문자열 표기도 `"0.001000000000000000"` → `"0.001"` 로 달라짐 | **설계 시사점** — 수수료는 확정 후 값을 쓰고, 금액은 문자열 비교 금지. waas-wiki 93·94·95·98 반영 |
| 2026-08-11 | ★ 부분 실패 재현 — `scripts/approve-pull/09` | 승인 잔여 100 인 vault 82 에 200, 잔여 150 인 vault 83 에 100 을 요청. 82 의 `transferFrom` 만 실패. **배치 거래는 COMPLETED**, 잔액은 82 그대로·83 -100·옴니버스 +100. `networkRecords` 4개(83 이동 3 + 가스 1) — **실패한 82 는 레코드에 없음**. 온체인 이벤트에는 `SweepLeg(82, 200, false)`·`SweepLeg(83, 100, true)`·`SweepDone(2,1)` 로 남음 | **설계 시사점** — 되돌려진 이동은 networkRecords 에 나오지 않았다(실패 유형 하나·1회 관찰). 되돌려진 transferFrom 은 Transfer 이벤트를 안 남기니 적을 것이 없었던 것으로 보이고, 레코드의 isDropped 필드는 다른 실패 유형에서 레코드가 생길 여지를 시사한다. 단 요청 calldata 는 `extraParameters.contractCallData` 로 모든 알림·조회 응답에 남아 있으므로(디코딩은 우리 몫), 그것을 풀어 레코드와 대조하거나 영수증 이벤트를 읽으면 실패가 드러난다. waas-wiki 95 시나리오 3·98 8절 반영 |
| 2026-08-10 | ★ 배치 실측 (BatchSweeper 컨트랙트 · 2 leg) — `scripts/approve-pull/06~08` | owner 82·83 이 sweeper(`0xF95AFc89…`)를 승인하고 **operator vault 84 가 `batchSweep` 을 CONTRACT_CALL 로 1건 제출**. 그 거래에 `networkRecords` **7개** — 원천 vault 가 `source={id:"82"/"83", type:VAULT_ACCOUNT}` 로 **귀속되고 `netAmount`(200·150)도 나옴**. leg 당 3개(입금 관점 External→vault12 · 출금 관점 vault→옴니버스 주소 · netAmount 0 인 sweeper 호출) + gas 1개. `transaction.network_records.processing_completed` 수신. 잔액 82:500→300 · 83:400→250 · 옴니버스 +350. **원천 vault·옴니버스의 최상위 거래는 생기지 않음** | **앞 행을 뒤집음** — 귀속 여부는 "누가 온체인 거래를 제출했는가" 로 갈린다. 외부 EOA 제출은 무기록, 우리 vault 제출은 귀속됨. 배치 sweep 은 감지·대사 성립. 단 network records 를 펼쳐 0 금액·관점 중복을 걸러야 하고 `network_records.processing_completed` 구독이 필수가 된다. waas-wiki 98 8절·9·10절, 06, 01-qna 재정정 완료 |
| 2026-08-10 | ★ approve 제출 경로 실측 | `operation: APPROVE` 직접 제출은 **400 `{"code":1401}`**(body 두 형태 모두). `CONTRACT_CALL` + approve calldata 는 200 → COMPLETED, 온체인 allowance 반영. 그런데 **조회하면 그 거래의 `operation` 이 `APPROVE`** | **다름** — 스키마 enum 에 `APPROVE` 가 있어 제출 경로로 쓸 수 있다고 본 것이 틀렸다. 제출은 CONTRACT_CALL, `APPROVE` 는 벤더가 calldata 를 보고 붙이는 분류 라벨. waas-wiki 98 5절·01-qna 정정 완료 |
| 2026-08-03 | 로컬 스모크 (모의) | 3단계·중복 방어·워커 집기 정상 | 해당 없음 (벤더 미연동) |
| 2026-08-03 | 로컬 스모크 재확인 (bank-webhook 개명 후) | ①INSERTED→200 ②중복 DUPLICATE→200·인박스 1행 ③id 없는 payload 는 해시 fallback 으로 적재 ④⑤서명 없음·위조 서명 401·미적재 (JWKS 실URL) ⑥FAIL_INGEST=true 500·미적재. 워커 3초 내 prcs_yn=Y | 해당 없음 (벤더 미연동) |
| 2026-08-04 | ★ tx 대사 예행 (일회성 스크립트 — 앱 범위 밖 유지) | `/fb/transactions`(after=createdAt 필터)와 인박스를 대조 — 벤더 6건 중 **유실 2건 검출**: ①`f3339e5d` 웹훅 200 까지 준 뒤 저장소 전환으로 소실(벤더는 성공으로 알아 재시도·resend 불가 — **대사만 잡는 유형**) ②`3b78b335` 크래시 루프 시기 건. 나머지 4건은 상태까지 일치 | **일치** — 복구 3겹의 3층(대사) 원리 실증. 대조 쿼리 패턴(after 명시·orderBy 미지정)도 QnA 확답대로 동작 |
| 2026-08-03 | ★ resend_failed 회수 (시나리오 4) | FAIL_INGEST 로 실패 적립(6회 500) 후 복귀. 알림 1건은 자연 재시도(+3분)로 17:17:02 회수, 다른 1건은 `resend_failed` 202 `{"total":1}` → 51초 뒤(분 tick) 재수신 — 자연 예정보다 4분 빠름. `total` 은 호출 시점 실패 상태 알림 수만 집계. 콘솔 양쪽 모두 Completed 확인 | **일치** — 회수 API 동작. 재전송도 분 tick 정렬(간격 실측과 정합) |
| 2026-08-03 | ★ 벤더 재시도 실측 (시나리오 3) | FAIL_INGEST=true 상태에서 알림 2건 재시도 도착 실측 — created: 1차 07:52:40 → **+21s → +60s → +179s → +363s**, status.updated: 07:53:00 → **+60s → +60s → +180s → +360s**. false 복귀 후 다음 재시도에 두 건 모두 INSERTED — 500 구간 유실 없음, 복구는 벤더 재시도로 충분 | **다름** — 실측은 분 단위 배증(≈1m→1m→3m→6m), 공식 가정 10·30·120·300·900초와 불일치. waas-wiki `99-detection-detail.md`(재시도 간격)·`01-qna.md` 정정 후보 |
| 2026-08-03 | ★ 중복 방어 실증 (시나리오 2) | 실이벤트(7b1090f7)의 원문 바이트+원 서명 재전송 → 서명 검증 통과 후 PK 충돌 → `DUPLICATE` + 200, 인박스 4행 불변·기처리 행 영향 없음 | **일치** — noti_id PK 만으로 중복 방어 충분, 중복도 200 |
| 2026-08-03 | MySQL JSON 정규화 발견 (중복 테스트 1차) | DB 에서 꺼낸 payload + 원 서명으로 재전송 → **401 서명 불일치**. MySQL `JSON` 컬럼이 저장 시 정규화(키 재정렬·공백)해서 수신 당시 바이트가 소실 — detached JWS 는 바이트 서명이라 재검증 불가. 서명 검증이 1바이트 변조도 거절함은 부수 확인 | **설계 시사점**: `payload JSONB` 도 동일 정규화 — `bcm_raw_tx_l.payload_hash`(원문 SHA-256)는 **수신 시점 와이어 바이트로 계산**해야 하고, 바이트 수준 "원본 그대로"가 필요하면 TEXT 보관이어야 한다. waas-wiki 03-bcm-db 반영 후보 |
| 2026-08-03 | 인박스 SQLite → MySQL 전환 | 재배포 시 이벤트 소실(emptyDir) 해결로 MySQL(bank_service, RDS) 채택 — 설계 DDL 그대로(JSONB→JSON 만 번역, 사본 docs/bcm_whk_l.mysql.sql). 접속은 bank-service-secret 재사용. 일회용 MySQL 로 스모크 통과(INSERT IGNORE 중복 방어·워커·JSON 유효성·감사 센티넬). **배포 후 확인 필요**: pod→RDS 접속 | 해당 없음 (인프라) — 오히려 설계(실 RDB)와 더 가까워짐 |
| 2026-08-03 | ★ 실입금 웹훅 수신 (시나리오 1 + payload 실물) | proxy 적용 후 벤더 재시도분 정상 수신 — `transaction.created`(CONFIRMING·conf 1) → `status.updated`(COMPLETED·conf 3), 같은 tx. JWKS 실서명 검증 통과(INSERTED), 워커 처리 Y. payload 전 필드가 설계 가정과 일치, 원본 docs/payload-samples/ 보존 | **일치** — 정정 불요. 추가 발견만 QnA 반영 후보 |
| 2026-08-03 | 첫 실웹훅 → 크래시 루프 | 테스트 이벤트 도착 시점에 pod 137 재시작 반복. 원인: `JWKSet.load` 가 타임아웃 없는 블로킹 호출인데 pod egress(`keys.fireblocks.io:443`) 차단으로 무한 대기 → 벤더 재시도마다 스레드 잠김 → /health 응답 불가 → liveness kill → emptyDir 인박스 소실. 수정: JWKS 3초 타임아웃 + 검증을 Dispatchers.IO 로 분리. **egress 허용 신청 필요**(체크리스트) | **설계 시사점**: 수신부의 "즉시 응답" 원칙은 서명 검증의 외부 I/O 까지 포함해 지켜야 한다 — JWKS 조회에 타임아웃·이벤트루프 분리가 없으면 폭주 아닌 평시에도 수신기가 죽는다. waas-wiki 99-detection-detail 에 반영 후보 |
| 2026-08-03 | EKS 첫 배포 트러블슈팅 | ① ingress `group.order: 1010` 이 컨트롤러 허용 범위(±1000) 초과 → **stf-dev-public-v2 그룹 전체 reconcile 차단** — 1000 으로 수정해 해소. ② `bank-webhook-ingress` 는 3/5 부터 존재하던 것(callback-signer 용, 대상 서비스는 이미 삭제됨)을 우리가 덮어씀 — pg166.io 호스트·인증서 복원함. ③ 사무실 망 프록시(Forward Trust CA)가 `*.a3o18.cloud` 를 차단(503 접근 차단 안내) → **점검은 `https://bank-webhook.pg166.io` 로**. ④ ALB SG 443 은 prefix list 제한 → Fireblocks IP 허용 신청 필요(체크리스트 반영). `/health` ok·`/inbox` [] 확인 | 해당 없음 (인프라) |
|  |  |  |  |

## 하지 않는 것 (범위 밖 — CLAUDE.md 참조)

분류·귀속, `bcm_tx_l` 전이 비교, outbox·relay 발행, tx 대사, 배치 sweep. 이 PoC 는 "웹훅이 우리 문 앞까지 오는 경로" 검증까지만 — 여기에 기능을 덧붙이지 않는다.

`scripts/approve-pull/` 은 예외가 아니라 같은 규칙을 따른다 — tx 대사 예행과 마찬가지로 **앱 밖의 일회성 실측 스크립트**이고, 수신기는 관찰 지점으로만 썼다. `src/` 에는 손대지 않았다. 배치 sweep 자체는 여전히 범위 밖이다.
