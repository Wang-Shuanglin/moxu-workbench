const { _electron } = require('playwright-core')
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict'),
  http = require('node:http')
const { Shelf } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs'),
  { prefs } = require('../desktop/services.cjs')
const issue = {
  issues: [
    {
      severity: '严重',
      quote: '他又装上两节备用电池。',
      message: '背包里的电池已用完，请说明电源来自何处。',
    },
  ],
  report: '道具数量与出发前的记录矛盾。',
  checked: ['物品消耗', '场景衔接'],
}
const recheck = {
  issues: [],
  report: '修订稿保留原有紧张感，数量一致。',
  checked: ['物品消耗'],
  recheck: [{ index: 1, status: '已解决', evidence: '他拧紧尾盖，没有再取电池。' }],
}
const changes = {
  summary: '光柱稳定，小岑到达渡口。',
  changes: [{ title: '手电筒', group: '道具', text: '电池已装入，备用 0 节。' }],
  next: '查看渡口的船。',
}
const raw =
  '第1章 渡口的灯\n\n小岑在出发前就装上了仅剩的两节电池。\n\n河风把芦苇压低。渡口一盏灯都没有，手电筒在他掌心闪了两下，光柱忽然暗了下去。\n\n他又装上两节备用电池。'
const revised = raw.replace(issue.issues[0].quote, '他拧紧尾盖。光柱稳住了。')
const payloads = [
  raw,
  JSON.stringify(issue),
  revised,
  JSON.stringify(recheck),
  JSON.stringify(changes),
  JSON.stringify(issue),
]
let pending = []
const seen = []
let server = http.createServer(async (req, res) => {
  let str = ''
  for await (const x of req) str += x
  const b = JSON.parse(str)
  assert(b.stream)
  const i = seen.length
  seen.push(b.model)
  const text = payloads[i] || raw
  const edge = i === 1 ? text.indexOf(']') + 1 : Math.floor(text.length * 0.85)
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  function data(x) {
    res.write('data: ' + JSON.stringify({ model: b.model, choices: [x] }) + '\n\n')
  }
  data({ delta: { content: text.slice(0, edge) } })
  pending.push(() => {
    data({ delta: { content: text.slice(edge) } })
    data({ finish_reason: 'stop' })
    res.write('data: {"choices":[],"usage":{"total_tokens":111}}\n\n')
    res.end('data: [DONE]\n\n')
  })
})
async function test() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const db = new Shelf(path.resolve('qa/session/books'))
  const book = start('渡口 · 进度回归')
  book.next = '抵达渡口，营造夜行的紧张感。'
  book.cards = [
    card('道具', '手电筒', '包里只剩最后两节电池。'),
    card('人物', '小岑', '木匠，独自前往渡口。'),
  ]
  const b = db.create(book)
  db.close()
  prefs(path.resolve('qa/session/connections.json'), {}).save(
    b.id,
    Object.fromEntries(
      ['plan', 'write', 'review'].map((role) => [
        role,
        {
          type: 'chat',
          model: role === 'review' ? '模拟审稿' : '模拟撰写',
          effort: 'high',
          stream: true,
          url: 'http://127.0.0.1:' + server.address().port + '/v1',
        },
      ]),
    ),
  )
  const env = { ...process.env, MOXU_TEST: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ executablePath: require('electron'), args:[path.resolve('.')], env, timeout: 25000 })
  const p = await app.firstWindow({ timeout: 15000 }),
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(14000)
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  const next = async (i) => {
    await p.waitForFunction(
      (n) =>
        document.querySelector('.jobTrack .here')?.textContent.includes(n) &&
        document.querySelector('.flowLive')?.innerText.includes('接收中'),
      i,
    )
    assert(pending.length)
  }
  const shot = async (name) => {
    await p.waitForTimeout(1400)
    const png = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true }))
        .toPNG()
        .toString('base64'),
    )
    fs.writeFileSync('qa/v15-' + name + '.png', Buffer.from(png, 'base64'))
    console.log(name, 'OK')
  }
  try {
    await p.waitForSelector('.rail')
    await p.evaluate((id) => {
      localStorage.last = id
      localStorage.removeItem('moxuFollow')
    }, b.id)
    await p.reload()
    await click('写第一章')
    await click('起草、审核并修订')
    await next('起草正文')
    assert((await p.locator('.flowPreview').innerText()).includes('出发前'))
    const read = () => p.evaluate((id) => window.mx.run('open', { id }), b.id)
    assert.equal((await read()).draft.body, '')
    await shot('writing')
    pending.shift()()
    await next('审')
    assert.equal((await read()).draft.body, raw.split('\n\n').slice(1).join('\n\n'))
    assert(await p.locator('.review .editor').evaluate((el) => el.readOnly))
    assert((await p.locator('.flowLive').innerText()).includes('背包里的电池'))
    await shot('review')
    pending.shift()()
    await next('修订正文')
    assert((await p.locator('.flowLive').innerText()).includes('背包里的电池'))
    await shot('revise')
    await click('小说总览')
    pending.shift()()
    await p.locator('.jobTrack .here').filter({ hasText: '复审' }).waitFor()
    assert.equal(await p.locator('.review').count(), 0)
    await click('查看本章进度')
    await next('复审')
    await p.locator('.flowPanel .inkLink').filter({ hasText: '查看修改对照' }).first().click()
    await p.waitForSelector('.flowText .add')
    await click('左右对照')
    await shot('compare')
    pending.shift()()
    await p.locator('.jobTrack .here').filter({ hasText: '提取总览变化' }).waitFor()
    assert.equal(await p.locator('.wideFlow').count(), 1)
    await p.keyboard.press('Escape')
    await next('提取总览变化')
    pending.shift()()
    await p.locator('.jobBar').waitFor({ state: 'detached' })
    await p
      .locator('.flowPanel')
      .getByText(/明确解决 1 条/)
      .waitFor()
    const d = (await read()).draft
    assert.equal(d.runs.length, 5)
    assert(d.runs.every((x) => x.total === 111 && x.state === 'done'))
    assert.equal(d.stage, '待审核')
    await shot('complete')
    await click('返回修改')
    await click('进入审核')
    await click('重新审稿 · 1 次')
    await next('独立审稿')
    assert.equal(await p.locator('.review').count(), 1)
    await click('停止')
    await p.locator('.jobBar').waitFor({ state: 'detached' })
    assert.equal((await read()).draft.runs.at(-1).state, 'stopped')
    assert.equal((await read()).draft.body, d.body)
    await p.locator('.flowPanel').getByText('转为手动').click()
    await click('前往定稿')
    await p.locator('.changes16').getByRole('button', { name: '接受', exact: true }).click()
    await shot('final')
    await click('我已重新核对正文与总览')
    await click('确认定稿')
    await p.locator('.chapterRow').first().click()
    await click('流程记录')
    await p.waitForSelector('.dialog .runEntry')
    assert.equal(await p.locator('.dialog .runEntry').count(), 6)
    await p.locator('.dialog .runEntry summary').filter({ hasText: '修订正文' }).click()
    await p.locator('.dialog .inkLink').filter({ hasText: '查看修改对照' }).click()
    await p.waitForSelector('.flowText .add')
    assert.deepEqual(errors, [])
    console.log('FLOW_UI_PASS', seen)
  } catch (e) {
    console.log('FAIL', String(e).slice(0, 420), errors, (await p.locator('body').innerText()).slice(-600))
    await shot('failure')
    throw e
  } finally {
    await p.evaluate(() => window.mx.run('quit')).catch(() => {})
    await app.close().catch(() => {})
  }
}
test()
  .catch(() => (process.exitCode = 1))
  .finally(() => {
    server.closeAllConnections()
    server.close()
  })
