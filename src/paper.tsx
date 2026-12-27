// 撰写、审核、修订、定稿与章节目录共用的纸面容器与章节状态徽章，统一排版偏好与工具栏行为。
import React, { useEffect, useRef } from 'react'
import { Check, Copy, Download, History, Maximize, Minimize } from 'lucide-react'
import { S, set, setTypography, statusOf, guard, run, toast } from './engine'
import { count } from './model'

export function ChapterBadge({ chapter = null, full = false }: any) {
  const info = statusOf(S.b, chapter)
  const tone = chapter ? 'sealed' : ['待定稿', '待确认', '待选稿'].includes(info.state) ? 'ready' : 'editing'
  return (
    <span
      className={'chapterBadge ' + tone}
      title={[info.state, info.audit, info.hint].filter(Boolean).join(' · ')}
    >
      <strong>
        {chapter && <Check size={12} />}
        {info.state}
      </strong>
      {full && (
        <>
          {info.audit}
          {info.hint && <em>{info.hint}</em>}
        </>
      )}
    </span>
  )
}

export function PaperShell({
  chapter,
  reading = null,
  readOnly = false,
  areaRef = null,
  onTitleChange,
  onBodyChange,
  titlePlaceholder = '输入章节标题',
  bodyPlaceholder = '在这里落笔，或从右侧发起 AI 起草…',
  toolbarLeft = null,
  toolbarExtra = null,
  metaRight = null,
  livePreview = null,
  footLeftExtra = null,
  footRight = null,
  onOpenDiff,
  onExport,
  statusText,
}: any) {
  const b = S.b
  const fallbackRef = useRef<HTMLTextAreaElement>(null)
  const ta = areaRef || fallbackRef
  const size = S.fontSize || 18
  const spacing = S.lineHeight || 2
  const wide = !!S.wide

  useEffect(() => {
    if (ta.current && chapter?.n != null) {
      ta.current.scrollTop = Number(sessionStorage[b.id + '-' + chapter.n] || 0)
    }
  }, [b.id, chapter?.n, !!reading])

  if (!chapter) return null

  const copyChapter = async () => {
    await run('copy', { text: '第' + chapter.n + '章 ' + (chapter.title || '') + '\n\n' + (chapter.body || '') })
    toast('已复制标题与正文')
  }

  return (
    <section className="paper">
      <div className="toolbar row">
        {toolbarLeft}
        <button title={S.focus ? '退出专注模式' : '专注模式'} onClick={() => set({ focus: !S.focus })}>
          {S.focus ? <Minimize /> : <Maximize />}
        </button>
        <button title="缩小字号" onClick={() => setTypography({ fontSize: Math.max(14, size - 1) })}>
          A−
        </button>
        <span className="typoVal">{size}</span>
        <button title="增大字号" onClick={() => setTypography({ fontSize: Math.min(30, size + 1) })}>
          A+
        </button>
        <button
          title="切换行距"
          onClick={() =>
            setTypography({ lineHeight: spacing === 2 ? 2.35 : spacing > 2 ? 1.7 : 2 })
          }
        >
          行距 {spacing}
        </button>
        <button title="切换正文宽度" onClick={() => setTypography({ wide: !wide })}>
          {wide ? '标准宽' : '宽版'}
        </button>
        <span className="grow" />
        {toolbarExtra}
        {!reading && onOpenDiff && (
          <button title="草稿版本对照与恢复" onClick={onOpenDiff}>
            <History />
            草稿版本
          </button>
        )}
        <button title="复制标题与纯正文" onClick={guard(copyChapter)}>
          <Copy />
          复制
        </button>
        {onExport && (
          <button disabled={!chapter.body?.trim() || !!S.busy || !!S.lock} onClick={onExport}>
            <Download />
            导出本章
          </button>
        )}
      </div>
      <div className={'sheet ' + (wide ? 'wide' : '')}>
        <div className="row between sheetHead">
          <span className="kicker">
            第 {chapter.n} 章　
            <ChapterBadge chapter={reading} full />
          </span>
          {metaRight}
        </div>
        {livePreview || (
          <>
            <input
              className="headline"
              readOnly={readOnly}
              placeholder={titlePlaceholder}
              value={chapter.title || ''}
              onChange={(e) => onTitleChange?.(e.target.value)}
            />
            <textarea
              ref={ta}
              style={{ fontSize: size, lineHeight: spacing }}
              className="editor"
              readOnly={readOnly}
              placeholder={bodyPlaceholder}
              spellCheck={false}
              value={chapter.body || ''}
              onChange={(e) => onBodyChange?.(e.target.value)}
              onScroll={(e) => {
                if (chapter?.n != null) sessionStorage[b.id + '-' + chapter.n] = e.currentTarget.scrollTop
              }}
            />
          </>
        )}
        <div className="row between foot">
          <div className="row wrap footMeta">
            <span>
              {count(chapter.body || '')} 字
              {footLeftExtra ? ' · ' + footLeftExtra : ''}
              {statusText ? ' · ' + statusText : ''}
            </span>
          </div>
          {footRight}
        </div>
      </div>
    </section>
  )
}
