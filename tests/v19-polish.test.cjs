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
