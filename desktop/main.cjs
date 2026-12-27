const { app, BrowserWindow, dialog, ipcMain, safeStorage, clipboard, shell, Menu } = require('electron')
const path = require('node:path'),
  fs = require('node:fs')
const { Shelf, unpack, safe, atomic } = require('./store.cjs')
const { start, readBook } = require('./import.cjs')
const { prefs, detect, ask, notionSync } = require('./services.cjs')
const root = path.resolve(__dirname, '..')
const testing = process.env.MOXU_TEST === '1'
const dataDir = path.join(
  root,
  testing
    ? /^v18-[0-9]+$/.test(process.env.MOXU_SUITE || '')
      ? 'qa/' + process.env.MOXU_SUITE
      : process.env.MOXU_COMPAT_TEST === '1'
        ? 'qa/compat'
        : 'qa/session'
    : 'library',
)
app.setPath('userData', path.join(dataDir, 'profile'))
app.setName('墨序')
if (!app.requestSingleInstanceLock()) app.quit()
else
  app
    .whenReady()
    .then(boot)
    .catch((e) => {
      dialog.showErrorBox('墨序启动失败', e.message)
      app.quit()
    })
let win,
  controller,
  preview,
  readyToClose = false
app.on('second-instance', () => {
  if (win) {
    win.restore()
    win.focus()
  }
})
app.on('window-all-closed', () => app.quit())
async function boot() {
  const locationFile = path.join(dataDir, 'location.txt')
  const defaultDir = path.join(dataDir, 'books')
  const customDir = fs.existsSync(locationFile) ? fs.readFileSync(locationFile, 'utf8') : null
  let db = new Shelf(customDir && fs.existsSync(customDir) ? customDir : defaultDir)
  const prefsStore = prefs(path.join(dataDir, 'connections.json'), safeStorage)
  const choices = require('./modelChoices.cjs').createChoices(path.join(dataDir, 'model-list.json'))
  const sourcesFile=path.join(dataDir,'import-folders.json')
  const sources=new Set(fs.existsSync(sourcesFile)?JSON.parse(fs.readFileSync(sourcesFile,'utf8')):[])
  function protectedPath(file, roots) {
    return roots.some(dir=>{
      const relative=path.relative(dir,path.resolve(file))
      return !relative||(!path.isAbsolute(relative)&&relative.split(path.sep)[0]!=='..')
    })
  }
  const detected = detect()
  const chosenPrograms = new Set()
  function programFor(id, type, exe) {
    if (!exe || exe === detected[type]) return detected[type]
    const cfg = prefsStore.load(id)
    if (
      chosenPrograms.has(exe) ||
      ['plan', 'write', 'review'].some((r) => cfg[r]?.type === type && cfg[r].exe === exe)
    )
      return exe
    throw Error('请先通过文件选择窗口指定本机程序')
  }
  let syncing = false
  async function sync(id) {
    if (syncing) throw Error('正在同步，请稍候')
    const cfg = prefsStore.load(id, false).notion
    if (!cfg?.enabled) return
    syncing = true
    try {
      for (const job of db.read().pending) {
        if (db.id !== id) break
        try {
          await notionSync(db, cfg, job)
        } catch (e) {
          if (db.id === id)
            db.db.prepare('UPDATE pending SET error=? WHERE version=?').run(e.message, job.version)
          throw e
        }
      }
    } finally {
      syncing = false
      if (!win.isDestroyed()) win.webContents.send('refreshed', id)
    }
  }
  const pick = async (opts) => (await dialog.showOpenDialog(win, opts)).filePaths[0]
  ipcMain.handle('work', async (e, op, a = {}) => {
    if (e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame) throw Error('未知来源')
    switch (op) {
      case 'list':
        return db.list()
      case 'location':
        return { dir: db.dir, custom: db.dir !== defaultDir }
      case 'switch': {
        if (syncing || controller) throw Error('请等待当前任务结束')
        const parent = a.reset ? null : await pick({ properties: ['openDirectory', 'createDirectory'] })
        if (!parent && !a.reset) return
        const next = parent
          ? path.basename(parent) === '墨序书库'
            ? parent
            : path.join(parent, '墨序书库')
          : defaultDir
        if (protectedPath(next,[...sources]))
          throw Error('请选择原始作品目录以外的位置')
        const candidate = new Shelf(next)
        candidate.list()
        atomic(locationFile, next)
        db.close()
        db = candidate
        return true
      }
      case 'demo':
        if (syncing) throw Error('正在同步 Notion，请稍候')
        return db.create(require('./demo.cjs').demo())
      case 'new':
        if (syncing) throw Error('正在同步 Notion，请稍候再新建作品')
        return db.create(start(a.title))
      case 'preview': {
        const file = await pick(
          a.zip
            ? { properties: ['openFile'], filters: [{ name: '墨序备份', extensions: ['zip'] }] }
            : { properties: ['openDirectory'] },
        )
        if (!file) return null
        if(!a.zip && protectedPath(file,[dataDir,db.dir]))throw Error('请选择书库以外的独立作品目录')
        preview = a.zip ? unpack(fs.readFileSync(file)) : readBook(file)
        if(!a.zip){
          sources.add(fs.realpathSync(file))
          atomic(sourcesFile,JSON.stringify([...sources]))
        }
        return {
          title: preview.title,
          latest: preview.latest,
          cards: preview.cards.length,
          archive: preview.archive.length,
          warnings: preview.warnings,
        }
      }
      case 'import':
        if (syncing) throw Error('正在同步 Notion，请稍候再导入作品')
        if (!preview) throw Error('请先选择文件')
        {
          const b = db.create(preview)
          preview = null
          return b
        }
      case 'exe': {
        const exe = await pick({
          properties: ['openFile'],
          filters: [{ name: '官方命令行程序', extensions: ['exe'] }],
        })
        if (exe) chosenPrograms.add(exe)
        return exe
      }
      case 'copy':
        clipboard.writeText(a.text)
        return
      case 'cancel':
        controller?.abort()
        return
      case 'quit':
        readyToClose = true
        win.close()
        return
    }
    if (syncing && db.id && a.id !== db.id) throw Error('正在同步 Notion，请稍候再切换作品')
    db.open(a.id)
    switch (op) {
      case 'open':
        return db.read()
      case 'chapterVersions':
        return db.workflow(a.n).versions
      case 'chapterRuns':
        return db.chapterRuns(a.n)
      case 'chapter':
        return db.chapter(a.n)
      case 'archive':
        return db.archive()[a.i]
      case 'save':
        return db.save(a.patch, a.revision)
      case 'search':
        return db.search(a.query)
      case 'verify':
        return db.verify()
      case 'finish': {
        const enabled = prefsStore.load(a.id).notion?.enabled
        const b = db.finish(a.n, a.revision, enabled)
        if (enabled) sync(a.id).catch(() => {})
        return b
      }
      case 'rollback':
        if (syncing) throw Error('请等待当前同步结束')
        return db.rollback(a.snapshot)
      case 'folder':
        return shell.openPath(db.folder)
      case 'manuscript':
        return require('./manuscript.cjs').saveText({
          getShelf: () => db.open(a.id),
          options: a,
          protectedDirs: [...sources, dataDir, db.dir],
          choose: async (defaultPath, format) =>
            (
              await dialog.showSaveDialog(win, {
                title: '导出正文',
                defaultPath,
                filters: [{ name: format === 'docx' ? 'Word 文档' : '纯文本', extensions: [format] }],
              })
            ).filePath,
          confirm: async (dest) =>
            (
              await dialog.showMessageBox(win, {
                type: 'warning',
                message: '替换已有文件？',
                detail: dest,
                buttons: ['取消', '替换'],
                cancelId: 0,
                defaultId: 0,
              })
            ).response === 1,
        })
      case 'export': {
        const dest = (
          await dialog.showSaveDialog(win, {
            defaultPath: safe(db.meta().title) + '-墨序备份.zip',
            filters: [{ name: '完整作品', extensions: ['zip'] }],
          })
        ).filePath
        if (!dest) return false
        if (protectedPath(dest,[...sources,dataDir,db.dir])) throw Error('请选择原始书稿和书库以外的目录')
        atomic(dest, db.open(a.id).export())
        return true
      }
      case 'settings': {
        const current = prefsStore.snapshot(a.id)
        return { ...current, detected, choices: choices.saved(detected, current.config) }
      }
      case 'models': {
        if (!['agy', 'codex'].includes(a.type)) throw Error('不支持的服务')
        return choices.refresh(a.type, programFor(a.id, a.type, a.exe))
      }
      case 'configure':
        if (controller) throw Error('请先等待当前任务结束')
        for (const role of ['plan', 'write', 'review']) {
          const c = a.config[role]
          if (c?.exe) require('./routing.cjs').local(programFor(a.id, c.type, c.exe), c.type)
        }
        if (!a.version) throw Error('请重新打开设置再保存')
        prefsStore.save(a.id, a.config, a.version)
        return prefsStore.snapshot(a.id)
      case 'sync':
        await sync(a.id)
        return
      case 'usage': {
        const file = path.join(db.folder, 'usage.jsonl')
        return fs.existsSync(file)
          ? fs
              .readFileSync(file, 'utf8')
              .trim()
              .split('\n')
              .slice(-200)
              .flatMap((line) => {
                try {
                  return [JSON.parse(line)]
                } catch {
                  return []
                }
              })
          : []
      }
      case 'ask': {
        if (!['plan', 'write', 'review'].includes(a.role)) throw Error('无效角色')
        if (controller) throw Error('已有模型在工作')
        const c = prefsStore.load(a.id, false)[a.role]
        if (c && !c.exe) c.exe = detected[c.type]
        const file = path.join(db.folder, 'usage.jsonl'),
          stamp = Date.now(),
          n = db.meta().latest + 1
        let tokens,
          routing = {},
          ok = false
        controller = new AbortController()
        const active = controller
        const emit = (event) => {
          if (!a.requestId || controller !== active || active.signal.aborted || win.isDestroyed()) return
          win.webContents.send('task-progress', {
            ...event,
            requestId: a.requestId,
            id: a.id,
            n,
            stamp: Date.now(),
          })
        }
        emit({
          phase: '正在连接工具',
          requested: c?.model || '工具默认',
          requestedEffort: c?.effort || '默认',
          sent: true,
        })
        try {
          const reply = await ask(
            c,
            [a.action ? c?.prompt : '', a.prompt].filter(Boolean).join('\n'),
            controller.signal,
            (u, meta) => {
              tokens = u
              if (meta) routing = meta
              emit({
                model: meta?.model,
                effort: meta?.effort,
                receipt: meta?.receipt,
                total:
                  u?.total_tokens ??
                  (u?.input_tokens != null && u?.output_tokens != null
                    ? u.input_tokens + u.output_tokens
                    : undefined),
              })
            },
            emit,
          )
          ok = true
          return reply
        } catch (e) {
          throw Error(controller.signal.aborted ? '任务已取消' : e.message)
        } finally {
          controller = null
          const row = {
            stamp,
            n,
            role: a.role,
            action: a.action || '测试',
            type: c?.type,
            requested: routing.requested || c?.model || '工具默认',
            requestedEffort: c?.effort || '默认',
            observed: routing.model,
            observedEffort: routing.effort,
            receipt: routing.receipt || '未回传',
            ok,
            ms: Date.now() - stamp,
            input: tokens?.input_tokens ?? tokens?.prompt_tokens ?? null,
            output: tokens?.output_tokens ?? tokens?.completion_tokens ?? null,
            cached:
              tokens?.cached_input_tokens ??
              tokens?.cache_read_tokens ??
              tokens?.input_tokens_details?.cached_tokens ??
              null,
            thinking: tokens?.thinking_tokens ?? tokens?.output_tokens_details?.reasoning_tokens ?? null,
            total: tokens?.total_tokens ?? null,
          }
          try {
            fs.appendFileSync(file, JSON.stringify(row) + '\n')
          } catch {
            console.warn('用量记录无法保存')
          }
        }
      }
      default:
        throw Error('未知操作')
    }
  })
  win = new BrowserWindow({
    title: '墨序',
    icon: path.join(root, 'assets/moxu.ico'),
    width: 1460,
    height: 928,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#f8f8f4',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: !testing && process.env.MOXU_HIDDEN !== '1',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  Menu.setApplicationMenu(null)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.session.setPermissionRequestHandler((_, __, cb) => cb(false))
  win.on('close', (e) => {
    if (!readyToClose && !win.webContents.isCrashed() && win.webContents.getURL()) {
      e.preventDefault()
      win.webContents.send('closing')
    } else {
      controller?.abort()
      db.close()
    }
  })
  await win.loadFile(path.join(root, 'dist/index.html'))
  if (!testing && process.env.MOXU_HIDDEN !== '1') win.show()
}
