// 7단계 — owner vault 두 곳이 sweeper 컨트랙트를 spender 로 승인한다.
// 제출 경로는 5단계에서 확정한 CONTRACT_CALL (APPROVE operation 은 400 으로 거절됨).
// 사용: node scripts/approve-pull/07-batch-approve.mjs
import { configured, get, post, die } from './fb.mjs'

const SWEEPER = process.env.SWEEPER || '0xF95AFc896461a3eb7426714267eC6abb1cd6A1c9'
const TOKEN_CONTRACT = '0xe64B8b9be27a2DcEF434932d4e7065EB3E098f47'
const OWNERS = ['82', '83']
const APPROVE_WHOLE = 300n

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

function approveCalldata(spenderAddr, wholeTokens) {
  const addr = spenderAddr.toLowerCase().replace(/^0x/, '').padStart(64, '0')
  const amt = (BigInt(wholeTokens) * 10n ** 18n).toString(16).padStart(64, '0')
  return `0x095ea7b3${addr}${amt}`
}

for (const vaultId of OWNERS) {
  const r = await post('/v1/transactions', {
    operation: 'CONTRACT_CALL',
    assetId: 'ETH_TEST5',
    source: { type: 'VAULT_ACCOUNT', id: vaultId },
    destination: { type: 'ONE_TIME_ADDRESS', oneTimeAddress: { address: TOKEN_CONTRACT } },
    amount: '0',
    extraParameters: { contractCallData: approveCalldata(SWEEPER, APPROVE_WHOLE) },
    externalTxId: `approve-pull-batch-approve-${vaultId}`,
    note: `approve-pull 배치 실측 — vault ${vaultId} 가 sweeper 승인`,
  })
  console.log(`vault ${vaultId} → approve(sweeper, ${APPROVE_WHOLE}): ${r.status} ${r.text.slice(0, 160)}`)
}

console.log('\n확인 명령:')
for (const vaultId of OWNERS) {
  const v = await get(`/v1/vault/accounts/${vaultId}/ETH_TEST5/addresses_paginated`)
  const addr = v.json.addresses?.[0]?.address
  console.log(`  cast call --rpc-url https://ethereum-sepolia-rpc.publicnode.com ${TOKEN_CONTRACT} "allowance(address,address)(uint256)" ${addr} ${SWEEPER}`)
}
