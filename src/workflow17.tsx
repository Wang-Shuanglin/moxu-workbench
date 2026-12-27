import './workflow17.css'
import React from 'react'
import {
  S,
  patchDraft,
  saveAuthor,
  closeAuthor,
  online,
  task,
  guard,
  toast,
  decideSupplement,
  applyBatch,
  batchLocked,
  batchActions,
  batchRows,
  canUndoBatch,
  undoBatch,
} from './engine'
import { pendingAuthor, ledgerScan, factName, due } from './policy.mjs'
import { MessageSquarePlus, ShieldCheck, BookMarked } from 'lucide-react'

export function BatchButton({
  kind,
  disabled = false,
}: {
  kind: keyof typeof batchActions
  disabled?: boolean
}) {
  const d = S.b.draft,
    n = batchRows(kind).length,
    label = batchActions[kind][1]
  if (!n) return null
  return (
    <button
      className="btn batchAction"
      aria-label={label}
      disabled={disabled || batchLocked(kind)}
      onClick={guard((event) => {
        if (event.detail <= 1) applyBatch(kind, d)
      })}
    >
      {label}
      <span>{n}</span>
    </button>
  )
}
export function BatchUndo() {
  if (!canUndoBatch()) return null
  const { label, count } = S.batchUndo
  return (
    <div className="row batchFeedback" role="status">
      <span>
        {label} · 已处理 {count} 项
      </span>
      <button className="qLink" onClick={guard(undoBatch)}>
        撤销本次批量操作
      </button>
    </div>
  )
}
export function AuthorDesk({ area, accepted, disabled, locate }) {
  const d = S.b.draft,
    input = d.authorInput || {},
    notes = pendingAuthor(d),
    all = d.authorNotes || []
  const change = (data) => patchDraft({ authorInput: data }, false)
  const focus = () =>
    requestAnimationFrame(() => {
      const el = document.getElementById('authorText')
      el?.scrollIntoView({ block: 'center' })
      el?.focus()
    })
  function quote() {
    const el = area.current,
      q = d.body.slice(el.selectionStart, el.selectionEnd).trim()
    if (!q) return toast('先在左侧正文选中需要修改的文字')
    change({ ...input, quote: q })
    focus()
  }
  return (
    <section id="authorDesk" className="qCard desk17">
      <div className="row between">
        <b>
          <MessageSquarePlus size={16} /> 作者批注 · {notes.length}
        </b>
        <button className="qLink" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={quote}>
          批注选文
        </button>
      </div>
      {input.quote && (
        <blockquote>
          {input.quote}
          <button disabled={disabled} onClick={() => change({ ...input, quote: '' })}>
            取消关联
          </button>
        </blockquote>
      )}
      <textarea
        id="authorText"
        rows={2}
        placeholder="写下批注或修改要求，或先选中左侧原文再批注…"
        readOnly={disabled}
        value={input.text || ''}
        onChange={(e) => change({ ...input, text: e.target.value })}
      />
      <div className="row wrap">
        <small>{input.id ? '编辑中' : '随草稿自动保存'}</small>
        {(input.text || input.id || input.quote) && (
          <button className="qLink" disabled={disabled} onClick={() => change(null)}>
            取消输入
          </button>
        )}
        <button className="btn push" disabled={disabled || !input.text?.trim()} onClick={saveAuthor}>
          {input.id ? '保存批注' : '添加批注'}
        </button>
      </div>
      <BatchButton kind="authors" disabled={disabled} />
      {all.map((x, i) => (
        <article className="note17" key={x.id}>
          <div className="row between">
            <b>批注 {i + 1}</b>
            <small>{x.closed ? x.closed : x.applied ? '已修订 · 请核对' : '待处理'}</small>
          </div>
          {x.quote && (
            <button className="excerpt17" onClick={() => locate(x.quote)}>
              {x.quote}
            </button>
          )}
          <p>{x.message}</p>
          {!x.closed && x.quote && !d.body.includes(x.quote) && (
            <small>引文已变化，请核对修订结果或重新关联。</small>
          )}
          <div className="row wrap">
            {!x.closed ? (
              <>
                <button
                  className="qLink"
                  disabled={disabled || !!input.text?.trim()}
                  onClick={() => {
                    change({ id: x.id, quote: x.quote, text: x.message })
                    focus()
                  }}
                >
                  编辑批注
                </button>
                <button
                  className="qLink"
                  disabled={disabled || input.id === x.id}
                  onClick={() => closeAuthor(x.id, '已解决')}
                >
                  标记已解决
                </button>
                <button
                  className="qLink"
                  disabled={disabled || input.id === x.id}
                  onClick={() => closeAuthor(x.id, '已搁置')}
                >
                  搁置
                </button>
              </>
            ) : (
              <button className="qLink" disabled={disabled} onClick={() => closeAuthor(x.id, '')}>
                重新打开
              </button>
            )}
          </div>
        </article>
      ))}
      {!!notes.length && <small>待处理批注会自动进入待修订清单，可在修订页手动处理或交给撰写 AI。</small>}
    </section>
  )
}
export function LedgerDesk({ onEdit, disabled }) {
  const b = S.b,
    d = b.draft,
    scan = ledgerScan(b),
    s = d.supplement
  const pending = s?.rows.some((x) => !x.decision)
  return (
    <section id="ledgerDesk" className="qCard desk17">
      <div className="row between">
        <b>
          <ShieldCheck size={16} /> 总览完整性核验
        </b>
        <small>本地自动</small>
      </div>
      <small>
        已比对 {scan.checked} 条总览条目 · {scan.findings.length} 条提醒 · {scan.unquoted} 项缺少原句
      </small>
      {scan.findings.length > 0 && (
        <details open={scan.findings.some((x) => x.stop) || undefined}>
          <summary>查看冲突与可能遗漏</summary>
          {scan.findings.map((x, i) => {
            const c = b.cards.find((y) => y.id === x.id),
              idx = d.changes.findIndex((y) => y.id === x.id)
            return (
              <article className="note17" key={i}>
                <b>{x.label}</b> · {x.message}
                {x.quote && <blockquote>{x.quote}</blockquote>}
                {c && (
                  <button
                    className="qLink"
                    disabled={disabled}
                    onClick={() => onEdit(d.changes[idx] || c, idx)}
                  >
                    {idx >= 0 ? '查看待更新记录' : '补录变化'}
                  </button>
                )}
              </article>
            )
          })}
        </details>
      )}
      <small>本地规则可能漏判。AI 会对照当前稿、已列变化及所选资料查漏，结果由你决定。</small>
      <div className="row wrap">
        <button
          className="btn"
          disabled={disabled || !d.body.trim() || !online('plan') || !!pending}
          onClick={guard(() => task('ledger'))}
        >
          AI 补查 · 最多 1 次
        </button>
        {s && (
          <button
            className="qLink"
            disabled={disabled || pending || !online('plan')}
            onClick={guard(() => task('ledger', '', undefined, true))}
          >
            重新补查 · 1 次
          </button>
        )}
      </div>
      {s && <b>上次补查 · {s.rows.length} 条建议</b>}
      {pending && (
        <>
          <div className="row wrap">
            <BatchButton kind="supplement" disabled={disabled} />
            <BatchButton kind="replace" disabled={disabled} />
          </div>
          <small>
            仅列入有原文依据的新建议。批量替换只更新同名的待核对建议，保留手工修改和已有决定。列入后还需确认接受。
          </small>
        </>
      )}
      {s?.rows.map((x) => {
        const prev = d.changes.find((c) => factName(c) === factName(x))
        return (
          <article className="note17" key={x.id}>
            <b>
              {x.group} · {x.title}
            </b>
            <p>{x.reason}</p>
            <blockquote>{x.quote}</blockquote>
            {prev && <p>当前内容 · {prev.text}</p>}
            <p>建议 · {x.text}</p>
            {x.decision ? (
              <small>{x.decision}</small>
            ) : (
              <div className="row wrap">
                <button className="btn" disabled={disabled} onClick={() => decideSupplement(x.id, true)}>
                  {prev ? '替换并重核' : '列入待核对'}
                </button>
                <button className="qLink" disabled={disabled} onClick={() => decideSupplement(x.id, false)}>
                  略过建议
                </button>
              </div>
            )}
          </article>
        )
      })}
    </section>
  )
}
export function Handoff({ home = false }) {
  const b = S.b,
    h = b.handoff,
    r = b.ledgerReport
  if (!h || !r || h.n !== b.latest + 1) return null
  const groups = {
    cast: '相关人物与知情范围',
    stock: '随身物品与库存',
    threads: '伏笔与待回收线索',
    open: '近期情节与未决事件',
    bounds: '信息边界与作者提醒',
    outline: '下一章相关大纲',
  }
  return (
    <details className={'qCard desk17 handoff17' + (home ? ' home17' : '')}>
      <summary>
        <BookMarked size={16} /> 第 {h.n} 章衔接资料 · {r.written.length} 项已写入
      </summary>
      <small>
        第 {r.n} 章定稿时已核验正文、总览与索引 · {b.backed ? '书库快照已保存' : '书库快照待检查'}
      </small>
      <details>
        <summary>查看更新详情 · {r.rejected.length} 项未写入</summary>
        {r.written.map((x) => (
          <p key={x.id}>
            {x.action} · {x.group} · {x.title} {x.status}
          </p>
        ))}
        {r.rejected.length > 0 && <p>已排除 · {r.rejected.join('、')}</p>}
        {r.warnings.map((x, i) => (
          <p key={i}>
            定稿时提醒 · {x.label} · {x.message}
          </p>
        ))}
      </details>
      <b>上章事件与结尾</b>
      <p>{h.summary}</p>
      <blockquote>{h.tail}</blockquote>
      {!!h.scene?.length && (
        <>
          <b>时间与位置线索 · 上章原句</b>
          {h.scene.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </>
      )}
      <b>下章目标</b>
      <p>{b.next || '未指定，可在本章规划里补充。'}</p>
      <small>
        以下为本地候选记录。人物是否在场、持有关系和知情范围以正文为准。实际发送范围见撰写页「资料」。
      </small>
      {Object.entries(groups).map(([k, label]) => (
        <details key={k}>
          <summary>
            {label} · {h[k]?.length || 0}
          </summary>
          {h[k]?.map((id) => {
            const c = b.cards.find((x) => x.id === id)
            return (
              c && (
                <article className="note17" key={id}>
                  <b>
                    {c.title}　{due(c, h.n) ? '到期提醒' : c.status}
                  </b>
                  <p>{c.text}</p>
                </article>
              )
            )
          })}
        </details>
      ))}
    </details>
  )
}
