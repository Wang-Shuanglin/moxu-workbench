const { _electron } = require('playwright-core'),
  path = require('node:path'),
  http = require('node:http'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const { Shelf } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs'),
  { prefs } = require('../desktop/services.cjs')
const models = [],
  requests = []
const revised = '渡口起雾。船夫收走了船票。岸上的灯熄灭了。'
const server = http.createServer(async (req, res) => {
  let raw = ''
  for await (const x of req) raw += x
  const payload = JSON.parse(raw),
    q = payload.messages[1].content
  const response =
    payload.model === 'write'
      ? '第1章 岸灯\n\n' + revised
      : JSON.stringify(
          payload.model === 'review'
            ? {
                report: '校对完成',
                issues: models.includes('review')
                  ? []
                  : [{ quote: '岸上的灯亮了。', message: '增加灯光的亮度。' }],
              }
            : q.startsWith('核验总览')
              ? {
                  findings: [
                    {
                      title: '船票',
                      group: '道具',
                      text: '船夫持有船票',
                      quote: '船夫收走了船票。',
                      reason: '船票的持有人发生变化',
                    },
                  ],
                }
              : { summary: '船夫已收票', changes: [], next: '登船' },
        )
  models.push(payload.model)
  requests.push(q)
  res.end(JSON.stringify({ choices: [{ message: { content: response } }] }))
})
async function run() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const db = new Shelf(path.resolve('qa/compat/books'))
  const b = db.create({ ...start('暮色渡口 · 作者验收'), cards: [card('道具', '船票', '乘客持有')] })
  db.close()
  prefs(path.resolve('qa/compat/connections.json'), {}).save(
    b.id,
    Object.fromEntries(
      ['write', 'review', 'plan'].map((model) => [
        model,
        { type: 'chat', model, effort: 'high', url: 'http://127.0.0.1:' + server.address().port + '/v1' },
      ]),
    ),
  )
  const env = { ...process.env, MOXU_TEST: '1', MOXU_COMPAT_TEST: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ executablePath: require('electron'), args:[path.resolve('.')], env, timeout: 25000 })
  const p = await app.firstWindow(),
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(17000)
  const btn = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => btn(name).click()
  const snap = async (name) => {
    await p.waitForTimeout(1300)
    const data = await app.evaluate(async ({ BrowserWindow }) =>
      (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true }))
        .toPNG()
        .toString('base64'),
    )
    fs.writeFileSync('qa/v17-' + name + '.png', Buffer.from(data, 'base64'))
  }
  try {
    await p.waitForSelector('.rail')
    await p.evaluate((id) => {
      localStorage.last = id
    }, b.id)
    await p.reload()
    await click('写第一章')
    await p.locator('.headline').fill('岸灯')
    await p.locator('.editor').fill('渡口起雾。船夫收走了船票。岸上的灯亮了。')
    await click('进入审核')
    await click('独立审稿')
    await p.locator('.reviewItem').first().waitFor()
    await click('采纳')
    await p.locator('.editor').evaluate((el) => {
      el.focus()
      el.setSelectionRange(el.value.indexOf('岸上的灯'), el.value.length)
    })
    await click('批注选文')
    await p.locator('#authorText').fill('不要增加亮度，改成岸灯熄灭。')
    await click('添加意见')
    await p.locator('#authorDesk .excerpt17').waitFor()
    assert.equal(await p.locator('#authorDesk .excerpt17').innerText(), '岸上的灯亮了。')
    await snap('author')
    await p.getByRole('button', { name: /合并修订并复审/ }).click()
    await p.getByText('已修订 · 请核对', { exact: true }).waitFor()
    await p.locator('.busy').waitFor({ state: 'detached' })
    assert.equal(await p.locator('.editor').inputValue(), revised)
    assert.match(requests[1], /作者意见优先/)
    await click('前往定稿')
    assert(await btn('确认定稿').isDisabled())
    await click('返回审核')
    await click('确认已解决')
    await click('前往定稿')
    await click('AI 补查 · 最多 1 次')
    await btn('列入待核对').waitFor()
    await snap('ledger')
    await click('列入待核对')
    assert(await btn('确认定稿').isDisabled())
    await p.locator('.changes16').getByRole('button', { name: '接受', exact: true }).click()
    await click('确认定稿')
    await p.locator('.home17>summary').click()
    await snap('report')
    await p.reload()
    await p.locator('.home17>summary').click()
    assert.match(await p.locator('.home17').innerText(), /登船/)
    await click('撰写')
    await click('预览或手动交接任务')
    const next = await p.locator('.dialog textarea').first().inputValue()
    for (const text of ['船夫持有船票', '登船', '岸上的灯熄灭了。']) assert(next.includes(text), text)
    assert.deepEqual(models, ['review', 'write', 'review', 'plan', 'plan'])
    assert.deepEqual(errors, [])
    console.log('V17_UI_PASS', models)
  } catch (e) {
    console.log(errors, (await p.locator('body').innerText()).slice(-450))
    throw e
  } finally {
    await app.close()
  }
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => {
    server.closeAllConnections()
    server.close()
  })
