import { IssueDiff } from './quality'
import { rounds } from './policy.mjs'
import React, { useEffect, useRef, useState, useMemo } from 'react'
import {
  Activity,
  ArrowRight,
  Check,
  Clock3,
  ChevronRight,
  Square,
  BookOpen,
  FileText,
  GitBranch,
  Layers3,
  ClipboardCheck,
  PenLine,
  TriangleAlert,
  X,
} from 'lucide-react'
import { diffChars } from 'diff'
import {
  S,
  set,
  guard,
  stop,
  showTask,
  setFollow,
  online,
  autoLabel,
  manualMode,
  retryStep,
  expiredReview,
} from './engine'
import { count } from './model'

function useTime(active) {
  const [time, tick] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(t)
  }, [!!active])
  return time
}
const elapsed = (ms) => {
  const n = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(n / 60) + ' 分 ' + String(n % 60).padStart(2, '0') + ' 秒'
}
const label = (x) =>
  (x.round && ['review', 'revise', 'selection'].includes(x.kind) ? '第 ' + x.round + ' 轮 ' : '') + x.label
const provider = { codex: 'Codex', agy: 'Antigravity', dsh: 'DSH', chat: 'API', responses: 'API' }
const shortModel = (m) =>
  ({ 'gemini-4-neon': 'Neon', 'gemini-helium': 'Helium', 'gpt-6.3-astra': 'Astra' })[m] || m
const effort = (v) => ({ low: '低', medium: '中', high: '高', xhigh: '极高' })[v] || v
const name = (j) =>
  [provider[j.provider], shortModel(j.requested), effort(j.requestedEffort)].filter(Boolean).join(' · ')
const icons = {
  review: ClipboardCheck,
  changes: Layers3,
  ledger: Layers3,
  revise: GitBranch,
  selection: GitBranch,
  write: PenLine,
  goal: BookOpen,
}
export function Follow() {
  return (
    <label className="tick flowFollow">
      <input type="checkbox" checked={S.follow} onChange={(e) => setFollow(e.target.checked)} />
      自动跟随
    </label>
  )
}
function records(d) {
  const rows = d?.runs || [],
    j = S.live
  return j ? [...rows.filter((x) => x.requestId !== j.requestId), j] : rows
}
export function JobBar() {
  const j = S.live,
    t = useTime(j)
  if (!j) {
    if (S.busy)
      return (
        <div className="busy row">
          <Activity />
          {S.busy}…
          <button className="push" onClick={guard(stop)}>
            停止
          </button>
        </div>
      )
    if (!S.notice || !S.b?.draft) return null
    return (
      <div className="busy row">
        <Check />第 {S.flow.n} 章 · {S.notice}
        <button className="push" onClick={showTask}>
          查看本章进度 <ArrowRight />
        </button>
        <button aria-label="关闭任务提示" onClick={() => set({ notice: '' })}>
          <X />
        </button>
      </div>
    )
  }
  const rows = records(S.b.draft).filter((x) => x.group === j.group && x.sent)
  const totals = rows.filter((x) => Number.isFinite(x.total))
  return (
    <div className="busy jobBar">
      <div className="row wrap">
        <Activity />
        <b>
          第 {j.n} 章 · {label(j)}
        </b>
        <span>{name(j)}</span>
        <span className="jobTime">
          <Clock3 />
          {elapsed(t - S.flow.start)}
        </span>
        <span>
          {rows.length} 次请求
          {totals.length
            ? ' · 已回传 ' + totals.reduce((s, x) => s + x.total, 0).toLocaleString() + ' token'
            : ''}
        </span>
        <span className="grow" />
        <Follow />
        <button onClick={showTask}>
          查看本章进度 <ChevronRight />
        </button>
        <button disabled={!!j.ended || j.stopping} onClick={guard(stop)}>
          <Square />
          {j.stopping ? '正在停止' : '停止'}
        </button>
      </div>
      <div className="jobTrack">
        {rows.slice(-6).map((x) => (
          <span key={x.requestId} className={x === j ? 'here' : ''}>
            {x === j ? '● ' : x.state === 'done' ? '✓ ' : '! '}
            {label(x)}
          </span>
        ))}
        <span className="grow" />
        <span>
          {j.phase}
          {j.lastOutput ? ' · ' + Math.max(0, Math.floor((t - j.lastOutput) / 1000)) + ' 秒前收到输出' : ''}
        </span>
      </div>
    </div>
  )
}
export function DraftPreview() {
  const j = S.live
  const [track, follow] = useState(true)
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (track && el.current) el.current.scrollTop = el.current.scrollHeight
  }, [track, j?.output])
  return (
    <>
      <div className="previewTag row">
        实时预览 · 未写入草稿<span className="push">{count(j.output)} 字</span>
      </div>
      <div
        ref={el}
        className="flowPreview"
        onScroll={(e) => {
          const a = e.currentTarget
          follow(a.scrollHeight - a.scrollTop - a.clientHeight < 45)
        }}
      >
        {j.output || '已保留原稿，等待模型返回正文…'}
      </div>
      {!track && (
        <button className="btn plain" onClick={() => follow(true)}>
          跟随最新段落
        </button>
      )}
    </>
  )
}
function receipt(x) {
  if (x.reused) return '复用本章已有结果 · 未发出新请求'
  return x.model
    ? '工具回执 · ' + x.model + ' · ' + (x.effort || '未报告档位') + '（' + (x.receipt || '工具') + '）'
    : x.state === 'done'
      ? '工具未报告型号'
      : '尚未收到型号回执'
}
function Source({ x }) {
  return (
    <details className="sourceList">
      <summary>参考资料 · {x.refs.length} 项</summary>
      {x.goal && <p>本章目标 · {x.goal}</p>}
      {x.remark && <p>作者要求 · {x.remark}</p>}
      {x.refs.map((c, i) => (
        <div key={i}>
          {c.group} · {c.title}{' '}
          <small>
            {c.chars} 字{c.pinned ? ' · 指定' : ''}
          </small>
        </div>
      ))}
    </details>
  )
}
function Quote({ q, locate }) {
  if (!q) return null
  const txt = S.b.draft?.body || '',
    i = txt.indexOf(q)
  return (
    <>
      <blockquote>{q}</blockquote>
      {locate &&
        (i < 0 || i !== txt.lastIndexOf(q) ? (
          <small>引文无法唯一匹配，请手动核对</small>
        ) : (
          <button className="inkLink" onClick={() => locate(q)}>
            定位原文
          </button>
        ))}
    </>
  )
}
function Problems({ rows = [], locate }: any) {
  return rows.map((p, i) => (
    <div key={i} className="flowProblem">
      <b>
        {p.fresh ? '新发现 · ' : ''}
        {p.severity || '建议'}
      </b>{' '}
      {p.message}
      <Quote q={p.quote} locate={locate} />
    </div>
  ))
}
// Read only fully closed entries of the expected JSON array, never raw partial JSON.
export function partialRows(text, key) {
  const start = text.indexOf('"' + key + '"')
  if (start < 0) return []
  const prefix = /^\s*:\s*\[/.exec(text.slice(start + key.length + 2))
  if (!prefix) return []
  const offset = start + key.length + 1 + prefix[0].length
  const rows = []
  let depth = 0,
    quoted = false,
    escape = false,
    at = -1
  for (let i = offset + 1; i < text.length; i++) {
    const c = text[i]
    if (escape) {
      escape = false
      continue
    }
    if (quoted && c === '\\') {
      escape = true
      continue
    }
    if (c === '"') {
      quoted = !quoted
      continue
    }
    if (quoted) continue
    if (!depth && c === ']') break
    if (c === '{' && depth++ === 0) at = i
    if (c === '}' && --depth === 0) {
      try {
        const obj = JSON.parse(text.slice(at, i + 1))
        const msg = key === 'issues' ? obj.message : obj.text
        if (typeof msg === 'string')
          rows.push({
            message: msg,
            quote: typeof obj.quote === 'string' ? obj.quote : '',
            severity: String(obj.severity || obj.title || '建议'),
          })
      } catch {
        break
      }
    }
  }
  return rows
}
function LiveCard({ x, locate }) {
  const t = useTime(true),
    wait = Math.max(0, Math.floor((t - (x.lastOutput || x.start)) / 1000))
  const review = x.kind === 'review',
    structured = review || x.kind === 'changes'
  const rows = structured ? partialRows(x.output, review ? 'issues' : 'changes') : []
  const next = ['single', 'force'].includes(x.mode)
    ? '等待你处理'
    : review
      ? x.mode === 'chosen' || x.round >= rounds(S.b) || !online('write')
        ? online('plan')
          ? '提取总览变化'
          : '等待人工核对'
        : '按意见与轮次决定是否修订'
      : x.kind === 'changes'
        ? '等待你确认定稿'
        : x.kind === 'goal'
          ? '起草正文'
          : online('review')
            ? '送交审核'
            : online('plan')
              ? '提取总览变化'
              : '等待人工核对'
  return (
    <section className="flowLive">
      <small>
        {name(x)} · {elapsed(t - x.start)}
      </small>
      <h3>
        {label(x)} · {x.phase}
      </h3>
      <small>{receipt(x)}</small>
      <div className="flowBox">
        {x.output ? (
          <>
            {x.kind === 'ledger' ? (
              <p>正在核对引文、重复项和遗漏，完成后请查看补查结果。</p>
            ) : x.kind === 'outline' ? (
              <p>已收到规划内容，等待结构校验</p>
            ) : structured ? (
              <>
                <b>预览 · {rows.length} 项已接收</b>
                <Problems rows={rows} locate={locate} />
                {!rows.length && <p>已收到部分回复，等待完整条目</p>}
              </>
            ) : (
              <>
                <b>预览 · {count(x.output)} 字</b>
                <p className="previewTail">{x.output.slice(-230)}</p>
              </>
            )}
            <small>
              {x.ended ? x.phase : '尚未校验'} · {wait} 秒前收到输出
            </small>
          </>
        ) : (
          <>
            <b>{x.ended ? x.phase : x.sent ? '等待首段输出' : '正在准备请求'}</b>
            <p>
              {x.provider === 'dsh' ||
              (['chat', 'responses'].includes(x.provider) && !S.config[x.role]?.stream)
                ? '当前连接可能只返回完整结果。'
                : '收到可展示的内容后会在此预览。'}
            </p>
          </>
        )}
        {wait >= 35 && (
          <small className="longWait">
            已有 {wait} 秒未收到新内容，可继续等待或停止。重试可能再次计费。
          </small>
        )}
      </div>
      {review && (
        <>
          <b>本轮要求核对</b>
          <p>人物知情、时间地点、物品消耗、因果、伏笔、文风与节奏</p>
          <details>
            <summary>本地检查 · {x.local.length} 条提醒</summary>
            <Problems rows={x.local} locate={locate} />
          </details>
          {x.previous.map((m, i) => (
            <p key={i}>待复核 · {m}</p>
          ))}
        </>
      )}
      {x.selection && (
        <details>
          <summary>本轮改写选段</summary>
          <blockquote>{x.selection}</blockquote>
        </details>
      )}
      {!!x.fixes.length && (
        <>
          <b>本轮修改依据 · {x.fixes.length} 条</b>
          <Problems rows={x.fixes} locate={locate} />
        </>
      )}
      {x.remark && <p>作者要求 · {x.remark}</p>}
      {x.goal && <p className="flowGoal">目标 · {x.goal}</p>}
      <Source x={x} />
      <small>下一步 · {next}</small>
    </section>
  )
}
function changesOf(x) {
  const before = x.oldTitle + '\n' + x.old,
    after = x.newTitle + '\n' + x.now
  const parts = diffChars(before, after, { timeout: 180, maxEditLength: 2200 })
  const regions = parts?.filter(
    (p, i) => (p.added || p.removed) && (!i || (!parts[i - 1].added && !parts[i - 1].removed)),
  ).length
  return { parts, regions, before, after }
}
export function Compare({ x }) {
  const { parts, before, after } = useMemo(() => changesOf(x), [x])
  const [split, change] = useState(!parts)
  return (
    <>
      <div className="row wrap">
        {parts && (
          <button className="btn" onClick={() => change(!split)}>
            {split ? '显示差异' : '左右对照'}
          </button>
        )}
        <small>划线为删除，绿色为新增 · 请核对意外改动</small>
      </div>
      <IssueDiff x={x} />
      {split ? (
        <div className="flowSplit">
          {[before, after].map((txt, i) => (
            <div key={i}>
              <b>{i ? '修订后' : '修订前'}</b>
              <div className="flowText">
                {parts
                  ? parts
                      .filter((p) => !(i ? p.removed : p.added))
                      .map((p, k) => (
                        <span key={k} className={p.added ? 'add' : p.removed ? 'remove' : ''}>
                          {p.value}
                        </span>
                      ))
                  : txt}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flowText">
          {parts.map((p, k) => (
            <span key={k} className={p.added ? 'add' : p.removed ? 'remove' : ''}>
              {p.value}
            </span>
          ))}
        </div>
      )}
    </>
  )
}
function FixMatch({ x }) {
  if (!x.fixes?.length) return null
  return (
    <details>
      <summary>逐条核对修改 · {x.fixes.length} 条</summary>
      {x.fixes.map((f, i) => {
        const q = f.quote?.trim(),
          unique = q && x.old.indexOf(q) >= 0 && x.old.indexOf(q) === x.old.lastIndexOf(q)
        return (
          <p key={i}>
            {f.message}
            <small>
              {!unique ? '引文无法唯一匹配' : x.now.includes(q) ? '原句仍在稿中' : '原句已变化'} ·
              请结合全文核对
            </small>
          </p>
        )
      })}
    </details>
  )
}
function DiffSummary({ x }) {
  const { regions } = useMemo(() => changesOf(x), [x])
  return (
    <div className="flowBox">
      <b>
        {x.previousWords} → {x.words} 字
      </b>{' '}
      · {regions === undefined ? '请对照全文' : regions ? regions + ' 处差异' : '正文未变化'}
      <button className="inkLink" onClick={() => set({ modal: { kind: 'flowDiff', x } })}>
        查看修改对照 <ArrowRight />
      </button>
      <FixMatch x={x} />
    </div>
  )
}
function HistoryEntry({ x, locate, archived = false }) {
  const current = !archived && x.version === (S.b.draft?.textVersion || 0) && !expiredReview(S.b.draft)
  const I = icons[x.kind] || FileText
  const done = x.state === 'done'
  return (
    <details className="runEntry">
      <summary>
        <I />
        <b>
          {label(x)}
          {x.reused ? ' · 复用' : ''}
        </b>
        <span>
          {!done
            ? '中断'
            : x.notes
              ? x.notes.length + ' 条意见'
              : x.changes
                ? x.changes.length + ' 项变化'
                : x.words != null
                  ? x.words + ' 字'
                  : '已完成'}
        </span>
      </summary>
      <small>
        {name(x)} · {x.ended ? elapsed(x.ended - x.start) : '耗时未知'}
        {x.total != null ? ' · ' + x.total + ' token' : ''}
      </small>
      <small>{receipt(x)}</small>
      {x.reason && <p>{x.reason}</p>}
      {!!x.local?.length && (
        <details>
          <summary>本地检查 · {x.local.length} 条</summary>
          <Problems rows={x.local} locate={current ? locate : null} />
        </details>
      )}
      {x.report && (
        <>
          <b>{current ? '当前正文' : '历史记录 · 对应当时的稿件'}</b>
          <p>{x.report}</p>
          <small>
            {x.coverage?.length ? '模型报告已检查 · ' + x.coverage.join('、') : '未逐项报告检查范围'}
          </small>
          <Problems rows={x.notes} locate={current ? locate : null} />
        </>
      )}
      {x.checks?.map((r, i) => (
        <p key={i}>
          <b>{r.status}</b> · {r.message}
          <small>{r.evidence}</small>
        </p>
      ))}
      {!!x.fixes?.length && (
        <>
          <b>修改依据</b>
          <Problems rows={x.fixes} />
        </>
      )}
      {x.old && <DiffSummary x={x} />}
      {x.summary && <p>{x.summary}</p>}
      {x.changes?.map((c, i) => (
        <p key={i}>
          <b>
            {c.group} · {c.title}
          </b>
          <br />
          {c.before || '新增'} → {c.after}
        </p>
      ))}
      <Source x={x} />
    </details>
  )
}
export function RunHistory({ rows }) {
  return (
    <div className="flowPanel">
      <small>定稿前的任务记录，按时间倒序排列。意见和建议值对应当时的稿件。</small>
      {rows
        .slice()
        .reverse()
        .map((x) => (
          <HistoryEntry key={x.requestId} x={x} locate={null} archived />
        ))}
    </div>
  )
}
export function FlowPanel({ locate = null }: any) {
  const d = S.b.draft,
    j = S.live
  const rows = (d.runs || [])
    .filter((x) => x.requestId !== j?.requestId)
    .slice()
    .reverse()
  const last = rows[0],
    group = rows.filter((x) => x.group === (j || last)?.group)
  const edit = group.find((x) => x.old),
    review = group.find((x) => x.report)
  const interrupted = !j && (d.auto || d.pendingStep || (last && last.state !== 'done' && !last.dismissed))
  return (
    <div className="flowPanel">
      <div className="row between">
        <b>本章进度</b>
        {!j && <Follow />}
      </div>
      {j ? (
        <LiveCard x={j} locate={locate} />
      ) : interrupted ? (
        <div className="flowBox warnBox">
          <b>
            <TriangleAlert />{' '}
            {autoLabel(d) ||
              (d.pendingStep === 'changes'
                ? '提取变化'
                : d.pendingStep
                  ? '复审'
                  : last
                    ? label(last)
                    : '任务')}
            已中断
          </b>
          <p>{last?.reason || '上次任务未完成'}。继续可能再次计费。</p>
          <div className="row wrap">
            <button className="btn" onClick={guard(retryStep)}>
              继续当前步骤
            </button>
            <button className="inkLink" onClick={manualMode}>
              转为手动
            </button>
          </div>
        </div>
      ) : last ? (
        <div className="flowBox">
          <b>{d.stage === '待审核' ? '待作者确认' : '已保留草稿'}</b> · 本轮{' '}
          {group.filter((x) => x.sent).length} 次请求
          {review && (
            <p>
              {review.version !== (d.textVersion || 0) || expiredReview(d) ? '历史报告 · ' : ''}
              {review.label} · {review.notes.length} 条意见 · {review.report}
            </p>
          )}
          {review?.checks?.length > 0 && (
            <small>
              复核 {review.checks.length} 条 · 明确解决{' '}
              {review.checks.filter((x) => x.status === '已解决').length} 条 · 仍有问题{' '}
              {review.checks.filter((x) => x.status === '仍有问题').length} 条 · 未确认{' '}
              {review.checks.filter((x) => x.status === '未确认').length} 条 · 新发现{' '}
              {review.notes.filter((x) => x.fresh).length} 条
            </small>
          )}
          {last.changes && (
            <p>
              {d.stale
                ? '此前提取 ' + last.changes.length + ' 项变化，请重新核对'
                : d.changes.length + ' 项变化待核对'}
            </p>
          )}
        </div>
      ) : (
        <p>本章尚无分步记录。启动任务后可在这里查看进度。</p>
      )}
      {(j || last)?.skipReview && <small>审核未连接 · 本轮跳过 AI 审稿</small>}
      {edit && <DiffSummary x={edit} />}
      {rows.length > 0 && (
        <>
          <b>步骤记录</b>
          <small>按时间倒序 · 展开查看依据和结果</small>
        </>
      )}
      {rows.map((x) => (
        <HistoryEntry key={x.requestId} x={x} locate={locate} />
      ))}
    </div>
  )
}
