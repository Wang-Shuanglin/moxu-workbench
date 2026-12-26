// Independent UI acceptance. No project imports or direct access to the book, renderer state or workflow.
const { _electron } = require('playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs')
let app, p
const errors = []
const book = '晨雾独立验收 ' + Date.now()
const button = (name) => p.getByRole('button', { name, exact: true }).first()
const click = async (name) => button(name).click()
const summary = () => p.getByPlaceholder('记录已发生的事件和重要变化…')
const screen = async (name) => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.invalidate())
  await p.waitForTimeout(2500)
  const image = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, { stayHidden: true }))
      .toPNG()
      .toString('base64'),
  )
  fs.writeFileSync('qa/author-' + name + '.png', Buffer.from(image, 'base64'))
}
async function launch() {
  const env = { ...process.env, MOXU_TEST: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ executablePath: require('electron'), args:[path.resolve('.')], env, timeout: 25000 })
  p = await app.firstWindow({ timeout: 15000 })
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(15000)
  await p.waitForSelector('.rail')
}
async function close() {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => {})
  await app.close().catch(() => {})
}
async function test() {
  await launch()
  try {
    await click('书架')
    await click('新建作品')
    await p.locator('.dialog input').fill(book)
    await click('创建作品')
    await click('定稿')
    await p.getByText(/还没有章节/).waitFor()
    await click('写第一章')
    await p.locator('.headline').fill('启航')
    await p.locator('.editor').fill('太阳还未升起，江边已有了脚步声。')
    await p.getByPlaceholder('本章需要发生什么？').fill('小岑来到渡口。')
    await p.getByText('本地已保存', { exact: false }).first().waitFor()
    assert.equal(await p.getByText('章节目录').count(), 0)
    assert.equal(await button('确认定稿').count(), 0)
    for (const t of ['任务', '进度', '资料', '记录']) assert(await button(t).isVisible())
    await screen('write')
    await click('直接定稿')
    await summary().fill('黎明前，小岑到达江边。')
    assert(await button('确认定稿').isDisabled())
    await p.getByText('确认本章无总览变化').click()
    await p.locator('.finalChecks textarea').last().fill('寻找船夫。')
    assert.equal(await button('独立审稿').count(), 0)
    assert.equal(await p.locator('.editor').evaluate((e) => e.readOnly), true)
    await p.keyboard.press('Control+s')
    await p.getByText('已保存', { exact: true }).waitFor()
    await close()
    await launch()
    await click('继续定稿')
    await summary().waitFor()
    assert.equal(await summary().inputValue(), '黎明前，小岑到达江边。')
    assert(await button('确认定稿').isEnabled())
    await click('确认定稿并续写')
    await p.locator('.writing .editor').waitFor()
    assert.equal(await p.getByPlaceholder('本章需要发生什么？').inputValue(), '寻找船夫。')
    console.log('PASS direct, restart, confirm and continue')
    await p.locator('.headline').fill('一盏灯')
    await p.locator('.editor').fill('河上有灯。小岑站在渡口，抬起了手。')
    await click('进入审核')
    await p.getByText('审核意见', { exact: true }).first().waitFor()
    assert.equal(await p.getByText('章节目录').count(), 0)
    assert.equal(await button('确认定稿').count(), 0)
    await click('手动交接')
    await p.getByPlaceholder('粘贴外部 AI 结果（可选）').fill(
      JSON.stringify({
        report: '渡口描写可以更具体。',
        issues: [{ severity: '建议', quote: '河上有灯。', message: '交代灯的位置。' }],
      }),
    )
    await click('应用返回结果')
    await p
      .locator('.reviewItem')
      .getByText(/交代灯的位置/)
      .first()
      .waitFor()
    await click('定位原文')
    assert.equal(
      await p.locator('.editor').evaluate((e) => e.value.substring(e.selectionStart, e.selectionEnd)),
      '河上有灯。',
    )
    await click('采纳')
    assert(await button('前往定稿').isDisabled())
    await click('定稿')
    assert(await button('确认定稿').isDisabled())
    await click('处理意见')
    await click('清空选择')
    await screen('review')
    await click('前往定稿')
    await summary().fill('小岑看到灯火，举手示意。')
    await p.getByText('确认本章无总览变化').click()
    await screen('final')
    await click('未定稿')
    assert.equal(await p.locator('.chapters>button').count(), 1)
    await click('已定稿')
    await p.locator('.chapters>button').first().click()
    await p.locator('.sealedView').waitFor()
    assert.equal(await button('确认定稿').count(), 0)
    assert.equal(await p.locator('.editor').inputValue(), '太阳还未升起，江边已有了脚步声。')
    await click('回到当前稿')
    assert.equal(await summary().inputValue(), '小岑看到灯火，举手示意。')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(960, 680))
    await p.waitForTimeout(1200)
    for (const name of ['确认定稿', '确认定稿并续写', '继续审核', '返回撰写']) {
      const visible = await button(name).evaluate((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.y > 0 && r.bottom <= innerHeight
      })
      assert(visible, name)
    }
    await screen('compact')
    await click('返回撰写')
    await p.locator('.editor').fill('河心有一盏灯。小岑站在渡口，抬起了手。')
    await click('进入审核')
    await p
      .getByText(/旧报告已过期/)
      .first()
      .waitFor()
    await click('前往定稿')
    assert(await button('确认定稿').isDisabled())
    await p.getByText('确认本章无总览变化').click()
    await click('我已重新核对正文与总览')
    await click('确认定稿')
    await p
      .getByText(/2 章已定稿/)
      .first()
      .waitFor()
    await click('定稿')
    await p.locator('.sealedView').waitFor()
    assert.equal(await p.locator('.chapters>button').count(), 2)
    assert.equal(await p.locator('.editor').inputValue(), '河心有一盏灯。小岑站在渡口，抬起了手。')
    assert.deepEqual(errors, [])
    console.log(
      'AUTHOR_UI_PASS review, adoption, blockers, filter, reading, small screen, edit invalidation, seal',
    )
  } catch (e) {
    console.log(
      'AUTHOR_UI_FAIL',
      String(e).slice(0, 430),
      errors,
      (await p.locator('body').innerText()).slice(-510),
    )
    await screen('failure')
    throw e
  } finally {
    await close()
  }
}
test().catch(() => (process.exitCode = 1))
