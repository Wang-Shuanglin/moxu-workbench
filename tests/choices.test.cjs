const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { createChoices } = require('../desktop/modelChoices.cjs')
const { prefs } = require('../desktop/services.cjs')
const { resolveAgy, parseAgy } = require('../desktop/routing.cjs')
function scratch() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-choices-')), 'list.json')
}
const rows = parseAgy('gemini-4-neon-high Gemini Neon (High)')
test('同一工具合并刷新，超时中止、允许同时保存，保留上次成功列表，重试生效', async () => {
  const f = scratch(),
    p = prefs(scratch(), {})
  let calls = 0,
    blocked = false,
    signaled = false,
    finish
  const c = createChoices(
    f,
    async (cfg, signal) => {
      calls++
      if (blocked) {
        signal.addEventListener('abort', () => (signaled = true))
        return new Promise((r) => (finish = r))
      }
      return rows
    },
    50,
  )
  const agy = 'x/agy.exe'
  const refresh = () => c.refresh('agy', agy)
  const first = await refresh()
  assert.deepEqual(first.rows, rows)
  blocked = true
  const second = refresh()
  assert.equal(second, refresh())
  const config = { write: { type: 'agy', model: 'gemini-4-neon', effort: 'high', requireReceipt: true } }
  p.save('book', config, p.snapshot('book').version)
  assert.equal(p.load('book').write.effort, 'high')
  await assert.rejects(second, /读取超时/)
  assert(signaled)
  assert.equal(calls, 2)
  assert.deepEqual(createChoices(f).saved({ agy }, {}), { 'agy|x/agy.exe': first })
  assert.deepEqual(c.saved({ agy: 'y/agy.exe' }, {}), {})
  assert.deepEqual(c.saved({}, { plan: { type: 'agy', exe: agy } }), { 'agy|x/agy.exe': first })
  blocked = false
  const latest = await refresh()
  finish([{ id: 'late', name: 'late', efforts: [] }])
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(c.saved({ agy }, {}), { 'agy|x/agy.exe': latest })
  assert.equal(calls, 3)
  assert.throws(() => resolveAgy(config.write, []), /没有指定模型/)
})
test('缓存损坏、空列表、断网和缓存写入失败均可恢复', async () => {
  const f = scratch()
  fs.writeFileSync(f, '{')
  const c = createChoices(f, async () => rows)
  assert.deepEqual(c.saved({}, {}), {})
  const good = await c.refresh('agy', 'a')
  await assert.rejects(createChoices(f, async () => []).refresh('agy', 'a'), /未读取/)
  await assert.rejects(
    createChoices(f, async () => {
      throw Error('offline')
    }).refresh('agy', 'a'),
    /offline/,
  )
  assert.deepEqual(c.saved({ agy: 'a' }, {}), { 'agy|a': good })
  assert((await createChoices(path.join(f, 'missing'), async () => rows).refresh('agy', 'a')).temporary)
})
test('外部更新后拒绝旧设置覆盖，重新进入后可以保存，作品互相独立', () => {
  const p = prefs(scratch(), {})
  const a = p.snapshot('A')
  p.save('B', { plan: { type: 'off' } })
  p.save('A', { plan: { type: 'agy', model: 'gemini-4-neon', effort: 'high' } }, a.version)
  assert.throws(() => p.save('A', a.config, a.version), /未覆盖/)
  const now = p.snapshot('A')
  assert.equal(now.config.plan.effort, 'high')
  p.save(
    'A',
    { ...now.config, review: { type: 'codex', model: 'gpt-6.3-astra', effort: 'high' } },
    now.version,
  )
  assert.equal(p.snapshot('A').config.review.effort, 'high')
  assert.equal(p.snapshot('B').config.plan.type, 'off')
})
