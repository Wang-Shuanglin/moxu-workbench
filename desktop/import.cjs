const fs = require('node:fs'),
  path = require('node:path')
const { randomUUID } = require('node:crypto')
const card = (group, title, text, chapter = 0, source = '', status = '') => ({
  id: randomUUID(),
  group,
  title,
  text: text.trim(),
  chapter,
  source,
  status,
})
function start(title) {
  if (!title.trim()) throw Error('请填写书名')
  return {
    title: title.trim(),
    volume: '第一卷',
    cards: [],
    latest: 0,
    version: 0,
    revision: 0,
    updated: Date.now(),
    limits: {
      min: 0,
      max: 0,
      ban: '',
      dialogueMin: 0,
      dialogueMax: 0,
      singleTitle: false,
      englishWhitelist: '',
      contextBudget: 19000,
      strictWordCount: false,
    },
    allow: ['人物', '道具', '世界', '伏笔', '大纲', '情节', '规则', '前文'],
    pins: [],
    omit: [],
    next: '',
    rounds: 2,
    draft: null,
    log: [],
    chapters: [],
    archive: [],
    warnings: [],
  }
}

// Only process the chosen folder and known text formats. Never follow links.
function readBook(folder) {
  const dir = fs.realpathSync(folder),
    b = start(path.basename(dir))
  const excluded =
    /^(?:\.|node_modules$|backups?|history$|legacy|archive$|published-original|备份|历史|旧版|旧稿|存档|草稿备份)/i
  if (excluded.test(path.basename(dir))) throw Error('请选择当前作品根目录，跳过历史与备份目录')
  const types = ['人物', '伏笔', '道具', '情节', '世界', '规则', '大纲', '笔记']
  let total = 0,
    files = 0
  function visit(current, depth) {
    if (depth > 8) throw Error('目录层级过深，请只选择一本作品的文件夹')
    for (const item of fs
      .readdirSync(current, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))) {
      if (item.isSymbolicLink() || excluded.test(item.name)) continue
      const file = path.join(current, item.name),
        rel = path.relative(dir, file).split(path.sep).join('/')
      if (item.isDirectory()) {
        visit(file, depth + 1)
        continue
      }
      if (!item.isFile() || !/\.(txt|md)$/i.test(item.name)) continue
      const size = fs.statSync(file).size
      total += size
      if (++files > 10000 || size > 8 * 1024 * 1024 || total > 128 * 1024 * 1024)
        throw Error('导入内容过大，请拆分文件或减少资料范围')
      const text = fs
        .readFileSync(file, 'utf8')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n?/g, '\n')
        .trim()
      if (!text) continue
      if (text.includes('\uFFFD') || text.includes('\0')) throw Error('请将文本转为 UTF-8 再导入：' + rel)
      const name = path.parse(item.name).name
      const chapter = name.match(/^第\s*(\d+)\s*章[\s：:、._-]*(.*)$/)
      if (chapter) {
        const n = Number(chapter[1])
        const lines = text.split('\n')
        const heading = lines[0].match(/^#*\s*第\s*(\d+)\s*章[\s：:、._-]*(.*)$/)
        if (heading && Number(heading[1]) !== n) throw Error('文件名与首行章号不一致：' + rel)
        const title = chapter[2].trim() || heading?.[2].trim() || '未命名'
        const body = (heading ? lines.slice(1).join('\n') : text).trim()
        if (!body) throw Error('章节没有正文：' + rel)
        const volume =
          rel.includes('/') && !['正文', '章节'].includes(rel.split('/').at(-2))
            ? rel.split('/').at(-2)
            : b.volume
        b.chapters.push({
          n,
          title,
          body,
          summary: body.length > 280 ? body.slice(0, 138) + ' … ' + body.slice(-138) : body,
          volume,
          source: rel,
        })
      } else {
        const group =
          types.find((g) => rel.split('/').includes(g) || name.startsWith(g)) ||
          (/卷纲|outline|plan/i.test(name) ? '大纲' : '笔记')
        const title = name.replace(new RegExp('^' + group + '[ 　：:._-]+'), '').trim() || name
        b.cards.push(card(group, title, text, 0, rel))
      }
    }
  }
  visit(dir, 0)
  b.chapters.sort((x, y) => x.n - y.n)
  if (b.chapters.some((c, i) => c.n !== i + 1)) throw Error('章节缺失或重号，请从第 1 章开始连续编号')
  if (!b.chapters.length && !b.cards.length) throw Error('请选择含有 UTF-8 TXT 或 Markdown 文件的作品文件夹')
  b.latest = b.chapters.length
  if (b.latest) {
    b.volume = b.chapters.at(-1).volume
    b.warnings.push('章节将作为定稿导入。摘要取自原文首尾，可在总览补充重要事实。')
  } else b.warnings.push('未发现“第N章 标题.txt”或 Markdown 正文，已按资料识别。')
  return b
}
module.exports = { start, readBook, card }
