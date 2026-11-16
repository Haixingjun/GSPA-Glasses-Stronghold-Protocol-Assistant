/**
 * 悬赏数据回归：data/bounties.json ↔ web/data/bounties.js。
 *
 *   node tools/test_bounty.mjs
 *
 * 只校验数据口径，不启动浏览器；页面交互由 headless Edge 验收。
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const ROOT = new URL('..', import.meta.url);
const json = JSON.parse(fs.readFileSync(new URL('data/bounties.json', ROOT), 'utf8'));

const jsText = fs.readFileSync(new URL('web/data/bounties.js', ROOT), 'utf8');
const sandbox = { window: {} };
new Function('window', jsText)(sandbox.window);
const js = sandbox.window.GSPA_BOUNTIES;

let fail = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ', name); }
  catch (e) { fail++; console.log('FAIL', name + ' — ' + e.message); }
}

check('data.json 与 bounties.js 内容一致', () => {
  assert.deepEqual(js, json);
});

check('计数：114 条悬赏 / 109 名敌人 / 114 个档位', () => {
  assert.equal(json.meta.counts.effects, 114);
  assert.equal(json.meta.counts.enemies, 109);
  assert.equal(json.meta.counts.variants, 114);
  assert.equal(json.enemies.length, 109);
});

check('解包溯源字段：GitHub blob sha1 与字节数', () => {
  assert.equal(json.meta.sourceGitBlobSha1, 'd2aa234adc1761bf32114a74456de76939723055');
  assert.equal(json.meta.sourceBytes, 15140874);
});

check('每个档位有 effectId / 资金 / 场次 / 描述，且 effectId 不重复', () => {
  const seen = new Set();
  const kinds = new Set(['single', 'multi']);
  const rounds = new Set(['one', 'two', 'every']);
  const tags = new Set(['', 'FLY', 'TIMES', 'ELEMENT', 'DOT', 'INVISIBLE', 'REFLECTION', 'SPECIAL']);
  for (const enemy of json.enemies) {
    assert.ok(enemy.name && !enemy.name.includes('悬赏'), '敌人名不应带「悬赏」：' + enemy.name);
    assert.ok(enemy.sigil, '缺少首字占位：' + enemy.name);
    assert.ok(enemy.variants.length >= 1, '缺少档位：' + enemy.name);
    assert.equal(enemy.variantCount, enemy.variants.length);
    for (const v of enemy.variants) {
      assert.ok(v.effectId && !seen.has(v.effectId), 'effectId 重复：' + v.effectId);
      seen.add(v.effectId);
      assert.ok(kinds.has(v.kind), '未知类型：' + v.kind);
      assert.ok(rounds.has(v.rounds), '未知场次：' + v.rounds);
      assert.ok(tags.has(v.tagKey), '未知词条：' + v.tagKey);
      assert.ok(Number.isInteger(v.price) && v.price >= 1 && v.price <= 5, '资金异常：' + v.effectId);
      assert.ok(v.desc.includes('资金'), '描述缺少资金：' + v.effectId);
      assert.ok(v.desc.includes(enemy.name), '描述缺少敌人名：' + v.effectId);
    }
  }
  assert.equal(seen.size, 114);
});

check('价格 / 场次 / 类型集合与元数据一致', () => {
  for (const enemy of json.enemies) {
    assert.deepEqual(enemy.prices, [...enemy.prices].sort((a, b) => a - b));
    assert.ok(enemy.priceMin <= enemy.priceMax);
    assert.equal(enemy.priceMin, enemy.prices[0]);
    assert.equal(enemy.priceMax, enemy.prices[enemy.prices.length - 1]);
    for (const key of enemy.tagKeys) assert.ok(json.tags.some((t) => t.key === key));
    for (const key of enemy.kinds) assert.ok(json.kinds.some((k) => k.key === key));
    for (const key of enemy.rounds) assert.ok(json.rounds.some((r) => r.key === key));
  }
});

check('有头像的敌人必须能在现有图鉴里找到同名条目和文件', () => {
  let withPortrait = 0;
  for (const enemy of json.enemies) {
    if (!enemy.img) continue;
    withPortrait++;
    assert.ok(enemy.enemyId, '有头像但缺少 enemyId：' + enemy.name);
    assert.ok(fs.existsSync(new URL('web/' + enemy.img, ROOT)), '头像文件不存在：' + enemy.img);
    assert.ok(fs.existsSync(new URL('web/' + enemy.imgLarge, ROOT)), '详情头像不存在：' + enemy.imgLarge);
  }
  assert.equal(withPortrait, json.meta.counts.portraits);
  assert.equal(withPortrait, 27);
});

check('多轮悬赏与同名词条档位已正确归并', () => {
  const shanhai = json.enemies.find((e) => e.name === '山海众头目');
  assert.ok(shanhai);
  assert.equal(shanhai.variants.length, 3);
  assert.ok(shanhai.kinds.includes('multi'));
  assert.deepEqual(shanhai.prices, [1, 2, 3]);
  const jia = json.enemies.find((e) => e.name === '假想敌：蚀裂');
  assert.ok(jia);
  assert.equal(jia.variants.length, 2);
  assert.ok(jia.kinds.includes('multi'));
});

console.log('\n' + (7 - fail) + ' / 7 通过');
process.exit(fail ? 1 : 0);
