import { BatchButton } from './workflow17'
import React, { useState, useRef, useMemo, useEffect } from 'react'
import {
  PenLine,
  ArrowRight,
  Check,
  GitCompare,
  MessageSquareText,
  ChevronLeft,
  Activity,
  Maximize2,
  TriangleAlert,
} from 'lucide-react'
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
  proposeWordCount,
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
import { count, wordCountStatus } from './model'
import './revision.css'

export function WordCountBanner({ body, disabled = false }: { body: string; disabled?: boolean }) {
  const len = count(body || '')
  const wc = wordCountStatus(len, S.b)
  if (!len || wc.ok) return null
  const ai = online('write')
  return (
    <div className="qCard wordAlert">
      <div className="row between wrap">
        <b>
          <TriangleAlert size={15} /> {wc.dir === 'long' ? '正文字数超标' : '正文字数不足'}
        </b>
        <small>当前 {len} 字</small>
      </div>
      <p>{wc.label}</p>
      {ai ? (
        <div className="row wrap">
          <button className="btn" disabled={disabled} onClick={guard(proposeWordCount)}>
            <PenLine />
            {wc.dir === 'long' ? '专项压缩至目标字数' : '专项扩写至目标字数'}
          </button>
          <small>仅专注调整篇幅，生成候选稿供对照，原稿保留</small>
        </div>
      ) : (
        <small>撰写 AI 未连接（手动模式），请手动增删正文以符合目标字数。</small>
      )}
    </div>
  )
}

export function Proposal() {
  const d = S.b.draft,
    p = d.proposal
  if (!p) return null
  const len = count(p.body)
  const wc = wordCountStatus(len, S.b)
  const diffData = { old: d.body, oldTitle: d.title, now: p.body, newTitle: p.title, fixes: p.fixes }
  return (
    <div className="proposal18 stack compact">
      <div className="row between wrap">
        <b>
          <GitCompare /> {p.kind === 'write' ? '另一版正文' : '修订候选稿'} · {len} 字
        </b>
        {wc.label && (
          <span className={wc.ok ? 'wordBadge ok' : 'wordBadge warn'}>{wc.label}</span>
        )}
      </div>
      <small>当前正文尚未替换。选用后仍可从草稿版本中随时恢复。</small>
      <div className="row wrap">
        <button className="btn primary" onClick={guard(() => chooseProposal(true))}>
          采用新稿
        </button>
        <button className="btn" onClick={guard(() => chooseProposal(false))}>
          保留原稿
        </button>
        <button className="qLink push" onClick={() => set({ modal: { kind: 'flowDiff', x: diffData } })}>
          <Maximize2 size={13} />
          全屏双栏对照
        </button>
      </div>
      <Compare x={diffData} />
    </div>
  )
}

export function Revision() {
  const d = S.b.draft,
    area = useRef<HTMLTextAreaElement>(null)
  const omitted = d.omittedFixes || [],
    omit = (omittedFixes) => patchDraft({ omittedFixes }, false)
  const queue = workItems(),
    keys = queue.map((x) => x.key).filter((k) => !omitted.includes(k))
  const pending = interruptedStep(d)
  const inStage = d.destination === 'revise' || draftPage(d) === 'revise'
  const locked = !!(S.busy || S.lock || d.proposal || pending || !inStage)
  const ai = online('write'),
    block = reviewBlock(d)
  const wc = wordCountStatus(count(d.body), S.b)

  const [tab, setTab] = useState<'queue' | 'compare' | 'progress'>(
    S.live || pending ? 'progress' : d.proposal ? 'compare' : 'queue',
  )
  const hadProposal = useRef(!!d.proposal)

  useEffect(() => {
    if (S.live || pending) setTab('progress')
    else if (d.proposal) setTab('compare')
    else if (hadProposal.current) setTab('queue')
    hadProposal.current = !!d.proposal
  }, [!!S.live, !!pending, !!d.proposal])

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

  return (
    <div className={'revision18 ' + (S.focus ? 'focus' : '')}>
      <PaperShell
        chapter={d}
        areaRef={area}
        readOnly={locked}
        onTitleChange={(title) => patchDraft({ title })}
        onBodyChange={(body) => patchDraft({ body })}
        titlePlaceholder="输入章节标题"
        bodyPlaceholder="正文内容…"
        toolbarLeft={
          <button onClick={guard(() => go('review'))} disabled={!!S.busy || !!d.proposal}>
            <ChevronLeft />
            返回审核
          </button>
        }
        metaRight={
          <small>
            {S.b.volume} · {inStage ? '修订中' : '只读预览'}
          </small>
        }
        onOpenDiff={() => set({ modal: { kind: 'diff' } })}
        onExport={() => set({ modal: { kind: 'manuscript', initial: 'draft', n: d.n } })}
        footLeftExtra={wc.label || undefined}
        statusText={!inStage ? '预览 · 只读' : S.live ? '任务中 · 只读' : S.saving ? '保存中' : '本地已保存'}
        footRight={
          <div className="revisionFootRight">
            {inStage && block && (
              <small className="revBlockHint">
                {queue.length && !d.proposal && !pending ? '修订核对满意后，请在右侧底部标记已解决' : block}
              </small>
            )}
            <div className="row wrap">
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
      {!S.focus && (
        <aside className="reviewSide">
          <div className="reviewJump three">
            <button aria-pressed={tab === 'queue'} onClick={() => setTab('queue')}>
              <MessageSquareText />
              待修订 · {queue.length}
            </button>
            <button aria-pressed={tab === 'compare'} onClick={() => setTab('compare')}>
              <GitCompare />
              {d.proposal ? '候选稿对照' : '修订对照'}
              {d.proposal && <i className="dot" aria-hidden="true" />}
            </button>
            <button aria-pressed={tab === 'progress'} onClick={() => setTab('progress')}>
              <Activity />
              本章进度
            </button>
          </div>

          <div className="stack">
            {tab === 'progress' ? (
              <>
                <FlowPanel locate={locate} />
                {!S.live && !pending && (
                  <button className="btn" onClick={() => setTab(d.proposal ? 'compare' : 'queue')}>
                    {d.proposal ? '查看候选稿对照' : '返回待修订清单'}
                  </button>
                )}
              </>
            ) : tab === 'compare' ? (
              d.proposal ? (
                <Proposal />
              ) : (
                <>
                  <div className="row between wrap">
                    <h3>
                      <GitCompare /> 修订对照
                    </h3>
                    {diff && (diff.old !== d.body || diff.oldTitle !== d.title) && (
                      <button className="qLink" onClick={() => set({ modal: { kind: 'flowDiff', x: diff } })}>
                        <Maximize2 size={13} />
                        全屏双栏对照
                      </button>
                    )}
                  </div>
                  {diff && (diff.old !== d.body || diff.oldTitle !== d.title) ? (
                    <Compare x={diff} />
                  ) : (
                    <div className="empty18">
                      正文尚未改动。手改正文后在此查看差异，使用撰写 AI 修订会先生成候选稿供你对照选用。
                    </div>
                  )}
                </>
              )
            ) : (
              <>
                {!inStage && (
                  <div className="qCard warn16">
                    <b>当前为浏览预览</b>
                    <p>本章尚未切入修订阶段，点击下方按钮即可开始修订或手动润色。</p>
                    <button
                      className="btn primary"
                      disabled={!!S.busy || !!d.proposal || !!pending}
                      onClick={guard(enterRevision)}
                    >
                      开始修订本章
                    </button>
                  </div>
                )}
                {d.proposal && (
                  <div className="qCard warn16">
                    <b>有一份候选稿待处理</b>
                    <p>请先切换到「候选稿对照」决定采用新稿或保留原稿。</p>
                    <button className="btn primary" onClick={() => setTab('compare')}>
                      查看候选稿对照
                    </button>
                  </div>
                )}
                <WordCountBanner body={d.body} disabled={locked} />
                {!!queue.length && (
                  <div className="row between">
                    <button
                      disabled={locked}
                      className="qLink"
                      onClick={() => omit(keys.length === queue.length ? queue.map((x) => x.key) : [])}
                    >
                      {keys.length === queue.length ? '取消全选' : '全部选中'}
                    </button>
                    <small>
                      已选 {keys.length} / {queue.length} 项（勾选决定撰写 AI 修订范围）
                    </small>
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
                      <button className="btn push" disabled={locked} onClick={() => settleItem(x)}>
                        <Check />
                        标记已解决
                      </button>
                    </div>
                  </article>
                ))}
                {!queue.length && (
                  <div className="empty18">
                    当前没有待修订意见。你可以直接手改左侧正文，或在下方补充修订要求让撰写 AI 修改。
                  </div>
                )}
                <label>
                  补充修订要求
                  <textarea
                    rows={3}
                    value={d.revisionRemark || ''}
                    readOnly={locked}
                    placeholder="例如：压缩前半段重复描写，保留结尾悬念…"
                    onChange={(e) => patchDraft({ revisionRemark: e.target.value }, false)}
                  />
                </label>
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
              </>
            )}
          </div>

          {tab === 'queue' && (
            <div className="finalBar reviseActionBar">
              <div className="reviseStep">
                <div className="row wrap">
                  <button
                    className="btn primary grow"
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
                </div>
                <small>
                  {ai
                    ? '先发起修订并核对候选稿（原稿保留），满意后再确认已解决'
                    : '撰写 AI 未连接（手动模式），可直接编辑左侧正文'}
                </small>
              </div>
              {!!queue.length && (
                <div className="reviseConfirm">
                  <div className="row wrap">
                    {keys.length < queue.length && <BatchButton kind="selected" disabled={locked} />}
                    <BatchButton kind="resolve" disabled={locked} />
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  )
}
