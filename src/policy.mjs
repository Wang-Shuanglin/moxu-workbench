// Shared by the editor and SQLite commit boundary. No AI calls or filesystem access.
export const categories = [
  '剧情逻辑',
  '人物一致性',
  '时间与空间',
  '道具与资源',
  '世界观',
  '伏笔',
  '文笔与表达',
  '阅读体验',
]
export const strategies = {
  save: { name: '节省额度', rounds: 0, desc: '不自动生成章纲，按需修订', target: '2–3' },
  balanced: { name: '均衡创作', rounds: 1, desc: '按阶段起草、审核、修订和核对', target: '3–5' },
  deep: { name: '高质量创作', rounds: 2, desc: '加强前文与伏笔核对，按需复审', target: '5–8' },
}
export const strategy = (b) => strategies[b.strategy] || strategies.balanced
export const rounds = (b) => Math.min(strategy(b).rounds, b.rounds ?? 2)
export const keyOf = (x) => JSON.stringify([x.source || 'AI', x.quote, x.message])
export function category(x) {
  if (categories.includes(x.category)) return x.category
  const msg = x.message || ''
  const rules = [
    /知情|动机|人设|性格|人物|关系/,
    /时间|空间|距离|速度|位置|方向|路线|天数/,
    /道具|消耗|装备|数量|弹药|电池|库存|物资|武器/,
    /世界|异能|规则|技能|能力|等级/,
    /伏笔|线索|揭露|回收/,
    /段落|字数|重复|措辞|英文|语病|标题|提醒词|标点|错别字|文笔|对话/,
    /节奏|读者|悬念|章末|吸引|爽点/,
  ]
  return categories[1 + rules.findIndex((r) => r.test(msg))]
}
export function severity(x) {
  const value = String(x.severity || '')
  if (/严重|致命|必须|critical|high/i.test(value)) return '严重'
  return /重要|较重|medium/i.test(value) ? '重要' : value === '提示' || x.source === '本地' ? '提示' : '建议'
}
export function tickets(d) {
  const all = new Map((d.tickets || []).map((x) => [x.key, x]))
  for (const x of d.notes || []) {
    const key = keyOf(x)
    if (!all.has(key))
      all.set(key, {
        ...x,
        key,
        number: 'A-' + String(all.size + 1).padStart(3, '0'),
        category: category(x),
        status: '待处理',
      })
  }
  return Array.from(all.values()).map((x) => ({
    ...x,
    status: d.ignored?.includes(x.key) ? '作者忽略' : d.accepted?.includes(x.key) ? '已采纳' : x.status,
  }))
}
export function outstanding(d) {
  return tickets(d).filter(
    (x) => severity(x) === '严重' && !['已解决', '作者忽略', '手动解决'].includes(x.status),
  )
}
export function updatedTickets(d, notes, checks = []) {
  const all = new Map(tickets(d).map((x) => [x.key, x]))
  for (const x of all.values()) {
    if (['作者忽略', '手动解决', '已解决'].includes(x.status)) continue
    const c = checks.find((r) =>
      r.key
        ? r.key === x.key
        : r.message === x.message && [...all.values()].filter((y) => y.message === x.message).length === 1,
    )
    x.status = c?.status || '未确认'
    x.evidence = c?.evidence || ''
  }
  for (const x of notes) {
    const key = keyOf(x),
      old = all.get(key)
    all.set(key, {
      ...x,
      key,
      number: old?.number || 'A-' + String(all.size + 1).padStart(3, '0'),
      category: category(x),
      severity: severity(x),
      status: old ? '仍有问题' : '待处理',
      version: d.textVersion || 0,
    })
  }
  return [...all.values()]
}
export function risky(x, old) {
  if (!old || x.group === '人物' || x.group === '伏笔' || x.group === '世界') return true
  if (x.status !== old.status && !!(x.status || old.status)) return true
  return (
    /死亡|受伤|重伤|身亡|失踪|耗尽|损坏|损毁|报废|牺牲|减员|回收|升级|异变|背叛|转移|归属|失去|消耗/.test(
      x.text,
    ) ||
    x.text.length < old.text.length * 0.75 ||
    (x.group === '道具' && /\d|[一二三四五六七八九十]+[枚个发把支节]/.test(x.text))
  )
}
export const applied = (d) => (d.changes || []).filter((x) => x.decision !== '拒绝')
// Legacy AI drafts have suggestions but no decision fields. Their original values remain intact on open.
export const needsDecision = (d, x) =>
  x.decision !== '拒绝' &&
  x.decision !== '接受' &&
  (x.suggested || x.decision || d.audit === 'ai' || d.audit === 'external' || !!d.report)
export function qualityBlock(d) {
  if (d.proposal) return '请先处理候选稿'
  if (
    d.workflow18 &&
    (d.destination !== 'final' || d.finalVersion !== (d.textVersion || 0) || d.stage !== '待定稿')
  )
    return '请从审核或修订进入定稿'
  const last = d.runs?.at(-1)
  if (d.workflow18 && last && last.state !== 'done' && !last.dismissed) return '请处理上次中断的任务'
  if (d.authorInput?.text?.trim() || pendingAuthor(d).length) return '请在审核页处理作者修改意见'
  if (d.supplement?.rows?.some((x) => !x.decision)) return '请处理台账补查建议'
  if (outstanding(d).length) return '请先解决严重意见，或明确确认忽略'
  if (d.changes?.some((x) => needsDecision(d, x))) return '请批量或逐项确认待核对和存疑的变化'
  if (!applied(d).length && !d.noChanges) return '请补充总览变化，或确认无变化'
  if (d.factsVersion != null && d.factsVersion !== (d.textVersion || 0))
    return '资料对应旧稿，请重新核对正文与总览'
  return ''
}
export function matchesEvidence(d, x) {
  const q = x.quote?.trim()
  return q && d.body.includes(q) ? q : ''
}
export function trace(c) {
  return [...(c.trail || []), c]
    .map((x) => ({
      chapter: x.chapter || 0,
      status: x.status || '',
      text: x.text,
      title: x.title,
      source: x.source,
    }))
    .sort((a, b) => a.chapter - b.chapter)
}
export function due(c, n) {
  if (c.group !== '伏笔' || c.status === '已回收') return false
  const num = c.due || String(c.status || '').match(/第?(\d+)\s*章/)?.[1]
  return !!num && +num <= n
}
export function conflicts(b) {
  const d = b.draft
  if (!d) return []
  const out = [],
    lines = d.body
      .split(/\n+|(?<=[。！？])/)
      .map((s) => s.trim())
      .filter(Boolean)
  for (const c of b.cards) {
    if (
      !['人物', '道具', '伏笔', '世界'].includes(c.group) ||
      b.omit.includes(c.id) ||
      !b.allow.includes(c.group)
    )
      continue
    const term = c.title.split(/[（(·：]/)[0].trim()
    const hits = term.length >= 2 ? lines.filter((line) => line.includes(term)) : []
    const warn = (reason, line = '') =>
      out.push({ id: c.id, title: c.title, chapter: c.chapter, reason, line, record: c.text })
    if (due(c, d.n)) warn('已到计划回收章，核对是否推进或回收')
    if (!hits.length) continue
    const status = c.status || ''
    if (c.group === '人物' && /死亡|阵亡|牺牲|已故|身亡/.test(status))
      warn('已死亡人物再次出现，检查时间线或回忆标记', hits[0])
    if (c.group === '道具' && /耗尽|遗失|报废|损毁|丢失/.test(status))
      warn('此前不可用的道具再次出现，检查是否补给或修复', hits[0])
    if (c.group === '伏笔' && status === '已回收' && hits.some((l) => /首次|第一次|从未/.test(l)))
      warn('已回收的线索可能被当作初见', hits[0])
    if (c.group === '道具') {
      const m = c.text.match(/(?:剩余?|余下|库存|仅有)\s*(\d+)\s*([枚发支把节瓶个颗])/)
      if (m) {
        const hit = hits.find((l) => {
          const u = l.match(/(?:使用|消耗|用掉|打出|射出|取出|装上)\s*(\d+)\s*([枚发支把节瓶个颗])/)
          return u && m[2] === u[2] && +u[1] > +m[1]
        })
        if (hit) warn('单次使用量超过账面余量，检查此前补给', hit)
      }
    }
  }
  const prev = b.chapters.at(-1)
  const day = (s) => Number(s?.match(/第\s*(\d+)\s*天/)?.[1])
  if (day(prev?.summary) > day(d.body) && !/回忆|倒叙|此前/.test(d.body.slice(0, 150)))
    out.push({
      title: '时间线',
      chapter: prev.n,
      reason: '天数早于上章，核对倒叙或时间错误',
      record: prev.summary,
      line: lines.find((l) => day(l)),
    })
  return out
}

// v1.7. These checks also run at the SQLite transaction boundary.
export const pendingAuthor = (d) => (d.authorNotes || []).filter((x) => !x.closed)
export const factName = (c) =>
  c.group +
  '·' +
  String(c.title || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase()
export function ledgerScan(b) {
  const d = b.draft,
    cards = b.cards,
    findings = []
  const proposed = applied(d)
  const linked = new Set(d.changes.map((c) => c.id))
  const names = new Set(),
    ids = new Set()
  const hit = (label, message, quote = '', stop = false, id = '') =>
    findings.push({ label, message, quote, stop, id })
  const lookup = new Map(cards.map((c) => [c.id, c]))
  const byName = new Map(cards.map((c) => [factName(c), c]))
  for (const x of proposed) {
    const old = lookup.get(x.id),
      k = factName(x)
    if (!x.title?.trim() || !x.text?.trim()) hit(x.title || '未命名', '请补齐名称和内容', '', true)
    else if (names.has(k) || ids.has(x.id)) hit(x.title, '同一资料有多项变更，请合并', '', true)
    else if (old && old.group !== x.group) hit(x.title, '资料分类与原记录不符', '', true)
    else if (byName.has(k) && byName.get(k).id !== x.id)
      hit(x.title, '总览有同名资料，请改为更新已有记录', '', true)
    else if (x.quote && !matchesEvidence(d, x)) hit(x.title, '变更引文不在当前正文中，请检查依据', x.quote)
    names.add(k)
    ids.add(x.id)
  }
  const issues = conflicts(b)
  for (const x of issues) hit(x.title, x.reason, x.line, false, x.id)
  const lines = d.body
    .split(/[\n。！？]/)
    .map((s) => s.trim())
    .filter(Boolean)
  for (const c of cards) {
    if (
      linked.has(c.id) ||
      !['人物', '道具', '伏笔', '世界'].includes(c.group) ||
      issues.some((x) => x.id === c.id)
    )
      continue
    const name = c.title.split(/[（(·：]/)[0].trim()
    if (name.length < 2) continue
    // The current-state ledger and the character bible can describe the same person.
    if (
      c.group === '人物' &&
      c.status === '人设' &&
      cards.some((r) => r.id !== c.id && r.group === '人物' && r.title.trim() === name && r.status !== '人设')
    )
      continue
    const line = lines.find(
      (t) =>
        t.includes(name) &&
        /消耗|耗尽|用完|剩余|失去|丢弃|拿走|转交|损坏|修复|发现|得知|死亡|受伤|离开|加入|揭开|揭晓|回收|解锁|升级|归还|交给|取出|用掉|装上/.test(
          t,
        ),
    )
    if (line) hit(c.title, '正文可能改变了这项记录，本章尚无变更', line.slice(0, 180), false, c.id)
  }
  const groups = {}
  for (const x of proposed) groups[x.group] = (groups[x.group] || 0) + 1
  return {
    findings,
    groups,
    checked: cards.length,
    unquoted: proposed.filter((x) => !x.manual && !matchesEvidence(d, x)).length,
  }
}
export function prepareNext(b, ch) {
  if (!ch) return null
  const n = ch.n + 1,
    tail = ch.body.slice(-650),
    focus = [tail, ch.summary, b.next].join('\n')
  const sentences = tail
    .split(/(?<=[。！？])|\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  const scene = sentences
    .filter((x) =>
      /凌晨|清晨|傍晚|深夜|正午|黄昏|天亮|今夜|日落|第.{1,5}天|[点时分]钟|\d{1,2}[:：]\d\d|抵达|到达|走进|站在|进入|回到|赶到|来到|留在|渡口|门口|室内|屋里|城外|车内/.test(
        x,
      ),
    )
    .slice(-3)
  const open = []
  const touched = [],
    cast = [],
    stock = [],
    threads = [],
    bounds = [],
    outline = []
  for (const c of b.cards) {
    const term = c.title.split(/[（(·：]/)[0].trim()
    const mentions = term.length >= 2 && focus.includes(term)
    const current = c.chapter === ch.n
    if (current) touched.push(c.id)
    if (c.group === '人物' && (current || mentions)) cast.push(c.id)
    if (
      c.group === '道具' &&
      (current || mentions || /持有|携带|随身|库存|剩余/.test(c.status + ' ' + c.text))
    )
      stock.push(c.id)
    if (c.group === '伏笔' && c.status !== '已回收') threads.push(c.id)
    if (
      ['规则', '笔记', '世界', '人物', '情节'].includes(c.group) &&
      /不可|不得|禁止|不能|知情|不知|保密|未揭|隐瞒|尚未|待解|未解|未知|不许|注意/.test(c.title + c.text)
    )
      bounds.push(c.id)
    if (
      c.group === '情节' &&
      !/已解决|已结束|已完成/.test(c.status || '') &&
      (current || /未决|未解|待查|待续|待处理|尚未|追查|进行中/.test(c.status + ' ' + c.text))
    )
      open.push(c.id)
    if (c.group === '大纲') {
      const r = c.title.match(/第?\s*(\d+)\s*[–—~至-]\s*(\d+)\s*章/)
      if (
        r
          ? +r[1] <= n && n <= +r[2]
          : c.chapter === n || [c.title, c.text].some((t) => t.includes('第' + n + '章'))
      )
        outline.push(c.id)
    }
  }
  return {
    n,
    tail,
    summary: ch.summary,
    next: b.next || '',
    cast,
    stock,
    threads,
    bounds,
    outline,
    touched,
    scene,
    open,
  }
}
