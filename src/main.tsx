import { AuthorDesk, LedgerDesk, Handoff } from './workflow17'
import {
  StageBar,
  Completion,
  ChangeGroups,
  VersionPanel,
  Planner,
  Continuity,
  CheckList,
  BudgetPanel,
  IssueSummary,
} from './quality'
import { applied, needsDecision, outstanding, tickets, rounds, severity, pendingAuthor } from './policy.mjs'
import { setDecision, revalidate, checkpointDraft } from './engine'
import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { diffChars } from 'diff'
import {
  Activity,
  Feather,
  BookOpen,
  LibraryBig,
  Layers3,
  NotebookPen,
  ClipboardCheck,
  Settings2,
  History,
  Plus,
  ChevronRight,
  ChevronLeft,
  Search,
  Moon,
  Sun,
  ArrowRight,
  ArrowUpRight,
  FileText,
  Users,
  Box,
  GitBranch,
  Clock3,
  Compass,
  Bookmark,
  ShieldCheck,
  PanelRight,
  Maximize,
  Minimize,
  Copy,
  Check,
  X,
  Download,
  FolderOpen,
  RotateCcw,
  Upload,
  PenLine,
  Sparkles,
  SlidersHorizontal,
  BookMarked,
  Square,
  Pin,
  AlignLeft,
  ScrollText,
  Archive,
  Network,
  Trash2,
  FilePlus2,
  Lightbulb,
  ChevronDown,
  RefreshCw,
  Link,
  TriangleAlert,
  ChevronUp,
  Cloud,
  Folder,
  Eye,
  Library,
} from 'lucide-react'
import {
  S,
  set,
  bind,
  init,
  go,
  openBook,
  guard,
  run,
  call,
  edit,
  patchDraft,
  manualMode,
  flush,
  read,
  resume,
  verify,
  finish,
  toast,
  error,
  choose,
  makePrompt,
  applyBody,
  parseResult,
  task,
  stop,
  pipeline,
  autoLabel,
  maxCalls,
  uniquePassage,
  reviewItems,
  reviseChosen,
  submit,
  draftPage,
  reviewOnly,
  expiredReview,
  finishBlock,
  statusOf,
  exportText,
  saveConfig,
  search,
  roleOf,
  online,
} from './engine'
import { roles, groups, statuses, context, localReview, count, uid } from './model'
import { JobBar, FlowPanel, DraftPreview, Compare, Follow, RunHistory } from './progress'
import './style.css'
const nav: any[] = [
  ['home', '作品首页', BookOpen],
  ['overview', '小说总览', Layers3],
  ['write', '撰写', NotebookPen],
  ['review', '审核', ClipboardCheck],
  ['final', '定稿', BookMarked],
  ['history', '历史与备份', History],
  ['settings', 'AI 与同步', Settings2],
]
const icons = [GitBranch, Clock3, Users, Box, Bookmark, Compass, ShieldCheck, Lightbulb]
const modal = (kind, p = {}) => {
  if (
    S.live &&
    ['card', 'change', 'volume', 'next', 'prompt', 'rollback', 'idea', 'materials'].includes(kind)
  )
    return toast('本章任务运行中，请停止后编辑')
  set({ modal: { kind, ...p } })
}
const copy = async (text) => {
  await run('copy', { text })
  toast('已复制')
}
const date = (t) =>
  new Date(t).toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
const section = (g) => {
  set({ group: g, pick: null })
  go('overview')
}
const field = (name, value, onChange, hint = '') => (
  <label className="field">
    {name}
    <input placeholder={hint} value={value || ''} onChange={(e) => onChange(e.target.value)} />
  </label>
)
function Btn({ children, click, kind = '', disabled = false, title = '' }: any) {
  return (
    <button
      type="button"
      className={'btn ' + kind}
      onClick={guard(click)}
      disabled={disabled || S.lock}
      title={title || undefined}
    >
      {children}
    </button>
  )
}
function Rule({ children, right = null }: any) {
  return (
    <div className="row between">
      <h3>{children}</h3>
      {right}
    </div>
  )
}
function Scene({ tone = 0 }: { tone?: number }) {
  return (
    <svg
      className={'land tone' + tone}
      aria-hidden="true"
      viewBox="0 0 670 320"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id={'fog' + tone} x1="0%" x2="90%" y2="90%">
          <stop stopColor="var(--sky)" />
          <stop offset="1" stopColor="var(--pale)" />
        </linearGradient>
      </defs>
      <path fill={'url(#fog' + tone + ')'} d="M0 0H670V320H0z" />
      <circle cx="464" cy="109" r="37" fill="var(--sun)" />
      {Array.from({ length: 4 }, (_, k) => (
        <path
          key={k}
          fill="var(--pine)"
          opacity={[0.16, 0.28, 0.5, 0.92][k]}
          d={
            'M0 330 ' +
            Array.from({ length: 136 }, (_, i) => {
              const x = i * 5,
                y =
                  135 +
                  39 * k +
                  Math.sin(x / 61 + k * 2.4) * 37 +
                  Math.cos(x / 24 - k * 3) * 11 +
                  Math.cos(x / 9) * 3 +
                  Math.sin(i * 3) * 3 -
                  Math.max(0, x - 480) * 0.2
              return 'L' + x + ' ' + y
            }).join(' ') +
            'V330Z'
          }
        />
      ))}
      {Array.from({ length: 76 }, (_, i) => {
        const x = (i * 73) % 690,
          h = 20 + ((i * 57) % 58),
          y = 315 - (x > 400 ? (x - 400) * 0.28 : 0) + Math.sin(x / 39) * 12
        return (
          <path
            key={i}
            transform={'translate(' + x + ',' + y + ') scale(' + h / 100 + ')'}
            d="M0 -100L-11 -59L-6 -62L-17 -33L-10 -37L-22 -4L-2 -7L-2 70H2V-7L23 -4L11 -37L16 -33L6 -62L11 -59Z"
            fill="var(--pine)"
          />
        )
      })}
      <g transform="translate(0 34)" stroke="var(--pine)" strokeWidth="1.6" fill="none">
        <path d="M357 80q6 0 10 5q2 -6 9 -8m15 -19q5 0 8 4q3 -6 9 -7m-78 11q4 0 7 3q1 -4 7 -5" />
      </g>
    </svg>
  )
}
function Side() {
  const b = S.b
  return (
    <aside className="rail">
      <div className="logo">
        <i>
          <Feather size={23} />
        </i>
        墨序<span>MOXU</span>
      </div>
      <button className="bookselect" onClick={guard(() => go('shelf'))}>
        <LibraryBig />
        <span>{b?.title.split('：')[0] || '我的书架'}</span>
        <ChevronDown />
      </button>
      <small>创作空间</small>
      {nav.slice(0, 5).map(([id, name, I]) => (
        <button key={id} disabled={!b} className={S.page === id ? 'on' : ''} onClick={guard(() => go(id))}>
          <I />
          {name}
          {b?.draft && id === draftPage(b.draft) && id !== 'write' && <i className="dot" />}
        </button>
      ))}
      <small>管理</small>
      {nav.slice(5).map(([id, name, I]) => (
        <button key={id} disabled={!b} className={S.page === id ? 'on' : ''} onClick={guard(() => go(id))}>
          <I />
          {name}
        </button>
      ))}
      <div className="grow" />
      <div className="railfoot">
        <span className="dot" />
        本地作品库 <span className="push">v1.7.1</span>
      </div>
    </aside>
  )
}
function ImportButtons() {
  const preview = async (zip) => {
    const info = await run('preview', { zip })
    if (info) modal('import', { info })
  }
  return (
    <div className="row">
      <Btn click={async()=>{await flush(); const b=await run('demo');await openBook(b.id)}}>体验样书</Btn>
      <Btn click={() => preview(true)}>
        <RotateCcw />
        恢复备份
      </Btn>
      <Btn click={() => preview(false)}>
        <Upload />
        导入作品
      </Btn>
      <Btn click={() => modal('new')} kind="primary">
        <Plus />
        新建作品
      </Btn>
    </div>
  )
}
function Shelf() {
  const [loc, L] = useState<any>({})
  useEffect(() => {
    run('location').then(L).catch(error)
  }, [])
  async function change(reset) {
    await flush()
    if (await run('switch', { reset })) {
      set({ books: await run('list'), b: null })
      L(await run('location'))
    }
  }
  return (
    <main className="content">
      <div className="row between">
        <h1>我的书架</h1>
        <ImportButtons />
      </div>
      <p className="muted">本地作品库 · {S.books.length} 部作品</p>
      <details>
        <summary>书库位置</summary>
        <p className="pre">{loc.dir}</p>
        <small>选择其他位置会打开该目录下的“墨序书库”。原库内容保留在原处，可用 ZIP 在两处之间迁移。</small>
        <div className="row">
          <Btn click={() => change(false)}>选择书库位置</Btn>
          {loc.custom && <Btn click={() => change(true)}>返回默认书库</Btn>}
        </div>
      </details>
      <div className="shelves">
        {S.books.map((b, i) => (
          <button className="book" key={b.id} onClick={guard(() => openBook(b.id))}>
            <div className="cover">
              <Scene tone={i % 3} />
              <strong>{b.title}</strong>
            </div>
            <h3>{b.title}</h3>
            <span className="muted">
              {b.latest} 章已定稿　·　{date(b.updated)}
            </span>
          </button>
        ))}
      </div>
      {!S.books.length && (
        <div className="empty">
          <Library size={38} />
          <h2>为第一个故事留一页纸</h2>
          <p>从书名开始，也可以导入已有的章节与笔记。</p>
        </div>
      )}
    </main>
  )
}
function ChapterBadge({ chapter = null, full = false }: any) {
  const info = statusOf(S.b, chapter)
  return (
    <span
      className={'chapterBadge ' + (chapter ? 'sealed' : info.state === '待确认' ? 'ready' : 'editing')}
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
function ExportPanel({ initial, n }) {
  const b = S.b
  const [scope, scopeTo] = useState(initial),
    [format, formatTo] = useState('txt'),
    [from, startAt] = useState(1),
    [to, endAt] = useState(b.latest),
    [volume, pickVolume] = useState(b.chapters.at(-1)?.volume || '')
  const draft = scope === 'draft'
  const valid = Number.isInteger(from) && Number.isInteger(to) && from > 0 && from <= to && to <= b.latest
  const rows = draft
    ? [b.draft]
    : b.chapters.filter(
        (c) =>
          scope === 'all' ||
          (scope === 'chapter' && c.n === n) ||
          (scope === 'range' && valid && c.n >= from && c.n <= to) ||
          (scope === 'volume' && c.volume === volume),
      )
  const label = (c) => '第 ' + c.n + ' 章 · ' + (c.title || '未命名')
  return (
    <>
      <div className="exportChoices">
        {[
          ['txt', 'TXT', '纯文本 · UTF-8'],
          ['docx', 'Word', '可编辑文档 · .docx'],
        ].map(([key, title, desc]) => (
          <button key={key} aria-pressed={format === key} onClick={() => formatTo(key)}>
            <FileText />
            <div>
              <b>{title}</b>
              <small>{desc}</small>
            </div>
            {format === key && <Check className="push" />}
          </button>
        ))}
      </div>
      <label className="field">
        导出范围
        <select value={scope} onChange={(e) => scopeTo(e.target.value)}>
          {initial === 'draft' && <option value="draft">当前章 · 未定稿</option>}
          {initial === 'chapter' && <option value="chapter">当前章 · 已定稿</option>}
          {b.latest > 0 && (
            <>
              <option value="all">全书 · 仅已定稿</option>
              <option value="volume">整卷 · 仅已定稿</option>
              <option value="range">指定章节 · 仅已定稿</option>
            </>
          )}
        </select>
      </label>
      {scope === 'volume' && (
        <select aria-label="选择卷" value={volume} onChange={(e) => pickVolume(e.target.value)}>
          {[...new Set<string>(b.chapters.map((c) => c.volume))].map((v) => (
            <option key={v} value={v}>
              {v || '未分卷'}
            </option>
          ))}
        </select>
      )}
      {scope === 'range' && (
        <div className="row">
          <label className="field grow">
            起始章
            <input
              type="number"
              min={1}
              max={b.latest}
              value={from || ''}
              onChange={(e) => startAt(Number(e.target.value))}
            />
          </label>
          <label className="field grow">
            结束章
            <input
              type="number"
              min={1}
              max={b.latest}
              value={to || ''}
              onChange={(e) => endAt(Number(e.target.value))}
            />
          </label>
        </div>
      )}
      <div className={draft ? 'warning' : 'flowNote'}>
        {rows.length ? (
          <>
            <b>{draft ? '未定稿 · 文件名将保留标记' : '已定稿 · 共 ' + rows.length + ' 章'}</b>
            <div>
              {label(rows[0])}
              {rows.length > 1 ? '　至　' + label(rows.at(-1)) : ''}
            </div>
          </>
        ) : (
          '请填写有效的定稿章节范围'
        )}
      </div>
      <small>仅导出章号、标题和正文。不会导出审核意见、设定或历史稿，也不会改变定稿状态。</small>
      <Btn
        kind="primary"
        disabled={!rows.length || !!S.busy}
        click={() => exportText({ scope, format, n, from, to, volume })}
      >
        <Download />
        选择保存位置
      </Btn>
    </>
  )
}
function Home() {
  const b = S.b,
    d = b.draft,
    last = b.chapters.at(-1),
    words = b.chapters.reduce((n, x) => n + x.words, 0)
  const due = b.cards.filter((c) => c.group === '伏笔' && c.status !== '已回收')
  const countG = (g) => b.cards.filter((c) => c.group === g).length
  return (
    <main className="content">
      <Completion />
      <Handoff home />
      <section className="hero">
        <Scene />
        <div className="fog" />
        <div className="heroInner">
          <div className="kicker">
            <BookMarked /> {b.volume}　 /　 {b.latest} 章已定稿
          </div>
          <h1>{b.title}</h1>
          <div className="sub">
            {last ? '上次定稿　 第' + b.latest + '章　' + last.title : '从一个念头开始，写下第一章'}
          </div>
          <div className="row">
            <Btn kind="primary large" click={() => resume(!!b.latest)}>
              <Feather />
              {d
                ? draftPage(d) === 'final'
                  ? '继续定稿'
                  : draftPage(d) === 'review'
                    ? '继续审核'
                    : '继续草稿'
                : b.latest
                  ? '续写'
                  : '写第一章'}
              <ArrowRight />
            </Btn>
            <Btn kind="soft large" click={() => section('大纲')}>
              查看总览
            </Btn>
            {b.latest > 0 && (
              <Btn
                kind="soft large"
                disabled={!!S.busy}
                click={() => modal('manuscript', { initial: 'all' })}
              >
                <Download />
                导出正文
              </Btn>
            )}
          </div>
        </div>
      </section>
      <div className="stats">
        {[
          ['正文总字数', words.toLocaleString(), AlignLeft, '情节'],
          ['人物资料', countG('人物'), Users, '人物'],
          ['道具与资源', countG('道具'), Box, '道具'],
          ['未回收伏笔', due.length, GitBranch, '伏笔'],
        ].map(([label, num, I, g]: any) => (
          <button key={label} onClick={() => section(g)}>
            <i>
              <I />
            </i>
            <div>
              <div className="muted">{label}</div>
              <strong>{num}</strong>
            </div>
            <ChevronRight className="push" />
          </button>
        ))}
      </div>
      <div className="homegrid">
        <div className="stack">
          <section className="panel">
            <Rule
              right={
                <Btn kind="plain" click={() => modal('next')}>
                  <PenLine />
                  编辑思路
                </Btn>
              }
            >
              <Compass /> 第 {b.latest + 1} 章 · 创作衔接
            </Rule>
            <p className="lead">
              {(d?.goal ?? b.next) || '写下这一章的场景、冲突与结尾，或到小说总览与 AI 讨论构思。'}
            </p>
            {d && (
              <div className="flowNote">
                <b>
                  第 {d.n} 章 · <ChapterBadge full />
                </b>
                <div>
                  已确认至第 {b.latest} 章 · {d.changes.length} 项待更新，定稿后进入总览
                </div>
                {!!d.next && (
                  <details>
                    <summary>下一章衔接草案</summary>
                    <p>{d.next}</p>
                  </details>
                )}
              </div>
            )}
            <div className="row wrap">
              {['正文', '总览', '本地备份'].map((s, i) => (
                <span className="ok" key={s}>
                  {i === 2 && !b.backed ? <TriangleAlert /> : <Check />}
                  {s}
                  {i === 2 && !b.backed ? '待补齐' : i === 2 ? '已保存' : b.latest ? '已更新' : '已就绪'}
                </span>
              ))}
              {b.pending.length > 0 && (
                <button onClick={() => go('settings')}>同步待处理 {b.pending.length}</button>
              )}
            </div>
          </section>
          <section className="panel">
            <Rule
              right={
                <Btn kind="plain" click={() => section('情节')}>
                  全部章节
                  <ChevronRight />
                </Btn>
              }
            >
              <ScrollText /> 最近定稿
            </Rule>
            {[...b.chapters]
              .reverse()
              .slice(0, 4)
              .map((c) => (
                <button key={c.n} className="chapterRow" onClick={guard(() => read(c.n))}>
                  <span>第 {c.n} 章</span>
                  <b>{c.title}</b>
                  <ChapterBadge chapter={c} />
                  <span className="push">{c.words} 字</span>
                  <ChevronRight />
                </button>
              ))}
            {!last && <p className="muted">定稿后的章节会出现在这里。</p>}
          </section>
        </div>
        <div className="stack">
          <section className="panel">
            <Rule
              right={
                <Btn kind="plain" click={() => section('伏笔')}>
                  <ArrowUpRight />
                </Btn>
              }
            >
              <Bookmark /> 伏笔追踪
            </Rule>
            {due.slice(0, 4).map((c) => (
              <button key={c.id} className="thread" onClick={() => modal('card', { card: c })}>
                <div className="row between">
                  <b>{c.title}</b>
                  <small>{c.status || '待推进'}</small>
                </div>
                <p>{c.text}</p>
              </button>
            ))}
            {!due.length && <p className="muted">当前没有待回收的伏笔。</p>}
          </section>
          <section className="panel">
            <Rule
              right={
                <Btn kind="plain" click={() => go('settings')}>
                  <Settings2 />
                </Btn>
              }
            >
              <Sparkles /> AI 分工
            </Rule>
            {Object.entries(roles).map(([id, name]) => (
              <div key={id} className="agent">
                <span>{name}</span>
                <b>
                  {online(id)
                    ? S.config[id].model ||
                      { agy: 'Antigravity', codex: 'Codex', dsh: 'DSH' }[S.config[id].type] ||
                      S.config[id].type
                    : '手动'}
                </b>
              </div>
            ))}
          </section>
        </div>
      </div>
    </main>
  )
}
function useDraftForm(base) {
  const [v, V] = useState(base)
  return [v, (p) => V({ ...v, ...p })] as const
}
function CardForm({ base, save, del }: any) {
  const [v, patch] = useDraftForm(base)
  return (
    <div className="stack">
      <div className="row">
        <select value={v.group} onChange={(e) => patch({ group: e.target.value })}>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <input
          className="grow"
          placeholder="名称"
          value={v.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
      </div>
      <div className="row">
        <span>关联章节</span>
        <input
          className="short"
          type="number"
          min="0"
          max={S.b.latest + 1}
          value={v.chapter || 0}
          onChange={(e) => patch({ chapter: +e.target.value })}
        />
        <input
          className="grow"
          list="st"
          value={v.status || ''}
          onChange={(e) => patch({ status: e.target.value })}
          placeholder="状态 / 计划回收章"
        />
        <datalist id="st">
          {statuses.map((x) => (
            <option value={x} key={x} />
          ))}
        </datalist>
      </div>
      <textarea
        rows={10}
        placeholder="内容、来源、已知范围或状态变化…"
        value={v.text}
        onChange={(e) => patch({ text: e.target.value })}
      />
      {v.group === '伏笔' && (
        <label>
          预计回收章（可选）
          <input
            type="number"
            min={1}
            value={v.due || ''}
            onChange={(e) => patch({ due: +e.target.value || null })}
          />
        </label>
      )}
      {v.trail?.length > 0 && (
        <details>
          <summary>历次变化 · {v.trail.length} 条</summary>
          {v.trail.map((c, i) => (
            <div key={i}>
              <b>
                {c.chapter ? '第 ' + c.chapter + ' 章' : '最初设定'}　{c.status}
              </b>
              <p>{c.text}</p>
            </div>
          ))}
        </details>
      )}
      <div className="row">
        {del && (
          <Btn kind="plain danger" click={del}>
            <Trash2 />
            移除
          </Btn>
        )}
        <span className="grow muted">{v.source}</span>
        <Btn kind="primary" disabled={!v.title.trim() || !v.text.trim()} click={() => save(v)}>
          保存
        </Btn>
      </div>
    </div>
  )
}
const blank = (g = '笔记') => ({ id: uid(), group: g, title: '', text: '', chapter: 0, status: '' })
function Overview() {
  const b = S.b,
    g = S.group
  const [filter, F] = useState('')
  const data = b.cards.filter((x) => x.group === g && (x.title + x.text).includes(filter))
  const vols = [...new Set<string>(b.chapters.map((c) => c.volume))]
  return (
    <main className="content">
      <div className="row between">
        <h1>小说总览</h1>
        <div className="row">
          <Btn click={() => modal('idea')}>
            <Sparkles />
            讨论构思
          </Btn>
          <Btn kind="primary" click={() => modal('card', { card: blank(g) })}>
            <Plus />
            添加{g}
          </Btn>
        </div>
      </div>
      <div className="tabs">
        {groups.map((x, i) => {
          const I = icons[i]
          return (
            <button
              key={x}
              className={x === g ? 'on' : ''}
              onClick={() => {
                F('')
                section(x)
              }}
            >
              <I />
              {x}
            </button>
          )
        })}
      </div>
      <div className="row between">
        <h3>
          {g} <small>{data.length} 条</small>
        </h3>
        <input placeholder={'筛选' + g + '资料'} value={filter} onChange={(e) => F(e.target.value)} />
      </div>
      {g === '大纲' && vols.length > 0 && (
        <div className="panel outline">
          <h3>卷章树</h3>
          {vols.map((v) => (
            <details key={v}>
              <summary>
                {v}　·　{b.chapters.filter((c) => c.volume === v).length} 章
              </summary>
              <div className="outlineGrid">
                {b.chapters
                  .filter((c) => c.volume === v)
                  .map((c) => (
                    <button key={c.n} onClick={guard(() => read(c.n))}>
                      第{c.n}章　{c.title} <ChapterBadge chapter={c} />
                    </button>
                  ))}
              </div>
            </details>
          ))}
        </div>
      )}
      <Continuity overview />
      <div className="catalog">
        {data.map((c) => (
          <article className="panel record" key={c.id}>
            <div className="row between">
              <b>{c.title}</b>
              <small>{c.status}</small>
            </div>
            <button onClick={() => modal('card', { card: c })}>
              <p>{c.text}</p>
            </button>
            <div className="row between">
              {c.chapter ? (
                <Btn kind="plain" click={() => read(c.chapter)}>
                  第{c.chapter}章<ChevronRight />
                </Btn>
              ) : (
                <span className="muted">全书</span>
              )}
              <Btn kind="plain" click={() => modal('card', { card: c })}>
                查看与编辑
                <PenLine />
              </Btn>
            </div>
          </article>
        ))}
      </div>
      {!data.length && <div className="empty">没有匹配的{g}资料</div>}
      {g === '情节' && (
        <section className="panel">
          <h3>全书时间线</h3>
          {b.chapters
            .filter((c) => (c.title + c.summary).includes(filter))
            .map((c) => (
              <details key={c.n}>
                <summary>
                  第 {c.n} 章　{c.title}
                </summary>
                <p className="lead">{c.summary}</p>
                <Btn click={() => read(c.n)}>查看原文</Btn>
              </details>
            ))}
        </section>
      )}
    </main>
  )
}

function Picks() {
  const b = S.b,
    all = context(b, ''),
    facts = context(b, '', 'changes'),
    over = all.filter((c) => c.reason === '预算未选').length
  return (
    <div className="stack compact">
      <div className="row between">
        <b>本书可用范围</b>
        <Btn kind="plain" click={() => edit({ pins: [], omit: [] })}>
          恢复自动
        </Btn>
      </div>
      <div className="row wrap">
        {[...groups, '前文'].map((x) => (
          <label className="tick" key={x}>
            <input
              type="checkbox"
              checked={b.allow.includes(x)}
              onChange={() =>
                edit({ allow: b.allow.includes(x) ? b.allow.filter((y) => y !== x) : [...b.allow, x] })
              }
            />
            {x}
          </label>
        ))}
      </div>
      <small>
        撰写与审核参考 {all.filter((c) => c.selected).length} 项，提取变化参考{' '}
        {facts.filter((c) => c.selected).length}{' '}
        项。单条排除只限本章，分类开关和指定资料跨章保留。勾选前文会加入全文。
      </small>
      <input
        placeholder="查找资料名称或摘要"
        value={S.term || ''}
        onChange={(e) => set({ term: e.target.value })}
      />
      {over > 0 && <div className="warning">有 {over} 项超出自动选材预算，必要时请手动指定。</div>}
      <b>撰写与审核 · 点击条目查看详情</b>
      {all
        .filter((c) => (c.title + c.text).includes(S.term || ''))
        .map((c) => (
          <div className="pick" key={c.id}>
            <input
              aria-label={c.title}
              type="checkbox"
              checked={c.selected}
              onChange={() => choose(c.id, !c.selected)}
            />
            <details>
              <summary>
                {c.title} <small>{c.reason}</small>
              </summary>
              <p>{c.text}</p>
              <small>{c.source}</small>
            </details>
            <button
              title={c.pin ? '取消指定' : '指定必选'}
              onClick={() =>
                c.pin ? edit({ pins: b.pins.filter((x) => x !== c.id) }) : choose(c.id, true)
              }
              className={c.pin ? 'green' : ''}
            >
              <Pin />
            </button>
          </div>
        ))}
    </div>
  )
}
const preview = async (kind, remark = '') =>
  modal('prompt', { kindName: kind, text: await makePrompt(kind, remark) })
function ChapterDirectory() {
  const b = S.b,
    r = S.reading,
    d = b.draft
  const selected = useRef<HTMLButtonElement>(null)
  const [q, searchFor] = useState('')
  const [filter, filterBy] = useState('全部')
  const match = (c) =>
    !q.trim() || ('第' + c.n + '章' + (c.title || '未命名草稿') + (c.volume || b.volume)).includes(q.trim())
  const list = filter === '未定稿' ? [] : b.chapters.filter(match)
  const draft = d && match(d) && filter !== '已定稿'
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [r?.n, d?.n, q, filter])
  function current() {
    searchFor('')
    filterBy('全部')
    if (d) return go('final')
    if (b.latest) return read(b.latest)
  }
  return (
    <aside className="chapterShelf">
      <div className="dirHead">
        <div className="row between">
          <h3>章节目录</h3>
          <button className="inkLink" onClick={guard(current)}>
            {d ? '回到当前稿' : '定位末章'}
          </button>
        </div>
        <small>
          {b.latest} 章已定稿　·　{d ? '1 章未定稿' : '全部已定稿'}
        </small>
        <input
          type="search"
          aria-label="搜索章节"
          placeholder="章号、标题或卷名"
          value={q}
          onChange={(e) => searchFor(e.target.value)}
        />
        <div className="dirFilters">
          {['全部', '未定稿', '已定稿'].map((x) => (
            <button key={x} aria-pressed={filter === x} onClick={() => filterBy(x)}>
              {x}
            </button>
          ))}
        </div>
      </div>
      <div className="chapters">
        {draft && (
          <>
            <small>当前稿件</small>
            <button
              ref={!r ? selected : null}
              className={!r ? 'on' : ''}
              onClick={guard(() => go('final'))}
            >
              <span className="chapterName">
                第{d.n}章　{d.title || '未命名草稿'}
              </span>
              <ChapterBadge full />
            </button>
          </>
        )}
        {list.map((c, i) => (
          <React.Fragment key={c.n}>
            {list[i - 1]?.volume !== c.volume && <small>{c.volume}</small>}
            <button
              ref={r?.n === c.n ? selected : null}
              className={r?.n === c.n ? 'on' : ''}
              onClick={guard(() => read(c.n))}
            >
              <span className="chapterName" title={c.title}>
                第{c.n}章　{c.title}
              </span>
              <ChapterBadge chapter={c} full />
            </button>
          </React.Fragment>
        ))}
        {!list.length && !draft && <p className="muted">没有匹配的章节</p>}
      </div>
    </aside>
  )
}
function Finalization() {
  const b = S.b,
    r = S.reading,
    d = r || b.draft
  if (!d)
    return (
      <main className="content">
        <h2>章节目录</h2>
        <p>还没有章节。写好第一章后，可在这里核对正文和总览变化。</p>
        <Btn kind="primary" click={() => go('write')}>
          写第一章
        </Btn>
      </main>
    )
  return (
    <div className={'finalWorkspace ' + (r ? 'sealedView ' : '') + (S.focus ? 'focus' : '')}>
      {!S.focus && <ChapterDirectory />}
      <Writing finalView key={'paper-' + d.n} />
      {!S.focus && !r && <FinalChecks key={'checks-' + d.n} />}
    </div>
  )
}

function Writing({ finalView = false } = {}) {
  const b = S.b,
    r = finalView ? S.reading : null,
    d = r || b.draft,
    ta = useRef<HTMLTextAreaElement>(null)
  const [selection, Sel] = useState<any>(null)
  const [size, Size] = useState(+(localStorage.font || 18))
  const [spacing, Space] = useState(+(localStorage.spacing || 2))
  const [wide, Wide] = useState(localStorage.wide === 'y')
  useEffect(() => {
    if (ta.current) ta.current.scrollTop = Number(sessionStorage[b.id + '-' + d?.n] || 0)
    Sel(null)
  }, [d?.n, !!r])
  if (!d) return null
  const step = (k) => task(k, d.remark)
  const paper = (
    <div className="paper">
      <div className="toolbar row">
        <button title="专注模式" onClick={() => set({ focus: !S.focus })}>
          {S.focus ? <Minimize /> : <Maximize />}
        </button>
        <button onClick={() => Size(+(localStorage.font = Math.max(14, size - 1)))}>A−</button>
        <span>{size}</span>
        <button onClick={() => Size(+(localStorage.font = Math.min(30, size + 1)))}>A+</button>
        <button
          title="切换行距"
          onClick={() => Space(+(localStorage.spacing = spacing === 2 ? 2.35 : spacing > 2 ? 1.7 : 2))}
        >
          行距 {spacing}
        </button>
        <button
          title="切换正文宽度"
          onClick={() => {
            localStorage.wide = wide ? 'n' : 'y'
            Wide(!wide)
          }}
        >
          {wide ? '窄版' : '宽版'}
        </button>
        <span className="grow" />
        {r && b.auditTrail?.[r.n]?.runCount > 0 && (
          <button
            onClick={guard(async () => {
              const rows = await call('chapterRuns', { n: r.n })
              if (S.reading === r) modal('runHistory', { rows, n: r.n })
            })}
          >
            <History />
            流程记录
          </button>
        )}
        {r && b.auditTrail?.[r.n]?.versionCount > 0 && (
          <button
            onClick={guard(async () => {
              const archive = await call('chapterVersions', { n: r.n }),
                rows = await call('chapterRuns', { n: r.n })
              if (S.reading === r) modal('versionArchive', { archive, rows, n: r.n })
            })}
          >
            <History />
            定稿版本
          </button>
        )}
        {!r && (
          <button title="版本对照" onClick={() => modal('diff')}>
            <History />
            对照
          </button>
        )}
        <button
          title="复制标题与纯正文"
          onClick={guard(() => copy('第' + d.n + '章 ' + d.title + '\n\n' + d.body))}
        >
          <Copy />
          复制
        </button>
        <button
          disabled={!d.body.trim() || !!S.busy || !!S.lock}
          onClick={() => modal('manuscript', { initial: r ? 'chapter' : 'draft', n: d.n })}
        >
          <Download />
          导出本章
        </button>
      </div>
      <div className={'sheet ' + (wide ? 'wide' : '')}>
        <div className="row between">
          <span className="kicker">
            第 {d.n} 章　
            <ChapterBadge chapter={r} full />
          </span>
          {r ? (
            <Btn kind="plain" disabled={!!S.busy} click={() => resume()}>
              {b.draft ? '回到当前章' : '续写'}
              <ArrowRight />
            </Btn>
          ) : finalView ? (
            <small>{b.volume} · 定稿前预览</small>
          ) : (
            <Btn kind="plain" click={() => modal('volume')}>
              {b.volume}
              <PenLine />
            </Btn>
          )}
        </div>
        {!finalView && S.live?.kind === 'write' ? (
          <DraftPreview />
        ) : (
          <>
            <input
              className="headline"
              readOnly={finalView || !!S.live}
              placeholder="输入章节标题"
              value={d.title}
              onChange={(e) => patchDraft({ title: e.target.value })}
            />
            <textarea
              ref={ta}
              style={{ fontSize: size, lineHeight: spacing }}
              className="editor"
              readOnly={finalView || !!S.live}
              placeholder={finalView ? '还没有正文，请返回撰写。' : '在这里落笔，或从右侧发起 AI 起草…'}
              spellCheck={false}
              value={d.body}
              onChange={(e) => patchDraft({ body: e.target.value })}
              onScroll={(e) => (sessionStorage[b.id + '-' + d.n] = e.currentTarget.scrollTop)}
              onSelect={(e) => {
                const t = e.currentTarget
                Sel(
                  t.selectionStart === t.selectionEnd
                    ? null
                    : {
                        start: t.selectionStart,
                        end: t.selectionEnd,
                        text: t.value.slice(t.selectionStart, t.selectionEnd),
                      },
                )
              }}
            />
          </>
        )}
        <div className="row between foot">
          <span>
            {count(d.body)} 字 ·{' '}
            {finalView ? '只读' : S.live ? '任务中 · 只读' : S.saving ? '保存中' : '本地已保存'}
          </span>
          {r ? (
            <div className="row">
              <Btn disabled={d.n <= 1} click={() => read(d.n - 1)}>
                上一章
              </Btn>
              <Btn disabled={d.n >= b.latest} click={() => read(d.n + 1)}>
                下一章
              </Btn>
            </div>
          ) : finalView ? (
            <div className="row wrap">
              <Btn kind="plain" click={() => go('write')}>
                <PenLine />
                返回撰写
              </Btn>
              <Btn disabled={!d.body.trim()} click={() => go('review')}>
                <ClipboardCheck />
                继续审核
              </Btn>
            </div>
          ) : (
            <div className="row wrap">
              <Btn kind="primary" disabled={!!S.busy || !d.body.trim()} click={() => submit()}>
                <ClipboardCheck />
                进入审核
              </Btn>
              <Btn
                kind=""
                disabled={!!S.busy || !d.body.trim()}
                click={() => submit(true)}
                title="打开核对面板，不调用模型"
              >
                <Check />
                直接定稿
              </Btn>
            </div>
          )}
        </div>
      </div>
    </div>
  )
  if (finalView) return paper
  return (
    <div className={'writing ' + (S.focus ? 'focus' : '')}>
      {paper}
      {!S.focus && (
        <aside className="assistant">
          <div className="tabs">
            {['任务', '规划', '进度', '资料', '记录'].map((t) => (
              <button key={t} className={S.side === t ? 'on' : ''} onClick={() => set({ side: t })}>
                {t}
              </button>
            ))}
          </div>
          {S.side === '规划' ? (
            <Planner />
          ) : S.side === '进度' ? (
            <>
              <FlowPanel />
              {!S.live && (
                <button className="btn flowReturn" onClick={() => set({ side: '任务' })}>
                  返回写作任务
                </button>
              )}
            </>
          ) : S.side === '任务' ? (
            <div className="stack compact">
              <Handoff />
              <Rule
                right={
                  <Btn kind="plain" click={() => go('settings')}>
                    <Settings2 />
                  </Btn>
                }
              >
                本章目标
              </Rule>
              <textarea
                rows={6}
                readOnly={!!S.live}
                placeholder="本章需要发生什么？"
                value={d.goal}
                onChange={(e) => patchDraft({ goal: e.target.value })}
              />
              <label>写作要求 / 修改意见</label>
              <textarea
                rows={3}
                readOnly={!!S.live}
                placeholder="语气、节奏、预期效果…"
                value={d.remark}
                onChange={(e) => patchDraft({ remark: e.target.value })}
              />
              <Btn click={() => set({ side: '资料' })}>
                <Layers3 />
                已选 {context(b, '').filter((c) => c.selected).length} 份资料
                <ChevronRight />
              </Btn>

              <div className="row wrap">
                <Btn
                  kind="primary"
                  disabled={!!S.busy || !!d.auto || !!d.pendingStep || !!d.accepted?.length}
                  click={() => step(d.body ? 'revise' : 'write')}
                >
                  <PenLine />
                  {d.body ? '全文修订' : '仅起草'}
                </Btn>
                <Btn
                  disabled={!selection || !!S.busy || !!d.auto || !!d.pendingStep || !!d.accepted?.length}
                  click={() => task('selection', d.remark, selection)}
                >
                  选段改写
                </Btn>
              </div>
              {!d.body.trim() && (
                <>
                  <Btn disabled={!!S.busy} click={pipeline}>
                    <Sparkles />
                    起草、审核并修订
                  </Btn>
                  <small>自动流程最多 {maxCalls()} 次请求，完成后等你确认。</small>
                </>
              )}
              {d.auto || d.pendingStep || d.accepted?.length ? (
                <Btn click={() => go('review')}>
                  继续处理审核任务 <ArrowRight />
                </Btn>
              ) : d.body.trim() ? (
                <small>全文修订按上方要求改稿。如需审稿或自动审核与修订，请进入审核页。</small>
              ) : null}
              <Btn kind="plain" click={() => preview(d.body ? 'revise' : 'write', d.remark)}>
                <Eye />
                预览或手动交接任务
              </Btn>
              <small>
                {online('write') ? '撰写 · ' + S.config.write.type : '撰写 AI 未连接，可先手写'}
                　·　最多修订 {rounds(b)} 轮
              </small>
            </div>
          ) : S.side === '资料' ? (
            <Picks />
          ) : (
            <div className="stack compact">
              <Btn disabled={!!S.busy} click={() => checkpointDraft()}>
                保存完整版本
              </Btn>
              <Btn click={() => modal('diff')}>查看修订版本</Btn>
              {S.last && (
                <details open>
                  <summary>最近返回内容</summary>
                  <p className="pre">{S.last}</p>
                </details>
              )}
              {b.log.map((l, i) => (
                <details key={i}>
                  <summary>{l.request || date(l.stamp)}</summary>
                  <p className="pre">{l.text}</p>
                </details>
              ))}
            </div>
          )}
        </aside>
      )}
    </div>
  )
}
function Review() {
  const b = S.b,
    d = b.draft,
    area = useRef<HTMLTextAreaElement>(null)
  const jump = (id) => {
    set({ inspect: false })
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }))
  }
  if (!d) return null
  const [cat, setCat] = useState('全部')
  const unhandled = !!d.accepted?.length
  const obsolete = expiredReview(d)
  const { len, dialogue, problems } = localReview(b)
  function locate(q) {
    const el = area.current,
      i = d.body.indexOf(q)
    if (i < 0 || !q || i !== d.body.lastIndexOf(q)) return toast('无法唯一定位，请核对当前稿')
    el.focus()
    el.setSelectionRange(i, i + q.length)
    el.scrollTop = 0
    el.scrollTop = Math.max(0, (el.scrollHeight * i) / d.body.length - el.clientHeight / 3)
  }
  const items = reviewItems(b),
    accepted = items.filter((x) => d.accepted?.includes(x.key)).map((x) => x.key)
  const nSevere = items.filter((x) => x.severity === '严重').length
  const toggle = (key) =>
    patchDraft(
      { accepted: accepted.includes(key) ? accepted.filter((k) => k !== key) : [...accepted, key] },
      false,
    )
  const disabled = !!S.busy || !!d.pendingStep || !!d.auto
  const service = (role) =>
    ({ agy: 'Antigravity', codex: 'Codex', dsh: 'DSH', off: '手动' })[S.config[role]?.type || 'off'] ||
    S.config[role]?.model ||
    'API'
  return (
    <div className="review">
      <section className="paper">
        <div className="toolbar row between">
          <Btn kind="plain" click={() => go('write')}>
            <ChevronLeft />
            返回修改
          </Btn>
          <span>
            {len} 字　·　对话 {dialogue}%
          </span>
          <Btn kind="plain" click={() => modal('diff')}>
            版本对照
          </Btn>
        </div>
        <div className="sheet">
          <div className="kicker">
            第 {d.n} 章　
            <ChapterBadge full />
          </div>
          <input
            readOnly
            className="headline"
            placeholder="填写章节标题"
            value={d.title}
            onChange={(e) => patchDraft({ title: e.target.value })}
          />
          <textarea
            readOnly
            ref={area}
            className="editor"
            spellCheck={false}
            value={d.body}
            onChange={(e) => patchDraft({ body: e.target.value })}
          />
          <div className="foot">
            <Btn kind="plain" click={() => copy('第' + d.n + '章 ' + d.title + '\n\n' + d.body)}>
              <Copy />
              复制标题与正文
            </Btn>
            <Btn
              kind="plain"
              disabled={!d.body.trim() || !!S.busy}
              click={() => modal('manuscript', { initial: 'draft', n: d.n })}
            >
              <Download />
              导出本章
            </Btn>
            <button className="qLink" disabled={disabled} onClick={() => jump('authorDesk')}>
              作者意见
            </button>
            <small className="push">{S.live ? '任务中 · 只读' : '审核预览 · 只读'}</small>
          </div>
        </div>
      </section>
      <aside className="reviewSide">
        <div className="reviewJump">
          <button
            aria-pressed={!!S.inspect}
            onClick={() => {
              set({ inspect: true })
              document.querySelector('.reviewSide>.stack')?.scrollTo(0, 0)
            }}
          >
            本章进度
          </button>
          <button aria-pressed={!S.inspect} onClick={() => jump('reviewCheck')}>
            <ClipboardCheck />
            审核意见 · {items.length}
          </button>
        </div>
        <div className="stack">
          {S.inspect && (
            <>
              <FlowPanel locate={locate} />
              {!S.live && <Btn click={() => jump('reviewCheck')}>查看审核意见</Btn>}
            </>
          )}
          <div id="reviewCheck">
            <small>{statusOf(b).audit} · 独立审稿只给意见</small>
          </div>
          <Rule
            right={
              <Btn click={reviewOnly} disabled={disabled || unhandled || !d.body.trim()}>
                独立审稿
              </Btn>
            }
          >
            <ClipboardCheck /> 审核意见
          </Rule>
          <div className="muted">
            本地扫描 {problems.length} 条 ·{' '}
            {obsolete ? '旧报告已过期，可重新审稿或直接人工核对' : d.report || '尚无 AI 报告，可人工审核'}
          </div>
          <AuthorDesk area={area} accepted={accepted.length} disabled={disabled} locate={locate} />
          <IssueSummary />
          {d.auto && !S.live && !S.inspect && (
            <div className="warning">
              任务尚未完成 · 待继续{autoLabel(d)}
              <Btn disabled={!!S.busy} click={pipeline}>
                继续{autoLabel(d)}
              </Btn>
              <Btn disabled={!!S.busy} click={manualMode}>
                转为手动
              </Btn>
            </div>
          )}
          {d.stopReason && <div className="warning">{d.stopReason}</div>}
          {d.reviewKey && (
            <Btn kind="plain" disabled={disabled || unhandled} click={() => reviewOnly(true)}>
              重新审稿 · 1 次
            </Btn>
          )}
          {d.stale && <div className="warning">正文、目标或参考资料已修改，请重新核对摘要和总览变化。</div>}
          {nSevere > 0 && (
            <div className="warning">仍有 {nSevere} 条严重意见。定稿前请核对原文和待更新总览。</div>
          )}
          {!!(items.length || d.ignored?.length || d.pendingStep || unhandled) && (
            <div className="stack reviewActions">
              <div className="row wrap">
                <b>
                  已采纳 {accepted.length} / {items.length}
                </b>
                <Btn
                  kind="plain"
                  disabled={disabled || !items.length}
                  click={() => patchDraft({ accepted: items.map((x) => x.key) }, false)}
                >
                  采纳全部
                </Btn>
                {unhandled && (
                  <Btn kind="plain" disabled={disabled} click={() => patchDraft({ accepted: [] }, false)}>
                    清空选择
                  </Btn>
                )}
                {!!d.ignored?.length && (
                  <Btn
                    kind="plain"
                    disabled={disabled}
                    click={() =>
                      patchDraft(
                        {
                          ignored: [],
                          tickets: tickets({ ...d, accepted: [] }).map((t) =>
                            t.status === '作者忽略' ? { ...t, status: '待处理' } : t,
                          ),
                        },
                        false,
                      )
                    }
                  >
                    恢复忽略
                  </Btn>
                )}
              </div>
              <small>
                采纳只做标记。执行后由 {service('write')} 修订 → {service('review')} 复审 →{' '}
                {service('plan')} 提取变化，随后停在人工审核。手动环节会跳过。
              </small>
              <Btn
                kind="primary"
                disabled={
                  !!S.busy || (!d.pendingStep && !accepted.length) || (!online('write') && !d.pendingStep)
                }
                click={() => reviseChosen()}
              >
                {d.pendingStep === 'changes'
                  ? '继续提取变化'
                  : d.pendingStep
                    ? '继续复审与提取'
                    : '按采纳意见修订并复审'}
              </Btn>
              {accepted.length === 1 &&
                !disabled &&
                online('write') &&
                uniquePassage(
                  d,
                  items.find((x) => x.key === accepted[0]),
                ) && <Btn click={() => reviseChosen(true)}>只改引文并复审 · 其余原文锁定</Btn>}
              {!!d.pendingStep && (
                <Btn disabled={!!S.busy} click={manualMode}>
                  结束本轮，转为手动
                </Btn>
              )}
            </div>
          )}
          {items.length > 0 && (
            <select aria-label="筛选审核类型" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="全部">全部类别 · {items.length}</option>
              {[...new Set(items.map((x) => x.category))].map((k: string) => (
                <option key={k} value={k}>
                  {k} · {items.filter((x) => x.category === k).length}
                </option>
              ))}
            </select>
          )}
          {items
            .filter((x) => cat === '全部' || !items.some((y) => y.category === cat) || x.category === cat)
            .map((x) => (
              <div key={x.key} className={'issue reviewItem' + (accepted.includes(x.key) ? ' chosen' : '')}>
                <b>
                  {tickets(d).find((t) => t.key === x.key)?.number || x.source} · {x.category} ·{' '}
                  {x.fresh ? '新发现 · ' : ''}
                  {x.severity || '建议'}
                </b>{' '}
                {x.message}
                {x.quote && <blockquote>{x.quote}</blockquote>}
                {x.basis && <small>依据 · {x.basis}</small>}
                {x.source === 'AI' && (
                  <small>
                    {accepted.includes(x.key) ? '已采纳' : tickets(d).find((t) => t.key === x.key)?.status}
                  </small>
                )}
                <div className="row wrap">
                  {x.quote &&
                    (d.body.indexOf(x.quote) < 0 ||
                    d.body.indexOf(x.quote) !== d.body.lastIndexOf(x.quote) ? (
                      <small>引文无法唯一匹配，请手动核对</small>
                    ) : (
                      <Btn kind="plain" click={() => locate(x.quote)}>
                        定位原文
                      </Btn>
                    ))}
                  <Btn kind="plain" disabled={disabled} click={() => toggle(x.key)}>
                    {accepted.includes(x.key) ? '撤销采纳' : '采纳'}
                  </Btn>
                  <Btn kind="plain" disabled={disabled} click={() => setDecision(x.key, '作者忽略')}>
                    忽略
                  </Btn>
                </div>
              </div>
            ))}
          <div className="row wrap">
            <Btn kind="plain" click={() => preview('review')}>
              手动交接
            </Btn>
            <Btn kind="plain" click={() => modal('materials')}>
              参考资料
            </Btn>
          </div>
        </div>
        <div className="finalBar reviewBar">
          {S.live ? (
            <div className="blockLine readyLine">{S.busy} · 可在本章进度查看结果</div>
          ) : !d.auto && !d.pendingStep && (d.authorInput?.text?.trim() || pendingAuthor(d).length) ? (
            <div className="blockLine">
              作者意见需单独或合并执行
              <Btn kind="plain" click={() => jump('authorDesk')}>
                查看作者意见
              </Btn>
            </div>
          ) : unhandled || d.auto || d.pendingStep ? (
            <div className="blockLine">
              {unhandled ? '请执行已采纳意见，或清空选择' : '请继续本轮任务，或转为手动'}
              <Btn kind="plain" click={() => jump('reviewCheck')}>
                处理意见
              </Btn>
            </div>
          ) : (
            <div className="blockLine readyLine">
              {items.length
                ? '尚有 ' + items.length + ' 条意见，确认保留原文也可前往定稿'
                : '核对完正文后，前往定稿页确认总览变化'}
            </div>
          )}
          <div className="fix">
            <Btn
              disabled={disabled || unhandled || !d.body.trim() || !online('review')}
              click={pipeline}
              title={'最多 ' + maxCalls() + ' 次模型请求，可能修改正文'}
            >
              自动审核与修订
            </Btn>
            <Btn
              kind="primary"
              disabled={disabled || unhandled || !d.body.trim()}
              click={() => submit(true)}
            >
              前往定稿 <ArrowRight />
            </Btn>
          </div>
        </div>
      </aside>
    </div>
  )
}
function FinalChecks() {
  const b = S.b,
    d = b.draft
  const blocked = finishBlock(d),
    unhandled = !!d.accepted?.length,
    disabled = !!S.busy || !!d.pendingStep || !!d.auto
  const jump = () => {
    set({ inspect: false })
    requestAnimationFrame(() => document.querySelector('.finalChecks>.stack')?.scrollTo(0, 0))
  }
  const severe = outstanding(d).length
  return (
    <aside className="reviewSide finalChecks">
      <div className="reviewJump">
        <button aria-pressed={!S.inspect} onClick={jump}>
          <BookMarked />
          定稿核对
        </button>
        <button
          aria-pressed={!!S.inspect}
          onClick={() => {
            set({ inspect: true })
            document.querySelector('.finalChecks>.stack')?.scrollTo(0, 0)
          }}
        >
          <Activity />
          本章进度
        </button>
      </div>
      <div className="stack">
        {S.inspect && (
          <>
            <FlowPanel />
            <Btn click={jump}>查看定稿核对</Btn>
          </>
        )}
        <CheckList />
        <LedgerDesk disabled={disabled || unhandled} onEdit={(card, i) => modal('change', { card, i })} />
        <Continuity />
        {severe > 0 && <div className="warning">仍有 {severe} 条严重意见，请在审核页核对。</div>}
        {d.stale && <div className="warning">正文或资料已变动，核对摘要和变化后再确认。</div>}
        <div id="finalCheck" className="finalCheck">
          <b>定稿核对 · 第 {d.n} 章</b>
          <div>
            已接受 {applied(d).filter((x) => !needsDecision(d, x)).length} 项，待核对{' '}
            {d.changes.filter((x) => needsDecision(d, x)).length} 项，拒绝{' '}
            {d.changes.length - applied(d).length} 项。定稿后保存快照。
          </div>
          <small>可手填。提取变化优先复用相同任务，重新提取会保留旧版本。</small>
        </div>
        <Rule
          right={
            <Btn disabled={disabled || unhandled || !d.body.trim()} click={() => task('changes')}>
              <Sparkles />
              提取变化
            </Btn>
          }
        >
          待更新总览
        </Rule>
        {d.changesKey && (
          <Btn
            kind="plain"
            disabled={disabled || unhandled}
            click={() => task('changes', '', undefined, true)}
          >
            重新提取 · 1 次
          </Btn>
        )}
        <label>本章情节摘要 *</label>
        <textarea
          rows={4}
          readOnly={!!S.live}
          placeholder="记录已发生的事件和重要变化…"
          value={d.summary}
          onChange={(e) => patchDraft({ summary: e.target.value }, false)}
        />
        <ChangeGroups onEdit={(card, i) => modal('change', { card, i })} />
        <div className="row wrap">
          <Btn click={() => modal('change', { card: blank('人物'), i: -1 })}>
            <Plus />
            新增变化
          </Btn>
          <select
            className="grow"
            value=""
            disabled={!!S.live}
            onChange={(e) => {
              const c = b.cards.find((x) => x.id === e.target.value)
              if (c) {
                const i = d.changes.findIndex((x) => x.id === c.id)
                modal('change', { card: i >= 0 ? d.changes[i] : c, i })
              }
            }}
          >
            <option value="">更新已有记录…</option>
            {b.cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.group} · {c.title}
              </option>
            ))}
          </select>
        </div>
        {!applied(d).length && (
          <label className="row">
            <input
              type="checkbox"
              disabled={!!S.live}
              checked={!!d.noChanges}
              onChange={(e) => patchDraft({ noChanges: e.target.checked }, false)}
            />
            确认本章无总览变化
          </label>
        )}
        <label>给下一章的创作思路</label>
        <textarea
          rows={3}
          readOnly={!!S.live}
          value={d.next}
          onChange={(e) => patchDraft({ next: e.target.value }, false)}
        />
      </div>
      <div className="finalBar">
        {S.live ? (
          <div className="blockLine readyLine">{S.busy} · 任务完成后可核对定稿</div>
        ) : blocked ? (
          <div className="blockLine">
            <span>{blocked}</span>
            {blocked.includes('台账补查') ? (
              <Btn kind="plain" click={() => document.getElementById('ledgerDesk')?.scrollIntoView()}>
                查看补查
              </Btn>
            ) : severe || blocked.includes('作者修改') ? (
              <Btn kind="plain" click={() => go('review')}>
                返回审核
              </Btn>
            ) : d.changes.some((c) => needsDecision(d, c)) ? (
              <Btn
                kind="plain"
                click={() => {
                  jump()
                  requestAnimationFrame(() =>
                    document.querySelector('.changes16')?.scrollIntoView({ block: 'start' }),
                  )
                }}
              >
                处理变化
              </Btn>
            ) : d.auto ? (
              <Btn kind="plain" disabled={!!S.busy} click={pipeline}>
                继续{autoLabel(d)}
              </Btn>
            ) : d.pendingStep || unhandled ? (
              <Btn kind="plain" click={() => go('review')}>
                处理意见
              </Btn>
            ) : !d.title.trim() || !d.body.trim() ? (
              <Btn kind="plain" click={() => go('write')}>
                返回撰写
              </Btn>
            ) : d.summary.trim() && (applied(d).length || d.noChanges) ? (
              <Btn kind="plain" disabled={!!S.busy} click={() => revalidate()}>
                我已重新核对正文与总览
              </Btn>
            ) : (
              <Btn kind="plain" click={jump}>
                去核对
              </Btn>
            )}
          </div>
        ) : (
          <div className="blockLine readyLine">
            第 {d.n} 章 · 待确认 · {applied(d).length ? applied(d).length + ' 项总览变化' : '无总览变化'}
          </div>
        )}
        <div className="fix">
          <Btn click={() => finish(false)} disabled={!!S.busy || !!blocked}>
            确认定稿
          </Btn>
          <Btn kind="primary" click={() => finish(true)} disabled={!!S.busy || !!blocked}>
            确认定稿并续写
            <ArrowRight />
          </Btn>
        </div>
      </div>
    </aside>
  )
}

function Versions() {
  const b = S.b
  const [type, T] = useState('全部')
  const [filter, F] = useState('')
  return (
    <main className="content stack">
      <Rule
        right={
          <div className="row">
            <Btn click={() => call('folder')}>
              <Folder />
              作品目录
            </Btn>
            <Btn
              kind="primary"
              click={async () => {
                await flush()
                if (await call('export')) toast('已导出完整作品')
              }}
            >
              <Download />
              导出 ZIP
            </Btn>
          </div>
        }
      >
        <History />
        历史与备份
      </Rule>
      <div className="panel">
        <h3>本地快照</h3>
        <p className="muted">
          每章定稿后自动保存。回滚会归档后续章节，恢复所选版本的总览。完整恢复可在书架导入 ZIP。
        </p>
        {b.versions.map((v) => (
          <div key={v.id} className="chapterRow">
            <span>{date(v.stamp)}</span>
            <b>
              第 {v.n} 章　{v.label}
            </b>
            <Btn kind="plain push" click={() => modal('rollback', { v })}>
              <RotateCcw />
              回滚
            </Btn>
          </div>
        ))}
        <div className="row wrap">
          <Btn
            disabled={!!S.busy}
            click={async () => {
              if (S.lock || S.busy) return
              set({ lock: true })
              try {
                const result = await verify()
                toast(result.backupRepaired ? '已重建并核验快照' : '快照与当前定稿一致')
              } finally {
                set({ lock: false })
              }
            }}
          >
            {b.backed ? '核验本地快照' : '核验并恢复快照'}
          </Btn>
          <small>
            {b.backed
              ? '可检查恢复清单、作品版本及定稿内容。'
              : '快照缺失或无法核验。重建前会保留已有的异常文件。'}
          </small>
        </div>
      </div>
      <div className="panel">
        <Rule right={<input placeholder="筛选文件" value={filter} onChange={(e) => F(e.target.value)} />}>
          <Archive />
          只读归档
        </Rule>
        <div className="tabs">
          {['全部', ...new Set(b.archive.map((a) => a.type))].map((x: string) => (
            <button key={x} className={type === x ? 'on' : ''} onClick={() => T(x)}>
              {x}
            </button>
          ))}
        </div>
        {b.archive.map(
          (a, i) =>
            (a.type === type || type === '全部') &&
            a.title.includes(filter) && (
              <button
                className="chapterRow"
                key={i}
                onClick={guard(async () => modal('archive', { data: await call('archive', { i }) }))}
              >
                <span>{a.type}</span>
                {a.title}
                <ChevronRight className="push" />
              </button>
            ),
        )}
      </div>
    </main>
  )
}

const effortNames = {
  none: '关闭',
  minimal: '极简',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
  ultra: '超高',
  persistent: '持续',
}
function Receipt({ row: x }) {
  if (!x.requested) return <small>早期记录未记录模型</small>
  return (
    <div className="receipt">
      <div>
        请求　{x.requested} · {x.requestedEffort}
      </div>
      <div>
        {x.receipt || '未回传'}　{x.observed || '模型未知'} · {x.observedEffort || '档位未知'}
      </div>
    </div>
  )
}
// Local suggestions are for editing only. A live list replaces them for this executable.
const presetEfforts = ['low', 'medium', 'high', 'xhigh']
const presets = {
  agy: [
    ['gemini-4-neon', 'Gemini Neon'],
    ['gemini-helium', 'Gemini Helium'],
  ].map(([id, name]) => ({
    id,
    name,
    efforts: presetEfforts,
    variants: Object.fromEntries(presetEfforts.map((e) => [e, id + '-' + e])),
  })),
  codex: [
    {
      id: 'gpt-6.3-astra',
      name: 'GPT-6.3-Astra',
      efforts: [...presetEfforts, 'max', 'ultra', 'persistent'],
      defaultEffort: 'medium',
    },
  ],
}
function Settings() {
  const [lists, L] = useState<any>({}),
    [status, updateStatus] = useState<any>({}),
    [config, C] = useState<any>(null),
    [failure, fail] = useState(''),
    [saving, savingNow] = useState(false),
    b = S.b
  useEffect(() => {
    let active = true
    call('settings')
      .then((data) => {
        if (!active || b.id !== S.b?.id) return
        set({ config: data.config, configVersion: data.version, detected: data.detected })
        L(data.choices)
        C(data.config)
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [b.id])
  const fetchList = async (type, exe, key) => {
    if (status[key]?.loading) return
    const mark = (value) => updateStatus((old) => ({ ...old, [key]: value }))
    mark({ loading: true })
    try {
      const data = await call('models', { type, exe })
      L((old) => ({ ...old, [key]: data }))
      mark({ fresh: true })
    } catch (e) {
      mark({
        message: String(e.message || e)
          .split('Error: ')
          .pop()
          ?.slice(0, 120),
      })
    }
  }
  const [usage, U] = useState<any[]>([]),
    [chapter, selectChapter] = useState('')
  const shown = chapter ? usage.filter((x) => x.n === Number(chapter) && x.action !== '测试') : usage
  const refreshUsage = () => call('usage').then(U).catch(error)
  useEffect(() => {
    refreshUsage()
  }, [S.b.id, S.busy])
  if (!config) return <main className="content">{failure || '读取本书设置…'}</main>
  function patch(r, p) {
    C((old) => ({ ...old, [r]: { ...old[r], ...p } }))
  }
  const n = config.notion || {}
  const save = async () => {
    savingNow(true)
    try {
      await flush()
      C(await saveConfig(config))
    } finally {
      savingNow(false)
    }
  }
  const test = async (r) => {
    if (S.busy) return
    await save()
    try {
      set({ busy: '连接测试' })
      const reply = await call('ask', { role: r, prompt: '连接测试，请只回答“墨序已连接”。' })
      toast('收到回复 · ' + reply.slice(0, 75))
    } finally {
      set({ busy: '' })
    }
  }
  const secret = (r, c) => (
    <div className="row">
      <input
        type="password"
        className="grow"
        autoComplete="off"
        value={c.key || ''}
        placeholder={c.hasKey && !c.clear ? '密钥已加密保存，留空保留' : '填写密钥'}
        onChange={(e) => patch(r, { key: e.target.value, clear: false })}
      />
      <Btn kind="plain" click={() => patch(r, { clear: true, key: '' })}>
        清除
      </Btn>
    </div>
  )
  return (
    <main className="content stack">
      <Rule
        right={
          <button
            type="button"
            id="saveConnections"
            className="btn primary"
            disabled={saving || !!S.busy || !!S.lock}
            onClick={guard(save)}
          >
            保存连接设置
          </button>
        }
      >
        AI 与同步
      </Rule>
      <div className="row wrap">
        <Follow />
        <small>本机偏好 · 工具开始审稿时切换到审核页，主动离开后不跟随</small>
      </div>
      <div className="warning">
        直接选择模型和思考等级，按 Ctrl + S
        保存到本书。保存无需联网，不消耗推理额度。读取列表可选，实际调用前会核对所选模型。测试连接会消耗额度。仅选择可信程序，工具可能访问本机资源并将内容发往云端。启动参数与会话配置无法证明云端底层模型。
      </div>
      <div className="connections">
        {Object.entries(roles).map(([r, name]) => {
          const c = config[r] || {},
            type = c.type || 'off',
            api = ['chat', 'responses'].includes(type),
            key = type + '|' + (c.exe || S.detected[type] || ''),
            entry = lists[key],
            state = status[key] || {},
            list = entry?.rows || presets[type] || [],
            selected = list.find((x) => x.id === c.model),
            available = api
              ? ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
              : selected?.efforts || [],
            last = usage.findLast((x) => x.role === r && x.type === type)
          return (
            <section className="panel stack compact" key={r}>
              <h3>
                <Sparkles />
                {name} AI
              </h3>
              <select
                value={type}
                onChange={(e) =>
                  patch(r, {
                    type: e.target.value,
                    exe: '',
                    key: '',
                    clear: true,
                    model: '',
                    effort: '',
                    requireReceipt: false,
                    url: '',
                  })
                }
              >
                <option value="off">手动模式</option>
                <option value="codex">Codex</option>
                <option value="agy">Antigravity CLI</option>
                <option value="dsh">DeepSeek Harness</option>
                <option value="chat">Chat Completions API</option>
                <option value="responses">Responses API</option>
              </select>
              {type !== 'off' && (
                <>
                  {api ? (
                    field(
                      '服务地址',
                      c.url,
                      (url) => patch(r, { url, key: '', clear: true }),
                      'https://…/v1',
                    )
                  ) : (
                    <>
                      <details>
                        <summary>
                          {c.exe || S.detected[type] ? '本机程序路径与选择' : '未找到程序，点击选择'}
                        </summary>
                        <small className="pre">{c.exe || S.detected[type] || '未发现命令行工具'}</small>
                        <Btn
                          click={async () => {
                            const exe = await run('exe')
                            if (exe)
                              patch(r, {
                                exe,
                                model: '',
                                effort: '',
                                requireReceipt: false,
                                key: '',
                                clear: true,
                              })
                          }}
                        >
                          选择官方程序
                        </Btn>
                      </details>
                    </>
                  )}
                  {api ? (
                    field('模型 ID', c.model, (model) => patch(r, { model, effort: '' }), '服务商模型 ID')
                  ) : type === 'dsh' ? (
                    <small>使用官方 headless 配置。墨序无法确认桌面端的模型与档位。</small>
                  ) : (
                    <>
                      <Btn disabled={state.loading || !!S.busy} click={() => fetchList(type, c.exe, key)}>
                        {state.loading ? '读取中…' : entry ? '刷新模型列表' : '读取可用模型'}
                      </Btn>
                      <small role="status">
                        {state.loading
                          ? '最多等待 12 秒，期间可以选择和保存。'
                          : state.message
                            ? state.message + '。仍可选择和保存。'
                            : ''}
                        {entry
                          ? (state.fresh ? '本次读取' : '本地缓存') +
                            ' · ' +
                            date(entry.stamp) +
                            ' · ' +
                            list.length +
                            ' 个模型' +
                            (entry.temporary ? '（仅本页可用）' : '')
                          : '常用选项 · 尚未向工具核验'}
                      </small>
                      <label className="field">
                        模型
                        <select
                          aria-label={name + '模型'}
                          value={c.model || ''}
                          onChange={(e) => {
                            const m = list.find((x) => x.id === e.target.value)
                            patch(r, {
                              model: e.target.value,
                              effort:
                                m?.defaultEffort ||
                                (type === 'agy' && m?.efforts.includes('medium')
                                  ? 'medium'
                                  : m?.efforts[0]) ||
                                '',
                              requireReceipt: !!m,
                            })
                          }}
                        >
                          <option value="">工具默认 · 未指定</option>
                          {c.model && !selected && (
                            <option value={c.model}>
                              {c.model} · {entry ? '不在列表' : '已保存'}
                            </option>
                          )}
                          {list.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                              {m.isDefault ? ' · 默认' : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                  {type !== 'dsh' && (
                    <>
                      <label className="field">
                        思考等级
                        <select
                          aria-label={name + '思考等级'}
                          value={c.effort || ''}
                          disabled={!c.model || !available.length}
                          onChange={(e) => patch(r, { effort: e.target.value })}
                        >
                          {(!available.length || api || type !== 'agy') && (
                            <option value="">工具默认</option>
                          )}
                          {c.effort && !available.includes(c.effort) && (
                            <option value={c.effort}>{c.effort} · 已保存</option>
                          )}
                          {available.map((v) => (
                            <option value={v} key={v}>
                              {effortNames[v] || v} · {v}
                            </option>
                          ))}
                        </select>
                      </label>
                      {c.model && (
                        <small className="modelId">
                          {entry &&
                            (!selected || (c.effort && !available.includes(c.effort))) &&
                            '当前列表缺少所选模型或档位，请核对。'}
                          {selected?.variants?.[c.effort] || c.model}
                          {type !== 'agy' && c.effort ? ' · ' + c.effort : ''}
                        </small>
                      )}
                      {api && (
                        <label className="row">
                          <input
                            type="checkbox"
                            checked={!!c.stream}
                            onChange={(e) => patch(r, { stream: e.target.checked })}
                          />
                          启用流式输出（需接口支持 SSE）
                        </label>
                      )}
                      {api && (
                        <small>
                          请按提供商文档选择档位。接口不支持时请保留默认。模型别名与返回 ID 不符时会停止。
                        </small>
                      )}
                      {c.model && (
                        <label className="row checkReceipt">
                          <input
                            type="checkbox"
                            checked={!!c.requireReceipt}
                            onChange={(e) => patch(r, { requireReceipt: e.target.checked })}
                          />
                          缺少所选参数回执时停止
                        </label>
                      )}
                    </>
                  )}
                  {(api || type === 'dsh') && secret(r, c)}
                  <textarea
                    rows={4}
                    placeholder="此角色专用指令"
                    value={c.prompt || ''}
                    onChange={(e) => patch(r, { prompt: e.target.value })}
                  />
                  <Btn disabled={saving || !!S.busy} click={() => test(r)}>
                    保存并测试连接
                  </Btn>
                  {last && (
                    <div className="routeBox">
                      <b>最近一次 · {last.ok ? '已完成' : '未完成'}</b>　{date(last.stamp)}
                      <Receipt row={last} />
                    </div>
                  )}
                </>
              )}
            </section>
          )
        })}
      </div>
      <section className="panel stack compact">
        <Rule
          right={
            <Btn kind="plain" click={refreshUsage}>
              刷新
            </Btn>
          }
        >
          本书 AI 用量
        </Rule>
        <small>
          最近 200 次调用。单位为
          token，缺失项显示“—”。不同服务统计口径不同，缓存与推理不宜重复相加。账户额度以官方数据为准。
        </small>
        {!usage.length ? (
          <span>暂无调用</span>
        ) : (
          <div className="row wrap">
            <select
              aria-label="按章节查看用量"
              value={chapter}
              onChange={(e) => selectChapter(e.target.value)}
            >
              <option value="">全部记录</option>
              {[...new Set(usage.filter((x) => x.action !== '测试').map((x) => x.n))]
                .sort((a, b) => b - a)
                .map((n) => (
                  <option key={n} value={n}>
                    第 {n} 章
                  </option>
                ))}
            </select>
            <b>
              {shown.length} 次请求 · {Math.round(shown.reduce((n, x) => n + (x.ms || 0), 0) / 1000)} 秒
            </b>
            <small>
              已报告{' '}
              {shown
                .reduce((s, x) => s + (x.total ?? (x.input || 0) + (x.output || 0)), 0)
                .toLocaleString()}{' '}
              token · {shown.filter((x) => !x.ok).length} 次未完成
            </small>
          </div>
        )}
        {['agy', 'codex', 'dsh', 'chat', 'responses'].map((type) => {
          const rows = shown.filter((x) => x.type === type)
          if (!rows.length) return null
          const sum = (k) =>
            rows.some((z) => z[k] != null)
              ? rows.reduce((s, r) => s + (r[k] || 0), 0).toLocaleString()
              : '—'
          return (
            <details key={type}>
              <summary>
                {{ agy: 'Antigravity', codex: 'Codex', dsh: 'DSH' }[type] || type}　{rows.length} 次　输入{' '}
                {sum('input')}　输出 {sum('output')}　缓存 {sum('cached')}　推理 {sum('thinking')}
              </summary>
              {rows
                .slice()
                .reverse()
                .map((x, i) => (
                  <div className="chapterRow wrap" key={i}>
                    <span>{date(x.stamp)}</span>
                    <Receipt row={x} />
                    <b>{x.action === '测试' ? '测试' : '第' + x.n + '章 · ' + x.action}</b>
                    <span>
                      {x.ok ? '完成' : '未完成'} · {(x.ms / 1000).toFixed(1)} 秒
                    </span>
                    <span>
                      输入 {x.input ?? '—'}　输出 {x.output ?? '—'}　缓存 {x.cached ?? '—'}　推理{' '}
                      {x.thinking ?? '—'}
                    </span>
                  </div>
                ))}
            </details>
          )
        })}
      </section>
      <section className="panel stack compact">
        <h3>
          <SlidersHorizontal />
          本书写作规则 · 自动保存
        </h3>
        <BudgetPanel />
        <div className="row wrap">
          {[
            ['min', '最低字数'],
            ['max', '最高字数'],
            ['rounds', '自动修订轮数（0–2）'],
          ].map(([key, label]) => (
            <label key={key} className="field">
              {label}
              <input
                type="number"
                min="0"
                max={key === 'rounds' ? 2 : 100000}
                value={key === 'rounds' ? b.rounds : b.limits[key]}
                onChange={(e) =>
                  edit(
                    key === 'rounds'
                      ? { rounds: Math.min(2, Math.max(0, Math.floor(+e.target.value))) }
                      : { limits: { ...b.limits, [key]: Math.max(0, +e.target.value) } },
                  )
                }
              />
            </label>
          ))}
        </div>
        {field('提醒词，用逗号分开', b.limits.ban, (ban) => edit({ limits: { ...b.limits, ban } }))}
        <Btn click={() => modal('materials')}>配置 AI 参考资料</Btn>
      </section>
      <section className="panel stack compact">
        <Rule>
          <Cloud />
          Notion · 可选
        </Rule>
        <label className="tick">
          <input
            type="checkbox"
            checked={!!n.enabled}
            onChange={(e) => patch('notion', { enabled: e.target.checked })}
          />
          将此后定稿的正文、摘要和本章变更写入指定父页面，每个版本独立建页。
        </label>
        {n.enabled && (
          <>
            {field('父页面链接或 ID', n.target, (target) => patch('notion', { target }))}
            {secret('notion', n)}
          </>
        )}
        {b.pending.map((x) => (
          <small key={x.version}>
            第 {x.n} 章 · {x.error}
          </small>
        ))}
        <div className="row">
          <Btn kind="primary" disabled={saving || !!S.busy} click={save}>
            保存连接设置
          </Btn>
          {n.enabled && b.pending.length > 0 && (
            <Btn
              click={async () => {
                await save()
                await call('sync')
                toast('同步完成')
              }}
            >
              重试待同步项目
            </Btn>
          )}
        </div>
      </section>
    </main>
  )
}
function Dialog() {
  const m = S.modal,
    b = S.b,
    d = b?.draft
  const [value, V] = useState(
    m.kind === 'next'
      ? [d?.goal ?? b.next, m.append].filter(Boolean).join('\n\n')
      : m.kind === 'volume'
        ? b.volume
        : '',
  )
  const [idx, I] = useState(0)
  const close = () => set({ modal: null })
  let title = '',
    body: any = null
  switch (m.kind) {
    case 'manuscript':
      title = '导出正文'
      body = <ExportPanel initial={m.initial} n={m.n} />
      break
    case 'new':
      title = '新建作品'
      body = (
        <>
          {field('书名', value, V, '给故事起个名字')}
          <Btn
            disabled={!value.trim()}
            kind="primary"
            click={async () => openBook((await run('new', { title: value })).id)}
          >
            创建作品
          </Btn>
        </>
      )
      break
    case 'import':
      title = '核对导入内容'
      body = (
        <>
          <h3>{m.info.title}</h3>
          <p>
            {m.info.latest} 章正文 · {m.info.cards} 条资料 · {m.info.archive} 份归档
          </p>
          <p>将创建独立作品，保留源目录。请核对当前采用稿与资料范围。</p>
          {m.info.warnings.map((s, i) => (
            <small key={i}>{s}</small>
          ))}
          <Btn kind="primary" click={async () => openBook((await run('import')).id)}>
            确认导入
          </Btn>
        </>
      )
      break
    case 'rollback':
      title = '回滚至第 ' + m.v.n + ' 章'
      body = (
        <>
          <p>当前内容将先备份，后续稿件移入待复核归档。未完成的同步将从队列移除，远端页面保留。</p>
          <Btn
            click={async () => {
              await flush()
              const fresh = await call('rollback', { snapshot: m.v.id })
              set({
                b: fresh,
                modal: null,
                page: 'home',
                completion: null,
                reading: null,
                flow: null,
                notice: '',
              })
              toast('已恢复本地版本')
            }}
          >
            确认回滚
          </Btn>
        </>
      )
      break
    case 'materials':
      title = '资料范围与指定参考'
      body = <Picks />
      break
    case 'next':
    case 'volume':
      title = m.kind === 'next' ? '创作思路' : '当前卷名'
      body = (
        <>
          <textarea rows={7} value={value} onChange={(e) => V(e.target.value)} />
          <Btn
            kind="primary"
            click={() => {
              if (m.kind === 'volume') edit({ volume: value })
              else if (d) patchDraft({ goal: value })
              else edit({ next: value })
              close()
            }}
          >
            保存
          </Btn>
        </>
      )
      break
    case 'archive':
      title = m.data.title
      body = (
        <>
          <small>{m.data.rel} · 只读</small>
          <div className="pre">{m.data.text}</div>
        </>
      )
      break
    case 'card':
    case 'change': {
      const staged = m.kind === 'change',
        old = staged ? m.i >= 0 : b.cards.some((c) => c.id === m.card.id)
      title = staged ? '编辑待更新内容' : '作品资料'
      function update(c) {
        if (staged) {
          const changes = d.changes.filter((_, i) => i !== m.i)
          if (c) changes.push({ ...c, decision: '接受', manual: true })
          patchDraft({ changes }, false)
        } else {
          const cards = b.cards.filter((x) => x.id !== m.card.id)
          if (c) cards.push(c)
          edit({ cards })
        }
        close()
      }
      body = (
        <CardForm
          base={m.card}
          save={update}
          del={
            old
              ? () => {
                  if (window.confirm('确认移除此项？')) update(null)
                }
              : null
          }
        />
      )
      break
    }
    case 'idea':
      title = '与总览 AI 讨论'
      body = (
        <>
          <textarea
            value={value}
            rows={4}
            placeholder="提出故事创意、人物动机或需要解决的情节…"
            onChange={(e) => V(e.target.value)}
          />
          <div className="row">
            <Btn
              disabled={!!S.busy}
              kind="primary"
              click={() => {
                S.idea = value
                return task('plan', value)
              }}
            >
              发送
            </Btn>
            <Btn click={() => preview('plan', value)}>预览任务</Btn>
          </div>
          {[...b.log].reverse().map((x, i) => (
            <section key={i}>
              <b>{x.request}</b>
              <p className="pre">{x.text}</p>
              <Btn disabled={!!S.busy} click={() => modal('next', { append: x.text })}>
                追加到第 {b.latest + 1} 章目标
              </Btn>
              <Btn
                click={() =>
                  modal('card', {
                    card: { ...blank(S.group), title: (x.request || '构思').slice(0, 28), text: x.text },
                  })
                }
              >
                整理为资料
              </Btn>
            </section>
          ))}
        </>
      )
      break
    case 'prompt':
      title = '任务预览 · ' + roles[roleOf(m.kindName)]
      body = (
        <>
          <small>
            下方为任务与选材，另附角色指令和通用写作要求。命令行工具的额外读取权限取决于本机配置。
          </small>
          <textarea readOnly rows={11} value={m.text} />
          <Btn click={() => copy(m.text)}>复制任务</Btn>
          <textarea
            rows={5}
            placeholder="粘贴外部 AI 结果（可选）"
            value={value}
            onChange={(e) => V(e.target.value)}
          />
          <Btn
            disabled={!value.trim()}
            click={() => {
              parseResult(m.kindName, value)
              close()
            }}
          >
            应用返回结果
          </Btn>
        </>
      )
      break
    case 'runHistory':
      title = '第 ' + m.n + ' 章 · 流程记录'
      body = <RunHistory rows={m.rows} />
      break
    case 'flowDiff':
      title = '修订对照'
      body = <Compare x={m.x} />
      break
    case 'diff':
      title = '章节版本与恢复'
      body = <VersionPanel />
      break
    case 'versionArchive':
      title = '第 ' + m.n + ' 章 · 历史版本'
      body = <VersionPanel archive={m.archive} />
      break
    case 'search':
      title = '搜索当前作品'
      body = (
        <>
          <input
            autoFocus
            placeholder="输入人物、物品或原文…"
            value={S.query}
            onChange={(e) => search(e.target.value).catch(error)}
          />
          {S.query && !S.results.length && <small>未找到匹配内容</small>}
          {S.results.map((r) => (
            <button
              className="issue"
              key={r.key}
              onClick={guard(() =>
                r.key.startsWith('ch') && /^ch\d+$/.test(r.key)
                  ? read(+r.key.slice(2))
                  : modal('card', { card: b.cards.find((c) => c.id === r.key) }),
              )}
            >
              <b>{r.title}</b>
              <p>{r.excerpt}</p>
            </button>
          ))}
        </>
      )
      break
  }
  return (
    <div className="shade">
      <div className={'dialog ' + (m.kind === 'flowDiff' ? 'wideFlow' : '')} role="dialog">
        <div className="row between">
          <h2>{title}</h2>
          <Btn kind="plain" title="关闭" click={close}>
            <X />
          </Btn>
        </div>
        <div className="stack">{body}</div>
      </div>
    </div>
  )
}
const pages = {
  home: Home,
  shelf: Shelf,
  overview: Overview,
  write: Writing,
  review: Review,
  final: Finalization,
  settings: Settings,
  history: Versions,
}
function App() {
  const [, u] = useState(0)
  useEffect(() => {
    bind(() => u((i) => i + 1))
    init().catch(error)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        set({ modal: null, focus: false })
      }
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault()
        if (S.page === 'settings') {
          document.getElementById('saveConnections')?.click()
          return
        }
        flush()
          .then(() => toast('已保存'))
          .catch(error)
      }
      if (e.ctrlKey && e.key === 'k' && S.b) {
        e.preventDefault()
        modal('search')
      }
    })
  }, [])
  const Page = pages[S.page]
  const name = nav.find((n) => n[0] === S.page)?.[1] || '我的书架'
  return (
    <div className={'app ' + S.theme}>
      {!S.focus && <Side />}
      <div className="body">
        {!S.focus && (
          <header className="top">
            <button onClick={guard(() => go('shelf'))}>书架</button>
            <ChevronRight />
            <b>{name}</b>
            <div className="grow" />
            {S.b && (
              <Btn kind="plain" click={() => modal('search')}>
                <Search />
                搜索作品 <kbd>Ctrl K</kbd>
              </Btn>
            )}
            <Btn
              kind="plain"
              title="切换主题"
              click={() => set({ theme: (localStorage.theme = S.theme === 'light' ? 'dark' : 'light') })}
            >
              {S.theme === 'light' ? <Moon /> : <Sun />}
            </Btn>
          </header>
        )}
        <JobBar />
        <StageBar />
        {(S.b || S.page === 'shelf') && <Page key={S.b?.id} />}
      </div>
      {S.modal && <Dialog key={S.modal.kind} />}
      {S.msg && (
        <div role="status" className="toast" onClick={() => set({ msg: '' })}>
          {S.msg}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
