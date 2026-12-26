const { spawn, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const os = require('node:os'),
  fs = require('node:fs'),
  path = require('node:path'),
  readline = require('node:readline')
const levels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']
function local(file, type) {
  const known = { agy: ['agy.exe'], codex: ['codex.exe'], dsh: ['dsh.exe', 'deepseek harness.exe'] }
  if (
    !file ||
    !known[type]?.includes(path.basename(file).toLowerCase()) ||
    !path.isAbsolute(file) ||
    file.startsWith('\\\\') ||
    !fs.existsSync(file)
  )
    throw Error('请在设置中选择本机对应的官方命令行程序')
  return file
}
function cleanEnv() {
  const env = {}
  for (const [k, v] of Object.entries(process.env))
    if (
      /^(systemroot|windir|comspec|pathext|path|programdata|programfiles(\(x86\))?|userprofile|homedrive|homepath|home|username|localappdata|appdata|temp|tmp|lang|lc_all|https?_proxy|no_proxy|all_proxy|ssl_cert_file|node_extra_ca_certs|codex_home)$/i.test(
        k,
      )
    )
      env[k] = v
  return env
}
function validate(c, models) {
  if (c.effort && !levels.includes(c.effort)) throw Error('思考等级无效')
  if (!models) return
  if (!c.model) {
    if (c.effort) throw Error('请先指定模型再选择思考等级')
    return
  }
  const m = models.find((x) => x.id === c.model)
  if (!m) throw Error('当前工具列表没有指定模型，已停止。请刷新列表重新选择。')
  if (c.effort && !m.efforts.includes(c.effort)) throw Error('此模型不支持所选思考等级，已停止。')
}
function check(c, meta) {
  if (c.model && meta.model && c.model !== meta.model)
    throw Error('工具报告了其他模型，已拒绝使用本次结果。')
  if (c.effort && meta.effort && c.effort !== meta.effort)
    throw Error('工具报告了其他思考等级，已拒绝使用本次结果。')
  if (c.requireReceipt && (!meta.model || !c.model || (c.effort && !meta.effort)))
    throw Error('未收到所选模型或思考等级的回执，已拒绝使用本次结果。')
}
async function codex(file, c, signal, prompt, record = () => {}, emit = () => {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-rpc-'))
  try {
    return await new Promise((resolve, reject) => {
      const p = spawn(
        local(file, 'codex'),
        [
          'app-server',
          '--listen',
          'stdio://',
          '-c',
          'web_search="disabled"',
          '-c',
          'features.shell_tool=false',
          '-c',
          'features.multi_agent=false',
          '-c',
          'features.apps=false',
          '-c',
          'features.memories=false',
          '-c',
          'features.hooks=false',
        ],
        { cwd, env: cleanEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], signal },
      )
      const publicMessages = new Set()
      let done = false,
        answer = '',
        usage,
        meta = {},
        models = [],
        rerouted = false
      function end(e, v) {
        if (done) return
        done = true
        p.stdin.end()
        p.kill()
        if (e) reject(e)
        else resolve(v)
      }
      p.once('error', (e) => end(e))
      p.on('close', () => end(Error('Codex 服务已退出，请检查官方版本和登录状态。')))
      p.stdin.on('error', () => {})
      const send = (method, id, params) => p.stdin.write(JSON.stringify({ method, id, params }) + '\n')
      const list = (cursor) => send('model/list', 2, { includeHidden: false, limit: 100, cursor })
      readline.createInterface({ input: p.stdout }).on('line', (line) => {
        if (done) return
        let r
        try {
          r = JSON.parse(line)
        } catch {
          return
        }
        const a = r.params || {},
          t = r.result
        try {
          if (r.method && r.id != null) throw Error('已拒绝 Codex 的附加操作或授权请求。')
          if (r.error) throw Error('Codex 请求失败（' + r.id + '），请检查登录、版本与参数。')
          if (r.id === 1) {
            send('initialized')
            list()
          }
          if (r.id === 2) {
            for (const m of t.data)
              if (!m.hidden)
                models.push({
                  id: m.model || m.id,
                  name: m.displayName || m.model,
                  efforts: (m.supportedReasoningEfforts || []).map((e) => e.reasoningEffort),
                  defaultEffort: m.defaultReasoningEffort,
                  isDefault: m.isDefault,
                })
            if (t.nextCursor) return list(t.nextCursor)
            if (!prompt) return end(null, models)
            validate(c, models)
            send('thread/start', 3, {
              cwd,
              ephemeral: true,
              approvalPolicy: 'never',
              sandbox: 'read-only',
              model: c.model || undefined,
              modelProvider: 'openai',
              config: { ...(c.effort ? { model_reasoning_effort: c.effort } : {}), web_search: 'disabled' },
              developerInstructions:
                'Only process the supplied text. Do not access files, execute commands, search or call tools.',
            })
          }
          if (r.id === 3) {
            meta = { model: t.model, effort: t.reasoningEffort, receipt: '会话配置' }
            record(usage, meta)
            check(c, meta)
            if (!t.thread?.ephemeral || t.approvalPolicy !== 'never' || t.sandbox?.type !== 'readOnly')
              throw Error('无法确认 Codex 临时只读会话，已停止')
            send('turn/start', 4, {
              threadId: t.thread.id,
              input: [{ type: 'text', text: prompt, text_elements: [] }],
              model: c.model || undefined,
              effort: c.effort || undefined,
            })
          }
          if (r.method === 'turn/started') emit({ phase: '会话已接收任务' })
          if (
            r.method === 'item/started' &&
            a.item?.type === 'agentMessage' &&
            a.item.id &&
            (!a.item.phase || a.item.phase === 'final_answer')
          )
            publicMessages.add(a.item.id)
          if (
            r.method === 'item/agentMessage/delta' &&
            publicMessages.has(a.itemId) &&
            typeof a.delta === 'string'
          )
            emit({ delta: a.delta })
          if (r.method === 'model/rerouted') {
            rerouted = true
            meta = { ...meta, model: a.toModel, receipt: '服务改道' }
            record(usage, meta)
            throw Error('Codex 发生模型改道，已拒绝使用结果')
          }
          if (r.method === 'thread/tokenUsage/updated') {
            const u = a.tokenUsage?.last || a.tokenUsage?.total
            if (u) {
              usage = {
                input_tokens: u.inputTokens,
                output_tokens: u.outputTokens,
                cached_input_tokens: u.cachedInputTokens,
                thinking_tokens: u.reasoningOutputTokens,
                total_tokens: u.totalTokens,
              }
              record(usage, meta)
            }
          }
          if (
            r.method === 'item/started' &&
            /commandExecution|fileChange|mcpToolCall|dynamicToolCall|webSearch|collabAgentToolCall|imageGeneration/i.test(
              a.item?.type,
            )
          )
            throw Error('检测到工具操作，已中断本次请求')
          if (
            r.method === 'item/completed' &&
            a.item?.type === 'agentMessage' &&
            (!a.item.phase || a.item.phase === 'final_answer')
          )
            answer = a.item.text
          if (r.method === 'turn/completed') {
            if (rerouted || a.turn.status !== 'completed' || !answer?.trim())
              throw Error('Codex 未完成，请检查额度和模型权限')
            record(usage, meta)
            end(null, answer.trim())
          }
        } catch (e) {
          end(e)
        }
      })
      send('initialize', 1, {
        clientInfo: { name: 'moxu_local', title: 'Moxu', version: require('../package.json').version },
      })
    })
  } finally {
    try {
      fs.rmdirSync(cwd)
    } catch {}
  }
}

function parseAgy(raw) {
  const groups = new Map()
  for (const line of raw.replace(/\x1B\[[\d;]*m/g, '').split(/\r?\n/)) {
    const m = line.trim().match(/^([\w.-]+)\s+(.+)$/)
    if (!m || !m[1].includes('-') || /^(-|model[-_]?id)/i.test(m[1])) continue
    const effort = m[1].match(/-(none|low|medium|high|xhigh|max)$/)?.[1]
    const id = effort ? m[1].slice(0, -effort.length - 1) : m[1]
    const name = effort ? m[2].replace(/\s*\((?:none|low|medium|high|xhigh|max)\)\s*$/i, '') : m[2]
    const group = groups.get(id) || { name, id, efforts: [], variants: {} }
    if (effort && !group.efforts.includes(effort)) {
      group.efforts.push(effort)
      group.variants[effort] = m[1]
    }
    groups.set(id, group)
  }
  const result = [...groups.values()]
  if (!result.length) throw Error('未能解析 Antigravity 的模型列表，请检查版本和登录状态')
  for (const g of result) g.efforts.sort((a, b) => levels.indexOf(a) - levels.indexOf(b))
  return result
}
async function catalog(c, signal = AbortSignal.timeout(35000)) {
  const file = local(c.exe, c.type)
  if (c.type === 'codex') return codex(file, c, signal)
  if (c.type !== 'agy') throw Error('当前连接不提供模型列表')
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'moxu-list-'))
  try {
    const { stdout } = await promisify(execFile)(file, ['models'], {
      signal,
      cwd,
      env: cleanEnv(),
      windowsHide: true,
      timeout: 30000,
    })
    return parseAgy(stdout)
  } catch {
    throw Error('无法读取 Antigravity 列表，请检查登录及网络。未切换到默认模型。')
  } finally {
    try {
      fs.rmdirSync(cwd)
    } catch {}
  }
}
function resolveAgy(c, list) {
  if (!c.model && !c.effort) return c
  const old = list.find((m) => Object.values(m.variants).includes(c.model))
  if (old)
    c = { ...c, model: old.id, effort: c.effort || old.efforts.find((e) => old.variants[e] === c.model) }
  validate(c, list)
  const m = list.find((m) => m.id === c.model)
  if (m.efforts.length && !c.effort) throw Error('请为此 Antigravity 模型指定思考等级')
  return { ...c, model: m.variants[c.effort] || m.id }
}
module.exports = { levels, local, cleanEnv, validate, check, codex, catalog, resolveAgy, parseAgy }
