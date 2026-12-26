const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { Shelf, unpack } = require('../desktop/store.cjs'),
  { start } = require('../desktop/import.cjs')
function shelf(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-archive-test-'))
  const s = new Shelf(d)
  t.after(() => s.close())
  const b = s.create(start('渡口'))
  s.save(
    {
      draft: {
        n: 1,
        title: '渡口',
        body: '江面起雾。',
        changes: [],
        summary: '起雾',
        noChanges: true,
        stage: '待审核',
      },
    },
    b.revision,
  )
  s.finish(1, s.meta().revision, false)
  return s
}
for (const problem of ['损坏', '错书', '缺失'])
  test('快照' + problem + '时先核验原库，再补齐并验证恢复', (t) => {
    const s = shelf(t),
      b = s.meta(),
      file = s.backupPath(b),
      draft = { n: 2, body: '尚未定稿' }
    const prior = fs.readFileSync(file)
    s.save({ draft }, b.revision)
    let bad
    if (problem === '错书') bad = Buffer.from(shelf(t).export())
    if (problem === '损坏') bad = Buffer.from('partial-write')
    if (bad) fs.writeFileSync(file, bad)
    else fs.renameSync(file, file + '.off')
    assert.equal(s.read().backed, false)
    assert.equal(s.verify().backed, true)
    const restored = unpack(fs.readFileSync(file))
    assert.equal(restored.id, b.id)
    assert.deepEqual(restored.draft, draft)
    assert.equal(restored.chapters[0].body, '江面起雾。')
    assert.deepEqual(restored.workflows, unpack(prior).workflows)
    s.verify()
    const copies = fs.readdirSync(s.folder).filter((f) => f.startsWith('待核对快照-'))
    assert.equal(copies.length, bad ? 1 : 0)
    if (bad) assert.deepEqual(fs.readFileSync(path.join(s.folder, copies[0])), bad)
  })
test('正文与快照均损坏时阻断自动重建，保留异常文件', (t) => {
  const s = shelf(t),
    file = s.backupPath(s.meta())
  const bytes = Buffer.from('broken')
  fs.writeFileSync(file, bytes)
  s.db.exec("UPDATE chapter SET body='意外修改' WHERE n=1")
  assert.throws(() => s.verify(), /末章/)
  assert.deepEqual(fs.readFileSync(file), bytes)
})
test('修改台账和下一章目标时保留之前的健康快照', (t) => {
  const s = shelf(t),
    b = s.meta(),
    file = s.backupPath(b),
    prior = fs.readFileSync(file)
  s.save({ next: '寻找船夫', cards: [] }, b.revision)
  assert(s.verify().backed)
  assert.deepEqual(fs.readFileSync(file), prior)
})
