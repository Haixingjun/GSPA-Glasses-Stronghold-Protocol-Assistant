/* ==========================================================================
   changelog.js — 更新日志弹窗 / 历史版本 / 本地已读记录
   --------------------------------------------------------------------------
   · 数据来自 data/changelog.js（构建时由 CHANGELOG.md 生成），本模块按需注入。
   · 「知道了」默认勾选「下次更新前不再弹出」；勾选才写入 localStorage 的当前版本号，
     不勾选则删除记录，下次打开继续提示。
   · 记录键：gs-changelog-dismissed = "1.1.0"；只比较版本号，不存布尔值。
   ========================================================================== */
(function (global) {
  'use strict';

  var KEY = 'gs-changelog-dismissed';
  var DATA_SRC = 'data/changelog.js';
  var overlay = null;
  var modal = null;
  var historyView = false;
  var loading = false;
  var loadFailed = false;
  var pending = [];
  var autoTried = false;
  var opened = false;
  var lastFocus = null;
  var storageOk = true;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function data() {
    return global.GSPA_CHANGELOG || null;
  }

  function currentVersion() {
    var d = data();
    return (d && d.current) || (global.GSPA_DATA && global.GSPA_DATA.appVersion) || '';
  }

  function currentEntry() {
    var d = data();
    if (!d || !d.entries || !d.entries.length) return null;
    var cur = currentVersion();
    for (var i = 0; i < d.entries.length; i++) {
      if (d.entries[i].version === cur) return d.entries[i];
    }
    return d.entries[0];
  }

  function shouldShow(current, stored) {
    return !!current && stored !== current;
  }

  function readDismissed() {
    try {
      return global.localStorage.getItem(KEY) || '';
    } catch (e) {
      storageOk = false;
      return '';
    }
  }

  function writeDismissed(version) {
    try {
      if (version) global.localStorage.setItem(KEY, version);
      else global.localStorage.removeItem(KEY);
      storageOk = true;
    } catch (e) {
      storageOk = false;
    }
  }

  function ensureData(cb) {
    if (data()) { cb(true); return; }
    if (loadFailed) { cb(false); return; }
    pending.push(cb);
    if (loading) return;
    loading = true;

    var script = document.createElement('script');
    var src = DATA_SRC;
    if (global.location.protocol !== 'file:' && global.GSPA_DATA) {
      var ver = String(global.GSPA_DATA.generatedAt || global.GSPA_DATA.appVersion || '').replace(/[^0-9]/g, '');
      if (ver) src += '?v=' + encodeURIComponent(ver);
    }
    script.src = src;
    script.onload = function () {
      loading = false;
      var ok = !!data();
      flush(ok);
    };
    script.onerror = function () {
      loading = false;
      loadFailed = true;
      flush(false);
    };
    document.head.appendChild(script);
  }

  function flush(ok) {
    var list = pending.slice();
    pending = [];
    for (var i = 0; i < list.length; i++) list[i](ok);
  }

  function sectionHtml(s) {
    var cls = 'cl-sec';
    if (s.type === 'added') cls += ' is-added';
    else if (s.type === 'changed') cls += ' is-changed';
    else if (s.type === 'fixed') cls += ' is-fixed';
    else if (s.type === 'removed') cls += ' is-removed';
    else cls += ' is-notes';
    var out = '<section class="cl-block"><h4 class="' + cls + '">' + esc(s.title) + '</h4><ul>';
    for (var i = 0; i < (s.items || []).length; i++) {
      out += '<li>' + esc(s.items[i]) + '</li>';
    }
    out += '</ul></section>';
    return out;
  }

  function entryHtml(e, compact, showHead) {
    var html = '<section class="cl-entry' + (compact ? ' is-compact' : '') + '">';
    if (showHead !== false) {
      html += '<div class="cl-entry-head"><h3>v' + esc(e.version) + '</h3>' +
        '<span class="cl-entry-date">' + esc(e.date) + '</span></div>';
      if (e.title) html += '<p class="cl-entry-title">' + esc(e.title) + '</p>';
    }
    for (var i = 0; i < (e.sections || []).length; i++) html += sectionHtml(e.sections[i]);
    html += '</section>';
    return html;
  }

  function checkRow() {
    var dis = storageOk ? '' : ' disabled';
    var note = storageOk ? '' :
      '<p class="cl-storage-note">当前浏览器无法保存偏好，更新日志将每次提示。</p>';
    return '<div class="cl-foot-check">' +
      '<label class="cl-check"><input type="checkbox" class="cl-dismiss" checked' + dis + '>' +
      '下次更新前不再弹出</label>' + note + '</div>';
  }

  function build() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'cl-overlay';
    overlay.hidden = true;
    overlay.setAttribute('data-changelog-overlay', '1');
    overlay.innerHTML = '<div class="cl-modal" role="dialog" aria-modal="true" aria-labelledby="cl-title">' +
      '<div class="cl-head">' +
      '<div class="cl-head-main"><span class="cl-kicker">更新日志</span>' +
      '<h2 class="cl-title" id="cl-title"></h2>' +
      '<div class="cl-sub"></div></div>' +
      '<button type="button" class="cl-x" data-cl-close aria-label="关闭更新日志">' +
      '<svg class="ico" aria-hidden="true"><use href="#i-close"/></svg></button>' +
      '</div>' +
      '<div class="cl-body"></div>' +
      '<div class="cl-foot"></div>' +
      '</div>';
    document.body.appendChild(overlay);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
    overlay.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-cl-close]')) { e.preventDefault(); close(); return; }
      if (t.closest('[data-cl-history]')) { e.preventDefault(); historyView = true; render(); return; }
      if (t.closest('[data-cl-back]')) { e.preventDefault(); historyView = false; render(); return; }
      if (t.closest('[data-cl-ok]')) { e.preventDefault(); close(); return; }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && opened) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }, true);
  }

  function render() {
    if (!overlay) return;
    var d = data();
    var headTitle = overlay.querySelector('.cl-title');
    var sub = overlay.querySelector('.cl-sub');
    var body = overlay.querySelector('.cl-body');
    var foot = overlay.querySelector('.cl-foot');

    if (!d) {
      headTitle.textContent = '更新日志';
      sub.textContent = '加载失败';
      body.innerHTML = '<p class="cl-error">更新日志加载失败，请刷新页面后重试。</p>';
      foot.innerHTML = '<div class="cl-actions"><button type="button" class="btn" data-cl-close>关闭</button></div>';
      return;
    }

    var entry = currentEntry();
    var cur = currentVersion();
    if (historyView) {
      headTitle.textContent = '历史版本';
      sub.textContent = '当前 v' + cur;
      var list = '';
      for (var i = 0; i < d.entries.length; i++) {
        list += entryHtml(d.entries[i], i > 0, true);
      }
      body.innerHTML = list;
    } else {
      headTitle.textContent = 'v' + cur;
      sub.textContent = entry ? entry.date + ' · ' + entry.title : '';
      body.innerHTML = entry ? entryHtml(entry, false, false) : '<p class="cl-error">当前版本暂无更新说明。</p>';
    }

    foot.innerHTML = checkRow() +
      '<div class="cl-actions">' +
      (historyView
        ? '<button type="button" class="btn" data-cl-back>返回当前版本</button>'
        : '<button type="button" class="btn" data-cl-history>查看历史版本</button>') +
      '<button type="button" class="btn btn-primary" data-cl-ok>知道了</button>' +
      '</div>';

    var btn = foot.querySelector('[data-cl-ok]');
    if (btn && btn.focus) btn.focus();
  }

  function open(history) {
    build();
    historyView = !!history;
    opened = true;
    lastFocus = document.activeElement;
    render();
    overlay.hidden = false;
    overlay.classList.add('is-open');
    document.body.classList.add('changelog-open');
  }

  function close() {
    if (!overlay || !opened) return;
    var box = overlay.querySelector('.cl-dismiss');
    var checked = !!(box && box.checked);
    if (checked) writeDismissed(currentVersion());
    else writeDismissed('');
    opened = false;
    overlay.classList.remove('is-open');
    overlay.hidden = true;
    document.body.classList.remove('changelog-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function maybeAutoShow() {
    if (autoTried) return;
    autoTried = true;
    global.setTimeout(function () {
      ensureData(function (ok) {
        if (!ok) return;
        if (opened) return;
        var cur = currentVersion();
        if (!shouldShow(cur, readDismissed())) return;
        open(false);
      });
    }, 550);
  }

  function isOpen() {
    return opened;
  }

  global.Changelog = {
    init: function () { /* 预留：目前无需初始化 */ },
    maybeAutoShow: maybeAutoShow,
    open: open,
    close: close,
    isOpen: isOpen,
    shouldShow: shouldShow,
    storageKey: KEY
  };
})(window);
