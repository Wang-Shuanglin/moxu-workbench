const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Shelf } = require('../desktop/store.cjs'),
  { card, start } = require('../desktop/import.cjs')
const { setup } = require('./workflow-helper.cjs')
const good = JSON.stringify({ report: '未见问题', issues: [] })
test('起草返回非章节时不再发送复审或提取请求', async (t) => {
  const s = prepare(t),
    { e, calls } = setup(s, () => '暂时无法完成')
  await assert.rejects(e.resume(), /缺少本章标题/)
  assert.equal(calls.length, 1)
  assert.equal(s.read().draft.body, '')
})
test('等待模型期间作者改稿，旧结果不得覆盖也不再继续', async (t) => {
  const s = prepare(t)
  const { e, calls } = setup(s, (a) => {
    e.patchDraft({ body: '作者临时改写' })
    return normal(a)
  })
  await assert.rejects(e.resume(), /稿件已变化/)
  await e.flush()
  assert.equal(s.read().draft.body, '作者临时改写')
  assert.equal(calls.length, 1)
})
const issue = JSON.stringify({
  report: '数字有误',
  issues: [{ severity: '严重', quote: '剩一枚贝壳', message: '应该是两枚' }],
})
const changes = JSON.stringify({
  summary: '阿梅收下贝壳。',
  next: '下章去灯塔',
  changes: [{ title: '贝壳', group: '道具', id: 'C1', text: '剩两枚贝壳' }],
})
function prepare(t) {
  const s = new Shelf(fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-flow-')))
  const b = start('海风')
  b.next = '先去海边'
  b.cards = [
    card('道具', '贝壳', '原有三枚贝壳'),
    card('人物', '阿梅', '不知暗号'),
    card('伏笔', '灯塔', '塔顶有红光'),
    card('规则', '视角', '仅用第一人称'),
    card('大纲', '远期剧情', '十年后才会相认'),
  ]
  s.create(b)
  t.after(() => s.close())
  return s
}
const normal = (a) =>
  ({
    起草正文: '第1章 海风\n\n我收着三枚贝壳。送阿梅一枚，剩两枚贝壳。',
    独立审稿: good,
    提取总览变化: changes,
  })[a.action]
for (const restart of [false, true])
  test(
    '同一书库共享已确认事实与作者手改，续写前先核验 ' + (restart ? '关闭重启' : '定稿并续写'),
    async (t) => {
      const s = prepare(t)
      const { e, calls } = setup(s, (a) =>
        s.meta().latest === 0
          ? normal(a)
          : a.role === 'write'
            ? '第2章 灯塔\n\n我带着贝壳走向灯塔。'
            : a.role === 'review'
              ? good
              : '{"summary":"见到灯塔","changes":[]}',
      )
      await e.resume()
      assert.equal(calls.length, 1)
      await e.enterReview()
      assert.equal(calls.length, 2)
      await e.enterFinal()
      assert.equal(calls.length, 3)
      for (const x of calls)
        for (const fact of ['原有三枚贝壳', '不知暗号', '塔顶有红光', '先去海边'])
          assert(x.prompt.includes(fact))
      assert(!calls[2].prompt.includes('十年后才会相认'))
      assert(calls[1].prompt.includes('仅用第一人称'))
      assert.equal(s.read().latest, 0)
      assert.equal(s.read().cards[0].text, '原有三枚贝壳')
      e.patchDraft(
        {
          changes: [{ ...e.S.b.draft.changes[0], text: '作者确认还剩两枚，装在布包', decision: '接受' }],
          next: '去灯塔见守夜人',
          summary: '确认阿梅收礼',
        },
        false,
      )
      await e.finish(!restart)
      if (restart) {
        const id = s.id
        s.close()
        s.open(id)
        const fresh = setup(s, (a) =>
          a.role === 'write'
            ? '第2章 灯塔\n\n我走到了灯塔'
            : a.role === 'review'
              ? good
              : '{"summary":"到达","changes":[]}',
        )
        await fresh.e.resume()
        calls.push(...fresh.calls)
      }
      assert.equal(calls.length, 4)
      for (const x of calls.slice(3)) {
        for (const word of [
          '去灯塔见守夜人',
          '确认阿梅收礼',
          '作者确认还剩两枚，装在布包',
          '送阿梅一枚',
          '不知暗号',
        ])
          assert(x.prompt.includes(word), word)
        assert(!x.prompt.includes('原有三枚贝壳'))
      }
      assert.equal(s.read().latest, 1)
      assert.equal(s.read().draft.n, 2)
      assert.equal(s.read().draft.stage, '草稿')
      assert.equal(s.read().cards[0].trail[0].text, '原有三枚贝壳')
      assert(s.search('装在布包').length)
    },
  )
for (const stage of ['独立审稿', '提取总览变化', '修订正文'])
  test(stage + ' 失败后跨重启继续，跳过已完成步骤', async (t) => {
    const s = prepare(t),
      first = setup(s, (a) => {
        if (a.action === stage) throw Error('掉线')
        if (stage === '修订正文' && a.role === 'review') return issue
        return normal(a)
      })
    await first.e.resume(false)
    await assert.rejects(first.e.pipeline(), /掉线/)
    const id = s.id
    s.close()
    s.open(id)
    const retry = setup(s, (a) =>
      a.action === '修订正文' ? '第1章 海风\n\n我送了一枚给阿梅，剩下两枚。' : normal(a),
    )
    await retry.e.resume()
    assert.equal(retry.calls.length, 0)
    assert(retry.e.S.b.draft.auto)
    await retry.e.pipeline()
    assert.equal(retry.calls[0].action, stage)
    assert.equal(s.read().draft.stage, '待审核')
    assert.equal(s.read().draft.auto, null)
    assert.equal(first.calls.filter((x) => x.role === 'write' && x.action === '起草正文').length, 1)
    assert(!retry.calls.some((x) => x.action === '起草正文'))
  })
test('修订无变化时保留问题，停止空转', async (t) => {
  const s = prepare(t),
    { e, calls } = setup(s, (a) =>
      a.role === 'write' ? '第1章 海风\n\n我剩一枚贝壳。' : a.role === 'review' ? issue : changes,
    )
  await e.resume(false)
  await e.pipeline()
  assert.deepEqual(
    calls.map((x) => x.role),
    ['write', 'review', 'write', 'plan'],
  )
  assert.equal(s.read().draft.notes.length, 1)
  assert.match(s.read().draft.stopReason, /未改变/)
})
test('修订后相同问题不再连续调用，复审能见原问题', async (t) => {
  const s = prepare(t),
    { e, calls } = setup(s, (a) =>
      a.action === '修订正文' ? '第1章 海风\n\n我剩一枚贝壳。' : a.role === 'review' ? issue : normal(a),
    )
  await e.resume(false)
  await e.pipeline()
  assert.deepEqual(
    calls.map((x) => x.role),
    ['write', 'review', 'write', 'review', 'plan'],
  )
  assert(calls[3].prompt.includes('应该是两枚'))
  assert.match(s.read().draft.stopReason, /未变化/)
})
test('章节核对后修改总览，旧报告与变化失效，禁止静默定稿', async (t) => {
  const s = prepare(t),
    { e } = setup(s, normal)
  await e.resume(false)
  await e.pipeline()
  e.edit({ cards: e.S.b.cards.map((x, i) => (i ? x : { ...x, text: '五枚贝壳' })) })
  await e.flush()
  assert(s.read().draft.stale)
  await e.task('changes')
  assert(s.read().draft.stale)
  assert.throws(() => s.finish(1, s.read().revision, false))
})
test('单处引文改写锁住前后文并复审，拒绝错位与错号', async (t) => {
  const s = prepare(t),
    { e, model, calls } = setup(s, (a) => (a.action === '改写选段' ? '剩两枚贝壳' : normal(a)))
  await e.resume(false)
  e.patchDraft({ title: '海风', body: '前文。剩一枚贝壳，阿梅走了。' })
  e.parseResult('review', issue)
  e.patchDraft({ accepted: [e.reviewItems(e.S.b)[0].key] }, false)
  await e.reviseChosen(true)
  assert.equal(s.read().draft.body, '前文。剩两枚贝壳，阿梅走了。')
  assert.equal(calls[0].action, '改写选段')
  assert(calls[1].prompt.includes('剩两枚贝壳，阿梅走了。'))
  assert.equal(e.uniquePassage({ body: '一二三四一二三四' }, { quote: '一二三四' }), null)
  assert.throws(() => e.parseResult('changes', changes.replace('C1', 'C2')), /短编号/)
  assert.throws(() => e.applyBody('第2章 伪造\n正文', { text: '前文。', start: 0, end: 3 }))
})
test('长篇第 201 章仍能读取早期人物、库存、关联事件和强制资料，排除项不发送', async (t) => {
  const s = prepare(t),
    { e, model } = setup(s, normal)
  const b = e.S.b
  b.latest = 200
  b.cards[0].chapter = 1
  b.cards.push(card('情节', '灯塔停电', '停电无法乘电梯', 10), card('规则', '巨量资料', '甲'.repeat(20000)))
  b.draft = { ...model.newDraft(b), goal: '阿梅在灯塔清点贝壳' }
  const selected = () =>
    model
      .context(b, '')
      .filter((x) => x.selected)
      .map((x) => x.title)
  assert(selected().includes('贝壳'))
  assert(selected().includes('灯塔停电'))
  b.pins = [b.cards.at(-1).id]
  b.omit = [b.cards[1].id]
  assert(selected().includes('巨量资料'))
  assert(!selected().includes('阿梅'))
  assert(selected().includes('贝壳'))
})
