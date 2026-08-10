// 4단계 (테스트 ②) — approve 를 두 경로로 제출해 무엇이 통하는지 본다.
//   A. operation: 'APPROVE'      — Transactions API 스키마의 별도 operation
//   B. operation: 'CONTRACT_CALL' — approve calldata 를 직접 실어 보냄
// 승인 금액을 다르게 줘서(A=100, B=200) 온체인 allowance 로 어느 쪽이 실제로 반영됐는지 구분한다.
// 사용: node scripts/approve-pull/04-approve.mjs [a|b|both]
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { configured, post, die } from './fb.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const spender = JSON.parse(readFileSync(resolve(here, '.spender.json'), 'utf8')).address

const OWNER_VAULT = process.env.OWNER_VAULT || '82'
const TOKEN_ASSET = 'KBKRW_ETH_TEST5_6KCC'
const GAS_ASSET = 'ETH_TEST5'
const TOKEN_CONTRACT = '0xe64B8b9be27a2DcEF434932d4e7065EB3E098f47'
const which = (process.argv[2] || 'both').toLowerCase()

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

/** approve(address,uint256) calldata — 의존성 없이 직접 조립 */
function approveCalldata(spenderAddr, wholeTokens) {
  const selector = '095ea7b3'
  const addr = spenderAddr.toLowerCase().replace(/^0x/, '').padStart(64, '0')
  const amt = (BigInt(wholeTokens) * 10n ** 18n).toString(16).padStart(64, '0')
  return `0x${selector}${addr}${amt}`
}

async function tryA() {
  console.log('\n=== A. operation: APPROVE ===')
  const body = {
    operation: 'APPROVE',
    assetId: TOKEN_ASSET,
    source: { type: 'VAULT_ACCOUNT', id: OWNER_VAULT },
    destination: { type: 'ONE_TIME_ADDRESS', oneTimeAddress: { address: spender } },
    amount: '100',
    externalTxId: 'approve-pull-A-1',
    note: 'approve-pull 실측 — APPROVE operation',
  }
  console.log('요청:', JSON.stringify(body))
  const r = await post('/v1/transactions', body)
  console.log(`응답 ${r.status}: ${r.text.slice(0, 500)}`)
  return r
}

async function tryB() {
  console.log('\n=== B. operation: CONTRACT_CALL ===')
  const data = approveCalldata(spender, 200)
  const body = {
    operation: 'CONTRACT_CALL',
    assetId: GAS_ASSET, // 컨트랙트 호출의 자산은 그 네트워크의 기준 자산
    source: { type: 'VAULT_ACCOUNT', id: OWNER_VAULT },
    destination: { type: 'ONE_TIME_ADDRESS', oneTimeAddress: { address: TOKEN_CONTRACT } },
    amount: '0',
    extraParameters: { contractCallData: data },
    externalTxId: 'approve-pull-B-1',
    note: 'approve-pull 실측 — CONTRACT_CALL approve',
  }
  console.log('요청:', JSON.stringify({ ...body, extraParameters: { contractCallData: `${data.slice(0, 20)}…` } }))
  const r = await post('/v1/transactions', body)
  console.log(`응답 ${r.status}: ${r.text.slice(0, 500)}`)
  return r
}

if (which === 'a' || which === 'both') await tryA()
if (which === 'b' || which === 'both') await tryB()

console.log(`\nspender=${spender} · token=${TOKEN_CONTRACT}`)
console.log('allowance 확인:')
console.log(
  `  cast call --rpc-url https://ethereum-sepolia-rpc.publicnode.com ${TOKEN_CONTRACT} "allowance(address,address)(uint256)" 0x429CdEa1DC75bBDa4e006675Abe5F773E299Dddb ${spender}`,
)
