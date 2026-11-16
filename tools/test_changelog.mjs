/**
 * 更新日志数据 + 弹窗判定回归。
 *
 *   node tools/test_changelog.mjs
 *
 * 只测纯数据与 shouldShow；弹窗 DOM / localStorage 持久化由 headless Edge 验收。
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

const version = fs.readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim();
const data = JSON.parse(fs.readFileSync(new URL('../web/data/changelog.json', import.meta.url), 'utf8'));

const win = globalThis;
win.window = win;
win.GSPA_CHANGELOG = data;
win.GSPA_DATA = { appVersion: version };
win.document = { createElement() { return {}; }, head: { appendChild() {} }, body: {} };
win.location = { protocol: 'http:' };
win.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
win.setTimeout = setTimeout;
new Function(fs.readFileSync(new URL('../web/js/changelog.js', import.meta.url), 'utf8'))();

const { Changelog } = win;
const results = [];
function check(name, fn) {
  try { fn(); results.push(['ok', name]); }
  catch (e) { results.push(['FAIL', name + ' — ' + e.message]); }
}

check('VERSION 与 changelog.current 一致', () => {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(data.current, version);
});

check('版本按语义化倒序，当前版本在最前', () => {
  assert.ok(data.entries.length >= 2);
  assert.equal(data.entries[0].version, version);
  const key = (v) => v.split('.').map(Number);
  for (let i = 1; i < data.entries.length; i++) {
    const a = key(data.entries[i - 1].version);
    const b = key(data.entries[i].version);
    assert.ok(a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]))),
      data.entries[i - 1].version + ' 应排在 ' + data.entries[i].version + ' 之前');
  }
});

check('每个版本都有摘要，小节内条目非空', () => {
  for (const e of data.entries) {
    assert.ok(e.title, e.version + ' 缺摘要');
    for (const s of e.sections) {
      assert.ok(s.title && s.items.length, e.version + ' / ' + s.title + ' 缺条目');
    }
  }
});

check('shouldShow：同版本不弹，旧版本/空记录弹', () => {
  assert.equal(Changelog.shouldShow('1.1.0', '1.1.0'), false);
  assert.equal(Changelog.shouldShow('1.1.0', '1.0.6'), true);
  assert.equal(Changelog.shouldShow('1.1.0', ''), true);
  assert.equal(Changelog.shouldShow('', ''), false);
});

check('localStorage 键名固定', () => {
  assert.equal(Changelog.storageKey, 'gs-changelog-dismissed');
});

let fail = 0;
for (const [state, name] of results) {
  if (state === 'FAIL') fail++;
  console.log(state.padEnd(4), name);
}
console.log('\n' + (results.length - fail) + ' / ' + results.length + ' 通过');
process.exit(fail ? 1 : 0);
