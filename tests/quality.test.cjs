const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { Shelf, unpack } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs')
const { setup } = require('./workflow-helper.cjs')
const rules = require('../src/policy.mjs')
const body = '江面起雾了。船停在岸边。',
  full = '第1章 晨雾\n\n' + body
const updated = '第1章 晨雾\n\n船已经离开渡口。'
const ok = JSON.stringify({ report: '核对完毕', issues: [], checked: ['人物'] })
const issue = { severity: '严重', message: '船还没有到达', quote: '船停在岸边。' }
const bad = JSON.stringify({ report: '有矛盾', issues: [issue] })
const facts = JSON.stringify({
  summary: '船在岸边',
  changes: [
    { group: '情节', title: '渡口', text: '今晨船停在岸边。', quote: '船停在岸边。' },
    { group: '人物', title: '船夫', text: '在岸上', quote: '船停在岸边。' },
  ],
  next: '看灯塔',
})
function init(t, reply = () => ok) {
  const s = new Shelf(fs.mkdtempSync(path.join(os.tmpdir(), 'mx16-')))
  t.after(() => s.close())
  const b = start('江雾')
  b.next = '寻找船夫'
  b.cards = [card('情节', '渡口', '有船。'), card('人物', '船夫', '在船上。')]
  s.create(b)
  const obj = setup(s, reply)
  return { ...obj, s }
}
async function write(e) {
  await e.resume(false)
  e.patchDraft({ title: '晨雾', body })
}
test('相同全文修订不丢手填成果，有变化保留旧值并阻止直接入库', async (t) => {
  let draft = full
  const { e, s } = init(t, () => draft)
  await write(e)
  e.parseResult('changes', facts)
  e.parseResult('review', ok)
  const original = structuredClone(e.S.b.draft)
  await e.task('revise')
  for (const k of ['title', 'body', 'changes', 'summary', 'next', 'notes', 'report', 'stage', 'textVersion'])
    assert.deepEqual(s.read().draft[k], original[k])
  draft = updated
  await e.task('revise')
  const d = s.read().draft
  assert(d.stale)
  assert.equal(d.next, original.next)
  assert.equal(d.changes[0].text, original.changes[0].text)
  assert.throws(() => s.finish(1, s.meta().revision, false))
  const v = e.S.b.draft.versions.findLast((x) => x.content.body === body && x.content.report)
  await e.restoreVersion(v)
  for (const k of ['title', 'body', 'changes', 'summary', 'next', 'notes', 'report', 'stage', 'textVersion'])
    assert.deepEqual(s.read().draft[k], original[k])
  assert.equal(s.read().draft.runs.length, 2)
  assert(s.read().draft.versions.some((x) => x.content.body.includes('离开渡口')))
})
test('总览断开时手改后零意见也不能自动把旧事实标为有效', async (t) => {
  const { e, s } = init(t)
  await write(e)
  e.parseResult('changes', facts)
  e.patchDraft({ body: '船已离开。' })
  e.S.config.plan.type = 'off'
  await e.pipeline()
  const d = s.read().draft
  assert(d.stale)
  assert.notEqual(d.factsVersion, d.textVersion)
  assert.throws(() => s.finish(1, s.meta().revision, false))
})
test('严重意见在编辑器和 SQLite 双重拦截，作者可忽略或手动解决；恢复仍会拦截', async (t) => {
  const { e, s } = init(t)
  await write(e)
  e.parseResult('review', bad)
  e.patchDraft({ summary: '船到渡口', noChanges: true }, false)
  await e.flush()
  const ticket = rules.outstanding(e.S.b.draft)[0]
  assert.match(e.finishBlock(e.S.b.draft), /严重/)
  assert.throws(() => s.finish(1, s.meta().revision, false), /严重/)
  e.setDecision(ticket.key, '作者忽略')
  assert(!e.finishBlock(e.S.b.draft))
  e.setDecision(ticket.key, '待核对')
  assert.match(e.finishBlock(e.S.b.draft), /严重/)
  e.setDecision(ticket.key, '手动解决')
  await e.finish(false)
  assert.equal(s.meta().latest, 1)
})
test('严重问题未明确复核仍阻止定稿，明确给出依据后可解决', async (t) => {
  for (const evidence of ['', '船已经离开渡口。']) {
    const { e } = init(t, (a) =>
      a.role === 'write'
        ? updated
        : a.role === 'plan'
          ? facts
          : JSON.stringify({
              issues: [],
              report: '复审',
              recheck: [{ index: 1, status: '已解决', evidence }],
            }),
    )
    await write(e)
    e.parseResult('review', bad)
    e.patchDraft({ accepted: [e.reviewItems(e.S.b)[0].key] }, false)
    await e.reviseChosen()
    assert.equal(rules.outstanding(e.S.b.draft).length, evidence ? 0 : 1)
  }
})
test('同稿同模型复用，强制重跑及模型、参考资料和任务变更失效', async (t) => {
  const { e, calls } = init(t, (a) => (a.role === 'plan' ? facts : ok))
  await write(e)
  await e.reviewOnly()
  await e.pipeline()
  await e.pipeline()
  assert.deepEqual(
    calls.map((a) => a.role),
    ['review', 'plan'],
  )
  assert.equal(e.budget().used, 2)
  await e.reviewOnly(true)
  e.S.config.review.model = 'another'
  await e.reviewOnly()
  e.edit({ pins: [e.S.b.cards[0].id] })
  await e.reviewOnly()
  e.patchDraft({ goal: '绕过渡口' })
  await e.reviewOnly()
  assert.equal(calls.length, 6)
})
test('预算到达后不再发新请求，重开提高上限后从原位置继续', async (t) => {
  const respond = (a) => (a.role === 'plan' ? facts : a.role === 'write' ? full : ok)
  const { e, s, calls } = init(t, respond)
  e.edit({ requestLimit: 1 })
  await e.resume()
  await assert.rejects(e.enterReview(), /预算/)
  assert.equal(calls.length, 1)
  assert.equal(s.read().draft.body, body)
  const r = setup(s, respond)
  await r.e.resume()
  r.e.edit({ requestLimit: 3 })
  await r.e.retryStep()
  assert.equal(r.calls.length, 1)
  await r.e.enterFinal()
  assert.deepEqual(
    r.calls.map((x) => x.role),
    ['review', 'plan'],
  )
  assert.equal(r.e.budget().used, 3)
})
test('低风险批量操作只处理带原句且风险较低的已有情节，拒绝不写入，版本随 ZIP 保留', async (t) => {
  const { e, s } = init(t)
  await write(e)
  e.parseResult('changes', facts)
  e.submit(true)
  e.acceptLowRisk()
  const d = e.S.b.draft
  assert.equal(d.changes[0].decision, '接受')
  assert.equal(d.changes[1].decision, '待核对')
  e.decideChanges([d.changes[1].id], '存疑')
  assert.match(e.finishBlock(e.S.b.draft), /逐项/)
  e.decideChanges([d.changes[1].id], '拒绝')
  await e.finish(false)
  assert.equal(s.meta().cards[0].text, '今晨船停在岸边。')
  assert.equal(s.meta().cards[1].text, '在船上。')
  const record = s.workflow(1)
  assert(record.versions.length > 1)
  assert.equal(record.versions.at(-1).content.next, '看灯塔')
  s.create(unpack(s.export()))
  assert.deepEqual(s.workflow(1), record)
})
test('策略不改变原模型，轻微字数提醒不触发全篇重写', async (t) => {
  for (const strategy of ['save', 'balanced', 'deep']) {
    const { e, calls } = init(t, (a) => (a.role === 'plan' ? facts : ok))
    await write(e)
    e.edit({ strategy, limits: { ...e.S.b.limits, min: 50 } })
    const model = JSON.stringify(e.S.config)
    await e.pipeline()
    assert.deepEqual(
      calls.map((x) => x.role),
      ['review', 'plan'],
    )
    assert.equal(JSON.stringify(e.S.config), model)
    assert.equal(rules.rounds(e.S.b), { save: 0, balanced: 1, deep: 2 }[strategy])
  }
})
test('明确单句笔误优先局部替换，前后文锁定；复审按原意见定位', async (t) => {
  let first = true
  const { e, calls } = init(t, (a) => {
    if (a.role === 'write') return '江面起风了。'
    if (a.role === 'plan') return facts
    if (first) {
      first = false
      return JSON.stringify({
        report: '审稿',
        issues: [{ quote: '江面起雾了。', message: '笔误，请改为起风' }],
      })
    }
    return ok
  })
  await write(e)
  await e.pipeline()
  assert.equal(calls[1].action, '改写选段')
  assert.equal(e.S.b.draft.body, '江面起风了。船停在岸边。')
  assert(calls[2].prompt.includes('笔误'))
})
test('章纲与作者规划进入撰写审核，提取变化不把规划作为正文；到期、死亡、库存与倒叙提示', async (t) => {
  const { e } = init(t, (a) => JSON.stringify({ scenes: '雨中出发', avoid: '不得提前揭密' }))
  await e.resume(false)
  await e.planChapter()
  assert((await e.makePrompt('write')).includes('雨中出发'))
  assert((await e.makePrompt('review')).includes('不得提前揭密'))
  assert(!(await e.makePrompt('changes')).includes('不得提前揭密'))
  const b = e.S.b
  b.draft.body = '第2天，船夫来到渡口，取出3节电池。'
  b.cards[1].status = '死亡'
  b.chapters = [{ n: 1, summary: '第3天，夜。' }]
  b.cards.push(card('道具', '电池', '仅剩1节'), { ...card('伏笔', '夜灯', '回收'), due: 1 })
  const alerts = rules.conflicts(b)
  assert.equal(alerts.length, 4)
  b.omit = [b.cards[1].id]
  assert.equal(rules.conflicts(b).length, 3)
})
test('参考资料更新后再恢复旧稿必须重核，不能沿用已接受的变化和旧结论', async (t) => {
  const { e } = init(t)
  await write(e)
  e.parseResult('review', bad)
  e.setDecision(rules.outstanding(e.S.b.draft)[0].key, '手动解决')
  e.parseResult('changes', facts)
  e.decideChanges(
    e.S.b.draft.changes.map((x) => x.id),
    '接受',
  )
  await e.checkpointDraft()
  const v = e.S.b.draft.versions.at(-1)
  e.edit({ pins: [e.S.b.cards[1].id] })
  await e.restoreVersion(v)
  const d = e.S.b.draft
  assert(d.stale)
  assert.equal(d.factsVersion, null)
  assert.equal(rules.outstanding(d).length, 1)
  assert.equal(d.changes.filter((x) => rules.needsDecision(d, x)).length, 2)
})
test('旧版正文历史与手填回收章进入定稿、快照与备份', async (t) => {
  const { e, s } = init(t)
  await write(e)
  e.patchDraft({
    history: [{ title: '旧稿', body: '旧版独有文字', stamp: 123 }],
    summary: '晨雾',
    changes: [{ ...card('伏笔', '渡口', '雾中有歌声'), due: 8, decision: '接受' }],
  })
  e.submit(true)
  await e.finish(false)
  assert.equal(s.meta().cards.at(-1).due, 8)
  s.create(unpack(s.export()))
  assert.equal(s.workflow(1).versions.find((x) => x.legacy).content.body, '旧版独有文字')
  assert.equal(s.meta().cards.at(-1).due, 8)
})
test('强制重新审核超预算后继续时保留重跑意图，复用记录关联实际原请求', async (t) => {
  const { e, calls } = init(t)
  await write(e)
  await e.reviewOnly()
  await e.reviewOnly()
  const runs = e.S.b.draft.runs
  assert.equal(runs[1].reusedFrom, runs[0].requestId)
  e.edit({ requestLimit: 1 })
  await assert.rejects(e.reviewOnly(true), /预算/)
  e.edit({ requestLimit: 2 })
  await e.retryStep()
  assert.equal(calls.length, 2)
  assert.equal(e.budget().used, 2)
})
test('规划服务返回无效结构时保留已采用的场景，手工补充可继续撰写', async (t) => {
  const { e } = init(t, () => JSON.stringify({ scenes: ['错误字段类型'] }))
  await e.resume(false)
  e.patchDraft({ outline: { scenes: '雾中靠岸' } })
  await assert.rejects(e.planChapter(), /规划格式/)
  assert.equal(e.S.b.draft.outline.scenes, '雾中靠岸')
  e.patchDraft({ body: '雾气逐渐消散。' })
  assert.equal(e.S.b.draft.body, '雾气逐渐消散。')
})
