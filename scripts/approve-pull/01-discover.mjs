// 1단계 — 읽기만. vault 목록과, 대상 토큰이 워크스페이스에 어떤 assetId 로 등록돼 있는지 확인한다.
// 사용: node scripts/approve-pull/01-discover.mjs
import { configured, get, die } from './fb.mjs'

const TOKEN = (process.env.TOKEN_ADDRESS || '0x94107877D2553F519c553Ae04Fe85b040Bdc7869').toLowerCase()

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

console.log(`대상 토큰: ${TOKEN}\n`)

// 1) vault 목록
const vaults = await get('/v1/vault/accounts_paged?limit=50')
if (vaults.status !== 200) die(`vault 조회 실패 ${vaults.status} — ${vaults.text.slice(0, 300)}`)
console.log('== vault ==')
for (const v of vaults.json.accounts ?? []) {
  console.log(`  ${v.id}  ${v.name}`)
}

// 2) 토큰화(파블)로 발행한 토큰 목록에서 컨트랙트 주소 매칭
const tok = await get('/v1/tokenization/tokens?limit=100')
console.log(`\n== tokenization/tokens (${tok.status}) ==`)
if (tok.status === 200) {
  const list = tok.json.data ?? tok.json.tokens ?? []
  for (const t of list) {
    const addr = (t.contractAddress ?? t.address ?? '').toLowerCase()
    const mark = addr === TOKEN ? '  <-- 대상' : ''
    console.log(`  ${t.assetId ?? t.id ?? '?'}  ${t.name ?? ''}  ${addr}${mark}`)
  }
} else {
  console.log(`  ${tok.text.slice(0, 300)}`)
}

// 3) 워크스페이스 지원 자산에서 같은 주소 찾기 — assetId 확정이 목적
const sup = await get('/v1/supported_assets')
console.log(`\n== supported_assets 매칭 (${sup.status}) ==`)
if (sup.status === 200) {
  const hits = (sup.json ?? []).filter((a) => (a.contractAddress ?? '').toLowerCase() === TOKEN)
  if (hits.length === 0) console.log('  매칭 없음 — 워크스페이스 자산으로 등록되지 않았을 수 있다')
  for (const a of hits) {
    console.log(`  assetId=${a.id}  network=${a.nativeAsset}  decimals=${a.decimals}  type=${a.type}`)
  }
  const baseSep = (sup.json ?? []).filter((a) => String(a.nativeAsset ?? '').includes('BASECHAIN_ETH_TEST'))
  console.log(`\n  (참고) Base Sepolia 계열 지원 자산 ${baseSep.length}개`)
  for (const a of baseSep.slice(0, 15)) console.log(`    ${a.id}  ${a.type}  ${a.contractAddress ?? ''}`)
} else {
  console.log(`  ${sup.text.slice(0, 300)}`)
}
