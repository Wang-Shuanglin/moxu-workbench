const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { readBook } = require('../desktop/import.cjs')
const fixture = () => fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-import-'))
test('通用导入保留原文、卷次和设定，跳过历史目录', () => {
  const root = fixture()
  for (const d of ['第一卷', '第二卷', '备份', '人物']) fs.mkdirSync(path.join(root, d))
  const put = (name, text) => fs.writeFileSync(path.join(root, name), text)
  put('第一卷/第1章 山雨.txt', '第1章 山雨\r\n\r\n小鱼在屋檐下等雨停。')
  put('第二卷/第2章 窗.md', '# 第2章 窗\n\n有人推开窗。')
  put('备份/第1章 旧稿.txt', '不应导入')
  put('人物/小鱼.md', '旅行者')
  const b = readBook(root)
  assert.equal(b.latest, 2)
  assert.equal(b.volume, '第二卷')
  assert.equal(b.chapters[0].body, '小鱼在屋檐下等雨停。')
  assert.equal(b.cards[0].group, '人物')
  assert.equal(b.cards[0].title, '小鱼')
  assert(!JSON.stringify(b).includes('不应导入'))
  assert.throws(() => readBook(path.join(root, '备份')), /根目录/)
})
test('拒绝缺章、重复章号和空章节', () => {
  const root = fixture()
  fs.writeFileSync(path.join(root, '第2章 树.txt'), '树叶飘落。')
  assert.throws(() => readBook(root), /缺失或重号/)
  fs.writeFileSync(path.join(root, '第1章 风.txt'), '第1章 风\n')
  assert.throws(() => readBook(root), /没有正文/)
  fs.writeFileSync(path.join(root, '第1章 风.txt'), '起风了。')
  fs.writeFileSync(path.join(root, '第1章 风声.md'), '起风了。')
  assert.throws(() => readBook(root), /重号/)
})
