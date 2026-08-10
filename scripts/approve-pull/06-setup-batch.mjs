// 6단계 — 배치 테스트 준비. owner2(83) 에 토큰을, owner2·operator(84) 에 가스를 채운다.
// 토큰은 owner1(82) 에서 나눠 주므로 추가 입금이 필요 없다.
// 사용: node scripts/approve-pull/06-setup-batch.mjs
import { configured, get, post, die } from './fb.mjs'

const OWNER1 = '82'
const OWNER2 = '83'
const OPERATOR = '84'
const GAS_SRC = '12' // Sepolia ETH 를 들고 있는 vault
const TOKEN_ASSET = 'KBKRW_ETH_TEST5_6KCC'
const GAS_ASSET = 'ETH_TEST5'

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

async function send(label, assetId, src, dst, amount, externalTxId) {
  const r = await post('/v1/transactions', {
    assetId,
    source: { type: 'VAULT_ACCOUNT', id: src },
    destination: { type: 'VAULT_ACCOUNT', id: dst },
    amount,
    externalTxId,
    note: 'approve-pull 배치 실측 준비',
  })
  console.log(`${label}: ${r.status} ${r.text.slice(0, 160)}`)
}

await send(`owner1(${OWNER1}) → owner2(${OWNER2}) KBKRW 400`, TOKEN_ASSET, OWNER1, OWNER2, '400', 'approve-pull-batch-token-owner2')
await send(`gas(${GAS_SRC}) → owner2(${OWNER2}) ETH 0.02`, GAS_ASSET, GAS_SRC, OWNER2, '0.02', 'approve-pull-batch-gas-owner2')
await send(`gas(${GAS_SRC}) → operator(${OPERATOR}) ETH 0.05`, GAS_ASSET, GAS_SRC, OPERATOR, '0.05', 'approve-pull-batch-gas-operator')

console.log('\n현재 상태:')
for (const id of [OWNER1, OWNER2, OPERATOR]) {
  const v = await get(`/v1/vault/accounts/${id}`)
  const a = (v.json.assets ?? []).map((x) => `${x.id}=${x.total}`).join(' · ')
  console.log(`  vault ${id} (${v.json.name}): ${a}`)
}
