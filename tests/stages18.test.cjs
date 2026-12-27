const test = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const { setup } = require('./workflow-helper.cjs'),
  { Shelf } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs')
const ok = '{"report":"审核完成","issues":[]}',
  issue = '{"report":"道具有误","issues":[{"severity":"严重","quote":"灯亮了。","message":"灯应熄灭"}]}'
const report =
  '{"summary":"船夫收票","changes":[{"group":"道具","title":"船票","text":"归船夫","quote":"船夫收票。"}],"next":"登船"}'
const original = '第1章 河岸\n\n船夫收票。灯亮了。'
function init(t, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mx18-')),
    s = new Shelf(dir)
  t.after(() => s.close())
  s.create({ ...start('雾里'), next: '到达渡口', cards: [card('道具', '船票', '归客人')] })
  return { ...setup(s, fn), s }
}
test('起草只写一次，审核没有待改项时直接定稿，往返不重复提取，确认后才更新台账', async (t) => {
  const { e, s, calls } = init(t, (a) => (a.role === 'write' ? original : a.role === 'review' ? ok : report))
  await e.resume()
  assert.deepEqual(
    calls.map((c) => c.role),
    ['write'],
  )
  await e.go('final')
  assert.equal(e.draftPage(e.S.b.draft), 'write')
  await e.go('write')
  await e.enterReview()
  await e.enterReview()
  assert.equal(calls.length, 2)
  assert.equal(e.S.page, 'review')
  assert.equal(e.reviewBlock(e.S.b.draft), '')
  await e.enterFinal()
  assert.equal(e.S.page, 'final')
  await e.go('review')
  await e.enterFinal()
  assert.deepEqual(
    calls.map((c) => c.role),
    ['write', 'review', 'plan'],
  )
  assert.equal(s.read().cards[0].text, '归客人')
  assert.throws(() => s.finish(1, s.meta().revision, false))
  e.decideChanges([s.read().cards[0].id], '接受')
  await e.finish(false)
  assert.equal(s.read().cards[0].text, '归船夫')
  assert.equal(s.read().latest, 1)
})
test('等待审核的同时批注，切换页面不丢意见，采纳及进入修订均不启动生成', async (t) => {
  const { e, s, calls } = init(t, (a) => {
    if (a.role === 'review') {
      e.patchDraft({ authorInput: { text: '补充声音' } }, false)
      e.saveAuthor()
      return issue
    }
    return original
  })
  await e.resume()
  await e.enterReview()
  assert.equal(s.read().draft.authorNotes.length, 1)
  e.patchDraft({ accepted: e.reviewItems(e.S.b).map((x) => x.key) }, false)
  await e.enterFinal()
  assert.equal(e.S.page, 'review')
  await e.enterRevision()
  assert.equal(e.workItems().length, 2)
  assert.equal(calls.length, 2)
  e.patchDraft({ body: '船夫收票。灯灭了。钟响了。' })
  assert.equal(e.workItems().length, 2)
  for (const x of e.workItems()) e.settleItem(x)
  await e.flush()
  const r = setup(s, () => report)
  await r.e.resume()
  assert.equal(r.e.S.page, 'revise')
  assert.equal(r.calls.length, 0)
  await r.e.enterFinal()
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0].role, 'plan')
  assert(r.calls[0].prompt.includes('钟响了。'))
  assert(!r.calls[0].prompt.includes('灯亮了。'))
})
test('审核中断不算通过，跨重启只重试审核，提取失败也只重试提取', async (t) => {
  const { e, s } = init(t, (a) => {
    if (a.role === 'write') return original
    throw Error('离线')
  })
  await e.resume()
  await assert.rejects(e.enterReview(), /离线/)
  assert(e.reviewBlock(e.S.b.draft))
  const r = setup(s, (a) => {
    if (a.role === 'review') return ok
    throw Error('断网')
  })
  await r.e.resume()
  assert.equal(r.e.S.page, 'review')
  await r.e.retryStep()
  assert.deepEqual(
    r.calls.map((x) => x.role),
    ['review'],
  )
  await assert.rejects(r.e.enterFinal(), /断网/)
  assert.throws(() => s.finish(1, s.meta().revision, false))
  const q = setup(s, () => report)
  await q.e.resume()
  assert.equal(q.e.S.page, 'final')
  assert.equal(q.calls.length, 0)
  await q.e.retryStep()
  assert.deepEqual(
    q.calls.map((x) => x.role),
    ['plan'],
  )
  assert.equal(s.read().draft.summary, '船夫收票')
})
test('修订结果中断后重试仍是候选，采用新稿保留意见，未处理不能定稿', async (t) => {
  const { e, s } = init(t, (a) => {
    if (a.action === '修订正文') throw Error('中断')
    return a.role === 'review' ? issue : original
  })
  await e.resume()
  await e.enterReview()
  e.patchDraft({ accepted: e.reviewItems(e.S.b).map((x) => x.key) }, false)
  await e.enterRevision()
  await assert.rejects(
    e.propose(
      'revise',
      e.workItems().map((x) => x.key),
    ),
    /中断/,
  )
  const r = setup(s, () => original.replace('亮', '灭'))
  await r.e.resume()
  assert.equal(r.e.S.page, 'revise')
  await r.e.retryStep()
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0].role, 'write')
  assert.match(s.read().draft.body, /亮/)
  assert.match(s.read().draft.proposal.body, /灭/)
  await r.e.chooseProposal(true)
  assert.match(s.read().draft.body, /灭/)
  assert.equal(r.e.workItems().length, 1)
  await r.e.enterFinal()
  assert.equal(r.e.S.page, 'revise')
  r.e.settleItem(r.e.workItems()[0])
  assert.equal(r.e.reviewBlock(r.e.S.b.draft), '')
})
test('重新撰写后可保留原稿或采用并恢复原版本', async (t) => {
  let n = 0
  const { e, s } = init(t, () => (n++ ? original.replace('亮', '灭') : original))
  await e.resume()
  await e.startWriting()
  await e.chooseProposal(false)
  assert.match(s.read().draft.body, /亮/)
  await e.startWriting()
  await e.chooseProposal(true)
  assert.match(s.read().draft.body, /灭/)
  const old = e.S.b.draft.versions.find((v) => v.content.body?.includes('亮') && !v.content.proposal)
  await e.restoreVersion(old)
  assert.match(s.read().draft.body, /亮/)
  assert.equal(n, 3)
})
test('手动审核和修订无需模型，定稿后回到修订改字会保留旧摘要但标为过期并阻止直接定稿', async (t) => {
  const { e, s } = init(t, () => assert.fail('不得联网'))
  e.S.config = {}
  await e.resume(false)
  e.patchDraft({ title: '灯', body: '船夫收票。' })
  await e.enterReview()
  await e.enterFinal()
  e.patchDraft({ summary: '船夫收票', noChanges: true }, false)
  await e.flush()
  assert.equal(e.finishBlock(e.S.b.draft), '')
  await e.enterRevision()
  e.patchDraft({ body: '船夫离开。' })
  await e.flush()
  assert.equal(s.read().draft.summary, '船夫收票')
  assert.equal(s.read().draft.stale, true)
  assert.throws(() => s.finish(1, s.meta().revision, false))
  await e.enterFinal()
  assert(e.finishBlock(e.S.b.draft))
  e.patchDraft({ summary: '离开', noChanges: true }, false)
  e.revalidate()
  await e.finish(true)
  assert.equal(s.read().latest, 1)
  assert.equal(s.read().draft.n, 2)
})
test('旧版待提取任务迁移只定位到定稿页，点击继续只提取一次', async (t) => {
  const { e, s } = init(t, () => assert.fail())
  await e.resume(false)
  e.patchDraft({ title: '灯', body: '船夫收票。', pendingStep: 'changes' }, false)
  await e.flush()
  const r = setup(s, () => report)
  await r.e.resume()
  assert.equal(r.e.S.page, 'final')
  assert.equal(r.calls.length, 0)
  await r.e.retryStep()
  assert.deepEqual(
    r.calls.map((a) => a.role),
    ['plan'],
  )
  assert.equal(s.read().draft.stage, '待定稿')
})
