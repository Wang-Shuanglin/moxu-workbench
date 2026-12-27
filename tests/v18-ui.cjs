// Drive only the visible controls. The HTTP fixture records actual model routing.
const { _electron } = require('playwright-core'),
  path = require('node:path'),
  fs = require('node:fs'),
  http = require('node:http'),
  assert = require('node:assert/strict')
const { Shelf } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs'),
  { prefs } = require('../desktop/services.cjs')
const suite = 'v18-' + Date.now(),
  base = path.resolve('qa', suite),
  calls = [],
  errors = []
let app, p
const server = http.createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const { model, messages } = JSON.parse(raw)
  calls.push(model)
  const output =
    model === 'write'
      ? calls.length === 1
        ? '第1章 岸灯\n\n渡口起雾。岸上的灯亮了。'
        : calls.length === 2
          ? '第1章 桥\n\n另一个开篇。'
          : '第1章 岸灯\n\n船夫收走了船票。岸上的灯灭了。'
      : model === 'review'
        ? JSON.stringify({
            report: '完成核对',
            issues:
              calls.filter((x) => x === 'review').length === 1
                ? [{ message: '灯应该熄灭', quote: '岸上的灯亮了。', severity: '严重' }]
                : [],
          })
        : JSON.stringify({
            findings: [
              {
                group: '道具',
                title: '船票',
                text: '船夫持有船票，已收走',
                quote: '船夫收走了船票。',
                reason: '补全持有人',
              },
              {
                group: '情节',
                title: '灯灭',
                text: '岸灯熄灭',
                quote: '岸上的灯灭了。',
                reason: '补齐灯光变化',
              },
            ],
            summary: '船夫收票',
            next: '登船',
            changes: [{ group: '道具', title: '船票', text: '船夫持有船票', quote: '船夫收走了船票。' }],
          })
  res.end(JSON.stringify({ choices: [{ message: { content: output } }] }))
})
const btn = (name) => p.getByRole('button', { name, exact: true }).first()
const click = async (name) => {
  console.log('→', name)
  await btn(name).click()
}
async function launch() {
  const env = { ...process.env, MOXU_TEST: '1', MOXU_SUITE: suite }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ executablePath: path.resolve('墨序/墨序.exe'), env, timeout: 25000 })
  p = await app.firstWindow()
  p.setDefaultTimeout(11500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.waitForSelector('.rail')
}
async function snap(name) {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.invalidate())
  await p.waitForTimeout(1550)
  const data = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true }))
      .toPNG()
      .toString('base64'),
  )
  fs.writeFileSync('qa/frame18-' + name + '.png', Buffer.from(data, 'base64'))
}
async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const db = new Shelf(path.join(base, 'books'))
  const b = db.create({
    ...start('渡口 · 四步验收'),
    next: '等船',
    cards: [card('道具', '船票', '乘客持有')],
  })
  const oldBook = db.create(start('河港 · 历史意见验收'))
  const oldIssue = {
    quote: '旧稿里的钟声',
    message: '钟声应晚一拍',
    severity: '严重',
    status: '未确认',
    number: 'A-001',
  }
  oldIssue.key = require('../src/policy.mjs').keyOf(oldIssue)
  db.save(
    {
      draft: {
        n: 1,
        title: '钟楼',
        body: '钟声响了。',
        stage: '待审核',
        destination: 'final',
        audit: 'ai',
        notes: [],
        report: '复核完成',
        history: [],
        tickets: [oldIssue],
        summary: '钟响',
        next: '',
        changes: [],
        noChanges: true,
        goal: '',
        remark: '',
        stale: false,
      },
    },
    db.meta().revision,
  )
  db.close()
  prefs(path.join(base, 'connections.json'), {}).save(
    b.id,
    Object.fromEntries(
      ['write', 'review', 'plan'].map((model) => [
        model,
        { type: 'chat', model, url: 'http://127.0.0.1:' + server.address().port + '/v1' },
      ]),
    ),
  )
  await launch()
  await click('书架')
  await p.getByText('渡口 · 四步验收', { exact: true }).filter({ visible: true }).last().click()
  await click('写第一章')
  await click('起草正文')
  await p.waitForFunction(() => document.querySelector('.editor')?.value.includes('起雾'))
  assert.deepEqual(calls, ['write'])
  await click('重新撰写')
  await click('保留原稿')
  assert.match(await p.locator('.editor').inputValue(), /起雾/)
  await click('进入审核')
  await p.locator('.reviewItem').first().waitFor()
  assert.equal(await p.locator('.review .editor').getAttribute('readonly'), '')
  await click('添加作者批注')
  await p.locator('#authorText').fill('补充收票动作')
  await click('添加批注')
  await click('全部标记批注已解决')
  await click('撤销本次批量操作')
  await p.getByRole('button', { name: /审核记录/ }).click()
  await click('全部标记审核意见已解决')
  await click('撤销本次批量操作')
  await p.getByRole('button', { name: /本轮意见/ }).click()
  await click('全部加入修订')
  await click('进入修订')
  await p.waitForSelector('.revision18')
  assert.deepEqual(calls, ['write', 'write', 'review'])
  await snap('edit')
  await click('按所选意见修订 · 2')
  await btn('采用新稿').waitFor()
  assert(await btn('全部标记已解决').isDisabled())
  await snap('proposal')
  assert.match(await p.locator('.editor').inputValue(), /起雾/)
  await app.close()
  app = null
  await launch()
  await click('继续修订')
  await click('采用新稿')
  await p.locator('.fix18 input').first().uncheck()
  await click('标记所选已解决')
  assert.equal(await p.locator('.fix18').count(), 1)
  await click('撤销本次批量操作')
  await click('全部标记已解决')
  assert.equal(await p.locator('.fix18').count(), 0)
  await click('撤销本次批量操作')
  assert.equal(await p.locator('.fix18').count(), 2)
  await click('全部标记已解决')
  assert.deepEqual(calls, ['write', 'write', 'review', 'write'])
  await click('返回复审')
  await click('直接进入定稿')
  await click('全部确认接受')
  assert(await btn('确认定稿').isEnabled())
  await click('撤销本次批量操作')
  assert(await btn('确认定稿').isDisabled())
  await click('存疑')
  await click('接受全部存疑项')
  await click('AI 补查 · 最多 1 次')
  await click('全部列入待核对')
  assert.equal(await btn('全部替换并重核').count(), 0)
  await click('略过建议')
  await click('全部确认接受')
  await click('确认定稿')
  await p.waitForSelector('.hero')
  assert.deepEqual(calls, ['write', 'write', 'review', 'write', 'review', 'plan', 'plan'])
  await click('小说总览')
  await click('道具')
  await p.getByText('船夫持有船票').filter({ visible: true }).first().waitFor()
  await click('书架')
  await click('新建作品')
  await p.locator('.dialog input').fill('手写测试')
  await click('创建作品')
  await p.setViewportSize({ width: 960, height: 680 })
  await click('写第一章')
  await p.locator('.headline').fill('手写章')
  await p.locator('.editor').fill('海上起雾。')
  await click('进入审核')
  await click('进入修订')
  await p.locator('.revision18 .editor').fill('雾散了。')
  await click('查看对照')
  await snap('small')
  await click('进入定稿')
  await p.getByPlaceholder('记录已发生的事件和重要变化…').fill('雾散')
  await p.getByText('确认本章无总览更新').click()
  await click('确认定稿并续写')
  await p.waitForSelector('.writing .editor')
  assert.match(await p.locator('.sheet').innerText(), /第 2 章/)
  await click('书架')
  await p.getByText('河港 · 历史意见验收', { exact: true }).filter({ visible: true }).last().click()
  await click('继续定稿')
  assert(await btn('确认定稿').isDisabled())
  await click('返回审核')
  await p.getByRole('button', { name: /审核记录/ }).click()
  await click('全部历史意见加入修订')
  await click('进入修订')
  await p.getByText('钟声应晚一拍', { exact: true }).waitFor()
  await p.locator('.revision18 .editor').fill('过了一刻，钟声响了。')
  await click('标记已解决')
  await click('进入定稿')
  assert.equal(await p.getByPlaceholder('记录已发生的事件和重要变化…').inputValue(), '钟响')
  assert(await btn('确认定稿').isDisabled())
  assert.equal(calls.length, 7)
  assert.deepEqual(errors, [])
  console.log('UI18_PASS', calls)
}
main()
  .catch(async (e) => {
    console.log(e.message, errors, calls)
    if (p && !p.isClosed()) {
      console.log(
        (
          await p
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-550),
      )
      await snap('err').catch(() => {})
    }
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.close().catch(() => {})
    server.close()
  })
