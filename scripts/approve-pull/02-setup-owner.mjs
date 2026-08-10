// 2단계 — owner(받는주소) 역할을 할 vault 를 만들고 자산 지갑을 연다.
// 같은 이름의 vault 가 이미 있으면 새로 만들지 않고 그것을 쓴다.
// 사용: node scripts/approve-pull/02-setup-owner.mjs
import { configured, get, post, die } from './fb.mjs'

const VAULT_NAME = process.env.OWNER_VAULT_NAME || 'approve-pull-owner'
const GAS_ASSET = 'ETH_TEST5' // 이더리움 Sepolia 네이티브 — 가스
const TOKEN_ASSET = 'KBKRW_ETH_TEST5_6KCC' // 대상 ERC-20

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

// 1) 같은 이름의 vault 가 있나
let vaultId = null
let cursor = ''
do {
  const r = await get(`/v1/vault/accounts_paged?limit=100${cursor ? `&after=${cursor}` : ''}`)
  if (r.status !== 200) die(`vault 조회 실패 ${r.status} — ${r.text.slice(0, 200)}`)
  const hit = (r.json.accounts ?? []).find((a) => a.name === VAULT_NAME)
  if (hit) {
    vaultId = hit.id
    break
  }
  cursor = r.json.paging?.after ?? ''
} while (cursor)

if (vaultId) {
  console.log(`기존 vault 사용 — id=${vaultId} (${VAULT_NAME})`)
} else {
  const c = await post('/v1/vault/accounts', { name: VAULT_NAME, hiddenOnUI: false, autoFuel: false })
  if (c.status >= 300) die(`vault 생성 실패 ${c.status} — ${c.text.slice(0, 300)}`)
  vaultId = c.json.id
  console.log(`vault 생성 — id=${vaultId} (${VAULT_NAME})`)
}

// 2) 자산 지갑 열기 — 이미 열려 있으면 벤더가 기존 주소를 준다
for (const asset of [GAS_ASSET, TOKEN_ASSET]) {
  const w = await post(`/v1/vault/accounts/${vaultId}/${asset}`)
  if (w.status >= 300) {
    console.log(`  ${asset}: 활성화 응답 ${w.status} — ${w.text.slice(0, 200)}`)
    continue
  }
  console.log(`  ${asset}: ${w.json.address ?? '(주소 없음)'}`)
}

// 3) 최종 상태
const v = await get(`/v1/vault/accounts/${vaultId}`)
console.log(`\nvault ${vaultId} 자산:`)
for (const a of v.json.assets ?? []) console.log(`  ${a.id}  total=${a.total}`)
