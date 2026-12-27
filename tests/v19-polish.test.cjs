const test = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { setup } = require('./workflow-helper.cjs'),
  { Shelf } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs')

function init(t, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx19-')),
    s = new Shelf(dir)
  t.after(() => s.close())
  s.create({ ...start('林港'), next: '登塔', cards: [card('道具', 'LED手电', '电量充足，含AB标记')] })
  return { ...setup(s, fn), s }
}

test('浏览审核、修订、撰写或章节目录不会篡改已进入定稿的草稿状态', async (t) => {
  const { e, s } = init(t, () => assert.fail('浏览不得调用模型'))
  e.S.config = {}
  await e.resume(false)
  e.patchDraft({ title: '灯塔', body: '海风吹过塔顶。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '登上塔顶', noChanges: true }, false)
  await e.flush()
  assert.equal(e.S.b.draft.destination, 'final')
  assert.equal(e.S.b.draft.stage, '待定稿')

  await e.go('review')
  assert.equal(e.S.page, 'review')
  assert.equal(e.S.b.draft.destination, 'final')
  assert.equal(e.S.b.draft.stage, '待定稿')

  await e.go('revise')
  assert.equal(e.S.page, 'revise')
  assert.equal(e.S.b.draft.destination, 'final')
  assert.equal(e.S.b.draft.stage, '待定稿')

  await e.go('write')
  assert.equal(e.S.b.draft.destination, 'final')

  await e.go('final')
  assert.equal(e.finishBlock(e.S.b.draft), '')
  await e.finish(false)
  assert.equal(s.read().latest, 1)
})

test('撰写页改字保留手填摘要与下章思路，但标记为需重新核对并阻断直接定稿', async (t) => {
  const { e, s } = init(t, () => assert.fail('不得调用模型'))
  e.S.config = {}
  await e.resume(false)
  e.patchDraft({ title: '旧港', body: '雾里有一盏灯。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '雾中见灯', next: '靠近渡船', noChanges: true }, false)
  await e.flush()

  await e.go('write')
  e.patchDraft({ body: '雾里有一盏很亮的灯。' })
  await e.flush()

  const d = s.read().draft
  assert.equal(d.summary, '雾中见灯')
  assert.equal(d.next, '靠近渡船')
  assert.equal(d.stale, true)
  assert.equal(d.noChanges, false)
  assert.throws(() => s.finish(1, s.meta().revision, false))
})

test('短词与长词搜索均不区分英文字母大小写', async (t) => {
  const { s } = init(t)
  const shortLower = s.search('ab')
  const shortUpper = s.search('AB')
  assert.equal(shortLower.length, 1)
  assert.equal(shortUpper.length, 1)
  const longLower = s.search('led')
  const longUpper = s.search('LED')
  assert.equal(longLower.length, 1)
  assert.equal(longUpper.length, 1)
})

test('回滚清理未来章节的 auditTrail 并同步刷新 handoff 与 ledgerSeal', async (t) => {
  const { e, s } = init(t, () => assert.fail('不得联网'))
  e.S.config = {}
  await e.resume(false)
  e.patchDraft({ title: '第一章', body: '出发。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '出发', noChanges: true }, false)
  await e.finish(false)
  const snap1 = s.read().versions[0].id

  await e.resume(false)
  e.patchDraft({ title: '第二章', body: '抵达。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '抵达', noChanges: true }, false)
  await e.finish(false)
  assert.equal(s.read().latest, 2)
  assert.ok(s.read().auditTrail[2])

  const after = s.rollback(snap1)
  assert.equal(after.latest, 1)
  assert.equal(after.auditTrail[2], undefined)
  assert.equal(after.handoff.n, 2)
  assert.equal(s.verify().latest, 1)
})

test('通用写作规则配置对任意作品生效（对话占比、标题意象、英文白名单与选材预算）', async (t) => {
  const { model } = init(t)
  const b = {
    ...start('通用规则书'),
    limits: {
      min: 0,
      max: 0,
      ban: '',
      dialogueMin: 20,
      dialogueMax: 30,
      singleTitle: true,
      checkEnglish: true,
      englishWhitelist: 'LED',
      contextBudget: 5000,
    },
    draft: {
      n: 1,
      title: '风与雪',
      body: '走廊只有LED灯亮着，墙上写着ABC三个字母，四周安静极了，没有人说一句话。',
    },
  }
  const res = model.localReview(b)
  assert(res.problems.some((x) => x.message.includes('对话约')))
  assert(res.problems.some((x) => x.message.includes('单一意象')))
  assert(res.problems.some((x) => x.message.includes('ABC')))
  assert(!res.problems.some((x) => x.message.includes('LED')))
})

test('排版偏好同步与章节阅读独立进入 chapters 页面', async (t) => {
  const { e, s } = init(t, () => assert.fail('不得联网'))
  e.S.config = {}
  e.setTypography({ fontSize: 22, lineHeight: 2.35, wide: true })
  assert.equal(e.S.fontSize, 22)
  assert.equal(e.S.lineHeight, 2.35)
  assert.equal(e.S.wide, true)

  await e.resume(false)
  e.patchDraft({ title: '一章', body: '正文内容。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '摘要', noChanges: true }, false)
  await e.finish(false)

  await e.read(1)
  assert.equal(e.S.page, 'chapters')
  assert.equal(e.S.reading.n, 1)
})

test('章纲规划与撰写起草自动注入硬性字数配额及其他已启用写作规则', async (t) => {
  const { e } = init(t, () => assert.fail('不得调用模型'))
  e.S.config = {}
  e.edit({
    limits: {
      min: 3800,
      max: 4300,
      ban: '仿佛,宛如',
      dialogueMin: 20,
      dialogueMax: 30,
      singleTitle: true,
      checkEnglish: true,
      englishWhitelist: 'LED',
      contextBudget: 11000,
      strictWordCount: false,
    },
  })
  await e.resume(false)
  const goalPrompt = await e.makePrompt('goal', '拟定章纲')
  assert.match(goalPrompt, /【本章篇幅规划约束】/)
  assert.match(goalPrompt, /3800–4300/)
  assert.match(goalPrompt, /4050/)

  const writePrompt = await e.makePrompt('write', '')
  assert.match(writePrompt, /【本章硬性写作约束】/)
  assert.match(writePrompt, /3800–4300/)
  assert.match(writePrompt, /20%–30%/)
  assert.match(writePrompt, /仿佛、宛如/)
  assert.match(writePrompt, /单一核心意象/)
  assert.match(writePrompt, /LED/)
})

test('修订超字数正文时解除“保留无关段落”矛盾指令，并支持专项控字候选稿', async (t) => {
  let lastPrompt = ''
  const { e } = init(t, (a) => {
    if (a.role === 'review') return JSON.stringify({ report: '审核完成', issues: [] })
    lastPrompt = a.prompt
    return '第1章 灯塔\n\n精简后的合规正文内容。'
  })
  e.edit({ limits: { min: 10, max: 20, ban: '' } })
  await e.resume(false)
  e.patchDraft({ title: '灯塔', body: '这是一段非常冗长而且远远超过上限字数限制的测试正文内容用于验证修订协议。' })
  await e.enterReview()
  const localIssue = e.reviewItems(e.S.b).find((x) => x.message.includes('超出本书目标'))
  assert.ok(localIssue)
  e.patchDraft({ accepted: [localIssue.key] }, false)
  await e.enterRevision()

  await e.propose('revise', [localIssue.key])
  assert.ok(!lastPrompt.includes('保留无关段落'))
  assert.match(lastPrompt, /字数红线（篇幅优先）/)
  assert.match(lastPrompt, /超出上限/)
  assert.ok(e.S.b.draft.proposal)

  await e.chooseProposal(false)
  await e.proposeWordCount()
  assert.match(lastPrompt, /【专项字数精简】/)
  assert.ok(e.S.b.draft.proposal)
  await e.chooseProposal(true)
  assert.equal(e.S.b.draft.body, '精简后的合规正文内容。')
})

test('开启 strictWordCount 时前后双层拦截字数不达标的定稿，达标后放行', async (t) => {
  const { e, s } = init(t, () => assert.fail('不得联网'))
  e.S.config = {}
  e.edit({ limits: { min: 15, max: 30, ban: '', strictWordCount: true } })
  await e.resume(false)
  e.patchDraft({ title: '短章', body: '太短了。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '短章摘要', noChanges: true }, false)
  await e.flush()
  assert.match(e.finishBlock(e.S.b.draft), /字数严格校验/)
  assert.throws(() => s.finish(1, s.meta().revision, false), /字数严格校验/)

  await e.enterRevision()
  e.patchDraft({ body: '现在把这一章的内容补充到符合十五字以上三十字以下的范围。' })
  await e.enterFinal()
  e.patchDraft({ noChanges: true }, false)
  e.revalidate()
  await e.flush()
  assert.equal(e.finishBlock(e.S.b.draft), '')
  await e.finish(false)
  assert.equal(s.read().latest, 1)
})
