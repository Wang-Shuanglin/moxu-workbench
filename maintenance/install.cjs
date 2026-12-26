const fs = require('node:fs'),
  path = require('node:path')
const base = path.resolve(__dirname, '..'),
  runtime = path.join(base, 'node_modules/electron/dist'),
  target = path.join(base, '墨序')
if (!fs.existsSync(path.join(base, 'dist/index.html'))) throw Error('请先构建界面')
fs.mkdirSync(target, { recursive: true })
for (const file of fs.readdirSync(runtime)) {
  if (file === 'electron.exe') continue
  fs.cpSync(path.join(runtime, file), path.join(target, file), {
    recursive: true,
    filter: (p) => path.basename(p) !== 'default_app.asar',
  })
}
fs.copyFileSync(path.join(runtime, 'electron.exe'), path.join(target, '墨序.exe'))
const installed = path.join(target, 'resources/app')
fs.mkdirSync(installed, { recursive: true })
fs.writeFileSync(
  path.join(installed, 'package.json'),
  JSON.stringify({
    name: 'moxu',
    productName: '墨序',
    version: require('../package.json').version,
    main: 'main.cjs',
  }),
)
fs.writeFileSync(path.join(installed, 'main.cjs'), "require('../../../desktop/main.cjs')\n")
console.log('Installed:', path.join(target, '墨序.exe'))
