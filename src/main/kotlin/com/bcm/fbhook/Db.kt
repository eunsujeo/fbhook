package com.bcm.fbhook

import java.sql.Connection
import java.sql.DriverManager
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * 인박스(bcm_whk_l) — 설계 문서(BC/설계/03-bcm-db.md)의 수신 인박스, MySQL(bank_service).
 * noti_id PK 가 중복 수신 방어. 테이블은 외부(DBA/설계) 소유 — 앱은 DDL 을 만들지 않는다.
 * DDL 사본: docs/bcm_whk_l.mysql.sql
 */
object Db {
    private val dttm: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")

    private lateinit var url: String
    private lateinit var user: String
    private lateinit var password: String
    private var conn: Connection? = null

    fun init(url: String, user: String, password: String) {
        this.url = url
        this.user = user
        this.password = password
        // eager 접속 시도 — 실패해도 죽지 않는다 (수신기는 살아서 500 을 주고, 벤더 재시도가 복구를 담당)
        runCatching { conn() }.onFailure {
            org.slf4j.LoggerFactory.getLogger(javaClass).warn("DB 초기 접속 실패 — 요청 시 재시도: {}", it.message)
        }
    }

    /** 재연결 안전 커넥션 — 끊겼으면(유휴 타임아웃·failover) 다시 연다 */
    @Synchronized
    private fun conn(): Connection {
        val c = conn
        if (c != null && !c.isClosed && c.isValid(1)) return c
        val fresh = DriverManager.getConnection(url, user, password)
        conn = fresh
        return fresh
    }

    enum class InsertResult { INSERTED, DUPLICATE }

    /** 수신 적재 — insert 충돌(같은 noti_id) = 중복 전달 → 무시하고 200 을 주기 위해 DUPLICATE 반환 */
    @Synchronized
    fun insertNotification(notiId: String, evntTyp: String?, vndrTxId: String?, payload: String): InsertResult {
        conn().prepareStatement(
            "INSERT IGNORE INTO bcm_whk_l (noti_id, evnt_typ, vndr_tx_id, payload, rcv_dttm) VALUES (?, ?, ?, ?, ?)"
        ).use { ps ->
            ps.setString(1, notiId)
            ps.setString(2, evntTyp)
            ps.setString(3, vndrTxId)
            ps.setString(4, payload)
            ps.setString(5, LocalDateTime.now().format(dttm))
            return if (ps.executeUpdate() == 1) InsertResult.INSERTED else InsertResult.DUPLICATE
        }
    }

    data class Row(val notiId: String, val evntTyp: String?, val vndrTxId: String?, val rcvDttm: String, val prcsYn: String, val payload: String? = null)

    /** 판단 워커의 집기 — 미처리 오래된 순 */
    @Synchronized
    fun pickUnprocessed(limit: Int): List<Row> {
        conn().prepareStatement(
            "SELECT noti_id, evnt_typ, vndr_tx_id, rcv_dttm, prcs_yn FROM bcm_whk_l WHERE prcs_yn = 'N' ORDER BY rcv_dttm LIMIT ?"
        ).use { ps ->
            ps.setInt(1, limit)
            val rs = ps.executeQuery()
            val rows = mutableListOf<Row>()
            while (rs.next()) {
                rows += Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5))
            }
            return rows
        }
    }

    @Synchronized
    fun markProcessed(notiId: String) {
        conn().prepareStatement("UPDATE bcm_whk_l SET prcs_yn = 'Y', prcs_dttm = ? WHERE noti_id = ?").use { ps ->
            ps.setString(1, LocalDateTime.now().format(dttm))
            ps.setString(2, notiId)
            ps.executeUpdate()
        }
    }

    /** 점검용 — payload 원본 조회 (GET /inbox/{notiId}) */
    @Synchronized
    fun payload(notiId: String): String? {
        conn().prepareStatement("SELECT payload FROM bcm_whk_l WHERE noti_id = ?").use { ps ->
            ps.setString(1, notiId)
            val rs = ps.executeQuery()
            return if (rs.next()) rs.getString(1) else null
        }
    }

    /** 점검용 — 최근 수신분 (GET /inbox). includePayload 면 원본 payload 포함 (?full=true) */
    @Synchronized
    fun recent(limit: Int, includePayload: Boolean = false): List<Row> {
        val cols = if (includePayload) ", payload" else ""
        conn().prepareStatement(
            "SELECT noti_id, evnt_typ, vndr_tx_id, rcv_dttm, prcs_yn$cols FROM bcm_whk_l ORDER BY rcv_dttm DESC LIMIT ?"
        ).use { ps ->
            ps.setInt(1, limit)
            val rs = ps.executeQuery()
            val rows = mutableListOf<Row>()
            while (rs.next()) {
                rows += Row(
                    rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
                    if (includePayload) rs.getString(6) else null
                )
            }
            return rows
        }
    }
}
