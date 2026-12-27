import { BatchButton } from './workflow17'
import { pendingAuthor } from './policy.mjs'
import React, { useState, useMemo, useEffect } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  History,
  GitBranch,
  ShieldCheck,
  Clock3,
  BookOpen,
  X,
  AlertTriangle,
} from 'lucide-react'
import { diffChars } from 'diff'
import {
  S,
  set,
  guard,
  edit,
  patchDraft,
  go,
  read,
  resume,
  task,
  planChapter,
  autoOutline,
  planFields,
  checkpointDraft,
  restoreVersion,
  budget,
  finishBlock,
  draftPage,
  workItems,
  interruptedStep,
  reviewItems,
  online,
  setDecision,
  decideChanges,
  acceptLowRisk,
  batchRows,
  batchLocked,
  expiredReview,
  toast,
  applyBody,
  call,
} from './engine'
import {
  strategies,
  strategy,
  rounds,
  tickets,
  category,
  severity,
  trace,
  due,
  conflicts,
  outstanding,
  applied,
  risky,
  needsDecision,
  matchesEvidence,
} from './policy.mjs'
import { count, context } from './model'

const open = (kind, p = {}) => set({ modal: { kind, ...p } })
const date = (t) =>
  new Date(t).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
export function BudgetPanel({ compact = false }) {
  const b = S.b,
    info = budget(),
    s = strategy(b)
  const left = info.limit ? Math.max(0, info.limit - info.used) : null
  return (
    <div className="qCard quota16">
      <div className="row between">
        <b>{s.name}</b>
        <small>
          本章已发 {info.used} 次{info.limit ? ' / ' + info.limit : ''}
        </small>
      </div>
      {info.limit > 0 && <progress value={Math.min(info.used, info.limit)} max={info.limit} />}
      {info.known > 0 && (
        <small>
          {info.known} 次回传共 {info.tokens.toLocaleString()} Token · 不含未回传用量
        </small>
      )}
      {!compact && (
        <>
          <div className="qChoices">
            {Object.entries(strategies).map(([k, v]: any) => (
              <button
                key={k}
                aria-pressed={(b.strategy || 'balanced') === k}
                disabled={!!S.busy}
                onClick={() => edit({ strategy: k })}
              >
                {v.name.slice(0, 2)}
              </button>
            ))}
          </div>
          <p>{s.desc}。模型与思考等级保持不变。</p>
          <label className="row between">
            每章请求上限
            <input
              type="number"
              min={0}
              max={100}
              disabled={!!S.busy}
              value={info.limit}
              onChange={(e) =>
                edit({ requestLimit: Math.min(100, Math.max(0, Math.floor(+e.target.value))) })
              }
            />
          </label>
          <small>0 表示不限。仅统计新版章节任务，失败重试也可能计费。到达上限后可调整预算并继续。</small>
        </>
      )}
      {compact && (
        <div className="row between wrap">
          <small>
            按阶段执行{left != null ? ' · 剩余 ' + left + ' 次' : ''} · 复用不计费
          </small>
          <button className="qLink" onClick={guard(() => go('settings', { settingsTab: 'rules' }))}>
            调整策略与预算
          </button>
        </div>
      )}
      {!compact && b.draft && (
        <small>
          按阶段执行，修订与复审分别触发{left != null ? ' · 预算剩余 ' + left + ' 次' : ''}
          。已复用步骤不计费。
        </small>
      )}
    </div>
  )
}
export function Planner() {
  const d = S.b.draft
  const proposal = useMemo(
    () => autoOutline(S.b),
    [S.b.id, d.goal, S.b.cards, S.b.pins, S.b.omit, S.b.allow, d.body],
  )
  const saved = !!d.outline
  const display = saved ? d.outline : proposal
  return (
    <div className="stack compact plan16">
      <BudgetPanel compact />
      <div>
        <h3>本章规划</h3>
        <small>
          {saved ? '已纳入撰写与审核，修改后会重新核对。' : '以下为本地建议，采用或编辑后加入任务。'}
        </small>
      </div>
      <div className="row wrap">
        <button
          className="btn"
          disabled={!!S.busy}
          onClick={() => {
            if (!saved || window.confirm('重新整理规划？原版本可以恢复。')) patchDraft({ outline: proposal })
          }}
        >
          {saved ? '重新整理' : '采用本地规划'}
        </button>
        <button
          className="btn"
          disabled={!!S.busy || !online('plan')}
          onClick={guard(() => {
            if (!saved || window.confirm('由总览模型重新设计本章规划？')) return planChapter()
          })}
        >
          AI 补充 · 1 次
        </button>
      </div>
      {Object.entries(planFields).map(([k, label]) => (
        <label key={k}>
          {label}
          <textarea
            readOnly={!!S.busy}
            rows={k === 'scenes' || k === 'carry' ? 5 : 2}
            value={display[k] || ''}
            onChange={(e) =>
              patchDraft({
                outline: { ...display, [k]: e.target.value },
                ...(k === 'aim' ? { goal: e.target.value } : {}),
              })
            }
          />
        </label>
      ))}
      <button className="btn" onClick={() => set({ side: '任务' })}>
        返回写作任务
      </button>
    </div>
  )
}
function stageRows() {
  const d = S.b.draft,
    p = draftPage(d),
    live = S.live
  const progress = ['write', 'review', 'revise', 'final'].indexOf(live ? S.flow?.stepPage || p : p)
  const viewing = ['write', 'review', 'revise', 'final'].indexOf(S.page)
  const rows = [
    ['撰写', 'write', count(d.body) + ' 字 · ' + (d.title || '标题待填写'), !!d.body.trim()],
    ['审核', 'review', (!expiredReview(d) && d.report) || 'AI 审核与作者批注', progress > 1],
    [
      '修订',
      'revise',
      workItems().length + ' 条待修订 · ' + (d.revisionLog?.length || 0) + ' 条已处理',
      progress === 3 && !!d.baseline,
    ],
    ['定稿', 'final', progress === 3 ? finishBlock(d) || '等待作者确认' : '核对摘要与总览更新', false],
  ]
  if (progress === 3 && !d.baseline) rows[2][0] = '跳过修订'
  return { rows, progress, viewing, interrupted: !live && !!interruptedStep(d) }
}
export function StageBar() {
  const [hide, fold] = useState(localStorage.hideFlow === 'yes')
  const d = S.b?.draft
  if (!d || S.reading || S.focus || !['write', 'review', 'revise', 'final'].includes(S.page)) return null
  const { rows, progress, viewing, interrupted } = stageRows()
  return (
    <div className="qStage">
      <div className="stageLine">
        <button
          title={hide ? '展开流程条' : '收起流程条'}
          onClick={() => {
            localStorage.hideFlow = hide ? 'no' : 'yes'
            fold(!hide)
          }}
        >
          {hide ? <ChevronDown /> : <ChevronUp />} 第 {d.n} 章
        </button>
        {hide ? (
          <small>
            当前进度：{S.busy || rows[progress]?.[0]} · {strategy(S.b).name}
          </small>
        ) : (
          rows.map(([label, dest, tip, done]: any, i) => (
            <button
              key={dest}
              title={tip}
              aria-current={viewing === i ? 'step' : undefined}
              onClick={guard(() => go(dest))}
              className={
                (done ? 'done ' : '') +
                (progress === i ? 'present ' : '') +
                (viewing === i ? 'viewing ' : '') +
                (interrupted && progress === i ? 'halt' : '')
              }
            >
              <i>{progress === i && interrupted ? '!' : done ? <Check /> : i + 1}</i>
              {label}
            </button>
          ))
        )}
      </div>
    </div>
  )
}
export function Completion() {
  const x = S.completion
  if (!x || S.b.latest !== x.n) return null
  return (
    <section className="qCard completed16">
      <div className="row between">
        <h3>
          <ShieldCheck />第 {x.n} 章 · {x.title} 已定稿
        </h3>
        <button title="收起结果" onClick={() => set({ completion: null })}>
          <X />
        </button>
      </div>
      <p>
        正文已保存　·　{x.backed ? '快照已生成' : '快照待检查'}　·　
        {x.next ? '下章思路已保存' : '下章思路留空'}　·　本章 {x.usage.used} 次请求
      </p>
      <div className="row wrap">
        {Object.entries(x.stats).map(([k, n]: any) => (
          <b key={k}>
            {k}更新 {n} 项
          </b>
        ))}
        {!Object.keys(x.stats).length && <small>无总览变化</small>}
        {!!x.rejected && <small>已排除 {x.rejected} 项</small>}
        <button className="btn push" onClick={guard(() => read(x.n))}>
          查看本章
        </button>
        <button className="btn primary" onClick={guard(() => resume(true))}>
          续写第 {x.n + 1} 章
        </button>
      </div>
    </section>
  )
}
export function Continuity({ overview = false }) {
  const b = S.b,
    d = b.draft
  const [filter, F] = useState('')
  const [scope, G] = useState('全部')
  const warnings = useMemo(() => conflicts(b), [d?.body, b.cards, b.omit, b.allow, b.id])
  const cards = b.cards.filter(
    (c) =>
      ['人物', '伏笔', '道具'].includes(c.group) &&
      (!filter || [c.title, c.status, c.text].join(' ').includes(filter)) &&
      (scope === '全部' || c.group === scope || (scope === '到期' && due(c, b.latest + 1))),
  )
  if (!overview && !warnings.length) return null
  return (
    <details className={'qCard continuity ' + (warnings.length ? 'warn16' : '')}>
      <summary>
        <GitBranch /> {overview ? '跨章追踪' : '连续性核对'} · {warnings.length} 条提醒
      </summary>
      <small>本机按名称、状态、章号和数量匹配。提醒需结合倒叙、回忆和补给情况判断。</small>
      {warnings.map((w, i) => (
        <div className="check16" key={i}>
          <b>
            {w.title} · {w.reason}
          </b>
          <p>{w.line}</p>
          <small>
            第 {w.chapter || '初始'} 章记录 · {w.record}
          </small>
        </div>
      ))}
      {overview && (
        <>
          <div className="row">
            <select aria-label="追踪类别" value={scope} onChange={(e) => G(e.target.value)}>
              {['全部', '人物', '伏笔', '道具', '到期'].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <input
              value={filter}
              aria-label="追踪检索"
              placeholder="角色、道具或线索"
              onChange={(e) => F(e.target.value)}
            />
          </div>
          <small>共 {cards.length} 项，按已定稿记录追溯。可在伏笔资料里设置预计回收章。</small>
          <div className="trackList">
            {cards.map((c) => (
              <details key={c.id}>
                <summary>
                  {c.title}　{c.status} {c.due ? ' · 计划第 ' + c.due + ' 章' : ''}{' '}
                  {due(c, b.latest + 1) ? ' · 到期' : ''}
                </summary>
                {trace(c).map((x, i) => (
                  <div className="check16" key={i}>
                    <b>
                      {x.chapter ? '第 ' + x.chapter + ' 章' : '初始资料'} · {x.status || '无状态'}
                    </b>
                    <p>{x.text}</p>
                    {!!x.chapter && x.chapter <= b.latest && (
                      <button className="btn plain" onClick={guard(() => read(x.chapter))}>
                        查看本章
                      </button>
                    )}
                  </div>
                ))}
              </details>
            ))}
          </div>
        </>
      )}
    </details>
  )
}

function ReviewEntry({ t, disabled }) {
  const done = ['已解决', '手动解决', '作者忽略'].includes(t.status)
  const accepted = S.b.draft.accepted || [],
    chosen = accepted.includes(t.key)
  return (
    <div className="check16">
      <b>
        {t.number} · {severity(t)} · {t.status}
      </b>
      <p>{t.message}</p>
      {t.evidence && <small>{t.evidence}</small>}
      {t.quote && <blockquote>{t.quote}</blockquote>}
      {!disabled && (
        <div className="row wrap">
          {!done ? (
            <>
              <button
                className="btn"
                onClick={() =>
                  patchDraft(
                    { accepted: chosen ? accepted.filter((k) => k !== t.key) : [...accepted, t.key] },
                    false,
                  )
                }
              >
                {chosen ? '移出修订' : '加入修订'}
              </button>
              <button className="btn" onClick={() => setDecision(t.key, '手动解决')}>
                标记已解决
              </button>
              <button className="btn plain" onClick={() => setDecision(t.key, '作者忽略')}>
                保留原文（忽略）
              </button>
            </>
          ) : (
            <button className="btn plain" onClick={() => setDecision(t.key, '待核对')}>
              重新核对
            </button>
          )}
        </div>
      )}
    </div>
  )
}
export function IssueSummary() {
  const d = S.b.draft,
    list = tickets(d),
    critical = outstanding(d),
    locked = !!(S.busy || d.proposal || interruptedStep(d))
  const runs = d.runs || [],
    last = runs.findLast((x) => x.kind === 'review' && x.state === 'done')
  const edit = runs.findLast((x) => x.old && x.state === 'done')
  if (!list.length && !last) return <Continuity />
  return (
    <>
      <div className="qCard report16">
        <div className="row between">
          <b>审核跟踪</b>
          <small>
            {list.length} 条记录 · {critical.length} 条严重待处理
          </small>
        </div>
        <div className="reviewCounts">
          {[
            ['已解决', '手动解决'],
            ['仍有问题'],
            ['未确认', '待核对', '待复审', '待处理', '已采纳'],
            ['作者忽略'],
          ].map((a, i) => (
            <div key={i}>
              <strong>{list.filter((t) => a.includes(t.status)).length}</strong>
              {['解决', '仍有问题', '待处理', '已忽略'][i]}
            </div>
          ))}
        </div>
        {!!batchRows('tickets').length && (
          <>
            <div className="row wrap">
              <BatchButton kind="enqueue" disabled={locked} />
              <BatchButton kind="tickets" disabled={locked} />
            </div>
            <small>含历史意见与 {critical.length} 条严重意见。标记已解决会移出待修订清单，不会修改正文。</small>
          </>
        )}
        {last && (
          <small>
            最近报告 · {last.notes?.length || 0} 条意见 · 新发现{' '}
            {last.notes?.filter((t) => t.fresh).length || 0} 条 {expiredReview(d) ? ' · 旧稿' : ''}
          </small>
        )}
        {edit && (
          <button className="qLink" onClick={() => open('flowDiff', { x: edit })}>
            最近修订 {edit.previousWords} → {edit.words} 字 · 逐条对照
          </button>
        )}
        {list.length > 0 && (
          <details>
            <summary>全部意见与处理记录</summary>
            {list.map((t) => (
              <ReviewEntry t={t} key={t.key} disabled={locked} />
            ))}
          </details>
        )}
        {critical.some((t) => !reviewItems(S.b).some((x) => x.key === t.key)) && (
          <small>以下历史意见尚无明确结论。请对照现稿，按需加入修订或确认处理结果。</small>
        )}
        {critical
          .filter((t) => !reviewItems(S.b).some((y) => y.key === t.key))
          .map((t) => (
            <ReviewEntry key={t.key} t={t} disabled={locked} />
          ))}
      </div>
      <Continuity />
    </>
  )
}
function changeParts(before, after) {
  return diffChars(before || '', after || '', { timeout: 100, maxEditLength: 1600 })
}
function Delta({ before, after }) {
  const parts = useMemo(() => changeParts(before, after), [before, after])
  return (
    <p className="deltaText">
      {parts ? (
        parts.map((p, i) => (
          <span key={i} className={p.added ? 'add' : p.removed ? 'remove' : ''}>
            {p.value}
          </span>
        ))
      ) : (
        <>
          {before}
          <br />→ {after}
        </>
      )}
    </p>
  )
}
export function IssueDiff({ x }) {
  const d = S.b.draft
  const parts = useMemo(() => changeParts(x.old, x.now), [x])
  if (!x.fixes?.length) return null
  const changes = []
  let offset = 0
  for (const p of parts || []) {
    if (p.added || p.removed) {
      const prev = changes.at(-1)
      if (!prev || prev.end !== offset) changes.push({ start: offset, end: offset, old: '', now: '' })
      const c = changes.at(-1)
      if (p.removed) {
        c.old += p.value
        c.end += p.value.length
      } else c.now += p.value
    }
    if (!p.added) offset += p.value.length
  }
  if (x.oldTitle !== x.newTitle) changes.push({ start: -1, end: -1, old: x.oldTitle, now: x.newTitle })
  const used = new Set()
  const fixes = x.fixes.map((f) => {
    const quote = f.quote?.trim(),
      i = quote ? x.old.indexOf(quote) : -1
    const unique = i >= 0 && i === x.old.lastIndexOf(quote)
    const hits = unique ? changes.filter((c) => c.start >= i && c.end <= i + quote.length) : []
    hits.forEach((c) => used.add(c))
    return { f, hits, unique }
  })
  const other = changes.filter((c) => !used.has(c))
  const item = (c, i) => (
    <div className="qDiffLine" key={i}>
      <small>{c.start < 0 ? '标题' : '原稿第 ' + x.old.slice(0, c.start).split(/\n+/).length + ' 段'}</small>
      <span className="remove">{c.old}</span> <span className="add">{c.now}</span>
    </div>
  )
  return (
    <div className="qCard">
      <b>按意见对照 · {fixes.length} 条</b>
      <small>按唯一原句的字符范围归类。位置匹配只能说明文本发生变化，是否解决请核对复审依据。</small>
      {fixes.map(({ f, unique, hits }, i) => (
        <details key={i}>
          <summary>
            {f.message} · {!unique ? '无法唯一定位' : hits.length ? hits.length + ' 处变化' : '未定位到改动'}
          </summary>
          <blockquote>{f.quote}</blockquote>
          {hits.map(item)}
          {d && x.n === d.n && (
            <small>
              当前处理状态 · {tickets(d).find((t) => t.key === (f.key || ''))?.status || '待核对'}
            </small>
          )}
        </details>
      ))}
      <details open={other.length > 0}>
        <summary>
          {parts ? '范围外或无法归属的改动 · ' + other.length + ' 处' : '差异过大，请核对左右全文'}
        </summary>
        {other.map(item)}
      </details>
    </div>
  )
}
export function CheckList() {
  const d = S.b.draft,
    n = outstanding(d).length,
    pending = d.changes.filter((c) => needsDecision(d, c)).length
  const lines = [
    [d.body.trim() && d.title.trim(), '标题与正文'],
    ...(pendingAuthor(d).length || d.authorInput?.text?.trim() ? [[false, '作者意见待处理']] : []),
    ...(d.supplement?.rows.some((x) => !x.decision) ? [[false, '补查待处理']] : []),
    [
      !n && !d.accepted?.length && !d.pendingStep && !d.auto,
      n
        ? n + ' 条严重待处理'
        : d.accepted?.length
          ? '采纳待执行'
          : d.audit === 'skipped'
            ? '已跳过 AI 审核'
            : expiredReview(d)
              ? '旧报告已失效'
              : '审核处理',
    ],
    [!!d.summary.trim() && !d.stale, '情节摘要'],
    [
      !!(!pending && !d.stale && (applied(d).length || d.noChanges)),
      pending ? pending + ' 项待核对' : '总览变化',
    ],
  ]
  return (
    <div className="qCard">
      <div className="row between">
        <b>定稿清单</b>
        <small>
          完整版本 {d.versions?.length || 0} 份 · 资料{' '}
          {d.stale
            ? '需重核'
            : d.factsVersion == null
              ? '待核对'
              : d.factsVersion === (d.textVersion || 0)
                ? '对应当前稿'
                : '需重核'}
        </small>
      </div>
      <div className="qCheckGrid">
        {lines.map(([ok, t], i) => (
          <span key={i} className={ok ? 'pass' : 'todo'}>
            {ok ? '✓' : '○'} {t}
          </span>
        ))}
      </div>
      <small>
        {d.next ? '已记录下章思路' : '下章思路可选'} ·{' '}
        {d.audit === 'ai' ? '已审稿' : d.audit === 'external' ? '已导入报告' : '可由作者人工把关'}
      </small>
    </div>
  )
}
export function ChangeGroups({ onEdit }) {
  const b = S.b,
    d = b.draft
  const [only, filter] = useState(false)
  const pending = d.changes.filter((x) => needsDecision(d, x))
  const eligible = batchRows('accept'),
    priority = eligible.filter(
      (x) =>
        risky(
          x,
          b.cards.find((c) => c.id === x.id),
        ) || !matchesEvidence(d, x),
    )
  if (!d.changes.length) return null
  const groups = [...new Set<string>(d.changes.map((x) => x.group))]
  return (
    <div className="changes16">
      <div className="row wrap">
        <b>
          待核对 {pending.length} / {d.changes.length}
        </b>
        <button className="qLink push" onClick={() => filter(!only)}>
          {only ? '显示全部' : '只看待核对'}
        </button>
      </div>
      {!!pending.length && (
        <>
          <div className="row wrap batchChoices">
            <BatchButton kind="accept" />

            {eligible.length > priority.length && (
              <button className="btn" disabled={batchLocked('accept')} onClick={acceptLowRisk}>
                接受有依据的低风险项
              </button>
            )}
          </div>
          <small>
            全部确认覆盖各组待核对项，含 {priority.length}{' '}
            项重点或缺少依据的更新。存疑项单独确认，已拒绝项不入库。点击「确认定稿」后才更新总览。
          </small>
          {batchRows('doubtful').length > 0 && (
            <div className="row wrap batchChoices">
              <BatchButton kind="doubtful" />
              <small>仅用于已复核的存疑项</small>
            </div>
          )}
        </>
      )}
      {groups.map((g) => {
        const list = d.changes.filter((x) => x.group === g),
          todo = list.filter((x) => needsDecision(d, x))
        if (only && !todo.length) return null
        return (
          <details className="changeGroup" key={g} open={groups.length === 1 || undefined}>
            <summary>
              {g} · {list.length} 项　{todo.length ? '待核对 ' + todo.length : '已处理'}
            </summary>
            {(only ? todo : list).map((x) => {
              const old = b.cards.find((c) => c.id === x.id),
                q = matchesEvidence(d, x),
                idx = d.changes.indexOf(x)
              return (
                <article key={x.id} className="qCard">
                  <div className="row between">
                    <b>{x.title}</b>
                    <small>{x.decision || '待核对'}</small>
                  </div>
                  <small>
                    {old ? '原记录' : '新增'} · {old?.status || '无状态'} → {x.status || '无状态'}
                    {risky(x, old) ? ' · 重点核对' : ''}
                  </small>
                  <Delta before={old?.text} after={x.text} />
                  {q ? (
                    <blockquote>正文依据 · {q}</blockquote>
                  ) : (
                    <small>{x.quote ? '引文与当前稿不匹配' : '未提供可核验的原句'}，请人工核对</small>
                  )}
                  <div className="row wrap">
                    {['接受', '存疑', '拒绝'].map((a) => (
                      <button
                        key={a}
                        className="btn"
                        disabled={!!S.busy}
                        aria-pressed={x.decision === a}
                        onClick={() => decideChanges([x.id], a)}
                      >
                        {a}
                      </button>
                    ))}
                    <button className="qLink" disabled={!!S.busy} onClick={() => onEdit(x, idx)}>
                      编辑
                    </button>
                  </div>
                </article>
              )
            })}
          </details>
        )
      })}
    </div>
  )
}
export function VersionPanel({ archive = null }: any) {
  const d = S.b.draft
  const [idx, select] = useState(0)
  const list = archive || d?.versions || []
  const all = [...list.map((v, i) => ({ ...v, no: 'V' + (i + 1) }))].reverse()
  if (!archive)
    for (const h of d.history || [])
      if (!all.some((x) => x.content.body === h.body && x.content.title === h.title))
        all.push({ stamp: h.stamp, no: '旧稿', label: '仅正文', content: h, legacy: true })
  const v = all[idx],
    item = v?.content
  const current = archive ? list.at(-1).content : d
  const job = (archive ? S.modal.rows : d.runs)?.find((x) => x.requestId === v?.request)
  return (
    <div className="stack version16">
      {!archive && (
        <button className="btn" disabled={!!S.busy} onClick={guard(() => checkpointDraft())}>
          保存当前草稿版本
        </button>
      )}
      {!item ? (
        <p>重大操作前后会自动保留草稿版本，手动写作时也可以随时保存。</p>
      ) : (
        <>
          <select aria-label="选择草稿版本" value={idx} onChange={(e) => select(+e.target.value)}>
            {all.map((v, i) => (
              <option key={i} value={i}>
                {v.no} · {date(v.stamp)} · {v.label}
              </option>
            ))}
          </select>
          <small>
            {count(item.body)} 字 · {item.notes?.length || 0} 条意见 · {item.changes?.length || 0} 项变化　
            {job && [job.provider, job.model || job.requested, job.effort || job.requestedEffort].join(' · ')}
          </small>
          {!v.legacy && (
            <details>
              <summary>版本资料与审核内容</summary>
              <p>本章目标 · {item.goal}</p>
              <p>情节摘要 · {item.summary}</p>
              <p>下章思路 · {item.next}</p>
              <p>{item.report}</p>
              {item.authorNotes?.map((x) => (
                <p key={x.id}>
                  作者 · {x.quote} {x.message}
                </p>
              ))}
              {item.notes?.map((x, i) => (
                <p key={i}>{x.message}</p>
              ))}
              {item.changes?.map((x, i) => (
                <p key={i}>
                  {x.title} · {x.text}
                </p>
              ))}
            </details>
          )}
          <small>所选版本 → {archive ? '定稿' : '当前稿'} · 划线删除，绿色新增</small>
          <div className="versionBody">
            <Delta before={item.title + '\n' + item.body} after={current.title + '\n' + current.body} />
          </div>
          {!archive && (
            <button
              className="btn primary"
              disabled={!!S.busy}
              onClick={guard(async () => {
                if (v.legacy) {
                  applyBody('第' + d.n + '章 ' + item.title + '\n' + item.body)
                  set({ modal: null })
                } else await restoreVersion(list[list.length - 1 - idx])
              })}
            >
              {v.legacy ? '恢复旧版正文' : '恢复完整版本'}
            </button>
          )}
          <small>
            {archive ? '已定稿版本只读。' : '恢复前自动保留当前版本，历史请求和用量不回退。旧版仅恢复正文。'}
          </small>
        </>
      )}
    </div>
  )
}
