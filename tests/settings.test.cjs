const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os')
const ts = require('typescript')
const { setup } = require('./workflow-helper.cjs')
const { prefs } = require('../desktop/services.cjs')
const { createChoices } = require('../desktop/modelChoices.cjs')
const { start } = require('../desktop/import.cjs')

// Exercise the real Settings handlers and engine with a local bridge, no Electron or provider.
test('设置页离线切换、刷新期间保存、重开和超时保留，不发送生成请求', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-local-'))
  const store = prefs(path.join(dir, 'config.json'), {})
  const catalog = createChoices(path.join(dir, 'cache.json'), () => new Promise(() => {}), 120)
  const { e, model } = setup({ read: () => ({ ...start('测试作品'), pending: [], id: 'test' }) })
  const calls = []
  e.bridge.run = async (op, a) => {
    if (op === 'location') return { dir, custom: false }
    calls.push(op)
    assert.equal(a.id, 'test')
    switch (op) {
      case 'usage':
        return []
      case 'settings':
        return { ...store.snapshot(a.id), choices: {}, detected: {} }
      case 'configure':
        store.save(a.id, a.config, a.version)
        return store.snapshot(a.id)
      case 'models':
        return catalog.refresh(a.type, a.exe)
      default:
        throw Error(op)
    }
  }
  const src = fs
    .readFileSync(path.join(__dirname, '../src/main.tsx'), 'utf8')
    .split('createRoot(document.')[0]
  const js = ts.transpileModule(src + '\nexport { Settings, App }', {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText
  let state = [],
    index = 0,
    mount = false
  const hooks = {
    useState: (v) => {
      const i = index++
      if (mount) state[i] = v
      return [
        state[i],
        (value) => {
          state[i] = typeof value === 'function' ? value(state[i]) : value
        },
      ]
    },
    useEffect: (f) => {
      if (mount) f()
    },
  }
  const moduleExports = {}
  const termsExports = {}
  const termsJs = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/terms.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  new Function('exports', termsJs)(termsExports)
  const dependencies = {
    './model': model,
    './engine': e,
    './paper': { PaperShell: () => null, ChapterBadge: () => null },
    './terms': termsExports,
    './progress': {},
    './revision': {},
    './quality': {},
    './workflow17': {},
    './policy.mjs': require('../src/policy.mjs'),
    './style.css': {},
    react: hooks,
  }
  let shortcut
  const win = {
    addEventListener: (event, fn) => {
      if (event === 'keydown') shortcut = fn
    },
    removeEventListener: () => {},
  }
  const doc = {}
  new Function('exports', 'require', 'window', 'document', js)(
    moduleExports,
    (id) => dependencies[id] || require(id),
    win,
    doc,
  )
  e.init = async () => {}
  e.S.page = 'settings'
  mount = true
  moduleExports.App()
  const render = (first = false) => {
    mount = first
    index = 0
    return moduleExports.Settings()
  }
  const open = async () => {
    render(true)
    await new Promise((r) => setImmediate(r))
  }
  function all(node, type) {
    if (Array.isArray(node)) return node.flatMap((n) => all(n, type))
    if (!node?.props) return []
    return [
      ...(node.type === type ? [node.props] : []),
      ...all(node.props.children, type),
      ...all(node.props.right, type),
    ]
  }
  const selects = () => all(render(), 'select')
  const choose = (i, value) => {
    const field = selects()[i]
    assert(!field.disabled)
    assert(all(field.children, 'option').some((o) => o.value === value))
    field.onChange({ target: { value } })
  }
  const save = () =>
    all(render(), 'button')
      .find((b) => b.id === 'saveConnections')
      .onClick()
  await open()
  choose(2, 'codex')
  choose(1, 'agy')
  choose(0, 'agy')
  choose(1, 'gemini-helium')
  choose(2, 'medium')
  await save()
  assert.equal(store.load('test').plan.model, 'gemini-helium')
  assert.deepEqual(calls, ['settings', 'usage', 'configure'])
  await open()
  assert.equal(selects()[2].value, 'medium')
  const refresh = { props: all(render(), 'section')[0] }
  const findRefresh = (node) =>
    Array.isArray(node)
      ? node.map(findRefresh).find(Boolean)
      : node?.props?.children === '读取可用模型'
        ? node.props
        : node?.props
          ? findRefresh(node.props.children)
          : null
  const waiting = findRefresh(refresh).click()
  for (const [i, id] of ['gemini-4-neon', 'gemini-4-neon', 'gpt-6.3-astra'].entries()) {
    choose(i * 3 + 1, id)
    choose(i * 3 + 2, 'high')
  }
  render()
  shortcut({ ctrlKey: true, key: 's', preventDefault() {} })
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(store.load('test').review.effort, 'high')
  await waiting
  assert(all(render(), 'small').some((n) => JSON.stringify(n.children)?.includes('读取超时')))
  await open()
  assert.deepEqual(
    selects()
      .slice(0, 9)
      .map((n) => n.value),
    ['agy', 'gemini-4-neon', 'high', 'agy', 'gemini-4-neon', 'high', 'codex', 'gpt-6.3-astra', 'high'],
  )
  assert(!calls.includes('ask'))
})
