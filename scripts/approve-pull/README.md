# approve-pull — 외부발 인출 실측 (일회성 · 앱 범위 밖)

fbhook 앱에 기능을 더하는 코드가 아니다. tx 대사 예행과 같은 성격의 **일회성 실측 스크립트**로,
수신기(fbhook)는 관찰 지점으로만 쓴다. 앱 소스(`src/`)는 건드리지 않는다.

## 무엇을 확인하나

waas-wiki `blockchain-manager/docs/BC/설계/98-batch-sweep.md` 의 미확인 항목 중 둘.

1. **외부발 인출의 기록·웹훅** — vault 가 스스로 제출하지 않은 거래로 잔액이 빠질 때
   (제3자가 `transferFrom` 호출), Fireblocks 가 vault 별 거래 레코드를 만들고 웹훅을 내는가.
   안 나오면 배치 sweep 네 방법이 전부 닫힌다.
2. **approve 제출 경로** — `APPROVE` operation 과 `CONTRACT_CALL` 중 무엇으로 통하는가.

## 전제

- 체인: Base Sepolia · 토큰: `0x94107877D2553F519c553Ae04Fe85b040Bdc7869` (MobBaseCoin / MStableCoin · 18 decimals · ERC1967 프록시)
- vault 에 Base Sepolia ETH 를 직접 넣고 낸다 — **Universal Gasless 는 타지 않는다.**
  따라서 gasless 적용 여부·relay 처리량은 이 테스트로 답이 나오지 않는다(CSM 질의 대상).
- 웹훅 구독에 `transaction.network_records.processing_completed` 가 켜져 있어야 한다.
  외부발 인출이 그 계열로만 온다면 3종 구독으로는 "안 왔다" 로 잘못 결론난다.

## 실행

`.env` 에 `FIREBLOCKS_API_KEY` 와 `FIREBLOCKS_SECRET_KEY_PATH` 가 있어야 한다.

```bash
node scripts/approve-pull/01-discover.mjs   # 읽기만 — vault 목록·assetId 확인
```

## 결과 기록

관찰은 `NEXT.md` 의 관찰 기록 표에 append 하고, 설계 가정과 다르면 waas-wiki 쪽 문서 정정이 후속이다.
