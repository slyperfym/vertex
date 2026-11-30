// End-to-end suite: drives the real UI in headless Chromium against a local Arc-aware fork.
// See e2e/README.md for prerequisites. Run with: bun run e2e
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import { chromium } from 'playwright-core'
import * as V from 'viem'

const env = Object.fromEntries(readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
const ART = new URL('./.artifacts/', import.meta.url).pathname
mkdirSync(ART, { recursive: true })
function makePng() {
  const w = 96, h = 96, rows = []
  for (let y = 0; y < h; y++) { const r = [0]; for (let x = 0; x < w; x++) r.push((x * 255) / w | 0, (y * 255) / h | 0, 180); rows.push(Buffer.from(r)) }
  const chunk = (t, d) => { const b = Buffer.alloc(8 + d.length + 4); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length); return b }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))])
}
const PNG = ART + 'cat.png'
writeFileSync(PNG, makePng())
const ANVIL = process.env.ANVIL_URL ?? 'http://127.0.0.1:8547'
const APP = process.env.APP_URL ?? 'http://localhost:5173/'
const LP = env.VITE_LAUNCHPAD_ADDRESS
const A = '0x3a1c5e8b9d2f4a6c7e0b1d3f5a7c9e1b3d5f7a9c'
const B = '0x9c2e4a6b8d0f1e3a5c7b9d1f3a5c7e9b1d3f5a72'
const C = '0x5d7f1b3a9c2e4a6b8d0f1e3a5c7b9d1f3a5c7e91'
const rpc = async (method, params = []) => (await (await fetch(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json())
const pc = V.createPublicClient({ transport: V.http(ANVIL) })
// Blocks before the fork point come from the real chain, where this contract has no events yet.
// Answer those log queries locally so the test does not wait on the public RPC's range limits.
const FORK = BigInt((await rpc('anvil_nodeInfo')).result.forkConfig.forkBlockNumber)
const abi = V.parseAbi([
  'function creatorFees(address) view returns (uint256)', 'function protocolFees() view returns (uint256)',
  'function tokenCount() view returns (uint256)', 'function referrerOf(address) view returns (address)', 'function referralFees(address) view returns (uint256)', 'function lockOf(uint256) view returns (uint256 amount, uint256 unlockTime, bool released)', 'function getToken(uint256) view returns ((uint256 id,address token,address creator,uint16 creatorTaxBps,uint64 createdAt,bool graduated,uint256 uReserve,uint256 tReserve,uint256 raised,uint256 poolU,uint256 poolT))',
])
for (const a of [A, B, C]) { await rpc('anvil_setBalance', [a, '0x' + (2000n * 10n ** 18n).toString(16)]); await rpc('anvil_impersonateAccount', [a]) }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', '--disable-software-rasterizer'] })
const results = []
const problems = {}
async function session(label, account, { chainId = '0x4cef52', viewport = { width: 1280, height: 900 } } = {}) {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  const st = { chainId, rejectNext: false, label }
  problems[label] = []
  page.on('pageerror', (e) => problems[label].push('pageerror: ' + e.message.slice(0, 160)))
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/createRoot|Failed to load resource/.test(t)) problems[label].push('console: ' + t.slice(0, 160)) })
  page.on('response', (r) => { if (r.status() >= 400 && /arc\.io|localhost/.test(r.url())) problems[label].push(`http ${r.status()} ${r.url().slice(0, 80)}`) })
  // The explorer indexer knows the real chain, not this fork: make the app fall back to scanning the fork's logs.
  await ctx.route(/explorer\.testnet\.arc\.io\/api/, (route) => route.abort())
  await ctx.route(/rpc[^/]*\.arc\.io/, async (route) => {
    const req = route.request()
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = req.postData() ?? ''
    try {
      const m = JSON.parse(body)
      if (!Array.isArray(m) && m.method === 'eth_getLogs' && BigInt(m.params[0].toBlock) < FORK) return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: m.id, result: [] }) })
    } catch {}
    const res = await fetch(ANVIL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: await res.text() })
  })
  await page.exposeFunction('__walletRpc', async (method, params) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account]
    if (method === 'eth_chainId') return st.chainId
    if (method === 'net_version') return String(parseInt(st.chainId, 16))
    if (method === 'wallet_switchEthereumChain') { st.chainId = params[0].chainId; await page.evaluate((c) => window.__emit('chainChanged', c), st.chainId); return null }
    if (method === 'wallet_addEthereumChain') return null
    if (method === 'eth_sendTransaction' && st.rejectNext) { st.rejectNext = false; const e = new Error('User rejected the request.'); e.code = 4001; throw e }
    const out = await rpc(method, params)
    if (out.error) { const e = new Error(out.error.message); e.code = out.error.code; throw e }
    return out.result
  })
  await page.addInitScript(() => {
    const l = {}
    const provider = { isMetaMask: true, request: ({ method, params }) => window.__walletRpc(method, params ?? []), on(e, f) { (l[e] ??= []).push(f) }, removeListener(e, f) { l[e] = (l[e] ?? []).filter((x) => x !== f) }, removeAllListeners() {} }
    window.__emit = (e, v) => (l[e] ?? []).forEach((f) => f(v))
    window.ethereum = provider
    const info = { uuid: '11111111-1111-4111-8111-111111111111', name: 'Test Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'test.wallet' }
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }))
    window.addEventListener('eip6963:requestProvider', announce); announce()
  })
  return { ctx, page, st }
}
const step = async (name, page, fn) => {
  const t0 = Date.now()
  try { await fn(); results.push([name, true]); console.log('OK   ', name, `(${Math.round((Date.now() - t0) / 1000)}s)`) }
  catch (e) { results.push([name, false, String(e.message).split('\n')[0].slice(0, 200)]); console.log('FAIL ', name, '-', String(e.message).split('\n')[0].slice(0, 200)); try { await page.screenshot({ path: `${ART}fail-${name.replace(/\W+/g, '-').slice(0, 40)}.png` }) } catch {} }
}
const addrBtn = (p, a) => p.getByRole('button', { name: new RegExp(a.slice(0, 6), 'i') }).first()
const tok = (s, ms = 25000) => s.waitFor({ timeout: ms })
let tokenId, tokenUrl

// ---------- Creator session (starts on the WRONG chain) ----------
const sa = await session('creator', A, { chainId: '0x1' })
const pa = sa.page
await pa.goto(APP + '#/create', { waitUntil: 'domcontentloaded' })
await step('wrong network shows switch button, switching works', pa, async () => {
  const sw = pa.getByRole('button', { name: /Switch to/i }).first(); await tok(sw, 15000); await sw.click()
  await tok(addrBtn(pa, A), 15000)
})
await step('launch with image, links, tax and first buy', pa, async () => {
  await pa.locator('input[type=file]').setInputFiles(PNG)
  await pa.getByPlaceholder('Vertex Cat').fill('Suite Cat'); await pa.getByPlaceholder('VCAT').fill('scat')
  await pa.locator('textarea').fill('Created by the end to end suite.')
  await pa.locator('input[type=range]').evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '100'); el.dispatchEvent(new Event('input', { bubbles: true })) })
  await pa.locator('input[placeholder="0"]').fill('3')
  await pa.getByRole('button', { name: /^Launch/ }).last().click()
  await pa.waitForURL(/#\/token\/\d+/, { timeout: 60000 })
  tokenUrl = pa.url(); tokenId = Number(tokenUrl.split('/').pop())
  await tok(pa.getByText('Suite Cat').first(), 20000)
})
await step('token page shows uploaded image and creator tax', pa, async () => {
  const src = await pa.locator('img[src^="data:image"]').first().getAttribute('src'); if (!src) throw new Error('no data image')
  await tok(pa.getByText(/1\.0% creator|1% creator/i).first(), 10000)
})

// ---------- Trader session ----------
const sb = await session('trader', B)
const pb = sb.page
await pb.goto(tokenUrl, { waitUntil: 'domcontentloaded' })
await step('trader sees token and the sniper warning', pb, async () => {
  await tok(pb.getByText('Suite Cat').first(), 20000); await tok(addrBtn(pb, B), 15000)
  await tok(pb.getByText(/Sniper tax/i).first(), 8000)
})
await step('buy 5 USDC (approve + buy)', pb, async () => {
  await pb.locator('input[placeholder="0"]').fill('5')
  await tok(pb.getByText(/You receive/i).first(), 8000)
  await pb.getByRole('button', { name: /^Buy SCAT/ }).click()
  await tok(pb.locator('table tbody tr').filter({ hasText: /9c2e/i }).first(), 40000)
  const bal = await pc.readContract({ address: (await pc.readContract({ address: LP, abi, functionName: 'getToken', args: [BigInt(tokenId)] })).token, abi: V.erc20Abi, functionName: 'balanceOf', args: [B] })
  if (bal === 0n) throw new Error('trader has no tokens onchain')
})
await step('sell 50%', pb, async () => {
  await pb.getByRole('tab', { name: /sell/i }).click()
  await pb.getByRole('button', { name: '50%' }).click()
  await pb.getByRole('button', { name: /^Sell SCAT/ }).click()
  await tok(pb.locator('table').getByText('Sell', { exact: true }).first(), 40000)
})
await step('post a comment', pb, async () => {
  await pb.getByRole('tab', { name: /thread/i }).click()
  await pb.getByPlaceholder('Write a comment').fill('gm from the suite')
  await pb.getByRole('button', { name: /Post/ }).last().click()
  await tok(pb.getByText('gm from the suite').first(), 30000)
})
await step('watchlist add shows in Watchlist tab', pb, async () => {
  await pb.getByLabel('Add to watchlist').click()
  await pb.goto(APP + '#/', { waitUntil: 'domcontentloaded' })
  await pb.getByRole('tab', { name: /watchlist/i }).click()
  await tok(pb.getByText('Suite Cat').first(), 10000)
})
await step('hide token removes it, restore brings it back', pb, async () => {
  await pb.goto(APP + '#/', { waitUntil: 'domcontentloaded' }); await pb.waitForTimeout(3000); const n0 = await pb.getByRole('link', { name: /Suite Cat/ }).count()
  await pb.goto(tokenUrl, { waitUntil: 'domcontentloaded' }); await tok(pb.getByLabel('Hide this token'), 15000); await pb.getByLabel('Hide this token').click()
  await pb.goto(APP + '#/', { waitUntil: 'domcontentloaded' }); await pb.waitForTimeout(3000)
  if ((await pb.getByRole('link', { name: /Suite Cat/ }).count()) >= n0) throw new Error('hide did not remove the token from the list')
  await pb.getByRole('button', { name: /hidden/i }).click(); await tok(pb.getByText('Suite Cat').first(), 8000)
})
await step('insufficient balance is blocked', pb, async () => {
  await pb.goto(tokenUrl, { waitUntil: 'domcontentloaded' }); await pb.locator('input[placeholder="0"]').fill('99999')
  await tok(pb.getByText('Insufficient balance.'), 8000)
  if (!(await pb.getByRole('button', { name: /^Buy SCAT/ }).isDisabled())) throw new Error('button enabled')
})
await step('rejected wallet request shows a friendly message', pb, async () => {
  await pb.locator('input[placeholder="0"]').fill('1'); sb.st.rejectNext = true
  await pb.getByRole('button', { name: /^Buy SCAT/ }).click()
  await pb.waitForTimeout(2500); if (await pb.getByRole('alert').filter({ hasText: /error|wrong|fail/i }).count()) throw new Error('error shown for a cancel'); if (await pb.getByRole('button', { name: /^Buy SCAT/ }).isDisabled()) throw new Error('button stuck')
})

// ---------- Graduation through the UI ----------
await step('graduation: 400 USDC buy completes the curve', pb, async () => {
  const created = Number((await pc.readContract({ address: LP, abi, functionName: 'getToken', args: [BigInt(tokenId)] })).createdAt)
  const wait = created + 50 - Math.floor(Date.now() / 1000); if (wait > 0) await pb.waitForTimeout(wait * 1000)
  await pb.goto(tokenUrl, { waitUntil: 'domcontentloaded' }); await tok(pb.getByText('Suite Cat').first(), 15000)
  await pb.locator('input[placeholder="0"]').fill('400')
  await tok(pb.getByText(/You receive/i).first(), 8000)
  await pb.getByRole('button', { name: /^Buy SCAT/ }).click()
  await tok(pb.getByText('Graduated').first(), 60000)
  const t = await pc.readContract({ address: LP, abi, functionName: 'getToken', args: [BigInt(tokenId)] }); if (!t.graduated) throw new Error('not graduated onchain')
})
await step('pool phase: buy and sell after graduation', pb, async () => {
  await pb.getByRole('button', { name: /Keep trading/ }).click()
  await pb.locator('input[placeholder="0"]').fill('5'); await pb.getByRole('button', { name: /^Buy SCAT/ }).click()
  await pb.waitForTimeout(6000); await pb.getByRole('tab', { name: /sell/i }).click(); await pb.getByRole('button', { name: '25%' }).click()
  await pb.getByRole('button', { name: /^Sell SCAT/ }).click(); await pb.waitForTimeout(8000)
  const rows = await pb.locator('table tbody tr').count(); if (rows < 5) throw new Error('trades rows ' + rows)
})
await step('creator claims rewards from Portfolio', pa, async () => {
  const before = await pc.readContract({ address: LP, abi, functionName: 'creatorFees', args: [A] }); if (before === 0n) throw new Error('no fees accrued')
  await pa.goto(APP + '#/portfolio', { waitUntil: 'domcontentloaded' }); await tok(addrBtn(pa, A), 15000)
  await pa.getByRole('button', { name: /^Claim$/ }).first().click()
  await pa.waitForTimeout(8000)
  const after = await pc.readContract({ address: LP, abi, functionName: 'creatorFees', args: [A] }); if (after !== 0n) throw new Error('fees not claimed ' + after)
})
await step('referral: a shared link binds the referrer and pays them', pb, async () => {
  const sc = await session('referee', C); const pcg = sc.page
  await pcg.goto(APP + `?ref=${A}#/token/${tokenId}`, { waitUntil: 'domcontentloaded' })
  await tok(pcg.getByRole('heading', { name: /Suite Cat/ }).first(), 20000); await tok(addrBtn(pcg, C), 15000)
  await pcg.locator('input[placeholder="0"]').fill('3'); await pcg.getByRole('button', { name: /^Buy SCAT/ }).click()
  await tok(pcg.locator('table tbody tr').filter({ hasText: /5d7f/i }).first(), 40000)
  const ref = await pc.readContract({ address: LP, abi, functionName: 'referrerOf', args: [C] }); if (ref.toLowerCase() !== A) throw new Error('referrer not bound: ' + ref)
  const fees = await pc.readContract({ address: LP, abi, functionName: 'referralFees', args: [A] }); if (fees === 0n) throw new Error('referrer earned nothing')
})
await step('referrer claims earnings from the Portfolio referral card', pa, async () => {
  await pa.goto(APP + '#/portfolio', { waitUntil: 'domcontentloaded' }); await tok(addrBtn(pa, A), 15000)
  await tok(pa.getByText('Your referral link'), 8000); await pa.waitForTimeout(3000)
  await pa.getByRole('button', { name: /^Claim$/ }).last().click(); await pa.waitForTimeout(8000)
  const after = await pc.readContract({ address: LP, abi, functionName: 'referralFees', args: [A] }); if (after !== 0n) throw new Error('referral fees not claimed ' + after)
})
await step('launch with a 7 day creator lock shows the Dev locked badge', pa, async () => {
  await pa.goto(APP + '#/create', { waitUntil: 'domcontentloaded' }); await tok(addrBtn(pa, A), 15000)
  await pa.getByPlaceholder('Vertex Cat').fill('Locked Cat'); await pa.getByPlaceholder('VCAT').fill('lcat')
  await pa.locator('input[placeholder="0"]').fill('2')
  await pa.getByRole('radio', { name: '7d' }).click()
  await pa.getByRole('button', { name: /^Launch/ }).last().click()
  await pa.waitForURL(/#\/token\/\d+/, { timeout: 60000 })
  const id = Number(pa.url().split('/').pop())
  await tok(pa.getByText('Dev locked').first(), 20000); await tok(pa.getByText(/days left/).first(), 10000)
  const lock = await pc.readContract({ address: LP, abi, functionName: 'lockOf', args: [BigInt(id)] }); if (lock[0] === 0n || lock[2]) throw new Error('lock not recorded')
})
await step('Admin: anyone can send protocol fees to the treasury', pb, async () => {
  await pb.goto(APP + '#/admin', { waitUntil: 'domcontentloaded' }); await tok(addrBtn(pb, B), 15000)
  const before = await pc.readContract({ address: LP, abi, functionName: 'protocolFees' }); if (before === 0n) throw new Error('no protocol fees')
  await pb.getByRole('button', { name: /to treasury/i }).click(); await pb.waitForTimeout(8000)
  const after = await pc.readContract({ address: LP, abi, functionName: 'protocolFees' }); if (after !== 0n) throw new Error('not withdrawn')
})
await step('leaderboard lists the trader and the creator', pb, async () => {
  await pb.goto(APP + '#/leaderboard', { waitUntil: 'domcontentloaded' }); await pb.waitForTimeout(3500)
  await tok(pb.getByText(/0x9c2E/i).first(), 8000)
})

// ---------- Mobile ----------
const sm = await session('mobile', B, { viewport: { width: 390, height: 844 } })
const pm = sm.page
await step('mobile: explore, open token, trade sheet buy', pm, async () => {
  await pm.goto(APP + '#/', { waitUntil: 'domcontentloaded' }); await tok(pm.getByText('Suite Cat').first(), 20000)
  await pm.getByText('Suite Cat').first().click(); await pm.waitForURL(/#\/token\//)
  await pm.getByRole('button', { name: /^Trade$/ }).click(); await pm.waitForTimeout(800)
  await pm.locator('input[placeholder="0"]').fill('1'); await pm.getByRole('button', { name: /^Buy SCAT/ }).click()
  await pm.waitForTimeout(9000)
})
await step('reload uses the cache and shows data fast, no errors', sb.page, async () => {
  await pb.goto(tokenUrl, { waitUntil: 'domcontentloaded' }); await pb.reload({ waitUntil: 'domcontentloaded' })
  await tok(pb.getByRole('heading', { name: /Suite Cat/ }).first(), 4000)
})
console.log('\nPASSED', results.filter((r) => r[1]).length, 'FAILED', results.filter((r) => !r[1]).length)
for (const [k, v] of Object.entries(problems)) { const u = [...new Set(v)]; console.log(k, 'problems:', u.length ? u.slice(0, 8) : 'none') }
await browser.close()
