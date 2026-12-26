const test = require('node:test'),
  assert = require('node:assert/strict')
const { Shelf, unpack } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs')
const { setup } = require('./workflow-helper.cjs'),
  { ledgerScan } = require('../src/policy.mjs')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const before = '船夫拿走了船票。灯亮了。',
  after = '船夫把船票交给小舟。灯熄灭了。'
const note = { text: '改为灯灭', quote: '灯亮了。' }
const reply = ({ role }) =>
  role === 'write'
    ? '第1章 灯火\n\n' + after
    : role === 'review'
      ? JSON.stringify({
          report: '已核对',
          issues: [],
          recheck: [{ index: 1, status: '已解决', evidence: '灯熄灭了。' }],
        })
      : JSON.stringify({
          summary: '灯灭',
          next: '寻找船夫',
          changes: [{ group: '道具', title: '船票', text: '小舟持有', quote: '船夫把船票交给小舟。' }],
        })
async function init(t, ask = reply) {
  const s = new Shelf(fs.mkdtempSync(path.join(os.tmpdir(), 'mx17-')))
  t.after(() => s.close())
  const b = start('雾江')
  b.cards = [
    card('人物', '船夫', '尚未知情'),
    card('道具', '船票', '船夫持有'),
    { ...card('伏笔', '迷雾', '未解'), due: 2 },
    card('大纲', '第2章', '出发'),
  ]
  s.create(b)
  const o = setup(s, ask),
    e = o.e
  await e.resume(false)
  e.patchDraft({ title: '灯火', body: before, summary: '起雾' })
  e.submit()
  return { ...o, s }
}
function add(e) {
  e.patchDraft({ authorInput: note }, false)
  e.saveAuthor()
}
for (const mode of ['author', 'merge'])
  test('作者批注修订、复审、提取、人工确认 ' + mode, async (t) => {
    const { e, calls, s } = await init(t)
    e.parseResult(
      'review',
      JSON.stringify({ report: '检查', issues: [{ message: '保持灯亮', quote: '灯亮了。' }] }),
    )
    add(e)
    if (mode === 'merge')
      e.patchDraft({ accepted: [e.reviewItems(e.S.b).find((x) => x.message === '保持灯亮').key] }, false)
    await e.reviseChosen(false, mode)
    assert.deepEqual(
      calls.map((x) => x.role),
      ['write', 'review', 'plan'],
    )
    assert.match(calls[0].prompt, /改为灯灭/)
    assert.match(calls[0].prompt, /作者意见优先/)
    assert.equal(calls[0].prompt.includes('保持灯亮'), mode === 'merge')
    const d = e.S.b.draft
    assert.equal(d.body, after)
    assert(d.authorNotes[0].applied)
    assert.match(e.finishBlock(d), /作者/)
    assert.throws(() => s.finish(1, s.meta().revision, false), /作者/)
    e.closeAuthor(d.authorNotes[0].id, '已解决')
    e.decideChanges([d.changes[0].id], '接受')
    e.submit(true)
    await e.finish(false)
    const b = s.verify()
    assert.equal(b.ledgerReport.written.length, 1)
    assert.equal(b.handoff.n, 2)
    assert.equal(b.handoff.tail, after)
    for (const k of ['stock', 'cast', 'threads', 'outline', 'bounds'])
      assert.equal(b.handoff[k].length, 1, k)
    assert.equal(s.workflow(1).versions.at(-1).content.authorNotes[0].closed, '已解决')
    s.create(unpack(s.export()))
    s.verify()
    const r = setup(s, reply).e
    await r.resume(false)
    const prompt = await r.makePrompt('write')
    assert.match(prompt, /小舟持有/)
    assert.match(prompt, /寻找船夫/)
    assert.match(prompt, /灯熄灭/)
    r.edit({ omit: [b.cards[1].id] })
    assert(!(await r.makePrompt('write')).includes('小舟持有'))
  })
test('重启保留作者意见，原文改变时不能按旧批注误改', async (t) => {
  const { s, e } = await init(t)
  add(e)
  await e.flush()
  const r = setup(s, reply)
  r.e.patchDraft({ body: '太阳升起来了。' })
  await r.e.reviseChosen(false, 'author')
  assert.equal(r.calls.length, 0)
  assert.match(r.e.S.msg, /引文已变化/)
})
const audit = () =>
  JSON.stringify({
    findings: [
      { group: '道具', title: '船票', text: '船夫拿走', quote: '船夫拿走了船票。', reason: '遗漏物品归属' },
    ],
  })
test('台账查漏、补查复用、不覆盖原记录、待确认、变动后失效', async (t) => {
  const { e, calls } = await init(t, audit)
  assert(ledgerScan(e.S.b).findings.some((x) => x.label === '船票'))
  e.patchDraft({ changes: [{ ...e.S.b.cards[1], text: '作者手填', decision: '接受' }] })
  e.submit(true)
  await e.task('ledger')
  await e.task('ledger')
  assert.equal(calls.length, 1)
  const d = e.S.b.draft
  assert.equal(d.changes[0].text, '作者手填')
  assert.match(e.finishBlock(d), /补查/)
  e.decideSupplement(d.supplement.rows[0].id, true)
  assert.match(e.finishBlock(e.S.b.draft), /逐项/)
  assert.equal(e.S.b.draft.changes[0].text, '船夫拿走')
  assert.equal(e.S.b.cards[1].text, '船夫持有')
  assert(e.S.b.draft.versions.some((x) => x.content.changes[0]?.text === '作者手填'))
  e.patchDraft({ body: '船不见了。' })
  assert(!e.S.b.draft.supplement)
})
test('无依据的补查回复不入库，归属未改变', async (t) => {
  const { e } = await init(t, () => audit().replace('船夫拿走了船票。', '编造引文'))
  await assert.rejects(e.task('ledger'), /依据/)
  assert.equal(e.S.b.draft.changes.length, 0)
})
test('定稿写入后索引有误触发事务回滚，修复后再次定稿成功；台账损坏阻止续写', async (t) => {
  const { s, e } = await init(t)
  e.submit(true)
  e.patchDraft({ noChanges: true }, false)
  await e.flush()
  const index = s.index.bind(s)
  s.index = (b) => {
    index(b)
    s.db.exec('DELETE FROM lookup')
  }
  await assert.rejects(e.finish(false), /回读/)
  assert.equal(s.meta().latest, 0)
  assert.equal(s.meta().draft.body, before)
  s.index = index
  await e.finish(false)
  const b = s.meta()
  b.cards[0].text = '被意外改写'
  s.persist(b)
  assert.throws(() => s.verify(), /台账/)
})
test('总览手动更正后重建衔接资料，回滚不携带未来台账', async (t) => {
  const { s, e } = await init(t)
  e.submit(true)
  e.patchDraft({ noChanges: true }, false)
  await e.finish(false)
  const b = s.read()
  s.save({ next: '回到岸边', cards: [...b.cards, card('道具', '路灯', '随身物品')] }, b.revision)
  const f = s.verify()
  assert.equal(f.handoff.next, '回到岸边')
  assert(f.handoff.stock.includes(f.cards.at(-1).id))
  s.rollback(b.versions.at(-1).id)
  assert.equal(s.verify().handoff, undefined)
})
