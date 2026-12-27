const { qualityBlock, applied, ledgerScan, prepareNext } = require('../src/policy.mjs')
const fs = require('node:fs'),
  path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { zipSync, unzipSync, strToU8, strFromU8 } = require('fflate')
const { gzipSync, gunzipSync } = require('node:zlib')
const { card } = require('./import.cjs')
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const corpus = (rows) => hash(rows.map((c) => [c.n, c.title, c.body, c.summary, c.volume, c.source || '']))
function ledgerSeal(b) {
  return hash([b.latest, b.seal, b.cards, b.next, b.handoff, b.ledgerReport])
}
function verifyLedger(b) {
  if (b.ledgerSeal && b.ledgerSeal !== ledgerSeal(b))
    throw Error('台账或衔接资料校验失败，已停止续写，请核对备份')
}
function refreshLedger(b, ch) {
  if (!b.ledgerSeal && !b.ledgerReport) return
  b.handoff = prepareNext(b, ch)
  b.ledgerSeal = ledgerSeal(b)
}
function atomic(file, bytes) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    fs.writeFileSync(tmp, bytes, { flush: true })
    fs.renameSync(tmp, file)
  } catch (e) {
    try {
      fs.unlinkSync(tmp)
    } catch {}
    throw e
  }
}
function safe(s) {
  return s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 72)
}
function pack(b, chapters, archive, versions = [], workflows = []) {
  const data = {
    '墨序.json': strToU8(JSON.stringify({ format: 1, b, chapters, archive, versions, workflows })),
  }
  for (const c of chapters)
    data['正文/第' + c.n + '章 ' + safe(c.title) + '.txt'] = strToU8(
      '第' + c.n + '章 ' + c.title + '\n\n' + c.body,
    )
  data['总览.md'] = strToU8(
    b.cards
      .map((c) => '## ' + c.group + ' · ' + c.title + ' ' + (c.status || '') + '\n\n' + c.text)
      .join('\n\n'),
  )
  data['事实索引.md'] = strToU8(
    chapters.map((c) => '## 第' + c.n + '章 ' + c.title + '\n\n' + c.summary).join('\n\n'),
  )
  return zipSync(data, { level: 4 })
}
function unpack(bytes) {
  const entry = unzipSync(bytes, { filter: (f) => f.name === '墨序.json' && f.originalSize < 400000000 })[
    '墨序.json'
  ]
  if (!entry) throw Error('未找到墨序恢复清单')
  const { format, b, chapters, archive, versions, workflows = [] } = JSON.parse(strFromU8(entry))
  if (
    format !== 1 ||
    !b?.title ||
    !Array.isArray(b.cards) ||
    !Array.isArray(chapters) ||
    !Array.isArray(archive) ||
    !Array.isArray(versions) ||
    !Array.isArray(workflows) ||
    workflows.some((w) => !Number.isInteger(w?.n) || w.n < 1 || w.n > b.latest || !Array.isArray(w.runs)) ||
    chapters.length !== b.latest ||
    chapters.some((c, i) => c.n !== i + 1 || !c.body || !c.summary) ||
    (b.corpusSeal && b.corpusSeal !== corpus(chapters))
  )
    throw Error('备份内容不完整')
  return { ...b, title: b.title + ' · 恢复', chapters, archive, versions, workflows }
}
function indexEntries(b, chapters) {
  return [
    ...chapters.map((c) => ({
      key: 'ch' + c.n,
      title: '第' + c.n + '章 ' + c.title,
      body: c.summary + '\n' + c.body,
    })),
    ...b.cards.map((c) => ({ key: c.id, title: c.title, body: c.text })),
  ]
}
class Shelf {
  constructor(dir) {
    this.dir = dir
    fs.mkdirSync(dir, { recursive: true })
    this.id = null
  }
  open(id) {
    if (!/^[\da-f-]{36}$/.test(id) || !fs.existsSync(path.join(this.dir, id, 'work.db')))
      throw Error('作品不存在')
    if (id !== this.id) {
      this.close()
      this.folder = path.join(this.dir, id)
      this.db = new DatabaseSync(path.join(this.folder, 'work.db'))
      this.id = id
      this.db.exec('PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000')
    }
    return this
  }
  close() {
    this.db?.close()
    this.db = null
    this.id = null
  }
  list() {
    const items = []
    for (const id of fs.readdirSync(this.dir).filter((x) => /^[\da-f-]{36}$/.test(x))) {
      const file = path.join(this.dir, id, 'work.db')
      if (!fs.existsSync(file)) continue
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        const row = db.prepare('SELECT value FROM meta').get()
        if (!row) continue
        const b = JSON.parse(row.value)
        items.push({
          id,
          title: b.title,
          updated: b.updated,
          latest: b.latest,
          stage: b.draft?.stage,
          words: db.prepare('SELECT sum(length(body)) AS words FROM chapter').get().words || 0,
          volume: b.volume,
        })
      } finally {
        db.close()
      }
    }
    return items.sort((a, b) => b.updated - a.updated)
  }
  create(data) {
    verifyLedger(data)
    const { chapters, archive, versions = [], workflows = [], ...b } = data
    const id = randomUUID(),
      folder = path.join(this.dir, id)
    fs.mkdirSync(folder)
    const db = new DatabaseSync(path.join(folder, 'work.db'))
    try {
      db.exec(
        "CREATE TABLE meta(value TEXT); CREATE TABLE chapter(n INTEGER PRIMARY KEY,title,body,summary,volume,source);CREATE TABLE archive(data); CREATE TABLE snapshot(id INTEGER PRIMARY KEY,n,stamp,label,data);CREATE TABLE pending(version INTEGER PRIMARY KEY, n, error);CREATE VIRTUAL TABLE lookup USING fts5(key UNINDEXED,title,body,tokenize='trigram');",
      )
    } finally {
      db.close()
    }
    this.open(id)
    b.id = id
    b.updated = Date.now()
    if (b.latest && !b.seal)
      b.seal = hash({
        n: b.latest,
        title: chapters.at(-1).title,
        body: chapters.at(-1).body,
        summary: chapters.at(-1).summary,
        volume: chapters.at(-1).volume,
        source: chapters.at(-1).source || '',
      })
    this.tx(() => {
      this.db.prepare('INSERT INTO archive VALUES(?)').run(JSON.stringify(archive))
      for (const c of chapters) this.put(c)
      for (const w of workflows) this.storeRuns(w.n, w.runs, w.versions)
      b.corpusSeal = corpus(this.chapters())
      for (const s of versions)
        this.db
          .prepare('INSERT INTO snapshot(n,stamp,label,data) VALUES(?,?,?,?)')
          .run(s.n, s.stamp, s.label, gzipSync(JSON.stringify(s.state)))
      this.index(b)
      this.persist(b)
      this.snapshot(b, b.latest ? '导入作品' : '创建作品')
    })
    this.backup()
    return this.read()
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      fn()
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  put(c) {
    this.db
      .prepare('INSERT INTO chapter VALUES(?,?,?,?,?,?)')
      .run(c.n, c.title, c.body, c.summary, c.volume, c.source || '')
  }
  meta() {
    return JSON.parse(this.db.prepare('SELECT value FROM meta').get().value)
  }
  chapters() {
    return this.db.prepare('SELECT * FROM chapter ORDER BY n').all()
  }
  chapter(n) {
    return this.db.prepare('SELECT * FROM chapter WHERE n=?').get(n)
  }
  // Keep the chapter's review history out of prompts, search and per-keystroke saves.
  hasRuns() {
    return !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workflow'").get()
  }
  storeRuns(n, runs = [], versions = []) {
    if (!runs?.length && !versions?.length) return
    this.db.exec('CREATE TABLE IF NOT EXISTS workflow(n INTEGER PRIMARY KEY,data BLOB NOT NULL)')
    this.db.prepare('INSERT INTO workflow VALUES(?,?)').run(n, gzipSync(JSON.stringify({ runs, versions })))
  }
  chapterRuns(n) {
    return this.workflow(n).runs
  }
  workflow(n) {
    const row = this.hasRuns() && this.db.prepare('SELECT data FROM workflow WHERE n=?').get(n)
    const x = row ? JSON.parse(gunzipSync(row.data)) : []
    return Array.isArray(x) ? { runs: x, versions: [] } : x
  }
  workflows() {
    return this.hasRuns()
      ? this.db
          .prepare('SELECT n FROM workflow ORDER BY n')
          .all()
          .map((w) => ({ n: w.n, ...this.workflow(w.n) }))
      : []
  }
  archive() {
    return JSON.parse(this.db.prepare('SELECT data FROM archive').get().data)
  }
  read() {
    const b = this.meta()
    return {
      ...b,
      chapters: this.db
        .prepare('SELECT n,title,summary,volume,source,length(body) words FROM chapter ORDER BY n')
        .all(),
      archive: this.archive().map(({ text, ...info }) => info),
      versions: this.db.prepare('SELECT id,n,stamp,label FROM snapshot ORDER BY id DESC').all(),
      pending: this.db.prepare('SELECT * FROM pending ORDER BY version').all(),
      backed: this.backupUsable(b),
    }
  }
  persist(b) {
    this.db.exec('DELETE FROM meta')
    b.revision++
    b.updated = Date.now()
    this.db.prepare('INSERT INTO meta VALUES(?)').run(JSON.stringify(b))
  }
  save(patch, rev) {
    const b = this.meta()
    if (b.revision !== rev) throw Error('数据版本已改变，请重新打开作品')
    verifyLedger(b)
    for (const key of [
      'cards',
      'next',
      'draft',
      'limits',
      'pins',
      'omit',
      'allow',
      'rounds',
      'strategy',
      'requestLimit',
      'volume',
      'log',
      'title',
    ])
      if (key in patch) b[key] = patch[key]
    this.tx(() => {
      if (patch.cards || 'next' in patch) refreshLedger(b, this.chapter(b.latest))
      if (patch.cards) this.index(b)
      this.persist(b)
    })
    return b.revision
  }
  index(b) {
    this.db.exec('DELETE FROM lookup')
    const add = this.db.prepare('INSERT INTO lookup VALUES(?,?,?)')
    for (const e of indexEntries(b, this.chapters())) add.run(e.key, e.title, e.body)
    b.indexVersion = b.version
  }
  search(query) {
    const q = query.trim().slice(0, 150)
    if (!q) return []
    const cols = 'SELECT key,title,body FROM lookup WHERE '
    const rows =
      [...q].length >= 3
        ? this.db
            .prepare(cols + 'lookup MATCH ? ORDER BY rank LIMIT 60')
            .all('"' + q.replaceAll('"', '""') + '"')
        : this.db
            .prepare(cols + 'instr(lower(title),lower(?))>0 OR instr(lower(body),lower(?))>0 LIMIT 60')
            .all(q, q)
    return rows.map((r) => {
      const i = Math.max(0, r.body.toLowerCase().indexOf(q.toLowerCase()) - 40)
      return { key: r.key, title: r.title, excerpt: r.body.slice(i, i + 155) }
    })
  }
  snapshot(b, label) {
    const state = { ...b, log: [] }
    this.db
      .prepare('INSERT INTO snapshot(n,stamp,label,data) VALUES(?,?,?,?)')
      .run(b.latest, Date.now(), label, gzipSync(JSON.stringify(state)))
  }
  backupPath(b) {
    return path.join(this.folder, '快照-' + b.version + '.zip')
  }
  readBackup(b) {
    const copy = unpack(fs.readFileSync(this.backupPath(b)))
    verifyLedger(copy)
    if (
      copy.id !== b.id ||
      copy.version !== b.version ||
      copy.latest !== b.latest ||
      (b.corpusSeal && corpus(copy.chapters) !== b.corpusSeal)
    )
      throw Error('快照与当前作品或定稿不一致')
    return copy
  }
  backupUsable(b) {
    try {
      this.readBackup(b)
      return true
    } catch {
      return false
    }
  }
  backup() {
    const b = this.meta()
    atomic(this.backupPath(b), pack(b, this.chapters(), this.archive(), [], this.workflows()))
  }
  export() {
    const versions = this.db
      .prepare('SELECT * FROM snapshot')
      .all()
      .map(({ data, ...s }) => ({ ...s, state: JSON.parse(gunzipSync(data)) }))
    return pack(this.meta(), this.chapters(), this.archive(), versions, this.workflows())
  }
  checkChapters(b, cs) {
    verifyLedger(b)
    if (cs.length !== b.latest || cs.some((c, i) => c.n !== i + 1 || !c.body || !c.summary))
      throw Error('正文或事实摘要不完整，请先从快照恢复')
    if (b.seal && b.seal !== hash(cs.at(-1))) throw Error('末章内容与定稿不一致，请核对快照')
    let seal = b.corpusSeal
    if (!seal && b.latest && fs.existsSync(this.backupPath(b))) {
      const baseline = this.readBackup(b)
      seal = corpus(baseline.chapters)
    }
    if (seal && seal !== corpus(cs)) throw Error('历史正文或摘要与定稿不一致，请核对快照')
  }
  verify() {
    const b = this.meta(),
      cs = this.chapters()
    this.checkChapters(b, cs)
    const rows = this.db.prepare('SELECT key,title,body FROM lookup ORDER BY rowid').all()
    if (!b.corpusSeal || b.indexVersion !== b.version || hash(rows) !== hash(indexEntries(b, cs)))
      this.tx(() => {
        b.corpusSeal = corpus(cs)
        this.index(b)
        this.persist(b)
      })
    const result = this.read()
    if (!result.backed) {
      const file = this.backupPath(b)
      // A damaged or misplaced archive can still contain irreplaceable material.
      // Preserve the original bytes before replacing it with a verified local copy.
      if (fs.existsSync(file)) {
        fs.copyFileSync(
          file,
          path.join(this.folder, '待核对快照-' + b.version + '-' + randomUUID() + '.zip'),
          fs.constants.COPYFILE_EXCL,
        )
      }
      this.backup()
      this.readBackup(b)
      result.backed = true
      result.backupRepaired = true
    }
    return result
  }
  finish(n, revision, sync) {
    const b = this.meta(),
      d = b.draft
    if (!d || b.revision !== revision || b.latest + 1 !== n || d.n !== n)
      throw Error('此稿已更新或定稿，请重新核对')
    if (
      d.auto ||
      d.pendingStep ||
      d.accepted?.length ||
      d.stale ||
      !d.body.trim() ||
      !d.title.trim() ||
      !d.summary.trim() ||
      d.stage !== (d.workflow18 ? '待定稿' : '待审核')
    )
      throw Error('请完成标题、正文、情节摘要及人工审核')
    if (!d.changes?.length && !d.noChanges) throw Error('请确认本章无总览变化，或补充待更新内容')
    if (b.limits?.strictWordCount) {
      const len = d.body.replace(/\s/g, '').length
      if (b.limits.min && len < b.limits.min)
        throw Error('已开启字数严格校验：当前 ' + len + ' 字，低于下限 ' + b.limits.min + ' 字')
      if (b.limits.max && len > b.limits.max)
        throw Error('已开启字数严格校验：当前 ' + len + ' 字，超出上限 ' + b.limits.max + ' 字')
    }
    const blocked = qualityBlock(d)
    if (blocked) throw Error(blocked)
    const chapters = this.chapters()
    this.checkChapters(b, chapters)
    const scan = ledgerScan({ ...b, chapters })
    const hard = scan.findings.find((x) => x.stop)
    if (hard) throw Error(hard.message + ' · ' + hard.label)
    const written = []
    const c = {
      n,
      body: d.body.trim(),
      title: d.title.trim(),
      summary: d.summary.trim(),
      volume: b.volume,
      source: '墨序',
    }
    this.tx(() => {
      this.put(c)
      const seen = new Set()
      for (const u of applied(d)) {
        if (!u.title?.trim() || !u.text?.trim()) throw Error('变更项目需要名称和内容')
        const key = u.group + '·' + u.title.trim()
        if (seen.has(key) || (u.id && seen.has(u.id)))
          throw Error('同一条记录有多项修改，请先合并：' + u.title)
        seen.add(key)
        if (u.id) seen.add(u.id)
        const old = b.cards.find((x) => x.id === u.id)
        if (b.cards.some((x) => x.id !== u.id && x.title.trim() === u.title.trim() && x.group === u.group))
          throw Error('已有同名资料，请合并并选择更新已有记录：' + u.title)
        if (old && old.group !== u.group) throw Error('记录类型已变，请重新选择对应资料')
        const change = card(u.group, u.title, u.text, n, '第' + n + '章', u.status || '')
        if (u.group === '伏笔' && 'due' in u)
          change.due = Number.isSafeInteger(u.due) && u.due > 0 ? u.due : null
        if (old) {
          const { trail = [], ...previous } = old
          Object.assign(old, { ...change, id: old.id, trail: [...trail, previous] })
        } else b.cards.push(change)
        written.push({
          id: old?.id || change.id,
          title: change.title,
          group: change.group,
          action: old ? '更新' : '新增',
          status: change.status,
        })
      }
      b.latest = n
      const { runs, versions = [], history, ...content } = d
      const legacy = (history || [])
        .filter(
          (h) =>
            ![...versions.map((v) => v.content), content].some(
              (v) => v.title === h.title && v.body === h.body,
            ),
        )
        .reverse()
        .map((h) => ({ content: h, label: '旧版正文', legacy: true, stamp: h.stamp }))
      const archiveVersions = [...legacy, ...versions, { content, label: '最终定稿', stamp: Date.now() }]
      this.storeRuns(n, runs, archiveVersions)
      b.auditTrail = {
        ...b.auditTrail,
        [n]: {
          audit: d.audit || 'unknown',
          versionCount: archiveVersions.length,
          at: Date.now(),
          ...(d.runs?.length ? { runCount: d.runs.length } : {}),
        },
      }
      b.version++
      b.seal = hash(this.chapter(n))
      b.corpusSeal = corpus(this.chapters())
      b.next = d.next || ''
      b.draft = null
      b.omit = []
      b.log = []
      b.ledgerReport = {
        n,
        checked: scan.checked,
        written,
        rejected: d.changes.filter((x) => x.decision === '拒绝').map((x) => x.title),
        warnings: scan.findings,
        author: (d.authorNotes || []).length,
      }
      refreshLedger(b, c)
      this.index(b)
      this.persist(b)
      const stored = this.meta()
      verifyLedger(stored)
      const rows = this.db.prepare('SELECT key,title,body FROM lookup ORDER BY rowid').all()
      if (
        stored.ledgerSeal !== b.ledgerSeal ||
        stored.handoff?.n !== n + 1 ||
        hash(this.chapter(n)) !== b.seal ||
        hash(rows) !== hash(indexEntries(stored, this.chapters())) ||
        written.some((x, i) => {
          const r = stored.cards.find((y) => y.id === x.id)
          return (
            !r ||
            r.chapter !== n ||
            r.title !== x.title ||
            r.text !== applied(d)[i].text.trim() ||
            r.group !== x.group ||
            r.status !== x.status
          )
        })
      )
        throw Error('定稿回读校验失败，已撤销本次提交')
      this.snapshot(b, '定稿 · ' + c.title)
      if (sync) this.db.prepare('INSERT INTO pending VALUES(?,?,?)').run(b.version, n, '等待同步')
    })
    try {
      this.backup()
    } catch (e) {
      throw Error('本章已定稿，快照文件待补齐。请重开作品后核验：' + e.message)
    }
    return this.verify()
  }
  rollback(id) {
    const record = this.db.prepare('SELECT * FROM snapshot WHERE id=?').get(id)
    if (!record) throw Error('找不到快照')
    const old = this.meta(),
      b = JSON.parse(gunzipSync(record.data))
    verifyLedger(b)
    if (b.latest > old.latest || (b.seal && hash(this.chapter(b.latest)) !== b.seal))
      throw Error('该快照属于其他写作分支，请从对应 ZIP 恢复为副本')
    const prefix = this.chapters().slice(0, b.latest)
    if (b.corpusSeal && b.corpusSeal !== corpus(prefix)) throw Error('该快照与本书历史章节不一致')
    b.corpusSeal = corpus(prefix)
    atomic(path.join(this.folder, '回滚前-' + Date.now() + '.zip'), this.export())
    const arc = this.archive()
    for (const c of this.chapters().filter((c) => c.n > b.latest))
      arc.push({
        title: '第' + c.n + '章 ' + c.title,
        type: '待复核',
        text: c.body,
        rel: '回滚前 · ' + old.version,
      })
    if (old.draft)
      arc.push({
        title: old.draft.title || '未完成稿',
        text: old.draft.body,
        type: '待复核',
        rel: '回滚前 · ' + old.version,
      })
    b.id = this.id
    b.version = old.version + 1
    b.revision = old.revision
    b.title = old.title
    if (b.auditTrail) {
      b.auditTrail = Object.fromEntries(
        Object.entries(b.auditTrail).filter(([k]) => Number(k) <= b.latest),
      )
    }
    this.tx(() => {
      this.db.prepare('UPDATE archive SET data=?').run(JSON.stringify(arc))
      if (this.hasRuns()) this.db.prepare('DELETE FROM workflow WHERE n>?').run(b.latest)
      this.db.prepare('DELETE FROM chapter WHERE n>?').run(b.latest)
      this.db.exec('DELETE FROM pending')
      if (!b.latest && (b.ledgerSeal || b.ledgerReport)) {
        b.handoff = null
        b.ledgerReport = null
        b.ledgerSeal = ledgerSeal(b)
      } else {
        refreshLedger(b, this.chapter(b.latest))
      }
      this.index(b)
      this.persist(b)
      this.snapshot(b, '回滚')
    })
    this.backup()
    return this.read()
  }
}
module.exports = { Shelf, unpack, atomic, safe, hash }
