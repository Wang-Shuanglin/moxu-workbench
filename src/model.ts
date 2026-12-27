export const roles = { plan: '总览', write: '撰写', review: '审核' }
export const groups = ['大纲', '情节', '人物', '道具', '伏笔', '世界', '规则', '笔记']
export const statuses = [
  '',
  '计划',
  '已埋设',
  '推进中',
  '待回收',
  '已回收',
  '在册',
  '耗尽',
  '现场',
  '人设',
  '备选',
  '已过',
]
export const uid = () => crypto.randomUUID()
export const count = (s: string) => s.replace(/\s/g, '').length
export function newDraft(b) {
  return {
    n: b.latest + 1,
    title: '',
    body: '',
    stage: '草稿',
    audit: 'none',
    noChanges: false,
    next: '',
    summary: '',
    changes: [],
    notes: [],
    history: [],
    report: '',
    goal: b.next,
    remark: '',
    stale: false,
  }
}
export function effectiveLimits(b) {
  const l = b?.limits || {}
  return {
    min: Number(l.min || 0),
    max: Number(l.max || 0),
    ban: String(l.ban || ''),
    dialogueMin: Number(l.dialogueMin || 0),
    dialogueMax: Number(l.dialogueMax || 0),
    singleTitle: !!l.singleTitle,
    englishWhitelist: String(l.englishWhitelist || ''),
    checkEnglish: l.checkEnglish !== undefined ? !!l.checkEnglish : !!String(l.englishWhitelist || '').trim(),
    contextBudget: Number(l.contextBudget) > 0 ? Number(l.contextBudget) : 19000,
    strictWordCount: !!l.strictWordCount,
  }
}
export function wordCountStatus(len: number, b) {
  const l = effectiveLimits(b)
  if (!l.min && !l.max) return { ok: true, dir: '', diff: 0, min: 0, max: 0, target: 0, label: '' }
  const target =
    l.min && l.max ? Math.round((l.min + l.max) / 2) : l.max ? Math.round(l.max * 0.9) : Math.round(l.min * 1.1)
  if (l.min && len < l.min) {
    const diff = l.min - len
    return {
      ok: false,
      dir: 'short',
      diff,
      min: l.min,
      max: l.max,
      target,
      label: '低于下限 ' + diff + ' 字（目标 ' + (l.min || '不限') + '–' + (l.max || '不限') + '）',
    }
  }
  if (l.max && len > l.max) {
    const diff = len - l.max
    return {
      ok: false,
      dir: 'long',
      diff,
      min: l.min,
      max: l.max,
      target,
      label: '超出上限 ' + diff + ' 字（目标 ' + (l.min || '不限') + '–' + (l.max || '不限') + '）',
    }
  }
  return {
    ok: true,
    dir: '',
    diff: 0,
    min: l.min,
    max: l.max,
    target,
    label: '符合目标（' + (l.min || '不限') + '–' + (l.max || '不限') + '）',
  }
}
export function localReview(b) {
  const s = b.draft?.body || '',
    problems = [],
    len = count(s),
    l = effectiveLimits(b)
  const seen = new Set()
  if (l.min && len < l.min)
    problems.push({
      quote: '',
      message: '当前 ' + len + ' 字，低于本书目标 ' + l.min + ' 字，至少补足 ' + (l.min - len) + ' 字',
    })
  if (l.max && len > l.max)
    problems.push({
      quote: '',
      message: '当前 ' + len + ' 字，超出本书目标 ' + l.max + ' 字，请至少删减 ' + (len - l.max) + ' 字',
    })
  for (const v of s
    .split('\n')
    .map((x) => x.trim())
    .filter((x) => x.length >= 18)) {
    if (seen.has(v)) problems.push({ quote: v, message: '段落完全重复，检查是否误粘贴。' })
    seen.add(v)
  }
  for (const t of l.ban
    .split(/[,，、\n]/)
    .map((x) => x.trim())
    .filter(Boolean))
    if (s.includes(t)) problems.push({ quote: t, message: '命中本书提醒词「' + t + '」' })
  const dialogue = Math.round(
    (100 * (s.match(/“[^”]*”|"[^"]*"/g) || []).join('').length) / Math.max(1, len),
  )
  if ((l.dialogueMin && dialogue < l.dialogueMin) || (l.dialogueMax && dialogue > l.dialogueMax)) {
    const range =
      l.dialogueMin && l.dialogueMax
        ? l.dialogueMin + '%–' + l.dialogueMax + '%'
        : l.dialogueMin
          ? '不低于 ' + l.dialogueMin + '%'
          : '不超过 ' + l.dialogueMax + '%'
    problems.push({ quote: '', message: '对话约 ' + dialogue + '%，目标 ' + range })
  }
  if (l.singleTitle && /.+与.+|.{2,}和.{2,}/.test(b.draft?.title || ''))
    problems.push({ quote: '', message: '标题建议采用单一意象' })
  if (l.checkEnglish) {
    const allow = new Set(
      l.englishWhitelist
        .split(/[,，、\s\n]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    )
    for (const w of new Set<string>(s.match(/[A-Za-z]+/g) || []))
      if (!allow.has(w)) problems.push({ quote: w, message: '请核查英文 ' + w })
  }
  return { len, dialogue, problems }
}
export function context(b, extra = '', kind = 'write') {
  const d = b.draft,
    n = b.latest + 1
  const focus = [
    d?.goal ?? b.next,
    d?.title,
    d?.remark,
    d?.body,
    ...Object.values(d?.outline || {}),
    extra,
  ].join(' ')
  const facts = kind === 'changes'
  const rows = [
    ...b.cards,
    ...b.chapters.map((ch) => ({
      id: 'ch' + ch.n,
      group: '前文',
      chapter: ch.n,
      title: '第' + ch.n + '章 ' + ch.title,
      text: ch.summary,
      source: '章节摘要',
    })),
  ]
  const allowed = rows.filter((c) => b.allow.includes(c.group))
  const related = (c) =>
    [c.title.split(' · ')[0], ...c.title.split(/[（、与和]/)].some(
      (x) => x.length >= 2 && focus.includes(x),
    )
  const keywords = [
    ...new Set(
      allowed
        .filter(
          (c) => !b.omit.includes(c.id) && ['人物', '道具', '世界', '伏笔'].includes(c.group) && related(c),
        )
        .map((c) => c.title.split(' · ')[0]),
    ),
  ]
  const scored = allowed
    .map((c) => {
      const pin = b.pins.includes(c.id)
      const range = c.group === '大纲' && c.title.match(/第(\d+)[–—-](\d+)章/)
      const relevant = range && n >= +range[1] && n <= +range[2]
      const age = c.chapter ? b.latest - c.chapter : Infinity
      const explicit = c.chapter && focus.includes('第' + c.chapter + '章')
      const match = related(c)
      const state = ['人物', '道具', '世界', '情节', '伏笔'].includes(c.group)
      let score = 0,
        reason = '背景'
      if (pin) {
        score = 1000
        reason = '指定'
      } else if (c.group === '前文') {
        if (age === 0) {
          score = 500
          reason = '上章衔接'
        } else if (explicit) {
          score = 370
          reason = '指定章号'
        } else if (!facts && age < 6) {
          score = age === 1 ? 255 : 130 - age
          reason = '近期'
        } else if (!facts && keywords.some((x) => c.text.includes(x))) {
          score = 65
          reason = '关联前文'
        }
      } else if (facts && ['规则', '大纲'].includes(c.group)) {
        reason = '提取时略去规划和文风'
      } else if (relevant) {
        score = 420
        reason = '本章卷纲'
      } else if (range && !relevant) {
        reason = '其他章段'
      } else if (state && age === 0) {
        score = 390
        reason = '上章状态'
      } else if (
        !facts &&
        b.handoff?.n === n &&
        ['cast', 'stock', 'bounds', 'outline', 'threads', 'open'].some((k) => b.handoff[k]?.includes(c.id))
      ) {
        score = match
          ? 380
          : c.group === '大纲'
            ? 375
            : c.group === '伏笔' && c.due && c.due <= n
              ? 365
              : 285
        reason = '上章衔接资料'
      } else if (state && match) {
        score = 360
        reason = '本章相关'
      } else if (c.group === '规则') {
        score = 320
        reason = '写作约束'
      } else if (state && age <= 2) {
        score = 300
        reason = '近期状态'
      } else if (c.group === '伏笔' && c.status !== '已回收') {
        score = 180
        reason = '未回收'
      } else if (['人物', '道具', '世界', '情节'].includes(c.group)) {
        score = 145
        reason = '有效资料'
      } else if (
        c.group === '大纲' &&
        (match || c.status !== '长线规划')
      ) {
        score = match ? 235 : 90
        reason = '全书规划'
      } else if (c.group === '笔记' && match) {
        score = 175
        reason = '相关笔记'
      }
      return { ...c, score, reason, pin }
    })
    .sort((a, b) => b.score - a.score || (b.chapter || 0) - (a.chapter || 0))
  let left = effectiveLimits(b).contextBudget
  return scored.map((c) => {
    const omitted = b.omit.includes(c.id)
    const required = c.pin || c.score >= 390
    const selected = !omitted && c.score > 0 && (required || c.text.length <= left)
    if (selected && !c.pin) left -= c.text.length
    return {
      ...c,
      selected,
      reason: omitted ? '手动排除' : !selected && c.score > 0 ? '预算未选' : c.reason,
    }
  })
}
export function extract(s) {
  const body = s.replace(/^\s*[\x60]{3}(?:json)?/i, '').replace(/[\x60]{3}\s*$/, '')
  try {
    return JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1))
  } catch {
    return null
  }
}
export const askText = {
  plan: '作为总览编辑，按作者需求给出可操作的情节设计或设定建议，标明与已定稿的冲突。用简洁中文回答。',
  write: '只输出小说正文，首行为“第N章 标题”，随后空行分段，不要解释或编者按。严格遵守本章字数上限与下限。',
  revise: '根据审稿意见修订当前章，返回完整章节，首行为“第N章 标题”，不要解释或编者按。',
  selection: '只重写指定片段，仅返回替代文字，不要标题和说明。',
  review:
    '独立审核本章，核对人物知情、时间地点、物品消耗、情节因果、伏笔、文风与节奏。仅返回 JSON {"issues":[{"quote":"正文逐字摘录","message":"前文出处、问题及修改建议","category":"剧情逻辑、人物一致性、时间与空间、道具与资源、世界观、伏笔、文笔与表达、阅读体验中选一项","severity":"严重、重要、建议、提示中选一项","basis":"对应资料和依据","fresh":false}],"report":"整体判断","checked":["实际核对的项目"],"recheck":[{"index":1,"status":"已解决或仍有问题或未确认","evidence":"当前稿的核对依据"}]}。正常则 issues 为空数组。初审 recheck 为空数组，复审逐项对应上轮序号，确认本次新发现的问题才标 fresh 为 true。',
  changes:
    '提取本章情节、人物状态、伏笔、世界设定与道具实际变化。只输出 JSON {"summary":"本章已发生事件","next":"下章衔接建议","changes":[{"id":"匹配已有记录的ID，新增留空","group":"人物或道具或伏笔或情节或世界","title":"名称","text":"更新后的完整记录，含当前状态、余量或归属","status":"保留原状态，确有变化时更新","quote":"支撑变化的正文逐字短引文"}]}。只列有原文依据的变化，不编造。',
}
