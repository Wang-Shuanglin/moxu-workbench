const fs = require('node:fs')
const { atomic, hash } = require('./store.cjs')
const routing = require('./routing.cjs')

// Settings only. Generation always checks the provider's live list in routing/services.
function createChoices(file, query = routing.catalog, timeout = 12000) {
  const pending = new Map()
  const keyOf = (type, exe) => hash([type, (exe || '').toLowerCase()])
  const valid = (rows) =>
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.every(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        m.id &&
        typeof m.name === 'string' &&
        Array.isArray(m.efforts) &&
        m.efforts.every((x) => typeof x === 'string') &&
        (!m.variants || Object.values(m.variants).every((x) => typeof x === 'string')),
    )
  function read() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (data && typeof data === 'object' && !Array.isArray(data)) return data
    } catch {}
    return {}
  }
  function saved(detected, config) {
    const data = read(),
      result = {}
    function add(type, exe) {
      const row = data[keyOf(type, exe)]
      if (Number.isFinite(row?.stamp) && valid(row.rows)) result[type + '|' + (exe || '')] = row
    }
    for (const type of ['agy', 'codex']) add(type, detected[type])
    for (const c of Object.values(config))
      if (c?.exe && ['agy', 'codex'].includes(c.type)) add(c.type, c.exe)
    return result
  }
  function refresh(type, exe) {
    const key = keyOf(type, exe)
    if (pending.has(key)) return pending.get(key)
    const abort = new AbortController()
    let timer
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(Error('读取超时，请检查工具登录和网络后重试'))
        abort.abort()
      }, timeout)
    })
    const job = Promise.race([deadline, Promise.resolve().then(() => query({ type, exe }, abort.signal))])
      .then((rows) => {
        if (!valid(rows)) throw Error('未读取到可用模型，请检查登录状态')
        const entry = { stamp: Date.now(), rows }
        try {
          atomic(file, JSON.stringify({ ...read(), [key]: entry }))
        } catch {
          return { ...entry, temporary: true }
        }
        return entry
      })
      .finally(() => {
        clearTimeout(timer)
        pending.delete(key)
      })
    pending.set(key, job)
    return job
  }
  return { saved, refresh }
}
module.exports = { createChoices }
