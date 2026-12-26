const test = require('node:test'),
  assert = require('node:assert/strict')
const path = require('node:path'),
  fs = require('node:fs'),
  http = require('node:http'),
  os = require('node:os')
const { readBook, start, card } = require('../desktop/import.cjs')
const { Shelf, unpack } = require('../desktop/store.cjs')
const { ask, prefs, notionSync } = require('../desktop/services.cjs')
function shelf(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-'))
  const s = new Shelf(dir)
  t.after(() => s.close())
  return s
}
function draft(s, changes = []) {
  const b = s.read(),
    d = {
      n: b.latest + 1,
      title: '测试',
      body: '测试内容',
      summary: '新事实',
      next: '接上章',
      stage: '待审核',
      noChanges: !changes.length,
      changes,
    }
  return s.save({ draft: d }, b.revision)
}
test('空白作品只保存人工定稿，索引可恢复，重复确认无效', (t) => {
  const s = shelf(t),
    book = start('样例')
  book.cards.push(card('道具', '书签', '6 张'))
  const b = s.create(book)
  assert.throws(() => s.finish(1, b.revision, false))
  const rev = draft(s, [{ ...b.cards[0], text: '5 张' }])
  assert.equal(s.read().cards[0].text, '6 张')
  const a = s.finish(1, rev, true)
  assert.equal(a.cards[0].text, '5 张')
  assert.equal(a.pending.length, 1)
  assert.throws(() => s.finish(1, rev, true))
  s.db.exec("DELETE FROM lookup WHERE key='ch1'")
  s.close()
  s.open(b.id)
  assert.equal(s.verify().latest, 1)
  assert.equal(s.search('测试内容').length, 1)
  assert.equal(s.read().cards[0].text, '5 张')
  const backed = s.export()
  const restored = s.create(unpack(backed))
  assert.equal(restored.latest, 1)
  assert.deepEqual(restored.pending, [])
  assert.equal(s.verify().next, '接上章')
  assert.equal(s.rollback(restored.versions.at(-1).id).latest, 0)
  assert.equal(s.read().cards[0].text, '6 张')
  assert.equal(s.read().archive.at(-1).type, '待复核')
})
test('变更残缺时整笔撤回，不写正文与总览', (t) => {
  const s = shelf(t)
  s.create(start('示例'))
  const rev = draft(s, [{ title: '缺失记录' }])
  assert.throws(() => s.finish(1, rev, false))
  assert.equal(s.read().latest, 0)
  assert.equal(s.chapters().length, 0)
})
test('修改后需核对，重复的变更合并前不可提交', (t) => {
  const s = shelf(t)
  s.create(start('变更'))
  const item = card('人物', '同一人', '进城')
  const rev = draft(s, [item, card('人物', '同一人', '出城')])
  assert.throws(() => s.finish(1, rev, false), /合并/)
  const next = s.save({ draft: { ...s.meta().draft, stale: true, changes: [item] } }, rev)
  assert.throws(() => s.finish(1, next, false), /人工审核/)
  assert.equal(s.read().cards.length, 0)
  assert.equal(s.chapters().length, 0)
})
test('早期章节事实偏离快照时禁止续写和定稿', (t) => {
  const s = shelf(t)
  s.create(start('偏差'))
  s.finish(1, draft(s), false)
  s.finish(2, draft(s), false)
  const rev = draft(s)
  s.db.exec("UPDATE chapter SET summary='被替换' WHERE n=1")
  assert.throws(() => s.verify(), /历史正文/)
  assert.throws(() => s.finish(3, rev, false), /历史正文/)
  assert.throws(() => unpack(s.export()), /备份内容/)
})
test('示例书导入和跨书隔离',t=>{
 const s=shelf(t),b=s.create(require('../desktop/demo.cjs').demo())
 assert.equal(b.latest,2)
 assert(s.search('钟摆').length>0)
 const blank=s.create(start('空白新书'))
 assert.equal(blank.latest,0)
 assert.equal(s.search('钟摆').length,0)
 s.open(b.id)
 assert.equal(s.finish(3,draft(s),false).latest,3)
 assert.equal(s.verify().latest,3)
})
test('模拟 API 两种格式和明文远程地址拒绝', async (t) => {
  const server = http.createServer((req, res) => {
    let buff = ''
    req.on('data', (x) => (buff += x))
    req.on('end', () => {
      const b = JSON.parse(buff)
      res.end(
        JSON.stringify(
          req.url === '/v1/responses'
            ? { output: [{ content: [{ text: b.input }] }] }
            : { choices: [{ message: { content: b.messages[1].content } }] },
        ),
      )
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  for (const type of ['responses', 'chat']) {
    const response = await ask(
      { type, url: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'stub' },
      '测试',
      new AbortController().signal,
    )
    assert.equal(response, '测试')
  }
  await assert.rejects(
    ask({ type: 'chat', model: 'stub', url: 'http://example.com' }, '测试', new AbortController().signal),
  )
})
test('模拟 Notion 分段、失败续传及重复检测', async (t) => {
  const s = shelf(t)
  s.create(start('示例'))
  s.finish(1, draft(s, [{ title: '阶段', group: '情节', text: '一'.repeat(40000) }]), true)
  const job = s.read().pending[0],
    cfg = { enabled: true, key: 'mock', target: '0'.repeat(32) }
  let page = null,
    blocks = [],
    n = 0
  const prior = global.fetch
  t.after(() => (global.fetch = prior))
  global.fetch = async (url, o) => {
    const body = JSON.parse(o.body || '{}')
    let data = {}
    if (o.method === 'POST') {
      assert(!page)
      page = data = { id: 'p', child_page: { title: body.properties.title.title[0].text.content } }
    } else if (o.method === 'PATCH') {
      if (++n === 2) throw Error('断网')
      blocks.push(
        ...body.children.map((x) => ({
          paragraph: { rich_text: [{ plain_text: x.paragraph.rich_text[0].text.content }] },
        })),
      )
    } else data = { results: url.includes('/p/') ? blocks : page ? [page] : [] }
    return { ok: true, json: async () => data }
  }
  await assert.rejects(notionSync(s, cfg, job))
  assert.equal(s.read().pending.length, 1)
  assert.equal(s.verify().latest, 1)
  await notionSync(s, cfg, job)
  assert.equal(s.read().pending.length, 0)
  assert.equal(blocks.length, 48)
})
