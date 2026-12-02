/**
 * 干员技能回归：普通 / 精锐切换、只看 Rank 4 / Rank 7、技能图标与位置。
 *
 *   node tools/test_operator_skills.mjs
 *
 * 与 test_special.mjs 一样用最小 DOM 桩，不依赖浏览器。
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

function makeEl(id) {
  const el = {
    id, innerHTML: '', textContent: '', value: '', hidden: false, className: '',
    title: '', href: '', style: {}, dataset: {}, offsetWidth: 1, offsetHeight: 1,
    children: [],
    classList: {
      _s: new Set(),
      add(...c) { c.forEach((x) => this._s.add(x)); },
      remove(...c) { c.forEach((x) => this._s.delete(x)); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); return on; }
    },
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return this[k] === undefined ? null : this[k]; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this, k) && this[k] != null; },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
    querySelector() { return null; }, querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    cloneNode() { return makeEl(this.id); },
    setPointerCapture() {}, focus() {}, blur() {}, scrollIntoView() {},
    setSelectionRange() {}, select() {}, insertBefore() {}
  };
  return el;
}

const nodes = new Map();
const doc = {
  readyState: 'complete', title: '', documentElement: makeEl('html'), body: makeEl('body'),
  head: makeEl('head'),
  getElementById(id) { if (!nodes.has(id)) nodes.set(id, makeEl(id)); return nodes.get(id); },
  querySelector() { return null; }, querySelectorAll() { return []; },
  createElement(tag) { return makeEl(tag); },
  addEventListener() {}, removeEventListener() {}, execCommand() { return true; }
};

const store = new Map();
const win = globalThis;
win.window = win;
win.document = doc;
win.location = {
  hash: '#/op/' + encodeURIComponent('慕斯'),
  href: 'http://localhost/',
  pathname: '/', search: ''
};
win.history = {
  replaceState(_a, _b, url) { if (url) win.location.hash = url; },
  pushState(_a, _b, url) { if (url) win.location.hash = url; }
};
win.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};
win.innerWidth = 1280;
win.innerHeight = 900;
win.setTimeout = setTimeout;
win.clearTimeout = clearTimeout;
win.addEventListener = () => {};
win.removeEventListener = () => {};
win.matchMedia = null;
win.scrollTo = () => {};
win.console = console;
win.GSPA_DATA = JSON.parse(fs.readFileSync(new URL('../web/data/data.json', import.meta.url), 'utf8'));
win.GSPA_OPERATOR_KIT = JSON.parse(fs.readFileSync(new URL('../web/data/operator_kit.json', import.meta.url), 'utf8'));

for (const f of ['store.js', 'search.js', 'calc.js', 'code.js', 'ui.js', 'app.js']) {
  new Function(fs.readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8'))();
}

const { Store, UI } = win;
const drawer = doc.getElementById('drawer');
const results = [];
function check(name, fn) {
  try { fn(); results.push(['ok', name]); }
  catch (e) { results.push(['FAIL', name + ' — ' + e.message]); }
}
const html = () => drawer.innerHTML;

check('慕斯深链：技能区在所属盟约之后，带普通/精锐切换', () => {
  assert.equal(Store.state.view, 'op');
  assert.equal(Store.state.sel, '慕斯');
  const iCov = html().indexOf('所属盟约');
  const iSkill = html().indexOf('干员技能');
  assert.ok(iCov >= 0 && iSkill > iCov, '技能区应在所属盟约之后');
  assert.match(html(), /data-opstate="normal"/);
  assert.match(html(), /data-opstate="elite"/);
  assert.match(html(), /data-opstate-pane="normal"/);
  assert.match(html(), /data-opstate-pane="elite" hidden/);
});

check('只展示 Rank 4 / Rank 7：普通与精锐各一组，不列 1~7 全档', () => {
  assert.match(html(), /技能 Rank 4 \/ 7/);
  assert.match(html(), /攻击力\+45%/);   // 挠伤 Rank 4
  assert.match(html(), /攻击力\+60%/);   // 挠伤 Rank 7
  assert.equal((html().match(/>Rank 4</g) || []).length >= 1, true);
  assert.equal((html().match(/>Rank 7</g) || []).length >= 1, true);
  assert.doesNotMatch(html(), /Rank 1[\s<]/);
  assert.doesNotMatch(html(), /专精 3/);
});

check('普通形态：精英1 Lv.55、模组未开放、技能2已解锁', () => {
  assert.match(html(), /精英1 Lv\.55/);
  assert.match(html(), /模组 —/);
  assert.match(html(), /技能 2/);
  assert.match(html(), /炸毛/);
});

check('精锐形态：精英2 Lv.50、模组 Stg.1、Rank 7 数值', () => {
  assert.match(html(), /精英2 Lv\.50/);
  assert.match(html(), /模组 Stg\.1/);
  assert.match(html(), /攻击力和防御力各\+45%/); // 炸毛 Rank 7
});

check('技能图标：2 个技能都有 assets/skills 小图', () => {
  const icons = html().match(/assets\/skills\/sk-[0-9a-f]+-48\.webp/g) || [];
  assert.ok(icons.length >= 2, '至少 2 个技能图标，实际 ' + icons.length);
});

check('模组：普通形态提示不携带，精锐形态显示 Stg.1 数值', () => {
  assert.match(html(), /模组/);
  assert.match(html(), /当前为初始形态，不携带模组/);
  assert.match(html(), /美爪套装二象性/);
  assert.match(html(), /AFT-X/);
  assert.match(html(), /Stg\.1/);
  assert.match(html(), /生命上限/);
  assert.match(html(), /\+160/);
  assert.match(html(), /未阻挡敌人时攻击速度\+8/);
  assert.match(html(), /data-opstate-pane="elite" hidden/);
});

check('模组：Ⅵ 阶精锐 Stg.3 带天赋更新', () => {
  Store.set({ q: '', sel: '锏' });
  assert.match(html(), /过往的注脚/);
  assert.match(html(), /SWO-X/);
  assert.match(html(), /Stg\.3/);
  assert.match(html(), /技能造成的伤害提升10%/);
  assert.match(html(), /攻击力提升至170%/);
  assert.match(html(), /新合同/);
  const iSkill = html().indexOf('干员技能');
  const iModule = html().indexOf('<h3>模组</h3>');
  assert.ok(iModule > iSkill, '模组区应在技能区之后');
});

check('搜索干员名不受技能明细加载影响', () => {
  Store.set({ q: '锏', sel: null });
  assert.ok(UI.getList().some((o) => o.name === '锏'));
  Store.set({ q: '慕斯', sel: null });
  assert.ok(UI.getList().some((o) => o.name === '慕斯'));
});

check('没有技能数据的条目（特殊干员）保持普通/精锐平铺', () => {
  Store.set({ view: 'op', sel: '\u201c暴躁铁皮\u201d', hidden: true, q: '' });
  assert.doesNotMatch(html(), /data-opstate=/);
  assert.match(html(), /普通 \/ 精锐 双形态/);
});

check('特殊干员：技能块也带图标，仍按 PRTS 7 级 / 专精 3 平铺', () => {
  const op = '\u201c暴躁铁皮\u201d';
  Store.set({ view: 'op', sel: op, hidden: true, q: '' });
  assert.match(html(), /大丑的愤怒/);
  assert.match(html(), /assets\/skills\/sk-[0-9a-f]+-48\.webp/);
  assert.match(html(), /7 级/);
  assert.match(html(), /专精 3/);
});

check('技能/模组明细未加载时显示加载中，而不是退回平铺', () => {
  const saved = win.GSPA_OPERATOR_KIT;
  delete win.GSPA_OPERATOR_KIT;
  Store.set({ sel: null });
  Store.set({ view: 'op', sel: '慕斯', hidden: false, q: '' });
  assert.match(html(), /正在加载技能与模组数据/);
  assert.doesNotMatch(html(), /普通 \/ 精锐 双形态/);
  win.GSPA_OPERATOR_KIT = saved;
  Store.set({ sel: null });
  Store.set({ view: 'op', sel: '慕斯', hidden: false, q: '' });
  assert.match(html(), /干员技能/);
});

check('自选干员：技能 / 模组 + Ⅴ / Ⅵ 阶档位切换', () => {
  Store.set({ view: 'op', sel: '阿', hidden: false, q: '' });
  assert.match(html(), /自选干员/);
  assert.match(html(), /养成形态/);
  assert.match(html(), /快速射击/);
  assert.match(html(), /data-pick-tier="5"/);
  assert.match(html(), /data-pick-tier="6"/);
  assert.match(html(), /data-pick-stage="5" hidden/);
  assert.match(html(), /GEE-X/);
});

check('全部 142 名固定干员都有技能明细（模组允许为空）', () => {
  const fixed = win.GSPA_DATA.operators.filter((o) => !o.special && !o.pick);
  assert.equal(fixed.length, 142);
  for (const o of fixed) {
    const k = win.GSPA_OPERATOR_KIT.operators[o.name];
    assert.ok(k && k.skills && k.skills.length, o.name + ' 缺少技能明细');
  }
});

let fail = 0;
for (const [state, name] of results) {
  if (state === 'FAIL') fail++;
  console.log(state.padEnd(4), name);
}
console.log('\n' + (results.length - fail) + ' / ' + results.length + ' 通过');
process.exit(fail ? 1 : 0);
