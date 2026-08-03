# fbhook — LLM 작업 진입점

Fireblocks **웹훅 v2 수신 PoC** (Kotlin). 블록체인 매니저 감지 설계의 수신 경로를 축소 구현해 실물 검증한다.

## 정체성·경계

- **설계 원본은 waas-wiki 저장소** — `blockchain-manager/docs/BC/설계/99-detection-detail.md`(감지 상세) · `03-bcm-db.md`(인박스 테이블). 이 저장소는 그 설계의 **검증 코드**다. 설계 변경은 waas-wiki 에서 하고, 여기는 따라간다.
- PoC 범위 = **수신 경로까지만**: 서명 검증 → 인박스 적재 → 200, 그리고 워커의 집기 스텁. 분류·귀속·전이 비교·outbox 발행·tx 대사는 범위 밖 — 여기에 덧붙이지 말고 설계 확정 후 서비스 저장소에서 한다.

## 설계 방향 (지켜야 할 모양)

1. **수신부는 요청당 딱 3단계** — 서명 검증 → `bcm_whk_l` INSERT → 200. 판단·발행 로직을 수신 핸들러에 넣지 않는다 (폭주 시 즉시 응답 유지가 목적 — 벤더 circuit breaker 회피).
2. **중복 방어는 PK 로** — `noti_id` PRIMARY KEY + `INSERT OR IGNORE`. 중복이어도 200 (같은 알림의 재전달은 정상).
3. **서명 검증은 JWKS** — `Fireblocks-Webhook-Signature` 헤더의 detached JWS(RS512), 키는 JWKS 캐시 + 실패 시 1회 재조회(로테이션 대응). JWKS URL 은 환경별이라 **하드코딩 금지** — env 로만.
4. **워커는 분리** — 미처리를 오래된 순으로 집기. 폭주는 워커 적체(지연)로만 나타나야 한다.
5. **인박스 스키마는 코어 규약** — 테이블·컬럼 이름(`bcm_whk_l`·`noti_id`·`prcs_yn`·일시 yyyyMMddHHmmss)을 설계 문서와 맞춘다. PoC 라고 이름을 흐리지 않는다.

## 규칙

- **`.env`(실제 값) 커밋 금지** — `.env.example` 만. API key·JWKS URL 등 비밀·환경 값은 env 로만.
- `SKIP_SIGNATURE_VERIFY=true` 는 로컬 curl 모의 전용 — 벤더 연동 테스트에선 반드시 끈다(false).
- **Kotlin 은 최신 stable 유지** — 현재 2.4.0 (2026-06). 갱신 시 kotlinlang.org/docs/releases.html 에서 확인 후 build.gradle.kts 의 plugin 버전을 올린다.
- 테스트 시나리오·관찰 결과는 README 의 시나리오 절에 이어 붙인다 — 결과가 설계(waas-wiki) 가정과 다르면 **waas-wiki 쪽 문서 정정이 후속 작업**이다.

## 구조

```
src/main/kotlin/com/bcm/fbhook/
  Main.kt       ← 수신부 3단계 (POST /webhook) + 점검 (GET /inbox·/health)
  Signature.kt  ← JWKS detached JWS 검증 (+ SKIP 스위치)
  Db.kt         ← 인박스 bcm_whk_l (MySQL bank_service) — insert/집기/처리표시. DDL 은 외부 소유 (사본 docs/bcm_whk_l.mysql.sql)
  Worker.kt     ← 판단 워커 스텁 (2초 주기 집기 → 로그 → 완료)
```

실행·시나리오는 [README.md](README.md). **다음 할 일·진행 상태·관찰 기록은 [NEXT.md](NEXT.md)** — 새 세션은 거기서 시작한다.
