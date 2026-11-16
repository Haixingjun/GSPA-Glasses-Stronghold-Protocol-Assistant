/* ==========================================================================
   enemies.js — 敌人图鉴 / 悬赏 / 地图页
   数据：window.GSPA_ENEMIES（tools/build_enemy_data.py 生成）
         window.GSPA_BOUNTIES（tools/build_bounty_data.py 生成）
   无框架、无网络请求；189 个敌人 + 114 条悬赏（109 名敌人）全量线性过滤。
   ========================================================================== */
(function (global) {
  'use strict';

  var DATA = global.GSPA_ENEMIES;
  if (!DATA) {
    document.getElementById('cards').innerHTML = '<div class="empty"><b>数据未加载</b><p>请先运行 python tools/build_enemy_data.py 生成 web/data/enemies.js。</p></div>';
    return;
  }

  var ENEMIES = DATA.enemies;
  var CONFIGS = DATA.configs;
  var TAGS = DATA.tags;
  var MAPS = DATA.maps.maps;
  var TYPE_NAMES = DATA.typeNames;
  var DIFF = DATA.difficulty || { meta: { modes: [] } };
  var DIFF_MODES = (DIFF.meta && DIFF.meta.modes) || [];
  var ROLE_LABEL = { boss: '首领', special: '特殊敌人', normal: '普通随从', elite: '精英随从' };
  var ROLE_ORDER = ['boss', 'special', 'normal', 'elite'];
  var BOUNTY = global.GSPA_BOUNTIES || null;
  var BOUNTIES = BOUNTY ? BOUNTY.enemies : [];
  var BOUNTY_ROUND_NAME = {};
  var BOUNTY_ROUND_SHORT = { one: '下场', two: '两场', every: '每场' };
  if (BOUNTY) {
    BOUNTY.rounds.forEach(function (r) { BOUNTY_ROUND_NAME[r.key] = r.name; });
  }
  var THEME_KEY = 'gs-theme';
  var MAP_MODES = ['入门协议', '极速模拟', '标准模拟', '险境模拟', '绝境模拟', '终极模拟'];
  var MAP_LEVELS = [
    { key: '1-4', label: '规程等级 1–4', from: 1, to: 4 },
    { key: '5-8', label: '规程等级 5–8', from: 5, to: 8 },
    { key: '5-20', label: '规程等级 5–20', from: 5, to: 20 }
  ];

  var byId = {};
  var tagByKey = {};
  var mapById = {};
  var bountyById = {};
  ENEMIES.forEach(function (e) {
    e._refs = [];
    e._hay = [e.name, e.id, e.desc, e.prtsName, e.tags.map(function (t) { return TYPE_NAMES[t] || t; }).join(' '), e.roles.map(function (r) { return ROLE_LABEL[r]; }).join(' ')].join(' ').toLowerCase();
    byId[e.id] = e;
  });
  BOUNTIES.forEach(function (e) {
    e._hay = [
      e.name, e.prtsName, e.desc,
      e.kindNames.join(' '), e.tags.join(' '), e.tiers.join(' '),
      '资金 ' + e.prices.join(' '), e.roundNames.join(' ')
    ].join(' ').toLowerCase();
    bountyById[e.id] = e;
  });
  TAGS.forEach(function (t) { tagByKey[t.key] = t; });
  MAPS.forEach(function (m) {
    mapById[m.id] = m;
    m._modes = [];
    m._ranges = [];
    m.difficulties.forEach(function (d) {
      var range = String(d).match(/^规程等级\s*(\d+)\s*[–—-]\s*(\d+)$/);
      if (range) m._ranges.push([Number(range[1]), Number(range[2])]);
      else m._modes.push(d);
    });
  });
  CONFIGS.forEach(function (c) {
    addRef(c.special, c, 'special');
    c.normal.forEach(function (id) { addRef(id, c, 'normal'); });
    c.elite.forEach(function (id) { addRef(id, c, 'elite'); });
  });
  function addRef(id, config, role) {
    var e = byId[id];
    if (e) e._refs.push({ c: config, role: role });
  }

  var state = {
    view: 'enemy', q: '', tags: [], mode: 'or', roles: [], dual: false, cross: false, sort: 'index',
    mapDiffs: [], diffKey: 'mode:standard', diffRound: 0, scaleOn: true,
    bountyKinds: [], bountyTags: [], bountyPrices: [], bountyRounds: [], bountySort: 'price'
  };
  var els = {};
  var currentEnemy = null;
  var currentMap = null;
  var currentField = 0;
  var currentBounty = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(v) {
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    return isNaN(n) ? esc(v) : n.toLocaleString('zh-CN');
  }
  function tagName(key) { return TYPE_NAMES[key] || key; }
  function roleName(key) { return ROLE_LABEL[key] || key; }
  function baseLevel(e) { return e.levels[0] || { level: 0, hp: null, atk: null, def: null, res: null }; }
  function tagHtml(key, clickable) {
    var tag = clickable ? 'button type="button"' : 'span';
    var attr = clickable ? ' data-tag="' + esc(key) + '"' : '';
    return '<' + tag + ' class="tag tag-' + esc(key) + '"' + attr + '>' + esc(tagName(key)) + '</' + tag.split(' ')[0] + '>';
  }
  function roleHtml(key) {
    return '<span class="role role-' + esc(key) + '">' + esc(roleName(key)) + '</span>';
  }
  function statHtml(label, value) {
    return '<div class="card-stat"><span>' + label + '</span><b>' + fmt(value) + '</b></div>';
  }
  function roundInt(v) { return v == null ? null : Math.round(Number(v)); }
  function fmtMul(v) {
    if (v == null) return '—';
    return Number(v).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }

  /* ---------------- 难度 / 回合 ---------------- */
  function modeByKey(key) {
    var id = String(key || '').replace(/^mode:/, '');
    for (var i = 0; i < DIFF_MODES.length; i++) if (DIFF_MODES[i].id === id) return DIFF_MODES[i];
    return DIFF_MODES[0] || null;
  }
  function modeForLevel(level) {
    for (var i = 0; i < DIFF_MODES.length; i++) {
      var m = DIFF_MODES[i];
      if (level >= m.levelFrom && level <= m.levelTo) return m;
    }
    return DIFF_MODES[0] || null;
  }
  function currentDiff() {
    var key = state.diffKey || 'mode:standard';
    if (key.indexOf('level:') === 0) {
      var level = Number(key.slice(6)) || 1;
      var mode = modeForLevel(level);
      return {
        kind: 'level', level: level, mode: mode,
        lastRound: mode ? mode.lastRound : 14,
        hiddenRound: level >= 5 ? 15 : null,
        label: '规程等级 ' + level
      };
    }
    var m = modeByKey(key);
    return {
      kind: 'mode', level: 0, mode: m,
      lastRound: m ? m.lastRound : 14,
      hiddenRound: m ? m.hiddenRound : null,
      label: m ? m.name : '标准模拟'
    };
  }
  function currentScale() {
    if (!state.scaleOn || !state.diffRound) return null;
    var d = currentDiff();
    if (!d.mode) return null;
    var r = Math.max(1, Math.min(15, Number(state.diffRound) || 1));
    var hidden = d.hiddenRound === 15 && r === 15;
    return {
      mode: d.mode, level: d.level, round: r, hidden: hidden,
      hp: d.mode.hp[r - 1], atk: d.mode.atk[r - 1], speed: d.mode.speed[r - 1]
    };
  }
  function bossHpFor(e, s) {
    if (!e.bossHp) return null;
    var table = s.hidden ? (e.bossHp.hiddenByLevel || {}) : (e.bossHp.byLevel || {});
    var v;
    if (s.level) {
      v = table[String(s.level)];
      if (v == null && s.hidden) v = (e.bossHp.byLevel || {})[String(s.level)];
    } else {
      v = (s.hidden ? (e.bossHp.hiddenByMode || {}) : (e.bossHp.byMode || {}))[s.mode.name];
      if (v == null && s.hidden) v = (e.bossHp.byMode || {})[s.mode.name];
    }
    return v == null ? null : v;
  }
  function actualStats(e) {
    var base = baseLevel(e);
    var s = currentScale();
    if (!s) return { hp: base.hp, atk: base.atk, def: base.def, res: base.res, scaled: false };
    var hiddenAvailable = !!(e.boss && s.hidden && (
      s.level ? (e.bossHp.hiddenByLevel || {})[String(s.level)] != null
        : (e.bossHp.hiddenByMode || {})[s.mode.name] != null
    ));
    var hiddenBase = hiddenAvailable && e.levels.length > 1 ? e.levels[1] : base;
    var hp = e.boss ? bossHpFor(e, s) : roundInt(base.hp == null ? null : Number(base.hp) * s.hp);
    var atk = roundInt(hiddenBase.atk == null ? null : Number(hiddenBase.atk) * s.atk);
    return {
      hp: hp, atk: atk, def: hiddenBase.def, res: hiddenBase.res,
      scaled: true, hidden: hiddenAvailable, hpMul: s.hp, atkMul: s.atk, speed: s.speed
    };
  }
  function scaleText(s) {
    if (!s) return '';
    return '生命 ×' + fmtMul(s.hp) + ' · 攻击 ×' + fmtMul(s.atk) + (Number(s.speed) !== 1 ? ' · 移速 ×' + fmtMul(s.speed) : '');
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    els = {
      q: $('q'), qclear: $('qclear'), tagChips: $('tagChips'), roleChips: $('roleChips'),
      tagMode: $('tagMode'), dualOnly: $('dualOnly'), crossOnly: $('crossOnly'), reset: $('resetFilters'),
      filtersClear: $('filtersClear'),
      count: $('count'), activeFilters: $('activeFilters'), sort: $('sort'), cards: $('cards'),
      empty: $('empty'), emptyText: $('emptyText'), emptyReset: $('emptyReset'),
      viewEnemy: $('viewEnemy'), viewMap: $('viewMap'), viewBounty: $('viewBounty'),
      tabEnemy: $('tabEnemy'), tabMap: $('tabMap'), tabBounty: $('tabBounty'),
      mapCount: $('mapCount'), mapCards: $('mapCards'), mapEmpty: $('mapEmpty'), mapClear: $('mapClear'),
      mapModeChips: $('mapModeChips'), mapLevelChips: $('mapLevelChips'), mapDiffClear: $('mapDiffClear'),
      heroStats: $('heroStats'),
      diffMode: $('diffMode'), diffRound: $('diffRound'), scaleOn: $('scaleOn'), scaleNote: $('scaleNote'),
      roundCap: $('roundCap'),
      enemyDialog: $('enemyDialog'), mapDialog: $('mapDialog'), bountyDialog: $('bountyDialog'),
      bountyNoteCount: $('bountyNoteCount'), bountyCount: $('bountyCount'), bountyCards: $('bountyCards'),
      bountyEmpty: $('bountyEmpty'), bountyEmptyText: $('bountyEmptyText'), bountyEmptyReset: $('bountyEmptyReset'),
      bountyKindChips: $('bountyKindChips'), bountyTagChips: $('bountyTagChips'),
      bountyPriceChips: $('bountyPriceChips'), bountyRoundChips: $('bountyRoundChips'),
      bountyFiltersClear: $('bountyFiltersClear'), bountyReset: $('bountyReset'),
      bountyActiveFilters: $('bountyActiveFilters'), bountySort: $('bountySort')
    };

    initTheme();
    buildHero();
    buildTagChips();
    buildRoleChips();
    buildDiffControls();
    buildMapDiffChips();
    buildBountyFilters();
    bindEvents();
    applyHash();
    render();
    renderMaps();
    document.body.setAttribute('data-ready', '1');
  }

  function initTheme() {
    var theme = 'dark';
    try {
      var saved = global.localStorage && global.localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') theme = saved;
    } catch (e) { /* 隐私模式 */ }
    applyTheme(theme);
  }
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#eef3f8' : '#0b0f14');
  }
  function toggleTheme() {
    var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    applyTheme(next);
    try { if (global.localStorage) global.localStorage.setItem(THEME_KEY, next); } catch (e) { /* 忽略 */ }
  }

  function buildHero() {
    var counts = DATA.meta.counts;
    var items = [
      [counts.enemies, '个敌人（含领袖）'],
      [counts.bosses || 0, '名领袖'],
      [BOUNTY ? BOUNTY.meta.counts.effects : 0, '条悬赏'],
      [counts.tags, '类词条'],
      [counts.maps, '张战场地图']
    ];
    els.heroStats.innerHTML = items.map(function (it) {
      return '<div class="hero-stat"><b>' + it[0] + '</b><span>' + it[1] + '</span></div>';
    }).join('');
    if (els.bountyNoteCount && BOUNTY) {
      els.bountyNoteCount.textContent = BOUNTY.meta.counts.effects + ' 条悬赏 / ' + BOUNTY.meta.counts.enemies + ' 名敌人';
    }
  }

  function buildDiffControls() {
    if (!els.diffMode) return;
    var modeOpts = DIFF_MODES.map(function (m) {
      return '<option value="mode:' + esc(m.id) + '">' + esc(m.name) + '（规程 ' + m.levelFrom + '–' + m.levelTo + '）</option>';
    }).join('');
    var levelOpts = '';
    for (var n = 1; n <= 20; n++) levelOpts += '<option value="level:' + n + '">规程等级 ' + n + '</option>';
    els.diffMode.innerHTML = '<optgroup label="难度模式">' + modeOpts + '</optgroup>' +
      '<optgroup label="单人规程等级">' + levelOpts + '</optgroup>';
    els.diffMode.value = state.diffKey;
    rebuildRoundOptions();
    syncScaleControls();
  }

  function rebuildRoundOptions() {
    if (!els.diffRound) return;
    var d = currentDiff();
    var max = d.hiddenRound === 15 ? 15 : (d.lastRound || 14);
    var html = '<option value="0">基础值（不计算）</option>';
    for (var r = 1; r <= max; r++) {
      html += '<option value="' + r + '">回合 ' + r + (d.hiddenRound === 15 && r === 15 ? '（隐秘核心）' : '') + '</option>';
    }
    els.diffRound.innerHTML = html;
    if (Number(state.diffRound) > max) state.diffRound = 0;
    els.diffRound.value = String(state.diffRound || 0);
    if (els.roundCap) {
      var cap = d.hiddenRound === 15
        ? '共 ' + (d.lastRound || 14) + ' 回合 + 隐秘核心 15'
        : '共 ' + max + ' 回合';
      els.roundCap.textContent = cap;
      els.diffRound.title = cap;
    }
  }

  function syncScaleControls() {
    if (!els.scaleOn) return;
    els.scaleOn.checked = !!state.scaleOn;
    var d = currentDiff();
    var s = currentScale();
    if (els.scaleNote) {
      if (!state.scaleOn) els.scaleNote.textContent = '已关闭实际值换算，卡片与详情显示数据库基础值。';
      else if (!s) els.scaleNote.textContent = '当前显示基础值；选择回合后自动换算。' + d.label + (d.kind === 'level' && d.mode ? ' 归入' + d.mode.name + '。' : '');
      else els.scaleNote.textContent = d.label + ' · 回合 ' + s.round + '：普通敌人 ' + scaleText(s) + '；领袖生命取 PRTS 领袖表。';
    }
  }

  function buildTagChips() {
    els.tagChips.innerHTML = TAGS.map(function (t) {
      return '<button type="button" class="chip" data-tag="' + esc(t.key) + '" aria-pressed="false">' +
        '<span class="tag-dot tag-' + esc(t.key) + '" style="width:7px;height:7px;border-radius:50%;background:currentColor"></span>' +
        esc(t.name) + '<span class="n">' + t.count + '</span></button>';
    }).join('');
    els.tagChips.querySelectorAll('[data-tag]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-tag');
        state.tags = toggleIn(state.tags, key);
        syncFilterButtons();
        render();
      });
    });
  }

  function buildRoleChips() {
    var counts = { boss: 0, special: 0, normal: 0, elite: 0 };
    ENEMIES.forEach(function (e) { e.roles.forEach(function (r) { if (counts[r] != null) counts[r] += 1; }); });
    els.roleChips.innerHTML = ROLE_ORDER.map(function (key) {
      return '<button type="button" class="chip" data-role="' + key + '" aria-pressed="false">' +
        roleName(key) + '<span class="n">' + counts[key] + '</span></button>';
    }).join('');
    els.roleChips.querySelectorAll('[data-role]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.roles = toggleIn(state.roles, btn.getAttribute('data-role'));
        syncFilterButtons();
        render();
      });
    });
  }

  function toggleIn(arr, value) {
    var out = arr.filter(function (v) { return v !== value; });
    if (out.length === arr.length) out.push(value);
    return out;
  }

  function syncFilterButtons() {
    els.tagChips.querySelectorAll('[data-tag]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', state.tags.indexOf(btn.getAttribute('data-tag')) >= 0 ? 'true' : 'false');
    });
    els.roleChips.querySelectorAll('[data-role]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', state.roles.indexOf(btn.getAttribute('data-role')) >= 0 ? 'true' : 'false');
    });
    els.tagMode.textContent = state.mode === 'and' ? 'AND' : 'OR';
    els.tagMode.setAttribute('data-mode', state.mode);
    els.tagMode.title = state.mode === 'and' ? '当前为「全部满足」；点击切换为 OR' : '当前为「任一满足」；点击切换为 AND';
    els.dualOnly.checked = state.dual;
    els.crossOnly.checked = state.cross;
  }

  /* ---------------- 筛选 / 排序 ---------------- */
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var out = ENEMIES.filter(function (e) {
      if (q && e._hay.indexOf(q) < 0) return false;
      if (state.tags.length) {
        var hits = state.tags.filter(function (t) { return e.tags.indexOf(t) >= 0; });
        if (state.mode === 'and' ? hits.length !== state.tags.length : hits.length === 0) return false;
      }
      if (state.roles.length && !state.roles.some(function (r) { return e.roles.indexOf(r) >= 0; })) return false;
      if (state.dual && e.levels.length < 2) return false;
      if (state.cross && e.tags.length < 2) return false;
      return true;
    });
    return sortList(out);
  }

  function sortList(list) {
    var out = list.slice();
    var key = state.sort;
    if (key === 'name') {
      out.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-Hans-CN'); });
    } else if (key === 'hp' || key === 'atk' || key === 'def' || key === 'res') {
      out.sort(function (a, b) {
        var av = actualStats(a)[key], bv = actualStats(b)[key];
        return (bv == null ? -1 : bv) - (av == null ? -1 : av);
      });
    } else if (key === 'related') {
      out.sort(function (a, b) { return b._refs.length - a._refs.length; });
    }
    return out;
  }

  function render() {
    var list = filtered();
    els.count.innerHTML = '显示 <b>' + list.length + '</b> / ' + ENEMIES.length + ' 个敌人';
    renderActiveFilters();
    if (!list.length) {
      els.cards.innerHTML = '';
      els.empty.hidden = false;
      els.emptyText.textContent = emptyMessage();
      return;
    }
    els.empty.hidden = true;
    var html = list.map(cardHtml).join('');
    els.cards.innerHTML = html;
  }

  function cardHtml(e) {
    var stats = actualStats(e);
    var dual = e.levels.length > 1 ? '<span class="lv">双等级</span>' : '';
    var scaled = stats.scaled ? '<span class="lv scaled">实际值</span>' : '';
    return '<button type="button" class="card" data-id="' + esc(e.id) + '" aria-label="查看 ' + esc(e.name) + ' 详情">' +
      '<span class="card-top">' +
        '<img class="card-avatar" src="' + esc(e.img) + '" alt="" loading="lazy" decoding="async">' +
        '<span class="card-main">' +
          '<span class="card-name">' + esc(e.name) + dual + scaled + '</span>' +
          '<code class="card-id">' + esc(e.id) + '</code>' +
          '<span class="badges">' + e.tags.map(function (t) { return tagHtml(t, false); }).join('') +
            e.roles.map(roleHtml).join('') + '</span>' +
        '</span>' +
      '</span>' +
      '<span class="card-desc">' + esc(e.desc) + '</span>' +
      '<span class="card-stats">' + statHtml('生命', stats.hp) + statHtml('攻击', stats.atk) + statHtml('防御', stats.def) + statHtml('法抗', stats.res) + '</span>' +
    '</button>';
  }

  function emptyMessage() {
    if (state.tags.length > 1 && state.mode === 'and') {
      return '当前为 AND：需同时具备所选词条。跨词条敌人仅 7 个，切换为 OR 可按任一条件筛选。';
    }
    if (state.q.trim()) return '未找到「' + state.q.trim() + '」。可尝试更短的关键词，或清空词条。';
    return '可减少筛选条件，或重置。';
  }

  function renderActiveFilters() {
    var html = '';
    state.tags.forEach(function (t) {
      html += '<span class="active-filter">词条·' + esc(tagName(t)) + '<button type="button" data-remove-tag="' + esc(t) + '" aria-label="移除词条">×</button></span>';
    });
    state.roles.forEach(function (r) {
      html += '<span class="active-filter">身份·' + esc(roleName(r)) + '<button type="button" data-remove-role="' + esc(r) + '" aria-label="移除身份">×</button></span>';
    });
    if (state.dual) html += '<span class="active-filter">双等级<button type="button" data-remove-dual aria-label="移除双等级">×</button></span>';
    if (state.cross) html += '<span class="active-filter">跨词条<button type="button" data-remove-cross aria-label="移除跨词条">×</button></span>';
    els.activeFilters.innerHTML = html;
  }

  /* ---------------- 详情 ---------------- */
  function openEnemy(id) {
    var e = byId[id];
    if (!e) return;
    currentEnemy = e;
    $('enemyImg').src = e.imgLarge;
    $('enemyImg').alt = e.name;
    $('enemyTitle').textContent = e.name;
    $('enemyId').textContent = e.id;
    $('enemyTags').innerHTML = e.tags.map(function (t) { return tagHtml(t, true); }).join('');
    $('enemyRoles').innerHTML = e.roles.map(roleHtml).join('');
    $('enemyDesc').textContent = e.desc || '（暂无描述）';

    $('enemyLevels').innerHTML = e.levels.map(function (lv) {
      var label = lv.hidden ? '隐秘核心' : (lv.level === 0 ? '0（基础）' : esc(lv.level));
      return '<tr><td>' + label + '</td><td>' + fmt(lv.hp) + '</td><td>' + fmt(lv.atk) + '</td><td>' + fmt(lv.def) + '</td><td>' + fmt(lv.res) + '</td></tr>';
    }).join('');

    renderActual(e);
    renderBossHp(e);

    var counts = { boss: 0, special: 0, normal: 0, elite: 0 };
    e._refs.forEach(function (r) { counts[r.role] += 1; });
    if (e.boss) counts.boss = 1;
    $('enemyMeta').innerHTML =
      '<dt>等级条目</dt><dd>' + e.levels.length + ' 条' + (e.levels.length > 1 ? '（基础 / 隐秘核心）' : '（基础）') + '</dd>' +
      (e.boss ? '<dt>定位</dt><dd>领袖（生命值按 PRTS 领袖表）</dd>' : '') +
      '<dt>关联配置</dt><dd>' + e._refs.length + ' 条</dd>' +
      '<dt>词条</dt><dd>' + (e.tags.length ? e.tags.map(function (t) { return esc(tagName(t)); }).join('、') : '—') + '</dd>';

    $('enemyRoleText').innerHTML = ROLE_ORDER.filter(function (r) { return counts[r]; }).map(function (r) {
      return '<span style="margin-right:10px">' + esc(roleName(r)) + ' <b style="color:var(--text)">× ' + counts[r] + '</b></span>';
    }).join('') || '—';

    $('enemyConfigs').innerHTML = e._refs.slice().sort(function (a, b) { return a.c.i - b.c.i; }).map(function (ref) {
      var c = ref.c;
      var sp = byId[c.special];
      var spName = sp ? sp.name : c.special;
      var minions = '普通 ' + c.normal.map(minionName).join('、') + ' · 精英 ' + c.elite.map(minionName).join('、');
      var row2 = ref.role === 'special' ? ('随从：' + esc(minions)) : ('跟随：' + esc(spName));
      return '<li class="config-item">' +
        '<div class="row1">' + roleHtml(ref.role) +
          (ref.role === 'special' ? esc(spName) : '<button type="button" class="link" data-open="' + esc(c.special) + '">' + esc(spName) + '</button>') +
          '<span class="mini-tag">' + esc(c.tag) + '</span><span class="mini-tag">' + esc(c.half) + '</span><span class="mini-tag">权重 ' + c.weight + '</span>' +
          (c.training ? '<span class="mini-tag" style="color:var(--amber)">训练表</span>' : '') +
        '</div><div class="row2">' + row2 + '</div></li>';
    }).join('') || '<li class="config-item">暂无关联的特殊敌人配置。</li>';

    var prts = 'https://prts.wiki/w/' + encodeURIComponent(e.prtsName || e.name);
    $('enemyPrts').href = prts;
    $('enemyPrts').textContent = '在 PRTS 查看「' + (e.prtsName || e.name) + '」完整页面 ↗';

    showDialog(els.enemyDialog);
    setHash('#/enemy/' + encodeURIComponent(e.id));
  }

  function renderActual(e) {
    var box = $('enemyActual');
    if (!box) return;
    var s = currentScale();
    var stats = actualStats(e);
    var d = currentDiff();
    if (!stats.scaled) {
      box.innerHTML = '<h4>实际数值</h4><div class="actual-line">当前显示基础值。选择难度与回合后，将自动换算' +
        (e.boss ? '领袖生命（取 PRTS 领袖表）与攻击力' : '生命、攻击与移动速度') + '。</div>';
      return;
    }
    var hiddenNote = stats.hidden ? ' · 隐秘核心' : '';
    var line = e.boss
      ? '领袖生命直接取 PRTS 领袖表（不乘普通敌人倍率）' + (stats.hidden ? '，当前为隐秘核心数值' : '') + '；攻击力按回合 ×' + fmtMul(s.atk) + ' 缩放，防御 / 法抗不缩放。'
      : '普通敌人：' + scaleText(s) + '；防御 / 法抗不随难度与回合变化。';
    box.innerHTML = '<h4>实际数值 · ' + esc(d.label) + ' · 回合 ' + s.round + hiddenNote + '</h4>' +
      '<div class="actual-grid">' +
        '<div><b>' + fmt(stats.hp) + '</b><span>生命</span></div>' +
        '<div><b>' + fmt(stats.atk) + '</b><span>攻击</span></div>' +
        '<div><b>' + fmt(stats.def) + '</b><span>防御</span></div>' +
        '<div><b>' + fmt(stats.res) + '</b><span>法抗</span></div>' +
      '</div><div class="actual-line">' + esc(line) + '</div>';
  }

  function renderBossHp(e) {
    var box = $('enemyBossHp');
    if (!box) return;
    if (!e.boss) { box.innerHTML = ''; return; }
    var d = currentDiff();
    var modeRows = DIFF_MODES.map(function (m) {
      var hit = d.kind === 'mode' && d.mode && d.mode.id === m.id;
      var hp = e.bossHp.byMode[m.name];
      var hidden = e.bossHp.hiddenByMode[m.name];
      return '<tr' + (hit ? ' class="hit"' : '') + '><td>' + esc(m.name) + '</td><td>' + fmt(hp) + '</td><td>' + fmt(hidden) + '</td></tr>';
    }).join('');
    var levelRows = '';
    for (var n = 1; n <= 20; n++) {
      var hitLevel = d.kind === 'level' && d.level === n;
      levelRows += '<tr' + (hitLevel ? ' class="hit"' : '') + '><td>规程等级 ' + n + '</td><td>' + fmt(e.bossHp.byLevel[String(n)]) + '</td><td>' + fmt(e.bossHp.hiddenByLevel[String(n)]) + '</td></tr>';
    }
    box.innerHTML = '<h4>领袖生命值（PRTS 领袖表）</h4>' +
      '<table><thead><tr><th>难度模式</th><th>生命</th><th>隐秘核心</th></tr></thead><tbody>' + modeRows + '</tbody></table>' +
      '<details><summary>展开规程等级 1–20 生命值</summary>' +
      '<table><thead><tr><th>规程等级</th><th>生命</th><th>隐秘核心</th></tr></thead><tbody>' + levelRows + '</tbody></table></details>' +
      '<div class="actual-line">标准 / 险境 / 绝境 / 终极模式的生命值为固定档位；规程等级 1–20 为逐级数值。险境以上与规程等级 5 起另有隐秘核心生命值。</div>';
  }

  function minionName(id) {
    var e = byId[id];
    return e ? e.name : id;
  }

  function showDialog(dialog) {
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', 'open');
    }
    var scroll = dialog.querySelector('.modal-scroll');
    if (scroll) scroll.scrollTop = 0;
  }

  function closeDialogs() {
    [els.enemyDialog, els.mapDialog, els.bountyDialog].forEach(function (dialog) {
      if (!dialog) return;
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      else dialog.removeAttribute('open');
    });
    currentEnemy = null;
    currentMap = null;
    currentBounty = null;
    setHash('');
  }

  /* ---------------- 地图 ---------------- */
  function mapMatchesDiff(m, tag) {
    if (tag.indexOf('M:') === 0) return m._modes.indexOf(tag.slice(2)) >= 0;
    if (tag.indexOf('L:') === 0) {
      var parts = tag.slice(2).split('-');
      var from = Number(parts[0]);
      var to = Number(parts[1]);
      return m._ranges.some(function (r) { return r[0] <= from && to <= r[1]; });
    }
    return false;
  }

  function buildMapDiffChips() {
    renderDiffChips(els.mapModeChips, MAP_MODES.map(function (name) {
      return { tag: 'M:' + name, label: name };
    }));
    renderDiffChips(els.mapLevelChips, MAP_LEVELS.map(function (level) {
      return { tag: 'L:' + level.key, label: level.label };
    }));
    syncMapDiffChips();
  }

  function renderDiffChips(container, items) {
    container.innerHTML = items.map(function (item) {
      var count = MAPS.filter(function (m) { return mapMatchesDiff(m, item.tag); }).length;
      return '<button type="button" class="chip" data-diff="' + esc(item.tag) + '" aria-pressed="false">' +
        esc(item.label) + '<span class="n">' + count + '</span></button>';
    }).join('');
    var buttons = container.querySelectorAll('[data-diff]');
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.addEventListener('click', function () {
        state.mapDiffs = toggleIn(state.mapDiffs, btn.getAttribute('data-diff'));
        syncMapDiffChips();
        renderMaps();
      });
    });
  }

  function syncMapDiffChips() {
    [els.mapModeChips, els.mapLevelChips].forEach(function (container) {
      var buttons = container.querySelectorAll('[data-diff]');
      Array.prototype.forEach.call(buttons, function (btn) {
        btn.setAttribute('aria-pressed', state.mapDiffs.indexOf(btn.getAttribute('data-diff')) >= 0 ? 'true' : 'false');
      });
    });
    if (els.mapDiffClear) {
      els.mapDiffClear.disabled = state.mapDiffs.length === 0;
      els.mapDiffClear.style.opacity = state.mapDiffs.length ? '1' : '.45';
    }
  }

  function renderMaps() {
    var q = state.q.trim().toLowerCase();
    var list = MAPS.filter(function (m) {
      if (state.mapDiffs.length && !state.mapDiffs.some(function (tag) { return mapMatchesDiff(m, tag); })) return false;
      if (!q) return true;
      var hay = [m.label, m.note, m.difficulties.join(' '), m.terrain.map(function (t) { return t.name + ' ' + t.desc; }).join(' '), m.devices.map(function (d) { return d.name + ' ' + d.desc; }).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    els.mapCount.innerHTML = '显示 <b>' + list.length + '</b> / ' + MAPS.length + ' 张地图' +
      (state.mapDiffs.length ? ' · 已选 ' + state.mapDiffs.length + ' 个难度' : '');
    els.mapEmpty.hidden = list.length > 0;
    els.mapCards.innerHTML = list.map(mapCardHtml).join('');
  }

  function mapCardHtml(m) {
    var chips = m.terrain.map(function (t) { return '<span class="map-chip terrain">' + esc(t.name) + '</span>'; }).join('') +
      m.devices.map(function (d) { return '<span class="map-chip device">' + esc(d.name) + '</span>'; }).join('');
    if (!chips) chips = '<span class="map-chip">无特殊地形 / 装置</span>';
    return '<button type="button" class="map-card" data-map="' + esc(m.id) + '">' +
      '<div class="map-thumb"><img src="' + esc(m.fields[0]) + '" alt="" loading="lazy" decoding="async">' +
        '<span class="map-label">' + esc(m.label) + '</span>' + (m.fixed ? '<span class="map-fixed">固定图</span>' : '') + '</div>' +
      '<div class="map-body"><h3 class="map-title">战场 ' + esc(m.label) + '</h3>' +
        '<div class="map-diff">' + esc(m.difficulties.slice(0, 3).join(' · ')) + (m.difficulties.length > 3 ? ' …' : '') + '</div>' +
        '<div class="map-chips">' + chips + '</div></div></button>';
  }

  function openMap(id) {
    var m = mapById[id];
    if (!m) return;
    currentMap = m;
    currentField = 0;
    $('mapTitle').textContent = '战场 ' + m.label;
    $('mapSub').textContent = m.fixed ? '固定地图' : '随机地图';
    $('fieldTabs').innerHTML = [1, 2, 3].map(function (n, i) {
      return '<button type="button" data-field="' + i + '" aria-pressed="' + (i === 0 ? 'true' : 'false') + '">场地 ' + n + '</button>';
    }).join('');
    renderMapBody();
    showDialog(els.mapDialog);
    setHash('#/map/' + encodeURIComponent(m.id));
  }

  function renderMapBody() {
    var m = currentMap;
    if (!m) return;
    $('fieldTabs').querySelectorAll('[data-field]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', Number(btn.getAttribute('data-field')) === currentField ? 'true' : 'false');
    });
    $('mapImage').src = m.fields[currentField];
    $('mapImage').alt = '战场 ' + m.label + ' 场地 ' + (currentField + 1);

    var html = '';
    html += '<div class="info-block"><h3>适用难度</h3><div class="diff-list">' +
      m.difficulties.map(function (d) { return '<span class="diff">' + esc(d) + '</span>'; }).join('') + '</div></div>';
    if (m.terrain.length) {
      html += '<div class="info-block"><h3>特殊地形</h3>' + m.terrain.map(function (t) {
        return '<div class="info-card"><b>' + esc(t.name) + '</b>：' + esc(t.desc) + '</div>';
      }).join('') + '</div>';
    }
    if (m.devices.length) {
      html += '<div class="info-block"><h3>地图装置</h3>' + m.devices.map(function (d) {
        return '<div class="info-card"><b>' + esc(d.name) + '</b>：' + esc(d.desc) + '</div>';
      }).join('') + '</div>';
    }
    if (m.note) html += '<div class="info-card"><b>备注</b>：' + esc(m.note) + '</div>';
    html += '<p class="count" style="margin-top:10px"><a href="sandbox.html?map=' + esc(m.id) + '-' + (currentField + 1) +
      '">在沙盘中打开这张场地</a>（按解包网格叠层摆位）</p>';

    var jump = m.terrain.filter(function (t) { return t.tag; })[0];
    if (jump) {
      html += '<button type="button" class="link-btn" data-jump-tag="' + esc(jump.tag) + '">查看【' + esc(tagName(jump.tag)) + '】敌人</button>' +
        '<p class="count" style="margin-top:6px">同名机制联动，不代表该地图只会出这类敌人。</p>';
    }
    html += '<p class="map-warn"><b>说明：</b>地图与敌方势力随机搭配，当前数据中没有「地图 → 敌人」的固定对应关系，不能据此判断某地图必定出现某敌人。</p>';
    $('mapDetail').innerHTML = html;
  }

  /* ---------------- 悬赏 ---------------- */
  function buildBountyFilters() {
    if (!BOUNTY || !els.bountyKindChips) return;
    renderBountyChipGroup(els.bountyKindChips, 'data-bkind', BOUNTY.kinds.map(function (k) {
      return { key: k.key, label: k.name, count: k.count };
    }), 'bountyKinds', false);
    renderBountyChipGroup(els.bountyTagChips, 'data-btag', BOUNTY.tags.map(function (t) {
      return { key: t.key, label: t.name, count: t.count };
    }), 'bountyTags', false);
    renderBountyChipGroup(els.bountyPriceChips, 'data-bprice', BOUNTY.prices.map(function (p) {
      return { key: p.value, label: p.value + ' 资金', count: p.count };
    }), 'bountyPrices', true);
    renderBountyChipGroup(els.bountyRoundChips, 'data-bround', BOUNTY.rounds.map(function (r) {
      return { key: r.key, label: r.name, count: r.count };
    }), 'bountyRounds', false);
    syncBountyChips();
  }

  function renderBountyChipGroup(container, attr, items, stateKey, asNumber) {
    container.innerHTML = items.map(function (item) {
      return '<button type="button" class="chip" ' + attr + '="' + esc(item.key) + '" aria-pressed="false">' +
        esc(item.label) + '<span class="n">' + item.count + '</span></button>';
    }).join('');
    Array.prototype.forEach.call(container.querySelectorAll('[' + attr + ']'), function (btn) {
      btn.addEventListener('click', function () {
        var value = btn.getAttribute(attr);
        if (asNumber) value = Number(value);
        state[stateKey] = toggleIn(state[stateKey], value);
        syncBountyChips();
        renderBounties();
      });
    });
  }

  function syncBountyChips() {
    if (!BOUNTY) return;
    [
      [els.bountyKindChips, 'data-bkind', state.bountyKinds],
      [els.bountyTagChips, 'data-btag', state.bountyTags],
      [els.bountyPriceChips, 'data-bprice', state.bountyPrices.map(String)],
      [els.bountyRoundChips, 'data-bround', state.bountyRounds]
    ].forEach(function (pair) {
      Array.prototype.forEach.call(pair[0].querySelectorAll('[' + pair[1] + ']'), function (btn) {
        btn.setAttribute('aria-pressed', pair[2].indexOf(btn.getAttribute(pair[1])) >= 0 ? 'true' : 'false');
      });
    });
    if (els.bountySort) els.bountySort.value = state.bountySort;
  }

  function roundShort(rounds) {
    return rounds.map(function (r) { return BOUNTY_ROUND_SHORT[r] || BOUNTY_ROUND_NAME[r] || r; }).join(' / ');
  }

  function priceText(e) {
    return e.priceMin === e.priceMax ? String(e.priceMin) : e.priceMin + '–' + e.priceMax;
  }

  function bountyFiltered() {
    if (!BOUNTY) return [];
    var q = state.q.trim().toLowerCase();
    var list = BOUNTIES.filter(function (e) {
      if (q && e._hay.indexOf(q) < 0) return false;
      if (state.bountyKinds.length && !state.bountyKinds.some(function (k) { return e.kinds.indexOf(k) >= 0; })) return false;
      if (state.bountyTags.length && !state.bountyTags.some(function (k) { return e.tagKeys.indexOf(k) >= 0; })) return false;
      if (state.bountyPrices.length && !state.bountyPrices.some(function (p) { return e.prices.indexOf(p) >= 0; })) return false;
      if (state.bountyRounds.length && !state.bountyRounds.some(function (r) { return e.rounds.indexOf(r) >= 0; })) return false;
      return true;
    });
    return sortBounties(list);
  }

  function sortBounties(list) {
    var out = list.slice();
    var key = state.bountySort;
    if (key === 'name') {
      out.sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-Hans-CN'); });
    } else if (key === 'order') {
      out.sort(function (a, b) { return a.order - b.order; });
    } else if (key === 'variants') {
      out.sort(function (a, b) { return b.variantCount - a.variantCount || b.priceMax - a.priceMax || a.order - b.order; });
    } else {
      out.sort(function (a, b) { return b.priceMax - a.priceMax || b.priceMin - a.priceMin || a.order - b.order; });
    }
    return out;
  }

  function renderBounties() {
    if (!BOUNTY) {
      if (els.bountyCount) els.bountyCount.innerHTML = '悬赏数据未加载';
      if (els.bountyEmpty) {
        els.bountyEmpty.hidden = false;
        els.bountyEmptyText.textContent = '请先运行 python tools/build_bounty_data.py 生成 web/data/bounties.js。';
      }
      if (els.bountyCards) els.bountyCards.innerHTML = '';
      return;
    }
    var list = bountyFiltered();
    els.bountyCount.innerHTML = '显示 <b>' + list.length + '</b> / ' + BOUNTIES.length + ' 名悬赏敌人 · ' +
      BOUNTY.meta.counts.effects + ' 条悬赏';
    renderBountyActiveFilters();
    if (!list.length) {
      els.bountyCards.innerHTML = '';
      els.bountyEmpty.hidden = false;
      els.bountyEmptyText.textContent = state.q.trim()
        ? '未找到「' + state.q.trim() + '」。可尝试更短的关键词，或清空筛选。'
        : '可减少筛选条件，或重置。';
      return;
    }
    els.bountyEmpty.hidden = true;
    els.bountyCards.innerHTML = list.map(bountyCardHtml).join('');
  }

  function bountyCardHtml(e) {
    var price = priceText(e);
    var seal = e.img
      ? '<img class="card-avatar" src="' + esc(e.img) + '" alt="" loading="lazy" decoding="async">'
      : '<span class="card-avatar bounty-seal" data-price="' + e.priceMax + '" aria-hidden="true"><b>' +
        esc(e.sigil) + '</b><i>悬赏</i></span>';
    var kinds = e.kinds.indexOf('multi') >= 0 ? '<span class="role role-multi">多轮悬赏</span>' : '';
    var tags = e.tags.map(function (name, i) {
      return '<span class="tag tag-' + esc(e.tagKeys[i]) + '">' + esc(name) + '</span>';
    }).join('');
    var variantBadge = e.variantCount > 1 ? '<span class="lv">' + e.variantCount + ' 种</span>' : '';
    return '<button type="button" class="card bounty-card" data-bounty="' + esc(e.id) + '" data-price="' + e.priceMax +
      '" aria-label="查看悬赏敌人 ' + esc(e.name) + ' 详情">' +
      '<span class="card-top">' + seal +
        '<span class="card-main">' +
          '<span class="card-name">' + esc(e.name) + variantBadge + '</span>' +
          '<code class="card-id">' + esc(e.kindNames.join(' / ')) + ' · 资金 ' + esc(price) + '</code>' +
          '<span class="badges">' + kinds + tags + '</span>' +
        '</span>' +
      '</span>' +
      '<span class="card-desc">' + esc(e.desc) + '</span>' +
      '<span class="bounty-meta">' +
        '<span><b>' + esc(price) + '</b><small>资金</small></span>' +
        '<span><b>' + esc(e.rounds.length > 1 ? e.rounds.length + ' 种' : roundShort(e.rounds)) + '</b><small>场次</small></span>' +
        '<span><b>' + e.variantCount + '</b><small>悬赏档位</small></span>' +
      '</span>' +
    '</button>';
  }

  function renderBountyActiveFilters() {
    if (!els.bountyActiveFilters) return;
    var html = '';
    state.bountyKinds.forEach(function (key) {
      var item = BOUNTY.kinds.filter(function (k) { return k.key === key; })[0];
      html += bountyFilterTag('类型·' + (item ? item.name : key), 'data-rm-bkind', key);
    });
    state.bountyTags.forEach(function (key) {
      var item = BOUNTY.tags.filter(function (t) { return t.key === key; })[0];
      html += bountyFilterTag('词条·' + (item ? item.name : key), 'data-rm-btag', key);
    });
    state.bountyPrices.forEach(function (value) {
      html += bountyFilterTag('资金 ' + value, 'data-rm-bprice', value);
    });
    state.bountyRounds.forEach(function (key) {
      html += bountyFilterTag('持续·' + (BOUNTY_ROUND_SHORT[key] || key), 'data-rm-bround', key);
    });
    els.bountyActiveFilters.innerHTML = html;
  }

  function bountyFilterTag(label, attr, value) {
    return '<span class="active-filter">' + esc(label) +
      '<button type="button" ' + attr + '="' + esc(value) + '" aria-label="移除' + esc(label) + '">×</button></span>';
  }

  function resetBountyFilters() {
    state.bountyKinds = [];
    state.bountyTags = [];
    state.bountyPrices = [];
    state.bountyRounds = [];
    state.q = '';
    els.q.value = '';
    els.qclear.hidden = true;
    syncBountyChips();
    renderBounties();
  }

  function openBounty(id) {
    var e = bountyById[id];
    if (!e) return;
    currentBounty = e;
    $('bountyTitle').textContent = e.name;
    $('bountyId').textContent = e.kindNames.join(' / ') + ' · ' + e.variantCount + ' 个档位';
    $('bountyTags').innerHTML = e.tags.map(function (name, i) {
      return '<span class="tag tag-' + esc(e.tagKeys[i]) + '">' + esc(name) + '</span>';
    }).join('');
    $('bountyKinds').innerHTML = e.kinds.indexOf('multi') >= 0
      ? '<span class="role role-multi">多轮悬赏</span>'
      : '';
    $('bountySummary').innerHTML =
      '<div><b>' + esc(priceText(e)) + '</b><span>资金</span></div>' +
      '<div><b>' + esc(roundShort(e.rounds)) + '</b><span>追加场次</span></div>' +
      '<div><b>' + e.variantCount + '</b><span>悬赏档位</span></div>';
    $('bountyDesc').textContent = e.desc + (e.variantCount > 1
      ? '\n\n同一敌人有多个轮选档位；下表按资金从低到高逐条列出。'
      : '');
    $('bountyVariantCount').textContent = '（' + e.variantCount + ' 条）';
    $('bountyVariants').innerHTML = e.variants.map(function (v) {
      var tag = v.tag ? '<span class="tag tag-' + esc(v.tagKey) + '">' + esc(v.tag) + '</span>' : '';
      var tier = v.tier ? '<span class="mini-tag">' + esc(v.tier) + ' 档</span>' : '';
      return '<div class="bounty-variant">' +
        '<div class="bv-head"><b>' + esc(v.effectName) + '</b>' + tag + tier +
          '<span class="mini-tag price">资金 ' + v.price + '</span>' +
          '<span class="mini-tag">' + esc(BOUNTY_ROUND_NAME[v.rounds] || v.rounds) + '</span></div>' +
        '<p>' + esc(v.desc) + '</p>' +
        '<code>' + esc(v.effectId) + '</code>' +
      '</div>';
    }).join('');

    var img = $('bountyImg');
    var seal = $('bountySeal');
    if (e.img) {
      img.hidden = false;
      img.src = e.imgLarge || e.img;
      img.alt = e.name;
      seal.hidden = true;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
      img.alt = '';
      seal.hidden = false;
      seal.setAttribute('data-price', e.priceMax);
      seal.querySelector('b').textContent = e.sigil;
    }

    var openBtn = $('bountyOpenEnemy');
    if (e.enemyId && byId[e.enemyId]) {
      openBtn.hidden = false;
      openBtn.setAttribute('data-enemy', e.enemyId);
      openBtn.textContent = '在敌人图鉴中查看「' + e.name + '」';
    } else {
      openBtn.hidden = true;
      openBtn.removeAttribute('data-enemy');
    }

    var prtsName = e.prtsName || e.name;
    if (e.enemyId) {
      $('bountyPrts').href = 'https://prts.wiki/w/' + encodeURIComponent(prtsName);
      $('bountyPrts').textContent = '在 PRTS 查看「' + prtsName + '」完整页面 ↗';
    } else {
      $('bountyPrts').href = 'https://prts.wiki/index.php?search=' + encodeURIComponent(prtsName) + '&title=' + encodeURIComponent('特殊:搜索');
      $('bountyPrts').textContent = '在 PRTS 搜索「' + prtsName + '」↗';
    }

    showDialog(els.bountyDialog);
    setHash('#/bounty/' + encodeURIComponent(e.id));
  }

  function jumpToBountyEnemy() {
    var btn = $('bountyOpenEnemy');
    var id = btn && btn.getAttribute('data-enemy');
    if (!id || !byId[id]) return;
    closeDialogs();
    state.tags = [];
    state.roles = [];
    state.q = '';
    els.q.value = '';
    els.qclear.hidden = true;
    setView('enemy');
    syncFilterButtons();
    render();
    openEnemy(id);
  }

  /* ---------------- 视图 / 搜索 ---------------- */
  function setView(view) {
    state.view = view;
    var isEnemy = view === 'enemy';
    var isMap = view === 'map';
    var isBounty = view === 'bounty';
    els.viewEnemy.hidden = !isEnemy;
    els.viewMap.hidden = !isMap;
    els.viewBounty.hidden = !isBounty;
    els.tabEnemy.setAttribute('aria-selected', isEnemy ? 'true' : 'false');
    els.tabMap.setAttribute('aria-selected', isMap ? 'true' : 'false');
    els.tabBounty.setAttribute('aria-selected', isBounty ? 'true' : 'false');
    syncSearchPlaceholder();
    if (isMap) renderMaps();
    else if (isBounty) renderBounties();
    else render();
  }

  function syncSearchPlaceholder() {
    if (!els.q) return;
    if (state.view === 'bounty') {
      els.q.placeholder = '搜索悬赏敌人 / 资金 / 词条…';
      els.q.setAttribute('aria-label', '搜索悬赏敌人、资金或词条');
    } else if (state.view === 'map') {
      els.q.placeholder = '搜索地图编号 / 地形 / 装置…';
      els.q.setAttribute('aria-label', '搜索地图、地形或装置');
    } else {
      els.q.placeholder = '搜索敌人 / 敌人 ID / 词条 / 地图…';
      els.q.setAttribute('aria-label', '搜索敌人、词条或地图');
    }
  }

  function refreshCurrentView() {
    if (state.view === 'map') renderMaps();
    else if (state.view === 'bounty') renderBounties();
    else render();
  }

  function setHash(hash) {
    try {
      var url = hash || (location.pathname + location.search);
      if (history.replaceState) history.replaceState(null, '', url);
    } catch (e) { /* file:// 下可能受限 */ }
  }

  function applyHash() {
    var hash = location.hash || '';
    var m = hash.match(/^#\/bounty\/(.+)$/);
    if (m) {
      var bid = decodeURIComponent(m[1]);
      if (bountyById[bid]) {
        setView('bounty');
        openBounty(bid);
        return;
      }
    }
    if (hash === '#/bounty' || hash === '#/bounty/') {
      setView('bounty');
      return;
    }
    m = hash.match(/^#\/enemy\/(.+)$/);
    if (m) {
      var id = decodeURIComponent(m[1]);
      if (byId[id]) {
        setView('enemy');
        render();
        openEnemy(id);
        return;
      }
    }
    m = hash.match(/^#\/map\/(.+)$/);
    if (m) {
      var mid = decodeURIComponent(m[1]);
      if (mapById[mid]) {
        setView('map');
        openMap(mid);
        return;
      }
    }
    if (location.search.indexOf('view=bounty') >= 0) {
      setView('bounty');
      return;
    }
    if (location.search.indexOf('view=map') >= 0) {
      setView('map');
      return;
    }
    setView('enemy');
  }

  function bindEvents() {
    els.q.addEventListener('input', function () {
      state.q = els.q.value;
      els.qclear.hidden = !state.q;
      refreshCurrentView();
    });
    els.qclear.addEventListener('click', function () {
      els.q.value = '';
      state.q = '';
      els.qclear.hidden = true;
      refreshCurrentView();
      els.q.focus();
    });
    els.q.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        els.qclear.click();
        els.q.blur();
      }
    });

    els.tagMode.addEventListener('click', function () {
      state.mode = state.mode === 'and' ? 'or' : 'and';
      syncFilterButtons();
      render();
    });
    if (els.diffMode) {
      els.diffMode.addEventListener('change', function () {
        state.diffKey = els.diffMode.value;
        rebuildRoundOptions();
        syncScaleControls();
        render();
        if (currentEnemy && els.enemyDialog.open) renderActual(currentEnemy), renderBossHp(currentEnemy);
      });
      els.diffRound.addEventListener('change', function () {
        state.diffRound = Number(els.diffRound.value) || 0;
        syncScaleControls();
        render();
        if (currentEnemy && els.enemyDialog.open) renderActual(currentEnemy), renderBossHp(currentEnemy);
      });
      els.scaleOn.addEventListener('change', function () {
        state.scaleOn = els.scaleOn.checked;
        syncScaleControls();
        render();
        if (currentEnemy && els.enemyDialog.open) renderActual(currentEnemy), renderBossHp(currentEnemy);
      });
    }
    els.dualOnly.addEventListener('change', function () {
      state.dual = els.dualOnly.checked;
      render();
    });
    els.crossOnly.addEventListener('change', function () {
      state.cross = els.crossOnly.checked;
      render();
    });
    els.sort.addEventListener('change', function () {
      state.sort = els.sort.value;
      render();
    });
    els.reset.addEventListener('click', resetFilters);
    if (els.filtersClear) els.filtersClear.addEventListener('click', resetFilters);
    els.emptyReset.addEventListener('click', resetFilters);
    els.mapClear.addEventListener('click', function () {
      els.q.value = '';
      state.q = '';
      state.mapDiffs = [];
      els.qclear.hidden = true;
      syncMapDiffChips();
      renderMaps();
    });
    els.mapDiffClear.addEventListener('click', function () {
      state.mapDiffs = [];
      syncMapDiffChips();
      renderMaps();
    });

    if (els.bountySort) {
      els.bountySort.addEventListener('change', function () {
        state.bountySort = els.bountySort.value;
        renderBounties();
      });
    }
    if (els.bountyReset) els.bountyReset.addEventListener('click', resetBountyFilters);
    if (els.bountyFiltersClear) els.bountyFiltersClear.addEventListener('click', resetBountyFilters);
    if (els.bountyEmptyReset) els.bountyEmptyReset.addEventListener('click', resetBountyFilters);
    if (els.bountyActiveFilters) {
      els.bountyActiveFilters.addEventListener('click', function (e) {
        var t = e.target;
        if (t.hasAttribute('data-rm-bkind')) {
          state.bountyKinds = state.bountyKinds.filter(function (x) { return x !== t.getAttribute('data-rm-bkind'); });
        } else if (t.hasAttribute('data-rm-btag')) {
          state.bountyTags = state.bountyTags.filter(function (x) { return x !== t.getAttribute('data-rm-btag'); });
        } else if (t.hasAttribute('data-rm-bprice')) {
          var price = Number(t.getAttribute('data-rm-bprice'));
          state.bountyPrices = state.bountyPrices.filter(function (x) { return x !== price; });
        } else if (t.hasAttribute('data-rm-bround')) {
          state.bountyRounds = state.bountyRounds.filter(function (x) { return x !== t.getAttribute('data-rm-bround'); });
        } else {
          return;
        }
        syncBountyChips();
        renderBounties();
      });
    }

    els.cards.addEventListener('click', function (e) {
      var card = e.target.closest ? e.target.closest('.card') : null;
      if (card) openEnemy(card.getAttribute('data-id'));
    });
    els.mapCards.addEventListener('click', function (e) {
      var card = e.target.closest ? e.target.closest('.map-card') : null;
      if (card) openMap(card.getAttribute('data-map'));
    });
    if (els.bountyCards) {
      els.bountyCards.addEventListener('click', function (e) {
        var card = e.target.closest ? e.target.closest('.bounty-card') : null;
        if (card) openBounty(card.getAttribute('data-bounty'));
      });
    }
    els.activeFilters.addEventListener('click', function (e) {
      var t = e.target;
      if (t.hasAttribute('data-remove-tag')) {
        state.tags = state.tags.filter(function (x) { return x !== t.getAttribute('data-remove-tag'); });
      } else if (t.hasAttribute('data-remove-role')) {
        state.roles = state.roles.filter(function (x) { return x !== t.getAttribute('data-remove-role'); });
      } else if (t.hasAttribute('data-remove-dual')) {
        state.dual = false;
      } else if (t.hasAttribute('data-remove-cross')) {
        state.cross = false;
      } else {
        return;
      }
      syncFilterButtons();
      render();
    });

    els.tabEnemy.addEventListener('click', function () { setView('enemy'); });
    els.tabBounty.addEventListener('click', function () { setView('bounty'); });
    els.tabMap.addEventListener('click', function () { setView('map'); });
    $('theme').addEventListener('click', toggleTheme);

    els.enemyDialog.addEventListener('click', function (e) {
      if (e.target === els.enemyDialog) closeDialogs();
      var close = e.target.closest ? e.target.closest('[data-close]') : null;
      if (close) closeDialogs();
      var tag = e.target.closest ? e.target.closest('[data-tag]') : null;
      if (tag && els.enemyDialog.contains(tag)) {
        var key = tag.getAttribute('data-tag');
        state.tags = [key];
        state.mode = 'or';
        closeDialogs();
        setView('enemy');
        syncFilterButtons();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      var open = e.target.closest ? e.target.closest('[data-open]') : null;
      if (open) {
        openEnemy(open.getAttribute('data-open'));
      }
    });
    els.mapDialog.addEventListener('click', function (e) {
      if (e.target === els.mapDialog) { closeDialogs(); return; }
      var close = e.target.closest ? e.target.closest('[data-close]') : null;
      if (close) { closeDialogs(); return; }
      var field = e.target.closest ? e.target.closest('[data-field]') : null;
      if (field) {
        currentField = Number(field.getAttribute('data-field'));
        renderMapBody();
        return;
      }
      var jump = e.target.closest ? e.target.closest('[data-jump-tag]') : null;
      if (jump) {
        state.tags = [jump.getAttribute('data-jump-tag')];
        state.mode = 'or';
        closeDialogs();
        setView('enemy');
        syncFilterButtons();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    els.bountyDialog.addEventListener('click', function (e) {
      if (e.target === els.bountyDialog) { closeDialogs(); return; }
      var close = e.target.closest ? e.target.closest('[data-close]') : null;
      if (close) { closeDialogs(); return; }
      var jump = e.target.closest ? e.target.closest('#bountyOpenEnemy') : null;
      if (jump) jumpToBountyEnemy();
    });
    [els.enemyDialog, els.mapDialog, els.bountyDialog].forEach(function (dialog) {
      dialog.addEventListener('close', function () {
        if (!els.enemyDialog.open && !els.mapDialog.open && !els.bountyDialog.open) setHash('');
      });
    });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      var editing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (e.key === '/' && !editing) {
        e.preventDefault();
        els.q.focus();
        els.q.select();
      } else if (e.key === 'Escape') {
        if (els.enemyDialog.open || els.mapDialog.open || els.bountyDialog.open) return; // dialog 自己处理
        if (document.body.classList.contains('filters-open')) return;
        if (els.q.value) els.qclear.click();
      }
    });
  }

  function resetFilters() {
    state.tags = [];
    state.roles = [];
    state.dual = false;
    state.cross = false;
    state.mode = 'or';
    state.q = '';
    els.q.value = '';
    els.qclear.hidden = true;
    syncFilterButtons();
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
