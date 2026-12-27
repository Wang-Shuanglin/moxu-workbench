const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { setup } = require('./workflow-helper.cjs'),
  { Shelf } = require('../desktop/store.cjs'),
  { start } = require('../desktop/import.cjs'),
  { tickets } = require('../src/policy.mjs')

async function init(t) {
  const s = new Shelf(fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-batch-')))
  t.after(() => s.close())
  s.create(start('湖上'))
  const { e, calls } = setup(s, () => assert.fail('批量操作不得调用模型'))
  t.after(() => assert.equal(calls.length, 0))
  e.S.config = {}
  await e.resume(false)
  e.patchDraft({ title: '岸灯', body: '船夫收票。灯亮了。' })
  await e.enterReview()
  return { e, s, d: () => e.S.b.draft }
}
test('审核批量采纳和手动解决分离，历史严重项、已忽略、已搁置不混淆', async (t) => {
  const { e, d } = await init(t)
  e.parseResult(
    'review',
    JSON.stringify({
      report: '需核对',
      issues: [
        { severity: '严重', message: '票据', quote: '船夫收票。' },
        { severity: '建议', message: '灯光', quote: '灯亮了。' },
      ],
    }),
  )
  const list = tickets(d())
  e.setDecision(list[1].key, '作者忽略')
  e.patchDraft(
    {
      tickets: [...d().tickets, { key: 'old', status: '未确认', message: '旧问题', severity: '严重' }],
      authorNotes: [
        { id: 'a', message: '声音' },
        { id: 'b', message: '风', closed: '已搁置' },
      ],
    },
    false,
  )
  e.applyBatch('authors')
  assert.deepEqual(
    d().authorNotes.map((x) => x.closed),
    ['已解决', '已搁置'],
  )
  e.applyBatch('adopt')
  assert.ok(d().accepted.includes(list[0].key))
  assert.ok(!d().accepted.includes('old'))
  e.applyBatch('enqueue')
  assert.ok(d().accepted.includes('old'))
  assert.equal(e.batchRows('enqueue').length, 0)
  e.applyBatch('tickets')
  assert.deepEqual(
    tickets(d()).map((x) => x.status),
    ['手动解决', '作者忽略', '手动解决'],
  )
  e.undoBatch()
  assert.ok(d().accepted.includes('old'))
  assert.equal(d().body, '船夫收票。灯亮了。')
})
test('修订部分确认、全量确认和撤销，与勾选范围、处理记录、重启一致', async (t) => {
  const { e, d, s } = await init(t)
  e.patchDraft(
    {
      authorNotes: [
        { id: '1', message: '补灯' },
        { id: '2', message: '天气' },
      ],
      accepted: ['old'],
      tickets: [{ key: 'old', message: '船夫', severity: '严重', status: '未确认' }],
    },
    false,
  )
  await e.enterRevision()
  e.patchDraft({ omittedFixes: ['author-1', 'old'], revisedKeys: ['old'] }, false)
  const before = d()
  e.applyBatch('selected')
  assert.equal(e.workItems().length, 2)
  assert.equal(d().revisionLog.length, 1)
  e.applyBatch('resolve', before)
  assert.equal(e.workItems().length, 2)
  e.undoBatch()
  assert.equal(e.workItems().length, 3)
  e.applyBatch('resolve')
  e.applyBatch('resolve')
  assert.equal(d().revisionLog.length, 3)
  assert.equal(e.reviewBlock(d()), '')
  assert.deepEqual(d().omittedFixes, [])
  assert.deepEqual(d().revisedKeys, [])
  await e.flush()
  const r = setup(s).e
  await r.resume(false)
  assert.equal(r.workItems().length, 0)
  assert.equal(r.S.b.draft.revisionLog.length, 3)
  assert.equal(r.S.b.draft.body, before.body)
  assert.equal(r.S.page, 'revise')
})
test('21 条跨组变化保留原 4 条接受，只批量确认 17 条，撤销可恢复，正式台账需单独提交', async (t) => {
  const { e, d, s } = await init(t)
  await e.enterFinal()
  e.parseResult(
    'changes',
    JSON.stringify({
      summary: '河边',
      changes: Array.from({ length: 21 }, (_, i) => ({
        group: i % 2 ? '人物' : '伏笔',
        title: '资料' + i,
        text: '岸灯再现' + i,
        quote: i % 2 ? '灯亮了。' : '',
      })),
    }),
  )
  e.decideChanges(
    d()
      .changes.slice(0, 4)
      .map((x) => x.id),
    '接受',
  )
  const before = structuredClone(d().changes)
  assert.equal(e.batchRows('accept').length, 17)
  e.applyBatch('accept')
  assert.equal(d().changes.filter((x) => x.decision === '接受').length, 21)
  await e.flush()
  assert.equal(s.read().latest, 0)
  assert.equal(s.read().cards.length, 0)
  e.undoBatch()
  assert.deepEqual(d().changes, before)
  e.decideChanges([before[4].id], '拒绝')
  e.decideChanges([before[5].id], '存疑')
  e.applyBatch('accept')
  assert.equal(d().changes[4].decision, '拒绝')
  assert.equal(d().changes[5].decision, '存疑')
  assert.match(e.finishBlock(d()), /存疑/)
  e.applyBatch('doubtful')
  assert.equal(e.finishBlock(d()), '')
  await e.finish(false)
  assert.equal(s.read().latest, 1)
  assert.equal(s.read().cards.length, 20)
  assert.ok(!s.read().cards.some((x) => x.title === before[4].title))
})
test('补查只列入有依据且无冲突的建议，不自动接受，同名或无依据不能静默覆盖', async (t) => {
  const { e, d } = await init(t)
  await e.enterFinal()
  const row = { group: '人物', text: '在场', quote: '船夫收票。' }
  e.patchDraft(
    {
      summary: '靠岸',
      changes: [{ ...row, id: 'orig', title: '船夫', decision: '拒绝' }],
      supplement: {
        rows: ['甲', '乙', '船 夫', '丙', '丁'].map((title, i) => ({
          ...row,
          id: String(i),
          title,
          quote: i === 3 ? '空无一人' : row.quote,
          decision: i === 4 ? '略过' : '',
        })),
      },
    },
    false,
  )
  e.applyBatch('supplement')
  assert.deepEqual(
    d().changes.map((x) => x.decision),
    ['拒绝', '待核对', '待核对'],
  )
  assert.deepEqual(
    d().supplement.rows.map((x) => x.decision),
    ['已列入待核对', '已列入待核对', '', '', '略过'],
  )
  assert.match(e.finishBlock(d()), /补查/)
  e.undoBatch()
  assert.equal(d().changes.length, 1)
})
test('批量替换只针对同名的未决定建议，保留手工记录、已接受、存疑及被拒绝的记录', async (t) => {
  const { e, d } = await init(t)
  await e.enterFinal()
  const changes = ['待核对', '待核对', '接受', '拒绝', '存疑', '待核对'].map((decision, i) => ({
    id: 'a' + i,
    title: '灯' + i,
    group: '道具',
    text: '照明',
    quote: '灯亮了。',
    decision,
    suggested: true,
    manual: i === 1,
  }))
  e.patchDraft(
    {
      summary: '灯亮了',
      changes,
      supplement: {
        rows: changes.map((x, i) => ({
          id: 'supp' + i,
          title: x.title,
          group: x.group,
          text: '亮起',
          quote: x.quote,
        })),
      },
    },
    false,
  )
  assert.equal(e.batchRows('supplement').length, 0)
  assert.equal(e.batchRows('replace').length, 2)
  e.applyBatch('replace')
  assert.deepEqual(
    d().changes.map((x) => x.text),
    ['亮起', '照明', '照明', '照明', '照明', '亮起'],
  )
  assert.deepEqual(
    d().changes.map((x) => x.id),
    changes.map((x) => x.id),
  )
  assert.deepEqual(
    d().changes.map((x) => x.decision),
    changes.map((x) => x.decision),
  )
  assert.equal(e.batchRows('replace').length, 0)
  e.undoBatch()
  assert.deepEqual(d().changes, changes)
})
test('批量接受不会规避同名冲突或触发自动定稿', async (t) => {
  const { e, d, s } = await init(t)
  await e.enterFinal()
  const changes = ['甲', '乙'].map((id) => ({
    id,
    title: '灯',
    group: '道具',
    text: '熄灭',
    decision: '待核对',
  }))
  e.patchDraft({ summary: '河岸', changes }, false)
  e.applyBatch('accept')
  assert.match(e.finishBlock(d()), /合并/)
  await e.flush()
  assert.throws(() => s.finish(1, s.meta().revision, false))
  assert.equal(s.read().latest, 0)
})
test('运行中、待选稿、中断、旧稿、编辑中及跨阶段均不能误操作，后续编辑阻止旧撤销', async (t) => {
  const { e, d } = await init(t)
  e.patchDraft({ authorNotes: [{ id: 'a', message: '雨' }] }, false)
  for (const p of [{ live: {} }, { busy: '运行' }, { lock: true }, { reading: {} }, { page: 'final' }]) {
    const orig = { ...e.S }
    Object.assign(e.S, p)
    e.applyBatch('authors')
    assert.ok(!d().authorNotes[0].closed)
    Object.assign(e.S, orig)
  }
  for (const p of [{ proposal: {} }, { pendingStep: 'review' }, { authorInput: { id: 'a' } }]) {
    e.patchDraft(p, false)
    e.applyBatch('authors')
    assert.ok(!d().authorNotes[0].closed)
    e.patchDraft({ proposal: null, pendingStep: '', authorInput: null }, false)
  }
  e.applyBatch('authors')
  e.patchDraft({ next: '雾' }, false)
  e.undoBatch()
  assert.equal(d().next, '雾')
  assert.equal(d().authorNotes[0].closed, '已解决')
  await e.enterFinal()
  e.patchDraft(
    { changes: [{ id: 'a', title: '河', text: '雨', group: '世界', decision: '待核对' }], factsVersion: -1 },
    false,
  )
  e.applyBatch('accept')
  assert.equal(d().changes[0].decision, '待核对')
})
