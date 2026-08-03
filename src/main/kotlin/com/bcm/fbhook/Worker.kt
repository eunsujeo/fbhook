package com.bcm.fbhook

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.slf4j.LoggerFactory

/**
 * 판단 워커 스텁 — 인박스에서 미처리 알림을 오래된 순으로 집어 처리 표시만 한다.
 *
 * 실제 설계(BC/설계/99-detection-detail.md)에서는 이 자리에서
 * 분류·귀속 → 전이 비교(bcm_tx_l) → outbox 적재를 한 트랜잭션으로 하지만,
 * PoC 의 목적은 수신 경로 검증이라 워커는 "집기 → 로그 → 완료 표시"까지만.
 */
object Worker {
    private val log = LoggerFactory.getLogger(javaClass)

    fun start(scope: CoroutineScope, intervalMs: Long = 2_000) {
        scope.launch {
            log.info("판단 워커 시작 — {}ms 주기", intervalMs)
            while (isActive) {
                val picked = Db.pickUnprocessed(limit = 10)
                for (row in picked) {
                    log.info(
                        "워커 처리 — noti_id={} eventType={} txId={} (수신 {})",
                        row.notiId, row.evntTyp ?: "?", row.vndrTxId ?: "?", row.rcvDttm
                    )
                    Db.markProcessed(row.notiId)
                }
                delay(intervalMs)
            }
        }
    }
}
