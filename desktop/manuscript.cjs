const fs = require('node:fs')
const path = require('node:path')
const { zipSync, strToU8 } = require('fflate')
const { safe, atomic } = require('./store.cjs')

function selectText(shelf, options) {
  const b = shelf.meta()
  const { scope, format, from, to, volume, revision, n } = options
  if (revision !== b.revision || b.id !== options.id) throw Error('作品已变化，请重新选择导出范围')
  if (!['txt', 'docx'].includes(format)) throw Error('请选择 TXT 或 Word')
  const draft = scope === 'draft'
  let rows
  if (draft) {
    if (!b.draft?.body?.trim() || n !== b.draft.n) throw Error('没有可导出的当前草稿')
    rows = [b.draft]
  } else {
    rows = shelf.chapters()
    shelf.checkChapters(b, rows)
    switch (scope) {
      case 'all':
        break
      case 'chapter':
        rows = rows.filter((c) => c.n === n)
        break
      case 'volume':
        rows = rows.filter((c) => c.volume === volume)
        break
      case 'range':
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to > b.latest || from > to)
          throw Error('请核对定稿章节范围')
        rows = rows.slice(from - 1, to)
        break
      default:
        throw Error('不支持的导出范围')
    }
  }
  if (!rows.length) throw Error('所选范围没有定稿章节')
  const chapters = rows.map((c) => ({
    n: c.n,
    heading: '第' + c.n + '章 ' + (c.title?.trim() || '未命名'),
    body: c.body.replace(/\r\n?/g, '\n'),
  }))
  const first = chapters[0],
    last = chapters.at(-1)
  const label = chapters.length === 1 ? first.heading : '第' + first.n + '-' + last.n + '章'
  const name = safe([b.title, scope === 'volume' ? volume : '', label].filter(Boolean).join('_'))
    .replace(/[\x00-\x1f]/g, '')
    .slice(0, 110)
  return { chapters, format, draft, filename: name + '_' + (draft ? '未定稿' : '已定稿') + '.' + format }
}

const xml = (s) =>
  s
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const ns = 'http://schemas.openxmlformats.org/'
const word = ns + 'wordprocessingml/2006/main'
const rel = ns + 'officeDocument/2006/relationships/'
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const relationship = (type, target) =>
  header +
  '<Relationships xmlns="' +
  ns +
  'package/2006/relationships"><Relationship Id="rId1" Type="' +
  rel +
  type +
  '" Target="' +
  target +
  '"/></Relationships>'
function para(text, heading = false, page = false) {
  const style = heading
    ? '<w:pPr><w:pStyle w:val="Heading1"/>' + (page ? '<w:pageBreakBefore/>' : '') + '</w:pPr>'
    : ''
  return (
    '<w:p>' +
    style +
    '<w:r><w:t xml:space="preserve">' +
    xml(text).replaceAll('\t', '</w:t><w:tab/><w:t xml:space="preserve">') +
    '</w:t></w:r></w:p>'
  )
}
function encode({ format, chapters }) {
  if (format === 'txt')
    return Buffer.from(
      chapters
        .map((c) => c.heading + '\n\n' + c.body)
        .join('\n\n\n')
        .replaceAll('\n', '\r\n'),
      'utf8',
    )
  const data = {}
  const add = (name, text) => (data[name] = strToU8(text))
  add(
    '[Content_Types].xml',
    header +
      '<Types xmlns="' +
      ns +
      'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
  )
  add('_rels/.rels', relationship('officeDocument', 'word/document.xml'))
  add('word/_rels/document.xml.rels', relationship('styles', 'styles.xml'))
  add(
    'word/styles.xml',
    header +
      '<w:styles xmlns:w="' +
      word +
      '">' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="100" w:line="360" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="360"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style></w:styles>',
  )
  const body = chapters
    .map(
      (c, i) =>
        para(c.heading, true, i > 0) +
        c.body
          .split('\n')
          .map((t) => para(t))
          .join(''),
    )
    .join('')
  add(
    'word/document.xml',
    header +
      '<w:document xmlns:w="' +
      word +
      '"><w:body>' +
      body +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
  )
  return zipSync(data, { level: 4 })
}
async function saveText({ getShelf, options, choose, confirm, protectedDirs }) {
  const initial = selectText(getShelf(), options)
  const dest = await choose(initial.filename, initial.format)
  if (!dest) return false
  if (path.extname(dest).toLowerCase() !== '.' + initial.format) throw Error('请保留所选格式的文件扩展名')
  if (initial.draft && !path.basename(dest).includes('未定稿')) throw Error('草稿文件名请保留“未定稿”标记')
  const parent = fs.realpathSync(path.dirname(dest))
  for (const dir of protectedDirs) {
    if (!fs.existsSync(dir)) continue
    const relative = path.relative(fs.realpathSync(dir), parent)
    if (!relative || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..'))
      throw Error('请在原始书稿和书库之外选择导出位置')
  }
  if (fs.existsSync(dest) && !(await confirm(dest))) return false
  // Recheck after both native dialogs. Nothing from the renderer is used as body text.
  const current = selectText(getShelf(), options)
  try {
    atomic(dest, encode(current))
  } catch (e) {
    if (['EPERM', 'EBUSY', 'EACCES'].includes(e.code))
      throw Error('文件被占用或没有写入权限。请关闭已打开的文档，或选择其他位置。')
    throw e
  }
  return { count: current.chapters.length, name: path.basename(dest) }
}
module.exports = { selectText, encode, saveText }
