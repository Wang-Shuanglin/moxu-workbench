const test = require('node:test'),
  assert = require('node:assert/strict')
const { ledgerScan, prepareNext } = require('../src/policy.mjs')
test('长期角色人设和当前台账并存时，只提示动态台账，保留角色底稿', () => {
  const cast = { id: 'state', group: '人物', title: '何晴', status: '现场', text: '渡口' }
  const b = {
    draft: { n: 2, body: '何晴离开了渡口。', changes: [] },
    allow: ['人物'],
    omit: [],
    chapters: [],
    cards: [cast, { ...cast, id: 'profile', title: '何晴 · 船夫', status: '人设' }],
  }
  assert.deepEqual(
    ledgerScan(b).findings.map((r) => r.id),
    ['state'],
  )
  b.draft.changes = [{ ...cast, text: '已离开' }]
  assert.equal(ledgerScan(b).findings.length, 0)
})
test('衔接资料摘录时间地点原句，并区分未决事件和已解线索', () => {
  const b = {
    cards: [
      { group: '情节', title: '码头', status: '进行中', id: 'a' },
      { group: '伏笔', title: '船票', status: '已回收', id: 'b' },
    ],
  }
  const h = prepareNext(b, { n: 4, body: '傍晚，她回到码头。夜色渐浓。', summary: '归来' })
  assert.deepEqual(h.scene, ['傍晚，她回到码头。'])
  assert.deepEqual(h.open, ['a'])
  assert.equal(h.threads.length, 0)
})
