/**
 * 配队视图冒烟测试：用最小 DOM 桩在 Node 里跑完「data → store → calc → ui → team」整条链路。
 * 目的不是替代浏览器，而是抓运行时报错、URL 编解码错误、渲染分支与状态不同步。
 *
 *   node tools/smoke_team.mjs
 *
 * 输出：若干条 ok / FAIL，全部通过时退出码 0。
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';

/* ---------------- 最小 DOM 桩 ---------------- */
function makeEl(id) {
  const el = {
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    className: '',
    title: '',
    href: '',
    style: {},
    dataset: {},
    offsetWidth: 1,
    offsetHeight: 1,
    children: [],
    classList: {
      _s: new Set(),
      add(...c) { c.forEach((x) => this._s.add(x)); },
      remove(...c) { c.forEach((x) => this._s.delete(x)); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); return on; }
    },
    addEventListener() {},
    removeEventListener() {},
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return this[k] === undefined ? null : this[k]; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this, k) && this[k] != null; },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    cloneNode() { return makeEl(this.id); },
    setPointerCapture() {},
    focus() {},
    blur() {},
    scrollIntoView() {},
    setSelectionRange() {},
    select() {},
    insertBefore() {}
  };
  return el;
}

const nodes = new Map();
const doc = {
  readyState: 'complete',
  title: '',
  documentElement: makeEl('html'),
  body: makeEl('body'),
  head: makeEl('head'),
  getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, makeEl(id));
    return nodes.get(id);
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  createElement(tag) { return makeEl(tag); },
  addEventListener() {},
  removeEventListener() {},
  execCommand() { return true; }
};

const store = new Map();
const win = globalThis;
win.window = win;
win.document = doc;
win.location = { hash: '#/team', href: 'http://localhost/#/team', pathname: '/', search: '' };
win.history = { replaceState(_a, _b, url) { if (url) win.location.hash = url; }, pushState(_a, _b, url) { if (url) win.location.hash = url; } };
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
win.confirm = () => true;
win.console = console;
win.GSPA_DATA = JSON.parse(fs.readFileSync(new URL('../web/data/data.json', import.meta.url), 'utf8'));

/* ---------------- 按页面顺序加载脚本 ---------------- */
const scripts = ['store.js', 'search.js', 'calc.js', 'code.js', 'qr.js', 'ui.js', 'team.js', 'poster.js', 'app.js'];
for (const f of scripts) {
  const src = fs.readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8');
  try {
    new Function(src)();
  } catch (e) {
    console.error(`FAIL 加载 ${f} 时抛错：`, e.message);
    process.exit(1);
  }
}

const { Store, Calc, Team } = win;
const cards = doc.getElementById('cards');
const sheet = doc.getElementById('sheet');
const results = [];

function check(name, fn) {
  try {
    fn();
    results.push(['ok', name]);
  } catch (e) {
    results.push(['FAIL', name + ' — ' + e.message]);
  }
}

/* ---------------- 断言 ---------------- */
check('boot 后停在配队视图并完成渲染', () => {
  assert.equal(Store.state.view, 'team');
  assert.match(cards.innerHTML, /class="team"/);
  assert.match(cards.innerHTML, /tm-slots/);
});

check('默认 8 席 + 人事部文档按钮（第 9 席）', () => {
  const empty = cards.innerHTML.match(/slot slot-empty/g) || [];
  assert.equal(empty.length, 8, '空位应为 8 个，实际 ' + empty.length);
  assert.match(cards.innerHTML, /data-add-slot/);
  assert.match(cards.innerHTML, /人事部文档/);
});

check('26 个盟约全部渲染，初始无激活', () => {
  const tiles = cards.innerHTML.match(/class="cov is-/g) || [];
  assert.equal(tiles.length, 26);
  assert.doesNotMatch(cards.innerHTML, /cov is-active/);
});

check('加 3 个炎 → 炎激活且带发光态', () => {
  const cov = win.GSPA_DATA.covenants.find((c) => c.name === '炎');
  const team = Calc.emptyTeam(8);
  cov.members.slice(0, 3).forEach((n, i) => { team.slots[i] = { k: n, e: false }; });
  Store.setTeam(team);
  assert.match(cards.innerHTML, /cov is-active/);
  assert.match(cards.innerHTML, /已激活/);
  // 普通人数盟约也随层数成长（如炎的攻击力 +23+0.9×层数），所以也要给层数输入
  assert.match(cards.innerHTML, /data-layer="炎"/);
});

check('盟约状态：未激活 / 激活 / 强化使用统一状态类', () => {
  const team = Calc.emptyTeam(8);
  ['慕斯', 'Miss.Christine', '哈洛德', '水灯心', '凯瑟琳', '涤火杰西卡', '灰喉', '雪猎']
    .forEach((n, i) => { team.slots[i] = { k: n, e: false }; });
  Store.setTeam(team);
  assert.match(cards.innerHTML, /class="cov is-empowered" data-tip-cov="维多利亚"/);
  assert.match(cards.innerHTML, /class="cov is-active" data-tip-cov="精准"/);
  assert.match(cards.innerHTML, /class="cov is-near" data-tip-cov="远见"/);
  assert.match(cards.innerHTML, /class="cov is-inactive" data-tip-cov="炎"/);
  assert.match(cards.innerHTML, /tm-stat is-cov-active/);
  assert.match(cards.innerHTML, /tm-stat is-cov-empowered/);
  assert.match(cards.innerHTML, /tm-stat is-cov-idle/);
  assert.match(cards.innerHTML, /class="is-active">已激活/);
  assert.match(cards.innerHTML, /class="is-empowered">强化/);
  assert.match(cards.innerHTML, /class="is-near">待激活/);
});

check('第 9 席：用人事部文档后出现 9 席，且不再显示加席按钮', () => {
  const team = Store.getTeam();
  const before = team.slots.filter(Boolean).length;
  team.size = 9;
  team.slots.push(null);
  Store.setTeam(team);
  assert.equal(Store.getTeam().size, 9);
  const empty = cards.innerHTML.match(/slot slot-empty/g) || [];
  assert.equal(empty.length, 9 - before);
  assert.doesNotMatch(cards.innerHTML, /data-add-slot/);
});

check('精锐：切换后界面立即重渲染，并点亮绝技（回归）', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false };
  team.slots[1] = { k: '乌有', e: false };
  Store.setTeam(team);
  const before = cards.innerHTML;

  const t2 = Store.getTeam();
  t2.slots[0].e = true;
  t2.slots[1].e = true;
  Store.setTeam(t2);

  assert.notEqual(cards.innerHTML, before, '界面没有重渲染');
  assert.match(cards.innerHTML, /slot-btn is-on/);
  assert.match(win.location.hash, /e=0,1/, 'URL 应带精锐位');
  const res = Calc.evaluate(Store.getTeam(), win.GSPA_DATA);
  assert.equal(res.rows.find((r) => r.name === '绝技').state, 'active');
});

check('装备：渲染装备格、转职标记，维多利亚 +1', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false, it: [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }] };
  Store.setTeam(team);
  assert.match(cards.innerHTML, /gear-chip/);
  assert.match(cards.innerHTML, /转职/);
  assert.match(cards.innerHTML, /维多利亚/);
  const res = Calc.evaluate(Store.getTeam(), win.GSPA_DATA);
  assert.equal(res.rows.find((r) => r.name === '维多利亚').count, 1);
});

check('变形同构体缺伙伴：出现手动选择与提示', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false, it: [{ k: '变形同构体', e: false }] };
  Store.setTeam(team);
  assert.match(cards.innerHTML, /data-morph="0"/);
  assert.match(cards.innerHTML, /变形同构体缺少/);

  const t2 = Store.getTeam();
  t2.slots[0].m = '维多利亚';
  Store.setTeam(t2);
  assert.doesNotMatch(cards.innerHTML, /data-morph="0"/);
  assert.match(cards.innerHTML, /转职/);
});

check('URL 往返：席位数、精锐、装备、转职、层数都能还原', () => {
  const team = Calc.emptyTeam(9);
  team.slots[0] = { k: '拜松', e: true, it: [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }], m: '维多利亚' };
  team.slots[7] = { k: '乌有', e: false };
  team.layers = { 远见: 80, 迅捷: 40 };
  Store.setTeam(team);

  const hash = win.location.hash;
  const parsed = Store.parseHash(hash);
  assert.equal(parsed.team.size, 9);
  assert.equal(parsed.team.slots[0].e, true);
  assert.deepEqual(parsed.team.slots[0].it, [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }]);
  assert.equal(parsed.team.slots[0].m, '维多利亚');
  assert.equal(parsed.team.slots[8], null);
  assert.equal(parsed.team.layers['远见'], 80);
  assert.match(hash, /bs=9/);
  assert.match(hash, /e=0/);
  assert.match(hash, /it=0:/);
  assert.match(hash, /m=0:/);
  assert.match(hash, /L=/);
});

check('特殊干员：“暴躁铁皮”4 / 6 件装备在 URL 与分享码中完整保留', () => {
  const gearNames = win.GSPA_DATA.items.filter((x) => x.type === '装备').slice(0, 6).map((x) => x.name);
  const t4 = Calc.emptyTeam(8);
  t4.slots[0] = { k: '“暴躁铁皮”', e: false, it: gearNames.slice(0, 4).map((k) => ({ k: k, e: false })) };
  Store.setTeam(t4);
  assert.equal(Store.getTeam().slots[0].it.length, 4, '普通状态应保留 4 件');
  assert.equal(Store.parseHash(win.location.hash).team.slots[0].it.length, 4, 'URL 应保留 4 件');
  let dec = win.Code.decode(win.Code.encode(Store.getTeam(), win.GSPA_DATA), win.GSPA_DATA);
  assert.equal(dec.team.slots[0].it.length, 4, '分享码应保留 4 件');

  const t6 = Store.getTeam();
  t6.slots[0].e = true;
  t6.slots[0].it = gearNames.map((k, i) => ({ k: k, e: i % 2 === 1 }));
  Store.setTeam(t6);
  assert.equal(Store.getTeam().slots[0].it.length, 6, '精锐状态应保留 6 件');
  assert.equal(Store.parseHash(win.location.hash).team.slots[0].it.length, 6, 'URL 应保留 6 件');
  dec = win.Code.decode(win.Code.encode(Store.getTeam(), win.GSPA_DATA), win.GSPA_DATA);
  assert.equal(dec.team.slots[0].it.length, 6, '分享码应保留 6 件');

  // 撤销精锐后槽位回到 4 件，超出部分截断，避免留下非法状态。
  Team._toggleElite(0);
  assert.equal(Store.getTeam().slots[0].it.length, 4, '撤销精锐后应截断到 4 件');
});

check('空队伍 URL 不带 t=（避免脏链接）', () => {
  Store.setTeam(Calc.emptyTeam(8));
  assert.doesNotMatch(Store.buildUrl(Store.state), /[?&]t=/);
});

check('切到干员视图再切回来，队伍不丢', () => {
  const team = Store.getTeam();
  team.slots[0] = { k: '折桠', e: false };
  Store.setTeam(team);
  Store.switchView('op');
  assert.equal(Store.getTeam().slots[0].k, '折桠');
  Store.switchView('team');
  assert.match(cards.innerHTML, /折桠/);
});

check('未知干员名不会让整队失效', () => {
  const parsed = Store.parseHash('#/team?t=' + encodeURIComponent('不存在的干员') + ',' + encodeURIComponent('拜松'));
  assert.equal(parsed.team.slots[1].k, '拜松');
  Store.setTeam(parsed.team);
  assert.match(cards.innerHTML, /拜松/);
});

check('重复干员只计一次，并在界面提示', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false };
  team.slots[1] = { k: '拜松', e: false };
  Store.setTeam(team);
  assert.match(cards.innerHTML, /重复干员只计一次/);
  assert.equal(Calc.evaluate(Store.getTeam(), win.GSPA_DATA).summary.filled, 1);
});

check('调和：出现「调和 +1」，核心盟约人数 +1', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '魔王', e: false };
  Store.setTeam(team);
  assert.match(cards.innerHTML, /调和 \+1/);
  assert.equal(Calc.evaluate(Store.getTeam(), win.GSPA_DATA).rows.find((r) => r.name === '炎').count, 1);
});

check('层数：输入后写进 URL，盟约块显示节点与层数', () => {
  Store.setTeam(Calc.emptyTeam(8));
  const st = Store.parseHash('#/team?L=' + encodeURIComponent('迅捷') + ':40');
  Store.setTeam(st.team);
  assert.equal(Store.getTeam().layers['迅捷'], 40);
  assert.match(win.location.hash, /L=/);
  assert.match(cards.innerHTML, /data-layer="迅捷"/);
  assert.match(cards.innerHTML, /cov-nodes/);
});

check('选人面板：搜索框、候选、筛选齐全，自选作为阶数 chip', () => {
  Team.openSheet(3, 'op', -1);
  assert.equal(sheet.hidden, false);
  assert.match(sheet.innerHTML, /id="pq"/);
  assert.match(sheet.innerHTML, /data-pick=/);
  assert.match(sheet.innerHTML, /chip-tag/);
  const chipTags = sheet.innerHTML.match(/class="chip chip-tag"[\s\S]*?<\/button>/g) || [];
  assert.equal(chipTags.length, 26, '26 个盟约 chip');
  assert.equal(chipTags.filter((x) => /icon-covenant/.test(x)).length, 26, '选人面板的盟约 chip 也应使用盟约图标');
  assert.equal((sheet.innerHTML.match(/class="chip-break"/g) || []).length, 1);
  assert.doesNotMatch(sheet.innerHTML, /<i class="dot"/);
  assert.match(sheet.innerHTML, /data-ptier="0"[^>]*>自选/);
  assert.match(sheet.innerHTML, /data-choose-pick=/);
  assert.doesNotMatch(sheet.innerHTML, /data-pick="自选配置/);
  // 连续添加开关默认打开
  assert.match(sheet.innerHTML, /data-batch-toggle/);
  assert.match(sheet.innerHTML, /data-batch-toggle aria-pressed="true"/);
  Team.closeSheet();
  assert.equal(sheet.hidden, true);
});

check('配队页有「批量添加」入口（未满时）', () => {
  Store.setTeam(Calc.emptyTeam(8));
  assert.match(cards.innerHTML, /data-batch-add/);
  const team = Calc.emptyTeam(8);
  for (let i = 0; i < 8; i++) team.slots[i] = { k: '拜松', e: false };
  // 同名会被去重，这里只验证「充满后入口消失」的渲染条件
  assert.equal(Calc.evaluate(team, win.GSPA_DATA).summary.filled, 1);
  team.slots = win.GSPA_DATA.operators.filter((o) => o.type !== '自选配置').slice(0, 8)
    .map((o) => ({ k: o.name, e: false }));
  Store.setTeam(team);
  assert.doesNotMatch(cards.innerHTML, /data-batch-add/);
});

check('词条栏：空队伍显示入口与说明', () => {
  Store.setTeam(Calc.emptyTeam(8));
  const html = Team.render();
  assert.match(html, /class="tm-traits"/);
  assert.match(html, /class="tm-traits-panel"/);
  assert.match(html, /class="tm-traits-rail"/);
  assert.match(html, /tm-traits-rail-text">词条/);
  assert.match(html, /class="tm-traits-layer" data-traits-layer aria-pressed="false"/);
  assert.match(html, /只看叠层/);
  assert.match(html, /data-traits-toggle/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /休整期结束时 → … → 休整期开始时/);
  assert.match(html, /加入干员后/);
  assert.match(html, /class="tm-traits-cap"/);
  assert.match(html, /class="tm-cap-empty">暂无可统计的叠层盟约</);
  assert.match(html, /class="tm-traits-rail-cap"[^>]*>\+0</);
});

check('词条栏：收起竖条带拖动提示与吸附说明', () => {
  Store.setTeam(Calc.emptyTeam(8));
  const html = Team.render();
  assert.match(html, /class="tm-traits-rail-grip"/);
  assert.match(html, /拖至屏幕左半侧释放即吸附左侧/);
});

check('词条栏：全队词条按触发时机排序，并含无触发时机', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '慕斯', e: false };      // 休整期结束时
  team.slots[1] = { k: '烈夏', e: false };      // 战斗开始时
  team.slots[2] = { k: '艾丝黛尔', e: false };  // 战斗中
  team.slots[3] = { k: '流明', e: false };      // 战斗结束时
  team.slots[4] = { k: '拜松', e: false };      // 获得时
  team.slots[5] = { k: '寒檀', e: false };      // 休整期结束时 + 休整期开始时
  team.slots[6] = { k: '星极', e: false };      // 无触发时机
  Store.setTeam(team);
  const html = Team.render();
  const at = (label) => html.indexOf('>' + label + '<span class="tm-tr-n"');
  const seq = ['休整期结束时', '战斗开始时', '战斗中', '战斗结束时', '获得时', '休整期开始时'];
  const idx = seq.map(at);
  idx.forEach((v, i) => assert.ok(v >= 0, '缺少分组：' + seq[i]));
  for (let i = 1; i < idx.length; i++) {
    assert.ok(idx[i - 1] < idx[i], seq[i - 1] + ' 应排在 ' + seq[i] + ' 之前');
  }
  assert.match(html, /无触发时机/);
  assert.match(html, /同一词条含多个触发时机会重复出现在多个分组/);
  assert.match(html, /第 6 席 · 普通/, '寒檀应同时出现在两个时机分组');
});

check('词条栏：精锐形态取精锐词条，并去掉重复的触发标签', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '寒檀', e: true };
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /tm-tr-elite/);
  assert.match(html, /层数\+6/);
  assert.doesNotMatch(html, /层数\+3/);
  assert.doesNotMatch(html, /&lt;休整期结束时&gt;/);
});

check('词条栏：叠层手段判定', () => {
  const f = Team._isLayerTrait;
  assert.equal(f('<战斗中>每次开启技能时使已激活的【萨尔贡】层数+1（每回合至多叠加2层）'), true);
  assert.equal(f('<获得时>【炎】层数+2'), true);
  assert.equal(f('<获得时>获得等同于当前调度中心等级的【炎】层数'), true);
  assert.equal(f('<休整期结束时>使自身及身前一格干员已激活的盟约叠加等同于其售出价格的层数'), true);
  assert.equal(f('<进入休整期时>转化2层【乌萨斯】临时层数为固定层数'), true);
  assert.equal(f('<战斗中>击倒单位时叠加的临时层数提升至4层'), true);
  assert.equal(f('<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外+1'), true);
  // 「每叠加 N 层加攻击」是层数收益，不是叠层手段
  assert.equal(f('<战斗中>【伊比利亚】每叠加2层，本干员攻击力+1%'), false);
  assert.equal(f('<战斗中>部署时【阿戈尔】盟约每叠加20层，使自身及周围四格的干员攻击速度+1'), false);
  assert.equal(f('<获得时>获得一件精准狙击镜'), false);
  assert.equal(f('购买价格为1'), false);
});

check('词条栏：叠层上限按盟约与触发次数拆分', () => {
  const caps = Team._traitLayerCaps;
  const empty = { active: [] };
  assert.deepEqual(caps('<战斗中>每次开启技能时使已激活的【萨尔贡】层数+1（每回合至多叠加2层）', empty), [
    { bond: '萨尔贡', amount: 2, generic: false }
  ]);
  assert.deepEqual(caps('<休整期结束时><休整期开始时>使已激活的【远见】层数+3', empty), [
    { bond: '远见', amount: 6, generic: false }
  ]);
  assert.deepEqual(caps('<获得时>【炎】层数+8，【远见】层数+4', empty), [
    { bond: '炎', amount: 8, generic: false },
    { bond: '远见', amount: 4, generic: false }
  ]);
  assert.deepEqual(caps('<战斗中>使已激活的【萨尔贡】【坚守】层数+2（每回合至多叠加4层）', empty), [
    { bond: '萨尔贡', amount: 4, generic: false },
    { bond: '坚守', amount: 4, generic: false }
  ]);
  // 只写“已激活的盟约”的通用词条按当前已激活盟约分摊
  assert.deepEqual(caps('使自身已激活的盟约层数+3', { active: [{ name: '炎', rank: 'core', layer: 0 }] }, { tags: ['炎'] }), [
    { bond: '炎', amount: 3, generic: true }
  ]);
  // 自身词条不应算到自身 tag 之外的盟约
  assert.deepEqual(caps('使自身已激活的盟约层数+3', { active: [{ name: '炎', rank: 'core', layer: 0 }] }, { tags: ['灵巧'] }), []);
  // 层数收益、效率光环、动态值不算固定叠层来源
  assert.deepEqual(caps('<战斗中>【奥术】【远见】每叠加3层，本干员攻击速度+1', empty), []);
  assert.deepEqual(caps('<战斗中>身前一格干员提升盟约层数时，每次提升的层数额外+1（不受叠层上限影响）', empty), []);
  assert.deepEqual(caps('<获得时>获得等同于当前调度中心等级的【炎】层数', empty), []);
});

check('词条栏：特殊叠层上限与沙盒共用同一张表', () => {
  const special = Team._specialTraitCaps;
  assert.deepEqual(
    special({ name: '初雪', tags: ['谢拉格'] }, false, { active: [{ name: '谢拉格' }] }),
    [{ bond: '谢拉格', amount: 16, generic: false }]
  );
  assert.deepEqual(
    special({ name: '初雪', tags: ['谢拉格'] }, true, { active: [{ name: '谢拉格' }] }),
    [{ bond: '谢拉格', amount: 32, generic: false }]
  );
  assert.deepEqual(
    special({ name: '佩佩', tags: ['萨尔贡'] }, false, { active: [{ name: '炎' }, { name: '迅捷' }] }),
    [{ bond: '炎', amount: 9, generic: true }, { bond: '迅捷', amount: 9, generic: true }]
  );
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '初雪', e: false };
  team.slots[1] = { k: '灵知', e: false };
  team.slots[2] = { k: '极光', e: false };
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /初雪 \+16/);
  assert.match(html, /谢拉格<\/span><b class="tm-cap-total">\+/);
});

check('词条栏：叠层上限只算已激活盟约', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '慕斯', e: false };
  team.slots[1] = { k: 'Miss.Christine', e: false };
  team.slots[2] = { k: '哈洛德', e: false };   // 3 名维多利亚 → 激活
  team.slots[3] = { k: '寒檀', e: false };      // 远见只有 1 人 → 未激活
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /维多利亚<\/span><b class="tm-cap-total">\+/);
  assert.match(html, /慕斯 \+1/);
  assert.doesNotMatch(html, /远见<\/span><b class="tm-cap-total"/, '未激活的远见不应计入叠层上限');
  assert.doesNotMatch(html, /寒檀 \+6/);
  // 收起竖条显示最高的一条盟约上限
  assert.match(html, /class="tm-traits-rail-cap"[^>]*>\+\d+</);
});

check('词条栏：一条词条命中多个已激活盟约时分别统计', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '泡泡', e: false };
  team.slots[1] = { k: '艾丝黛尔', e: false };
  team.slots[2] = { k: '莎草', e: false };      // 萨尔贡 3 人 → 激活
  team.slots[3] = { k: '角峰', e: false };      // 坚守 2 人 → 激活
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /萨尔贡<\/span><b class="tm-cap-total">\+/);
  assert.match(html, /坚守<\/span><b class="tm-cap-total">\+/);
  assert.match(html, /泡泡 \+4/);
});

check('词条栏：通用“已激活盟约”按当前盟约分摊', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false };
  team.slots[1] = { k: '矩', e: false };
  team.slots[2] = { k: '乌有', e: false };
  team.slots[3] = { k: '帕拉斯', e: false };
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /炎<\/span><b class="tm-cap-total">/);
  assert.match(html, /帕拉斯（通用） \+9/);
});

check('词条栏：自身叠层只算自身已激活盟约', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false };
  team.slots[1] = { k: '矩', e: false };
  team.slots[2] = { k: '乌有', e: false };
  team.slots[3] = { k: '云迹', e: false };   // 自身 tag 是灵巧 / 奇迹，当前只激活炎
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /炎<\/span><b class="tm-cap-total">/);
  assert.doesNotMatch(html, /云迹（通用）/);
});

check('词条栏：自身叠层在自身盟约激活后归入该盟约', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '霜叶', e: false };
  team.slots[1] = { k: '承曦格雷伊', e: false };
  team.slots[2] = { k: '水灯心', e: false };
  team.slots[3] = { k: '云迹', e: false };
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /灵巧<\/span><b class="tm-cap-total">\+8</);   // 霜叶 +2 / 云迹 +6
  assert.match(html, /云迹（通用） \+6/);
});

check('词条栏：没有已激活盟约时不计叠层上限', () => {
  // 帕拉斯给「已激活的盟约」+9，但一个盟约都没点亮 → 本期不生效，不应出现在上限里
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '帕拉斯', e: false };
  Store.setTeam(team);
  const html = Team.render();
  assert.match(html, /暂无可统计的叠层盟约/);
  assert.doesNotMatch(html, /帕拉斯（通用）/);
});

check('词条栏：切精锐后各盟约叠层上限立即更新（回归）', () => {
  // 用差值断言：慕斯精锐 +1 层、寒檀精锐 +6 层，不依赖队友贡献的绝对值
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '慕斯', e: false };
  team.slots[1] = { k: 'Miss.Christine', e: false };
  team.slots[2] = { k: '哈洛德', e: false };    // 维多利亚 3 人 → 激活
  team.slots[3] = { k: '寒檀', e: false };
  team.slots[4] = { k: '渡桥', e: false };       // 远见 2 人 → 激活
  Store.setTeam(team);

  function capTotal(bond) {
    const m = cards.innerHTML.match(new RegExp(bond + '<\\/span><b class="tm-cap-total">\\+(\\d+)<'));
    return m ? Number(m[1]) : null;
  }

  const vic0 = capTotal('维多利亚');
  const far0 = capTotal('远见');
  assert.ok(vic0 > 0 && far0 > 0, '两个盟约都应在上限表里');

  Team._toggleElite(0);
  assert.equal(capTotal('维多利亚'), vic0 + 1, '慕斯切精锐应 +1 层');
  assert.equal(capTotal('远见'), far0, '切慕斯不影响远见');

  Team._toggleElite(3);   // 第 3 席（从 0 数）是寒檀
  assert.equal(capTotal('远见'), far0 + 6, '寒檀切精锐应 +6 层');
  assert.match(cards.innerHTML, /tm-tr-elite/);
});

check('装备面板：列出装备，替换时出现「卸下」', () => {
  Team.openSheet(0, 'item', -1);
  assert.match(sheet.innerHTML, /data-gear=/);
  assert.match(sheet.innerHTML, /搜索装备/);
  assert.doesNotMatch(sheet.innerHTML, /data-unequip/);

  Team.openSheet(0, 'item', 0);
  assert.match(sheet.innerHTML, /data-unequip/);
  Team.closeSheet();
});

check('装备面板：有阶数筛选、名称后不再带「N 阶」、每件有进阶开关', () => {
  Team.openSheet(0, 'item', -1);
  assert.match(sheet.innerHTML, /data-ptier="1"/);
  assert.match(sheet.innerHTML, /data-ptier="6"/);
  assert.doesNotMatch(sheet.innerHTML, /pick-tier/, '名称后不该再出现阶数标签');
  assert.match(sheet.innerHTML, /data-gear-elite=/, '每件装备应有进阶开关');
  assert.match(sheet.innerHTML, /data-gear-elite="[^"]+" aria-pressed="false"/);
  Team.closeSheet();
});

check('装备面板：加号是独立的添加按钮，整行只负责看详情', () => {
  Team.openSheet(0, 'item', -1);
  // 回归：加号曾经是装饰性 span，点它没反应，必须点整行
  assert.match(sheet.innerHTML, /class="pick-add" data-gear="[^"]+"/, '加号应带 data-gear 且可点击');
  assert.doesNotMatch(sheet.innerHTML, /class="pick-hit"[^>]*data-gear="/, '整行不再承担添加');
  assert.match(sheet.innerHTML, /data-gear-info="[^"]+" data-tip-item="[^"]+"/, '整行悬停 / 点按看详情');
  assert.match(sheet.innerHTML, />进阶<\/button>/, '进阶按钮文案');
  Team.closeSheet();
});

check('装备面板：更换进阶装备时按钮显示「取消进阶」', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false, it: [{ k: '维式重锤', e: true }] };
  Store.setTeam(team);
  Team.openSheet(0, 'item', 0);
  assert.match(sheet.innerHTML, /data-gear-elite="维式重锤" aria-pressed="true"/);
  assert.match(sheet.innerHTML, /取消进阶/);
  Team.closeSheet();
});

check('装备：进阶形态能进 URL 并还原', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: false, it: [{ k: '维式重锤', e: true }] };
  Store.setTeam(team);
  assert.match(win.location.hash, /\*/, 'URL 里用 * 标记进阶装备');

  const parsed = Store.parseHash(win.location.hash);
  assert.deepEqual(parsed.team.slots[0].it, [{ k: '维式重锤', e: true }]);
});

check('详情气泡：tip 节点存在，隐藏后内容清空', () => {
  const tip = doc.getElementById('tip');
  assert.equal(typeof Team.hideTip, 'function');
  Team.hideTip();
  assert.equal(tip.hidden, true);
  assert.equal(tip.innerHTML, '');
});

check('分享：面板里有代码、链接和说明文本', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: true, it: [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }], m: '维多利亚' };
  team.layers = { 炎: 80 };
  Store.setTeam(team);

  const text = Team.shareText();
  assert.match(text, /GSPA3\.[A-Za-z0-9_-]+/);
  assert.match(text, /#\/team\?c=/);
  assert.match(text, /分享一套卫戍协议配队/);

  Team.openSheet(-1, 'share', -1);
  assert.match(sheet.innerHTML, /分享配队/);
  assert.match(sheet.innerHTML, /GSPA3\./);
  assert.match(sheet.innerHTML, /data-copy-share/);
  Team.closeSheet();
});

check('导入：粘贴分享文本能识别并还原队伍', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: true, it: [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }], m: '维多利亚' };
  team.slots[1] = { k: '魔王', e: false };
  team.layers = { 炎: 80 };
  Store.setTeam(team);
  const text = Team.shareText();

  Store.setTeam(Calc.emptyTeam(8));
  const res = Team.parseShareText(text);
  assert.ok(res, '应能解析');
  assert.equal(res.team.slots[0].k, '拜松');
  assert.equal(res.team.slots[0].e, true);
  assert.deepEqual(res.team.slots[0].it, [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }]);
  assert.equal(res.team.slots[0].m, '维多利亚');
  assert.equal(res.team.layers['炎'], 80);

  Team.openSheet(-1, 'import', -1);
  assert.match(sheet.innerHTML, /id="import-text"/);
  assert.match(sheet.innerHTML, /data-apply-import/);
  Team.closeSheet();
});

check('导入：也接受带 #/team 的链接', () => {
  const res = Team.parseShareText('看看这个 https://example.com/gspa/#/team?t=' +
    encodeURIComponent('拜松') + ',' + encodeURIComponent('魔王'));
  assert.ok(res);
  assert.equal(res.team.slots[0].k, '拜松');
  assert.equal(res.team.slots[1].k, '魔王');
});

check('分享链接：?c= 打开即还原，不用再粘贴', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '拜松', e: true, it: [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }], m: '维多利亚' };
  team.slots[1] = { k: '魔王', e: false };
  team.layers = { 炎: 80 };
  Store.setTeam(team);

  const text = Team.shareText();
  assert.match(text, /#\/team\?c=GSPA3\./);

  const link = text.split('\n')[1];
  const parsed = Store.parseHash(link.slice(link.indexOf('#')));
  assert.equal(parsed.team.slots[0].k, '拜松');
  assert.equal(parsed.team.slots[0].e, true);
  assert.deepEqual(parsed.team.slots[0].it, [{ k: '维式重锤', e: false }, { k: '变形同构体', e: false }]);
  assert.equal(parsed.team.slots[0].m, '维多利亚');
  assert.equal(parsed.team.layers['炎'], 80);
});

check('导入：粘贴带 ?c= 的链接也能还原', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { k: '初雪', e: false };
  Store.setTeam(team);
  const link = Team.shareText().split('\n')[1];
  Store.setTeam(Calc.emptyTeam(8));
  const res = Team.parseShareText('看看 ' + link);
  assert.ok(res);
  assert.equal(res.team.slots[0].k, '初雪');
});

check('导入：识别不到时返回 null', () => {
  assert.equal(Team.parseShareText('随便一段话'), null);
  assert.equal(Team.parseShareText(''), null);
});

/* ---------------- 自选干员 ---------------- */
check('自选干员：面板、占席、计入盟约', () => {
  Team.openSheet(0, 'op', -1);
  assert.match(sheet.innerHTML, /data-choose-pick="斩业星熊"/);
  assert.match(sheet.innerHTML, /不计入盟约固定 10 人/);
  Team.closeSheet();

  const team = Calc.emptyTeam(8);
  team.slots[0] = { p: '斩业星熊', e: false };
  Store.setTeam(team);
  const res = Calc.evaluate(Store.getTeam(), win.GSPA_DATA);
  assert.equal(res.rows.find((r) => r.name === '炎').count, 1);
  assert.equal(res.summary.price, 4, '自选干员售价 4');
  const html = Team.render();
  assert.match(html, /斩业星熊/);
  assert.match(html, /自选/);
  assert.match(html, /data-tip-op="斩业星熊"/);
});

check('自选干员：URL p= 往返', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { p: '斩业星熊', e: false };
  Store.setTeam(team);
  assert.match(win.location.hash, /p=/);
  const parsed = Store.parseHash(win.location.hash);
  assert.equal(parsed.team.slots[0].p, '斩业星熊');
  assert.equal(parsed.team.slots[0].k, undefined);
});

check('自选干员：GSPA3 分享码往返', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { p: '斩业星熊', e: true };
  Store.setTeam(team);
  const code = win.Code.encode(Store.getTeam(), win.GSPA_DATA);
  assert.match(code, /^GSPA3\./);
  const dec = win.Code.decode(code, win.GSPA_DATA);
  assert.ok(dec);
  assert.equal(dec.team.slots[0].p, '斩业星熊');
  assert.equal(dec.team.slots[0].e, true);
});

check('自选干员：超过 2 名时截断到 2', () => {
  const team = Calc.emptyTeam(8);
  team.slots[0] = { p: '斩业星熊' };
  team.slots[1] = { p: '煌' };
  team.slots[2] = { p: '凯尔希' };
  Store.setTeam(team);
  const kept = Store.getTeam();
  assert.equal(kept.slots.filter((s) => s && s.p).length, 2);
  const html = Team.render();
  assert.match(html, /2\/2/);
});

check('GSPA2 旧码仍能解码（无自选字段）', () => {
  const bits = [];
  const w = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  w(0, 1);                                   // 8 席
  w(win.Code.dataTag(win.GSPA_DATA), 8);     // 数据指纹
  w(1, 4);                                   // 1 条记录
  const opIdx = win.GSPA_DATA.operators.findIndex((o) => o.name === '拜松') + 1;
  w(opIdx, 8);                               // 干员下标
  w(0, 1);                                   // 精锐
  w(0, 1);                                   // 无装备
  w(0, 3);                                   // 无层数
  while (bits.length % 8) bits.push(0);
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    bytes.push(v);
  }
  const b64 = Buffer.from(bytes).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = win.Code.decode('GSPA2.' + b64, win.GSPA_DATA);
  assert.ok(dec);
  assert.equal(dec.team.slots[0].k, '拜松');
  assert.equal(dec.team.slots[0].p, undefined);
});

check('盟约固定成员仍是 10 人，自选干员只在 pickMembers', () => {
  const c = win.GSPA_DATA.covenants.find((x) => x.name === '炎');
  assert.equal(c.members.length, 10);
  assert.equal(c.memberCount, 10);
  assert.ok(c.pickMembers.includes('斩业星熊'));
  assert.equal(c.pickCount, c.pickMembers.length);
});

check('自选干员并入干员查询：自选 + 炎 命中斩业星熊', () => {
  Store.set({ view: 'op', sel: null, q: '自选 炎', tiers: [], tags: [] });
  win.UI.render();
  assert.match(cards.innerHTML, /斩业星熊/);
  assert.match(cards.innerHTML, /自选干员/);
  assert.match(cards.innerHTML, /data-team-toggle="斩业星熊"/);

  // 阶数筛选项「自选」= 0
  Store.set({ view: 'op', sel: null, q: '', tiers: [0], tags: [] });
  win.UI.render();
  assert.match(cards.innerHTML, /斩业星熊/);
  assert.doesNotMatch(cards.innerHTML, /拜松/);

  Store.set({ view: 'op', sel: null, q: '', tiers: [], tags: [] });
});

check('筛选：盟约 chip 用盟约图标，主盟约后换行显示副盟约', () => {
  Store.set({
    view: 'op', sel: null, q: '', tiers: [], tags: [], triggers: [], prices: [],
    itypes: [], icats: [], otypes: [], ranks: [], tagMode: 'and', hidden: false
  });
  win.UI.render();
  const f = doc.getElementById('filters').innerHTML;
  assert.equal((f.match(/icon-covenant/g) || []).length, 26, '26 个盟约 chip 都应有图标');
  assert.doesNotMatch(f, /<i class="dot"/, '盟约 chip 前不再使用彩色圆点');
  assert.equal((f.match(/class="chip-break"/g) || []).length, 1, '主副盟约之间应有一条换行分隔');
  const iCore = f.indexOf('data-fval="莱塔尼亚"');
  const iBreak = f.indexOf('class="chip-break"');
  const iAdd = f.indexOf('data-fval="精准"');
  assert.ok(iCore >= 0 && iBreak > iCore && iAdd > iBreak, '主盟约应排在换行之前，副盟约排在后面');
});

check('干员卡片：盟约标签用「图标 + 名称」', () => {
  Store.set({ view: 'op', sel: null, q: '', tiers: [], tags: [] });
  win.UI.render();
  const tags = cards.innerHTML.match(/class="tag tag-cov"[\s\S]*?<\/button>/g) || [];
  assert.ok(tags.length > 0, '干员卡片应有盟约标签');
  assert.ok(tags.every((t) => /icon-covenant/.test(t)), '每个盟约标签都应带盟约图标');
  assert.ok(tags.every((t) => !/<i class="dot"/.test(t)), '盟约标签前不再使用彩色圆点');
});

check('盟约视图：主盟约 / 副盟约分区显示', () => {
  Store.set({
    view: 'covenant', sel: null, q: '', ranks: [], tags: [], tiers: [], triggers: [],
    prices: [], itypes: [], icats: [], otypes: [], tagMode: 'and', sort: 'default'
  });
  win.UI.render();
  const html = cards.innerHTML;
  assert.match(html, /主盟约<\/h2><span>10 个/);
  assert.match(html, /副盟约<\/h2><span>16 个/);
  assert.ok(html.indexOf('主盟约') < html.indexOf('副盟约'), '主盟约分区应在副盟约之前');
  assert.match(html, /data-sel="炎"/);
  assert.match(html, /data-sel="精准"/);
  Store.switchView('team');
});

check('策略视图：通用策略 / 盟约策略分区显示', () => {
  Store.set({
    view: 'strategy', sel: null, q: '', ranks: [], tags: [], tiers: [], triggers: [],
    prices: [], itypes: [], icats: [], otypes: [], tagMode: 'and', sort: 'default'
  });
  win.UI.render();
  const html = cards.innerHTML;
  assert.match(html, /通用策略<\/h2><span>44 个/);
  assert.match(html, /盟约策略<\/h2><span>17 个/);
  assert.ok(html.indexOf('通用策略') < html.indexOf('盟约策略'), '通用策略分区应在盟约策略之前');
  assert.ok(html.indexOf('data-sel="望/黑白相易"') > html.indexOf('盟约策略</h2>'),
    '盟约策略卡片应排在「盟约策略」分区标题之后');
  assert.ok(html.indexOf('data-sel="Pith/优等生"') < html.indexOf('盟约策略</h2>'),
    '通用策略卡片不应出现在「盟约策略」分区');
  const ordered = win.UI.getList();
  assert.equal(ordered.length, 61);
  assert.equal(ordered[0].category, '通用策略', '列表顺序应与分区一致：通用策略在前');
  assert.equal(ordered[ordered.length - 1].category, '盟约策略', '列表顺序应与分区一致：盟约策略在后');

  // 只筛盟约策略时，只保留有结果的分区
  Store.set({ icats: ['盟约策略'] });
  win.UI.render();
  const filtered = cards.innerHTML;
  assert.doesNotMatch(filtered, /通用策略<\/h2>/);
  assert.match(filtered, /盟约策略<\/h2><span>17 个/);
  Store.set({ icats: [] });
  Store.switchView('team');
});

check('图鉴：加入 / 移出配队', () => {
  Store.setTeam(Calc.emptyTeam(8));
  Team.toggleFromList('拜松');
  assert.equal(Store.getTeam().slots[0].k, '拜松');
  Team.toggleFromList('拜松');
  assert.equal(Store.getTeam().slots[0], null);

  Team.toggleFromList('斩业星熊');
  assert.equal(Store.getTeam().slots[0].p, '斩业星熊');
  Team.toggleFromList('煌');
  assert.equal(Store.getTeam().slots[1].p, '煌');
  Team.toggleFromList('凯尔希');
  assert.equal(Store.getTeam().slots[2], null, '第 3 名自选被拦截');
});
check('一图流：快照带上图标带需要的「可激活」计数', () => {
  Store.setTeam(Calc.emptyTeam(8));
  Team.toggleFromList('拜松');
  Team.toggleFromList('矩');
  const m = Team.posterModel(Store.getTeam());
  assert.equal(m.pieces.length, 2);
  assert.ok(m.pieces[0].avatar, '干员要有头像路径');
  const yan = m.pending.filter((c) => c.name === '炎')[0];
  assert.ok(yan, '炎应出现在可激活列表');
  assert.equal(yan.count, 2);
  assert.equal(yan.threshold, 3);
});

check('一图流：已激活与可激活盟约的图标都会预加载', () => {
  // 回归：曾经只收集了已激活盟约的图标，可激活那一排全退化成「色块 + 首字」
  Store.setTeam(Calc.emptyTeam(8));
  ['拜松', '矩', '风絮', '乌有'].forEach((n) => Team.toggleFromList(n));
  const m = Team.posterModel(Store.getTeam());
  assert.ok(m.covenants.length > 0, '应有已激活盟约');
  assert.ok(m.pending.length > 0, '应有可激活盟约');
  const urls = win.Poster._collectImages(m);
  for (const c of m.covenants) {
    assert.ok(urls.indexOf(c.icon) >= 0, '已激活盟约图标没进预加载：' + c.name);
  }
  for (const c of m.pending) {
    if (c.icon) assert.ok(urls.indexOf(c.icon) >= 0, '可激活盟约图标没进预加载：' + c.name);
  }
});

check('一图流：面板 HTML 有预览位和三个按钮', () => {
  const html = win.Poster.sheetHtml();
  assert.match(html, /poster-preview/);
  assert.match(html, /data-poster-download/);
  assert.match(html, /data-poster-copy-code/);
  assert.match(html, /data-poster-copy-text/);
});

check('一图流：二维码里放的是本队分享链接，能被解析回来', () => {
  Store.setTeam(Calc.emptyTeam(8));
  Team.toggleFromList('拜松');
  const code = win.Code.encode(Store.getTeam(), win.GSPA_DATA);
  const url = win.Poster._shareUrl(code);
  assert.ok(url.indexOf('#/team?c=' + code) > 0, '链接应带 ?c=');
  const back = win.Code.decode(url, win.GSPA_DATA);
  assert.ok(back && back.team, '链接里的码应能解码');
  assert.equal(back.team.slots[0].k, '拜松');
});

let failed = 0;
for (const [status, msg] of results) {
  if (status !== 'ok') failed++;
  console.log(`${status === 'ok' ? 'ok  ' : 'FAIL'} ${msg}`);
}
console.log(`\n${results.length - failed} / ${results.length} 通过`);

if (process.env.DUMP) {
  console.log('\n--- cards.innerHTML（截断 4000 字）---\n');
  console.log(cards.innerHTML.slice(0, 4000));
}

process.exit(failed ? 1 : 0);
