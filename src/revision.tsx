import { BatchButton } from './workflow17'
import React, { useState, useRef, useMemo, useEffect } from 'react'
import { PenLine, ArrowRight, Check, GitCompare, MessageSquareText, ChevronLeft } from 'lucide-react'
import {
  S,
  guard,
  set,
  go,
  patchDraft,
  online,
  workItems,
  chooseProposal,
  propose,
  settleItem,
  reviewBlock,
  enterReview,
  enterRevision,
  enterFinal,
  toast,
  interruptedStep,
  relinkItem,
  draftPage,
} from './engine'
import { Compare, FlowPanel } from './progress'
import { PaperShell } from './paper'
import { count } from './model'
import './revision.css'

export function Proposal() {
  const d = S.b.draft,
    p = d.proposal
  if (!p) return null
  return (
    <div className="proposal18 stack">
      <b>
        <GitCompare /> {p.kind === 'write' ? '另一版正文' : '修订候选稿'} · {count(p.body)} 字
      </b>
      <small>当前正文尚未替换。选用后仍可从草稿版本中恢复。</small>
      <div className="row wrap">
        <button className="btn primary" onClick={guard(() => chooseProposal(true))}>
          采用新稿
        </button>
        <button className="btn" onClick={guard(() => chooseProposal(false))}>
          保留原稿
        </button>
      </div>
      <Compare x={{ old: d.body, oldTitle: d.title, now: p.body, newTitle: p.title, fixes: p.fixes }} />
    </div>
  )
}

export function Revision() {
  const d = S.b.draft,
    area = useRef<HTMLTextAreaElement>(null)
  const omitted = d.omittedFixes || [],
    omit = (omittedFixes) => patchDraft({ omittedFixes }, false)
  const [side, tab] = useState('意见')
  const queue = workItems(),
    keys = queue.map((x) => x.key).filter((k) => !omitted.includes(k))
  const pending = interruptedStep(d)
  const inStage = d.destination === 'revise' || draftPage(d) === 'revise'
  const locked = !!(S.busy || S.lock || d.proposal || pending || !inStage)
  const ai = online('write'),
    block = reviewBlock(d)
  const diff = useMemo(
    () =>
      d.baseline && {
        old: d.baseline.body,
        oldTitle: d.baseline.title,
        now: d.body,
        newTitle: d.title,
        fixes: [],
      },
    [d.baseline, d.body, d.title],
  )
  useEffect(() => {
    if (d.proposal || pending || S.live) tab('对照')
  }, [!!d.proposal, pending, !!S.live])
  function selected() {
    const el = area.current
    if (!el) return null
    const start = el.selectionStart,
      end = el.selectionEnd
    return start === end ? null : { start, end, text: el.value.slice(start, end) }
  }
  function locate(q) {
    const i = d.body.indexOf(q),
      el = area.current
    if (!el || i < 0 || i !== d.body.lastIndexOf(q)) return toast('无法唯一定位，请选中现稿文字后重新关联')
    el.focus()
    el.setSelectionRange(i, i + q.length)
    el.scrollTop = Math.max(0, (el.scrollHeight * i) / d.body.length - el.clientHeight / 3)
  }
  const compare = (
    <aside className="compare18 stack">
      {S.live || pending ? (
        <FlowPanel locate={locate} />
      ) : d.proposal ? (
        <Proposal />
      ) : (
        <>
          <h3>
            <GitCompare /> 修订对照
          </h3>
          {diff && (diff.old !== d.body || diff.oldTitle !== d.title) ? (
            <Compare x={diff} />
          ) : (
            <div className="empty18">正文尚未改动。手动编辑后在此查看差异，撰写 AI 修订会先生成候选稿。</div>
          )}
          <details>
            <summary>本章进度与记录</summary>
            <FlowPanel locate={locate} />
          </details>
        </>
      )}
    </aside>
  )
  return (
    <div className={'revision18 ' + (side === '对照' ? 'compareOpen ' : '') + (S.focus ? 'focus' : '')}>
      {!S.focus && (
        <aside className="queue18 stack">
          <h3>
            <MessageSquareText /> 待修订清单 · {queue.length}
          </h3>
          {!inStage && (
            <div className="qCard warn16">
              <b>当前为浏览预览</b>
              <p>本章尚未切入修订阶段，点击下方按钮后即可开始修订或手动润色。</p>
              <button
                className="btn primary"
                disabled={!!S.busy || !!d.proposal || !!pending}
                onClick={guard(enterRevision)}
              >
                开始修订本章
              </button>
            </div>
          )}
          <small>勾选决定撰写 AI 修改范围。「全部标记已解决」会处理整张清单，不改写正文。</small>
          {!!queue.length && (
            <div className="row between">
              <button
                disabled={locked}
                className="qLink"
                onClick={() => omit(keys.length === queue.length ? queue.map((x) => x.key) : [])}
              >
                {keys.length === queue.length ? '取消全选' : '全部选中'}
              </button>
              <span>已选 {keys.length} 项</span>
            </div>
          )}
          {!!queue.length && (
            <div className="row wrap">
              <BatchButton kind="resolve" disabled={locked} />
              {keys.length < queue.length && <BatchButton kind="selected" disabled={locked} />}
            </div>
          )}
          {queue.map((x, i) => (
            <article key={x.key} className="fix18">
              <label className="row">
                <input
                  type="checkbox"
                  checked={keys.includes(x.key)}
                  disabled={locked}
                  onChange={(e) =>
                    omit(e.target.checked ? omitted.filter((k) => k !== x.key) : [...omitted, x.key])
                  }
                />
                <b>
                  {x.source || 'AI'} · {i + 1}
                </b>
                {d.revisedKeys?.includes(x.key) && <small>已采用 · 待核对</small>}
              </label>
              <p>{x.message}</p>
              {x.quote && (
                <button className="excerpt17" onClick={() => locate(x.quote)}>
                  {x.quote}
                </button>
              )}
              {x.quote && !d.body.includes(x.quote) && (
                <small>引文已变化，请核对后标记处理结果，或重新关联。</small>
              )}
              <div className="row wrap">
                <button className="qLink" disabled={locked} onClick={() => relinkItem(x, selected()?.text)}>
                  关联选文
                </button>
                <button className="qLink" disabled={locked} onClick={() => settleItem(x, true)}>
                  保留原文
                </button>
                <button className="btn" disabled={locked} onClick={() => settleItem(x)}>
                  <Check />
                  标记已解决
                </button>
              </div>
            </article>
          ))}
          {!queue.length && <p className="empty18">没有待修订意见。可以手动润色，或填写要求让撰写 AI 修改。</p>}
          <label>
            补充修订要求
            <textarea
              rows={3}
              value={d.revisionRemark || ''}
              readOnly={locked}
              placeholder="例如：压缩本段对话，保留结尾悬念…"
              onChange={(e) => patchDraft({ revisionRemark: e.target.value }, false)}
            />
          </label>
          <button
            className="btn primary"
            disabled={locked || !ai || !d.body.trim() || (!keys.length && !d.revisionRemark?.trim())}
            onClick={guard(() => propose('revise', keys))}
          >
            <PenLine />
            {keys.length ? '按所选意见修订 · ' + keys.length : '按要求修订全文'}
          </button>
          <button
            className="btn"
            disabled={locked || !ai || (!keys.length && !d.revisionRemark?.trim())}
            onMouseDown={(e) => e.preventDefault()}
            onClick={guard(() => propose('selection', keys, selected()))}
          >
            只改选段
          </button>
          <small>{ai ? '使用撰写 AI · 每次生成候选稿，原稿保留' : '撰写 AI 未连接（手动模式），可直接编辑正文'}</small>
          {!!d.revisionLog?.length && (
            <details>
              <summary>已处理记录 · {d.revisionLog.length}</summary>
              {d.revisionLog.map((x, i) => (
                <p key={i}>
                  {x.result} · {x.message}
                </p>
              ))}
            </details>
          )}
        </aside>
      )}
      <PaperShell
        chapter={d}
        areaRef={area}
        readOnly={locked}
        onTitleChange={(title) => patchDraft({ title })}
        onBodyChange={(body) => patchDraft({ body })}
        titlePlaceholder="输入章节标题"
        bodyPlaceholder="正文内容…"
        toolbarLeft={
          <>
            <button onClick={guard(() => go('review'))} disabled={!!S.busy || !!d.proposal}>
              <ChevronLeft />
              审核页
            </button>
            <button className="switch18" onClick={() => tab(side === '意见' ? '对照' : '意见')}>
              {side === '意见' ? '查看对照' : '查看清单'}
            </button>
          </>
        }
        metaRight={<small>{S.b.volume} · {inStage ? '修订中' : '只读预览'}</small>}
        onOpenDiff={() => set({ modal: { kind: 'diff' } })}
        onExport={() => set({ modal: { kind: 'manuscript', initial: 'draft', n: d.n } })}
        statusText={!inStage ? '预览 · 只读' : S.live ? '任务中 · 只读' : S.saving ? '保存中' : '本地已保存'}
        footRight={
          <div className="revisionFootRight">
            {inStage && block && (
              <small className="revBlockHint">
                {queue.length && !d.proposal && !pending ? '核对后可批量标记已解决，或逐条处理' : block}
              </small>
            )}
            <div className="row wrap">
              {d.proposal && (
                <button className="btn switch18" onClick={() => tab('对照')}>
                  查看候选稿
                </button>
              )}
              {!inStage ? (
                <button
                  className="btn primary"
                  disabled={!!S.busy || !!d.proposal || !!pending}
                  onClick={guard(enterRevision)}
                >
                  开始修订本章
                </button>
              ) : (
                <>
                  <button
                    className="btn"
                    disabled={locked || !!queue.length || !d.body.trim()}
                    onClick={guard(enterReview)}
                  >
                    返回复审
                  </button>
                  <button
                    className="btn primary"
                    disabled={locked || !!block || !d.body.trim()}
                    onClick={guard(enterFinal)}
                  >
                    进入定稿
                    <ArrowRight />
                  </button>
                </>
              )}
            </div>
          </div>
        }
      />
      {!S.focus && compare}
    </div>
  )
}
