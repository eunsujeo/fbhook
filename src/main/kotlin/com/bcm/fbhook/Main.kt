package com.bcm.fbhook

import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.request.receive
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.slf4j.LoggerFactory
import java.security.MessageDigest

/**
 * 수신부 — 요청당 딱 3단계 (BC/설계/99-detection-detail.md):
 *   ① 서명 검증  ② 인박스 적재 (noti_id PK — 중복이면 무시)  ③ 200 응답
 * 판단은 여기서 하지 않는다 — Worker 가 뒤에서 집어 간다.
 *
 * FAIL_INGEST=true 로 띄우면 적재 대신 500 을 준다 — 벤더 재시도(지수 백오프)를 관찰하는 스위치.
 */
private val log = LoggerFactory.getLogger("fbhook")
private val json = Json { ignoreUnknownKeys = true }

fun main() {
    val port = System.getenv("PORT")?.toIntOrNull() ?: 3000
    val dbPath = System.getenv("DB_PATH") ?: "fbhook.db"
    val failIngest = System.getenv("FAIL_INGEST") == "true"

    Db.init(dbPath)

    embeddedServer(Netty, port = port) {
        Worker.start(this)

        routing {
            get("/health") { call.respondText("ok") }

            post("/webhook") {
                val body: ByteArray = call.receive()

                // ① 서명 검증 — 실패면 거절 (200 을 주지 않는다)
                // JWKS 조회가 블로킹 I/O 라 Netty 이벤트 루프에서 직접 돌리면 /health 까지 막힌다 — IO 로 뺀다
                val sig = call.request.headers["Fireblocks-Webhook-Signature"]
                when (val r = withContext(Dispatchers.IO) { Signature.verify(sig, body) }) {
                    is Signature.Result.Invalid -> {
                        log.warn("서명 검증 실패 — {}", r.reason)
                        call.respondText("invalid signature", status = HttpStatusCode.Unauthorized)
                        return@post
                    }
                    else -> {} // Valid 또는 Skipped(로컬 모의)
                }

                // 장애 모의 — 인박스 적재 실패 시 500 → 벤더가 재시도한다 (관찰용)
                if (failIngest) {
                    log.warn("FAIL_INGEST=true — 500 반환 (벤더 재시도 관찰)")
                    call.respondText("ingest disabled", status = HttpStatusCode.InternalServerError)
                    return@post
                }

                // ② 인박스 적재 — v2 payload 의 필드명은 실물 확인이 목적이라 방어적으로 추출
                val text = body.decodeToString()
                val fields = extractFields(text)
                val result = Db.insertNotification(fields.notiId, fields.eventType, fields.txId, text)

                // ③ 200 — 중복도 200 (같은 알림의 재전달은 정상)
                log.info(
                    "수신 — noti_id={} eventType={} txId={} → {}",
                    fields.notiId, fields.eventType ?: "?", fields.txId ?: "?", result
                )
                call.respondText("ok")
            }

            get("/inbox") {
                val limit = call.request.queryParameters["limit"]?.toIntOrNull() ?: 20
                val rows = Db.recent(limit)
                val out = buildJsonArray {
                    rows.forEach { r ->
                        addJsonObject {
                            put("notiId", r.notiId)
                            put("eventType", r.evntTyp)
                            put("txId", r.vndrTxId)
                            put("rcvDttm", r.rcvDttm)
                            put("prcsYn", r.prcsYn)
                        }
                    }
                }
                call.respondText(out.toString(), ContentType.Application.Json)
            }

            // payload 원본 — v2 실물 구조 확인(이 PoC 의 핵심 산출물)용
            get("/inbox/{notiId}") {
                val payload = call.parameters["notiId"]?.let { Db.payload(it) }
                if (payload == null) {
                    call.respondText("not found", status = HttpStatusCode.NotFound)
                } else {
                    call.respondText(payload, ContentType.Application.Json)
                }
            }
        }
    }.start(wait = true)
}

private data class Extracted(val notiId: String, val eventType: String?, val txId: String?)

/**
 * v2 알림에서 알림 id·eventType·tx id 를 뽑는다.
 * 실물 구조 확인 전이라 흔한 키 이름을 순서대로 시도하고,
 * 알림 id 를 못 찾으면 본문 해시를 대신 쓴다 — 그래도 같은 본문의 재전달은 dedup 된다.
 */
private fun extractFields(text: String): Extracted {
    return try {
        val root = json.parseToJsonElement(text).jsonObject
        val notiId = root["id"]?.jsonPrimitive?.content
            ?: root["notificationId"]?.jsonPrimitive?.content
            ?: sha256(text)
        val eventType = root["eventType"]?.jsonPrimitive?.content
            ?: root["type"]?.jsonPrimitive?.content
        val data = root["data"]?.jsonObject
        val txId = data?.get("id")?.jsonPrimitive?.content
            ?: root["resourceId"]?.jsonPrimitive?.content
        Extracted(notiId, eventType, txId)
    } catch (e: Exception) {
        log.warn("payload 파싱 실패 — 해시를 noti_id 로 사용: {}", e.message)
        Extracted(sha256(text), null, null)
    }
}

private fun sha256(s: String): String =
    MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
