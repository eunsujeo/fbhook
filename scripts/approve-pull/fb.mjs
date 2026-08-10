// Fireblocks REST 호출 helper — 일회성 실측 스크립트 전용 (앱 범위 밖).
// 인증 방식은 FbApi.kt 와 동일: X-API-Key + RS256 JWT(uri·nonce·iat·exp·sub·bodyHash).
import { createHash, createSign, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../..')

function loadEnv() {
  const out = {}
  let raw = ''
  try {
    raw = readFileSync(resolve(repoRoot, '.env'), 'utf8')
  } catch {
    return out
  }
  for (const line of raw.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i < 0) continue
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim()
  }
  return out
}

const env = { ...loadEnv(), ...process.env }

const API_KEY = env.FIREBLOCKS_API_KEY
const BASE_URL = env.FIREBLOCKS_API_BASE_URL || 'https://api.fireblocks.io'
const SECRET_PATH = resolve(repoRoot, env.FIREBLOCKS_SECRET_KEY_PATH || 'keys/fireblocks-secret.key')

export function configured() {
  if (!API_KEY) return 'FIREBLOCKS_API_KEY 없음 (.env)'
  try {
    readFileSync(SECRET_PATH, 'utf8')
  } catch {
    return `개인키 읽기 실패 — ${SECRET_PATH}`
  }
  return null
}

function sha256Hex(s) {
  return createHash('sha256').update(s).digest('hex')
}

function signJwt(uri, body) {
  const now = Math.floor(Date.now() / 1000)
  const header = { alg: 'RS256', typ: 'JWT' }
  const claims = {
    uri,
    nonce: randomUUID(),
    iat: now,
    exp: now + 29,
    sub: API_KEY,
    bodyHash: sha256Hex(body),
  }
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const signingInput = `${b64(header)}.${b64(claims)}`
  const sig = createSign('RSA-SHA256')
    .update(signingInput)
    .sign(readFileSync(SECRET_PATH, 'utf8'))
    .toString('base64url')
  return `${signingInput}.${sig}`
}

async function call(method, pathWithQuery, bodyObj) {
  const body = bodyObj === undefined ? '' : JSON.stringify(bodyObj)
  const headers = {
    'X-API-Key': API_KEY,
    Authorization: `Bearer ${signJwt(pathWithQuery, body)}`,
  }
  if (body) headers['Content-Type'] = 'application/json'
  // 같은 요청을 두 번 보내도 거래가 두 건 생기지 않도록 호출부에서 externalTxId 를 넣는다.
  const res = await fetch(BASE_URL + pathWithQuery, {
    method,
    headers,
    body: body || undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* 본문이 JSON 이 아닐 수 있다 — text 로만 본다 */
  }
  return { status: res.status, json, text }
}

export const get = (pathWithQuery) => call('GET', pathWithQuery)
export const post = (pathWithQuery, bodyObj) => call('POST', pathWithQuery, bodyObj ?? {})

export function die(msg) {
  console.error(msg)
  process.exit(1)
}
