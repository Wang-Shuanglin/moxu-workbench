const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { Shelf, unpack } = require('../desktop/store.cjs')
const { start } = require('../desktop/import.cjs')
const { selectText, encode, saveText } = require('../desktop/manuscript.cjs')
const { unzipSync, strFromU8 } = require('fflate')
const { setup } = require('./workflow-helper.cjs')
function fixture(t, count = 31) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-export-'))
  const s = new Shelf(path.join(dir, 'books'))
  t.after(() => s.close())
  const book = start('海面 & 星空')
  for (let n = 1; n <= count; n++)
    book.chapters.push({
      n,
      title: '光 <' + n + '>',
      body: '  甲 & 乙，\n\n\t“海面” 🌊 ' + n,
      summary: '禁止导出摘要',
      volume: n <= 10 ? '首卷' : '次卷',
      source: '导入',
    })
  book.latest = count
  book.archive = [{ type: '待复核', title: '归档', text: '禁止导出历史' }]
  book.draft = {
    title: '远行',
    stage: '待审核',
    n: count + 1,
    body: '新的草稿。',
    report: '禁止导出报告',
    notes: [],
    summary: '待确认摘要',
    changes: [],
    next: '不导出计划',
    history: [],
    stale: false,
  }
  const b = s.create(book)
  const opt = (scope, opts = {}) => ({
    scope,
    format: 'txt',
    id: s.id,
    revision: s.meta().revision,
    ...opts,
  })
  return { s, b, dir, opt }
}
test('正文只取有效定稿，卷、范围、单章、当前草稿相互隔离，Word 使用可编辑段落和分页标题', (t) => {
  const { s, b, opt } = fixture(t)
  const pick = (...args) => selectText(s, opt(...args))
  const all = pick('all')
  assert.equal(all.chapters.length, 31)
  assert.equal(pick('volume', { volume: '次卷' }).chapters.length, 21)
  assert.deepEqual(
    pick('range', { from: 9, to: 11 }).chapters.map((c) => c.n),
    [9, 10, 11],
  )
  assert.deepEqual(
    pick('chapter', { n: 2 }).chapters.map((c) => c.n),
    [2],
  )
  const txt = encode(all).toString('utf8')
  assert(!/草稿|禁止导出|不导出/.test(txt))
  assert(txt.includes('甲 & 乙，\r\n\r\n\t“海面” 🌊'))
  const draft = pick('draft', { n: 32 })
  assert.match(draft.filename, /未定稿\.txt$/)
  assert.equal(encode(draft).toString(), '第32章 远行\r\n\r\n新的草稿。')
  const doc = unzipSync(encode(pick('all', { format: 'docx' })))
  const word = strFromU8(doc['word/document.xml'])
  assert.equal(word.match(/w:pageBreakBefore/g).length, 30)
  assert.equal(word.match(/Heading1/g).length, 31)
  assert.match(word, /光 &lt;31&gt;/)
  assert.match(word, /甲 &amp; 乙/)
  assert(!/草稿|禁止导出/.test(word))
  for (const o of [
    { scope: 'range', from: 1, to: 32 },
    { scope: 'range', from: 5, to: 3 },
    { scope: 'draft', n: 31 },
    { scope: 'all', id: 'other' },
    { scope: 'all', revision: 0 },
    { scope: 'chapter', n: 32 },
    { scope: 'archive' },
  ])
    assert.throws(() => pick(o.scope, o))
  assert.equal(s.read().revision, b.revision)
})
test('取消、拒绝覆盖、文件版本变化和书库保护均不写入', async (t) => {
  const { s, dir, opt } = fixture(t)
  const dest = path.join(dir, '样稿.txt')
  const args = {
    getShelf: () => s,
    options: opt('all'),
    choose: async () => dest,
    confirm: async () => false,
    protectedDirs: [s.dir],
  }
  assert.equal(await saveText({ ...args, choose: async () => null }), false)
  assert(!fs.existsSync(dest))
  await assert.rejects(saveText({ ...args, choose: async () => path.join(s.folder, '误操作.txt') }), /书库/)
  await assert.rejects(saveText({ ...args, options: opt('draft', { n: 32 }) }), /未定稿/)
  fs.writeFileSync(dest, '保留')
  assert.equal(await saveText(args), false)
  assert.equal(fs.readFileSync(dest, 'utf8'), '保留')
  assert.equal((await saveText({ ...args, confirm: async () => true })).count, 31)
  const old = fs.readFileSync(dest, 'utf8')
  await assert.rejects(
    saveText({
      ...args,
      confirm: async () => {
        s.save({ next: '更新' }, s.meta().revision)
        return true
      },
    }),
    /作品已变化/,
  )
  assert.equal(fs.readFileSync(dest, 'utf8'), old)
})
test('Word 占用目标文件时保护旧稿且不遗留临时正文', async (t) => {
  const { s, dir, opt } = fixture(t)
  const dest = path.join(dir, '旧文档.docx')
  fs.writeFileSync(dest, '旧文件')
  const before = fs.readdirSync(dir)
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === dest) throw Object.assign(Error('locked'), { code: 'EBUSY' })
    return rename(from, to)
  })
  await assert.rejects(
    saveText({
      getShelf: () => s,
      options: opt('all', { format: 'docx' }),
      choose: async () => dest,
      confirm: async () => true,
      protectedDirs: [s.dir],
    }),
    /文件被占用/,
  )
  assert.equal(fs.readFileSync(dest, 'utf8'), '旧文件')
  assert.deepEqual(fs.readdirSync(dir), before)
})
test('跳过审核时保留作者确认，定稿和重开后记录可追溯，回滚不混入旧章', async (t) => {
  const { s, b, opt } = fixture(t)
  const { e, calls } = setup(s)
  assert.equal(e.statusOf(b, b.chapters[0]).audit, '审稿记录未知')
  assert.equal(e.statusOf(b).audit, '已有报告 · 版本未知')
  e.patchDraft({ body: '重写后的第32章。' })
  e.submit(true)
  assert.equal(e.statusOf(e.S.b).state, '待确认')
  assert.equal(e.statusOf(e.S.b).audit, '已跳过 AI 审核')
  await e.flush()
  assert.throws(() => s.finish(32, s.meta().revision, false))
  e.patchDraft({ stale: false }, false)
  await e.finish(false)
  assert.equal(s.meta().latest, 31)
  e.patchDraft({ noChanges: true }, false)
  await e.finish(false)
  assert.equal(calls.length, 0)
  assert.equal(s.meta().latest, 32)
  const id = s.id
  s.close()
  s.open(id)
  const saved = s.verify()
  assert.equal(e.statusOf(saved, saved.chapters.at(-1)).audit, '已跳过 AI 审核')
  assert.equal(selectText(s, opt('all')).chapters.length, 32)
  assert.equal(unpack(s.export()).auditTrail[32].audit, 'skipped')
  const rolled = s.rollback(b.versions[0].id)
  assert.equal(rolled.latest, 31)
  assert(!rolled.auditTrail?.[32])
  assert(
    !encode(selectText(s, opt('all')))
      .toString()
      .includes('重写后的'),
  )
  const rev = s.save({ draft: { ...b.draft, body: '另一版正文', noChanges: true } }, rolled.revision)
  s.finish(32, rev, false)
  const text = encode(selectText(s, opt('all'))).toString()
  assert(!text.includes('重写后的') && text.includes('另一版正文'))
})
test('仅审稿请求一次且不改稿，编辑后旧报告失效，采纳意见待手动清空，最终入库只发生一次', async (t) => {
  const { s, b } = fixture(t, 0)
  const { e, calls } = setup(s, () =>
    JSON.stringify({ report: '需核对', issues: [{ message: '用词检查' }] }),
  )
  await e.reviewOnly()
  assert.deepEqual(
    calls.map((x) => x.role),
    ['review'],
  )
  assert.equal(e.S.b.draft.body, b.draft.body)
  assert.equal(e.S.b.draft.summary, b.draft.summary)
  assert.equal(e.statusOf(e.S.b).audit, 'AI 已审')
  e.patchDraft({ accepted: e.reviewItems(e.S.b).map((x) => x.key) }, false)
  e.patchDraft({ body: '新正文' })
  assert.equal(e.statusOf(e.S.b).audit, '旧报告已过期')
  assert.match(e.finishBlock(e.S.b.draft), /已采纳/)
  e.patchDraft({ accepted: [], stale: false, stage: '待审核', noChanges: true }, false)
  await Promise.all([e.finish(false), e.finish(false)])
  assert.equal(s.read().chapters.length, 1)
  assert.equal(s.meta().auditTrail[1].audit, 'outdated')
  assert.equal(calls.length, 1)
})
