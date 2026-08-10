// 8단계 — 이번 실측의 목표. operator vault 가 batchSweep 을 CONTRACT_CALL 로 한 번 제출하고,
// 한 온체인 거래 아래 M개 이동이 Fireblocks 에서 어떻게 보이는지 관찰한다.
//   · operator vault 거래에 networkRecords 가 M개로 채워지나?
//   · 옴니버스(12) 입금이 M건으로 쪼개지나, 1건으로 합쳐지나?
//   · 원천 vault(82·83)에는 여전히 아무 기록도 없나?
//   · transaction.network_records.processing_completed 가 오나?
// 사용: node scripts/approve-pull/08-batch-sweep.mjs
import { execFileSync } from 'node:child_process'
import { configured, get, post, die } from './fb.mjs'

const SWEEPER = process.env.SWEEPER || '0xF95AFc896461a3eb7426714267eC6abb1cd6A1c9'
const OPERATOR = '84'
const OWNER_ADDRS = [
  '0x429CdEa1DC75bBDa4e006675Abe5F773E299Dddb', // vault 82
  '0xB6Df2ad4d9FB89529874636276AF2E367cf091D2', // vault 83
]
const AMOUNTS_WHOLE = [200n, 150n]
const INBOX = process.env.FBHOOK_INBOX || 'https://bank-webhook.pg166.io/inbox'

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19)

function inboxRows() {
  try {
    return JSON.parse(execFileSync('curl', ['-s', '-m', '15', INBOX], { encoding: 'utf8' }))
  } catch {
    return []
  }
}

const bal = (v, id) => (v.json.assets ?? []).find((a) => a.id === id)?.total ?? '?'
const TOKEN_ASSET = 'KBKRW_ETH_TEST5_6KCC'

async function snapshot(label) {
  const out = []
  for (const id of ['82', '83', '12']) {
    const v = await get(`/v1/vault/accounts/${id}`)
    out.push(`${id}=${bal(v, TOKEN_ASSET)}`)
  }
  console.log(`[${nowIso()}] ${label} — KBKRW ${out.join(' · ')}`)
}

// ── 사전 상태 ──
const beforeInbox = new Set(inboxRows().map((x) => x.notiId))
const startedAt = Math.floor(Date.now() / 1000) * 1000
await snapshot('실행 전')
console.log(`  인박스 ${beforeInbox.size}건`)

// ── batchSweep calldata ──
const amountsWei = AMOUNTS_WHOLE.map((a) => (a * 10n ** 18n).toString())
const calldata = execFileSync(
  'cast',
  ['calldata', 'batchSweep(address[],uint256[])', `[${OWNER_ADDRS.join(',')}]`, `[${amountsWei.join(',')}]`],
  { encoding: 'utf8' },
).trim()
console.log(`\ncalldata ${calldata.slice(0, 26)}… (${calldata.length} chars)`)

// ── operator vault 가 제출 ──
const r = await post('/v1/transactions', {
  operation: 'CONTRACT_CALL',
  assetId: 'ETH_TEST5',
  source: { type: 'VAULT_ACCOUNT', id: OPERATOR },
  destination: { type: 'ONE_TIME_ADDRESS', oneTimeAddress: { address: SWEEPER } },
  amount: '0',
  extraParameters: { contractCallData: calldata },
  externalTxId: 'approve-pull-batchsweep-1',
  note: 'approve-pull 배치 실측 — batchSweep 2 leg',
})
console.log(`[${nowIso()}] 제출: ${r.status} ${r.text.slice(0, 200)}`)
const batchTxId = r.json?.id
if (!batchTxId) die('제출 실패 — 중단')

// ── 관찰 ──
console.log(`\n[${nowIso()}] 관찰 시작 — 30초 간격 · 최대 8분`)
const seenTx = new Set([batchTxId])
for (let i = 1; i <= 16; i++) {
  await new Promise((res) => setTimeout(res, 30000))

  const b = await get(`/v1/transactions/${batchTxId}`)
  const nr = b.json?.networkRecords ?? []
  console.log(`[${nowIso()}] +${i * 30}s | 배치 tx ${b.json?.status} ${b.json?.subStatus ?? ''} op=${b.json?.operation} networkRecords=${nr.length} hash=${b.json?.txHash ?? ''}`)
  for (const rec of nr) {
    console.log(`    record: asset=${rec.assetId} amount=${rec.amount} src=${JSON.stringify(rec.source)} srcAddr=${rec.sourceAddress ?? ''} dst=${JSON.stringify(rec.destination)} dstAddr=${rec.destinationAddress ?? ''} type=${rec.type ?? ''}`)
  }

  const txs = await get(`/v1/transactions?after=${startedAt}&limit=50`)
  for (const t of Array.isArray(txs.json) ? txs.json : []) {
    if (seenTx.has(t.id)) continue
    seenTx.add(t.id)
    console.log(`    새 거래 ${t.id} op=${t.operation} status=${t.status} asset=${t.assetId} amount=${t.amount} src=${JSON.stringify(t.source)} srcAddr=${t.sourceAddress ?? ''} dst=${JSON.stringify(t.destination)}`)
  }

  for (const row of inboxRows()) {
    if (beforeInbox.has(row.notiId)) continue
    beforeInbox.add(row.notiId)
    console.log(`    웹훅 ${row.eventType} tx=${row.txId} rcv=${row.rcvDttm}`)
  }
}

await snapshot('관찰 종료')
