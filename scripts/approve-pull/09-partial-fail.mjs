// 9단계 — 부분 실패 재현. 한 이동이 실패해도 배치 전체가 죽지 않는지, 그리고
// 실패한 이동을 Fireblocks 기록만 보고 알 수 있는지 확인한다.
//
// 승인 잔여가 서로 달라서 요청 금액만 맞추면 재현된다:
//   vault 82 — 승인 잔여 100 인데 200 요청 → transferFrom 실패
//   vault 83 — 승인 잔여 150 에 100 요청  → 성공
// 사용: node scripts/approve-pull/09-partial-fail.mjs
import { execFileSync } from 'node:child_process'
import { configured, get, post, die } from './fb.mjs'

const SWEEPER = process.env.SWEEPER || '0xF95AFc896461a3eb7426714267eC6abb1cd6A1c9'
const OPERATOR = '84'
const OWNERS = [
  '0x429CdEa1DC75bBDa4e006675Abe5F773E299Dddb', // vault 82 — 실패 예정
  '0xB6Df2ad4d9FB89529874636276AF2E367cf091D2', // vault 83 — 성공 예정
]
const AMOUNTS = [200n, 100n]
const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com'
const TOKEN_ASSET = 'KBKRW_ETH_TEST5_6KCC'

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

const bal = async (id) => {
  const v = await get(`/v1/vault/accounts/${id}`)
  return (v.json.assets ?? []).find((a) => a.id === TOKEN_ASSET)?.total ?? '?'
}
console.log(`실행 전 — 82=${await bal('82')} · 83=${await bal('83')} · 옴니버스=${await bal('12')}`)

const calldata = execFileSync(
  'cast',
  ['calldata', 'batchSweep(address[],uint256[])', `[${OWNERS.join(',')}]`,
   `[${AMOUNTS.map((a) => (a * 10n ** 18n).toString()).join(',')}]`],
  { encoding: 'utf8' },
).trim()

const r = await post('/v1/transactions', {
  operation: 'CONTRACT_CALL',
  assetId: 'ETH_TEST5',
  source: { type: 'VAULT_ACCOUNT', id: OPERATOR },
  destination: { type: 'ONE_TIME_ADDRESS', oneTimeAddress: { address: SWEEPER } },
  amount: '0',
  extraParameters: { contractCallData: calldata },
  externalTxId: 'approve-pull-partial-fail-1',
  note: 'approve-pull 부분 실패 재현 — 한 건은 승인 잔여 초과',
})
console.log(`제출: ${r.status} ${r.text.slice(0, 160)}`)
const txId = r.json?.id
if (!txId) die('제출 실패')

for (let i = 1; i <= 8; i++) {
  await new Promise((res) => setTimeout(res, 30000))
  const t = await get(`/v1/transactions/${txId}`)
  const nr = t.json?.networkRecords ?? []
  console.log(`+${i * 30}s | ${t.json?.status} ${t.json?.subStatus ?? ''} | networkRecords=${nr.length} | hash=${t.json?.txHash ?? ''}`)
  for (const rec of nr) {
    const s = rec.source?.type === 'VAULT_ACCOUNT' ? `vault ${rec.source.id}` : rec.source?.type
    console.log(`    ${s} → ${(rec.destinationAddress || '').slice(0, 10)} ${rec.assetId} ${rec.netAmount}`)
  }
  if (t.json?.status === 'COMPLETED' || t.json?.status === 'FAILED') break
}

console.log(`\n실행 후 — 82=${await bal('82')} · 83=${await bal('83')} · 옴니버스=${await bal('12')}`)
console.log('\n컨트랙트 이벤트는 영수증에서 읽는다:')
console.log(`  cast receipt --rpc-url ${RPC} <txHash>`)
