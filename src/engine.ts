import {
  tickets,
  ledgerScan,
  prepareNext,
  pendingAuthor,
  factName,
  qualityBlock,
  updatedTickets,
  severity,
  category,
  applied,
  needsDecision,
  matchesEvidence,
  risky,
  rounds,
  strategy,
  conflicts,
  keyOf,
} from './policy.mjs'
import { context, askText, extract, count, groups, localReview, uid, newDraft } from './model'
export const bridge = (window as any).mx
export const run = (op, a = {}) => bridge.run(op, a)
export const S: any = {
  page: 'home',
  books: [],
  b: null,
  config: {},
  detected: {},
  theme: localStorage.theme || 'light',
  group: '大纲',
  reading: null,
  modal: null,
  msg: '',
  busy: '',
  saving: false,
  focus: false,
  side: '任务',
  last: '',
  query: '',
  results: [],
  step: 0,
  follow: localStorage.moxuFollow !== 'no',
  live: null,
  flow: null,
  notice: '',
  detached: false,
  inspect: false,
}
let listener = () => {},
  toastTimer,
  saveTimer,
  serial = Promise.resolve(),
  pending = {},
  generation = 0
export const bind = (f) => {
  listener = f
}
export const set = (p: any = {}) => {
  Object.assign(S, p)
  listener()
}
export const call = (op, args = {}) => run(op, { ...args, id: S.b.id })
export function toast(msg) {
  clearTimeout(toastTimer)
  set({ msg })
  toastTimer = setTimeout(() => set({ msg: '' }), 4400)
}
export function error(e) {
  toast(
    String(e?.message || e)
      .replace(/^.*?Error: /, '')
      .slice(0, 380),
  )
}
export function guard(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(error)
}
function invalidate(d) {
  return {
    destination: 'write',
    supplement: null,
    audit: d.report || d.audit === 'outdated' ? 'outdated' : 'none',
    noChanges: false,
  }
}
export function saveAuthor() {
  const d = S.b.draft,
    input = d.authorInput
  if (S.busy || S.lock || !input?.text?.trim()) return
  const note = {
    id: input.id || uid(),
    source: '作者',
    quote: input.quote || '',
    message: input.text.trim(),
    stamp: Date.now(),
    closed: false,
  }
  if (note.quote && !d.body.includes(note.quote)) return toast('原文已变化，请重新关联')
  const rows = d.authorNotes || []
  patchDraft(
    {
      authorNotes: input.id ? rows.map((x) => (x.id === input.id ? note : x)) : [...rows, note],
      authorInput: null,
    },
    false,
  )
}
export function closeAuthor(id, closed) {
  const d = S.b.draft
  if (S.busy || S.lock) return
  patchDraft({ authorNotes: d.authorNotes.map((x) => (x.id === id ? { ...x, closed } : x)) }, false)
}
function parseSupplement(text, key) {
  const obj = extract(text),
    d = S.b.draft
  if (!Array.isArray(obj?.findings) || obj.findings.length > 80) throw Error('补查格式错误，原资料已保留')
  const seen = new Set()
  const rows = obj.findings
    .map((x) => {
      if (
        !['人物', '道具', '伏笔', '情节', '世界'].includes(x?.group) ||
        ['title', 'text', 'quote', 'reason'].some((k) => typeof x[k] !== 'string' || !x[k].trim()) ||
        !matchesEvidence(d, x)
      )
        throw Error('补查格式或原文依据不符，原资料已保留')
      const k = factName(x)
      if (seen.has(k)) throw Error('补查有重复资料，请重新补查')
      seen.add(k)
      const prior = d.changes.find((c) => factName(c) === k)
      if (prior?.decision === '拒绝' || prior?.text.trim() === x.text.trim()) return null
      return {
        id: uid(),
        title: x.title.trim(),
        group: x.group,
        text: x.text.trim(),
        quote: x.quote.trim(),
        reason: x.reason.trim(),
      }
    })
    .filter(Boolean)
  patchDraft({ versions: versionList(d, '台账补查前'), supplement: { key, rows }, editBatch: null }, false)
}
export function decideSupplement(id, include) {
  if (S.busy || S.lock) return
  const b = S.b,
    d = b.draft,
    s = d.supplement,
    x = s?.rows.find((r) => r.id === id)
  if (!x || x.decision) return
  if (include && d.changes.some((c) => c.decision === '拒绝' && factName(c) === factName(x)))
    return toast('已拒绝该变化，请先在总览核对中更改决定，或略过建议')
  const patch: any = {
    supplement: {
      ...s,
      rows: s.rows.map((r) => (r.id === id ? { ...r, decision: include ? '已列入待核对' : '略过' } : r)),
    },
  }
  if (include) {
    if (!matchesEvidence(d, x)) return toast('正文已变化，请重新补查')
    const prior = d.changes.find((r) => factName(r) === factName(x)),
      old = b.cards.find((r) => factName(r) === factName(x))
    const change = {
      ...(prior || old),
      id: prior?.id || old?.id || uid(),
      title: prior?.title || old?.title || x.title,
      group: x.group,
      text: x.text,
      quote: x.quote,
      status: prior?.status || old?.status || '',
      decision: '待核对',
      suggested: true,
      manual: false,
    }
    patch.versions = versionList(d, '补入资料前')
    patch.changes = prior ? d.changes.map((c) => (c === prior ? change : c)) : [...d.changes, change]
  }
  patchDraft(patch, false)
}
export function statusOf(b, chapter = null) {
  const d = b.draft,
    saved = chapter && b.auditTrail?.[chapter.n]
  const audit = chapter ? saved?.audit : d?.audit || (d?.stale && d?.report ? 'outdated' : 'unknown')
  const label =
    {
      ai: 'AI 已审',
      external: '已导入审稿报告',
      skipped: '已跳过 AI 审核',
      none: '未审稿',
      outdated: '旧报告已过期',
    }[audit] || (!chapter && d?.report ? '已有报告 · 版本未知' : '审稿记录未知')
  return {
    state: chapter
      ? '已定稿'
      : d?.auto || d?.pendingStep
        ? '处理中'
        : d?.stage === '待审核'
          ? d.destination === 'review' && !d.report && d.audit !== 'skipped'
            ? '待审核'
            : '待确认'
          : '草稿',
    audit: label,
    hint: chapter
      ? ''
      : S.live && b === S.b
        ? '进行中 · ' + S.busy
        : d?.auto
          ? '待继续' + autoLabel(d)
          : d?.pendingStep
            ? '任务待恢复'
            : d?.accepted?.length
              ? '已采纳未执行'
              : d?.stale
                ? '待重新核对'
                : '',
  }
}
export function finishBlock(d) {
  if (d.auto || d.pendingStep) return '请继续未完成的任务，或转为手动'
  if (d.accepted?.length) return '请执行已采纳意见，或清空选择'
  if (!d.title.trim() || !d.body.trim()) return '请补齐标题和正文'
  if (!d.summary.trim()) return '请填写本章情节摘要'
  const issue =
    qualityBlock(d) || (S.b?.draft === d && ledgerScan(S.b).findings.find((x) => x.stop)?.message)
  if (issue) return issue
  if (d.stale || d.stage !== '待审核') return '请重新核对正文与总览'
  return ''
}
function invalidatedReferences(d) {
  return {
    ...invalidate(d),
    reviewKey: null,
    changesKey: null,
    factsVersion: null,
    stale: true,
    stage: '草稿',
    ignored: [],
    accepted: [],
    checks: [],
    auto: null,
    pendingStep: '',
    changes: d.changes.map((c) => ({ ...c, suggested: true, decision: '待核对' })),
    tickets: tickets(d).map((t) => ({ ...t, status: '待核对', evidence: '' })),
  }
}
export function edit(p) {
  if (S.lock) return
  const d = S.b?.draft
  if (S.live && !('draft' in p) && Object.keys(p).some((k) => k !== 'log'))
    return toast('本章任务进行中，停止后可修改资料')
  if (d && !('draft' in p) && ['cards', 'allow', 'pins', 'omit', 'limits', 'volume'].some((k) => k in p)) {
    if (
      d.body &&
      (d.report || d.summary || d.changes.length || d.stage === '待审核' || d.auto || d.pendingStep)
    ) {
      p = {
        ...p,
        draft: {
          ...d,
          ...invalidatedReferences(d),
          versions: versionList(d, '调整资料前'),
          textVersion: (d.textVersion || 0) + 1,
        },
      }
    }
  }
  Object.assign(S.b, p)
  if (S.b.handoff && (p.cards || 'next' in p))
    S.b.handoff = prepareNext(S.b, { n: S.b.latest, body: S.b.handoff.tail, summary: S.b.handoff.summary })
  Object.assign(pending, p)
  set({ saving: true })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => flush().catch(error), 450)
}
export function patchDraft(p, manual = true) {
  const d = S.b.draft
  if (!d) return
  const bodyChange = manual && ['body', 'title', 'goal', 'outline'].some((k) => k in p && p[k] !== d[k])
  const batch = bodyChange
    ? '正文与规划'
    : manual && 'remark' in p
      ? '写作要求'
      : ('summary' in p || 'next' in p || 'changes' in p) && !S.live
        ? '总览核对'
        : ''
  if (batch && !p.versions && (d.body || d.goal || d.summary)) {
    if (!d.editBatch || d.editBatch.name !== batch || Date.now() - d.editBatch.at > 45000)
      p.versions = versionList(d, '修改' + batch + '前')
    p.editBatch = { name: batch, at: Date.now() }
  }
  if (bodyChange) {
    if ('goal' in p && d.outline && !p.outline) p.outline = { ...d.outline, aim: p.goal }
    p.reviewKey = null
    p.changesKey = null
    p.tickets = tickets(d).map((x) => ({ ...x, status: '待核对', evidence: '' }))
    if (d.changes.length) p.changes = d.changes.map((c) => ({ ...c, suggested: true, decision: '待核对' }))
    if (d.runs?.length && d.runs.at(-1).state !== 'done' && !d.runs.at(-1).dismissed)
      p.runs = dismissedRuns(d)
    p.auto = null
    p.stopReason = ''
    Object.assign(p, invalidate(d))
    p.textVersion = (d.textVersion || 0) + 1
    p.checks = []
    p.ignored = []
    p.pendingStep = ''
    if (d.stage === '待审核' || d.report || d.changes.length || d.summary) {
      p.stale = true
      p.stage = '草稿'
    }
  }
  if ('changes' in p) p.noChanges = false
  if (p.stale === false && p.factsVersion === undefined && !p.auto && !S.live)
    p.factsVersion = p.textVersion ?? d.textVersion ?? 0
  edit({ draft: { ...d, ...p } })
}
export async function flush() {
  clearTimeout(saveTimer)
  const task = async () => {
    if (!Object.keys(pending).length) return
    const delta = structuredClone(pending)
    pending = {}
    try {
      S.b.revision = await call('save', { patch: delta, revision: S.b.revision })
    } catch (e) {
      pending = { ...delta, ...pending }
      throw e
    }
    if (!Object.keys(pending).length) set({ saving: false })
  }
  serial = serial.then(task, task)
  await serial
}
export async function init() {
  bridge.closing(
    guard(async () => {
      if (S.lock) return toast('正在处理章节，请稍候')
      generation++
      await run('cancel')
      await flush()
      await run('quit')
    }),
  )
  bridge.refresh(
    guard(async (id) => {
      if (S.b?.id === id) {
        const b = await call('open')
        if (S.b?.id === id) {
          S.b.pending = b.pending
          set()
        }
      }
    }),
  )
  const books = await run('list')
  set({ books })
  const id = books.find((x) => x.id === localStorage.last)?.id || books[0]?.id
  if (id) await openBook(id)
  else set({ page: 'shelf' })
}
export async function openBook(id) {
  if (S.busy || S.lock) return toast('请先结束当前任务')
  await flush()
  const b = await run('open', { id })
  const { config, detected, version: configVersion } = await run('settings', { id })
  localStorage.last = id
  set({
    b,
    config,
    detected,
    configVersion,
    completion: null,
    live: null,
    flow: null,
    notice: '',
    inspect: false,
    page: 'home',
    modal: null,
    query: '',
    results: [],
    group: '大纲',
    reading: null,
    side: '任务',
    last: '',
    pick: null,
    focus: false,
    idea: '',
    term: '',
  })
}
let readSeq = 0
export async function go(page) {
  readSeq++
  if (S.lock) return
  if (page === 'shelf') {
    if (S.busy) return toast('请先结束当前任务')
    await flush()
    set({ books: await run('list') })
  }
  if (page === 'review' && !S.b?.draft) return toast('请先撰写本章')
  if (page === 'write' && !S.b?.draft) return resume(false)
  if (page === 'final' && !S.b?.draft && S.b?.latest) return read(S.b.latest)
  if (page === 'review' && !S.b.draft.body.trim() && !S.live) return toast('本章尚无正文，请先撰写')
  if (S.live && page !== S.page) S.detached = true
  set({
    page,
    reading: null,
    modal: null,
    focus: false,
    inspect: !!S.live || !!S.b?.draft?.pendingStep || !!S.b?.draft?.auto,
  })
}
export async function read(n) {
  if (S.live) S.detached = true
  const book = S.b,
    seq = ++readSeq
  const reading = await call('chapter', { n })
  if (book !== S.b || seq !== readSeq) return
  if (!reading) return toast('尚无对应定稿')
  set({ reading, page: 'final', modal: null, focus: false, inspect: false })
}
export async function verify() {
  await flush()
  const fresh = await call('verify')
  set({ b: fresh })
  return fresh
}
export function draftPage(d) {
  if (!d?.body?.trim()) return 'write'
  if (
    d.pendingStep ||
    d.auto?.at ||
    d.accepted?.length ||
    (d.destination !== 'final' && (d.authorInput?.text?.trim() || pendingAuthor(d).length))
  )
    return 'review'
  if (d.destination === 'final') return 'final'
  return d.stage === '待审核' ? 'review' : 'write'
}
export async function resume(auto = true) {
  if (S.lock || S.busy) return
  set({ lock: true, completion: null })
  let b
  try {
    b = await verify()
  } finally {
    set({ lock: false })
  }
  if (b.draft) {
    set({
      page: draftPage(b.draft),
      inspect: !!(
        b.draft.pendingStep ||
        b.draft.auto?.at ||
        (b.draft.runs?.length && b.draft.runs.at(-1).state !== 'done' && !b.draft.runs.at(-1).dismissed)
      ),
      reading: null,
      modal: null,
      side: b.draft.runs?.length && b.draft.runs.at(-1).state !== 'done' ? '进度' : '任务',
    })
    return toast('核验完成，已恢复第 ' + b.draft.n + ' 章，保留已有内容')
  }
  edit({ draft: newDraft(b) })
  set({ page: 'write', reading: null, side: '任务', modal: null, focus: false })
  await flush()
  if (auto && S.config.write?.type && S.config.write.type !== 'off') await pipeline()
  else toast(auto ? '已核验上章。可开始手写或连接撰写 AI。' : '已就绪，可直接写作')
}
export async function finish(next) {
  if (S.lock || S.busy) return
  const d = S.b.draft
  if (S.reading) return toast('已定稿章节只读，请先回到当前稿件')
  const blocked = finishBlock(d)
  if (blocked) return toast(blocked)
  if (!d.report && (!d.audit || d.audit === 'none')) patchDraft({ audit: 'skipped' }, false)
  set({ lock: true })
  try {
    await flush()
    const b = await call('finish', { revision: S.b.revision, n: d.n })
    const completion = {
      n: d.n,
      title: d.title,
      next: d.next,
      backed: b.backed,
      stats: applied(d).reduce((v, x) => ({ ...v, [x.group]: (v[x.group] || 0) + 1 }), {}),
      rejected: d.changes.length - applied(d).length,
      usage: budget(),
    }
    set({
      b,
      page: 'home',
      completion: next ? null : completion,
      modal: null,
      reading: null,
      focus: false,
      flow: null,
      notice: '',
      inspect: false,
    })
    toast('第 ' + b.latest + ' 章已定稿，资料和快照已保存')
  } finally {
    set({ lock: false })
  }
  if (next) await resume(true)
}
export async function search(query) {
  set({ query })
  const results = query.trim() ? await call('search', { query }) : []
  if (S.query === query) set({ results })
}
export function choose(id, on) {
  const b = S.b
  edit({
    pins: [...b.pins.filter((i) => i !== id), ...(on ? [id] : [])],
    omit: [...b.omit.filter((i) => i !== id), ...(on ? [] : [id])],
  })
}
export async function makePrompt(kind, remark = '', selection = '', job: any = null) {
  const b = S.b,
    d = b.draft
  const audit = kind === 'ledger'
  if (audit) kind = 'changes'
  const items = context(b, kind === 'plan' ? remark : '', kind).filter((c) => c.selected)
  const chunks = []
  for (const c of items) {
    let txt = c.text
    if (c.group === '前文') {
      if (c.pin || c.chapter === b.latest) {
        const ch = await call('chapter', { n: c.chapter })
        if (c.pin) txt = ch.body
        else txt += '\n结尾：' + ch.body.slice(kind === 'changes' ? -480 : -1000)
      }
    }
    if (job) job.refs.push({ group: c.group, title: c.title, chars: count(txt), pinned: !!c.pin })
    chunks.push(
      '【' +
        c.group +
        ' · ' +
        c.title +
        (['耗尽', '报废', '待回收', '已回收', '计划', '备选'].includes(c.status) ? ' · ' + c.status : '') +
        (kind === 'changes' && c.group !== '前文'
          ? ' · ID C' + (b.cards.findIndex((x) => x.id === c.id) + 1)
          : '') +
        '】\n' +
        txt,
    )
  }
  let quota =
    b.limits.min || b.limits.max
      ? '字数范围 ' + (b.limits.min || '不限') + ' 至 ' + (b.limits.max || '不限')
      : ''
  return [
    audit
      ? '核验总览有无遗漏或冲突。对照正文、正式资料和作者已列变化，禁止重复提议已经拒绝的项目。同一人物优先比对动态台账，保留长期人设。只返回 JSON {"findings":[{"group":"人物或道具或情节或伏笔或世界","title":"准确资料名","text":"补正后的完整记录","quote":"正文逐字原句","reason":"遗漏或冲突原因"}]}，没有问题时返回空数组。已有记录不要改名。'
      : askText[kind],
    kind === 'changes' && !audit
      ? '同一人物有长期人设和动态台账时只更新动态台账，保留长期人设。提交之前逐项自查时间地点、人物知情、库存消耗、伏笔及世界规则，补齐遗漏，合并重复记录。'
      : '',
    audit
      ? '待核对摘要和本章变更（待核对内容不作正式事实）：' +
        JSON.stringify([
          d.summary,
          d.changes.map(({ group, title, text, status, decision }) => ({
            group,
            title,
            text,
            status,
            decision,
          })),
        ])
      : '',
    b.handoff?.n === d?.n && d && kind !== 'changes' && ['write', 'review', 'revise'].includes(kind)
      ? '衔接上章末场景，核对所选资料中的在场人物、各自知情范围、库存、未决线索和揭露时机。仅凭正文和已给资料判断。'
      : '',
    '书名：' + b.title + '，' + b.volume + ' 第' + (b.latest + 1) + '章。' + quota,
    '本章目标：' + ((d?.goal ?? b.next) || '作者尚未指定'),
    d?.outline && kind !== 'changes' ? '作者本章规划（未发生）：\n' + planText(d.outline) : '',
    kind === 'review' && b.strategy === 'deep'
      ? '加严检查八个维度，尤其逐条对照前章状态与伏笔，引用具体资料和原句。'
      : '',
    kind === 'review' && d?.localizedQuote
      ? '优先核对这次局部修订及上下文，检查是否引入其他矛盾：' + d.localizedQuote
      : '',
    kind === 'review' && d?.body
      ? '本地连续性提醒，需结合全文独立判断：' +
        JSON.stringify(
          conflicts(b)
            .slice(0, 10)
            .map((x) => [x.title, x.chapter, x.reason]),
        )
      : '',
    '正式事实截至第' +
      b.latest +
      '章。近期状态优先于旧摘要。未定稿内容不可当作既有历史，未提供的资料不要猜测。',
    kind === 'changes'
      ? '只提取当前正文相对正式事实的实际变化。已有项照抄短编号和名称。不得把下章打算、推测、人物未知事项当成已发生或已知。'
      : '未来计划不能当作已发生事实。只处理本章，卷纲中的跨章目标不要在一章内全部兑现。',
    kind === 'review'
      ? '先看因果、空间、时间、库存和人物知情，再看角色动机、行文重复、节奏和章末吸引力。区分必须改的矛盾和风格偏好，不要为凑数提出意见。'
      : '',
    kind === 'review' && d?.checks?.length
      ? '复查上一轮要点，以现稿为准，已经改对的不再报错：' +
        d.checks.map((m, i) => i + 1 + '、' + m).join('；') +
        '。请在 recheck 中用对应序号逐条说明核对依据。'
      : '',
    '参考资料：',
    ...chunks,
    d?.body ? '当前草稿（未定稿）：\n' + d.title + '\n' + d.body : '',
    selection ? '需改写的原文：' + selection : '',
    remark ? '补充要求：' + remark : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}
function snapshot(d) {
  if (!d.body) return d.history
  return [{ body: d.body, title: d.title, stamp: Date.now() }, ...d.history].slice(0, 15)
}
export function applyBody(text, selection?) {
  const d = S.b.draft
  let body = text.trim().replace(/^[\x60]{3}[^\n]*\n|\n[\x60]{3}$/g, '')
  const m = body.match(/^#*\s*第\s*\d+\s*章[\s：:、.-]*([^\n]*)\n+/)
  let title = m?.[1] || d.title
  if (selection) {
    if (
      !body.trim() ||
      /^#*\s*第\s*\d+\s*章/m.test(body) ||
      body.length > Math.max(500, selection.text.length * 4)
    )
      throw Error('返回内容不像选段，请检查任务记录。原稿已保留。')
    if (d.body.slice(selection.start, selection.end) !== selection.text)
      throw Error('所选文字已改变，请重新选择')
    body = d.body.slice(0, selection.start) + body + d.body.slice(selection.end)
    title = d.title
  } else if (m) {
    if (Number(m[0].match(/\d+/)?.[0]) !== d.n)
      throw Error('返回章号与本章不符，未覆盖正文。请查看任务记录。')
    body = body.slice(m[0].length)
  }
  if (!body.trim() || (!selection && /^\s*#*\s*第\s*\d+\s*章/m.test(body)))
    throw Error('正文为空或出现多章，已保留原稿')
  if (body === d.body && title === d.title) return false
  const outdated = !!(d.summary || d.changes.length || d.next || d.noChanges)
  patchDraft(
    {
      versions: versionList(d, '更改正文前'),
      editBatch: null,
      reviewKey: null,
      changesKey: null,
      supplement: null,
      localizedQuote: selection ? selection.text : '',
      tickets: tickets(d).map((x) => ({ ...x, status: '待复审', evidence: '' })),
      body,
      title,
      stage: '草稿',
      history: snapshot(d),
      destination: 'write',
      textVersion: (d.textVersion || 0) + 1,
      audit: 'none',
      accepted: [],
      ignored: [],
      pendingStep: '',
      auto: null,
      checks: [],
      stopReason: '',
      report: '',
      notes: [],
      summary: d.summary,
      changes: d.changes.map((c) => ({ ...c, suggested: true, decision: '待核对' })),
      next: d.next,
      noChanges: false,
      stale: outdated,
    },
    false,
  )
}
export function parseResult(kind, text, selection?, source = 'external') {
  const obj = extract(text)
  if (kind === 'plan') {
    edit({ log: [...S.b.log, { text, stamp: Date.now(), request: S.idea || '' }].slice(-15) })
  } else if (kind === 'review') {
    if (
      !obj ||
      !Array.isArray(obj.issues) ||
      typeof obj.report !== 'string' ||
      !obj.report.trim() ||
      obj.issues.some((x) => typeof x?.message !== 'string' || !x.message.trim())
    )
      throw Error('审稿格式异常，未视作通过，请查看任务记录或重试')
    const notes = Array.isArray(obj?.issues)
      ? obj.issues
          .filter((x) => typeof x?.message === 'string')
          .map((x) => ({
            quote: String(x.quote || ''),
            message: x.message,
            severity: String(x.severity || '建议'),
            fresh: x.fresh === true,
            category: category(x),
            basis: typeof x.basis === 'string' ? x.basis : '',
          }))
      : []
    patchDraft(
      {
        versions: versionList(S.b.draft, '审稿前'),
        editBatch: null,
        reviewKey: null,
        tickets: updatedTickets(S.b.draft, notes),
        report: obj.report,
        notes,
        audit: source,
        stage: '待审核',
        destination: 'review',
        accepted: [],
        ignored: [],
      },
      false,
    )
    return notes
  } else if (kind === 'changes') {
    if (
      typeof obj?.summary !== 'string' ||
      !obj.summary.trim() ||
      !Array.isArray(obj.changes) ||
      obj.changes.some(
        (x) =>
          typeof x?.title !== 'string' || !x.title.trim() || typeof x.text !== 'string' || !x.text.trim(),
      )
    )
      throw Error('格式不符，请在返回结果中核对并手动补录')
    const changes = obj.changes
      .filter((x) => x?.title && x.text)
      .map((x) => {
        const short = typeof x.id === 'string' && /^C\d+$/.test(x.id)
        const byId = short ? S.b.cards[Number(x.id.slice(1)) - 1] : S.b.cards.find((c) => c.id === x.id)
        if (short && (!byId || byId.title !== x.title))
          throw Error('变更短编号与当前总览不符，请重新提取或手动核对')
        const byTitle = S.b.cards.find((c) => c.group === x.group && c.title === x.title)
        if (byId && (byId.group !== x.group || (byTitle && byId.id !== byTitle.id)))
          throw Error('总览变更的编号与名称冲突，请核对返回结果')
        const old = byId || byTitle
        return {
          id: old?.id || uid(),
          group: old?.group || (groups.includes(x.group) ? x.group : '情节'),
          title: String(x.title),
          text: String(x.text),
          status: String(x.status || old?.status || ''),
          ...(old?.due ? { due: old.due } : {}),
          quote: typeof x.quote === 'string' ? x.quote : '',
          suggested: true,
          decision: '待核对',
        }
      })
    if (
      new Set(changes.map((c) => c.group + '·' + c.title)).size !== changes.length ||
      new Set(changes.map((c) => c.id)).size !== changes.length
    )
      throw Error('同一条资料出现多次，请合并后再应用')
    const prior = S.b.draft
    patchDraft(
      {
        versions: versionList(prior, '提取变化前'),
        editBatch: null,
        changesKey: null,
        supplement: null,
        factsVersion: prior.textVersion || 0,
        summary: obj.summary,
        next: String(obj.next || prior.next || ''),
        changes,
      },
      false,
    )
  } else applyBody(text, selection)
}
const names = {
  goal: '准备本章目标',
  outline: '设计本章规划',
  plan: '梳理创作思路',
  write: '起草正文',
  selection: '改写选段',
  revise: '修订正文',
  review: '独立审稿',
  changes: '提取总览变化',
  ledger: '台账补查',
}
export const roleOf = (k) =>
  k === 'review'
    ? 'review'
    : k === 'plan' || k === 'outline' || k === 'goal' || k === 'changes' || k === 'ledger'
      ? 'plan'
      : 'write'
export function online(role) {
  return !!S.config[role]?.type && S.config[role].type !== 'off'
}
export function setFollow(value) {
  localStorage.moxuFollow = value ? 'yes' : 'no'
  set({ follow: value })
}
export function showTask() {
  const flow = S.flow
  if (!flow || !S.b?.draft || flow.book !== S.b.id || flow.n !== S.b.draft.n) return
  const review = flow.reviewPage
  set({
    page: flow.finalPage ? 'final' : review ? 'review' : 'write',
    focus: false,
    reading: null,
    modal: null,
    side: '进度',
    inspect: true,
    detached: false,
    notice: '',
  })
  if (typeof document !== 'undefined')
    requestAnimationFrame(() => document.querySelector('.flowPanel')?.scrollIntoView({ block: 'start' }))
}
let updateQueued = false
export function receiveProgress(ev) {
  const job = S.live
  if (
    !job ||
    job.ended ||
    ev.id !== job.book ||
    job.generation !== generation ||
    job.requestId !== ev.requestId ||
    job.n !== ev.n
  )
    return
  for (const k of ['model', 'effort', 'receipt', 'requested', 'requestedEffort', 'total', 'sent'])
    if (ev[k] != null) job[k] = ev[k]
  if (ev.phase && !job.output) job.phase = ev.phase
  if (typeof ev.delta === 'string' && ev.delta) {
    job.output += ev.delta
    job.lastOutput = Date.now()
    job.phase = '接收中'
  }
  if (!updateQueued) {
    updateQueued = true
    setTimeout(() => {
      updateQueued = false
      if (S.live) set()
    }, 100)
  }
}
bridge.progress?.(receiveProgress)
function beginStep(kind, token, remark, selection, mode) {
  const d = S.b.draft
  const start = Date.now(),
    prev = d.runs?.at(-1)
  const same = S.flow?.generation === token
  const resuming =
    (d.auto || d.pendingStep) && prev?.mode === mode && !prev?.dismissed && prev?.state !== 'done'
  const group = same ? S.flow.group : resuming && prev?.group ? prev.group : uid()
  const role = roleOf(kind),
    config = S.config[role] || {}
  const flow = same
    ? S.flow
    : { generation: token, group, start, n: d.n, book: S.b.id, reviewPage: S.page === 'review' }
  const recheck = kind === 'review' && !!(d.pendingStep || d.auto?.round || d.checks?.length)
  const requestedFixes = kind === 'revise' || kind === 'selection'
  const round = d.auto?.round || (d.pendingStep === 'review' ? 1 : 0)
  const label =
    kind === 'review'
      ? ['single', 'force'].includes(mode)
        ? '独立审稿'
        : recheck
          ? '复审'
          : '初审'
      : names[kind]
  const job: any = {
    book: S.b.id,
    n: d.n,
    group,
    generation: token,
    requestId: uid(),
    kind,
    role,
    mode,
    label,
    start,
    round: requestedFixes ? round + 1 : round,
    phase: '整理资料',
    goal: d.goal,
    remark: ['goal', 'review', 'changes'].includes(kind) ? '' : d.remark,
    selection: selection?.text,
    selectionStart: selection?.start,
    skipReview: !['single', 'force'].includes(mode) && !online('review'),
    requested: config.model || '工具默认',
    requestedEffort: config.effort || '默认',
    provider: config.type,
    output: '',
    refs: [],
    previous: kind === 'review' ? [...(d.checks || [])] : [],
    local: kind === 'review' ? localReview(S.b).problems : [],
    fixes: requestedFixes
      ? mode === 'chosen'
        ? reviewItems(S.b).filter((x) => d.accepted?.includes(x.key))
        : mode === 'auto'
          ? editsFor(S.b)
          : []
      : [],
  }
  const entering = kind === 'review' || (kind === 'changes' && mode !== 'single' && !online('review'))
  if (entering) flow.reviewPage = true
  if (kind === 'changes' && (S.page === 'final' || (mode === 'auto' && !online('review'))))
    flow.finalPage = true
  if (!same) {
    S.detached = false
    S.inspect = false
  }
  const canFollow =
    S.follow &&
    !S.detached &&
    !S.modal &&
    !S.reading &&
    !S.focus &&
    S.page === 'write' &&
    !(
      typeof document !== 'undefined' &&
      document.activeElement?.matches?.('textarea,input,select,[contenteditable=true]')
    )
  if (entering && !flow.jumped) {
    flow.jumped = true
    if (canFollow) set({ page: flow.finalPage ? 'final' : 'review', inspect: true })
  }
  if (!same && S.page === 'write' && !S.reading && !S.modal) set({ side: '进度' })
  if (!same && (S.page === 'review' || S.page === 'final')) {
    set({ inspect: true })
    if (typeof document !== 'undefined')
      requestAnimationFrame(() => document.querySelector('.reviewSide>.stack')?.scrollTo(0, 0))
  }
  set({ flow, live: job, busy: label, notice: '', msg: '' })
  return job
}
function saveEntry(job, state, extra: any = {}) {
  const { output, phase, generation: gen, ...data } = job
  const rows = S.b.draft.runs || []
  const entry = { ...data, state, ...extra }
  patchDraft({ runs: [...rows.filter((x) => x.requestId !== job.requestId), entry] }, false)
}
function completedDetails(job, before, text) {
  const d = S.b.draft
  if (job.kind === 'review') {
    const obj = extract(text),
      prior = job.previous
    const coverage = Array.isArray(obj?.checked) ? obj.checked.filter((x) => typeof x === 'string') : []
    const checks = prior.map((message, i) => {
      const r = Array.isArray(obj?.recheck) ? obj.recheck.find((x) => x?.index === i + 1) : null
      const status = d.notes.some((x) => x.message === message)
        ? '仍有问题'
        : r &&
            ['仍有问题', '已解决'].includes(r.status) &&
            typeof r.evidence === 'string' &&
            r.evidence.trim()
          ? r.status
          : '未确认'
      return {
        message,
        key: d.checkKeys?.[i],
        status,
        evidence: typeof r?.evidence === 'string' ? r.evidence : '',
      }
    })
    return { report: d.report, notes: d.notes, checks, coverage, version: d.textVersion || 0 }
  }
  if (job.kind === 'changes')
    return {
      summary: d.summary,
      changes: d.changes.map((x) => ({
        title: x.title,
        group: x.group,
        before: S.b.cards.find((y) => x.id === y.id)?.text,
        after: x.text,
      })),
    }
  if (job.kind === 'ledger') return { summary: '补查建议 ' + d.supplement.rows.length + ' 项' }
  if (job.kind === 'outline') return { summary: planText(d.outline) }
  if (job.kind === 'goal') return { goal: d.goal }
  return {
    words: count(d.body),
    previousWords: count(before.body),
    version: d.textVersion || 0,
    ...(before.body ? { old: before.body, now: d.body, oldTitle: before.title, newTitle: d.title } : {}),
  }
}
function endFlow() {
  if (!S.live) return set({ busy: '' })
  const notice =
    S.detached || S.modal || S.reading || (!S.follow && S.flow?.reviewPage && S.page === 'write')
      ? S.live.failed
        ? '任务中断'
        : '本轮已完成'
      : ''
  set({ busy: '', live: null, notice })
}
function failureSummary(e) {
  const m = String(e?.message || e)
  if (m.includes('请求预算')) return '本章请求预算已用完，请在撰写页的规划中调整'
  if (/模型不符|其他模型|其他思考等级|未报告|型号|回执|档位/.test(m)) return '模型或推理档位核验未通过'
  if (/超时|timeout/i.test(m)) return '等待模型超时'
  if (/中断|断开|网络|fetch failed|连接失败/.test(m)) return '连接中断'
  if (/格式|正文|选段|章节|章号|标题|稿件|总览|截断|流式|资料/.test(m)) return '结果未通过校验，原稿已保留'
  return '请求未完成，请检查连接与设置'
}
async function step(kind, token, remark = '', selection?, after?, mode = 'single', intent?: any) {
  if (token !== generation) throw Error('已停止')
  const discussion = kind === 'plan'
  const job = discussion ? null : beginStep(kind, token, remark, selection, mode)
  if (job && intent) Object.assign(job, intent)
  if (!job) set({ busy: names[kind] })
  let before = S.b.draft
  const book = S.b,
    reference = book.cards
  const current = () => before === book.draft && book === S.b && reference === book.cards
  try {
    await flush()
    const prompt = await makePrompt(
      kind === 'goal' || kind === 'outline' ? 'plan' : kind,
      remark,
      selection?.text,
      job,
    )
    if (token !== generation) throw Error('已停止')
    if (!current()) throw Error('准备期间稿件或资料变动，未发送请求。')
    const cacheKey =
      job && ['review', 'changes', 'ledger'].includes(kind) ? await jobKey(job, prompt) : null
    if (token !== generation || !current()) throw Error('任务中止或稿件已变化')
    const reuse =
      cacheKey &&
      mode !== 'force' &&
      (kind === 'ledger'
        ? before.supplement?.key === cacheKey
        : kind === 'review'
          ? before.reviewKey === cacheKey && before.audit === 'ai' && !!before.report
          : before.changesKey === cacheKey &&
            before.factsVersion === (before.textVersion || 0) &&
            !!before.summary)
    if (reuse) {
      job.reused = true
      job.phase = '复用已核验结果'
      job.ended = Date.now()
      const prior = before.runs?.findLast(
        (x) => x.kind === kind && x.state === 'done' && !x.reused && x.cacheKey === cacheKey,
      )
      job.reusedFrom = prior?.requestId
      const result = kind === 'review' ? before.notes : undefined
      if (after) after(result, before)
      saveEntry(
        job,
        'done',
        kind === 'review'
          ? {
              report: before.report,
              notes: before.notes,
              coverage: prior?.coverage,
              checks: prior?.checks,
              version: before.textVersion || 0,
            }
          : kind === 'ledger'
            ? { summary: '复用上次补查' }
            : { summary: before.summary, changes: prior?.changes || [] },
      )
      await flush()
      return result
    }
    if (job) {
      if (cacheKey) job.cacheKey = cacheKey
      const { limit, used } = budget()
      if (limit && used >= limit) throw Error('本章请求预算已用完，可在「规划」中调整后继续')
      job.sent = true
      saveEntry(job, 'pending')
      before = book.draft
      await flush()
      if (token !== generation || !current()) throw Error('任务中止或稿件已变化')
      job.phase = '请求已发出'
      job.sent = true
      set()
    }
    const text = await call('ask', {
      role: roleOf(kind),
      prompt,
      action: names[kind],
      requestId: job?.requestId,
    })
    if (token !== generation) throw Error('已停止')
    if (job) {
      job.phase = '校验结果'
      job.ended = Date.now()
      job.lastOutput = job.ended
    }
    set({ last: text })
    if (!current() && !discussion) {
      throw Error('稿件已变化，未覆盖当前稿')
    }
    if (
      (kind === 'revise' || kind === 'write') &&
      !/^#*\s*第\s*\d+\s*章[^\n]*\n/.test(text.trim().replace(/^[\x60]{3}[^\n]*\n/, ''))
    )
      throw Error('返回稿缺少本章标题，已保留原文。可在任务记录中查看。')
    let result
    if (kind === 'ledger') parseSupplement(text, cacheKey)
    else if (kind === 'outline') {
      const parsed = extract(text)
      if (!parsed || typeof parsed.scenes !== 'string' || !parsed.scenes.trim())
        throw Error('规划格式不完整，已保留原规划')
      const outline = { ...autoOutline(book), ...before.outline }
      for (const k in planFields)
        if (typeof parsed[k] === 'string' && parsed[k].trim()) outline[k] = parsed[k]
      patchDraft({ outline, goal: outline.aim || before.goal, versions: versionList(before, '生成规划前') })
      S.side = '规划'
    } else if (kind === 'goal') {
      if (!text.trim()) throw Error('未返回章纲')
      patchDraft({ goal: text }, false)
    } else result = parseResult(kind, text, selection, 'ai')
    const details = job ? completedDetails(job, before, text) : null
    if (kind === 'review')
      patchDraft(
        { reviewKey: cacheKey, tickets: updatedTickets(before, book.draft.notes, details.checks) },
        false,
      )
    if (kind === 'changes') patchDraft({ changesKey: cacheKey }, false)
    if (after) after(result, before)
    if (job) {
      job.phase = '正在保存'
      saveEntry(job, 'done', details)
      patchDraft({ versions: versionList(book.draft, job.label + '完成'), editBatch: null }, false)
      set()
    }
    await flush()
    return result
  } catch (e) {
    if (job) {
      job.failed = true
      job.ended = Date.now()
      if (current()) {
        saveEntry(job, token !== generation ? 'stopped' : 'failed', {
          reason: token !== generation ? '已停止' : failureSummary(e),
        })
        await flush()
      }
    }
    throw e
  }
}
export async function task(kind, remark = '', selection?, force = false) {
  if (S.busy || S.lock) return
  try {
    await step(kind, ++generation, remark, selection, undefined, force ? 'force' : 'single')
    toast((S.live?.reused ? '已复用 · 未新增请求 · ' : '已完成 · ') + names[kind])
  } finally {
    endFlow()
  }
}
function dismissedRuns(d) {
  return (d.runs || []).map((r, i) => (i === d.runs.length - 1 ? { ...r, dismissed: true } : r))
}
export function manualMode() {
  const d = S.b.draft
  if (!d || S.busy) return
  patchDraft({ auto: null, pendingStep: '', stale: !!d.body, runs: dismissedRuns(d) }, false)
  set({ notice: '' })
}
export function retryStep() {
  const d = S.b.draft,
    last = d.runs?.at(-1)
  if (d.auto || d.pendingStep || last?.mode === 'auto') return pipeline()
  if (!last) return
  if (last.kind === 'ledger') return task('ledger', '', undefined, last.mode === 'force')
  if (last.kind === 'outline') return planChapter()
  if (last.mode === 'chosen') return reviseChosen(last.kind === 'selection', last.authorMode)
  if (last.kind === 'review') return reviewOnly(last.mode === 'force')
  if (last.kind === 'selection') {
    const text = last.selection,
      start = last.selectionStart
    if (!text || !Number.isInteger(start) || d.body.slice(start, start + text.length) !== text)
      return toast('请重新选择需要改写的段落')
    return task('selection', d.remark, { start, end: start + text.length, text })
  }
  return task(last.kind, last.kind === 'changes' ? '' : d.remark, undefined, last.mode === 'force')
}
export async function stop() {
  if (S.live) {
    if (S.live.stopping || S.live.ended) return
    S.live.stopping = true
    S.live.phase = '正在停止'
    set()
  }
  generation++
  await run('cancel')
}
export function expiredReview(d) {
  return !!d.report && (d.audit === 'outdated' || d.audit === 'skipped' || (d.stale && !d.audit))
}
export function reviewItems(b) {
  const d = b.draft
  const items = [
    ...localReview(b).problems.map((x) => ({ ...x, source: '本地' })),
    ...(expiredReview(d) ? [] : d.notes).map((x) => ({
      ...x,
      source: 'AI',
    })),
  ]
  return items
    .map((x) => ({ ...x, key: keyOf(x), category: category(x), severity: severity(x) }))
    .filter(
      (x, i, all) =>
        !d.ignored?.includes(x.key) &&
        !d.tickets?.some((t) => t.key === x.key && t.status === '手动解决') &&
        all.findIndex((y) => y.key === x.key) === i,
    )
}
export function uniquePassage(d, issue) {
  const text = issue?.quote?.trim()
  if (!text || text.length < 4) return null
  const start = d.body.indexOf(text)
  return start >= 0 && d.body.lastIndexOf(text) === start ? { text, start, end: start + text.length } : null
}
export async function reviseChosen(localOnly = false, authorMode = 'ai') {
  if (S.busy || S.lock) return
  const token = ++generation
  const d = S.b.draft
  const picked = reviewItems(S.b).filter((x) => d.accepted?.includes(x.key))
  const notes = authorMode === 'ai' ? [] : pendingAuthor(d)
  const chosen = [
    ...notes.map((x) => ({ ...x, source: '作者', key: 'author-' + x.id })),
    ...(authorMode === 'author' ? [] : picked),
  ]
  if (!d.pendingStep && authorMode !== 'ai') {
    if (!notes.length || d.authorInput?.text?.trim()) return toast('请先保存作者意见')
    if (notes.some((x) => x.quote && !d.body.includes(x.quote)))
      return toast('批注引文已变化，请编辑并重新关联原文')
    if (authorMode === 'author' && picked.length) return toast('已采纳审核意见，请合并修订或清空选择')
  }
  try {
    if (!d.pendingStep) {
      if (!chosen.length) throw Error('请先采纳需要修改的意见')
      if (!online('write')) throw Error('请先配置撰写 AI，或返回手动修改')
      const requirements = chosen.map(({ quote, message, source }) => ({ quote, message, source }))
      const passage =
        localOnly === true && chosen.length === 1
          ? uniquePassage(d, chosen[0])
          : notes.length
            ? null
            : localized(S.b, chosen)
      if (localOnly === true && !passage) throw Error('请只选择一条能唯一定位的意见')
      await step(
        passage ? 'selection' : 'revise',
        token,
        [
          passage
            ? '本次只替换指定引文，不能返回整章、标题或引文以外的上下文。按照下方具体意见修改。'
            : '仅按以下已采纳意见调整正文，保留无关段落。作者补充要求和意见如下。',
          d.remark,
          notes.length ? '作者意见优先，与其他意见冲突时按作者要求执行。只改涉及的内容。' : '',
          JSON.stringify(requirements),
        ]
          .filter(Boolean)
          .join('\n'),
        passage,
        (_, old) => {
          const after = S.b.draft
          if (old.body === after.body && old.title === after.title) {
            patchDraft({ accepted: [], stopReason: '修订没有实际变化，保留原意见，请人工核对。' }, false)
          } else
            patchDraft(
              {
                ...(notes.length
                  ? { authorNotes: d.authorNotes.map((x) => (x.closed ? x : { ...x, applied: true })) }
                  : {}),
                pendingStep: 'review',
                checks: requirements.map((x) => x.message),
                checkKeys: chosen.map((x) => x.key),
              },
              false,
            )
        },
        'chosen',
        { authorMode, fixes: chosen },
      )
      if (token !== generation || !S.b.draft.pendingStep) return
    }
    if (S.b.draft.pendingStep === 'review') {
      if (online('review'))
        await step(
          'review',
          token,
          JSON.stringify(localReview(S.b)),
          undefined,
          () => patchDraft({ pendingStep: 'changes' }, false),
          'chosen',
        )
      else patchDraft({ pendingStep: 'changes' }, false)
      if (token !== generation) return
    }
    const complete = () =>
      patchDraft(
        { pendingStep: '', stage: '待审核', stale: online('plan') ? false : S.b.draft.stale },
        false,
      )
    if (online('plan')) await step('changes', token, '', undefined, complete, 'chosen')
    else complete()
    if (token !== generation) return
    await flush()
    if (
      S.follow &&
      !S.detached &&
      !S.modal &&
      !S.reading &&
      !S.focus &&
      S.page === 'write' &&
      !S.flow?.jumped
    )
      set({ page: online('review') ? 'review' : 'final', inspect: true })
    toast('本轮已完成，请核对新稿、审核意见和总览变化')
  } finally {
    endFlow()
  }
}
export function autoLabel(d) {
  return d?.auto ? names[d.auto.at] : ''
}
export function maxCalls() {
  const d = S.b.draft
  if (d?.pendingStep || d?.accepted?.length)
    return (
      Number(!d.pendingStep && online('write')) +
      Number(d.pendingStep !== 'changes' && online('review')) +
      Number(online('plan'))
    )
  let cnt = Number(online('plan'))
  if (d?.auto?.at === 'changes') return cnt
  if (!d?.body?.trim()) {
    if (!online('write')) return 0
    cnt +=
      1 +
      Number(
        online('plan') && S.b.strategy !== 'save' && !d?.outline?.scenes && !(d?.goal ?? S.b.next)?.trim(),
      )
  }
  if (online('review'))
    cnt +=
      Number(d?.auto?.at !== 'revise') +
      (online('write') ? 2 * Math.max(0, rounds(S.b) - (d?.auto?.round || 0)) : 0)
  return cnt
}
export async function pipeline() {
  if (S.busy || S.lock) return
  if (S.b.draft.pendingStep || S.b.draft.accepted?.length) return reviseChosen()
  const token = ++generation
  const checkpoint = (at, round, extra = {}) =>
    patchDraft({ auto: { at, round }, stage: '草稿', ...extra }, false)
  const complete = () =>
    patchDraft(
      {
        auto: null,
        stage: '待审核',
        stale: online('plan') ? false : S.b.draft.stale,
        ...(!online('review') && !S.b.draft.report ? { audit: 'skipped', destination: 'final' } : {}),
      },
      false,
    )
  try {
    if (!S.b.draft.body.trim()) {
      if (!online('write')) return toast('请先配置撰写 AI，或在编辑器内手写正文')
      if (!S.b.draft.goal.trim() && S.b.draft.outline?.scenes)
        patchDraft({ goal: S.b.draft.outline.aim || S.b.draft.outline.scenes }, false)
      if (!S.b.draft.goal.trim() && online('plan') && S.b.strategy !== 'save') {
        await step(
          'goal',
          token,
          '为即将撰写的一章拟一份具体、简短的分场景章纲，承接前文。',
          undefined,
          undefined,
          'auto',
        )
      }
      await step(
        'write',
        token,
        S.b.draft.remark,
        undefined,
        () => checkpoint(online('review') ? 'review' : 'changes', 0),
        'auto',
      )
    } else if (!S.b.draft.auto) {
      set({ busy: '准备审核' })
      checkpoint(online('review') ? 'review' : 'changes', 0)
      await flush()
    }
    while (token === generation && S.b.draft.auto) {
      const d = S.b.draft,
        { at, round } = d.auto
      if (at === 'changes') {
        if (online('plan')) await step('changes', token, '', undefined, complete, 'auto')
        else {
          complete()
          await flush()
        }
        break
      }
      if (!online('review')) throw Error('复审连接已关闭，可重新连接或转手动')
      if (at === 'review') {
        const local = localReview(S.b)
        await step(
          'review',
          token,
          JSON.stringify(local),
          undefined,
          (issues) => {
            const repairs = editsFor(S.b)
            const repeat =
              d.checks?.length && repairs.length && repairs.every((x) => d.checks.includes(x.message))
            const again = repairs.length && online('write') && round < rounds(S.b) && !repeat
            checkpoint(again ? 'revise' : 'changes', round, {
              stopReason: repeat ? '复审意见未变化，停止重复修订，请人工核对。' : '',
            })
          },
          'auto',
        )
      } else if (at === 'revise') {
        if (!online('write')) throw Error('撰写连接已关闭，可重新连接或转手动')
        if (round >= rounds(S.b)) {
          checkpoint('changes', round)
          continue
        }
        const repairs = editsFor(S.b)
        if (!repairs.length) {
          checkpoint('changes', round)
          continue
        }
        const passage = localized(S.b, repairs)
        await step(
          passage ? 'selection' : 'revise',
          token,
          [d.remark, JSON.stringify(repairs.map(({ quote, message }) => ({ quote, message })))]
            .filter(Boolean)
            .join('\n'),
          passage,
          (_, old) => {
            if (old.title === S.b.draft.title && old.body.trim() === S.b.draft.body.trim()) {
              patchDraft(
                {
                  ...old,
                  auto: { at: 'changes', round: round + 1 },
                  stopReason: '修订未改变正文，保留本轮审稿意见，停止重复调用。',
                },
                false,
              )
            } else
              checkpoint('review', round + 1, {
                checks: repairs.map((x) => x.message),
                checkKeys: repairs.map((x) => x.key),
              })
          },
          'auto',
        )
      } else throw Error('无法识别任务进度，请转手动')
    }
    if (
      token === generation &&
      !S.b.draft.auto &&
      S.follow &&
      !S.detached &&
      !S.modal &&
      !S.reading &&
      !S.focus &&
      S.page === 'write' &&
      !S.flow?.jumped
    )
      set({ page: online('review') ? 'review' : 'final', inspect: true })
  } finally {
    endFlow()
  }
}
export async function reviewOnly(force = false) {
  const d = S.b.draft
  if (S.busy || S.lock) return
  if (!d?.body.trim()) return toast('正文还是空白')
  if (d.auto || d.pendingStep || d.accepted?.length) return toast('请先处理未完成的修订任务')
  if (!online('review')) return toast('请先连接审核模型，也可以直接定稿')
  await task('review', JSON.stringify(localReview(S.b)), undefined, force === true)
}
export function submit(direct = false) {
  const d = S.b.draft
  if (S.busy || S.lock) return
  if (!d.body.trim()) return toast('正文还是空白')
  if (!d.auto && !d.pendingStep && !d.accepted?.length) {
    const skip = direct === true && (!d.report || d.audit === 'outdated' || (d.stale && !d.audit))
    patchDraft(
      {
        stage: '待审核',
        destination: direct === true ? 'final' : 'review',
        ...(skip ? { audit: 'skipped' } : {}),
      },
      false,
    )
  }
  set({
    page: direct === true ? 'final' : 'review',
    focus: false,
    reading: null,
    modal: null,
    inspect: false,
    notice: '',
  })
}
export async function exportText(options) {
  if (S.lock || S.busy) return
  set({ lock: true })
  try {
    await flush()
    const result = await call('manuscript', { ...options, revision: S.b.revision })
    if (result) {
      set({ modal: null })
      toast('已导出 ' + result.count + ' 章 · ' + result.name)
    }
  } finally {
    set({ lock: false })
  }
}
export async function saveConfig(config) {
  const id = S.b.id
  const data = await call('configure', { config, version: S.configVersion })
  if (S.b?.id !== id) throw Error('作品已切换，请检查连接设置')
  set({ config: data.config, configVersion: data.version })
  toast('已保存本书连接设置')
  return data.config
}
// Versions hold chapter content and link to immutable step receipts by request id.
// Keeping runs and snapshots out of each other prevents recursive growth.
function stateOf(d) {
  const { runs, history, versions, auto, pendingStep, editBatch, ...content } = d
  return structuredClone(content)
}
function refsKey(b) {
  return fingerprint([
    b.version,
    b.volume,
    b.cards.map(({ id, title, group, text, status, due }) => [id, title, group, text, status, due]),
    b.allow,
    b.pins,
    b.omit,
    b.limits,
  ])
}
function fingerprint(data) {
  const s = JSON.stringify(data)
  let a = 5381,
    b = 7
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a, 33) ^ s.charCodeAt(i)
    b = (Math.imul(b, 65599) + s.charCodeAt(i)) | 0
  }
  return s.length + '-' + (a >>> 0) + '-' + (b >>> 0)
}
export function versionList(d, label) {
  const list = d.versions || []
  const content = stateOf(d)
  const id = fingerprint(content)
  if (list.at(-1)?.id === id) return list
  return [
    ...list,
    {
      content,
      id,
      label,
      stamp: Date.now(),
      refs: refsKey(S.b),
      request: d.runs?.findLast((x) => x.state === 'done' && !x.reused)?.requestId,
    },
  ]
}
export function checkpointDraft(label = '作者保存') {
  if (S.busy || S.lock || !S.b?.draft) return
  const d = S.b.draft
  patchDraft({ versions: versionList(d, label), editBatch: null }, false)
  return flush().then(() => toast('已保留本章完整版本'))
}
export async function restoreVersion(v) {
  const d = S.b.draft
  if (!d || S.busy || S.lock || S.reading || !d.versions?.includes(v) || v.content.n !== d.n) return
  const restored = structuredClone(v.content)
  const mismatch = v.refs !== refsKey(S.b)
  if (mismatch) Object.assign(restored, invalidatedReferences(restored))
  const versions = versionList(d, '恢复前自动保存')
  const draft = {
    ...restored,
    versions,
    history: snapshot(d),
    runs: d.runs || [],
    pendingStep: '',
    auto: null,
    editBatch: null,
  }
  draft.versions = versionList(draft, '恢复 · ' + v.label)
  edit({ draft })
  set({
    modal: null,
    flow: null,
    notice: '',
    inspect: false,
    last: '',
    side: '任务',
    page: draftPage(draft),
  })
  await flush()
  toast(mismatch ? '已恢复，参考资料变动，请重新核对' : '本章完整版本已恢复')
}
export function setDecision(key, status) {
  const d = S.b.draft
  if (S.busy || S.lock || d.auto || d.pendingStep) return
  const list = tickets({ ...d, accepted: [] }).map((x) =>
    x.key === key
      ? {
          ...x,
          status,
          evidence:
            status === '手动解决' ? '作者确认已解决' : status === '作者忽略' ? '作者确认保留原文' : '',
        }
      : x,
  )
  const ignored = [...(d.ignored || []).filter((k) => k !== key), ...(status === '作者忽略' ? [key] : [])]
  patchDraft({ tickets: list, ignored, accepted: (d.accepted || []).filter((k) => k !== key) }, false)
}
export function decideChanges(ids, decision) {
  if (S.live || S.lock) return
  const d = S.b.draft
  patchDraft({ changes: d.changes.map((x) => (ids.includes(x.id) ? { ...x, decision } : x)) }, false)
}
export function acceptLowRisk() {
  const b = S.b,
    d = b.draft
  const ids = d.changes
    .filter(
      (x) =>
        needsDecision(d, x) &&
        x.decision !== '存疑' &&
        !risky(
          x,
          b.cards.find((c) => c.id === x.id),
        ) &&
        matchesEvidence(d, x),
    )
    .map((x) => x.id)
  if (!ids.length) return toast('无可批量接受的低风险变化')
  decideChanges(ids, '接受')
}
export function revalidate() {
  const d = S.b.draft
  patchDraft(
    { stale: false, factsVersion: d.textVersion || 0, stage: '待审核', destination: 'final' },
    false,
  )
}
export function budget() {
  const d = S.b?.draft
  const rows = (d?.runs || []).filter((x) => x.sent && !x.reused)
  return {
    used: rows.length,
    tokens: rows.reduce((a, x) => a + (x.total || 0), 0),
    known: rows.filter((x) => x.total != null).length,
    limit: S.b?.requestLimit || 0,
  }
}
export function editsFor(b) {
  const d = b.draft
  // Style reminders and length targets stay visible for the author, without buying another full rewrite.
  return reviewItems(b).filter((x) => x.source === 'AI' && severity(x) !== '提示')
}
export function localized(b, fixes) {
  if (b.strategy === 'deep' || fixes.length !== 1) return
  const f = fixes[0]
  if (severity(f) === '严重' || !/错别字|标点|错字|用词|拼写|笔误/.test(f.message)) return
  return uniquePassage(b.draft, f)
}
async function jobKey(job, prompt) {
  const c = S.config[job.role] || {}
  const input = JSON.stringify([
    S.b.id,
    S.b.version,
    job.kind,
    prompt,
    job.refs,
    refsKey(S.b),
    c.type,
    c.exe,
    c.url,
    c.prompt,
    c.model,
    c.effort,
    c.requireReceipt,
    S.configVersion,
    S.b.strategy,
  ])
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
}
export function autoOutline(b) {
  const d = b.draft,
    rows = context(b, '', 'write').filter((x) => x.selected)
  const outlines = rows.filter((x) => x.reason === '本章卷纲' || (x.group === '大纲' && x.pin))
  const matching = outlines
    .flatMap((x) => x.text.split(/\n/))
    .filter((x) => x.includes('第' + d.n + '章') || x.startsWith(String(d.n) + '、'))
  const outline = matching.join('\n') || d.goal || outlines[0]?.text.slice(0, 900) || ''
  const text = outline.split(/\n+|(?<=。)/).filter((x) => x.trim())
  const inPlay = (g) =>
    rows
      .filter(
        (x) =>
          x.group === g && (x.pin || outline.includes(x.title.split(' · ')[0]) || x.chapter === b.latest),
      )
      .map((x) => x.title)
      .slice(0, 12)
      .join('、')
  return {
    aim: d.goal || outline.slice(0, 300),
    carry:
      b.omit.includes('ch' + b.latest) || !b.allow.includes('前文') ? '' : b.chapters.at(-1)?.summary || '',
    scenes: text.map((x, i) => i + 1 + ' · ' + x.trim()).join('\n'),
    people: inPlay('人物'),
    must: matching.join('\n'),
    avoid: '',
    items: inPlay('道具'),
    threads: inPlay('伏笔'),
    hook: '',
    words: [b.limits.min || '不限', b.limits.max || '不限'].join(' — '),
  }
}
export const planFields = {
  aim: '核心目标',
  carry: '承接上章',
  scenes: '场景顺序',
  people: '出场人物',
  must: '必须完成',
  avoid: '禁止提前发生',
  items: '道具约束',
  threads: '伏笔安排',
  hook: '章末悬念',
  words: '目标字数',
}
export function planText(p) {
  return Object.keys(planFields)
    .filter((k) => p?.[k]?.trim())
    .map((k) => planFields[k] + ' · ' + p[k])
    .join('\n')
}
export async function planChapter() {
  const d = S.b.draft
  if (!online('plan')) return toast('请连接总览模型，或用本地规划')
  if (S.busy || S.lock) return
  const token = ++generation
  try {
    await step(
      'outline',
      token,
      '围绕本章目标与已有规划拟定本章计划，不改变正式事实。仅返回 JSON，所有值均为字符串，字段如下 ' +
        JSON.stringify(planFields),
    )
  } finally {
    endFlow()
  }
}
