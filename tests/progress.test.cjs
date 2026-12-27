const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  os = require('node:os'),
  fs = require('node:fs')
const { Shelf } = require('../desktop/store.cjs'),
  { start, card } = require('../desktop/import.cjs'),
  { setup } = require('./workflow-helper.cjs')
const { readSSE, antigravityStream } = require('../desktop/stream.cjs')
const { check } = require('../desktop/routing.cjs')
function init(t) {
  const shelf = new Shelf(fs.mkdtempSync(path.join(os.tmpdir(), 'mx-progress-')))
  t.after(() => shelf.close())
  const b = start('测试 · 渡口')
  b.next = '走到河岸'
  b.cards = [card('道具', '灯', '灯已熄灭')]
  shelf.create(b)
  return shelf
}
const text = '第1章 渡口\n\n灯灭了。'
const changes = '{"summary":"到了渡口","changes":[]}'
const ok = '{"issues":[],"report":"未见问题"}'
test('初稿先保存，再跳转一次，资料与模型回执可追溯，复核没有依据时保持未确认', async (t) => {
  const s = init(t)
  let attempt = 0
  const { e, calls } = setup(s, async (a) => {
    const evt = { id: s.id, n: 1, requestId: a.requestId, delta: '灯' }
    e.receiveProgress({ ...evt, n: 2 })
    e.receiveProgress({ ...evt, id: 'old' })
    e.receiveProgress({ ...evt, requestId: 'old' })
    assert.equal(e.S.live.output, '')
    e.receiveProgress({ ...evt, total: 123, model: 'sample' })
    assert.equal(e.S.live.output, '灯')
    if (a.role === 'review') {
      if (++attempt === 1) {
        assert.equal(e.S.page, 'review')
        assert.equal(s.meta().draft.body, '灯灭了。')
        assert.equal(e.S.live.refs.find((x) => x.title === '灯').group, '道具')
        await e.go('overview')
        return JSON.stringify({
          report: '检查完成',
          checked: ['道具'],
          issues: [{ message: '补充灯的去向' }, { message: '补充船的位置' }],
        })
      }
      assert.equal(e.S.page, 'overview')
      return JSON.stringify({
        issues: [],
        report: '复审',
        recheck: [
          { index: 1, status: '已解决', evidence: '灯在船尾' },
          { index: 2, status: '已解决' },
        ],
      })
    }
    if (a.role === 'write') return attempt ? '第1章 渡口\n\n船尾的灯灭了。' : text
    return changes
  })
  await e.resume(false)
  await e.pipeline()
  assert.equal(e.S.page, 'overview')
  assert.equal(e.S.notice, '本轮已完成')
  assert.equal(calls.length, 5)
  const d = s.read().draft
  assert.deepEqual(
    d.runs.map((x) => x.label),
    ['起草正文', '初审', '修订正文', '复审', '提取总览变化'],
  )
  assert.equal(d.runs[2].fixes.length, 2)
  assert.equal(d.runs[2].old, '灯灭了。')
  assert.equal(d.runs[2].now, '船尾的灯灭了。')
  assert.equal(d.runs[1].model, 'sample')
  assert.deepEqual(d.runs[1].coverage, ['道具'])
  assert.deepEqual(
    d.runs[3].checks.map((x) => x.status),
    ['已解决', '未确认'],
  )
  assert(!d.runs.some((x) => x.output))
  e.showTask()
  assert.equal(e.S.page, 'review')
})
test('关闭跟随或打开对话框时不切页，不关闭作者窗口，无问题跳过修订', async (t) => {
  for (const modal of [null, { kind: 'diff' }]) {
    const s = init(t)
    const { e, calls } = setup(s, (a) => {
      if (a.role === 'write') e.set({ modal })
      return a.role === 'write' ? text : a.role === 'review' ? ok : changes
    })
    e.setFollow(!!modal)
    await e.resume(false)
    await e.pipeline()
    assert.equal(e.S.page, 'write')
    assert.equal(e.S.modal, modal)
    assert.equal(calls.length, 3)
  }
})
test('中断审稿不写入预览，重开定位审核页，手动恢复只补剩余请求', async (t) => {
  const s = init(t)
  const first = setup(s, (a) => {
    if (a.role === 'write') return text
    first.e.receiveProgress({ id: s.id, n: 1, requestId: a.requestId, delta: '只收到一部分' })
    throw Error('连接中断')
  })
  await first.e.resume(false)
  await assert.rejects(first.e.pipeline(), /连接中断/)
  const d = s.read().draft
  assert.equal(d.body, '灯灭了。')
  assert(!JSON.stringify(d).includes('只收到一部分'))
  assert.equal(d.runs.at(-1).state, 'failed')
  const next = setup(s, (a) => (a.role === 'review' ? ok : changes))
  await next.e.resume()
  assert.equal(next.e.S.page, 'review')
  assert.equal(next.calls.length, 0)
  await next.e.pipeline()
  assert.deepEqual(
    next.calls.map((x) => x.role),
    ['review', 'plan'],
  )
  assert.equal(s.read().draft.stage, '待审核')
})
test('停止后迟到回复不入库，未校验片段和工具日志不写入正文', async (t) => {
  const s = init(t)
  const { e } = setup(s, async (a) => {
    e.receiveProgress({ id: s.id, n: 1, requestId: a.requestId, delta: '临时片段' })
    await e.stop()
    e.receiveProgress({ id: s.id, n: 1, requestId: a.requestId, delta: '迟到的片段' })
    return text
  })
  const run = e.bridge.run
  e.bridge.run = (op, a) => (op === 'cancel' ? undefined : run(op, a))
  await assert.rejects(e.resume(), /已停止/)
  assert.equal(s.read().draft.body, '')
  assert.equal(s.read().draft.runs.at(-1).state, 'stopped')
  assert.equal(e.S.live, null)
  assert(!JSON.stringify(s.read().draft).includes('片段'))
})
test('Antigravity 只透传可见答复，跨行分片、工具操作及型号不匹配', () => {
  const events = []
  const c = { model: 'gemini-4-neon-high', effort: 'high', requireReceipt: true }
  const feed = antigravityStream(c, (x) => events.push(x), check)
  const send = (type, delta) => {
    const raw =
      JSON.stringify({ event: 'step_update', step_update: { step_type: type, text_delta: delta } }) + '\n'
    feed(raw.slice(0, 9))
    feed(raw.slice(9))
  }
  feed('{"event":"init","init":{"model":"gemini-4-neon-high"}}\n')
  send('thinking', 'private')
  send('agent_response', '正文')
  send('run_command', 'no')
  send('agent_response', '拒绝')
  assert.deepEqual(events.map((e) => e.delta).filter(Boolean), ['正文'])
  const mismatch = antigravityStream(c, () => assert.fail('wrong model'), check)
  mismatch(
    '{"event":"init","init":{"model":"other"}}\n{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"错误"}}\n',
  )
})
test('两类 API 的 SSE 处理中文分片、隐藏推理、断流和截断', async () => {
  const live = []
  const emit = (e) => live.push(e.delta)
  const packets = (rows) => {
    const buf = Buffer.from(
      rows.map((x) => 'data: ' + (typeof x === 'string' ? x : JSON.stringify(x)) + '\r\n\r\n').join(''),
    )
    return { body: Array.from(buf, (x) => Buffer.from([x])) }
  }
  const chunk = { choices: [{ delta: { content: '灯🌊', reasoning_content: 'private' } }] }
  const got = await readSSE(packets([chunk, { choices: [{ finish_reason: 'stop' }] }, '[DONE]']), false, emit)
  assert.equal(got.choices[0].message.content, '灯🌊')
  await readSSE(
    packets([
      { type: 'response.reasoning.delta', delta: 'private' },
      { type: 'response.output_text.delta', delta: '出口' },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
    true,
    emit,
  )
  assert.deepEqual(live, ['灯🌊', '出口'])
  await assert.rejects(readSSE(packets([chunk]), false, emit), /提前中断/)
  await assert.rejects(readSSE(packets([{ choices: [{ finish_reason: 'length' }] }]), false, emit), /截断/)
})
test('定稿保留逐轮记录，快照恢复保留对照，回滚不会读到旧分支的审稿记录', async (t) => {
  const s = init(t)
  const { e } = setup(s, (a) => (a.role === 'write' ? text : a.role === 'review' ? ok : changes))
  const initial = s.read().versions[0].id
  await e.resume(false)
  await e.pipeline()
  e.patchDraft({ noChanges: true }, false)
  await e.flush()
  const runs = s.read().draft.runs
  await e.finish(false)
  assert.deepEqual(s.chapterRuns(1), runs)
  assert.equal(s.read().auditTrail[1].runCount, 3)
  const restored = require('../desktop/store.cjs').unpack(s.export())
  s.rollback(initial)
  assert.deepEqual(s.chapterRuns(1), [])
  s.create(restored)
  assert.deepEqual(s.chapterRuns(1), runs)
  await e.resume(false)
  assert(!JSON.stringify(await e.makePrompt('write')).includes('未见问题'))
})
test('选段任务停止后只重试选段，不能改动选段外正文，历史记录不保存原始错误', async (t) => {
  const s = init(t)
  let failed = true
  const { e, calls } = setup(s, (a) => {
    if (failed) throw Error('network raw stderr secret')
    return '天亮了。'
  })
  await e.resume(false)
  e.patchDraft({ body: '门外。灯灭了。散场。' })
  e.S.config.review.type = 'off'
  await e.enterReview()
  await e.enterRevision()
  e.patchDraft({ revisionRemark: '改写选文' }, false)
  await assert.rejects(e.propose('selection', [], { start: 3, end: 7, text: '灯灭了。' }))
  assert(!JSON.stringify(s.read().draft).includes('secret'))
  failed = false
  await e.retryStep()
  assert.equal(calls.length, 2)
  assert.equal(s.read().draft.body, '门外。灯灭了。散场。')
  await e.chooseProposal(true)
  assert.equal(s.read().draft.body, '门外。天亮了。散场。')
})
test('关闭审稿后不产生审稿轮次，重新审稿独立计数', async (t) => {
  const s = init(t)
  const { e, calls } = setup(s, (a) => (a.role === 'write' ? text : a.role === 'review' ? ok : changes))
  e.S.config.review.type = 'off'
  await e.resume(false)
  await e.pipeline()
  assert.deepEqual(
    calls.map((x) => x.role),
    ['write', 'plan'],
  )
  const d = s.read().draft
  assert.equal(d.runs[1].skipReview, true)
  e.S.config.review.type = 'codex'
  await e.reviewOnly()
  assert.equal(s.read().draft.runs.at(-1).label, '独立审稿')
  await e.pipeline()
  const group = s.read().draft.runs.at(-1).group
  assert.equal(s.read().draft.runs.filter((x) => x.group === group).length, 2)
})
test('两次修订按轮留存，未解决和新发现单列，显示开关不改变调用数或最终稿', async (t) => {
  const outputs = []
  for (const follow of [true, false]) {
    const s = init(t)
    let round = 0
    const { e, calls } = setup(s, (a) => {
      if (a.role === 'write') return text + '他走了' + round + '步。'
      if (a.role === 'plan') return changes
      round++
      if (round === 1) return JSON.stringify({ issues: [{ message: '船在哪' }], report: '待改' })
      if (round === 2)
        return JSON.stringify({
          issues: [{ message: '船在哪' }, { message: '船夫在哪', fresh: true }],
          report: '待改',
        })
      return ok
    })
    e.S.b.rounds = 2
    e.edit({ strategy: 'deep' })
    e.setFollow(follow)
    await e.resume(false)
    await e.pipeline()
    const d = s.read().draft
    assert.deepEqual(
      d.runs.map((x) => x.round),
      [0, 0, 1, 1, 2, 2, 2],
    )
    assert.equal(d.runs[3].checks[0].status, '仍有问题')
    assert.equal(d.runs[3].notes[1].fresh, true)
    assert.equal(d.runs[5].checks[0].status, '未确认')
    assert.equal(calls.length, 7)
    outputs.push([d.body, calls.map((c) => c.role)])
  }
  assert.deepEqual(outputs[0], outputs[1])
})
test('三页共享本章，直接定稿不调用模型，重启回到定稿，查阅旧章不能误提交', async (t) => {
  const s = init(t)
  const { e, calls } = setup(s, () => assert.fail('跳页不应该请求模型'))
  await e.resume(false)
  e.patchDraft({ body: '渡口风大。', title: '渡口' })
  e.submit(true)
  assert.equal(e.S.page, 'final')
  e.patchDraft({ summary: '到达渡口', noChanges: true, next: '寻找渡船' }, false)
  await e.flush()
  assert.equal(calls.length, 0)
  const { e: reopen, calls: more } = setup(s, () => assert.fail('重开不应该请求模型'))
  await reopen.resume()
  assert.equal(reopen.S.page, 'final')
  await reopen.finish(false)
  await reopen.go('final')
  assert.equal(reopen.S.reading.n, 1)
  await reopen.go('write')
  assert.equal(reopen.S.b.draft.goal, '寻找渡船')
  reopen.patchDraft({ title: '船灯', body: '船靠岸了。' })
  reopen.submit()
  assert.equal(reopen.S.page, 'review')
  reopen.submit(true)
  reopen.patchDraft({ summary: '船靠了岸', noChanges: true }, false)
  await reopen.read(1)
  await reopen.finish(false)
  assert.equal(s.read().latest, 1)
  await reopen.go('final')
  assert(!reopen.S.reading)
  assert.equal(reopen.S.b.draft.body, '船靠岸了。')
  await reopen.finish(false)
  assert.equal(s.read().latest, 2)
  assert.equal(more.length, 0)
})
test('审核中采纳的意见不能经定稿导航绕过，作者改稿后回到写作并重新核对', async (t) => {
  const s = init(t)
  const { e } = setup(s, () => assert.fail('无联网'))
  await e.resume(false)
  e.patchDraft({ body: '灯灭了。', title: '渡口' })
  e.submit()
  e.parseResult(
    'review',
    JSON.stringify({ report: '补全原因', issues: [{ message: '补写原因', quote: '灯灭了。' }] }),
  )
  e.patchDraft({ accepted: [e.reviewItems(e.S.b)[0].key], noChanges: true, summary: '灯灭了' }, false)
  await e.go('final')
  assert.match(e.finishBlock(e.S.b.draft), /采纳/)
  await e.finish(false)
  assert.equal(s.meta().latest, 0)
  await e.go('write')
  e.patchDraft({ body: '油尽，灯灭了。' })
  assert.equal(e.draftPage({ ...e.S.b.draft, accepted: [] }), 'write')
  assert(e.expiredReview(e.S.b.draft))
  assert(e.finishBlock(e.S.b.draft))
})
