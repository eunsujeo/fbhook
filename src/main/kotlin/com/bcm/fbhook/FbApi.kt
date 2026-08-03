package com.bcm.fbhook

import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSHeader
import com.nimbusds.jose.crypto.RSASSASigner
import com.nimbusds.jwt.JWTClaimsSet
import com.nimbusds.jwt.SignedJWT
import org.slf4j.LoggerFactory
import java.io.File
import java.net.HttpURLConnection
import java.net.URI
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.interfaces.RSAPrivateKey
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Base64
import java.util.UUID

/**
 * Fireblocks REST API 호출 (점검용) — GET /v1/transactions 등.
 *
 * 인증(공식 문서 · developers.fireblocks.com/reference/signing-a-request-jwt-structure):
 * - `X-API-Key` 헤더 = API user 의 key
 * - `Authorization: Bearer <JWT>` — API user 의 RSA 개인키로 RS256 서명.
 *   claims: uri(쿼리 포함 경로) · nonce · iat · exp(≤30초) · sub(API key) · bodyHash(본문 SHA-256 hex)
 *
 * 자격이 없으면 configured=false — 수신 경로와 무관하게 앱은 정상 동작한다.
 * 아웃바운드는 JVM 프록시 설정(https.proxyHost — k8s JAVA_TOOL_OPTIONS)을 그대로 탄다.
 */
object FbApi {
    private val log = LoggerFactory.getLogger(javaClass)

    private val apiKey: String? = System.getenv("FIREBLOCKS_API_KEY")
    private val baseUrl: String = System.getenv("FIREBLOCKS_API_BASE_URL") ?: "https://api.fireblocks.io"
    private val secretKeyPath: String? = System.getenv("FIREBLOCKS_SECRET_KEY_PATH")

    private val privateKey: RSAPrivateKey? by lazy {
        runCatching {
            val pem = File(secretKeyPath!!).readText()
                .replace("-----BEGIN PRIVATE KEY-----", "")
                .replace("-----END PRIVATE KEY-----", "")
                .replace(Regex("\\s"), "")
            val spec = PKCS8EncodedKeySpec(Base64.getDecoder().decode(pem))
            KeyFactory.getInstance("RSA").generatePrivate(spec) as RSAPrivateKey
        }.onFailure { log.warn("Fireblocks 개인키 로드 실패 — {}", it.message) }.getOrNull()
    }

    fun configured(): Boolean = apiKey != null && secretKeyPath != null && privateKey != null

    /** GET 호출 — (HTTP 상태, 본문). pathWithQuery 예: "/v1/transactions?limit=5" */
    fun get(pathWithQuery: String): Pair<Int, String> {
        val conn = URI(baseUrl + pathWithQuery).toURL().openConnection() as HttpURLConnection
        conn.connectTimeout = 5000
        conn.readTimeout = 15000
        conn.setRequestProperty("X-API-Key", apiKey)
        conn.setRequestProperty("Authorization", "Bearer ${signJwt(pathWithQuery, "")}")
        val code = conn.responseCode
        val body = (if (code < 400) conn.inputStream else conn.errorStream)?.readBytes()?.decodeToString() ?: ""
        return code to body
    }

    private fun signJwt(uri: String, body: String): String {
        val now = System.currentTimeMillis() / 1000
        val claims = JWTClaimsSet.Builder()
            .claim("uri", uri)
            .claim("nonce", UUID.randomUUID().toString())
            .claim("iat", now)
            .claim("exp", now + 29)
            .claim("sub", apiKey)
            .claim("bodyHash", sha256Hex(body))
            .build()
        val jwt = SignedJWT(JWSHeader(JWSAlgorithm.RS256), claims)
        jwt.sign(RSASSASigner(privateKey))
        return jwt.serialize()
    }

    private fun sha256Hex(s: String): String =
        MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
}
