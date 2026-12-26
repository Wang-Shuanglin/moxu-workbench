// Test recovery via the installed interface. Only damage a newly created throwaway snapshot.
const { _electron } = require('playwright-core')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { Shelf, unpack } = require('../desktop/store.cjs'),
  { start } = require('../desktop/import.cjs')
async function run() {
  const dir = path.resolve('qa/compat/books')
  const s = new Shelf(dir),
    b = s.create(start('快照故障演练'))
  const f = s.backupPath(b)
  assert.equal(path.dirname(f), path.resolve(dir, b.id))
  s.close()
  const faulty = Buffer.from('incomplete snapshot')
  fs.writeFileSync(f, faulty)
  const env = { ...process.env, MOXU_TEST: '1', MOXU_COMPAT_TEST: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({ executablePath: require('electron'), args:[path.resolve('.')], env, timeout: 25000 })
  try {
    const p = await app.firstWindow(),
      errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(15000)
    const btn = (name) => p.getByRole('button', { name, exact: true }).first()
    await p.waitForSelector('.rail')
    await p.evaluate((id) => {
      localStorage.last = id
    }, b.id)
    await p.reload()
    await btn('历史与备份').click()
    await btn('核验并恢复快照').click()
    await btn('核验本地快照').waitFor()
    const restored = unpack(fs.readFileSync(f))
    assert.equal(restored.id, b.id)
    const kept = fs.readdirSync(path.dirname(f)).filter((t) => t.startsWith('待核对快照-'))
    assert.equal(kept.length, 1)
    assert.deepEqual(fs.readFileSync(path.join(path.dirname(f), kept[0])), faulty)
    await btn('核验本地快照').click()
    await p.getByText('快照与当前定稿一致', { exact: true }).waitFor()
    await p.reload()
    await btn('写第一章').waitFor()
    assert.deepEqual(errors, [])
    console.log('BACKUP_UI_PASS repaired, preserved, verified, no draft created')
  } finally {
    await app.close()
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
