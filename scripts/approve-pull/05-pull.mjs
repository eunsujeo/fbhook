// 5단계 (테스트 ①) — 이 PoC 의 본체.
// vault 가 스스로 제출하지 않은 거래로 잔액이 빠질 때, Fireblocks 가
//   (1) vault 별 거래 레코드를 만드는가  (2) 웹훅을 내는가
// 를 관찰한다. spender EOA 가 직접 transferFrom 을 호출하고, 목적지는 다른 vault(12)로 둬서
// "빠지는 쪽(82)" 과 "들어오는 쪽(12)" 을 따로 볼 수 있게 한다.
//
// 사용: node scripts/approve-pull/05-pull.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { configured, get, die } from './fb.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const spender = JSON.parse(readFileSync(resolve(here, '.spender.json'), 'utf8'))

const RPC = process.env.SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com'
const TOKEN = '0xe64B8b9be27a2DcEF434932d4e7065EB3E098f47'
const OWNER_ADDR = '0x429CdEa1DC75bBDa4e006675Abe5F773E299Dddb' // vault 82
const DEST_ADDR = '0x496E49e0d3F30336079FF0B921F98D77eb00055D' // vault 12
const AMOUNT_WHOLE = 100n
const INBOX = process.env.FBHOOK_INBOX || 'https://bank-webhook.pg166.io/inbox'

const problem = configured()
if (problem) die(`자격 미비 — ${problem}`)

const nowIso = () => new Date().toISOString().replace('T', ' ').slice(0, 19)

// 사내망 프록시가 사설 CA 로 TLS 를 가로채서 node fetch 는 이 호스트를 못 탄다 — curl 로 우회.
function inboxRows() {
  try {
    const out = execFileSync('curl', ['-s', '-m', '15', INBOX], { encoding: 'utf8' })
    return JSON.parse(out)
  } catch (e) {
    console.log(`  (인박스 조회 실패 — ${e.message.slice(0, 80)})`)
    return []
  }
}

function inboxIds() {
  return new Set(inboxRows().map((x) => x.notiId))
}

// ── 사전 상태 ──────────────────────────────────────────────
const before = {
  inbox: inboxIds(),
  startedAt: Math.floor(Date.now() / 1000) * 1000,
}
const v82 = await get('/v1/vault/accounts/82')
const v12 = await get('/v1/vault/accounts/12')
const bal = (v, id) => (v.json.assets ?? []).find((a) => a.id === id)?.total ?? '?'
console.log(`[${nowIso()}] 실행 전 — vault82 KBKRW=${bal(v82, 'KBKRW_ETH_TEST5_6KCC')} · vault12 KBKRW=${bal(v12, 'KBKRW_ETH_TEST5_6KCC')} · 인박스 ${before.inbox.size}건`)

// ── 외부 EOA 가 transferFrom 실행 ──────────────────────────
const amountWei = (AMOUNT_WHOLE * 10n ** 18n).toString()
console.log(`\n[${nowIso()}] spender EOA ${spender.address} 가 transferFrom(${OWNER_ADDR}, ${DEST_ADDR}, ${AMOUNT_WHOLE}) 실행`)
const out = execFileSync(
  'cast',
  [
    'send', '--rpc-url', RPC, '--private-key', spender.private_key,
    TOKEN, 'transferFrom(address,address,uint256)', OWNER_ADDR, DEST_ADDR, amountWei,
    '--json',
  ],
  { encoding: 'utf8' },
)
const receipt = JSON.parse(out)
console.log(`  txHash=${receipt.transactionHash} status=${receipt.status} block=${receipt.blockNumber}`)

// ── 10분 창 관찰 ───────────────────────────────────────────
console.log(`\n[${nowIso()}] 관찰 시작 — 30초 간격 · 최대 10분`)
const seenTx = new Set()
for (let i = 1; i <= 20; i++) {
  await new Promise((r) => setTimeout(r, 30000))

  const rows = inboxRows()
  const fresh = rows.filter((x) => !before.inbox.has(x.notiId))

  const txs = await get(`/v1/transactions?after=${before.startedAt}&limit=50`)
  const list = Array.isArray(txs.json) ? txs.json : []
  const newTx = list.filter((t) => !seenTx.has(t.id))
  newTx.forEach((t) => seenTx.add(t.id))

  const a = await get('/v1/vault/accounts/82')
  const b = await get('/v1/vault/accounts/12')

  console.log(
    `[${nowIso()}] +${i * 30}s | 새 웹훅 ${fresh.length}건 | 새 거래 ${newTx.length}건 | vault82=${bal(a, 'KBKRW_ETH_TEST5_6KCC')} vault12=${bal(b, 'KBKRW_ETH_TEST5_6KCC')}`,
  )
  for (const t of newTx) {
    console.log(`    거래 ${t.id} op=${t.operation} status=${t.status} asset=${t.assetId} amount=${t.amount} src=${JSON.stringify(t.source)} dst=${JSON.stringify(t.destination)} hash=${t.txHash ?? ''}`)
  }
  for (const f of fresh) console.log(`    웹훅 ${f.eventType} tx=${f.txId} rcv=${f.rcvDttm}`)
}

console.log(`\n[${nowIso()}] 관찰 창 종료`)
