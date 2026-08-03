package com.bcm.fbhook

import java.sql.Connection
import java.sql.DriverManager
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/**
 * 인박스(bcm_whk_l) — 설계 문서(BC/설계/03-bcm-db.md)의 수신 인박스 축소판.
 * noti_id PK 가 중복 수신 방어. 컬럼 이름·형은 코어 규약(일시 VARCHAR(16) 등)을 따라
 * PoC 가 곧 설계 검증이 되게 한다. (감사 4컬럼은 PoC 범위 밖이라 생략)
 */
object Db {
    private val dttm: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMddHHmmss")
    private lateinit var conn: Connection

    fun init(path: String) {
        conn = DriverManager.getConnection("jdbc:sqlite:$path")
        conn.createStatement().use { st ->
            st.execute("PRAGMA journal_mode=WAL")
            st.execute(
                """
                CREATE TABLE IF NOT EXISTS bcm_whk_l (
                  noti_id     TEXT PRIMARY KEY,   -- 웹훅 알림 id (벤더 v2 UUID) — 중복 수신 방어
                  evnt_typ    TEXT,               -- 벤더 eventType
                  vndr_tx_id  TEXT,               -- 이 알림이 가리키는 거래
                  payload     TEXT NOT NULL,      -- 알림 원본 그대로
                  rcv_dttm    TEXT NOT NULL,      -- 수신 일시 (yyyyMMddHHmmss)
                  prcs_yn     TEXT NOT NULL DEFAULT 'N',
                  prcs_dttm   TEXT
                )
                """.trimIndent()
            )
            st.execute("CREATE INDEX IF NOT EXISTS idx_bcm_whk_pick ON bcm_whk_l (prcs_yn, rcv_dttm)")
        }
    }

    enum class InsertResult { INSERTED, DUPLICATE }

    /** 수신 적재 — insert 충돌(같은 noti_id) = 중복 전달 → 무시하고 200 을 주기 위해 DUPLICATE 반환 */
    @Synchronized
    fun insertNotification(notiId: String, evntTyp: String?, vndrTxId: String?, payload: String): InsertResult {
        conn.prepareStatement(
            "INSERT OR IGNORE INTO bcm_whk_l (noti_id, evnt_typ, vndr_tx_id, payload, rcv_dttm) VALUES (?, ?, ?, ?, ?)"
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
        conn.prepareStatement(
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
        conn.prepareStatement("UPDATE bcm_whk_l SET prcs_yn = 'Y', prcs_dttm = ? WHERE noti_id = ?").use { ps ->
            ps.setString(1, LocalDateTime.now().format(dttm))
            ps.setString(2, notiId)
            ps.executeUpdate()
        }
    }

    /** 점검용 — payload 원본 조회 (GET /inbox/{notiId}) */
    @Synchronized
    fun payload(notiId: String): String? {
        conn.prepareStatement("SELECT payload FROM bcm_whk_l WHERE noti_id = ?").use { ps ->
            ps.setString(1, notiId)
            val rs = ps.executeQuery()
            return if (rs.next()) rs.getString(1) else null
        }
    }

    /** 점검용 — 최근 수신분 (GET /inbox). includePayload 면 원본 payload 포함 (?full=true) */
    @Synchronized
    fun recent(limit: Int, includePayload: Boolean = false): List<Row> {
        val cols = if (includePayload) ", payload" else ""
        conn.prepareStatement(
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
