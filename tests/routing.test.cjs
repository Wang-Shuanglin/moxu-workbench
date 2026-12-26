const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { parseAgy, resolveAgy, validate, check, cleanEnv, local } = require('../desktop/routing.cjs')
const { ask, prefs } = require('../desktop/services.cjs')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  http = require('node:http')
const ts = require('typescript')
test('动态选项与模型锁定、回执缺失、变更、环境隔离', () => {
  const rows = parseAgy(
    'Fetching available models...\ngemini-4-neon-low\tGemini Neon (Low)\ngemini-4-neon-xhigh Gemini Neon (XHigh)\ngemini-helium-medium  Gemini Helium (Medium)',
  )
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0].efforts, ['low', 'xhigh'])
  assert.equal(resolveAgy({ model: rows[1].id, effort: 'medium' }, rows).model, 'gemini-helium-medium')
  assert.throws(() => resolveAgy({ model: rows[0].id, effort: 'medium' }, rows))
  assert.throws(() => resolveAgy({ model: 'missing' }, rows))
  assert.throws(() => check({ model: 'a', requireReceipt: true }, {}))
  assert.throws(() => check({ model: 'a' }, { model: 'b' }))
  assert.throws(() => check({ model: 'a', effort: 'high' }, { model: 'a', effort: 'low' }))
  assert.throws(() => local(process.execPath, 'codex'))
  validate({ model: 'abc', effort: 'ultra' }, [{ id: 'abc', efforts: ['ultra'] }])
  process.env.MX_SAMPLE_SECRET = 'hidden'
  assert(!cleanEnv().MX_SAMPLE_SECRET)
  delete process.env.MX_SAMPLE_SECRET
})
test('角色分别保存，重开保留指定值且切换服务清除凭证', () => {
  const p = prefs(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-conf-')), 'prefs.json'), {
    isEncryptionAvailable: () => true,
    encryptString: () => Buffer.from('encrypted'),
  })
  const a = {
    plan: { type: 'agy', model: 'gemini-helium', effort: 'medium', requireReceipt: true },
    write: { type: 'agy', model: 'gemini-4-neon', effort: 'high' },
    review: { type: 'chat', url: 'https://a.test', key: 'dummy' },
  }
  p.save('A', a)
  const cfg = p.load('A')
  assert.equal(cfg.plan.effort, 'medium')
  assert.equal(cfg.write.effort, 'high')
  assert.equal(cfg.plan.requireReceipt, true)
  assert.equal(cfg.review.key, undefined)
  assert.equal(cfg.review.hasKey, true)
  cfg.review.url = 'https://b.test'
  assert.equal(p.save('A', cfg).review.hasKey, false)
  assert.deepEqual(p.load('B'), {})
})
test('API 逐项核对模型和推理档位，拒绝不符或缺少指定字段', async (t) => {
  const seen = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const x of req) raw += x
    const b = JSON.parse(raw)
    seen.push(b)
    res.end(
      JSON.stringify({
        model: b.model === 'bad' ? 'other' : 'a',
        reasoning: b.reasoning,
        reasoning_effort: b.reasoning_effort,
        choices: [{ message: { content: 'ok' } }],
        output: [{ content: [{ text: 'ok' }] }],
      }),
    )
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const c = {
    model: 'a',
    requireReceipt: true,
    url: 'http://127.0.0.1:' + server.address().port,
    effort: 'medium',
  }
  for (const type of ['chat', 'responses'])
    assert.equal(await ask({ ...c, type }, 'x', AbortSignal.timeout(5000)), 'ok')
  assert.equal(seen[0].reasoning_effort, 'medium')
  assert.equal(seen[1].reasoning.effort, 'medium')
  assert.equal(seen[0].requireReceipt, undefined)
  await assert.rejects(
    ask({ ...c, type: 'chat', model: 'bad' }, 'x', AbortSignal.timeout(5000)),
    /其他模型/,
  )
})
function harness(fail) {
  const calls = [],
    store = {}
  const mx = {
    run: async (op, a) => {
      if (op === 'save') {
        Object.assign(store, structuredClone(a.patch))
        return a.revision + 1
      }
      if (op !== 'ask') throw Error(op)
      calls.push(a)
      if (fail === a.role) {
        fail = ''
        throw Error('模拟掉线')
      }
      if (a.role === 'write') return '第1章 河岸\n\n小舟手里只剩两枚贝壳。'
      if (a.role === 'review') return '{"report":"已复审","issues":[{"message":"另有建议"}]}'
      return '{"summary":"剩两枚","changes":[],"next":"启程"}'
    },
  }
  const load = (name, dep) => {
    const e = {}
    const code = ts.transpileModule(
      fs.readFileSync(path.join(__dirname, '../src/' + name + '.ts'), 'utf8'),
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
    ).outputText
    new Function('exports', 'require', 'window', 'localStorage', 'setTimeout', code)(
      e,
      (id) => (id === './policy.mjs' ? require('../src/policy.mjs') : dep),
      { mx },
      {},
      () => {},
    )
    return e
  }
  const model = load('model'),
    engine = load('engine', model)
  const b = require('../desktop/import.cjs').start('小舟')
  b.draft = {
    ...model.newDraft(b),
    title: '河岸',
    body: '原稿',
    notes: [{ message: '第一点', quote: '原稿' }, { message: '第二点' }],
    stage: '待审核',
  }
  engine.S.b = b
  engine.S.config = { plan: { type: 'agy' }, write: { type: 'agy' }, review: { type: 'codex' } }
  return { engine, calls, b, store }
}
for (const kind of ['单条', '全部', '复审中断', '提取中断'])
  test('人工采纳 ' + kind + ' 只改一轮并返回人工审核', async () => {
    const {
      engine: e,
      calls,
      b,
      store,
    } = harness(kind === '复审中断' ? 'review' : kind === '提取中断' ? 'plan' : '')
    const keys = e.reviewItems(b).map((x) => x.key)
    e.patchDraft({ accepted: kind === '单条' ? [keys[0]] : keys }, false)
    await e.flush()
    assert.equal(calls.length, 0)
    if (kind.includes('中断')) {
      await assert.rejects(e.reviseChosen(), /模拟掉线/)
      assert.equal(store.draft.pendingStep, kind === '复审中断' ? 'review' : 'changes')
      assert.equal(store.draft.body, '小舟手里只剩两枚贝壳。')
    }
    await e.reviseChosen()
    assert(calls[0].prompt.includes('第一点'))
    assert.equal(calls[0].prompt.includes('第二点'), kind !== '单条')
    assert.deepEqual(
      calls.map((x) => x.role),
      kind === '复审中断'
        ? ['write', 'review', 'review', 'plan']
        : kind === '提取中断'
          ? ['write', 'review', 'plan', 'plan']
          : ['write', 'review', 'plan'],
    )
    assert(calls[1].prompt.includes('只剩两枚'))
    assert.equal(b.draft.history[0].body, '原稿')
    assert.equal(store.draft.stage, '待审核')
    assert.equal(b.draft.summary, '剩两枚')
    assert.equal(b.draft.notes.length, 1)
    assert.equal(b.latest, 0)
  })
