// 3단계 — 가스 충전. 발행 vault 12 에서 owner vault 와 spender EOA 로 Sepolia ETH 를 조금 보낸다.
// externalTxId 로 멱등 — 다시 돌려도 거래가 중복 생성되지 않는다.
// 사용: node scripts/approve-pull/03-fund-gas.mjs
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { configured, get, post, die } from './fb.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const spender = JSON.parse(readFileSync(resolve(here, '.spender.json'), 'utf8'))

const SRC_VAULT = process.env.SRC_VAULT || '12'
const OWNER_VAULT = process.env.OWNER_VAULT || '82'
const GAS_ASSET = 'ETH_TEST5'

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

async function send(label, destination, amount, externalTxId) {
  const body = {
    assetId: GAS_ASSET,
    source: { type: 'VAULT_ACCOUNT', id: SRC_VAULT },
    destination,
    amount,
    externalTxId,
    note: 'approve-pull 실측 — 가스 충전',
  }
  const r = await post('/v1/transactions', body)
  console.log(`${label}: ${r.status} ${r.text.slice(0, 300)}`)
  return r
}

await send(
  `owner vault ${OWNER_VAULT} 로 ${0.03} ETH`,
  { type: 'VAULT_ACCOUNT', id: OWNER_VAULT },
  '0.03',
  'approve-pull-gas-owner-1',
)

await send(
  `spender EOA ${spender.address} 로 ${0.02} ETH`,
  { type: 'ONE_TIME_ADDRESS', oneTimeAddress: { address: spender.address } },
  '0.02',
  'approve-pull-gas-spender-1',
)

const v = await get(`/v1/vault/accounts/${OWNER_VAULT}`)
console.log(`\nowner vault ${OWNER_VAULT} 현재 자산:`)
for (const a of v.json.assets ?? []) console.log(`  ${a.id}  total=${a.total}`)
