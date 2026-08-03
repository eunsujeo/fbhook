plugins {
    kotlin("jvm") version "2.4.0" // 최신 stable (2026-06) — 갱신 시 kotlinlang.org/docs/releases.html 확인
    application
}

group = "com.bcm"
version = "0.1.0"

repositories {
    mavenCentral()
}

dependencies {
    // 수신 서버 — Ktor 3.x
    implementation("io.ktor:ktor-server-core:3.5.1")
    implementation("io.ktor:ktor-server-netty:3.5.1")

    // 서명 검증 — Fireblocks-Webhook-Signature (detached JWS RS512 · JWKS)
    implementation("com.nimbusds:nimbus-jose-jwt:9.40")

    // 인박스 — MySQL (bank_service 의 bcm_whk_l — DDL 은 docs/bcm_whk_l.mysql.sql)
    implementation("com.mysql:mysql-connector-j:9.1.0")

    // JSON payload 파싱 (필드 추출은 방어적으로 — v2 실물 구조 확인이 PoC 목적 중 하나)
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.10.2")
    implementation("ch.qos.logback:logback-classic:1.5.12")
}

application {
    mainClass.set("com.bcm.fbhook.MainKt")
}

kotlin {
    jvmToolchain(21)
}
