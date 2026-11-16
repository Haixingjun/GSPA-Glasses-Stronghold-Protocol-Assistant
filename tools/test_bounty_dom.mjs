/**
 * 悬赏视图 DOM 回归：用最小 DOM 桩跑完 enemies.js 的初始化、切换视图、筛选计数、
 * 打开悬赏详情与「在图鉴中查看」跳转。
 *
 *   node tools/test_bounty_dom.mjs
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

function makeEl(id) {
  const el = {
    id, textContent: '', value: '', hidden: false, className: '', title: '', href: '',
    src: '', alt: '', open: false, disabled: false,
    style: {}, dataset: {}, offsetWidth: 1, offsetHeight: 1, children: [],
    _listeners: {},
    _attrs: {},
    _html: '',
    _qcache: {},
    classList: {
      _s: new Set(),
      add(...c) { c.forEach((x) => this._s.add(x)); },
      remove(...c) { c.forEach((x) => this._s.delete(x)); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); return on; }
    },
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { this._listeners[type] = (this._listeners[type] || []).filter((x) => x !== fn); },
    fire(type, ev) {
      const e = ev || {};
      if (!e.target) e.target = this;
      if (!e.preventDefault) e.preventDefault = () => {};
      (this._listeners[type] || []).forEach((fn) => fn(e));
    },
    setAttribute(k, v) { this._attrs[k] = String(v); this[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : (this[k] == null ? null : String(this[k])); },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    removeAttribute(k) { delete this._attrs[k]; delete this[k]; },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
    contains() { return true; },
    closest(sel) {
      if (sel === '#' + this.id) return this;
      if (sel.charAt(0) === '.' && String(this.className).split(/\s+/).indexOf(sel.slice(1)) >= 0) return this;
      return null;
    },
    querySelector(sel) {
      if (sel === 'b' && this.id === 'bountySeal') {
        if (!this._b) this._b = makeEl('b');
        return this._b;
      }
      if (sel === '.modal-scroll') {
        if (!this._scroll) this._scroll = makeEl('scroll');
        return this._scroll;
      }
      return null;
    },
    querySelectorAll(selector) {
      const match = String(selector || '').match(/^\[([\w-]+)\]$/);
      if (!match) return [];
      if (this._qcache[selector]) return this._qcache[selector];
      const attr = match[1];
      const re = new RegExp(attr + '="([^"]*)"', 'g');
      const out = [];
      let m;
      while ((m = re.exec(this.innerHTML))) {
        const child = makeEl(attr + ':' + m[1]);
        child._attrs[attr] = m[1];
        child[attr] = m[1];
        out.push(child);
      }
      this._qcache[selector] = out;
      return out;
    },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    cloneNode() { return makeEl(this.id); },
    setPointerCapture() {}, focus() {}, blur() {}, scrollIntoView() {}, select() {}, insertBefore() {},
    showModal() { this.open = true; }, close() { this.open = false; }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { el._html = String(v); el._qcache = {}; }
  });
  return el;
}

const nodes = new Map();
const doc = {
  readyState: 'complete', title: '', documentElement: makeEl('html'), body: makeEl('body'),
  getElementById(id) { if (!nodes.has(id)) nodes.set(id, makeEl(id)); return nodes.get(id); },
  querySelector() { return null; }, querySelectorAll() { return []; },
  createElement(tag) { return makeEl(tag); },
  addEventListener() {}, removeEventListener() {}, execCommand() { return true; }
};

const win = globalThis;
win.window = win;
win.document = doc;
win.location = { hash: '', href: 'http://localhost/enemies.html', pathname: '/enemies.html', search: '' };
win.history = {
  replaceState(_a, _b, url) { if (url) win.location.href = String(url); },
  pushState(_a, _b, url) { if (url) win.location.href = String(url); }
};
const store = new Map();
win.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
win.innerWidth = 1440;
win.innerHeight = 900;
win.scrollTo = () => {};
win.addEventListener = () => {};
win.removeEventListener = () => {};
win.matchMedia = null;

for (const f of ['web/data/enemies.js', 'web/data/bounties.js', 'web/js/enemies.js']) {
  new Function(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'))();
}

const el = (id) => doc.getElementById(id);
let fail = 0;
function check(name, fn) {
  try { fn(); console.log('ok  ', name); }
  catch (e) { fail++; console.log('FAIL', name + ' — ' + e.message); }
}

check('初始化：悬赏计数写入 hero 与说明条', () => {
  assert.match(el('heroStats').innerHTML, /114<\/b><span>条悬赏/);
  assert.equal(el('bountyNoteCount').textContent, '114 条悬赏 / 109 名敌人');
});

check('切到悬赏：只显示悬赏视图', () => {
  el('tabBounty').fire('click');
  assert.equal(el('viewBounty').hidden, false);
  assert.equal(el('viewEnemy').hidden, true);
  assert.equal(el('viewMap').hidden, true);
  assert.equal(el('tabBounty').getAttribute('aria-selected'), 'true');
  assert.equal(el('tabEnemy').getAttribute('aria-selected'), 'false');
});

check('悬赏列表：109 张卡、含碎骨 / 山海众头目、计数正确', () => {
  const html = el('bountyCards').innerHTML;
  assert.ok(html.includes('碎骨'));
  assert.ok(html.includes('山海众头目'));
  assert.equal((html.match(/class="card bounty-card"/g) || []).length, 109);
  assert.match(el('bountyCount').innerHTML, /<b>109<\/b> \/ 109 名悬赏敌人 · 114 条悬赏/);
});

check('筛选：资金 5 只剩 4 张，重置后恢复 109', () => {
  const chips = el('bountyPriceChips').querySelectorAll('[data-bprice]');
  const five = chips.find((c) => c.getAttribute('data-bprice') === '5');
  assert.ok(five, '找不到资金 5 的 chip');
  five.fire('click');
  assert.match(el('bountyCount').innerHTML, /<b>4<\/b> \/ 109 名悬赏敌人/);
  assert.equal((el('bountyCards').innerHTML.match(/class="card bounty-card"/g) || []).length, 4);
  el('bountyFiltersClear').fire('click');
  assert.match(el('bountyCount').innerHTML, /<b>109<\/b> \/ 109 名悬赏敌人/);
});

check('打开悬赏详情：标题 / 档位 / 描述 / 解包 effectId', () => {
  const target = { closest: (sel) => (sel === '.bounty-card' ? { getAttribute: () => 'bounty_6dcbed00' } : null) };
  el('bountyCards').fire('click', { target });
  assert.equal(el('bountyTitle').textContent, '碎骨');
  assert.match(el('bountyVariants').innerHTML, /enemyeffect_b_1/);
  assert.match(el('bountyVariants').innerHTML, /资金 1/);
  assert.match(el('bountyDesc').textContent, /添加1个碎骨/);
  assert.equal(el('bountyDialog').open, true);
  assert.equal(el('bountyOpenEnemy').hidden, true, '旧赛季敌人不应出现图鉴跳转');
});

check('可跳转的悬赏：按钮可见并跳到敌人详情', () => {
  const row = JSON.parse(fs.readFileSync(new URL('../data/bounties.json', import.meta.url), 'utf8'))
    .enemies.find((e) => e.enemyId);
  const target = { closest: (sel) => (sel === '.bounty-card' ? { getAttribute: () => row.id } : null) };
  el('bountyCards').fire('click', { target });
  assert.equal(el('bountyTitle').textContent, row.name);
  assert.equal(el('bountyOpenEnemy').hidden, false, '跳转按钮应可见：' + row.name + ' / ' + row.enemyId);
  el('bountyDialog').fire('click', { target: el('bountyOpenEnemy') });
  assert.equal(el('viewEnemy').hidden, false, '应切回敌人视图');
  assert.equal(el('enemyTitle').textContent, row.name);
});

console.log('\n' + (6 - fail) + ' / 6 通过');
process.exit(fail ? 1 : 0);
