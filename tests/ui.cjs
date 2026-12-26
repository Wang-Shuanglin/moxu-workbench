const { _electron } = require('playwright-core'),
  path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const { Shelf } = require('../desktop/store.cjs')
const db = new Shelf(path.resolve('qa/session/books'))
const b = db.create(require('../desktop/demo.cjs').demo())
db.close()
async function test() {
  let app
  const http = require('node:http')
  const seen = []
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (x) => (raw += x))
    req.on('end', () => {
      const payload = JSON.parse(raw),
        q = payload.messages[1].content
      const answer = q.startsWith('提取')
        ? JSON.stringify({
            summary: '角色启程',
            next: '到达城门',
            changes: [{ title: '地图', group: '道具', text: '持有地图' }],
          })
        : q.startsWith('独立审核')
          ? JSON.stringify({
              report: '审稿完成',
              issues: seen.includes('review') ? [] : [{ quote: '路', message: '交代位置' }],
            })
          : q.startsWith('作为总览')
            ? '前往集市'
            : q.startsWith('根据审稿')
              ? '第2章 长街\n\n他走在路上，背后是小镇。'
              : '第2章 长街\n\n他走在路上。'
      seen.push(payload.model)
      res.end(JSON.stringify({ choices: [{ message: { content: answer } }] }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const launch = async () => {
    const env = { ...process.env, MOXU_TEST: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch({ executablePath: require('electron'), args:[path.resolve('.')], env, timeout: 22000 })
    const page = await app.firstWindow({ timeout: 16000 })
    page.on('pageerror', (e) => console.error('pageerror', e))
    page.on('console', (m) => {
      if (m.type() === 'error') console.error('console', m.text())
    })
    page.setDefaultTimeout(15000)
    await page.waitForSelector('.rail')
    await page.evaluate((id) => {
      localStorage.last = id
      localStorage.removeItem('moxuFollow')
    }, b.id)
    await page.reload()
    await page.waitForSelector('.hero')
    return page
  }
  try {
    let page = await launch()
    const click = async (name) => page.getByRole('button', { name, exact: true }).first().click()
    const shot = async (name) => {
      await page.waitForTimeout(1150)
      const image = await app.evaluate(async ({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows()[0]
        const snap = await Promise.race([
          w.webContents.capturePage(undefined, { stayHidden: true }),
          new Promise((resolve) => setTimeout(() => resolve(null), 4000)),
        ])
        return snap?.toPNG().toString('base64')
      })
      if (image) fs.writeFileSync('qa/' + name + '.png', Buffer.from(image, 'base64'))
      console.log('CHECKPOINT', name, !!image)
    }
    const out = fs.mkdtempSync(path.resolve('qa/export-test-'))
    const saveToTestFolder = async () =>
      app.evaluate(({ dialog }, folder) => {
        dialog.showSaveDialog = async (_, opts) => ({ filePath: folder + '/' + opts.defaultPath })
      }, out)
    await saveToTestFolder()
    await shot('home')
    await click('导出正文')
    await page.getByText('已定稿 · 共 2 章').waitFor()
    await page.getByRole('button', { name: /Word/ }).click()
    await click('选择保存位置')
    await page.getByText(/已导出 2 章/).waitFor()
    const files = fs.readdirSync(out)
    assert.equal(files.length, 1)
    assert(files[0].endsWith('已定稿.docx'))
    console.log('FORMAL_EXPORT_OK')
    await page.setViewportSize({ width: 960, height: 680 })
    await page.locator('button[title="切换主题"]').click()
    await shot('narrow')
    await page.locator('button[title="切换主题"]').click()
    await page.setViewportSize({ width: 1340, height: 850 })
    await click('小说总览')
    await click('道具')
    await shot('overview')
    await click('作品首页')
    await click('续写')
    await page.waitForSelector('.editor')
    await page.locator('.headline').fill('模拟章节')
    await page.locator('.editor').fill('这里只是独立副本的测试。')
    await page.locator('.assistant').getByText('资料', { exact: true }).click()
    await page.getByPlaceholder('查找资料名称或摘要').fill('黄铜钥匙')
    await page.locator('.pick input[aria-label="黄铜钥匙"]').uncheck()
    await page.locator('.assistant').getByText('任务', { exact: true }).click()
    await click('预览或手动交接任务')
    assert(!(await page.locator('.dialog textarea').first().inputValue()).includes('道具 · 黄铜钥匙'))
    await page.keyboard.press('Escape')
    await shot('writing')
    await click('导出本章')
    await shot('export')
    await click('选择保存位置')
    await page.getByText(/已导出 1 章/).waitFor()
    const filename = fs.readdirSync(out).find((s) => s.endsWith('未定稿.txt'))
    assert(fs.readFileSync(path.join(out, filename), 'utf8').includes('这里只是独立副本的测试。'))
    console.log('DRAFT_EXPORT_OK')
    assert.equal(await page.locator('.chapters').count(), 0)
    await click('进入审核')
    assert.equal(await page.locator('.finalChecks').count(), 0)
    assert.equal(await page.locator('.chapters').count(), 0)
    await page.locator('.review .editor').waitFor()
    await click('手动交接')
    const resultBox = page.getByPlaceholder('粘贴外部 AI 结果（可选）')
    await resultBox.fill(JSON.stringify({ report: '无效', issues: [{}] }))
    await click('应用返回结果')
    await page.getByText(/审稿格式异常/).waitFor()
    await resultBox.fill(
      JSON.stringify({
        report: '模拟审稿',
        issues: [{ severity: '严重', message: '第一条待核对' }, { message: '第二条待核对' }],
      }),
    )
    await click('应用返回结果')
    await page.getByText(/仍有 1 条严重意见/).waitFor()
    await page.locator('.reviewItem').filter({ hasText: '第一条待核对' }).getByText('忽略').click()
    await page.locator('.reviewItem').filter({ hasText: '第一条待核对' }).waitFor({ state: 'detached' })
    await page.locator('.reviewItem').filter({ hasText: '第二条待核对' }).waitFor()
    await page.locator('.reviewItem').filter({ hasText: '第二条待核对' }).getByText('采纳').click()
    await page.getByText('已采纳 1 / 1').waitFor()
    await click('撤销采纳')
    await click('采纳全部')
    assert.equal(await page.locator('.reviewItem.chosen').count(), 1)
    await click('清空选择')
    await shot('review')
    await click('前往定稿')
    await page.locator('.finalChecks').waitFor()
    assert.equal(await page.locator('.chapterShelf .chapters button').count(), 3)
    await page.getByLabel('搜索章节').fill('第2章')
    await page.locator('.chapters button').click()
    await page.locator('.sealedView').waitFor()
    assert.equal(await page.locator('.finalChecks').count(), 0)
    await click('回到当前稿')
    await page.locator('.finalChecks').waitFor()
    assert.equal(await page.locator('.editor').inputValue(), '这里只是独立副本的测试。')
    await page.getByPlaceholder('记录已发生的事件和重要变化…').fill('测试摘要')
    await page.getByText('确认本章无总览变化').click()
    await shot('final')
    await click('确认定稿')
    await page.waitForSelector('.hero')
    assert((await page.locator('.hero').textContent()).includes('3 章已定稿'))
    await click('AI 与同步')
    await shot('settings')
    await click('历史与备份')
    await shot('history')
    await click('作品首页')
    await page.evaluate(() => window.mx.run('quit')).catch(() => {})
    await app.close().catch(() => {})
    page = await launch()
    await click('续写')
    await page.waitForSelector('.editor')
    assert((await page.locator('.sheet').textContent()).includes('4 章'))
    await click('书架')
    await click('新建作品')
    await page.locator('.dialog input').fill('测试新作品')
    await click('创建作品')
    await click('写第一章')
    await page.locator('.headline').fill('启程')
    await page.locator('.editor').fill('测试空白作品。')
    await click('直接定稿')
    assert(await page.getByRole('button', { name: '确认定稿', exact: true }).isDisabled())
    await page.getByPlaceholder('记录已发生的事件和重要变化…').fill('开始')
    await page.getByText('确认本章无总览变化').click()
    await shot('direct')
    await click('确认定稿并续写')
    await page.waitForSelector('.writing .editor')
    assert((await page.locator('.sheet').textContent()).includes('2 章'))
    await shot('new')
    await click('AI 与同步')
    for (const [i, model] of ['plan', 'write', 'review'].entries()) {
      const box = page.locator('.connections section').nth(i)
      await box.locator('select').selectOption('chat')
      await box
        .locator('input')
        .nth(0)
        .fill('http://127.0.0.1:' + server.address().port + '/v1')
      await box.locator('input').nth(1).fill(model)
    }
    await click('保存连接设置')
    await page.getByText('已保存本书连接设置').waitFor()
    await click('撰写')
    await click('起草、审核并修订')
    await page.waitForSelector('.reviewSide', { timeout: 14000 })
    await page.locator('.busy').waitFor({ state: 'detached' })
    assert.deepStrictEqual(seen, ['plan', 'write', 'review', 'write', 'review', 'plan'])
    await click('前往定稿')
    assert.equal(await page.getByPlaceholder('记录已发生的事件和重要变化…').inputValue(), '角色启程')
    assert(await page.getByRole('button', { name: '确认定稿', exact: true }).isDisabled())
    await click('接受')
    await click('确认定稿')
    await page.waitForSelector('.hero')
    await click('小说总览')
    await click('道具')
    await page.getByText('持有地图').filter({ visible: true }).waitFor()
    console.log('PIPELINE_PASS', seen)
    await click('讨论构思')
    await page.locator('.dialog textarea').fill('完善下一章目标')
    await click('发送')
    await click('追加到第 3 章目标')
    const goal = await page.locator('.dialog textarea').inputValue()
    assert(goal.includes('到达城门') && goal.includes('前往集市'))
    await click('保存')
    await click('撰写')
    await click('预览或手动交接任务')
    const third = await page.locator('.dialog textarea').first().inputValue()
    for (const fact of ['前往集市', '到达城门', '角色启程', '持有地图', '背后是小镇'])
      assert(third.includes(fact), fact)
    await page.keyboard.press('Escape')
    await click('AI 与同步')
    await page.getByLabel('按章节查看用量').selectOption('2')
    await page.getByText(/6 次请求/).waitFor()
    console.log('GOAL_USAGE_PASS')
    await click('撰写')
    await page.locator('.headline').fill('街灯')
    await page.locator('.editor').fill('第三章原文。')
    const before = seen.length
    await click('进入审核')
    await click('独立审稿')
    await page.waitForSelector('.reviewSide')
    await page.locator('.busy').waitFor({ state: 'detached' })
    assert.deepEqual(seen.slice(before), ['review'])
    assert.equal(await page.locator('.review .editor').inputValue(), '第三章原文。')
    assert((await page.locator('.sheet').innerText()).includes('AI 已审'))
    console.log('UI_PASS')
  } catch (e) {
    if (app)
      for (const p of app.windows()) {
        console.log(
          (
            await p
              .locator('body')
              .innerText({ timeout: 1500 })
              .catch(() => '')
          ).slice(-420),
        )
        await p.screenshot({ path: 'qa/error.png', timeout: 2500 }).catch(() => {})
      }
    throw e
  } finally {
    server.close()
    if (app) await app.close().catch(() => {})
  }
}
test().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
