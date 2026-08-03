package com.bcm.fbhook

import com.nimbusds.jose.JWSObject
import com.nimbusds.jose.Payload
import com.nimbusds.jose.crypto.RSASSAVerifier
import com.nimbusds.jose.jwk.JWKSet
import com.nimbusds.jose.jwk.RSAKey
import org.slf4j.LoggerFactory
import java.net.URI

/**
 * Fireblocks 웹훅 v2 서명 검증.
 *
 * 스펙(공식 문서 · developers.fireblocks.com/reference/validating-webhooks):
 * - 헤더 `Fireblocks-Webhook-Signature` 에 detached JWS(RS512) 가 온다 — 본문이 payload.
 * - 공개키는 환경별 JWKS 엔드포인트에서 조회 — 키 로테이션 자동(kid 로 선택).
 *
 * JWKS URL 은 환경별 값이라 하드코딩하지 않는다 — FIREBLOCKS_JWKS_URL 로 설정
 * (sandbox/production 값은 공식 문서·CSM 에서 확인).
 *
 * 벤더 없이 로컬 curl 테스트를 할 땐 SKIP_SIGNATURE_VERIFY=true 로 끈다 (기본 켜짐).
 */
object Signature {
    private val log = LoggerFactory.getLogger(javaClass)

    private val skip = System.getenv("SKIP_SIGNATURE_VERIFY") == "true"
    private val jwksUrl: String? = System.getenv("FIREBLOCKS_JWKS_URL")

    // 캐시된 JWKS — 검증 실패 시 1회 재조회(로테이션 대응). 수신부는 네트워크 왕복 없이 캐시만 읽는 게 원칙.
    @Volatile private var jwks: JWKSet? = null

    sealed interface Result {
        data object Valid : Result
        data class Invalid(val reason: String) : Result
        data object Skipped : Result
    }

    fun verify(signatureHeader: String?, body: ByteArray): Result {
        if (skip) {
            log.warn("서명 검증 생략 — SKIP_SIGNATURE_VERIFY=true (로컬 모의 테스트 전용)")
            return Result.Skipped
        }
        if (signatureHeader.isNullOrBlank()) return Result.Invalid("Fireblocks-Webhook-Signature 헤더 없음")
        if (jwksUrl == null) return Result.Invalid("FIREBLOCKS_JWKS_URL 미설정 — 검증 불가")

        return try {
            if (verifyDetached(signatureHeader, body)) Result.Valid
            else {
                // 실패 시 JWKS 재조회 후 1회 재시도 — 키 로테이션 직후 케이스
                reloadJwks()
                if (verifyDetached(signatureHeader, body)) Result.Valid
                else Result.Invalid("서명 불일치")
            }
        } catch (e: Exception) {
            Result.Invalid("검증 오류: ${e.message}")
        }
    }

    private fun verifyDetached(compact: String, body: ByteArray): Boolean {
        // detached JWS: "header..signature" — payload 를 본문으로 붙여 파싱한다
        val jws = JWSObject.parse(compact, Payload(body))
        val kid = jws.header.keyID
        val keySet = jwks ?: reloadJwks()
        val jwk = (if (kid != null) keySet.getKeyByKeyId(kid) else keySet.keys.firstOrNull())
            ?: return false
        val rsaKey = jwk as? RSAKey ?: return false
        return jws.verify(RSASSAVerifier(rsaKey.toRSAPublicKey()))
    }

    // egress 가 막혀 있으면 connect 가 무한 대기한다 — 타임아웃 없이는 벤더 재시도가
    // 쌓일 때마다 스레드가 잠겨 /health 까지 굶어 죽는다 (liveness kill 크래시 루프)
    private const val JWKS_TIMEOUT_MS = 3000

    private fun reloadJwks(): JWKSet {
        val loaded = JWKSet.load(URI(jwksUrl!!).toURL(), JWKS_TIMEOUT_MS, JWKS_TIMEOUT_MS, 0)
        jwks = loaded
        log.info("JWKS 로드 — 키 {}개", loaded.keys.size)
        return loaded
    }
}
