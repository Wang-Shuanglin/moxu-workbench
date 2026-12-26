const ts = require('typescript'),
  fs = require('fs'),
  path = require('path')
function setup(s, ask, src = path.resolve(__dirname, '../src')) {
  const calls = []
  const mx = {
    run: async (op, args) => {
      switch (op) {
        case 'chapter':
          return s.chapter(args.n)
        case 'save':
          return s.save(args.patch, args.revision)
        case 'verify':
          return s.verify()
        case 'finish':
          return s.finish(args.n, args.revision, false)
        case 'ask':
          calls.push(args)
          return ask(args)
        default:
          throw Error(op)
      }
    },
  }
  function load(file, dep) {
    const e = {},
      body = ts.transpileModule(fs.readFileSync(path.join(src, file + '.ts'), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      }).outputText
    new Function('exports', 'require', 'window', 'localStorage', 'setTimeout', body)(
      e,
      (id) => (id === './policy.mjs' ? require('../src/policy.mjs') : dep),
      { mx },
      {},
      () => {},
    )
    return e
  }
  const model = load('model'),
    e = load('engine', model)
  e.S.b = s.read()
  e.S.config = { write: { type: 'agy' }, review: { type: 'codex' }, plan: { type: 'agy' } }
  return { e, model, calls }
}
module.exports = { setup }
