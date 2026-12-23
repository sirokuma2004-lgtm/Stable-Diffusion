// Prompt Atelier — 画面の制御
(function () {
  'use strict';
  const P = window.Prompt, Api = window.Api, DATA = window.TAG_DATA;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // スマホの配置にする幅。タブレットは縦でも横でも、絵・選んだタグ・一覧を一度に出す（app.css の @media とそろえる）
  const NARROW = '(max-width: 599px), (max-width: 899px) and (max-height: 539px)', mobile = () => matchMedia(NARROW).matches;
  const ic = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const hasJa = s => /[぀-ヿ㐀-鿿]/.test(s);

  // ── 保存領域 ──
  function load(key, def) {
    try { const v = localStorage.getItem('pa.' + key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(key, v) { try { localStorage.setItem('pa.' + key, JSON.stringify(v)); } catch (e) { /* 無視 */ } }

  const GEN_DEFAULT = { model: '', aspect: '2:3', base: 'auto', w: 512, h: 768, steps: 25, cfg: 7, sampler: 'Euler a', scheduler: 'Automatic', seed: -1, batch: 1,
    hr: false, hrScale: 1.5, hrDenoise: 0.4, hrUpscaler: '', hrSteps: 0, ad: false, adModels: [] };
  const HR_SCALES = [1.25, 1.5, 1.75, 2];
  const FINISHED = ['done', 'error', 'interrupted'];
  const ASPECTS = ['1:1', '3:4', '2:3', '9:16', '4:3', '3:2', '16:9'];
  const SIZE_TABLE = {
    512: { '1:1': [512, 512], '3:4': [576, 768], '2:3': [512, 768], '9:16': [432, 768], '4:3': [768, 576], '3:2': [768, 512], '16:9': [768, 432] },
    768: { '1:1': [768, 768], '3:4': [672, 896], '2:3': [640, 960], '9:16': [576, 1024], '4:3': [896, 672], '3:2': [960, 640], '16:9': [1024, 576] },
    1024: { '1:1': [1024, 1024], '3:4': [896, 1152], '2:3': [832, 1216], '9:16': [768, 1344], '4:3': [1152, 896], '3:2': [1216, 832], '16:9': [1344, 768] },
  };
  const COUNTS = [1, 2, 4, 8];
  const WPRESETS = [0.8, 0.9, 1, 1.2, 1.4];
  const DICT_PAGE = 120; // 小分けの無いカテゴリで最初に出す語数
  const SUB_PAGE = 24;   // 小分けごとに最初に出す語数

  const S = {
    pos: load('pos', null), neg: load('neg', null),
    opt: Object.assign({ sort: true, underscore: false, brk: false, artist: 'raw' }, load('opt', {})),
    gen: Object.assign({}, GEN_DEFAULT, load('gen', {})),
    loraTab: '', kindTab: load('kindTab', 'c'),
    lib: Object.assign({ kinds: {}, updated: 0, mytags: {}, presets: [], cats: [], hidden: [], models: {}, negsets: [], favs: [] }, load('lib', {})),
    prefs: Object.assign({ adult: true, blur: false, en: false }, load('prefs', {})),
    edit: false, series: null, view: 'tags', cat: load('cat', 'quality'), q: '', dictShown: {},
    info: null, loras: null, online: false, lastSeed: load('lastSeed', null),
    jobs: load('jobs', []), queue: [], recent: load('recent', []), i2i: load('i2i', null),
    gal: load('gal', []), galTotal: load('galTotal', 0), galFav: false, galSel: null, galQ: [], galDays: [],
    dictV: '', view: 'gen',
    negOpen: load('negOpen', null), tip: load('tip', true),
    pending: load('pending', []), usage: load('usage', {}), loraUse: load('loraUse', {}),
    style: load('style', null), ipa: null,
  };
  if (!S.pos) { S.pos = ['masterpiece', 'best quality', '1girl', 'solo'].map(t => ({ t, w: 1 })); S.neg = ['worst quality', 'low quality', 'bad anatomy', 'bad hands', 'watermark', 'text'].map(t => ({ t, w: 1 })); }
  if (!S.neg) S.neg = [];
  if (!Array.isArray(S.jobs)) S.jobs = [];
  if (!Array.isArray(S.gen.adModels)) S.gen.adModels = [];
  if (!Array.isArray(S.lib.cats)) S.lib.cats = [];
  if (!Array.isArray(S.lib.hidden)) S.lib.hidden = [];
  fixLib();
  if (!Array.isArray(S.pending)) S.pending = [];
  // 枚数は、アプリを開くたびに1枚から始める（前に選んだ枚数は持ち越さない）
  S.gen.batch = 1;
  S.pending.forEach(p => { if (p.body && !COUNTS.includes(p.body.batch_size)) p.body.batch_size = 1; });
  if (!Array.isArray(S.gal)) S.gal = [];
  if (!Array.isArray(S.recent)) S.recent = [];
  P.setHidden(S.lib.hidden);
  P.setArtists(S.lib.artists);
  let CATS = P.setCustomCats(S.lib.cats);

  function fixLib() {
    if (!S.lib.models || typeof S.lib.models !== 'object' || Array.isArray(S.lib.models)) S.lib.models = {};
    if (!Array.isArray(S.lib.negsets)) S.lib.negsets = [];
    if (!S.lib.notes || typeof S.lib.notes !== 'object' || Array.isArray(S.lib.notes)) S.lib.notes = {};
    if (!Array.isArray(S.lib.favs)) S.lib.favs = [];
    if (!Array.isArray(S.lib.artists)) S.lib.artists = [];
    if (!Array.isArray(S.lib.stylesets)) S.lib.stylesets = [];
  }
  // 作家タグとして扱うかどうか（書き出し方の設定と、画風セットに使う）
  function markArtist(t, on) {
    const n = P.norm(t), has = S.lib.artists.includes(n);
    if (on === has) return;
    S.lib.artists = on ? S.lib.artists.concat([n]) : S.lib.artists.filter(x => x !== n);
    P.setArtists(S.lib.artists); libChanged();
  }
  function persistPrompt() { save('pos', S.pos); save('neg', S.neg); }

  // ── 元に戻す・やり直す ──
  // 続けざまの変更（強さのスライダーなど）は1回分にまとめる
  const snap = () => JSON.stringify([S.pos, S.neg]);
  const undoS = [];
  let redoS = [], lastSnap = null, lastPush = 0, coalesce = false;
  function trackUndo() {
    const s = snap(), merge = coalesce;
    coalesce = false;
    if (lastSnap === null || s === lastSnap) { lastSnap = s; return; }
    const now = Date.now();
    if (!(merge && now - lastPush < 1000 && undoS.length)) { undoS.push(lastSnap); if (undoS.length > 100) undoS.shift(); }
    lastPush = merge ? now : 0; redoS = []; lastSnap = s;
  }
  function resetUndo() { undoS.length = 0; redoS = []; lastSnap = snap(); syncUndo(); }
  function syncUndo() {
    $$('[data-undo]').forEach(b => { b.disabled = !undoS.length; });
    $$('[data-redo]').forEach(b => { b.disabled = !redoS.length; });
  }
  function restoreSnap(s) { [S.pos, S.neg] = JSON.parse(s); lastSnap = s; lastPush = 0; renderPrompt(); renderLoraItems(); }
  function undo() {
    if (!undoS.length) { toast('戻せる操作がありません'); return; }
    redoS.push(snap()); restoreSnap(undoS.pop());
  }
  function redo() {
    if (!redoS.length) return;
    undoS.push(snap()); restoreSnap(redoS.pop());
  }

  // ── トースト ──
  let toastTimer;
  let toastFn = null;
  function toast(msg, ms = 2000, act) {
    const t = $('#toast'), b = $('#toastAct');
    $('#toastMsg').textContent = msg; $('#toastMsg').hidden = !msg;
    toastFn = act ? act.fn : null;
    b.hidden = !act; b.textContent = act ? act.label : '';
    liftToast();
    t.classList.toggle('has-act', !!act); t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, act ? Math.max(ms, 5000) : ms);
  }
  // ダイアログの外にあるものは、開いている間は隠れて押せない。いちばん手前のダイアログの中へ移して、その上に出す
  function liftToast() {
    const t = $('#toast');
    (dialogs.filter(d => d.open).pop() || document.body).append(t);
    if (t.showPopover) try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch (e) { /* 使えない環境ではそのまま出す */ }
  }
  const dialogs = [];  // 開いた順
  $$('dialog').forEach(d => {
    const show = d.showModal;
    d.showModal = function () { show.call(d); const i = dialogs.indexOf(d); if (i >= 0) dialogs.splice(i, 1); dialogs.push(d); };
    d.addEventListener('close', () => { if (d.contains($('#toast')) && $('#toast').classList.contains('show')) liftToast(); });
  });
  function hideToast() {
    const t = $('#toast'); t.classList.remove('show'); toastFn = null;
    toastTimer = setTimeout(() => { t.classList.remove('has-act'); if (t.hidePopover) try { t.hidePopover(); } catch (e) { /* 無視 */ } }, 200);
  }
  $('#toastAct').addEventListener('click', () => {
    const fn = toastFn; clearTimeout(toastTimer); hideToast();
    if (fn) fn();
  });

  // ── 消したタグ ──
  function setHiddenList(list) {
    S.lib.hidden = Array.from(new Set(list));
    P.setHidden(S.lib.hidden); libChanged();
    renderPalette();
    if ($('#dlgSettings').open) renderHiddenTags();
  }
  // 足したタグ・消したタグなどの変更を、まとめて元に戻せるように控えておく
  const LIB_KEYS = ['mytags', 'hidden', 'favs', 'artists'];
  const libSnap = () => JSON.stringify(LIB_KEYS.map(k => S.lib[k]));
  function libBack(snap) {
    JSON.parse(snap).forEach((v, i) => { S.lib[LIB_KEYS[i]] = v; });
    P.setHidden(S.lib.hidden); P.setArtists(S.lib.artists); tagsChanged();
  }
  function tagsChanged() {
    indexMyTags(); libChanged(); renderPalette(); renderPrompt();
    if ($('#dlgSettings').open) renderHiddenTags();
  }
  const dropMine = en => { const k = P.norm(en); Object.keys(S.lib.mytags).forEach(c => { S.lib.mytags[c] = S.lib.mytags[c].filter(x => P.norm(x[0]) !== k); }); };
  // 消す：自分で足したタグは辞書から削除し、もとからあるタグは一覧と検索に出さない
  function deleteTag(en) {
    const before = libSnap(), k = P.norm(en);
    if (P.isOwn(en)) {
      dropMine(en);
      S.lib.favs = S.lib.favs.filter(t => P.norm(t) !== k); S.lib.artists = S.lib.artists.filter(t => t !== k);
      P.setArtists(S.lib.artists);
    } else if (P.isHidden(en)) return;
    else { S.lib.hidden = S.lib.hidden.concat([en]); P.setHidden(S.lib.hidden); }
    tagsChanged();
    toast('', 5000, { label: '元に戻す', fn: () => libBack(before) });
  }
  function restoreTag(en) { setHiddenList(S.lib.hidden.filter(t => P.norm(t) !== P.norm(en))); }
  function renderHiddenTags() {
    const list = S.lib.hidden;
    $('#hiddenTags').innerHTML = list.length
      ? list.map(t => { const ja = P.jaLabel(t); return `<span class="hidtag"><span>${esc(ja || t)}${ja ? ` <small>${esc(t)}</small>` : ''}</span><button class="btn sm" data-unhide="${esc(t)}">戻す</button></span>`; }).join('')
        + (list.length > 1 ? `<button class="btn sm" data-unhide-all>すべて戻す</button>` : '')
      : '<p class="note">ありません。タグの一覧の「…」で「整理する」をオンにしてから、要らないタグを押すと消せます。</p>';
  }
  function setEdit(on) {
    S.edit = !!on;
    $('#editToggle').setAttribute('aria-pressed', String(S.edit));
    $('.palette').classList.toggle('editing', S.edit);
    if (S.edit) { $('#dlgList').close(); if (mobile()) setView('tags'); }
    renderHint();
  }

  // ── 足したタグ・カテゴリ ──
  function indexMyTags() {
    CATS = P.setCustomCats(S.lib.cats || []);
    P.setMine(S.lib.mytags);
  }
  indexMyTags();
  const catOf = id => CATS.find(c => c.id === id);
  // キャラクターは「作品」から選ぶので、カテゴリの列には出さない
  const visibleCats = () => CATS.filter(c => c.id !== 'character' && (S.prefs.adult || !c.adult));
  if (S.cat === 'character') S.cat = 'series';
  if (S.cat === 'recent') S.cat = 'fav';

  // ── 画面切り替え ──
  // gen：絵が中心の画面 ／ tags：タグを選ぶ画面（横に広い画面では gen と同じ） ／ gallery
  function setView(v) {
    if (v === 'tags' && !mobile()) v = 'gen';
    growWords(false, true); S.view = v;
    $('#app').dataset.view = v;
    const open = v === 'tags', b = $('#btnTags');
    b.dataset.go = open ? 'gen' : 'tags';
    b.innerHTML = open ? ic('down') + '<span>閉じる</span>' : ic('tag') + '<span>タグ</span>';
    if (open) { $('#roll').scrollLeft = 0; if (GW.want) growWords(true, true); }
    if (v === 'gallery') { renderGallery(); loadGallery(); }
  }

  // ── カテゴリ ──
  function countIn(catId) {
    if (catId === 'series') return countOne('series') + countOne('character');
    return countOne(catId);
  }
  function countOne(catId) {
    let n = 0;
    S.pos.concat(S.neg).forEach(it => { if (!P.isLora(it)) { const i = P.lookup(it.t); if (i && i.cat === catId) n++; } });
    return n;
  }
  function renderCats() {
    const on = id => (id === S.cat && !S.q.trim() ? 'on' : '');
    let html = `<button class="cat fav ${on('fav')}" data-cat="fav">お気に入り</button>`;
    html += visibleCats().map(c => {
      const n = countIn(c.id);
      return `<button class="cat ${on(c.id)} ${c.negative ? 'neg-cat' : ''}" data-cat="${esc(c.id)}">${esc(c.name)}${n ? `<span class="n">${n}</span>` : ''}</button>`;
    }).join('');
    if ($('#cats').dataset.h !== html) { $('#cats').dataset.h = html; $('#cats').innerHTML = html; }
  }

  // ── よく使うタグを上に ──
  // 回数はホストの生成履歴から数える。使ったことのないタグは元の順（辞書なら人気順）のまま
  const useOf = t => S.usage[P.norm(t)] || 0;
  function byUse(list, key) {
    const k = key || (x => x);
    return list.map((x, i) => [x, useOf(k(x)), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(a => a[0]);
  }
  async function loadUsage() {
    try {
      const r = await Api.usage();
      const next = r.tags || {};
      S.loraUse = r.loras || {}; save('loraUse', S.loraUse);
      if (JSON.stringify(next) === JSON.stringify(S.usage)) return;
      S.usage = next; save('usage', S.usage);
      if (S.view !== 'gallery') renderPalette();
    } catch (e) { /* 古いホストやつながらないときは今のまま */ }
  }

  // ── タグパレット ──
  function tagBtn(en, ja, extra) {
    extra = extra || {};
    const label = ja && ja !== en ? ja : en;
    const mono = label === en;
    const sub = !mono && S.prefs.en ? `<span class="en">${esc(en)}</span>` : '';
    return `<button class="tag ${extra.own ? 'own' : ''} ${extra.raw ? 'raw' : ''} ${extra.dan ? 'dan' : ''} ${extra.gone ? 'gone' : ''}" data-en="${esc(en)}" title="${esc(en)}"><span class="ja ${mono ? 'mono' : ''}">${esc(label)}${extra.own ? '<i class="own-dot" title="自分で足したタグ"></i>' : ''}</span>${sub}${extra.note ? `<span class="cnt">${esc(extra.note)}</span>` : ''}</button>`;
  }
  const group = (title, inner, sub) => `<div class="group"><h3>${esc(title)}${sub ? ` <small>${esc(sub)}</small>` : ''}</h3><div class="tags">${inner}</div></div>`;
  const okTag = (en, x) => !P.isHidden(en) && (S.prefs.adult || !(x || (P.lookup(en) || {}).adult));

  // 一覧の上のひとこと。整理中・ネガティブのカテゴリのほかは、最初の1回だけ操作を伝える
  function renderHint() {
    const el = $('#hint'), q = S.q.trim(), touch = matchMedia('(pointer: coarse)').matches;
    let h = '';
    if (S.edit) h = `<span><b class="ed">整理中</b>：${touch ? 'タップ' : 'クリック'}したタグを${S.cat === 'fav' && !q ? 'お気に入りから外します' : '消します'}</span><button class="txt" data-editend>終わる</button>`;
    else if (!q && catOf(S.cat) && catOf(S.cat).negative) h = '<span>このカテゴリのタグは<b class="ng">ネガティブ</b>に入ります</span>';
    else if (S.tip) h = `<span>${touch ? '長押し' : '右クリック'}すると、ネガティブに入れる・直す・消すが選べます</span><button class="txt" data-tipend>わかった</button>`;
    el.innerHTML = h; el.hidden = !h;
  }

  // お気に入りのタグ。カテゴリの並び順でまとめ、キャラと衣装は作品ごとに分ける
  function renderFavs() {
    const list = S.lib.favs.filter(t => okTag(t));
    if (!list.length) return '<p class="empty">お気に入りのタグはまだありません。<br>タグを長押し（PCは右クリック）して「お気に入りに入れる」を押すと、ここに並びます。</p>';
    const btns = l => l.map(t => tagBtn(t, P.jaLabel(t), { own: P.isOwn(t) })).join('');
    const work = new Map(), by = new Map(), sers = new Map(), alone = [];
    P.seriesGroups(true).forEach(g => { if (g.series) work.set(P.norm(g.series.t), g); g.chars.concat(g.costumes).forEach(e => work.set(P.norm(e.t), g)); });
    byUse(list).forEach(t => {
      const g = work.get(P.norm(t)), c = (P.lookup(t) || {}).cat || 'other', to = g || c === 'character' ? sers : by, k = to === by ? c : g || null;
      if (!to.has(k)) to.set(k, []); to.get(k).push(t);
    });
    // 作品名のタグは、その作品の先頭に置く。キャラも衣装も入れていない作品は「作品」にまとめる
    const isName = (g, t) => !!(g && g.series) && P.norm(g.series.t) === P.norm(t), many = [];
    sers.forEach((l, g) => { if (l.length === 1 && isName(g, l[0])) alone.push(l[0]); else many.push([g, l.filter(t => isName(g, t)).concat(l.filter(t => !isName(g, t)))]); });
    const sum = l => l.reduce((n, t) => n + useOf(t), 0), rest = g => (g && g.series ? 0 : 1);
    many.sort((a, b) => rest(a[0]) - rest(b[0]) || sum(b[1]) - sum(a[1]));
    const works = many.map(([g, l]) => group(rest(g) ? 'その他の作品' : g.series.ja || g.series.t, btns(l))).join('') + (alone.length ? group('作品', btns(alone)) : '');
    if (works) by.set('series', null);
    const order = visibleCats().map(c => c.id), at = c => order.indexOf(c) + 1 || 999;
    return Array.from(by.keys()).sort((a, b) => at(a) - at(b))
      .map(c => (c === 'series' ? works : group((catOf(c) || { name: 'その他' }).name, btns(by.get(c))))).join('');
  }
  function toggleTagFav(t) {
    const on = S.lib.favs.includes(t);
    S.lib.favs = on ? S.lib.favs.filter(x => x !== t) : S.lib.favs.concat([t]);
    libChanged(); renderCats(); if (S.cat === 'fav') renderPalette(); else markPalette();
    return !on;
  }

  function renderPalette() {
    const q = S.q.trim();
    let html = '';
    if (q) html = renderSearch(q);
    else if (S.cat === 'fav') html = renderFavs();
    else {
      const c = catOf(S.cat) || CATS[0];
      if (c.id === 'series') { $('#palette').innerHTML = renderSeries() || '<p class="empty">作品がありません。</p>'; markPalette(); return; }
      if (c.id === 'style') html += styleSetsHtml();
      const all = P.tagsForCat(c.id, S.prefs.adult);
      if (all.length) html += subGroups(c, byUse(all.filter(e => e.own), e => e.t).concat(byUse(all.filter(e => !e.own), e => e.t)));
      if (P.dictState === 'loading') html += '<p class="empty">辞書を読み込んでいます…</p>';
      if (!html) html = '<p class="empty">このカテゴリにはまだタグがありません。検索で見つけたタグを長押し（PCは右クリック）して「直す」を押すと、ここへ移せます。</p>';
    }
    $('#palette').innerHTML = html;
    markPalette();
  }

  // カテゴリの中のタグ。小分け（tags.js の subs）があるカテゴリは、小分けごとに見出しを付けて出す
  function subGroups(c, all) {
    const more = (key, rest) => `<button class="btn sm more" data-more="${esc(key)}">さらに表示（残り ${rest} 語）</button>`;
    const by = new Map();
    all.forEach(e => { const k = e.sub || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(e); });
    if (by.size === 1 && by.has('')) {
      const n = S.dictShown[c.id] || DICT_PAGE;
      return group(c.name, all.slice(0, n).map(e => tagBtn(e.t, e.ja, { own: e.own })).join(''), `よく使う順・${all.length} 語`)
        + (all.length > n ? more(c.id, all.length - n) : '');
    }
    const subs = c.subs || [];
    const order = subs.filter(x => by.has(x)).concat([...by.keys()].filter(x => !subs.includes(x)).sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1)));
    // 小分けへ移動するボタン。1〜2画面で見渡せる語数なら出さない
    let h = all.length <= 40 ? '' : `<div class="subnav">${order.map((x, i) =>
      `<button class="subj" data-subjump="${i}">${esc(x || 'その他')}</button>`).join('')}</div>`;
    order.forEach((x, i) => {
      const list = by.get(x), key = c.id + ':' + x, n = S.dictShown[key] || SUB_PAGE;
      h += `<div class="subg" data-subg="${i}">${group(x || 'その他', list.slice(0, n).map(e => tagBtn(e.t, e.ja, { own: e.own })).join(''), `${list.length} 語`)}`
        + (list.length > n ? more(key, list.length - n) : '') + '</div>';
    });
    return h;
  }

  const cntText = g => [g.chars.length ? g.chars.length + ' 人' : '', g.costumes.length ? '衣装 ' + g.costumes.length : ''].filter(Boolean).join('・');

  // 作品の一覧 → 作品を押すと、その作品のキャラクターと衣装
  function renderSeries() {
    if (P.dictState !== 'ready') return P.dictState === 'loading' ? '<p class="empty">辞書を読み込んでいます…</p>' : '<p class="empty">辞書を読み込めませんでした。</p>';
    const gs = P.seriesGroups(S.prefs.adult);
    const keyOf = g => (g.series ? g.series.key : '*');
    if (S.series != null) {
      const g = gs.find(x => keyOf(x) === S.series);
      if (g) {
        const name = g.series ? g.series.ja || g.series.t : 'その他の作品';
        let h = `<div class="sback"><button class="btn sm" data-sback>← 作品の一覧</button><b>${esc(name)}</b><small>${cntText(g)}</small></div>`;
        if (g.series && !hasJa(g.series.t)) h += group('作品名', tagBtn(g.series.t, g.series.ja, { own: g.series.own }));
        if (g.chars.length) h += group('キャラクター', byUse(g.chars, e => e.t).map(e => tagBtn(e.t, e.ja, { own: e.own })).join(''), 'よく使う順');
        if (g.costumes.length) h += group('衣装', byUse(g.costumes, e => e.t).map(e => tagBtn(e.t, e.ja)).join(''), 'よく使う順');
        if (!g.chars.length && !g.costumes.length) h += '<p class="empty">この作品のキャラクターは辞書にありません。</p>';
        return h;
      }
      S.series = null;
    }
    let html = '';
    // 作品は、作品名とそのキャラ・衣装を使った回数の合計で並べる
    const gUse = g => (g.series ? useOf(g.series.t) : 0) + g.chars.concat(g.costumes).reduce((n, e) => n + useOf(e.t), 0);
    const gsSorted = gs.map((g, i) => [g, gUse(g), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(a => a[0]);
    html += group('作品', gsSorted.map(g => {
      // キャラのいない作品は、ふつうのタグとしてその場で選べるようにする
      if (g.series && !g.chars.length && !g.costumes.length) return tagBtn(g.series.t, g.series.ja, { own: g.series.own });
      const en = g.series ? g.series.t : '', label = g.series ? g.series.ja || en : 'その他の作品';
      const sub = S.prefs.en && en && label !== en ? `<span class="en">${esc(en)}</span>` : '';
      return `<button class="tag sitem" data-series="${esc(keyOf(g))}"${en && !hasJa(en) ? ` data-en="${esc(en)}"` : ''} title="${esc(en || label)}"><span class="ja">${esc(label)}</span>${sub}<span class="cnt">${cntText(g)} ›</span></button>`;
    }).join(''), `${gs.length} 作品・よく使う順`);
    return html;
  }

  function renderSearch(q) {
    const res = P.search(q, S.prefs.adult, 150), gone = P.search(q, S.prefs.adult, 40, true);
    const where = r => (P.CAT[r.cat] ? P.CAT[r.cat].name : '') + (r.sub ? '・' + r.sub : '');
    let html = res.length
      ? group(`「${q}」の検索結果`, byUse(res, r => r.t).map(r => tagBtn(r.t, r.ja, { own: r.own, note: where(r) })).join(''), res.length >= 150 ? '上位 150 件' : `${res.length} 件`)
      : gone.length ? '' : `<p class="empty">「${esc(q)}」は辞書にありません。</p>`;
    if (gone.length) html += group('消したタグ', gone.map(r => tagBtn(r.t, r.ja, { gone: true, note: '戻す' })).join(''), '押すと一覧に戻ります');
    const exact = res.concat(gone).some(r => P.norm(r.t) === P.norm(q) || (r.ja && r.ja === q));
    if (!exact && !hasJa(q) && !P.lookup(q)) html += group('辞書に無いタグ', tagBtn(q, '', { raw: true, note: 'このまま使う' }));
    return html + danHtml(q);
  }
  // Danbooru で探す（辞書に無いキャラ・作品・絵師など）。選ぶと登録の画面を開く
  let DAN = { q: '', items: null, busy: false, error: '' };
  const DAN_CAT = { character: 'キャラ', series: '作品', style: '作家', other: '' };
  function danHtml(q) {
    if (!S.online) return '';
    if (DAN.q !== q || (!DAN.items && !DAN.busy && !DAN.error)) return `<div class="dan"><button class="btn sm" data-dan="${esc(q)}">「${esc(q)}」を Danbooru で探す</button></div>`;
    if (DAN.busy) return '<p class="empty">Danbooru で探しています…</p>';
    if (DAN.error) return `<p class="empty">${esc(DAN.error)} <button class="link" data-dan="${esc(q)}">もう一度</button></p>`;
    const items = DAN.items.filter(it => okTag(it.t));
    if (!items.length) return '<p class="empty">Danbooru にも見つかりませんでした。</p>';
    const btn = it => {
      const known = !!P.lookup(it.t);
      const note = [DAN_CAT[it.cat], fmtCount(it.count), known ? '辞書にあり' : ''].filter(Boolean).join('・');
      return tagBtn(it.t, (known && P.jaLabel(it.t)) || it.ja || it.t, { note, own: P.isOwn(it.t), dan: true });
    };
    // 絵師は作例のサムネを添える（全年齢・評価の高い順に3枚）
    const arts = items.filter(it => it.cat === 'style').slice(0, 8), rest = items.filter(it => !arts.includes(it));
    let h = '';
    if (arts.length) {
      setTimeout(() => arts.forEach(it => loadSamp(it.t)));
      h += `<div class="group"><h3>Danbooru の作家（絵師） <small>作例付き・辞書に無いタグは登録してから入ります</small></h3><div class="dan-arts">`
        + arts.map(it => `<div class="dan-art">${btn(it)}<div class="dan-th" data-samp="${esc(it.t)}">${sampHtml(it.t)}</div></div>`).join('') + '</div></div>';
    }
    if (rest.length) h += group('Danbooru の検索結果', rest.map(btn).join(''), '辞書に無いタグは登録してから入ります');
    return h;
  }
  // ── 画風セット：作家タグと強さの組み合わせに名前を付けて保存し、まとめて差し替える ──
  const wLabel = i => P.round(i.w) === 1 ? i.t : `${i.t} ${P.fmtW(i.w)}`;
  function styleSetsHtml() {
    const cur = S.pos.filter(i => P.isArtist(i.t)), sets = S.lib.stylesets;
    if (!sets.length && !cur.length) {
      return '<div class="group"><h3>画風セット</h3><p class="note">作家（絵師）タグを入れると、組み合わせと強さに名前を付けて保存できます。作家は上の検索欄から Danbooru で探せます。</p></div>';
    }
    const same = x => x.items.length === cur.length && x.items.every(a => cur.some(b => b.t === a.t && P.round(b.w) === P.round(a.w)));
    const chip = x => `<span class="pchip user ${same(x) ? 'on' : ''}" data-sset="${esc(x.id)}" role="button" tabindex="0" title="${esc(x.items.map(wLabel).join(', '))}">${esc(x.name)}<span class="x" data-delsset="${esc(x.id)}" role="button" aria-label="${esc(x.name)} を削除">✕</span></span>`;
    return `<div class="group"><h3>画風セット <small>作家タグと強さの組み合わせ・押すと差し替え</small></h3><div class="ssets">${sets.map(chip).join('')}`
      + `${cur.length ? '<button class="pchip" data-ssave>＋ 今の作家タグを保存</button>' : ''}</div>`
      + `${cur.length ? `<p class="note">今の作家タグ：${esc(cur.map(wLabel).join('、'))}（強さはタグの長押しで変えられます）</p>` : ''}</div>`;
  }
  function applyStyleSet(x) {
    S.pos = S.pos.filter(i => !P.isArtist(i.t)).concat(x.items.map(i => Object.assign({}, i)));
    x.items.forEach(i => markArtist(i.t, true));
    renderPrompt(); renderPalette();
    toast(`画風セット「${x.name}」に差し替えました`, 4000, { label: '元に戻す', fn: undo });
  }
  function saveStyleSet() {
    const cur = S.pos.filter(i => P.isArtist(i.t));
    if (!cur.length) { toast('作家タグが入っていません'); return; }
    openPick('画風セットとして保存', `<p class="note">${esc(cur.map(wLabel).join('、'))}</p><form class="row" id="ssForm"><input class="input" id="ssName" placeholder="セットの名前（例：水彩風）" required><button class="btn primary" type="submit">保存</button></form>`, () => false);
    $('#ssForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const name = $('#ssName').value.trim(); if (!name) return;
      const items = cur.map(x => ({ t: x.t, w: x.w }));
      const old = S.lib.stylesets.find(x => x.name === name);
      if (old) old.items = items; else S.lib.stylesets.push({ id: 's' + Date.now().toString(36), name, items });
      libChanged(); renderPalette(); $('#dlgPick').close(); toast(old ? `「${name}」を上書きしました` : `「${name}」を保存しました`);
    });
    setTimeout(() => $('#ssName').focus(), 30);
  }
  const SAMP = {};
  function sampHtml(t) {
    const v = SAMP[t];
    if (!v || v === 'busy') return '<span class="dan-ld">作例を読み込み中…</span>';
    if (v === 'err' || !v.length) return '<span class="dan-ld">作例なし</span>';
    return v.map(p => `<img src="${esc(Api.danImageUrl(p.thumb))}" alt="" loading="lazy">`).join('');
  }
  async function loadSamp(t) {
    if (SAMP[t]) return;
    SAMP[t] = 'busy';
    try { SAMP[t] = (await Api.danSamples(t)).items || []; } catch (e) { SAMP[t] = 'err'; }
    $$('[data-samp]').forEach(el => { if (el.dataset.samp === t) el.innerHTML = sampHtml(t); });
  }
  async function searchDanbooru(q) {
    DAN = { q, items: null, busy: true, error: '' }; renderPalette();
    try { DAN.items = (await Api.danbooru(q)).items || []; } catch (e) { DAN.error = e.message; }
    DAN.busy = false;
    if (S.q.trim() === q) renderPalette();
  }
  // 今見えている小分けに印を付ける
  function markSub() {
    const pal = $('#palette'), nav = pal.querySelector('.subnav'); if (!nav) return;
    let cur = 0;
    pal.querySelectorAll('.subg').forEach((g, i) => { if (g.offsetTop - nav.offsetHeight - 24 <= pal.scrollTop) cur = i; });
    if (pal.scrollTop && pal.scrollTop + pal.clientHeight >= pal.scrollHeight - 2) cur = subGoal != null ? subGoal : cur;
    if (nav.dataset.cur === String(cur)) return;
    nav.dataset.cur = cur;
    nav.querySelectorAll('.subj').forEach((b, i) => b.classList.toggle('on', i === cur));
    const b = nav.children[cur];
    if (b.offsetLeft < nav.scrollLeft + 12 || b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth - 12) nav.scrollTo({ left: b.offsetLeft - 40, behavior: 'smooth' });
  }
  let subGoal = null;  // 押して移動した小分け。最後のほうの小分けは先頭まで動かせないので、押したものを優先する
  // 選択状態だけを付け直す（並べ直さないので、スクロール位置が保たれる）
  function markPalette() {
    const pm = new Map(S.pos.map(i => [i.t, i])), nm = new Map(S.neg.map(i => [i.t, i]));
    $$('#palette .tag').forEach(b => {
      const en = b.dataset.en, it = pm.get(en) || nm.get(en);
      b.classList.toggle('pos', pm.has(en)); b.classList.toggle('neg', nm.has(en)); b.classList.toggle('faved', S.lib.favs.includes(en));
      let wb = b.querySelector('.wb');
      if (it && P.round(it.w) !== 1) { if (!wb) { wb = document.createElement('span'); wb.className = 'wb'; b.appendChild(wb); } wb.textContent = P.fmtW(it.w); }
      else if (wb) wb.remove();
    });
    markSub();
  }

  // ── 選択中のタグ ──
  // タップ＝外す（元に戻せる）、長押し・右クリック＝強さや並べ替えなどの操作
  const FINE = matchMedia('(pointer: fine)').matches;
  let chipLp = null, chipLpAt = 0, chipSkip = false;
  document.addEventListener('pointerdown', e => {
    chipSkip = false;
    const c = e.target.closest('.chip[data-t]'); if (!c || e.button > 0 || e.target.closest('[data-wd]')) return;
    clearTimeout(chipLp && chipLp.timer);
    chipLp = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      chipLp = null; chipLpAt = Date.now(); chipSkip = true;
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* 無視 */ }
      openTag(c.dataset.type, c.dataset.t);
    }, 450) };
  });
  const chipLpCancel = () => { if (chipLp) { clearTimeout(chipLp.timer); chipLp = null; } };
  document.addEventListener('pointermove', e => { if (chipLp && Math.hypot(e.clientX - chipLp.x, e.clientY - chipLp.y) > 10) chipLpCancel(); });
  ['pointerup', 'pointercancel', 'dragstart', 'scroll'].forEach(ev => document.addEventListener(ev, chipLpCancel, true));
  document.addEventListener('contextmenu', e => {
    const c = e.target.closest('.chip[data-t]'); if (!c) return;
    e.preventDefault(); chipLpCancel();
    if (Date.now() - chipLpAt > 1000) openTag(c.dataset.type, c.dataset.t);
  });
  // − ＋ で強さを 0.1 ずつ（0〜2）
  function stepW(type, t, dir) {
    const it = S[type].find(x => x.t === t); if (!it) return;
    const w = Math.min(2, Math.max(0, P.round(Math.round((it.w + dir * 0.1) * 10) / 10)));
    if (w === it.w) return;
    it.w = w; coalesce = true; renderPrompt();
  }
  function removeChip(type, t) {
    if (!S[type].some(x => x.t === t)) return;
    dropItem(type, t);
    renderPrompt(); renderLoraItems();
    toast('', 3500, { label: '元に戻す', fn: undo });
  }
  // 辞書に無いタグ。LoRA の呼び出しワードと、用意してあるネガティブのセットの語は数えない
  function isUnknown(it) {
    if (P.dictState !== 'ready' || P.isLora(it) || P.isGroup(it) || P.lookup(it.t)) return false;
    const k = P.norm(it.t);
    if (NEGSETS.some(x => x.neg.some(t => P.norm(t) === k))) return false;
    if (NEG_KNOWN.has(k)) return false;
    return !S.pos.some(x => P.isLora(x) && P.norm(catEntry('l', P.loraName(x.t)).trig || '') === k);
  }
  const unknownTags = () => Array.from(new Set(S.pos.concat(S.neg).filter(isUnknown).map(i => i.t)));
  const groupLabel = t => P.groupOpts(t).map(x => P.jaLabel(x) || x).join(' / ');
  let clashing = new Set();  // 食い違っているタグ
  function chipHtml(it, type, drag) {
    const lora = P.isLora(it), grp = P.isGroup(it), no = isUnknown(it);
    const ja = lora || grp ? '' : P.jaLabel(it.t);
    const label = lora ? P.loraName(it.t) : grp ? groupLabel(it.t) : ja || it.t;
    const w = P.round(it.w) === 1 ? '' : P.fmtW(it.w);
    const sub = ja && S.prefs.en ? `<span class="e">${esc(it.t)}</span>` : '';
    if (drag && S.wmode && !grp) {
      // 強さを変えるモード：ボタンの入れ子を避けて span にし、− ＋ を両端に付ける
      return `<span class="chip wm ${type === 'neg' ? 'neg' : ''} ${lora ? 'lora' : ''} ${no ? 'no' : ''}" data-t="${esc(it.t)}" data-type="${type}" title="${esc(it.t)}">`
        + `<button class="wd" data-wd="-1" aria-label="弱く">−</button><span class="t">${esc(label)}</span>${sub}`
        + `<span class="w">${P.fmtW(it.w)}</span><button class="wd" data-wd="1" aria-label="強く">＋</button></span>`;
    }
    return `<button class="chip ${type === 'neg' ? 'neg' : ''} ${lora ? 'lora' : ''} ${grp ? 'grp' : ''} ${no ? 'no' : ''} ${clashing.has(it.t) ? 'clash' : ''}" data-t="${esc(it.t)}" data-type="${type}"${drag && FINE ? ' draggable="true"' : ''} title="${esc(lora ? 'LoRA ' + label : grp ? 'ランダム枠：' + it.t : it.t)}">${grp ? '<span class="dice" aria-label="ランダム枠">🎲</span>' : ''}${no ? '<span class="qm" aria-label="辞書に無いタグ">?</span>' : ''}<span class="t">${esc(label)}</span>${sub}${w ? `<span class="w">${w}</span>` : ''}</button>`;
  }
  const buildPos = () => P.build(S.pos, S.opt);
  const buildNeg = () => P.build(S.neg, Object.assign({}, S.opt, { brk: false }));
  const negOpen = () => (S.negOpen == null ? !mobile() : S.negOpen);
  // 参照している絵（画風・元の画像）。押すと強さを変えられる
  function refsHtml() {
    const chip = (k, src, name, w) => `<button class="chip ref" data-ref="${k}"><img src="${esc(src)}" alt="">${name}<span class="w">${P.fmtW(w)}</span></button>`;
    return (S.style ? chip('style', S.style.file ? Api.imageUrl(S.style.file, true) : S.style.image, '画風', S.style.weight) : '')
      + (S.i2i ? chip('i2i', Api.imageUrl(S.i2i.file, true), '元の画像', S.i2i.denoise) : '');
  }
  function renderRefs() { const h = refsHtml(), el = $('#refs'); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } }
  function renderChips() {
    const pos = P.ordered(S.pos, S.opt.sort), neg = P.ordered(S.neg, S.opt.sort), open = negOpen();
    const box = $('#words'), top = box.scrollTop;
    $('#chipsP').innerHTML = pos.length ? pos.map(i => chipHtml(i, 'pos', true)).join('') : '<span class="empty">タグを押すと、ここに並びます</span>';
    $('#chipsN').innerHTML = open ? neg.map(i => chipHtml(i, 'neg', true)).join('') : '';
    $('#negFold').hidden = !neg.length;
    $('#negFold').textContent = `ネガティブ ${neg.length} ${open ? '▴' : '▾'}`;
    $('#negFold').setAttribute('aria-expanded', String(open));
    renderRefs(); box.scrollTop = top;
    const un = unknownTags().length;
    $$('[data-unknown]').forEach(b => { b.hidden = !un; b.textContent = `未登録 ${un}`; });
    $('#composer').classList.toggle('wmode', !!S.wmode);
    $('.wdone').hidden = !S.wmode;
    gwFit();
  }
  // ── 選んだタグの欄の伸び縮み ──
  // 隠れているタグがあるとき、押すか、下へなぞると広がる。タグの画面では一覧を、横に広い画面では設定を押し下げる。
  // 縦の生成の画面は、はじめから欄を広くとってあるので動かさない
  // タグの画面では好きな高さで止められ、閉じるまでその高さを保つ（want：広げておきたいか、user：止めた高さ。0 なら中身に合わせる）。
  // v が今の大きさ、a が元の大きさ、b がいちばん広げた大きさ。横に広い画面では、設定を押し下げた量で数える
  const GW = { open: false, want: load('grow', {}).want || false, user: load('grow', {}).user || 0, drag: false, v: 0, a: 0, b: 0, vel: 0, raf: 0, g: null };
  const wordsClipped = () => { const w = $('#words'); return (S.view === 'tags' || !mobile()) && w.scrollHeight > w.clientHeight + 4; };
  function gwMeasure() {
    const app = $('#app'), had = app.classList.contains('grown'), keep = ['#words', '#palette', '#cats'].map(s => [$(s), $(s).scrollTop]), pt = app.style.getPropertyValue('--pt');
    app.classList.remove('grown');
    if (mobile()) {
      GW.a = $('#composer').offsetHeight;
      app.classList.add('grown', 'measure'); app.style.setProperty('--pt', 1);
      GW.b = Math.min($('#composer').offsetHeight, Math.round(innerHeight / 2 - $('#composer').getBoundingClientRect().top));   // 画面の半分まで
      app.classList.remove('measure'); if (pt) app.style.setProperty('--pt', pt); else app.style.removeProperty('--pt');
    } else { GW.a = 0; GW.b = wordsClipped() ? $('#genDock').offsetHeight : 0; }
    app.classList.toggle('grown', had); keep.forEach(([el, y]) => { el.scrollTop = y; });
  }
  const gwKeep = () => { if (mobile()) save('grow', { want: GW.want, user: GW.user }); };
  const gwTo = () => (!GW.open ? GW.a : mobile() && GW.user ? Math.min(GW.b, Math.max(GW.user, GW.a + 70)) : GW.b);
  function gwSet(v) {
    const app = $('#app'), rest = !GW.open && !GW.drag && v <= GW.a + .5, was = app.classList.contains('grown');
    GW.v = v;
    if (rest) ['--ph', '--pp', '--pt'].forEach(k => app.style.removeProperty(k));
    else {
      app.style.setProperty('--ph', v + 'px'); app.style.setProperty('--pp', Math.max(0, GW.b - v) + 'px');
      app.style.setProperty('--pt', GW.b > GW.a ? Math.min(1, Math.max(0, (v - GW.a) / Math.min(120, GW.b - GW.a))) : 1);
    }
    if (was === rest) app.classList.toggle('grown', !rest);
  }
  // ばねのように、今の速さを引き継いで落ち着かせる
  function gwRun() {
    cancelAnimationFrame(GW.raf);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { GW.vel = 0; gwSet(gwTo()); return; }
    let last = 0;
    const step = now => {
      const dt = last ? Math.min(.032, (now - last) / 1000) : .016, to = gwTo(); last = now;
      GW.vel += (-560 * (GW.v - to) - 47 * GW.vel) * dt;
      const v = GW.v + GW.vel * dt;
      if (Math.abs(v - to) < 1 && Math.abs(GW.vel) < 30) { GW.vel = 0; gwSet(to); return; }
      gwSet(Math.min(Math.max(v, Math.min(GW.a, to)), Math.max(GW.b, to))); GW.raf = requestAnimationFrame(step);
    };
    GW.raf = requestAnimationFrame(step);
  }
  function gwBegin() {
    if (!$('#app').classList.contains('grown')) { gwMeasure(); GW.v = GW.a; GW.vel = 0; }
    return GW.b > GW.a + 4;
  }
  function growWords(on, now) {
    if (on ? GW.open || !wordsClipped() || !gwBegin() : !GW.open && !$('#app').classList.contains('grown')) return;
    GW.open = on; GW.drag = false;
    if (now) { cancelAnimationFrame(GW.raf); GW.vel = 0; gwSet(gwTo()); } else gwRun();
  }
  // 自分で広げた・たたんだとき。次にタグの画面を開いたときも同じにする
  function gwAsk(on) { GW.want = on; if (!on) GW.user = 0; gwKeep(); growWords(on); }
  // タグが増えた・減ったときは、中身に合わせて大きさを直す。広げておきたいのに入りきっていたときは、あふれた時点で広げる
  function gwFit() {
    if (GW.drag) return;
    if (!GW.open) { if (GW.want && S.view === 'tags' && !searching()) growWords(true); return; }
    gwMeasure(); if (mobile() && GW.b <= GW.a + 4) GW.open = false;
    gwRun();
  }
  // 入力中はキーボードで狭くなるので、欄を小さくしておく
  const searching = () => mobile() && document.activeElement === $('#search');
  function gwStart(e) {
    const t = e.touches[0], z = e.target.closest('#words') ? 'words' : 'head';
    GW.g = e.touches.length === 1 ? { z, x: t.clientX, y: t.clientY, on: null } : null;
  }
  function gwMove(e) {
    const g = GW.g; if (!g || g.on === false || !e.cancelable) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y, w = $('#words');
    if (g.on === null) {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      g.on = false;
      if (Math.abs(dx) > Math.abs(dy)) return;
      const wider = dy > 0;
      if (!GW.open) {
        if (!wordsClipped()) return;
        // 続きを見ようとして上へなぞったときも広げる
        if (!wider) { e.preventDefault(); gwAsk(true); return; }
        if (!gwBegin()) return;
      } else if (g.z === 'words' && (wider ? w.scrollTop > 0 || GW.v >= GW.b - 1 : w.scrollTop + w.clientHeight < w.scrollHeight - 1)) return;
      cancelAnimationFrame(GW.raf); Object.assign(g, { on: true, v0: GW.v, y0: t.clientY, ly: t.clientY, lt: e.timeStamp }); GW.drag = true; GW.vel = 0;
    }
    e.preventDefault();
    const v = g.v0 + t.clientY - g.y0, dt = (e.timeStamp - g.lt) / 1000;
    if (dt > 0) { GW.vel = GW.vel * .4 + (t.clientY - g.ly) / dt * .6; g.ly = t.clientY; g.lt = e.timeStamp; }
    gwSet(Math.min(GW.b, Math.max(GW.a, v)));
  }
  function gwEnd(e) {
    const g = GW.g; GW.g = null; if (!g || !g.on) return;
    if (e.timeStamp - g.lt > 90) GW.vel = 0;
    GW.drag = false;
    if (mobile()) {   // 離した高さで止める。ほとんど閉じていれば閉じ、ほとんど開いていれば中身に合わせる
      const to = GW.v + GW.vel * .12;
      GW.open = to > GW.a + 45; GW.user = GW.open && to < GW.b - 14 ? Math.round(Math.max(to, GW.a + 70)) : 0;
      GW.want = GW.open; gwKeep();
    } else {
      const by = (GW.v - g.v0) / (GW.b - GW.a);
      GW.open = Math.abs(GW.vel) > 220 ? GW.vel > 0 : Math.abs(by) > .15 ? by > 0 : GW.v > (GW.a + GW.b) / 2;
    }
    gwRun();
  }
  {
    const touch = e => e.pointerType === 'touch' || e.pointerType === 'pen';
    const box = $('#composer');
    box.addEventListener('touchstart', gwStart, { passive: true }); box.addEventListener('touchmove', gwMove, { passive: false });
    box.addEventListener('touchend', gwEnd); box.addEventListener('touchcancel', gwEnd);
    // 広げるための一押しでは、タグを外さない。マウスはホイールで足りるので、指とペンのときだけ
    $('#words').addEventListener('click', e => {
      if (GW.open || !touch(e) || S.wmode || e.target.closest('#negFold') || $('dialog[open]') || !wordsClipped()) return;
      e.preventDefault(); e.stopPropagation(); gwAsk(true);
    }, true);
    $('#wordsShrink').addEventListener('click', () => gwAsk(false));
    $('#search').addEventListener('focus', () => { if (mobile()) growWords(false); });
    $('#search').addEventListener('blur', () => setTimeout(gwFit, 60));
    window.addEventListener('resize', gwFit);
  }
  function renderOut() {
    const n = [['P', buildPos()], ['N', buildNeg()]].map(([k, s]) => {
      $('#out' + k).textContent = s || '—';
      const c = P.estimateTokens(s), el = $('#tok' + k);
      el.textContent = `約 ${c} トークン`;
      el.title = '75 トークンごとに区切って処理されます（目安）';
      el.classList.toggle('over', c > 75);
      return c;
    });
    $('#posCount').textContent = `${S.pos.length} 語`;
    $('#tokAll').textContent = `ポジティブ ${S.pos.length} 語・約 ${n[0]} トークン／ネガティブ ${S.neg.length} 語`;
  }
  function renderPrompt() {
    const na = P.takeNewArtists();
    if (na.length) { S.lib.artists = Array.from(new Set(S.lib.artists.concat(na))); libChanged(); }
    trackUndo();
    renderWarn(); renderCats(); markPalette(); renderChips(); renderOut(); renderGen(); persistPrompt();
    syncUndo(); renderNegsets();
  }

  // 食い違うタグの組み合わせ
  function renderWarn() {
    const lbl = t => `「${P.jaLabel(t) || t}」`;
    const cs = P.conflicts(S.pos, S.neg);
    clashing = new Set(cs.flatMap(c => c.tags));
    const msgs = cs.map(c => esc(c.kind === 'posneg'
      ? `${lbl(c.tags[0])}がポジティブとネガティブの両方に入っています`
      : `${c.tags.map(lbl).join('と')}が同時に入っています`)).map(m => `<div>${m}</div>`);
    // 画風の参照の準備ができていないときは、ここから準備の画面を開ける
    if (S.style && ipaNoteHtml()) msgs.unshift(`<button data-ref="style">${S.ipa.download && S.ipa.download.running ? '画風の参照を準備しています…' : '画風の参照には準備が必要です'}</button>`);
    $$('[data-warn]').forEach(el => { el.hidden = !msgs.length; el.innerHTML = msgs.join(''); });
  }

  // 並べ替え：表示順で隣と入れ替える。「最適な順序」がオンだとカテゴリをまたげない
  function moveTo(type, t, target, after) {
    const disp = P.ordered(S[type], S.opt.sort);
    const it = disp.find(x => x.t === t); if (!it || t === target) return false;
    const rest = disp.filter(x => x.t !== t);
    let j = target == null ? -1 : rest.findIndex(x => x.t === target);
    if (j < 0) return false;
    rest.splice(after ? j + 1 : j, 0, it);
    if (S.opt.sort && JSON.stringify(P.ordered(rest, true).map(x => x.t)) === JSON.stringify(disp.map(x => x.t))) {
      toast('「最適な順序に並べ替え」がオンなので、同じカテゴリの中でだけ動かせます', 3500);
      return false;
    }
    S[type] = rest; renderPrompt();
    return true;
  }
  function moveBy(type, t, dir) {
    const disp = P.ordered(S[type], S.opt.sort), i = disp.findIndex(x => x.t === t), j = i + dir;
    if (i < 0 || j < 0 || j >= disp.length) return;
    moveTo(type, t, disp[j].t, dir > 0);
  }
  let dragChip = null;
  ['#chipsP', '#chipsN'].forEach(id => {
    const box = $(id);
    box.addEventListener('dragstart', e => {
      const c = e.target.closest('.chip[data-t]'); if (!c) return;
      dragChip = { t: c.dataset.t, type: c.dataset.type };
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', c.dataset.t); } catch (er) { /* 無視 */ }
      c.classList.add('dragging');
    });
    box.addEventListener('dragend', () => { dragChip = null; $$('.chip.dragging, .chip.drop-l, .chip.drop-r').forEach(c => c.classList.remove('dragging', 'drop-l', 'drop-r')); });
    box.addEventListener('dragover', e => {
      const c = e.target.closest('.chip[data-t]');
      if (!dragChip || !c || c.dataset.type !== dragChip.type) return;
      e.preventDefault();
      const r = c.getBoundingClientRect(), after = e.clientX > r.left + r.width / 2;
      $$('.chip.drop-l, .chip.drop-r').forEach(x => x.classList.remove('drop-l', 'drop-r'));
      c.classList.add(after ? 'drop-r' : 'drop-l');
    });
    box.addEventListener('drop', e => {
      const c = e.target.closest('.chip[data-t]');
      if (!dragChip || !c || c.dataset.type !== dragChip.type) return;
      e.preventDefault();
      const r = c.getBoundingClientRect();
      moveTo(dragChip.type, dragChip.t, c.dataset.t, e.clientX > r.left + r.width / 2);
    });
  });

  // 押したタグを入れる・外す。type は入れたい側
  function pressTag(en, type) {
    const inPos = S.pos.some(x => x.t === en), inNeg = S.neg.some(x => x.t === en);
    if ((type === 'pos' && inPos) || (type === 'neg' && inNeg)) {
      S[type] = S[type].filter(x => x.t !== en);
    } else {
      const other = type === 'pos' ? 'neg' : 'pos';
      const prev = S[other].find(x => x.t === en);
      S[other] = S[other].filter(x => x.t !== en);
      S[type].push({ t: en, w: prev ? prev.w : 1 });
    }
    renderPrompt();
    const w = $('#words'), c = $$('#words .chip[data-t]').find(x => x.dataset.t === en && x.dataset.type === type);
    if (c) { const r = c.getBoundingClientRect(), b = w.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) w.scrollBy({ top: r.top - b.top - (b.height - r.height) / 2, behavior: 'smooth' }); }
  }
  function defaultType(en) {
    if (S.cat === 'fav' || S.q.trim()) { const i = P.lookup(en); return i && i.cat === 'negative' ? 'neg' : 'pos'; }
    return catOf(S.cat) && catOf(S.cat).negative ? 'neg' : 'pos';
  }

  // ── プリセット ──
  // 絵は、同じタグで作ったいちばん新しい絵を使う
  function presetPic(p) {
    if (p.img) return p.img;
    const want = new Set(p.pos.map(x => P.norm(typeof x === 'string' ? x : x.t)));
    let best = '', score = .6;
    S.gal.concat(S.recent).forEach(r => {
      const have = r.items && r.items.pos ? r.items.pos.map(x => P.norm(x.t)) : []; if (!have.length) return;
      const n = have.filter(t => want.has(t)).length, v = n / (want.size + have.length - n);
      if (v > score) { score = v; best = r.file; }
    });
    return best;
  }
  function renderPresets() {
    if (!$('#dlgPresets').open) return;
    $('#presets').innerHTML = S.lib.presets.map(p => {
      const f = presetPic(p);
      return `<div class="card"><button data-upreset="${esc(p.id)}"><span class="im">${f ? `<img src="${esc(Api.imageUrl(f, true))}" alt="" loading="lazy">` : `<i>${esc(p.name.slice(0, 1))}</i>`}</span><b>${esc(p.name)}</b><small>${p.pos.length} 語</small></button><button class="del" data-delpreset="${esc(p.id)}" aria-label="${esc(p.name)} を削除">${ic('x')}</button></div>`;
    }).join('') || '<p class="empty">プリセットはまだありません。</p>';
  }
  function applyPreset(pos, neg, name) {
    S.pos = pos.map(x => (typeof x === 'string' ? { t: x, w: 1 } : Object.assign({}, x)));
    S.neg = neg.map(x => (typeof x === 'string' ? { t: x, w: 1 } : Object.assign({}, x)));
    renderPrompt();
    toast(`「${name}」を読み込みました`, 5000, { label: '元に戻す', fn: undo });
  }

  // ── ネガティブのセット ──
  const NEG_BASE = ['worst quality', 'low quality', 'lowres', 'bad anatomy', 'bad hands', 'extra fingers', 'missing fingers', 'text', 'watermark', 'signature', 'jpeg artifacts'];
  const NEGSETS = [
    { id: 'n-basic', name: '基本', neg: NEG_BASE },
    { id: 'n-real', name: '実写用', neg: ['worst quality', 'low quality', 'lowres', 'anime', 'cartoon', 'illustration', 'drawing', 'painting', '3d render', 'cgi', 'bad anatomy', 'bad hands', 'deformed', 'extra fingers', 'text', 'watermark'] },
  ];
  // 以前用意していたセットの語。プロンプトに残っていても「未登録」にはしない
  const NEG_KNOWN = new Set(['loli', 'child', 'chibi', 'score_6', 'score_5', 'score_4'].map(P.norm));
  const negsetById = id => NEGSETS.concat(S.lib.negsets).find(x => x.id === id);
  const negItems = list => list.map(x => (typeof x === 'string' ? { t: x, w: 1 } : Object.assign({}, x)));
  const negKey = list => negItems(list).map(i => P.norm(i.t) + ':' + P.round(i.w)).sort().join('|');
  const sameNeg = list => negKey(list) === negKey(S.neg);
  function renderNegsets() {
    const el = $('#negsets'); if (!el) return;
    const chip = (x, user) => `<span class="pchip ${user ? 'user' : ''} ${sameNeg(x.neg) ? 'on' : ''}" data-negset="${esc(x.id)}" role="button" tabindex="0" title="${esc(negItems(x.neg).map(i => i.t).join(', '))}">${esc(x.name)}${user ? `<span class="x" data-delneg="${esc(x.id)}" role="button" aria-label="${esc(x.name)} を削除">✕</span>` : ''}</span>`;
    el.innerHTML = NEGSETS.map(x => chip(x, false)).join('') + S.lib.negsets.map(x => chip(x, true)).join('');
  }
  function applyNegset(x, quiet) {
    S.neg = negItems(x.neg);
    if (S.gen.model) { const o = Object.assign({}, S.lib.models[S.gen.model] || {}); o.neg = x.id; S.lib.models[S.gen.model] = o; libChanged(); }
    renderPrompt();
    if (!quiet) toast(`ネガティブを「${x.name}」にしました`, 4000, { label: '元に戻す', fn: undo });
  }

  // ── 汎用の選択ダイアログ ──
  let pickHandler = null;
  function openPick(title, html, handler) {
    $('#pickTitle').textContent = title; $('#pickBody').innerHTML = html; pickHandler = handler;
    if (!$('#dlgPick').open) $('#dlgPick').showModal();
  }
  $('#pickBody').addEventListener('click', e => { if (pickHandler && pickHandler(e)) $('#dlgPick').close(); });
  $('#pickBody').addEventListener('submit', e => e.preventDefault());

  // ── ライブラリ（足したタグ・プリセット・カテゴリなど）の同期 ──
  let libTimer = null;
  function libChanged() {
    S.lib.updated = Date.now();
    save('lib', S.lib);
    renderPresets();
    clearTimeout(libTimer);
    libTimer = setTimeout(() => { if (S.online) Api.saveLibrary(S.lib).catch(() => {}); }, 800);
  }
  async function syncLibrary() {
    try {
      const remote = await Api.library();
      if (remote && remote.updated > S.lib.updated) {
        S.lib = Object.assign({ mytags: {}, presets: [], cats: [], hidden: [], models: {}, negsets: [], notes: {}, kinds: {}, favs: [] }, remote);
        if (!Array.isArray(S.lib.hidden)) S.lib.hidden = [];
        fixLib(); renderNegsets();
        P.setHidden(S.lib.hidden); P.setArtists(S.lib.artists);
        save('lib', S.lib); indexMyTags(); renderPresets(); renderCats(); renderPalette(); renderPrompt();
      } else if (S.lib.updated > ((remote && remote.updated) || 0)) {
        await Api.saveLibrary(S.lib);
      }
    } catch (e) { /* つながらないときは同期しない */ }
  }

  // ── 登録する・直す ──
  // 登録は1個でもまとめてでも同じ画面。行ごとに 日本語名・カテゴリ・小分け（キャラクターは作品）を決める
  let REG = null;
  const regCats = () => CATS.filter(c => S.prefs.adult || !c.adult);
  const seriesName = k => P.jaLabel(k) || k;
  function placeText(r) {
    const c = P.CAT[r.cat] || P.CAT.other;
    const sub = r.cat === 'character' ? (r.sub ? r.sja || seriesName(r.sub) : 'その他の作品') : r.sub || '';
    return c.name + (sub ? ' › ' + sub : '');
  }
  const seriesList = () => P.seriesGroups(true).filter(g => g.series).map(g => [g.series.key, g.series.ja || g.series.t]);
  // 作品を決める。辞書に無い作品は、キャラクターと一緒に名前も控えておく（作品の見出しはその名前で作る）
  function setSeries(r, key, name) { r.sub = key; r.sja = !key || P.isSeries(key) ? '' : name || key; r.touched = true; }
  function typeSeries(r, text) {
    r.typed = text;
    const n = text.trim(), hit = seriesList().find(x => x[1] === n || x[0] === P.norm(n));
    if (hit) setSeries(r, hit[0], hit[1]); else setSeries(r, P.norm(n), n);
  }
  function placeHtml(r, i) {
    const c = CATS.find(x => x.id === r.cat) || {};
    let h = `<div class="field"><div class="lab">カテゴリ</div><div class="rgrid">${regCats().map(x => `<button type="button" class="btn sm ${x.id === r.cat ? 'on' : ''}" data-rc="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div></div>`;
    if (r.cat === 'character') {
      const list = seriesList();
      if (r.sub && !list.some(x => x[0] === r.sub)) list.unshift([r.sub, r.sja || r.sub]);
      h += `<div class="field"><label for="rs${i}">作品</label><select class="input" id="rs${i}" data-rs><option value="">その他の作品</option><option value="+" ${r.typing ? 'selected' : ''}>一覧に無い作品を入力する</option>${list.map(([k, n]) => `<option value="${esc(k)}" ${k === r.sub && !r.typing ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`
        + (r.typing ? `<input class="input" id="rn${i}" data-rn value="${esc(r.typed || '')}" placeholder="作品名（日本語でも英語でも）" aria-label="作品名" autocomplete="off">` : '')
        + (r.look ? `<p class="note">${r.look === 'busy' ? 'Danbooru で作品を調べています…' : 'Danbooru で見つかった作品を入れました。違うときは選び直してください。'}</p>` : '') + '</div>';
      return h;
    }
    const subs = (c.subs || []).map(x => [x, x]);
    if (subs.length) h += `<div class="field"><div class="lab">小分け</div><div class="rgrid">${subs.map(([v, n]) => `<button type="button" class="btn sm ${v === r.sub ? 'on' : ''}" data-rsub="${esc(v)}">${esc(n)}</button>`).join('')}</div></div>`;
    return h;
  }
  function pickPlace(e, r) {
    const c = e.target.closest('[data-rc]'), s = e.target.closest('[data-rsub]');
    if (c) {
      if (c.dataset.rc === r.cat) return false;
      r.cat = c.dataset.rc; r.touched = true; r.typing = false;
      r.sub = r.cat === 'character' ? r.ser || '' : r.b && r.cat === r.b.cat ? r.b.sub : P.subOf(r.t, r.cat);
      return true;
    }
    if (s) { r.sub = s.dataset.rsub; r.touched = true; return true; }
    return false;
  }
  function openReg(title, body, foot) {
    $('#regTitle').textContent = title; $('#regBody').innerHTML = body; $('#regFoot').innerHTML = foot;
    if (!$('#dlgReg').open) $('#dlgReg').showModal();
  }
  function openRegister(tags, into) {
    tags = Array.from(new Set(tags)); if (!tags.length) return;
    const rows = tags.map(t => {
      const g = P.guess(t), c = P.CAT[g.cat];
      if (c && c.adult && !S.prefs.adult) { g.cat = 'other'; g.sub = P.subOf(t, 'other'); }
      return { t, on: true, open: false, ja: '', cat: g.cat, sub: g.sub, ser: g.cat === 'character' ? g.sub : '', sja: '', state: S.online ? 'busy' : 'guess', touched: false };
    });
    REG = { rows, into, note: S.online ? 'busy' : 'off' };
    renderRegister();
    if (S.online) lookupRows(REG);
  }
  async function lookupRows(ctx) {
    let items = null;
    try { items = (await Api.danLookup(ctx.rows.map(r => r.t))).items; } catch (e) { ctx.error = e.message; }
    if (REG !== ctx || !$('#dlgReg').open) return;
    ctx.note = items ? 'ok' : 'err';
    const found = new Map((items || []).map(x => [x.t, x]));
    ctx.rows.forEach(r => {
      const x = found.get(r.t);
      r.state = !items ? 'guess' : !x ? 'none' : x.cat === 'other' ? 'guess' : 'sure';
      if (!x) return;
      if (!r.ja && !r.jaTouched) r.ja = x.ja || '';
      if (x.series) { r.ser = P.norm(x.series); r.sja = P.isSeries(r.ser) ? '' : x.series_ja || x.series; }
      if (r.touched || x.cat === 'other') return;
      r.cat = x.cat; r.sub = x.cat === 'character' ? r.ser : x.cat === 'style' ? '作家' : '';
    });
    // 日本語の変換中に作り直すと入力が途切れるので、変換が終わってから出す
    if (regComposing) regLater = true; else renderRegister();
  }
  let regComposing = false, regLater = false;
  $('#dlgReg').addEventListener('compositionstart', () => { regComposing = true; });
  $('#dlgReg').addEventListener('compositionend', () => { regComposing = false; if (regLater) { regLater = false; setTimeout(() => (FIX ? renderFix() : renderRegister())); } });
  const REG_NOTE = {
    busy: 'Danbooru で日本語名と分類を調べています…',
    ok: 'Danbooru で調べた内容を入れました。違うところを直して登録してください。',
    off: 'ホストPCにつながっていないため、分類は英語の語から推測しています。',
    err: 'Danbooru で調べられなかったため、分類は英語の語から推測しています。',
  };
  const REG_STATE = { busy: '', sure: '分類は確定', guess: '分類は推測', none: 'Danbooru に無い語' };
  // 作り直す前の入力位置とスクロールを控え、作り直したあとに戻す
  function regFocus() {
    const f = document.activeElement, keep = f && f.closest && f.closest('#regBody') && f.id ? [f.id, f.selectionStart] : null, top = $('#regBody').scrollTop;
    return () => {
      $('#regBody').scrollTop = top;
      const el = keep && document.getElementById(keep[0]);
      if (el) { el.focus({ preventScroll: true }); if (keep[1] != null && el.setSelectionRange) el.setSelectionRange(keep[1], keep[1]); }
    };
  }
  function renderRegister() {
    if (!REG) return;
    const { rows, into } = REG, many = rows.length > 1, n = rows.filter(r => r.on).length;
    const back = regFocus();
    openReg(many ? `辞書に無いタグ ${rows.length}` : 'タグを登録', `<p class="note">${REG_NOTE[REG.note]}</p>` + rows.map((r, i) =>
      `<div class="reg ${r.on ? '' : 'off'}" data-ri="${i}"><label class="reg-h">${many ? `<input type="checkbox" data-ron id="ro${i}" ${r.on ? 'checked' : ''}>` : ''}<code>${esc(r.t)}</code><span class="reg-s ${r.state}">${REG_STATE[r.state]}</span></label>`
      + `<input class="input" id="rj${i}" data-rj value="${esc(r.ja)}" placeholder="日本語名（空なら英語のまま）" aria-label="${esc(r.t)} の日本語名" autocomplete="off">`
      + `<button type="button" class="reg-p" data-ropen aria-expanded="${r.open}"><span>${esc(placeText(r))}</span><em>${r.open ? '閉じる' : '変える'}</em></button>${r.open ? placeHtml(r, i) : ''}</div>`).join(''),
      `<button type="button" class="btn primary grow" data-rgo ${n ? '' : 'disabled'}>${many ? `${n} 個を登録` : into ? `登録して${into === 'neg' ? 'ネガティブ' : 'プロンプト'}に入れる` : '登録'}</button>`);
    back();
  }
  function saveMine(r) {
    dropMine(r.t);
    const e = [r.t, (r.ja || '').trim() || r.t];
    if (r.sub) e.push(r.sub);
    if (r.cat === 'character' && r.sub && r.sja) e.push(r.sja);
    (S.lib.mytags[r.cat] = S.lib.mytags[r.cat] || []).unshift(e);
    S.lib.hidden = S.lib.hidden.filter(t => P.norm(t) !== P.norm(r.t));
  }
  function doRegister() {
    const before = libSnap(), { rows, into } = REG, ok = rows.filter(r => r.on);
    ok.forEach(r => { saveMine(r); if (r.cat === 'style' && r.sub === '作家') S.lib.artists = Array.from(new Set(S.lib.artists.concat([P.norm(r.t)]))); });
    P.setHidden(S.lib.hidden); P.setArtists(S.lib.artists);
    REG = null; $('#dlgReg').close(); tagsChanged();
    if (into) ok.forEach(r => { if (!S[into].some(x => x.t === r.t)) pressTag(r.t, into); });
    toast(ok.length > 1 ? `${ok.length} 個を登録しました` : `「${P.jaLabel(ok[0].t) || ok[0].t}」を登録しました`, 5000,
      { label: '元に戻す', fn: () => { libBack(before); if (into) undo(); } });
  }
  // 直す：名前と置き場所を変える。もとからあるタグは、変えた分だけを控えておき、いつでも元の設定に戻せる
  let FIX = null;
  function openFix(t) {
    const i = P.lookup(t); if (!i) { openRegister([t]); return; }
    const b = P.base(t), k = P.norm(t), m = Object.values(S.lib.mytags).flat().find(x => P.norm(x[0]) === k);
    FIX = { t: b ? b.t : t, b, ja: P.jaLabel(t), cat: i.cat, sub: i.cat === 'character' ? i.series : i.sub, ser: i.series, sja: (m && m[3]) || '',
      edited: P.isEdited(t) };
    if (FIX.cat === 'character' && !FIX.sub && S.online) lookupSeries(FIX);
    renderFix();
  }
  // 作品の決まっていないキャラクターは、直す画面を開いたときに Danbooru で作品を調べる
  async function lookupSeries(f) {
    f.look = 'busy';
    let x = null;
    try { x = (await Api.danLookup([f.t])).items[0]; } catch (e) { /* 見つからないときは手で選ぶ */ }
    if (FIX !== f) return;
    f.look = '';
    if (x && x.series && f.cat === 'character' && !f.touched) {
      f.ser = P.norm(x.series); setSeries(f, f.ser, x.series_ja || x.series); f.look = 'ok';
    }
    if (regComposing) regLater = true; else renderFix();
  }
  function renderFix() {
    const f = FIX, orig = f.b && f.b.ja !== f.t ? f.b.ja : '', back = regFocus();
    openReg('タグを直す', `<p class="note"><code>${esc(f.t)}</code></p><div class="field"><label for="fixJa">日本語名</label><input class="input" id="fixJa" value="${esc(f.ja)}" placeholder="${orig ? `空なら「${esc(orig)}」` : '空なら英語のまま'}" autocomplete="off"></div>${placeHtml(f, 'f')}`,
      `${f.edited ? '<button type="button" class="btn" data-fixorig>元の設定に戻す</button>' : ''}<button type="button" class="btn primary grow" data-fixsave>保存</button>`);
    back();
  }
  function doFix(orig) {
    const before = libSnap(), f = FIX, b = f.b;
    if (orig) dropMine(f.t);
    else {
      const ja = f.ja.trim(), home = b && (b.cat === 'character' ? b.series : b.sub);
      const same = b && f.cat === b.cat && f.sub === home;   // 置き場所は元のまま
      if (same && (!ja || ja === b.ja)) dropMine(f.t);
      else saveMine(Object.assign({}, f, { ja, sub: same ? '' : f.sub }));
    }
    FIX = null; $('#dlgReg').close(); P.setHidden(S.lib.hidden); tagsChanged();
    toast(orig ? '元の設定に戻しました' : `「${P.jaLabel(f.t) || f.t}」を保存しました`, 5000, { label: '元に戻す', fn: () => libBack(before) });
  }
  $('#dlgReg').addEventListener('close', () => { REG = FIX = null; });
  $('#dlgReg').addEventListener('click', e => {
    if (FIX) {
      if (e.target.closest('[data-fixsave]')) doFix(false);
      else if (e.target.closest('[data-fixorig]')) doFix(true);
      else if (pickPlace(e, FIX)) renderFix();
      return;
    }
    if (!REG) return;
    if (e.target.closest('[data-rgo]')) { doRegister(); return; }
    const el = e.target.closest('[data-ri]'), r = el && REG.rows[+el.dataset.ri]; if (!r) return;
    if (e.target.closest('[data-ropen]')) { r.open = !r.open; renderRegister(); } else if (pickPlace(e, r)) renderRegister();
  });
  $('#dlgReg').addEventListener('input', e => {
    if (e.target.id === 'fixJa' && FIX) { FIX.ja = e.target.value; return; }
    const el = e.target.closest('[data-ri]'), r = REG && el && REG.rows[+el.dataset.ri];
    if (e.target.matches('[data-rn]') && (FIX || r)) {
      typeSeries(FIX || r, e.target.value);
      if (r) el.querySelector('.reg-p span').textContent = placeText(r);
      return;
    }
    if (r && e.target.matches('[data-rj]')) { r.ja = e.target.value; r.jaTouched = true; }
  });
  $('#dlgReg').addEventListener('change', e => {
    const el = e.target.closest('[data-ri]'), r = REG && el && REG.rows[+el.dataset.ri];
    if (e.target.matches('[data-rs]')) { const x = FIX || r; if (!x) return;
      const id = e.target.id.replace('rs', 'rn'), v = e.target.value; x.look = ''; x.typing = v === '+';
      if (x.typing) typeSeries(x, x.typed || ''); else setSeries(x, v, v && e.target.selectedOptions[0].textContent);
      if (FIX) renderFix(); else renderRegister();
      if (x.typing) document.getElementById(id).focus();
      return;
    }
    if (r && e.target.matches('[data-ron]')) { r.on = e.target.checked; renderRegister(); }
  });
  $('#dlgReg').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'fixJa' && !e.isComposing) { e.preventDefault(); doFix(false); } });
  $$('[data-unknown]').forEach(b => b.addEventListener('click', () => openRegister(unknownTags())));

  // ── タグの操作ダイアログ ──
  let tagCtx = null;
  function openTag(type, t, b) {
    const it = type ? S[type].find(x => x.t === t) : { t, w: 1 }; if (!it) return;
    tagCtx = { type, t, b };
    const lora = P.isLora(it), grp = P.isGroup(it), fresh = !type;
    $('#tagWBox').hidden = fresh; $('#tagOps').hidden = fresh; $('#tagAdd').hidden = !fresh;
    $('#tagJa').textContent = lora ? P.loraName(t) : grp ? '🎲 ' + groupLabel(t) : P.jaLabel(t) || t;
    $('#tagEn').textContent = lora ? 'LoRA' : grp ? 'ランダム枠（1枚ごとに1つを選ぶ）' : t;
    $('#tagFlip').hidden = lora;
    const info = lora || grp ? null : P.lookup(t), un = !info && !lora && !grp, gone = !!info && P.isHidden(t);
    $('#tagWhere').hidden = lora || grp;
    $('#tagWhere').innerHTML = un ? '<b>辞書に無いタグです。</b>登録しなくても生成には使えます。'
      : info ? `${esc(placeText({ cat: info.cat, sub: info.cat === 'character' ? info.series : info.sub, sja: info.sja }))}${info.own ? '　<b>自分で足したタグ</b>' : info.edited ? '　<b>直したタグ</b>' : ''}` : '';
    $('#tagReg').hidden = !un; $('#tagEdit').hidden = !info;
    $('#tagDel').textContent = gone ? '一覧に戻す' : '消す'; $('#tagDel').classList.toggle('danger', !gone);
    $('#tagDelNote').hidden = !info;
    $('#tagDelNote').textContent = !info ? '' : gone ? '消したタグです。一覧には出ません。' : info.own ? '消すと辞書から削除されます。' : '消すと一覧に出なくなります。検索から戻せます。';
    $('#tagGroup').hidden = lora || fresh;
    $('#tagFav').hidden = lora || grp;
    $('#tagArtist').hidden = lora || grp;
    $('#tagArtist').textContent = P.isArtist(t) ? '作家タグとして扱うのをやめる' : '作家（絵師）タグとして扱う';
    $('#tagFav').textContent = S.lib.favs.includes(t) ? 'お気に入りから外す' : 'お気に入りに入れる';
    $('#tagGroup').textContent = grp ? 'ランダム枠の候補を編集' : 'ランダム枠にする（1枚ごとに候補から1つを選ぶ）';
    const disp = fresh ? [] : P.ordered(S[type], S.opt.sort), di = disp.findIndex(x => x.t === t);
    $('#tagMove').hidden = disp.length < 2;
    $('#tagMove [data-mv="-1"]').disabled = di <= 0; $('#tagMove [data-mv="1"]').disabled = di >= disp.length - 1;
    $('#tagFlip').textContent = type === 'pos' ? 'ネガティブへ移す' : 'ポジティブへ移す';
    $('#tagFlip').className = 'btn ' + (type === 'pos' ? 'neg' : 'pos');
    $('#tagPre').innerHTML = WPRESETS.map(w => `<button data-w="${w}">${P.fmtW(w)}</button>`).join('');
    syncTagW(it.w);
    $('#dlgTag').showModal();
  }
  function syncTagW(w) {
    $('#tagW').textContent = P.fmtW(w);
    $('#tagRange').value = w;
    $$('#tagPre button').forEach(b => b.classList.toggle('on', P.round(+b.dataset.w) === P.round(w)));
  }
  function setTagW(w) {
    if (!tagCtx) return;
    const it = S[tagCtx.type].find(x => x.t === tagCtx.t); if (!it) return;
    it.w = Math.min(2, Math.max(0, P.round(w)));
    coalesce = true; syncTagW(it.w); renderPrompt();
  }
  $('#tagRange').addEventListener('input', e => setTagW(parseFloat(e.target.value)));
  $('#tagPre').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) setTagW(+b.dataset.w); });
  $('#tagFlip').addEventListener('click', () => {
    const { type, t } = tagCtx, other = type === 'pos' ? 'neg' : 'pos';
    const it = S[type].find(x => x.t === t);
    S[type] = S[type].filter(x => x.t !== t); S[other] = S[other].filter(x => x.t !== t).concat(it ? [it] : []);
    renderPrompt(); $('#dlgTag').close();
  });
  ['pos', 'neg'].forEach(type => $(type === 'pos' ? '#tagAddP' : '#tagAddN').addEventListener('click', () => {
    const { t, b } = tagCtx; $('#dlgTag').close();
    if (b) tagPicked(b, type); else pressTag(t, type);
  }));
  $('#tagRemove').addEventListener('click', () => {
    dropItem(tagCtx.type, tagCtx.t);
    renderPrompt(); renderLoraItems(); $('#dlgTag').close();
  });
  $('#tagFav').addEventListener('click', () => {
    const on = toggleTagFav(tagCtx.t);
    $('#tagFav').textContent = on ? 'お気に入りから外す' : 'お気に入りに入れる';
    toast(on ? 'お気に入りに入れました（一覧のいちばん上の「お気に入り」に並びます）' : 'お気に入りから外しました');
  });
  $('#tagArtist').addEventListener('click', () => {
    const on = !P.isArtist(tagCtx.t);
    markArtist(tagCtx.t, on); renderPrompt(); renderPalette();
    $('#tagArtist').textContent = on ? '作家タグとして扱うのをやめる' : '作家（絵師）タグとして扱う';
    toast(on ? '作家タグにしました（書き方は設定で変えられます）' : '作家タグとして扱うのをやめました');
  });
  $('#tagFix').addEventListener('click', () => { const t = tagCtx.t; $('#dlgTag').close(); openFix(t); });
  $('#tagReg').addEventListener('click', () => { const t = tagCtx.t; $('#dlgTag').close(); openRegister([t]); });
  $('#tagMove').addEventListener('click', e => {
    const b = e.target.closest('[data-mv]'); if (!b || !tagCtx) return;
    moveBy(tagCtx.type, tagCtx.t, +b.dataset.mv);
    const disp = P.ordered(S[tagCtx.type], S.opt.sort), di = disp.findIndex(x => x.t === tagCtx.t);
    $('#tagMove [data-mv="-1"]').disabled = di <= 0; $('#tagMove [data-mv="1"]').disabled = di >= disp.length - 1;
  });
  $('#tagGroup').addEventListener('click', () => { const { type, t } = tagCtx; $('#dlgTag').close(); openGroup(type, t); });

  // ── ランダム枠 ──
  let grpCtx = null;
  function setGroupOpts(opts) {
    const list = S[grpCtx.type], i = list.findIndex(x => x.t === grpCtx.t);
    if (i < 0) return;
    if (!opts.length) { list.splice(i, 1); grpCtx = null; renderPrompt(); $('#dlgPick').close(); toast('ランダム枠を外しました'); return; }
    const t = P.makeGroup(opts);
    if (list.some((x, k) => k !== i && x.t === t)) { toast('同じ候補のランダム枠がすでにあります'); return; }
    list[i] = Object.assign({}, list[i], { t }); grpCtx.t = t;
    renderPrompt(); renderGroupOpts();
  }
  function renderGroupOpts() {
    if (!grpCtx) return;
    const opts = P.groupOpts(grpCtx.t);
    $('#gOpts').innerHTML = opts.map(o => `<span class="hidtag"><span>${esc(P.jaLabel(o) || o)}${P.jaLabel(o) ? ` <small>${esc(o)}</small>` : ''}</span><button class="btn sm" data-gdel="${esc(o)}">外す</button></span>`).join('');
    renderGroupFind();
  }
  function renderGroupFind() {
    const q = ($('#gQ') || {}).value || '', opts = P.groupOpts(grpCtx.t), have = new Set(opts.map(P.norm));
    let res, title;
    if (q.trim()) { res = P.search(q, S.prefs.adult, 24); title = `「${q.trim()}」の検索結果`; }
    else { res = opts.length ? P.similar(opts[0], S.prefs.adult, 24) : []; title = '同じ種類のタグ'; }
    res = res.filter(r => !have.has(P.norm(r.t)));
    let h = res.length ? group(title, res.map(r => tagBtn(r.t, r.ja)).join('')) : '';
    if (q.trim() && !hasJa(q) && !res.some(r => P.norm(r.t) === P.norm(q))) h += group('辞書に無いタグ', tagBtn(q.trim(), '', { raw: true, note: 'このまま使う' }));
    $('#gFind').innerHTML = h || '<p class="empty">タグを検索して候補を追加してください。</p>';
  }
  function openGroup(type, t) {
    const it = S[type].find(x => x.t === t); if (!it) return;
    if (!P.isGroup(it)) {
      const g = P.makeGroup([it.t]);
      it.t = g; t = g; renderPrompt();
    }
    grpCtx = { type, t };
    openPick('ランダム枠', `<p class="note">画像1枚ごとに、この中から1つを選んで使います。髪の色や服を少しずつ変えて試すときに便利です。</p>
      <div class="field"><div class="lab">候補</div><div class="hidtags" id="gOpts"></div></div>
      <div class="field"><label for="gQ">候補を追加</label><input class="input" id="gQ" type="search" placeholder="タグを検索（日本語・英語）" autocomplete="off"></div>
      <div id="gFind" class="gfind"></div>
      <div class="row2"><button type="button" class="btn primary" data-gdone>完了</button></div>`, e => {
      if (e.target.closest('[data-gdone]')) { grpCtx = null; return true; }
      const d = e.target.closest('[data-gdel]');
      if (d) { setGroupOpts(P.groupOpts(grpCtx.t).filter(o => o !== d.dataset.gdel)); return false; }
      const a = e.target.closest('#gFind .tag');
      if (a) { setGroupOpts(P.groupOpts(grpCtx.t).concat([a.dataset.en])); return false; }
      return false;
    });
    $('#gQ').addEventListener('input', renderGroupFind);
    renderGroupOpts();
  }
  $('#tagDel').addEventListener('click', () => {
    const t = tagCtx.t; $('#dlgTag').close();
    if (P.isHidden(t)) { restoreTag(t); toast('一覧に戻しました'); } else deleteTag(t);
  });

  // ── コピー ──
  async function copyText(s) {
    if (window.AndroidBridge && AndroidBridge.copyText) { AndroidBridge.copyText(s); return true; }
    try { await navigator.clipboard.writeText(s); return true; } catch (e) { /* 次の方法へ */ }
    const ta = document.createElement('textarea');
    ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  // ── 接続 ──
  function setConnPill(state, text) {
    $('#connDot').className = 'dot ' + state;
    $('#connText').textContent = text;
    $('#btnSettings').title = '接続と設定（' + text + '）';
  }
  let offlineMsg = null;
  function showOffline(msg) {
    offlineMsg = msg;
    $$('[data-offline]').forEach(el => {
      el.hidden = !msg;
      if (msg) el.innerHTML = `<p>${esc(msg)}</p><button class="btn sm" data-act="retry">再接続</button><button class="btn sm" data-act="settings">接続設定</button>`;
    });
    syncGenButtons();
  }
  function syncGenButtons() {
    const act = activeJobs(), running = act.some(j => j.state === 'running');
    $$('[data-generate]').forEach(b => { b.disabled = false; b.querySelector('b').textContent = offlineMsg ? 'あとで送る' : act.length ? '予約する' : '生成する'; b.title = offlineMsg ? 'この端末に予約しておき、ホストにつながったら送ります' : ''; });
    $$('[data-stop]').forEach(b => { b.hidden = !running; });
    syncCap();
  }
  async function connect() {
    if (!Api.configured()) {
      S.online = false;
      setConnPill('', '接続先が未設定');
      showOffline('ホストPCの接続先が設定されていません。プロンプトは今のまま作れます。');
      return;
    }
    const wasOnline = S.online;
    if (!wasOnline) setConnPill('warn', '接続中…');
    try {
      const info = await Api.info();
      S.info = info; S.online = true;
      renderGen();
      if (info.forge.ok) {
        setConnPill('ok', info.host_local ? 'このPC・Forge 接続中' : 'ホスト・Forge 接続中');
        showOffline(null);
        flushPending(); loadCatalog(); loadUsage();
      } else {
        setConnPill('warn', 'Forge が応答しません');
        showOffline(`ホストには接続できましたが、Forge（${info.forge.url}）が応答しません。Forge を --api 付きで起動してください。`);
      }
      if (!wasOnline) {
        syncLibrary();
        poll(); syncDict(); loadGallery();
      }
    } catch (e) {
      S.online = false;
      if (e.kind === 'auth' && !Api.conn.key) { setConnPill('warn', 'アクセスキーを入力してください'); showOffline('このホストに接続するにはアクセスキーが必要です。「接続設定」から入力してください。'); }
      else if (e.kind === 'auth') { setConnPill('ng', 'アクセスキーが違います'); showOffline('アクセスキーが違います。接続設定を確認してください。'); }
      else { setConnPill('ng', '接続できません'); showOffline('ホストPCに接続できません。PC の Prompt Atelier が起動しているか、Tailscale がオンになっているかを確認してください。'); }
    }
  }

  // ── 生成設定 ──
  const modelBase = m => (/xl|pony|illustrious|noob/i.test(m || '') ? 1024 : 512);
  const curBase = () => modelBase(S.gen.model);
  function curSize() {
    const g = S.gen;
    if (g.aspect === 'custom') return [g.w, g.h];
    const t = SIZE_TABLE[curBase()] || SIZE_TABLE[512];
    return t[g.aspect] || t['2:3'];
  }
  function opts(list, cur) {
    const l = list.slice();
    if (cur && !l.includes(cur)) l.unshift(cur);
    return l.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  }
  function fixModel() {
    const info = S.info || {}, models = info.models || [];
    if (!S.gen.model || (models.length && !models.includes(S.gen.model))) S.gen.model = info.current_model || models[0] || S.gen.model;
  }
  function sizeHtml() {
    const g = S.gen, [w, h] = curSize(), tbl = SIZE_TABLE[curBase()] || SIZE_TABLE[512];
    if (S.i2i) return `<div class="field"><div class="lab">サイズ<span class="size-t">${S.i2i.w}×${S.i2i.h}（元の画像と同じ）</span></div></div>`;
    const asp = ASPECTS.map(a => {
      const [aw, ah] = a.split(':').map(Number), k = 20 / Math.max(aw, ah);
      return `<button class="asp ${g.aspect === a ? 'on' : ''}" data-asp="${a}" aria-pressed="${g.aspect === a}" title="${tbl[a].join('×')}"><i style="width:${Math.round(aw * k)}px;height:${Math.round(ah * k)}px"></i>${a}</button>`;
    }).join('');
    return `<div class="field"><div class="lab">縦横比<span class="size-t">${w}×${h}${hrOn() ? ` → ${hrSize(w)}×${hrSize(h)}` : ''}</span></div><div class="aspects">${asp}</div></div>`;
  }
  const countHtml = () => `<div class="field"><div class="lab">枚数</div><div class="seg">${COUNTS.map(n => `<button data-count="${n}" class="${S.gen.batch === n ? 'on' : ''}" aria-pressed="${S.gen.batch === n}">${n}</button>`).join('')}</div></div>`;
  function finishHtml() {
    const g = S.gen, sw = (k, on, label, sub) => `<button class="sw" data-tg="${k}" aria-pressed="${on}"><span>${esc(label)}<small>${esc(sub)}</small></span></button>`;
    return `<div class="field"><div class="lab">仕上げ</div><div>`
      + sw('hr', hrOn(), hrOn() ? `高解像度化 ×${g.hrScale}` : '高解像度化', S.i2i ? '画像から作り直すときは使えません' : '小さく描いてから拡大し、細部を描き直します')
      + sw('ad', g.ad, '顔・手の補正', '顔や手を見つけて描き直します')
      + sw('seed', g.seed >= 0, g.seed >= 0 ? `シード固定 ${g.seed}` : 'シード固定', 'タグを替えたときの違いを比べられます') + '</div></div>';
  }
  const finishText = () => [hrOn() && '高解像度化', S.gen.ad && '顔・手の補正', S.gen.seed >= 0 && 'シード固定'].filter(Boolean).join('・');
  // モデル・LoRA は、作例の絵を横に並べて選ぶ。説明の書き換えや検索は「一覧」から
  const cardHtml = (kind, name, o) => {
    const e = catEntry(kind, name), label = kind === 'm' ? shortModel(name) : name;
    return `<div class="card ${o.on ? 'on' : ''} ${o.dim ? 'dim' : ''}"><button ${o.attr}="${esc(name)}" aria-pressed="${!!o.on}" title="${esc(label)}"><span class="im">${thumbImg(e, label)}</span><b>${esc(label)}</b><small>${esc(o.note || lineOf(kind, name) || '')}</small></button></div>`;
  };
  // 使っているもの、よく使うものの順に置く。並べ直すのは画面を開いたときだけ（選んだカードがその場で動かないように）
  const cardTop = { m: '', l: new Set(), use: {} };
  function setLoraTop() { cardTop.l = new Set(activeLoras().keys()); cardTop.use = S.loraUse; }
  function modelCards() {
    const list = ((S.info && S.info.models) || []).slice(), cur = S.gen.model;
    if (cur && !list.includes(cur)) list.unshift(cur);
    return list.sort((a, b) => (b === cardTop.m) - (a === cardTop.m)).map(m => cardHtml('m', m, { on: m === cur, attr: 'data-model' })).join('') || '<p class="note">ホストPCに接続すると選べます。</p>';
  }
  // 選んでいる種類の列。使用中 → よく使う順 → 名前順で、今のモデルに合うものを12個まで
  function loraCards(k) {
    const on = activeLoras(), list = sortedLoras('').filter(([l]) => loraKind(l.name) === k);
    const top = list.filter(([l, fit]) => on.has(l.name) || fit).filter(([l], i) => i < 12 || on.has(l.name));
    if (!top.length) return `<p class="note">${list.length ? '今のモデルに合うものがありません。' : 'まだありません。一覧の鉛筆から種類を変えられます。'}</p>`;
    return top.map(([l]) => cardHtml('l', l.name, { on: on.has(l.name), attr: 'data-lora', note: on.has(l.name) ? '強さ ' + P.fmtW(on.get(l.name)) : lineOf('l', l.name).replace(/^(キャラ|画風)(：|$)/, '') })).join('')
      + (list.length > top.length ? `<div class="card all"><button data-act="lora" data-kind="${k}">すべて見る（${list.length}）</button></div>` : '');
  }
  const onCount = k => Array.from(activeLoras().keys()).filter(n => loraKind(n) === k).length;
  function loraFields() {
    if (!S.loras) return `<div class="field"><div class="lab">LoRA</div><p class="note">${S.online ? '読み込み中…' : 'ホストPCに接続すると選べます。'}</p></div>`;
    if (!S.loras.length) return '<div class="field"><div class="lab">LoRA</div><p class="note">LoRA が見つかりません。</p></div>';
    const tabs = KINDS.filter(([k]) => k !== 'o' || S.loras.some(l => loraKind(l.name) === 'o')), cur = tabs.some(([k]) => k === S.kindTab) ? S.kindTab : 'c';
    return `<div class="field"><div class="lab">LoRA<button class="txt" data-act="lora" data-kind="${cur}">一覧・検索</button></div>`
      + `<div class="seg kd">${tabs.map(([k, n]) => `<button class="${cur === k ? 'on' : ''}" data-ktab="${k}" aria-pressed="${cur === k}">${n}${onCount(k) ? `<small>${onCount(k)}</small>` : ''}</button>`).join('')}</div>`
      + `<div class="cards" data-keep="l${cur}">${loraCards(cur)}</div></div>`;
  }
  function genMainHtml() {
    return `<div class="field"><div class="lab">モデル<button class="txt" data-act="model">一覧</button></div><div class="cards" data-keep="m">${modelCards()}</div></div>`
      + loraFields()
      + (mobile() ? sizeHtml() + countHtml() : '') + finishHtml();
  }
  async function openGen() {
    fixModel(); cardTop.m = S.gen.model; setLoraTop();
    if (!$('#dlgGen').open) $('#dlgGen').showModal();
    renderGen(); $$('#genMain [data-keep]').forEach(x => { x.scrollLeft = 0; }); loadCatalog();
    if (S.online && !S.loras) { try { S.loras = (await Api.loras()).items; } catch (e) { S.loras = null; toast(e.message); return; } renderGen(); }
  }
  // 参照している絵の強さを変える・やめる
  let refKind = null;
  function openRef(k) { refKind = k; renderRef(); if (refKind && !$('#dlgRef').open) $('#dlgRef').showModal(); }
  function renderRef() {
    if (!refKind) return;
    const h = refKind === 'style' ? styleHtml() : i2iHtml();
    if (!h) { refKind = null; if ($('#dlgRef').open) $('#dlgRef').close(); return; }
    $('#refTitle').textContent = refKind === 'style' ? 'この絵の画風で描く' : 'この画像から作り直す';
    $('#refBody').innerHTML = h;
  }
  // ── 画風の参照（IP-Adapter）：選んだ絵の絵柄・色づかいを、これから描く絵に写す ──
  function styleHtml() {
    const t = S.style; if (!t) return '';
    return `<img class="refimg" src="${esc(t.file ? Api.imageUrl(t.file, 'view') : t.image)}" alt="参照している絵"><div class="ipa-note" data-ipanote>${ipaNoteHtml()}</div>
      <div><div class="wt-big" data-stylev>${P.fmtW(t.weight)}</div><input type="range" min="0.1" max="1.2" step="0.05" value="${t.weight}" data-style aria-label="画風の強さ"><div class="scale"><span>弱い</span><span>強い</span></div></div>
      <div class="row2"><button class="btn" data-act="styleImg">画像を替える</button><button class="btn danger" data-act="styleOff">使うのをやめる</button></div>`;
  }
  const fmtMb = mb => mb >= 1000 ? (mb / 1000).toFixed(1) + 'GB' : mb + 'MB';
  function ipaNoteHtml() {
    const s = S.ipa;
    if (!S.style || !s) return '';
    if (s.error) return `<p class="note ng">${esc(s.error)}</p>`;
    if (s.ready) return '';
    const d = s.download || {};
    if (d.running) {
      const pct = Math.round((d.progress || 0) * 100);
      return `<p class="note">IP-Adapter をホストPCに入れています… ${pct}%（${esc(d.stage || '')}）</p><div class="progress"><div class="bar"><i style="width:${pct}%"></i></div></div>`;
    }
    if (s.restart_needed) return `<p class="note">IP-Adapter を入れました。<b>Forge を再起動</b>すると使えるようになります。</p><div class="row"><button class="btn sm" data-act="ipaCheck">もう一度確かめる</button></div>`;
    const err = d.error ? `<p class="note ng">${esc(d.error)}</p>` : '';
    if (s.can_install) {
      return err + `<p class="note">画風を参照するには、Forge に IP-Adapter を入れます。ホストPCへのダウンロードは最初の1回だけです。</p><div class="ipa-pick">`
        + s.presets.map((p, i) => `<button class="btn sm ${i === 0 ? 'primary' : ''}" data-ipa="${esc(p.id)}">${esc(p.label)}${p.download_mb ? `・約 ${fmtMb(p.download_mb)}` : ''}</button>`).join('') + '</div>';
    }
    return err + `<p class="note ng">${esc(s.reason || 'IP-Adapter を使えません')}。${s.controlnet ? 'README の「画風の参照」の手順で入れてください。' : ''}</p>`;
  }
  let ipaTimer = null, ipaBusy = null;  // 確認中なら、その結果を待てるようにしておく
  function loadIpa() {
    if (ipaBusy || !S.online) return ipaBusy;
    clearTimeout(ipaTimer);
    return ipaBusy = (async () => {
      try { S.ipa = await Api.ipa(); } catch (e) { S.ipa = { error: e.message }; }
      ipaBusy = null;
      if (S.ipa.download && S.ipa.download.running) ipaTimer = setTimeout(loadIpa, 1500);
      showIpa();
    })();
  }
  const showIpa = () => { $$('[data-ipanote]').forEach(el => { el.innerHTML = ipaNoteHtml(); }); renderWarn(); };
  async function installIpa(id) {
    try { S.ipa = await Api.ipaInstall(id); } catch (e) { toast(e.message, 4000); return; }
    showIpa();
    clearTimeout(ipaTimer); ipaTimer = setTimeout(loadIpa, 1000);
  }
  // 大きい画像は縮めて持っておく（IP-Adapter は小さく縮めて読むので、細かさは要らない）
  function shrinkImage(dataUrl, max) {
    return new Promise(res => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        try { res(c.toDataURL('image/jpeg', 0.9)); } catch (e) { res(dataUrl); }
      };
      im.onerror = () => res(dataUrl);
      im.src = dataUrl;
    });
  }
  async function useStyle(src) {
    const st = src.file ? { file: src.file } : { image: await shrinkImage(src.image, 1024) };
    st.weight = (S.style && S.style.weight) || load('styleWeight', 0.6);
    S.style = st; save('style', S.style);
    S.ipa = null; renderGen(); renderWarn(); setView('gen'); $('#words').scrollTop = 0;
    toast('この絵の画風で描きます。プロンプトの先頭の「画風」で強さを変えられます', 4000);
    await loadIpa();
    if (S.style === st && ipaNoteHtml() && !document.querySelector('dialog[open]')) openRef('style');
  }
  const hrOn = () => !!S.gen.hr && !S.i2i;
  const hrSize = v => Math.round(v * S.gen.hrScale / 8) * 8;
  function i2iHtml() {
    const t = S.i2i; if (!t) return '';
    return `<img class="refimg" src="${esc(Api.imageUrl(t.file, 'view'))}" alt="元の画像">
      <div><div class="wt-big" data-i2iv>${P.fmtW(t.denoise)}</div><input type="range" min="0.1" max="0.9" step="0.05" value="${t.denoise}" data-i2i aria-label="変化の強さ"><div class="scale"><span>元に近い</span><span>大きく変える</span></div></div>
      <button class="btn danger" data-act="i2iOff">作り直すのをやめる</button>`;
  }
  function advHtml() {
    const info = S.info || {}, g = S.gen, [w, h] = curSize();
    const samplers = info.samplers && info.samplers.length ? info.samplers : ['Euler a', 'Euler', 'DPM++ 2M', 'DPM++ SDE'];
    const scheds = info.schedulers && info.schedulers.length ? info.schedulers : ['Automatic', 'Karras', 'Exponential'];
    return `<div class="advgrid">
      <div class="field"><label>ステップ数</label><input class="input num" type="number" min="1" max="150" data-g="steps" value="${g.steps}"></div>
      <div class="field"><label>CFG</label><input class="input num" type="number" min="1" max="30" step="0.5" data-g="cfg" value="${g.cfg}"></div>
      <div class="field"><label>サンプラー</label><select class="input" data-g="sampler">${opts(samplers, g.sampler)}</select></div>
      <div class="field"><label>スケジューラ</label><select class="input" data-g="scheduler">${opts(scheds, g.scheduler)}</select></div>
      <div class="field wide"><label>シード（-1 でランダム）</label><div class="seed"><input class="input num" type="number" data-g="seed" value="${g.seed}"><button class="btn sm" data-act="seedRandom">ランダム</button><button class="btn sm" data-act="seedLast">前回</button></div></div>
      <div class="field"><label>幅 × 高さ（直接指定）</label><div class="wh"><input class="input num" type="number" step="8" min="64" max="2048" data-g="w" value="${w}">×<input class="input num" type="number" step="8" min="64" max="2048" data-g="h" value="${h}"></div></div>
      <div class="field wide sub-h"><label class="ck"><input type="checkbox" data-gck="hr" ${g.hr ? 'checked' : ''}>高解像度化（Hires.fix）</label></div>
      <div class="field"><label>倍率</label><select class="input" data-g="hrScale">${HR_SCALES.map(v => `<option value="${v}" ${+g.hrScale === v ? 'selected' : ''}>×${v}</option>`).join('')}</select></div>
      <div class="field"><label>描き直しの強さ（0.3〜0.5 が目安）</label><input class="input num" type="number" min="0.05" max="1" step="0.05" data-g="hrDenoise" value="${g.hrDenoise}"></div>
      <div class="field"><label>拡大方法</label><select class="input" data-g="hrUpscaler">${opts(info.upscalers && info.upscalers.length ? info.upscalers : ['Latent'], g.hrUpscaler || defaultUpscaler())}</select></div>
      <div class="field"><label>描き直しのステップ数（0 で同じ）</label><input class="input num" type="number" min="0" max="150" data-g="hrSteps" value="${g.hrSteps}"></div>
      <div class="field wide sub-h"><label class="ck"><input type="checkbox" data-gck="ad" ${g.ad ? 'checked' : ''}>顔・手の補正（ADetailer）</label></div>
      <div class="field wide">${adModelsHtml()}</div>
      <div class="field wide prof-note"><p class="note">ステップ数・CFG・サンプラーなどは、モデルごとに保存して切り替えます（${esc(familyRec(g.model).label)} 系）。</p><button class="btn sm" data-act="recReset">おすすめに戻す</button></div>
    </div>`;
  }
  function defaultUpscaler() {
    const u = (S.info && S.info.upscalers) || [];
    return u.find(x => /anime6b/i.test(x)) || u.find(x => /esrgan/i.test(x)) || u[0] || 'Latent';
  }
  function adModelsHtml() {
    const list = (S.info && S.info.ad_models) || [];
    if (!S.info) return '<p class="note">ホストに接続すると、補正に使うモデルを選べます。</p>';
    if (!list.length) return '<p class="note">Forge に ADetailer 拡張が見つかりません。Forge の「Extensions」から adetailer を入れると使えます。</p>';
    return `<div class="adm">${list.map(m => `<label class="ck"><input type="checkbox" data-adm="${esc(m)}" ${S.gen.adModels.includes(m) ? 'checked' : ''}>${esc(m)}</label>`).join('')}</div>`;
  }
  // ADetailer の既定：顔と手
  function defaultAdModels() {
    const list = (S.info && S.info.ad_models) || [];
    return [list.find(m => /^face_yolov8n/.test(m)) || list.find(m => /face/i.test(m)), list.find(m => /^hand_yolov8n/.test(m)) || list.find(m => /hand/i.test(m))].filter(Boolean);
  }
  const usableAdModels = () => {
    const list = (S.info && S.info.ad_models) || [];
    return S.gen.adModels.filter(m => !S.info || list.includes(m));
  };
  function renderGen() {
    fixModel();
    if (S.style && !S.ipa && S.online) loadIpa();
    const g = S.gen, asp = S.i2i ? '元の画像と同じ' : g.aspect === 'custom' ? curSize().join('×') : g.aspect, fin = finishText(), name = g.model ? shortModel(g.model) : 'モデル未取得';
    $('#genSet').innerHTML = `<span><b>${esc(name)}</b>・${asp}・${g.batch}枚${fin ? '・' + fin : ''}</span>${ic('chev')}`;
    $('#genDock').innerHTML = `<button class="li" data-act="gen">${ic('sliders')}<span>${esc(name)}<small>${fin || 'LoRA・仕上げ・詳細'}</small></span>${ic('chev')}</button>` + sizeHtml() + countHtml();
    if ($('#dlgGen').open) {
      const keep = new Map($$('#genMain [data-keep]').map(x => [x.dataset.keep, x.scrollLeft]));
      $('#genMain').innerHTML = genMainHtml();
      $$('#genMain [data-keep]').forEach(x => { x.scrollLeft = keep.get(x.dataset.keep) || 0; });
      $$('[data-advslot]').forEach(el => { el.innerHTML = advHtml(); });
    }
    if ($('#dlgRef').open) renderRef();
    renderRefs();
    $$('[data-advsum]').forEach(el => { el.textContent = `${g.steps} steps · CFG ${g.cfg} · ${g.sampler} · ${g.seed < 0 ? 'シード ランダム' : 'シード ' + g.seed}${hrOn() ? ' · Hires ×' + g.hrScale : ''}${g.ad ? ' · ADetailer' : ''}`; });
  }
  function setGen(key, val) {
    const g = S.gen, num = parseFloat(val);
    if (key === 'w' || key === 'h') {
      const [w, h] = curSize();
      g.w = w; g.h = h;
      g[key] = isNaN(num) ? g[key] : Math.min(2048, Math.max(64, Math.round(num / 8) * 8));
      g.aspect = 'custom';
    } else if (key === 'steps') g.steps = isNaN(num) ? g.steps : Math.min(150, Math.max(1, Math.round(num)));
    else if (key === 'cfg') g.cfg = isNaN(num) ? g.cfg : num;
    else if (key === 'seed') g.seed = isNaN(num) ? -1 : Math.round(num);
    else if (key === 'hrScale') g.hrScale = isNaN(num) ? g.hrScale : Math.min(4, Math.max(1, num));
    else if (key === 'hrDenoise') g.hrDenoise = isNaN(num) ? g.hrDenoise : Math.min(1, Math.max(0.05, P.round(num)));
    else if (key === 'hrSteps') g.hrSteps = isNaN(num) ? 0 : Math.min(150, Math.max(0, Math.round(num)));
    else if (key === 'model') { const prev = g.model; g.model = val; if (prev !== val) { save('gen', g); modelChanged(prev, val); return; } }
    else g[key] = val;
    if (PROF_KEYS.includes(key)) rememberProfile();
    save('gen', g); renderGen();
  }

  // ── モデルごとの設定（使った設定を覚え、切り替えたら戻す） ──
  const PROF_KEYS = ['steps', 'cfg', 'sampler', 'scheduler', 'hrUpscaler', 'hrDenoise', 'hrScale'];
  const isVpred = m => /v-?pred/i.test(m || '');
  // 系統ごとのおすすめ（各モデルの配布ページでよく見る値）
  function familyRec(m) {
    const fam = modelFamily(m);
    if (isVpred(m)) return { label: 'NoobAI v-pred', steps: 28, cfg: 4.5, sampler: 'Euler', scheduler: 'Automatic' };
    if (fam === 'Illustrious') return { label: 'Illustrious', steps: 28, cfg: 6, sampler: 'Euler a', scheduler: 'Automatic' };
    if (fam === 'Pony') return { label: 'Pony', steps: 25, cfg: 7, sampler: 'Euler a', scheduler: 'Automatic' };
    if (fam === 'Flux') return { label: 'Flux', steps: 20, cfg: 1, sampler: 'Euler', scheduler: 'Simple' };
    if (fam === 'SDXL') return { label: 'SDXL', steps: 30, cfg: 5, sampler: 'DPM++ 2M', scheduler: 'Karras' };
    return { label: 'SD 1.5', steps: 25, cfg: 7, sampler: 'DPM++ 2M', scheduler: 'Karras' };
  }
  const shortModel = m => String(m || '').replace(/\s*\[[0-9a-f]+\]$/i, '').replace(/\.(safetensors|ckpt)$/i, '');
  const setSummary = o => `${o.steps} steps · CFG ${o.cfg} · ${o.sampler}${o.scheduler && o.scheduler !== 'Automatic' ? ' ' + o.scheduler : ''}`;
  function rememberProfile(extra) {
    const g = S.gen; if (!g.model) return;
    const cur = S.lib.models[g.model] || {};
    const o = Object.assign({}, cur, extra || {});
    PROF_KEYS.forEach(k => { o[k] = g[k]; });
    S.lib.models[g.model] = o; libChanged();
  }
  // おすすめの値のうち、この Forge にあるものだけを入れる
  function applySettings(o) {
    const info = S.info || {}, g = S.gen;
    PROF_KEYS.forEach(k => {
      if (o[k] == null) return;
      if (k === 'sampler' && info.samplers && info.samplers.length && !info.samplers.includes(o[k])) return;
      if (k === 'scheduler' && info.schedulers && info.schedulers.length && !info.schedulers.includes(o[k])) return;
      if (k === 'hrUpscaler' && info.upscalers && info.upscalers.length && !info.upscalers.includes(o[k])) return;
      g[k] = o[k];
    });
  }
  const hasScore = () => S.pos.some(i => /^score_\d/.test(i.t));
  function addScoreTags() {
    S.pos = ['score_9', 'score_8_up', 'score_7_up'].map(t => ({ t, w: 1 })).concat(S.pos.filter(i => !/^score_\d/.test(i.t)));
    renderPrompt(); toast('score タグを先頭に入れました', 3000, { label: '元に戻す', fn: undo });
  }
  function removeScoreTags() {
    S.pos = S.pos.filter(i => !/^score_\d/.test(i.t)); S.neg = S.neg.filter(i => !/^score_\d/.test(i.t));
    renderPrompt(); toast('score タグを外しました', 3000, { label: '元に戻す', fn: undo });
  }
  function modelChanged(prev, next) {
    const g = S.gen;
    // 切り替える前のモデルの設定を覚えておく
    if (prev) { const o = Object.assign({}, S.lib.models[prev] || {}); PROF_KEYS.forEach(k => { o[k] = g[k]; }); S.lib.models[prev] = o; }
    const prof = S.lib.models[next], rec = familyRec(next);
    const msgs = []; let act = null;
    if (prof) { applySettings(prof); msgs.push(`${shortModel(next)} の前回の設定に戻しました（${setSummary(g)}）`); }
    else { applySettings(rec); S.lib.models[next] = Object.assign({}, ...PROF_KEYS.map(k => ({ [k]: g[k] }))); msgs.push(`${rec.label} 向けのおすすめ設定にしました（${setSummary(g)}）`); }
    if (isVpred(next)) msgs.push('v-pred モデルです。色が飛ぶときは Forge が v-pred に対応しているか確認してください');
    // このモデルで使っていたネガティブのセット
    const ns = prof && prof.neg && negsetById(prof.neg);
    if (ns && !sameNeg(ns.neg)) { applyNegset(ns, true); msgs.push(`ネガティブを「${ns.name}」にしました`); act = { label: 'ネガを戻す', fn: undo }; }
    const famP = modelFamily(prev), famN = modelFamily(next);
    if (!act && famN === 'Pony' && !hasScore()) { msgs.push('Pony は score_9 などの品質タグがよく効きます'); act = { label: 'score タグを入れる', fn: addScoreTags }; }
    else if (!act && famP === 'Pony' && famN !== 'Pony' && hasScore()) { msgs.push('score タグは Pony 用です'); act = { label: '外す', fn: removeScoreTags }; }
    libChanged(); save('gen', g); renderGen(); renderNegsets();
    toast(msgs.join('。'), 5000, act);
  }
  function resetToRec() {
    const rec = familyRec(S.gen.model);
    applySettings(rec); rememberProfile(); save('gen', S.gen); renderGen();
    toast(`${rec.label} 向けのおすすめに戻しました（${setSummary(S.gen)}）`, 3000);
  }
  document.addEventListener('change', e => {
    const el = e.target.closest('[data-g]'); if (el) { setGen(el.dataset.g, el.value); return; }
    const ck = e.target.closest('[data-gck]');
    if (ck) { toggleGen(ck.dataset.gck, ck.checked); return; }
    const am = e.target.closest('[data-adm]');
    if (am) {
      const m = am.dataset.adm, list = S.gen.adModels.filter(x => x !== m);
      if (am.checked) list.push(m);
      S.gen.adModels = list; S.gen.ad = list.length > 0;
      save('gen', S.gen); renderGen(); return;
    }
    if (e.target.matches('[data-i2i]') && S.i2i) { save('i2i', S.i2i); save('i2iDenoise', S.i2i.denoise); renderGen(); }
    if (e.target.matches('[data-style]') && S.style) { save('style', S.style); save('styleWeight', S.style.weight); renderGen(); }
  });
  document.addEventListener('input', e => {
    if (e.target.matches('[data-style]') && S.style) {
      S.style.weight = P.round(parseFloat(e.target.value));
      $$('[data-stylev]').forEach(b => { b.textContent = P.fmtW(S.style.weight); });
      $$('[data-style]').forEach(r => { if (r !== e.target) r.value = S.style.weight; });
      return;
    }
    if (!e.target.matches('[data-i2i]') || !S.i2i) return;
    S.i2i.denoise = P.round(parseFloat(e.target.value));
    $$('[data-i2iv]').forEach(b => { b.textContent = P.fmtW(S.i2i.denoise); });
    $$('[data-i2i]').forEach(r => { if (r !== e.target) r.value = S.i2i.denoise; });
  });
  // 仕上げのトグル（高解像度化・顔と手の補正・シード固定）
  function toggleGen(k, on) {
    const g = S.gen;
    if (k === 'hr') {
      if (S.i2i) { toast('画像から作り直すときは、高解像度化は使えません'); renderGen(); return; }
      g.hr = on == null ? !g.hr : on;
      if (g.hr && !g.hrUpscaler) g.hrUpscaler = defaultUpscaler();
    } else if (k === 'ad') {
      const want = on == null ? !g.ad : on;
      if (want && S.info && !(S.info.ad_models || []).length) { toast('Forge に ADetailer 拡張が見つかりません', 3500); renderGen(); return; }
      if (want && !usableAdModels().length) g.adModels = defaultAdModels();
      g.ad = want;
    } else if (k === 'seed') {
      if (g.seed >= 0) g.seed = -1;
      else if (S.lastSeed == null) { toast('まだ生成していません。1回生成すると、そのシードで固定できます', 3500); return; }
      else { g.seed = S.lastSeed; toast(`シード ${g.seed} で固定しました。タグを変えて違いを比べられます`, 3000); }
    }
    save('gen', g); renderGen();
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-asp]');
    if (a) { S.gen.aspect = a.dataset.asp; save('gen', S.gen); renderGen(); return; }
    const n = e.target.closest('button[data-count]');
    if (n) { S.gen.batch = +n.dataset.count; save('gen', S.gen); renderGen(); return; }
    const tg = e.target.closest('[data-tg]');
    if (tg) { toggleGen(tg.dataset.tg); return; }
    if (e.target.closest('[data-undo]')) { $('#dlgPrompt').close(); undo(); return; }
    if (e.target.closest('[data-redo]')) { $('#dlgPrompt').close(); redo(); return; }
    const ip = e.target.closest('[data-ipa]');
    if (ip) { installIpa(ip.dataset.ipa); return; }
    if (e.target.closest('[data-queue]')) { openQueue(); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const k = act.dataset.act;
      if (k === 'gen') openGen();
      else if (k === 'styleImg') pickImage(src => { $('#dlgRef').close(); useStyle(src); });
      else if (k === 'lora') { S.loraTab = act.dataset.kind || ''; $('#loraSearch').value = ''; openLora(false); }
      else if (k === 'model') openModel();
      else if (k === 'seedRandom') setGen('seed', -1);
      else if (k === 'seedLast') { if (S.lastSeed == null) toast('まだ生成していません'); else { setGen('seed', S.lastSeed); toast(`シード ${S.lastSeed} を使います`); } }
      else if (k === 'retry') connect();
      else if (k === 'recReset') resetToRec();
      else if (k === 'settings') openSettings();
      else if (k === 'styleOff') { S.style = null; save('style', null); renderGen(); renderWarn(); toast('画風の参照をやめました'); }
      else if (k === 'ipaCheck') { S.ipa = null; loadIpa(); }
      else if (k === 'i2iOff') { S.i2i = null; save('i2i', null); renderGen(); toast('画像から作り直すのをやめました'); }
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) { setView(go.dataset.go); return; }
    const rf = e.target.closest('[data-ref]');
    if (rf) { openRef(rf.dataset.ref); return; }
    const gen = e.target.closest('[data-generate]');
    if (gen) { generate(); return; }
    const stop = e.target.closest('[data-stop]');
    if (stop) { Api.interrupt(false).then(() => { capText = '中断しています…'; syncCap(); }).catch(err => toast(err.message)); return; }
    const wd = e.target.closest('[data-wd]');
    if (wd) { const c = wd.closest('.chip[data-t]'); stepW(c.dataset.type, c.dataset.t, +wd.dataset.wd); return; }
    if (e.target.closest('[data-wmode]')) { S.wmode = !S.wmode; $('#dlgPrompt').close(); renderChips(); if (S.wmode && !FINE) growWords(true); return; }
    const chip = e.target.closest('.chip[data-t]');
    if (chip && chip.classList.contains('wm')) { chipSkip = false; return; }  // 強さのモード中は押しても外さない
    if (chip) { if (chipSkip) chipSkip = false; else removeChip(chip.dataset.type, chip.dataset.t); return; }
  });

  // ── 生成・予約 ──
  // 生成中でも続けて押せる（ホストで順番に処理する）。S.jobs はこの端末が出したジョブ
  let pollTimer = null;
  const activeJobs = () => S.queue.filter(j => !FINISHED.includes(j.state));
  // 今の設定から生成の依頼を作る
  function genBody() {
    const g = S.gen, [w, h] = curSize();
    const body = {
      prompt: buildPos(), negative_prompt: buildNeg(), width: w, height: h, steps: g.steps, cfg_scale: g.cfg,
      sampler_name: g.sampler, scheduler: g.scheduler, seed: g.seed, batch_size: g.batch, model: g.model,
      items: { pos: S.pos, neg: S.neg },
      hr: hrOn(), hr_scale: g.hrScale, hr_denoise: g.hrDenoise, hr_upscaler: g.hrUpscaler || defaultUpscaler(), hr_steps: g.hrSteps,
      ad_models: g.ad ? usableAdModels() : [],
    };
    if (S.i2i) Object.assign(body, { init_file: S.i2i.file, denoise: S.i2i.denoise, width: S.i2i.w, height: S.i2i.h });
    if (S.style) Object.assign(body, S.style.file ? { ref_file: S.style.file } : { ref_image: S.style.image }, { ref_weight: S.style.weight });
    return body;
  }
  async function submitBody(body) {
    const busy = activeJobs().length;
    const r = await Api.generate(body);
    S.jobs.push(r.job_id); save('jobs', S.jobs);
    S.queue.push({ id: r.job_id, state: 'queued', count: body.batch_size, prompt: body.prompt, results: [], queue_pos: busy, width: body.width, height: body.height });
    return { id: r.job_id, busy };
  }
  async function generate() {
    const prompt = buildPos();
    if (!prompt) { toast('ポジティブプロンプトが空です'); return; }
    const body = genBody();
    if (offlineMsg) { addPending(body); return; }
    $$('[data-generate]').forEach(b => { b.disabled = true; });
    try {
      const { busy } = await submitBody(body);
      if (busy) toast(`予約しました（前に ${busy} 件）`);
      renderQueue(); poll();
    } catch (e) {
      if (e.kind === 'network' || e.kind === 'noconf') { addPending(body); connect(); }
      else toast('生成を開始できません：' + e.message, 3500);
    }
    syncGenButtons();
  }

  // ── 接続できないあいだの予約（端末に置いておき、つながったら送る） ──
  function addPending(body) {
    S.pending.push({ id: 'p' + Date.now().toString(36), at: Date.now(), body });
    save('pending', S.pending);
    toast(Api.configured() ? `接続できないので、この端末に予約しました（${S.pending.length} 件）。つながったら送ります` : `接続先が未設定なので、この端末に予約しました（${S.pending.length} 件）`, 4000);
    renderQueue();
  }
  let flushing = false;
  async function flushPending() {
    if (flushing || !S.pending.length || offlineMsg) return;
    flushing = true;
    let sent = 0;
    try {
      while (S.pending.length) {
        const p = S.pending[0];
        await submitBody(p.body);
        S.pending.shift(); save('pending', S.pending); sent++;
      }
    } catch (e) {
      toast(`端末の予約を送れませんでした（残り ${S.pending.length} 件）：${e.message}`, 4000);
    }
    flushing = false;
    if (sent) { toast(`この端末に残っていた予約 ${sent} 件を送りました`, 3000); poll(); }
    renderQueue();
  }


  // 進み具合は生成ボタンの中に、状態は絵の上に出す
  let capText = '';
  function setProg(pct, text, cap) {
    $$('[data-generate]').forEach(b => { if (pct != null) b.style.setProperty('--p', pct + '%'); b.querySelector('small').textContent = text; });
    capText = cap; syncCap();
  }
  function endProgressUI() { setProg(0, '', ''); syncGenButtons(); }
  function syncCap() {
    $$('[data-progtext]').forEach(el => { el.textContent = capText; });
    $('#cap').hidden = !capText && $('#cap [data-queue]').hidden && $('#cap [data-stop]').hidden;
  }
  // 途中経過の絵は、変わったときだけ届く。省かれていたら手元のものを使う
  let livePv = { id: '', url: '' };
  function withPreview(list) {
    list.forEach(j => {
      if (!j.preview_id) return;
      if (j.preview) livePv = { id: j.preview_id, url: j.preview }; else if (j.preview_id === livePv.id) j.preview = livePv.url;
    });
    return list;
  }
  function poll() {
    clearTimeout(pollTimer);
    const tick = async () => {
      let list;
      try { list = withPreview((await Api.jobs(livePv.id)).items); } catch (e) {
        if (S.jobs.length) setProg(null, '', '再接続しています…（生成は続いています）');
        pollTimer = setTimeout(tick, 3000); return;
      }
      S.queue = list;
      const byId = new Map(list.map(j => [j.id, j]));
      S.jobs.slice().forEach(id => {
        const j = byId.get(id);
        if (j && !FINISHED.includes(j.state)) return;
        S.jobs = S.jobs.filter(x => x !== id); save('jobs', S.jobs);
        if (j) jobFinished(j);
      });
      renderQueue();
      if (activeJobs().length || S.jobs.length) pollTimer = setTimeout(tick, 800);
    };
    tick();
  }
  function jobFinished(j) {
    if (j.results && j.results.length) {
      S.lastSeed = j.results[0].seed; save('lastSeed', S.lastSeed);
      addResults(j.results); loadUsage(); loadGallery();
      if (j.state === 'interrupted') toast(`中断しました（${j.results.length} 枚を保存）`);
      else if (S.view === 'gallery') toast(`${j.results.length} 枚生成しました`);
    } else if (j.state === 'error') toast('生成に失敗しました：' + (j.error || ''), 5000);
    else if (j.state === 'interrupted') toast('中断しました');
  }
  function renderQueue() {
    const act = activeJobs(), run = act.find(j => j.state === 'running'), waiting = act.filter(j => j.state === 'queued');
    if (run) {
      const pct = Math.round((run.progress || 0) * 100), mine = S.jobs.includes(run.id);
      setProg(pct, [`${pct}%`, run.eta ? `残り約 ${Math.ceil(run.eta)} 秒` : '', waiting.length ? `予約 ${waiting.length}` : ''].filter(Boolean).join('・'),
        (mine ? '生成中' : '他の端末で生成中') + (run.step_text ? `　${run.step_text}` : ''));
    } else if (waiting.length) setProg(0, '開始待ち', '開始を待っています');
    else endProgressUI();
    renderRoll();
    $$('[data-queue]').forEach(el => {
      el.hidden = !waiting.length && !S.pending.length;
      el.textContent = [waiting.length ? `予約 ${waiting.length} 件` : '', S.pending.length ? `未送信 ${S.pending.length} 件` : ''].filter(Boolean).join('・');
    });
    syncGenButtons();
    if ($('#dlgQueue').open) renderQueueList();
  }
  function renderQueueList() {
    const pend = S.pending.map(p => `<div class="qitem pending">
        <span class="qs">未送信</span>
        <span class="qp" title="${esc(p.body.prompt || '')}">${esc(p.body.prompt || '—')}</span>
        <span class="qn">${p.body.batch_size || 1} 枚</span>
        <button class="btn sm danger" data-pcancel="${esc(p.id)}">取り消す</button>
      </div>`).join('');
    $('#queuePend').innerHTML = pend ? `<p class="note">ホストにつながったら、この端末から順に送ります。</p>${pend}${offlineMsg ? '' : '<div class="row"><button class="btn sm primary" id="pendSend">今すぐ送る</button></div>'}` : '';
    const items = S.queue.slice().reverse();
    const st = j => (j.state === 'running' ? `生成中 ${Math.round((j.progress || 0) * 100)}%` : j.state === 'queued' ? '待ち'
      : j.state === 'done' ? '完了' : j.state === 'error' ? 'エラー' : '中断');
    const none = !items.length && !S.pending.length;
    $('#queueList').innerHTML = items.length ? items.map(j => `<div class="qitem ${j.state}">
        <span class="qs">${st(j)}</span>
        <span class="qp" title="${esc(j.prompt || '')}">${j.i2i ? '<b>画像から</b> ' : ''}${j.ref ? '<b>画風</b> ' : ''}${esc(j.prompt || '—')}</span>
        <span class="qn">${j.count || 1} 枚${S.jobs.includes(j.id) || FINISHED.includes(j.state) ? '' : '・他の端末'}</span>
        ${FINISHED.includes(j.state) ? '' : `<button class="btn sm danger" data-qcancel="${esc(j.id)}">${j.state === 'running' ? '中断' : '取り消す'}</button>`}
      </div>`).join('') : none ? '<p class="empty">予約はありません。</p>' : '';
    $('#queueClear').hidden = !S.queue.some(j => j.state === 'queued');
  }
  function openQueue() { renderQueueList(); if (!$('#dlgQueue').open) $('#dlgQueue').showModal(); }
  $('#queuePend').addEventListener('click', e => {
    const b = e.target.closest('[data-pcancel]');
    if (b) { S.pending = S.pending.filter(p => p.id !== b.dataset.pcancel); save('pending', S.pending); renderQueue(); renderQueueList(); return; }
    if (e.target.closest('#pendSend')) flushPending().then(renderQueueList);
  });
  $('#queueList').addEventListener('click', async e => {
    const b = e.target.closest('[data-qcancel]'); if (!b) return;
    b.disabled = true;
    try { await Api.cancelJob(b.dataset.qcancel); poll(); } catch (er) { toast(er.message); }
  });
  $('#queueClear').addEventListener('click', async () => {
    try {
      const run = activeJobs().find(j => j.state === 'running');
      for (const j of activeJobs().filter(x => x.state === 'queued')) await Api.cancelJob(j.id);
      toast(run ? '待っている予約を取り消しました（生成中の分はそのまま続けます）' : '予約を取り消しました');
      poll();
    } catch (er) { toast(er.message); }
  });
  // ── 絵：生成の途中と、最近の絵を横に並べる ──
  const RECENT = 12;
  function setRecent(list) { S.recent = list.slice(0, RECENT); save('recent', S.recent); renderRoll(); }
  function addResults(list) {
    const ids = new Set(list.map(r => r.id));
    setRecent(list.concat(S.recent.filter(r => !ids.has(r.id))));
    $('#roll').scrollLeft = 0;
  }
  function renderRoll() {
    const mine = activeJobs().filter(j => S.jobs.includes(j.id)), job = mine.find(j => j.state === 'running') || mine[0], roll = $('#roll');
    const [cw, ch] = curSize(), jar = job ? (job.width || cw) / (job.height || ch) : 0;
    const ar = r => (r.width && r.height ? r.width / r.height : 2 / 3).toFixed(4);
    const sig = JSON.stringify([job ? [job.id, jar] : 0, S.recent.map(r => r.id), Api.conn.base, Api.conn.key]);
    if (roll.dataset.sig !== sig) {
      if (job && !(roll.dataset.sig || '').includes(job.id)) roll.scrollLeft = 0;
      roll.dataset.sig = sig;
      roll.innerHTML = (job ? `<div class="pic wip" style="--ar:${jar.toFixed(4)}"><img alt="生成途中の絵" hidden></div>` : '')
        + S.recent.map((r, i) => `<button class="pic" style="--ar:${ar(r)}${S.prefs.blur ? '' : `;background-image:url('${esc(Api.imageUrl(r.file, true))}')`}" data-ri="${i}" aria-label="絵を開く"><img src="${esc(Api.imageUrl(r.file, 'view'))}" alt="" ${i ? 'loading="lazy" ' : ''}decoding="async"></button>`).join('')
        || '<p class="empty">まだ絵がありません。<br>タグを選んで「生成する」を押すと、ここに出ます。</p>';
      roll.style.setProperty('--f', job ? jar.toFixed(4) : S.recent[0] ? ar(S.recent[0]) : '.667');
      const th = i => S.recent[i] ? `<img src="${esc(Api.imageUrl(S.recent[i].file, true))}" alt="" decoding="async">` : '';
      $('#btnGallery').innerHTML = th(0) || ic('img');
      $('#thumbs').innerHTML = S.recent.slice(1).map((r, i) => `<button data-ri="${i + 1}" aria-label="絵を開く">${th(i + 1)}</button>`).join('');
    }
    const live = roll.querySelector('.wip img');
    if (live && job.preview && live.src !== job.preview) { live.src = job.preview; live.hidden = false; }
  }
  ['#roll', '#thumbs'].forEach(id => $(id).addEventListener('click', e => {
    const b = e.target.closest('[data-ri]');
    if (S.view === 'tags') { setView('gen'); return; }   // 小さく残っている絵を押したら、大きい表示に戻す
    if (!b) return;
    const r = S.recent[+b.dataset.ri], i = galPlain() ? S.gal.findIndex(x => x && x.id === r.id) : -1;
    if (i >= 0) openViewer(S.gal, i); else openViewer(S.recent, +b.dataset.ri);
  }));

  // ── ギャラリー ──
  // S.gal は、今の絞り込みに合う絵を新しい順に並べたもの。要る所だけホストから読むので、まだ読んでいない所は空いている。
  // 枚数と日付（S.galDays）は先に分かるので、一覧の高さは最初から決まる。つまみで古い日付へ飛べるのはこのため
  const PAGE = 60, ROWS = 12;
  const galFilter = () => ({ fav: S.galFav, q: S.galQ.map(x => [x.k, x.v]) });
  const galPlain = () => !S.galFav && !S.galQ.length;
  const galKey = () => JSON.stringify(galFilter());
  let galAt = '', galCols = 0, galTops = [], galSeen = null;
  const galWait = new Map();  // 読み込み中のページ
  function ensureGal(from, to) {
    const jobs = [], list = S.gal;
    for (let p = Math.floor(Math.max(0, from) / PAGE); p * PAGE < Math.min(to, list.length); p++) {
      const a = p * PAGE, b = Math.min(a + PAGE, list.length);
      let hole = false; for (let i = a; i < b; i++) if (!list[i]) { hole = true; break; }
      if (!hole) continue;
      if (!galWait.has(p)) galWait.set(p, Api.history(a, PAGE, galFilter()).then(r => {
        if (S.gal !== list) return;
        galWait.delete(p);
        if (r.total !== S.galTotal) { loadGallery(); return; }
        r.items.forEach((x, i) => { list[a + i] = x; });
      }, () => new Promise(ok => setTimeout(() => { galWait.delete(p); ok(); }, 3000))));
      jobs.push(galWait.get(p));
    }
    return jobs.length ? Promise.all(jobs) : null;
  }
  async function loadGallery() {
    if (!S.online) { if (!S.galDays.length) S.galDays = daysOf(S.gal); renderGallery(); return; }
    const key = galKey();
    try {
      const r = await Api.history(0, PAGE, galFilter());
      if (key !== galKey()) return;
      // 変わっていなければ、読んである分をそのまま使う
      if (key !== galAt || r.total !== S.galTotal || (S.gal[0] || {}).id !== (r.items[0] || {}).id) { S.gal = []; galWait.clear(); }
      if (key !== galAt) $('#galWall').scrollTop = 0;
      galAt = key; S.gal.length = r.total; r.items.forEach((x, i) => { S.gal[i] = x; });
      S.galTotal = r.total; S.galDays = r.days || [['', r.total]];
      if (galPlain()) { setRecent(r.items); save('gal', r.items); save('galTotal', r.total); }
      renderGallery();
    } catch (e) { if (S.view === 'gallery') toast('ギャラリーを読み込めません：' + e.message); }
  }
  const dayOf = r => String(r.file).split('/')[0];
  function daysOf(list) {
    const out = []; list.forEach(r => { const d = dayOf(r); if (!out.length || out[out.length - 1][0] !== d) out.push([d, 0]); out[out.length - 1][1]++; });
    return out;
  }
  function dayName(s) {
    if (!s) return '新しい順';
    const [y, m, d] = s.split('-').map(Number), t = new Date(y, m - 1, d), now = new Date();
    if (!d) return s;
    const n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - t) / 864e5);
    return n <= 0 ? '今日' : n === 1 ? '昨日' : (y === now.getFullYear() ? '' : y + '年') + `${m}月${d}日（${'日月火水木金土'[t.getDay()]}）`;
  }
  function renderGallery() {
    if (S.view !== 'gallery') return;
    renderGalleryBar();
    const wall = $('#galWall'), grid = $('#galGrid'), W = wall.clientWidth, sel = S.galSel;
    galCols = Math.max(3, Math.floor((W + 3) / ((mobile() ? 124 : 168) + 3)));
    const sig = JSON.stringify([S.galDays, galCols, W, S.gal.length, galAt, S.online, new Date().toDateString()]);
    grid.classList.toggle('selecting', !!sel);
    if (grid.dataset.sig !== sig) {
      grid.dataset.sig = sig;
      const cell = (W - 3 * (galCols - 1)) / galCols * 4 / 3, step = galCols * ROWS; let off = 0;
      grid.style.setProperty('--c', galCols);
      grid.innerHTML = S.gal.length ? S.galDays.map(([d, n]) => {
        let h = `<h3 data-d="${esc(d)}">${dayName(d)}<small>${n} 枚</small></h3>`;
        for (let i = 0; i < n; i += step) { const k = Math.min(step, n - i), rows = Math.ceil(k / galCols); h += `<div class="gal-grid" data-off="${off + i}" data-len="${k}" style="height:${(rows * cell + (rows - 1) * 3).toFixed(2)}px"></div>`; }
        off += n; return h;
      }).join('') : `<p class="empty">${galEmpty()}</p>`;
      if (galSeen) galSeen.disconnect();
      galSeen = new IntersectionObserver(es => {
        es.forEach(e => { e.target.vis = e.isIntersecting; dropCells(e.target); });
        drawSoon();
      }, { root: wall, rootMargin: '700px 0px' });
      grid.querySelectorAll('.gal-grid').forEach(x => galSeen.observe(x));
      galTops = Array.from(grid.querySelectorAll('h3')).map(h => [h.offsetTop, h.firstChild.data]);
    }
    drawGal(); syncScrub(false);
  }
  function galEmpty() {
    if (!S.online) return 'ホストPCに接続すると、生成した画像がここに並びます。';
    if (S.galQ.length) return `${S.galQ.map(x => '「' + galLabel(x) + '」').join('と')}で作った絵はありません。`;
    return S.galFav ? 'お気に入りの絵はまだありません。絵を開いて「お気に入り」を押すと、ここに並びます。' : 'まだ絵がありません。生成した絵がここに並びます。';
  }
  // 見えなくなった絵は外して軽くする（なぞっている間は、指の下の絵が消えると操作が途切れるので残す）
  function dropCells(el) { if (!el.vis && !drag && el.firstChild) { el.innerHTML = ''; el.sig = ''; } }
  let drawTimer = null;
  // つまみで飛ばしている間は、止まってから読む
  function drawSoon() { clearTimeout(drawTimer); if (scrubbing) drawTimer = setTimeout(drawGal, 110); else drawGal(); }
  function drawGal() {
    $$('#galGrid .gal-grid').forEach(el => {
      if (!el.vis || (drag && drag.el === el)) return;
      const off = +el.dataset.off, n = +el.dataset.len, l = Array.from({ length: n }, (_, i) => S.gal[off + i]);
      const w = l.includes(undefined) && S.online ? ensureGal(off, off + n) : null;
      if (w) w.then(drawGal);
      const sig = l.map(r => (r ? r.id + (r.fav ? '*' : '') : '-')).join();
      if (el.sig === sig) return;
      el.sig = sig;
      el.innerHTML = l.map((r, i) => (r ? `<button data-gi="${off + i}" aria-label="絵 ${off + i + 1}"><img src="${esc(Api.imageUrl(r.file, true))}" alt="" decoding="async">${r.fav ? '<span class="star" aria-label="お気に入り">★</span>' : ''}<span class="selmark"></span></button>` : '<i></i>')).join('');
    });
    markSel();
  }
  function renderGalleryBar() {
    const sel = S.galSel;
    $('#galTitle').textContent = sel ? `${sel.size} 枚を選択` : S.galFav ? 'お気に入り' : 'ギャラリー';
    $('#galCount').textContent = sel ? '' : `${S.galTotal.toLocaleString()} 枚`;
    $('#galFav').setAttribute('aria-pressed', String(S.galFav));
    $('#galFav').hidden = !!sel; $('#galSelAll').hidden = !sel;
    $('#galSelBar').hidden = !sel; $('#galBar').hidden = !!sel;
    $('#galFindBox').inert = !!sel;
    $('#galChips').innerHTML = S.galQ.map((x, i) => `<button class="chip ${x.k === 'lora' ? 'lora' : ''}" data-gx="${i}" aria-label="${esc(galLabel(x))} の絞り込みを外す"><span class="t">${esc(galLabel(x))}</span>${ic('x')}</button>`).join('');
    $('#galFind').placeholder = S.galQ.length ? 'さらに絞り込む' : 'タグ・モデル・LoRA で絞り込む';
    if (sel) { $('#galSelDel').disabled = !sel.size; if (!galDelArmed) $('#galSelDel').textContent = '削除'; }
  }
  // 消した絵を、読んである一覧から抜く
  function dropFromGal(ids) {
    const gone = new Set(ids);
    [S.gal, vList === S.gal ? [] : vList].forEach((l, k) => {
      for (let i = l.length - 1; i >= 0; i--) if (l[i] && gone.has(l[i].id)) {
        if (!k) { const d = S.galDays.find(x => x[0] === dayOf(l[i])); if (d) d[1]--; S.galTotal--; }
        l.splice(i, 1);
      }
    });
    S.galDays = S.galDays.filter(x => x[1] > 0);
    setRecent(S.recent.filter(x => !gone.has(x.id)));
    galWait.clear();
  }

  // ── 日付のつまみ ──
  let scrubbing = false, scrubTimer = null;
  function syncScrub(show) {
    const w = $('#galWall'), s = $('#galScrub'), max = w.scrollHeight - w.clientHeight, H = w.clientHeight - 56;
    s.hidden = max < w.clientHeight * 1.5; if (s.hidden) return;
    s.style.top = w.offsetTop + 4 + H * (w.scrollTop / max) + 'px';
    let d = galTops[0]; for (const x of galTops) if (x[0] <= w.scrollTop + 60) d = x; else break;
    $('#galDay').textContent = d ? d[1] : '';
    if (show) { s.classList.add('on'); clearTimeout(scrubTimer); scrubTimer = setTimeout(() => { if (!scrubbing) s.classList.remove('on'); }, 1400); }
  }
  $('#galWall').addEventListener('scroll', () => syncScrub(true), { passive: true });
  $('#galScrub').addEventListener('pointerdown', e => {
    const s = $('#galScrub'), w = $('#galWall'), H = w.clientHeight - 56, y0 = e.clientY - s.offsetTop;
    e.preventDefault(); scrubbing = true; s.setPointerCapture(e.pointerId); s.classList.add('on', 'drag');
    const mv = ev => { w.scrollTop = Math.max(0, Math.min(1, (ev.clientY - y0 - w.offsetTop - 4) / H)) * (w.scrollHeight - w.clientHeight); };
    const up = () => { scrubbing = false; s.classList.remove('drag'); s.removeEventListener('pointermove', mv); s.removeEventListener('pointerup', up); s.removeEventListener('pointercancel', up); drawGal(); syncScrub(true); };
    s.addEventListener('pointermove', mv); s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
  });
  new ResizeObserver(() => renderGallery()).observe($('#galWall'));

  // ── 絞り込み ──
  const galLabel = x => (x.k === 'tag' ? P.jaLabel(x.v) || x.v : x.k === 'model' ? shortModel(x.v) : x.v);
  let facets = null, facetKey = '';
  async function openFind() {
    $('.gallery').classList.add('finding'); $('#galSug').scrollTop = 0; renderFind();
    const key = galKey() + S.galTotal; if (key === facetKey || !S.online) return;
    try { const f = await Api.facets(galFilter()); facets = f; facetKey = key; } catch (e) { toast(e.message); }
    renderFind();
  }
  function closeFind() { $('.gallery').classList.remove('finding'); $('#galFind').value = ''; $('#galFind').blur(); }
  const finding = () => $('.gallery').classList.contains('finding');
  function renderFind() {
    if (!finding()) return;
    const box = $('#galSug'), q = $('#galFind').value.trim().toLowerCase();
    if (!facets) { box.innerHTML = `<p class="empty">${S.online ? '読み込んでいます…' : 'ホストPCに接続すると絞り込めます。'}</p>`; return; }
    const used = new Set(S.galQ.map(x => x.k + ':' + x.v));
    const pick = (k, l) => l.filter(([v]) => !used.has(k + ':' + v)).map(([v, n]) => ({ k, v, n, l: galLabel({ k, v }) }));
    let tags = pick('tag', facets.tags), models = pick('model', facets.models), loras = pick('lora', facets.loras);
    const btn = x => `<button class="tag" data-gk="${x.k}" data-gv="${esc(x.v)}"><span class="ja">${esc(x.l)}</span><span class="cnt">${x.n.toLocaleString()} 枚</span></button>`;
    const sec = (h, l) => (l.length ? `<h3>${h}</h3><div class="tags">${l.map(btn).join('')}</div>` : '');
    if (q) {
      const hit = new Set(P.search(q, true, 400).map(x => P.norm(x.t))), ok = x => x.l.toLowerCase().includes(q) || x.v.toLowerCase().includes(q) || (x.k === 'tag' && hit.has(P.norm(x.v)));
      const rank = x => (x.l.toLowerCase().startsWith(q) ? 0 : 1);
      const l = tags.concat(models, loras).filter(ok).sort((a, b) => rank(a) - rank(b) || b.n - a.n).slice(0, 60);
      box.innerHTML = l.length ? `<div class="tags">${l.map(btn).join('')}</div>` : `<p class="empty">「${esc($('#galFind').value.trim())}」で作った絵は${S.galQ.length ? '、今の絞り込みの中に' : ''}ありません。</p>`;
      return;
    }
    // ほとんどの絵に入っている語で絞っても意味がないので、最初の候補からは外す
    const cat = x => (P.lookup(x.v) || {}).cat, chr = tags.filter(x => cat(x) === 'character').slice(0, 12);
    tags = tags.filter(x => x.n < S.galTotal * .8 && !['quality', 'negative', 'character'].includes(cat(x))).slice(0, 24);
    box.innerHTML = sec('キャラクター', chr) + sec('よく使うタグ', tags) + (models.length > 1 ? sec('モデル', models) : '') + sec('LoRA', loras.slice(0, 12)) || '<p class="empty">絞り込める語がありません。</p>';
  }
  function setGalQ(l) { S.galQ = l; S.galSel = null; if (finding()) closeFind(); renderGalleryBar(); loadGallery(); }
  $('#galFind').addEventListener('focus', openFind);
  $('#galFind').addEventListener('input', renderFind);
  $('#galFind').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing) { const b = $('#galSug [data-gv]'); if (b && e.target.value.trim()) b.click(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeFind(); }
    if (e.key === 'Backspace' && !e.target.value && S.galQ.length) setGalQ(S.galQ.slice(0, -1));
  });
  $('#galFindX').addEventListener('click', closeFind);
  $('#galSug').addEventListener('click', e => { const b = e.target.closest('[data-gv]'); if (b) setGalQ(S.galQ.concat({ k: b.dataset.gk, v: b.dataset.gv })); });
  $('#galChips').addEventListener('click', e => { const b = e.target.closest('[data-gx]'); if (b) setGalQ(S.galQ.filter((_, i) => i !== +b.dataset.gx)); });
  // 開いた絵の語を押すと、その語の絵だけを並べる
  $('#vWords').addEventListener('click', e => {
    const b = e.target.closest('[data-gv]'); if (!b) return;
    $('#dlgView').close(); S.galFav = false; S.galQ = [{ k: b.dataset.gk, v: b.dataset.gv }]; S.galSel = null; setView('gallery');
  });

  // ── なぞって選ぶ ──
  // 長押ししたまま動かすと、押した絵から指の下の絵までをまとめて選ぶ。選択中は、横へなぞるだけで始まる（縦は一覧を送る）。
  // 選んである絵からなぞり始めると、外す
  let drag = null;
  function galIndexAt(x, y) {
    const w = $('#galWall').getBoundingClientRect(), px = Math.max(w.left + 1, Math.min(w.right - 1, x)), py = Math.max(w.top + 1, Math.min(w.bottom - 1, y));
    const g = document.elementsFromPoint(px, py).find(el => el.classList.contains('gal-grid') && el.dataset.off); if (!g) return -1;
    const b = g.getBoundingClientRect(), n = +g.dataset.len, rows = Math.ceil(n / galCols);
    const c = Math.min(galCols - 1, Math.floor((px - b.left) / b.width * galCols)), l = Math.min(rows - 1, Math.floor((py - b.top) / b.height * rows));
    return +g.dataset.off + Math.min(n - 1, l * galCols + c);
  }
  function startDrag(i, x, y, pid, el) {
    const r = S.gal[i]; if (!r || drag) return;
    const base = new Set(S.galSel || []), first = !S.galSel;
    drag = { from: i, to: i, add: !base.has(r.id), base, x, y, el };
    galSkip = true; galDelArmed = false;
    try { $('#galGrid').setPointerCapture(pid); } catch (e) { /* 指がもう離れている */ }
    applyDrag(drag); if (first) renderGallery();
    drag.raf = requestAnimationFrame(edgeScroll);
  }
  function applyDrag(d) {
    const sel = new Set(d.base), lo = Math.min(d.from, d.to), hi = Math.max(d.from, d.to); let hole = false;
    for (let i = lo; i <= hi; i++) { const r = S.gal[i]; if (!r) hole = true; else if (d.add) sel.add(r.id); else sel.delete(r.id); }
    S.galSel = d.sel = sel; markSel(); renderGalleryBar();
    // 速く送って、まだ読んでいない絵をまたいだときは、読めしだい選ぶ
    if (hole) { const w = ensureGal(lo, hi + 1), list = S.gal; if (w) w.then(() => { if (S.galSel === d.sel && S.gal === list) applyDrag(d); }); }
  }
  function moveDrag(x, y) {
    drag.x = x; drag.y = y;
    const i = galIndexAt(x, y); if (i >= 0 && i !== drag.to) { drag.to = i; applyDrag(drag); }
  }
  // 端まで来たら一覧を送る
  function edgeScroll() {
    if (!drag) return;
    const w = $('#galWall'), b = w.getBoundingClientRect(), z = 70, up = b.top + z - drag.y, dn = drag.y - (b.bottom - z), v = up > 0 ? -up : dn > 0 ? dn : 0;
    if (v) { const s = w.scrollTop; w.scrollTop += Math.sign(v) * (2 + Math.min(1.4, Math.abs(v) / z) * 14); if (w.scrollTop !== s) moveDrag(drag.x, drag.y); }
    drag.raf = requestAnimationFrame(edgeScroll);
  }
  function endDrag() {
    if (!drag) return;
    cancelAnimationFrame(drag.raf); drag = null;
    $$('#galGrid .gal-grid').forEach(dropCells); drawGal();
  }
  function markSel() {
    const sel = S.galSel;
    $$('#galGrid [data-gi]').forEach(b => { const r = S.gal[+b.dataset.gi], on = !!(sel && r && sel.has(r.id)); b.classList.toggle('sel', on); if (sel) b.setAttribute('aria-pressed', on); else b.removeAttribute('aria-pressed'); });
  }

  let galDelArmed = false;
  function setGalSel(on) { S.galSel = on ? new Set() : null; galDelArmed = false; renderGallery(); }
  async function deleteSelected() {
    const ids = Array.from(S.galSel || []); if (!ids.length) return;
    if (!galDelArmed) { galDelArmed = true; $('#galSelDel').textContent = `もう一度押すと ${ids.length} 枚を削除`; return; }
    galDelArmed = false;
    try {
      const r = await Api.deleteImages(ids);
      dropFromGal(ids); S.galSel = null; renderGallery(); loadGallery();
      toast(`${r.deleted || 0} 枚を削除しました`);
    } catch (e) { toast('削除できません：' + e.message); renderGallery(); }
  }
  async function toggleFav(r) {
    const fav = !r.fav;
    try {
      await Api.setFav(r.id, fav);
      [S.gal, S.recent, vList].forEach(list => list.forEach(x => { if (x.id === r.id) x.fav = fav; }));
      r.fav = fav;
      renderGallery(); if ($('#dlgView').open) renderViewer();
      toast(fav ? 'お気に入りに入れました' : 'お気に入りから外しました');
    } catch (e) { toast(e.message); }
  }

  // ── ビューア ──
  let vList = [], vIdx = 0;
  function openViewer(list, idx) { vList = list; vIdx = idx; renderViewer(); if (!$('#dlgView').open) $('#dlgView').showModal(); }
  function renderViewer() {
    const r = vList[vIdx], more = vList === S.gal ? ensureGal(vIdx - 2, vIdx + 4) : null;
    if (!r) { if (more) more.then(renderViewer); else $('#dlgView').close(); return; }
    $('#vImgWrap').classList.toggle('hide', !!S.prefs.blur);
    $('#vImg').src = Api.imageUrl(r.file, 'view');
    [vList[vIdx + 1], vList[vIdx - 1]].forEach(n => { if (n) new Image().src = Api.imageUrl(n.file, 'view'); });
    $('#vPos').textContent = `${vIdx + 1} / ${vList.length.toLocaleString()}`;
    $('#vPrev').disabled = vIdx <= 0; $('#vNext').disabled = vIdx >= vList.length - 1;
    const fin = [r.hr ? `高解像度化 ×${r.hr.scale}（${r.hr.upscaler}・強さ ${r.hr.denoise}）` : '', r.ad && r.ad.length ? `顔・手の補正（${r.ad.join(', ')}）` : '']
      .filter(Boolean).join('、');
    const rows = [
      ['日時', new Date(r.created * 1000).toLocaleString('ja-JP')], ['シード', r.seed], ['サイズ', `${r.width}×${r.height}`],
      ['モデル', r.model], ['サンプラー', `${r.sampler_name} / ${r.scheduler} / ${r.steps} steps / CFG ${r.cfg_scale}`],
    ].concat(fin ? [['仕上げ', fin]] : [], r.i2i ? [['作り直し', `画像から（変化の強さ ${r.i2i.denoise}）`]] : [],
      r.ref ? [['画風の参照', `あり（強さ ${r.ref.weight}）`]] : [],
      r.template ? [['ランダム枠', r.template]] : [], [['ポジティブ', r.prompt], ['ネガティブ', r.negative_prompt || '—']]);
    $('#vLine').textContent = [shortModel(r.model), `${r.steps} ステップ`, `CFG ${r.cfg_scale}`, `シード ${r.seed}`].filter(Boolean).join('・');
    const items = r.items && r.items.pos ? r.items.pos : P.parse(r.prompt);
    $('#vWords').innerHTML = P.ordered(items, S.opt.sort).map(i => `<button class="chip ${P.isLora(i) ? 'lora' : ''}" ${P.isGroup(i) ? 'disabled' : P.isLora(i) ? `data-gk="lora" data-gv="${esc(P.loraName(i.t))}"` : `data-gk="tag" data-gv="${esc(P.norm(i.t))}"`} title="この語で作った絵だけを並べる">${esc(P.isLora(i) ? P.loraName(i.t) : P.isGroup(i) ? groupLabel(i.t) : P.jaLabel(i.t) || i.t)}${i.w && P.round(i.w) !== 1 ? `<span class="w">${P.fmtW(i.w)}</span>` : ''}</button>`).join('');
    $('#vFav').classList.toggle('on', !!r.fav);
    $('#vMeta').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v == null ? '' : v)}</dd>`).join('');
    $('#vSave span').textContent = Api.isAndroid ? '保存' : 'フォルダ';
    $('#vSave').hidden = !Api.isAndroid && !(S.info && S.info.host_local);
  }
  $('#vImgWrap').addEventListener('click', () => $('#vImgWrap').classList.remove('hide'));
  function reuse(r, withSeed) {
    S.pos = r.items && r.items.pos ? r.items.pos.map(x => Object.assign({}, x)) : P.parse(r.prompt);
    S.neg = r.items && r.items.neg ? r.items.neg.map(x => Object.assign({}, x)) : P.parse(r.negative_prompt);
    const g = S.gen;
    Object.assign(g, { steps: r.steps, cfg: r.cfg_scale, sampler: r.sampler_name, scheduler: r.scheduler, model: r.model || g.model, seed: withSeed ? r.seed : -1 });
    if (r.hr) Object.assign(g, { hr: true, hrScale: r.hr.scale, hrDenoise: r.hr.denoise, hrUpscaler: r.hr.upscaler });
    else if (!r.i2i) g.hr = false;
    if (r.ad && r.ad.length) Object.assign(g, { ad: true, adModels: r.ad.slice() });
    const [bw, bh] = r.hr && r.hr.base ? r.hr.base : [r.width, r.height];
    if (!r.i2i) {
      const [w, h] = curSize();
      if (w !== bw || h !== bh) { g.aspect = 'custom'; g.w = bw; g.h = bh; }
    }
    save('gen', g);
    if (S.i2i) { S.i2i = null; save('i2i', null); }
    if (r.ref && r.ref.file) { S.style = { file: r.ref.file, weight: r.ref.weight }; save('style', S.style); }
    renderPrompt();
    $('#dlgView').close();
    setView('gen');
    toast(withSeed ? 'シードを固定して設定を読み込みました' : '設定を読み込みました');
  }
  // この画像をもとに作り直す（img2img）。タグも読み込むので、変えたいところだけ直せる
  function startI2i(r) {
    reuse(r, false);
    S.i2i = { file: r.file, id: r.id, w: r.width, h: r.height, denoise: (S.i2i && S.i2i.denoise) || load('i2iDenoise', 0.5) };
    save('i2i', S.i2i); renderGen();
    $('#words').scrollTop = 0;
    toast('この画像から作り直します。タグを変えて「生成する」を押してください', 4000);
  }
  async function saveToDevice(r) {
    if (!Api.isAndroid) { try { await Api.openFolder(); } catch (e) { toast(e.message); } return; }
    try {
      const blob = await Api.fetchBlob(r.file);
      const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
      const ok = AndroidBridge.saveImage(b64, r.file.replace(/^.*\//, ''));
      toast(ok ? '画像を「ピクチャ/PromptAtelier」に保存しました' : '保存できませんでした');
    } catch (e) { toast('保存できませんでした：' + e.message); }
  }
  let delArmed = null;
  async function deleteCurrent() {
    const r = vList[vIdx];
    if (delArmed !== r.id) { delArmed = r.id; $('#vDelete span').textContent = 'もう一度押す'; return; }
    try {
      await Api.deleteImage(r.id);
      dropFromGal([r.id]);
      if (vIdx >= vList.length) vIdx = vList.length - 1;
      renderGallery();
      toast('削除しました');
      if (!vList.length) $('#dlgView').close(); else renderViewer();
    } catch (e) { toast('削除できません：' + e.message); }
    resetDel();
  }
  function resetDel() { delArmed = null; $('#vDelete span').textContent = '削除'; }

  // ── モデル・LoRA の作例と一言 ──
  // 作例は自分で生成した画像（お気に入り優先）、無ければ Civitai の作例。一言は自分で書き換えられる
  let CATALOG = null, catAt = 0, catTimer = null;
  async function loadCatalog(force) {
    if (!S.online || (!force && CATALOG && Date.now() - catAt < 60000)) return;
    clearTimeout(catTimer);
    try { CATALOG = await Api.catalog(); catAt = Date.now(); } catch (e) { return; }
    renderGen(); renderModelItems(); renderLoraItems();
    if (CATALOG.busy) catTimer = setTimeout(() => loadCatalog(true), 5000);
  }
  const catEntry = (kind, name) => (CATALOG && CATALOG[kind === 'm' ? 'models' : 'loras'][name]) || {};
  const noteKey = (kind, name) => kind + ':' + (kind === 'm' ? String(name || '').replace(/\s*\[[0-9a-f]+\]$/i, '') : name);
  function thumbImg(e, name) {
    const src = e.own ? Api.imageUrl(e.own, true) : e.img ? Api.catalogImageUrl(e.img) : '';
    const blur = S.prefs.blur && (e.own || e.nsfw) ? ' class="nsfw"' : '';
    return src ? `<img src="${esc(src)}" alt="" loading="lazy"${blur}>` : `<i>${esc((shortModel(name) || '?').slice(0, 1).toUpperCase())}</i>`;
  }
  const thumbHtml = (e, name) => `<span class="pk-th">${thumbImg(e, name)}</span>`;
  const MODEL_WORDS = [[/^anime$/, 'アニメ調'], [/^(photorealistic|realistic|photorealism|photography)$/, '実写'], [/^semi-?realistic$/, 'セミリアル'],
    [/^2\.5d$/, '2.5D'], [/^3d$/, '3D'], [/^cartoon$/, 'カートゥーン'], [/^manga$/, '漫画風'], [/^illustration$/, 'イラスト'], [/^fantasy$/, 'ファンタジー'],
    [/^(painting|oil painting)$/, '絵画風'], [/^watercolor$/, '水彩'], [/^pixel ?art$/, 'ドット絵'], [/^(cute|kawaii)$/, 'かわいい系'], [/^furry$/, 'ケモノ'],
    [/^(portraits?)$/, '人物'], [/^landscapes?$/, '風景'], [/^(hentai|nsfw|sexy)$/, '成人向け']];
  const FAMILY_LINE = { Pony: 'Pony 系。score タグで質を上げる', Illustrious: 'アニメ調に強い Illustrious 系', SDXL: 'SDXL 系の汎用モデル', Flux: '文章で指示できる Flux 系', 'SD 1.5': '軽くて速い SD 1.5 系' };
  function wordsOf(tags, table) {
    const out = [];
    (tags || []).forEach(t => { const hit = table.find(([re]) => re.test(t)); if (hit && !out.includes(hit[1])) out.push(hit[1]); });
    return out;
  }
  function autoModelLine(m, e) {
    const w = wordsOf(e.ctags, MODEL_WORDS);
    if (!w.length) { const n = String(m).toLowerCase(); if (/real|photo/.test(n)) w.push('実写'); else if (/anime|animagine|toon/.test(n)) w.push('アニメ調'); }
    return w.length ? w.slice(0, 3).join('・') : FAMILY_LINE[modelFamily(m)];
  }
  const LORA_KINDS = [[/^character$/, 'キャラ'], [/^(style|art style)$/, '画風'], [/^clothing$/, '衣装'], [/^(poses?)$/, 'ポーズ'], [/^background$/, '背景'],
    [/^objects?$/, '小物'], [/^concept$/, 'コンセプト'], [/^(tool|detail|slider)$/, '仕上げ調整']];
  const GENERIC = new Set(['1girl', '1boy', 'solo', 'looking at viewer', 'simple background', 'white background', 'smile', 'open mouth', 'closed mouth', 'blush',
    'long hair', 'short hair', 'breasts', 'upper body', 'full body', 'standing', 'multiple girls', '2girls', 'monochrome', 'greyscale', 'masterpiece', 'best quality', 'outdoors', 'indoors']);
  function autoLoraLine(name, e) {
    let kind = wordsOf(e.ctags, LORA_KINDS)[0] || '';
    if (!kind && /detail|tweak|slider/i.test(name)) kind = '描き込みの細かさを調整';
    const tags = (e.ttags || []).filter(t => !GENERIC.has(t) && t !== (e.trig || '').toLowerCase()).map(t => P.jaLabel(t)).filter(Boolean).slice(0, 3);
    return kind && tags.length ? `${kind}：${tags.join('・')}` : kind || tags.join('・');
  }
  // LoRA の種類。自分で決めたもの → Civitai の分類 → 名前と学習タグ、の順に見て決める
  const KINDS = [['c', 'キャラクター'], ['s', 'スタイル'], ['o', 'その他']];
  function autoKind(name, e) {
    const t = e.ctags || [];
    if (t.includes('character')) return 'c';
    if (t.some(x => /^(art )?styles?$/.test(x))) return 's';
    if (wordsOf(t, LORA_KINDS).length || /detail|tweak|slider/i.test(name)) return 'o';
    if (/style|画風/i.test(name)) return 's';
    return (e.ttags || []).slice(0, 8).some(x => (P.lookup(x) || {}).cat === 'character') ? 'c' : 'o';
  }
  const loraKind = name => (S.lib.kinds || {})[name] || autoKind(name, catEntry('l', name));
  const lineOf = (kind, name) => S.lib.notes[noteKey(kind, name)] || (kind === 'm' ? autoModelLine(name, catEntry('m', name)) : autoLoraLine(name, catEntry('l', name)));
  function pickHtml(kind, name, { on, dim, state, attr }) {
    const e = catEntry(kind, name), label = kind === 'm' ? shortModel(name) : name;
    const base = e.base || (kind === 'm' ? modelFamily(name) : '');
    return `<div class="pk ${on ? 'on' : ''} ${dim ? 'dim' : ''}"><button class="pk-main" ${attr}="${esc(name)}">${thumbHtml(e, label)}<span class="pk-b">`
      + `<span class="pk-n">${esc(label)}</span><span class="pk-l">${base ? `<span class="badge">${esc(base)}</span>` : ''}${esc(lineOf(kind, name))}</span>${state ? `<span class="pk-s">${state}</span>` : ''}</span></button>`
      + `<button class="icon-btn pk-ed" data-note="${esc(noteKey(kind, name))}" data-auto="${esc(kind === 'm' ? autoModelLine(name, e) : autoLoraLine(name, e))}" title="説明を書き換える" aria-label="説明を書き換える">${ic('pen')}</button></div>`;
  }
  function openModel() {
    const models = (S.info && S.info.models) || [];
    if (!models.length) { toast(S.online ? 'Forge からモデルの一覧を取得できていません' : 'ホストPCに接続するとモデルを選べます'); return; }
    if (!$('#dlgModel').open) $('#dlgModel').showModal();
    renderModelItems(); loadCatalog();
  }
  function renderModelItems() {
    if (!$('#dlgModel').open || $('#modelItems .pk-in')) return;
    const models = (S.info && S.info.models) || [];
    $('#modelItems').innerHTML = models.map(m => pickHtml('m', m, { on: m === S.gen.model, state: m === S.gen.model ? '使用中' : '', attr: 'data-model' })).join('');
  }
  async function openLora(refresh) {
    if (!$('#dlgLora').open) { setLoraTop(); $('#dlgLora').showModal(); }
    if (!S.online) { $('#loraItems').innerHTML = '<p class="empty">ホストPCに接続すると LoRA の一覧を読み込めます。</p>'; return; }
    if (!S.loras || refresh) {
      $('#loraItems').innerHTML = '<p class="empty">読み込み中…</p>';
      try { S.loras = (await Api.loras(refresh)).items; } catch (e) { $('#loraItems').innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    }
    renderLoraItems(); loadCatalog(refresh);
  }
  const activeLoras = () => new Map(S.pos.filter(P.isLora).map(i => [P.loraName(i.t), i.w == null ? 1 : i.w]));
  // [LoRA, 今のモデルに合うか] を、使用中 → モデルに合うもの → 使った枚数の多い順 → 名前順に並べる
  function sortedLoras(q) {
    const fam = modelFamily(S.gen.model);
    const fits = l => { const b = catEntry('l', l.name).base; return !b || baseFits(b, fam); };
    return S.loras.filter(l => !q || l.name.toLowerCase().includes(q) || (l.alias || '').toLowerCase().includes(q) || lineOf('l', l.name).toLowerCase().includes(q))
      .map(l => [l, fits(l)]).sort(([a, fa], [b, fb]) => cardTop.l.has(b.name) - cardTop.l.has(a.name) || fb - fa || (cardTop.use[b.name] || 0) - (cardTop.use[a.name] || 0));
  }
  // プロンプトから1つ外す。LoRA なら呼び出しワードも外し、その語を返す。
  // 残すのは、ほかの LoRA も同じ語で呼び出すときと、ふつうのタグと同じ語を自分で入れてあったとき（by は LoRA と一緒に入れた印）
  function dropItem(type, t) {
    const it = S[type].find(x => x.t === t);
    S[type] = S[type].filter(x => x.t !== t);
    if (type !== 'pos' || !it || !P.isLora(it)) return '';
    const name = P.loraName(t), split = w => String(w || '').split(',').map(P.norm).filter(Boolean), trigOf = n => catEntry('l', n).trig;
    const mine = new Set(split(trigOf(name))), others = new Set(Array.from(activeLoras().keys()).flatMap(n => split(trigOf(n))));
    const gone = S.pos.filter(x => {
      if (P.isLora(x) || P.isGroup(x)) return false;
      const w = split(x.t); if (!w.length || w.every(k => others.has(k))) return false;
      return x.by === name || (w.every(k => mine.has(k)) && !P.lookup(x.t));
    });
    S.pos = S.pos.filter(x => !gone.includes(x));
    return gone.map(x => x.t).join('、');
  }
  function toggleLora(name) {
    const t = `<lora:${name}>`;
    if (S.pos.some(x => x.t === t)) {
      const gone = dropItem('pos', t);
      if (gone) toast(`呼び出しワード「${gone}」も外しました`, 3500, { label: '元に戻す', fn: undo });
    } else {
      S.pos.push({ t, w: 0.8 });
      const trig = catEntry('l', name).trig;
      if (trig && !S.pos.some(x => x.t.toLowerCase() === trig.toLowerCase())) { S.pos.push({ t: trig, w: 1, by: name }); toast(`呼び出しワード「${trig}」も入れました`, 3000); }
    }
    renderPrompt(); renderLoraItems();
  }
  function renderLoraItems() {
    if (!$('#dlgLora').open || !S.loras || $('#loraItems .pk-in')) return;
    const q = $('#loraSearch').value.trim().toLowerCase();
    const active = activeLoras(), all = sortedLoras(q), inK = k => (k ? all.filter(([l]) => loraKind(l.name) === k) : all), list = inK(S.loraTab);
    $('#loraTabs').innerHTML = [['', 'すべて'], ['c', 'キャラ'], ['s', 'スタイル'], ['o', 'その他']].map(([k, n]) => `<button class="${S.loraTab === k ? 'on' : ''}" data-ltab="${k}" aria-pressed="${S.loraTab === k}">${n}<small>${inK(k).length}</small></button>`).join('');
    $('#loraItems').innerHTML = list.length
      ? list.map(([l, fit]) => pickHtml('l', l.name, {
        on: active.has(l.name), dim: !fit, attr: 'data-lora',
        state: active.has(l.name) ? `追加済み ${P.fmtW(active.get(l.name))}・押すと外す` : fit ? '' : '今のモデルに合わない可能性あり',
      })).join('')
      : `<p class="empty">${all.length ? `ここには見つかりません。<button class="link" data-ltab="">「すべて」にある ${all.length} 件を見る</button>` : 'LoRA が見つかりません。'}</p>`;
  }
  // 一言の書き換え（空にすると自動に戻る）
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-note]'); if (!b) return;
    if (b.dataset.note.startsWith('l:')) { editLora(b.dataset.note.slice(2)); return; }
    const pk = b.closest('.pk'), cur = S.lib.notes[b.dataset.note] || b.dataset.auto || '';
    if (pk.querySelector('.pk-in')) return;
    const inp = document.createElement('input');
    Object.assign(inp, { className: 'input pk-in', value: cur, placeholder: '特徴を短く書く（空にすると自動の説明に戻る）', maxLength: 40 });
    inp.dataset.notein = b.dataset.note; inp.dataset.auto = b.dataset.auto || '';
    pk.append(inp); inp.focus(); inp.select();
  });
  // LoRA の種類と一言を直す。自動の判定と同じなら、保存せず自動のままにする
  function editLora(name) {
    const e = catEntry('l', name), auto = autoKind(name, e), line = autoLoraLine(name, e), nk = noteKey('l', name); let k = loraKind(name);
    const seg = () => KINDS.map(([id, n]) => `<button type="button" class="${k === id ? 'on' : ''}" data-ek="${id}" aria-pressed="${k === id}">${n}</button>`).join('');
    openPick(name, `<div class="field"><div class="lab">種類</div><div class="seg" id="ekSeg">${seg()}</div></div>`
      + `<div class="field"><label for="ekNote">説明</label><input class="input" id="ekNote" maxlength="40" placeholder="空にすると自動の説明に戻る" value="${esc(S.lib.notes[nk] || line)}"></div><button class="btn primary" type="button" data-eksave>保存</button>`, ev => {
      const b = ev.target.closest('[data-ek]');
      if (b) { k = b.dataset.ek; $('#ekSeg').innerHTML = seg(); return false; }
      if (!ev.target.closest('[data-eksave]')) return false;
      const v = $('#ekNote').value.trim(), was = loraKind(name); S.lib.kinds = Object.assign({}, S.lib.kinds);
      if (!v || v === line) delete S.lib.notes[nk]; else S.lib.notes[nk] = v;
      if (k === auto) delete S.lib.kinds[name]; else S.lib.kinds[name] = k;
      libChanged(); renderGen(); renderLoraItems();
      if (k !== was) toast(`「${KINDS.find(x => x[0] === k)[1]}」に移しました`);
      return true;
    });
  }
  function saveNote(inp) {
    if (inp.dataset.done) return;
    inp.dataset.done = '1';
    const v = inp.value.trim(), k = inp.dataset.notein;
    if (!v || v === inp.dataset.auto) delete S.lib.notes[k]; else S.lib.notes[k] = v;
    inp.remove();
    libChanged(); renderGen(); renderModelItems(); renderLoraItems();
  }
  document.addEventListener('keydown', e => {
    if (!e.target.matches('.pk-in')) return;
    if (e.key === 'Enter') { e.preventDefault(); saveNote(e.target); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.target.value = S.lib.notes[e.target.dataset.notein] || e.target.dataset.auto; saveNote(e.target); }
  });
  document.addEventListener('focusout', e => { if (e.target.matches('.pk-in')) saveNote(e.target); });

  // ── 画像から作る（生成情報の読み取り・タグの推定・Civitai で LoRA を探す） ──
  const IM = { src: null, busy: false, meta: null, tags: null, tagsError: '', tagger: null, sel: new Set(), civ: null, queries: [], onlyBase: true };
  let imPoll = null;
  function openExternal(url) {
    if (window.AndroidBridge && AndroidBridge.openUrl) { AndroidBridge.openUrl(url); return; }
    if (Api.isAndroid) { location.href = url; return; }
    if (S.info && S.info.host_local) { Api.openUrl(url).catch(() => window.open(url, '_blank', 'noopener')); return; }
    window.open(url, '_blank', 'noopener');
  }
  function modelFamily(m) {
    m = (m || '').toLowerCase();
    if (/pony/.test(m)) return 'Pony';
    if (/illustrious|noob|ilxl/.test(m)) return 'Illustrious';
    if (/flux/.test(m)) return 'Flux';
    if (/xl/.test(m)) return 'SDXL';
    return 'SD 1.5';
  }
  function baseFits(base, fam) {
    const b = (base || '').toLowerCase();
    if (fam === 'Pony') return /pony/.test(b);
    if (fam === 'Illustrious') return /illustrious|noobai/.test(b);
    if (fam === 'SDXL') return /sdxl|pony|illustrious|noobai/.test(b);
    if (fam === 'Flux') return /flux/.test(b);
    return /sd 1/.test(b);
  }
  function openImage(src) {
    clearTimeout(imPoll);
    Object.assign(IM, { src: null, busy: false, meta: null, tags: null, tagsError: '', tagger: null, sel: new Set(), civ: null, queries: [] });
    $('#imPrev').hidden = true; $('#imNote').textContent = '';
    renderImage();
    if (!$('#dlgImage').open) $('#dlgImage').showModal();
    $('#dlgImage .dlg-b').scrollTop = 0;
    inspectImage(src);
  }
  // 端末の画像を1枚選ぶ。選んだら fn に渡す
  let imPicked = null;
  function pickImage(fn) { imPicked = fn; const f = $('#imFile'); f.value = ''; f.click(); }
  async function inspectImage(src) {
    IM.src = src; IM.busy = S.online; IM.civ = null;
    $('#imPrev').src = src.image; $('#imPrev').hidden = false;
    $('#imNote').textContent = src.name || '';
    renderImage();
    if (!S.online) return;
    try {
      const r = await Api.inspect({ image: src.image });
      IM.meta = r.meta; IM.tags = r.tags; IM.tagger = r.tagger; IM.tagsError = r.tags_error || '';
      IM.sel = new Set();
      if (IM.tags) {
        IM.tags.character.forEach(([t, p]) => { if (p == null || p >= 0.75) IM.sel.add(t); });
        IM.tags.general.forEach(([t]) => IM.sel.add(t));
      }
      IM.queries = Array.from(new Set((IM.tags ? IM.tags.character.map(([t]) => t.replace(/\s*\([^)]*\)\s*$/, '')) : [])
        .concat(IM.meta ? IM.meta.loras.filter(l => !l.hash).map(l => l.name.replace(/[_-]+/g, ' ').replace(/\s*v?\d+(\.\d+)?$/i, '')) : [])));
      if (IM.queries.length || (IM.meta && IM.meta.loras.some(l => l.hash))) searchCivitai();
    } catch (e) { IM.tagsError = e.message; }
    IM.busy = false; renderImage();
  }
  async function searchCivitai() {
    const hashes = IM.meta ? IM.meta.loras.filter(l => l.hash) : [];
    if (!IM.queries.length && !hashes.length) { IM.civ = { items: [], error: '探す言葉を入れてください' }; renderImage(); return; }
    IM.civ = { loading: true, items: [] }; renderImage();
    try { const r = await Api.civitai(IM.queries, hashes); IM.civ = { items: r.items }; }
    catch (e) { IM.civ = { items: [], error: e.message }; }
    renderImage();
  }
  async function downloadTagger() {
    try { IM.tagger = await Api.taggerDownload(); } catch (e) { toast(e.message); return; }
    const tick = async () => {
      try { IM.tagger = await Api.tagger(); } catch (e) { imPoll = setTimeout(tick, 3000); return; }
      renderImage();
      if (IM.tagger.ready) { if (IM.src && $('#dlgImage').open) inspectImage(IM.src); return; }
      if (IM.tagger.downloading) imPoll = setTimeout(tick, 1000);
    };
    tick();
  }
  const fmtCount = n => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n || 0));
  function renderImage() {
    const box = $('#imBody');
    if (!IM.src) { box.innerHTML = ''; return; }
    if (!S.online) { box.innerHTML = '<p class="empty">タグの推定と LoRA 探しは、ホストPCに接続すると使えます。</p>'; return; }
    if (IM.busy) { box.innerHTML = '<p class="empty">画像を調べています…</p>'; return; }
    let h = '';
    // 1. 推定したタグ
    const t = IM.tagger || {};
    h += '<section><h3 class="lab">画像から推定したタグ' + (IM.tags ? '<button class="txt" data-im="sel-all">すべて選ぶ</button><button class="txt" data-im="sel-none">すべて外す</button>' : '') + '</h3>';
    if (IM.tags) {
      const src = { wd14: 'WD14 Tagger で推定', 'forge-tagger': 'Forge の Tagger 拡張で推定', 'forge-deepdanbooru': 'Forge の DeepDanbooru で推定', 'forge-clip': 'Forge の CLIP で推定（文章のため精度は低めです）' }[IM.tags.source] || '';
      const chip = ([tg, p]) => { const ja = P.jaLabel(tg); return `<button class="itag ${IM.sel.has(tg) ? 'on' : ''}" data-itag="${esc(tg)}" title="${esc(tg)}"><span>${esc(ja || tg)}</span>${p != null ? `<small>${Math.round(p * 100)}</small>` : ''}</button>`; };
      // 決めるボタンはタグの上に置く。タグが多い画像でも、下まで送らずに押せる
      h += `<div class="row2"><button class="btn primary" data-im="tags-replace">置き換える（${IM.sel.size}）</button><button class="btn" data-im="tags-add">今のタグに追加</button></div>`;
      if (IM.tags.character.length) h += `<div class="lab">キャラクター</div><div class="itags">${IM.tags.character.map(chip).join('')}</div>`;
      h += `<div class="itags">${IM.tags.general.map(chip).join('')}</div>
        <p class="note">${esc(src)}${IM.tags.rating && IM.tags.rating.ja ? `・判定：${esc(IM.tags.rating.ja)}` : ''}。数字は確からしさ（%）です。</p>`;
    } else if (t.builtin && !t.ready) {
      h += t.downloading
        ? `<p class="note">判定モデルをダウンロードしています… ${Math.round((t.progress || 0) * 100)}%</p><div class="progress"><div class="bar"><i style="width:${Math.round((t.progress || 0) * 100)}%"></i></div></div>`
        : `<p class="note">画像からタグを推定するには、判定モデル（WD14 Tagger・約${t.size_mb || 380}MB）をホストPCにダウンロードします。最初の1回だけです。Forge に拡張を入れる必要はありません。</p>
           ${t.error ? `<p class="note ng">${esc(t.error)}</p>` : ''}<div class="row"><button class="btn primary" data-im="dl">判定モデルをダウンロード</button></div>`;
    } else {
      h += `<p class="note">${esc(IM.tagsError || 'タグを推定できませんでした。')}</p>`;
    }
    h += '</section>';
    // 2. 埋め込まれた生成情報
    if (IM.meta) {
      const st = IM.meta.settings || {};
      const sum = [st.Model, st.Size, st.Steps && st.Steps + ' steps', st['CFG scale'] && 'CFG ' + st['CFG scale'], st.Sampler, st.Seed && 'シード ' + st.Seed].filter(Boolean).join(' · ');
      h += `<section><h3>画像に埋め込まれた生成情報</h3>
        <div class="out">${esc(IM.meta.prompt)}</div>
        ${IM.meta.negative_prompt ? `<div class="out neg-out">${esc(IM.meta.negative_prompt)}</div>` : ''}
        ${sum ? `<p class="note">${esc(sum)}</p>` : ''}
        ${IM.meta.loras.length ? `<p class="note">使った LoRA：${IM.meta.loras.map(l => `<code>${esc(l.name)}</code>`).join('、')}</p>` : ''}
        <button class="btn" data-im="meta-all">プロンプトと設定を読み込む</button><button class="btn" data-im="meta-prompt">プロンプトだけ読み込む</button></section>`;
    }
    // 3. Civitai
    const fam = modelFamily(S.gen.model);
    h += `<section><h3>Civitai で LoRA を探す</h3>
      <p class="note">画像に写っているキャラクターや、画像に書かれた LoRA の名前で探します。Civitai には似た絵柄そのものを探す仕組みがありません。</p>
      <div class="qchips">${IM.queries.map(q => `<span class="hidtag"><span>${esc(q)}</span><button class="btn sm" data-qdel="${esc(q)}">✕</button></span>`).join('')}</div>
      <form class="row" id="civForm"><input class="input" id="civQ" placeholder="キャラクター名・作品名・画風など（英語）" autocomplete="off"><button class="btn" type="submit">追加して探す</button></form>
      <label class="ck"><input type="checkbox" id="civBase" ${IM.onlyBase ? 'checked' : ''}>今のモデル（${esc(fam)}）向けだけ表示</label>`;
    if (IM.civ) {
      if (IM.civ.loading) h += '<p class="empty">Civitai で探しています…</p>';
      else if (IM.civ.error) h += `<p class="empty">${esc(IM.civ.error)}</p>`;
      else {
        let items = IM.civ.items.filter(it => S.prefs.adult || !it.nsfw);
        const all = items.length;
        if (IM.onlyBase) items = items.filter(it => it.exact || baseFits(it.base, fam));
        items.sort((a, b) => (b.exact ? 1 : 0) - (a.exact ? 1 : 0));
        h += items.length ? `<div class="civs">${items.map(it => `<div class="civ">
            ${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" class="${it.thumb_nsfw && S.prefs.blur ? 'nsfw' : ''}">` : '<div class="noimg"></div>'}
            <div class="civ-b">
              <b title="${esc(it.name)}">${esc(it.name)}</b>
              <div class="civ-m"><span class="badge ${baseFits(it.base, fam) ? 'fit' : ''}">${esc(it.base || '?')}</span>${it.exact ? '<span class="badge exact">画像で使われたもの</span>' : ''}<span>↓ ${fmtCount(it.downloads)}</span>${it.creator ? `<span>${esc(it.creator)}</span>` : ''}</div>
              ${it.words.length ? `<div class="civ-w">${it.words.slice(0, 8).map(w => `<button class="link" data-word="${esc(w)}" title="プロンプトに追加">${esc(w)}</button>`).join('')}</div>` : ''}
              <div class="row"><button class="btn sm" data-civ="${it.id}" data-host="civitai.com">civitai.com で開く</button><button class="btn sm" data-civ="${it.id}" data-host="civitai.red">civitai.red で開く</button></div>
            </div></div>`).join('')}</div>`
          : `<p class="empty">${all ? `今のモデル向けの LoRA は見つかりませんでした（ほかのモデル向けが ${all} 件あります）。` : '見つかりませんでした。'}</p>`;
      }
    } else h += `<div class="row"><button class="btn" data-im="civ">探す</button></div>`;
    h += '</section>';
    box.innerHTML = h;
  }
  // 生成情報の設定を、今の生成設定に反映する
  function applyMetaSettings(st) {
    const g = S.gen, info = S.info || {};
    const num = k => (st[k] != null && st[k] !== '' && !isNaN(+st[k]) ? +st[k] : null);
    if (num('Steps')) g.steps = num('Steps');
    if (num('CFG scale')) g.cfg = num('CFG scale');
    if (st.Sampler) g.sampler = st.Sampler;
    if (st['Schedule type']) g.scheduler = st['Schedule type'];
    if (num('Seed') != null) g.seed = num('Seed');
    const m = /^(\d+)x(\d+)$/.exec(st.Size || '');
    if (m) { g.aspect = 'custom'; g.w = +m[1]; g.h = +m[2]; }
    if (st.Model) {
      const hit = (info.models || []).find(t => t.toLowerCase().startsWith(st.Model.toLowerCase()));
      if (hit) g.model = hit; else toast(`モデル「${st.Model}」はホストに見つからないので、今のモデルのままにしました`, 4000);
    }
    if (num('Hires upscale')) Object.assign(g, { hr: true, hrScale: num('Hires upscale'), hrUpscaler: st['Hires upscaler'] || g.hrUpscaler, hrDenoise: num('Denoising strength') || g.hrDenoise });
    else g.hr = false;
    const ad = Object.keys(st).filter(k => /^ADetailer model/.test(k)).map(k => st[k]);
    if (ad.length) Object.assign(g, { ad: true, adModels: ad });
    save('gen', g);
  }
  async function warnMissingLoras(items) {
    const names = items.filter(P.isLora).map(i => P.loraName(i.t)); if (!names.length || !S.online) return;
    try { if (!S.loras) S.loras = (await Api.loras(false)).items; } catch (e) { return; }
    const have = new Set(S.loras.map(l => l.name));
    const miss = names.filter(n => !have.has(n));
    if (miss.length) toast(`ホストに無い LoRA があります：${miss.join('、')}（Civitai で探せます）`, 6000);
  }
  $('#imFile').addEventListener('change', e => {
    const done = imPicked || openImage;
    const f = e.target.files && e.target.files[0]; if (!f) return;
    if (f.size > 40e6) { toast('画像が大きすぎます（40MB まで）'); return; }
    const fr = new FileReader();
    fr.onload = () => done({ image: String(fr.result), name: f.name });
    fr.readAsDataURL(f);
  });
  $('#imBody').addEventListener('submit', e => {
    if (e.target.id !== 'civForm') return;
    e.preventDefault();
    const q = $('#civQ').value.trim(); if (!q) { searchCivitai(); return; }
    if (!IM.queries.includes(q)) IM.queries.push(q);
    searchCivitai();
  });
  $('#imBody').addEventListener('change', e => { if (e.target.id === 'civBase') { IM.onlyBase = e.target.checked; renderImage(); } });
  $('#dlgImage').addEventListener('click', e => {
    const it = e.target.closest('[data-itag]');
    if (it) { const t = it.dataset.itag; if (IM.sel.has(t)) IM.sel.delete(t); else IM.sel.add(t); renderImage(); return; }
    const qd = e.target.closest('[data-qdel]');
    if (qd) { IM.queries = IM.queries.filter(q => q !== qd.dataset.qdel); renderImage(); return; }
    const w = e.target.closest('[data-word]');
    if (w) { const t = w.dataset.word; if (!S.pos.some(x => x.t === t)) { S.pos.push({ t, w: 1 }); renderPrompt(); } toast(`「${t}」をプロンプトに追加しました`); return; }
    const c = e.target.closest('[data-civ]');
    if (c) { openExternal(`https://${c.dataset.host}/models/${c.dataset.civ}`); return; }
    const b = e.target.closest('[data-im]'); if (!b) return;
    const k = b.dataset.im;
    if (k === 'style') { const src = IM.src; $('#dlgImage').close(); useStyle(src); return; }
    if (k === 'dl') downloadTagger();
    else if (k === 'civ') searchCivitai();
    else if (k === 'sel-all') { IM.tags.character.concat(IM.tags.general).forEach(([t]) => IM.sel.add(t)); renderImage(); }
    else if (k === 'sel-none') { IM.sel.clear(); renderImage(); }
    else if (k === 'meta-all' || k === 'meta-prompt') {
      S.pos = P.parse(IM.meta.prompt); S.neg = P.parse(IM.meta.negative_prompt);
      if (k === 'meta-all') { applyMetaSettings(IM.meta.settings || {}); if (S.i2i) { S.i2i = null; save('i2i', null); } }
      renderPrompt(); warnMissingLoras(S.pos);
      $('#dlgImage').close(); setView('gen');
      toast(k === 'meta-all' ? '画像のプロンプトと設定を読み込みました' : '画像のプロンプトを読み込みました');
    } else if (k === 'tags-replace' || k === 'tags-add') {
      const order = IM.tags.character.concat(IM.tags.general).map(([t]) => t).filter(t => IM.sel.has(t));
      if (!order.length) { toast('タグが選ばれていません'); return; }
      const items = order.map(t => ({ t: P.canonical(t), w: 1 }));
      if (k === 'tags-replace') {
        // 品質タグなど、画像からは分からないタグは残す
        const keep = S.pos.filter(i => { const c = (P.lookup(i.t) || {}).cat; return P.isLora(i) || c === 'quality' || c === 'style'; });
        S.pos = keep.concat(items.filter(i => !keep.some(x => x.t === i.t)));
      } else S.pos = S.pos.concat(items.filter(i => !S.pos.some(x => x.t === i.t)));
      renderPrompt(); $('#dlgImage').close(); setView('gen');
      toast(`${items.length} 個のタグを${k === 'tags-replace' ? '読み込みました（品質・画風のタグは残しています）' : '追加しました'}`, 4000, { label: '元に戻す', fn: undo });
    }
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-image-open]')) pickImage(openImage); });
  $('#dlgImage').addEventListener('close', () => clearTimeout(imPoll));

  // ── タグ辞書 ──
  // Android 版は、ホストから受け取った新しい辞書を端末に保存して使う（アプリを入れ替えなくても辞書を更新できる）
  const idb = {
    db: null,
    open() {
      if (this.db) return this.db;
      this.db = new Promise((res, rej) => {
        const r = indexedDB.open('pa', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      return this.db;
    },
    async get(k) {
      const db = await this.open();
      return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    },
    async set(k, v) {
      const db = await this.open();
      return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
    },
  };
  const fixTags = k => { S[k].forEach(i => { if (!P.isLora(i) && !P.isGroup(i)) i.t = P.canonical(i.t); }); };
  async function bootDict() {
    let rows = null;
    if (Api.isAndroid) {
      try {
        const d = await idb.get('dict'); if (d && Array.isArray(d.data)) { rows = d.data; S.dictV = d.v; }
      } catch (e) { /* 保存領域が使えない */ }
    }
    P.loadDict(rows || 'data/dict.json').then(() => {
      // 古い保存データのタグを辞書の表記にそろえる
      ['pos', 'neg'].forEach(fixTags);
      renderPalette(); renderPrompt(); renderDictInfo(); resetUndo();
    }).catch(() => { renderPalette(); renderDictInfo(); });
  }
  async function syncDict() {
    if (!Api.isAndroid) return false;
    let changed = false;
    try {
      const r = await Api.dict('dict', S.dictV);
      if (r && !r.same && r.data) {
        const first = !S.dictV;
        await idb.set('dict', { v: r.v, data: r.data });
        S.dictV = r.v;
        // 保存していた古い辞書のまま使い続けないよう、その場で入れ替える
        await P.loadDict(r.data, true);
        ['pos', 'neg'].forEach(fixTags);
        renderPalette(); renderPrompt(); renderDictInfo();
        changed = !first;
      }
    } catch (e) { /* 取得できなければ同梱の辞書のまま */ }
    try { await idb.set('related', null); } catch (e) { /* 以前の版の関連タグを消す */ }
    if (changed) toast('タグ辞書を新しくしました', 3000);
    return changed;
  }
  $('#dictUpdate').addEventListener('click', async () => {
    const m = $('#dictMsg'), b = $('#dictUpdate');
    if (!S.online) { m.className = 'test-msg ng'; m.textContent = 'ホストPCに接続してから押してください'; return; }
    b.disabled = true; m.className = 'test-msg'; m.textContent = '確認しています…';
    try {
      const r = await Api.updateDict();
      if (!r.ok) { m.className = 'test-msg ng'; m.textContent = r.error || '取り込めませんでした'; return; }
      if (Api.isAndroid) await syncDict();
      if (r.changed && r.changed.length) {
        m.className = 'test-msg ok'; m.textContent = '新しい辞書を取り込みました';
        if (!Api.isAndroid) toast('新しい辞書を取り込みました', 8000, { label: '今すぐ反映', fn: () => location.reload() });
      } else { m.className = 'test-msg ok'; m.textContent = '辞書は最新です'; }
    } catch (e) { m.className = 'test-msg ng'; m.textContent = e.message; }
    finally { b.disabled = false; }
  });

  // ── 設定ダイアログ ──
  async function openSettings() {
    const c = Api.conn;
    $('#sBase').value = c.base; $('#sKey').value = c.key; $('#sTestMsg').textContent = '';
    const local = S.info && S.info.host_local;
    $('#setRemote').hidden = !!local; $('#setHost').hidden = !local;
    $('#pAdult').checked = S.prefs.adult; $('#pBlur').checked = S.prefs.blur;
    renderCustomCats(); renderHiddenTags(); renderDictInfo(); $('#dictMsg').textContent = '';
    if (!$('#dlgSettings').open) $('#dlgSettings').showModal();
    if (local) {
      try {
        const h = await Api.hostInfo();
        $('#hKey').textContent = h.access_key; $('#hForge').value = h.forge_url; $('#hDir').textContent = h.output_dir;
        $('#hAddrs').innerHTML = h.addresses.map(a => `<div class="addr"><span class="lbl ${a.kind === 'tailscale' ? 'ts' : ''}">${a.kind === 'tailscale' ? '外出先（Tailscale）' : '自宅 Wi-Fi'}</span><code>${esc(a.url)}</code></div>`).join('')
          || '<p class="note">ネットワークのアドレスが見つかりません。</p>';
      } catch (e) { $('#hMsg').textContent = e.message; }
    }
  }
  function renderCustomCats() {
    $('#customCats').innerHTML = S.lib.cats.map(c => `<div class="ccat" data-cc="${esc(c.id)}"><input class="input" value="${esc(c.name)}" maxlength="16" aria-label="カテゴリ名"><button class="btn sm danger" data-ccdel>削除</button></div>`).join('')
      || '<p class="note">まだありません。</p>';
  }
  function renderDictInfo() {
    $('#dictInfo').textContent = P.dictState === 'ready' ? `タグ辞書：${P.dictSize.toLocaleString()} 語（Danbooru のタグ。日本語名は翻訳したものです）`
      : P.dictState === 'error' ? 'タグ辞書を読み込めませんでした。用意してあるタグと、自分で足したタグは使えます。' : 'タグ辞書を読み込んでいます…';
  }
  function setPref(k, v) {
    S.prefs[k] = v; save('prefs', S.prefs);
    $('#app').classList.toggle('blur', !!S.prefs.blur); $('#roll').dataset.sig = ''; renderRoll();
    $('#enToggle').setAttribute('aria-pressed', String(!!S.prefs.en));
    if (k === 'adult' && !v && catOf(S.cat) && catOf(S.cat).adult) S.cat = 'quality';
    renderCats(); renderPalette(); renderChips();
  }

  // ── イベント：タグ ──
  $('#cats').addEventListener('click', e => {
    const b = e.target.closest('.cat'); if (!b) return;
    S.cat = b.dataset.cat; save('cat', S.cat); S.series = null;
    S.q = ''; $('#search').value = '';
    renderCats(); renderHint(); renderPalette();
    subGoal = null; $('#palette').scrollTop = 0; markSub();
  });
  let searchTimer = null;
  $('#search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { S.q = e.target.value; renderCats(); renderHint(); renderPalette(); $('#palette').scrollTop = 0; }, 120);
  });
  $('#hint').addEventListener('click', e => {
    if (e.target.closest('[data-editend]')) setEdit(false);
    if (e.target.closest('[data-tipend]')) { S.tip = false; save('tip', false); renderHint(); }
  });
  $('#btnList').addEventListener('click', () => $('#dlgList').showModal());
  $('#btnPrompt').addEventListener('click', () => $('#dlgPrompt').showModal());
  $('#miPresets').addEventListener('click', () => { $('#dlgPrompt').close(); $('#dlgPresets').showModal(); renderPresets(); });
  $('#miNeg').addEventListener('click', () => { $('#dlgPrompt').close(); $('#dlgNeg').showModal(); renderNegsets(); });
  $('#negFold').addEventListener('click', () => { S.negOpen = !negOpen(); save('negOpen', S.negOpen); renderChips(); if (S.negOpen && !FINE) growWords(true); });
  $('#enToggle').addEventListener('click', () => setPref('en', !S.prefs.en));
  $('#editToggle').addEventListener('click', () => setEdit(!S.edit));
  $('#hiddenTags').addEventListener('click', e => {
    const one = e.target.closest('[data-unhide]');
    if (one) { restoreTag(one.dataset.unhide); toast('一覧に戻しました'); return; }
    if (e.target.closest('[data-unhide-all]')) { setHiddenList([]); toast('すべて一覧に戻しました'); }
  });

  // タップ＝ポジティブ（ネガティブのカテゴリはネガティブ）、長押し・右クリック＝タグの詳しい画面
  let lp = null, lpFired = 0;
  const pal = $('#palette');
  pal.addEventListener('pointerdown', e => {
    const b = e.target.closest('.tag'); if (!b || e.button > 0 || S.edit || b.classList.contains('sitem')) return;
    lp = { b, x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      lpFired = Date.now(); b.classList.remove('press');
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* 無視 */ }
      openPalTag(b);
    }, 450) };
    b.classList.add('press');
  });
  const lpCancel = () => { if (lp) { clearTimeout(lp.timer); lp.b.classList.remove('press'); lp = null; } };
  pal.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) lpCancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => pal.addEventListener(ev, lpCancel));
  pal.addEventListener('scroll', () => { lpCancel(); markSub(); }, { passive: true });
  ['pointerdown', 'wheel'].forEach(ev => pal.addEventListener(ev, () => { subGoal = null; }, { passive: true }));
  pal.addEventListener('click', e => {
    const ds = e.target.closest('[data-delsset]');
    if (ds) {
      const x = S.lib.stylesets.find(s => s.id === ds.dataset.delsset);
      S.lib.stylesets = S.lib.stylesets.filter(s => s !== x); libChanged(); renderPalette();
      toast(`画風セット「${x ? x.name : ''}」を削除しました`); return;
    }
    const ss = e.target.closest('[data-sset]');
    if (ss) { const x = S.lib.stylesets.find(s => s.id === ss.dataset.sset); if (x) applyStyleSet(x); return; }
    if (e.target.closest('[data-ssave]')) { saveStyleSet(); return; }
    const dq = e.target.closest('[data-dan]');
    if (dq) { searchDanbooru(dq.dataset.dan); return; }
    const m = e.target.closest('[data-more]');
    if (m) {
      const k = m.dataset.more, page = k.includes(':') ? SUB_PAGE : DICT_PAGE;
      S.dictShown[k] = (S.dictShown[k] || page) + page * 2; renderPalette(); return;
    }
    const sj = e.target.closest('[data-subjump]');
    if (sj) {
      const g = pal.querySelector(`[data-subg="${sj.dataset.subjump}"]`), nav = pal.querySelector('.subnav');
      subGoal = +sj.dataset.subjump;
      if (g) pal.scrollTo({ top: g.offsetTop - (nav ? nav.offsetHeight : 0), behavior: 'smooth' });
      return;
    }
    if (e.target.closest('[data-sback]')) { S.series = null; renderHint(); renderPalette(); pal.scrollTop = 0; return; }
    const si = e.target.closest('.sitem');
    if (si) {
      if (S.edit) { if (si.dataset.en) deleteTag(si.dataset.en); return; }
      S.series = si.dataset.series; renderHint(); renderPalette(); pal.scrollTop = 0; return;
    }
    const b = e.target.closest('.tag'); if (!b) return;
    if (Date.now() - lpFired < 600) return;
    if (b.classList.contains('gone')) { restoreTag(b.dataset.en); toast('一覧に戻しました'); return; }
    if (S.edit) { if (S.cat === 'fav' && !S.q.trim()) toggleTagFav(b.dataset.en); else if (P.lookup(b.dataset.en)) deleteTag(b.dataset.en); return; }
    tagPicked(b, null);
  });
  pal.addEventListener('contextmenu', e => {
    const b = e.target.closest('.tag'); if (!b) return;
    e.preventDefault();
    if (S.edit || b.classList.contains('sitem') || Date.now() - lpFired < 800) return;
    lpCancel(); openPalTag(b);
  });
  // 一覧のタグの詳しい画面。選んでいるタグなら選んだタグと同じ画面、まだなら「入れる」ボタン付き
  function openPalTag(b) {
    const en = b.dataset.en;
    const type = S.pos.some(x => x.t === en) ? 'pos' : S.neg.some(x => x.t === en) ? 'neg' : null;
    openTag(type, en, b);
  }
  function tagPicked(b, type) {
    const en = b.dataset.en;
    // Danbooru で見つけたタグは、登録してから入れる
    if (b.classList.contains('dan') && !P.lookup(en) && !S.pos.concat(S.neg).some(x => x.t === en)) { openRegister([en], type || 'pos'); return; }
    if (!type) {
      if (S.pos.some(x => x.t === en)) type = 'pos';
      else if (S.neg.some(x => x.t === en)) type = 'neg';
      else type = defaultType(en);
    }
    pressTag(en, type);
  }

  // チップ：ホイールで強さを変える（PC）
  ['#chipsP', '#chipsN'].forEach(id => $(id).addEventListener('wheel', e => {
    const c = e.target.closest('.chip[data-t]'); if (!c) return;
    e.preventDefault();
    const it = S[c.dataset.type].find(x => x.t === c.dataset.t); if (!it) return;
    it.w = Math.min(2, Math.max(0, P.round(it.w + (e.deltaY < 0 ? 0.05 : -0.05))));
    coalesce = true; renderPrompt();
  }, { passive: false }));

  // プロンプト欄
  $('#dlgPrompt').addEventListener('click', e => {
    const c = e.target.closest('[data-clear]'); if (!c) return;
    $('#dlgPrompt').close();
    const all = c.dataset.clear === 'all';
    if (!S.pos.length && !(all && S.neg.length)) return;
    if (all) S.neg = [];
    S.pos = []; renderPrompt(); toast(all ? 'すべて消去しました' : 'ポジティブを消去しました', 5000, { label: '元に戻す', fn: undo });
  });
  ['optSort', 'optUnderscore', 'optBreak'].forEach(id => $('#' + id).addEventListener('change', () => {
    S.opt = { sort: $('#optSort').checked, underscore: $('#optUnderscore').checked, brk: $('#optBreak').checked, artist: S.opt.artist || 'raw' };
    save('opt', S.opt); renderPrompt();
  }));
  $('#presets').addEventListener('click', e => {
    const dp = e.target.closest('[data-delpreset]');
    if (dp) { S.lib.presets = S.lib.presets.filter(p => p.id !== dp.dataset.delpreset); libChanged(); toast('プリセットを削除しました'); return; }
    const u = e.target.closest('[data-upreset]');
    if (u) { const p = S.lib.presets.find(x => x.id === u.dataset.upreset); if (p) { $('#dlgPresets').close(); applyPreset(p.pos, p.neg, p.name); } }
  });
  $('#presetSave').addEventListener('click', () => {
      openPick('プリセットとして保存', '<form class="row" id="psForm"><input class="input" id="psName" placeholder="プリセットの名前" required><button class="btn primary" type="submit">保存</button></form>', () => false);
      $('#psForm').addEventListener('submit', ev => {
        ev.preventDefault();
        const name = $('#psName').value.trim(); if (!name) return;
        const x = { id: 'u' + Date.now().toString(36), name, pos: S.pos.map(x => Object.assign({}, x)), neg: S.neg.map(x => Object.assign({}, x)) };
        S.lib.presets.push(x);
        libChanged(); $('#dlgPick').close(); toast(`「${name}」を保存しました`);
      });
      setTimeout(() => $('#psName').focus(), 30);
  });

  $('#negsets').addEventListener('click', e => {
    const d = e.target.closest('[data-delneg]');
    if (d) { S.lib.negsets = S.lib.negsets.filter(x => x.id !== d.dataset.delneg); libChanged(); renderNegsets(); toast('セットを削除しました'); return; }
    const b = e.target.closest('[data-negset]');
    if (b) { const x = negsetById(b.dataset.negset); if (x) { $('#dlgNeg').close(); applyNegset(x); } }
  });
  $('#negSave').addEventListener('click', () => {
      if (!S.neg.length) { toast('ネガティブが空です'); return; }
      openPick('ネガティブをセットとして保存', '<form class="row" id="nsForm"><input class="input" id="nsName" placeholder="セットの名前（例：実写用）" required><button class="btn primary" type="submit">保存</button></form>', () => false);
      $('#nsForm').addEventListener('submit', ev => {
        ev.preventDefault();
        const name = $('#nsName').value.trim(); if (!name) return;
        const old = S.lib.negsets.find(x => x.name === name);
        const neg = S.neg.map(x => Object.assign({}, x));
        if (old) old.neg = neg; else S.lib.negsets.push({ id: 'n' + Date.now().toString(36), name, neg });
        libChanged(); renderNegsets(); $('#dlgPick').close(); toast(old ? `「${name}」を上書きしました` : `「${name}」を保存しました`);
      });
      setTimeout(() => $('#nsName').focus(), 30);
  });
  $('#negsets').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-negset]')) e.target.click(); });

  // 読み込み
  function fillImport(txt) {
    const r = splitParams(txt);
    $('#impPos').value = r.pos; $('#impNeg').value = r.neg || '';
  }
  async function openImport(noClip) {
    let txt = '';
    if (noClip !== true) try { txt = await readClip(); } catch (e) { txt = ''; }
    fillImport(txt || '');
    $('#impNote').textContent = txt && txt.trim() ? 'コピーした内容を入れました。直してから読み込んでください。' : '欄を長押し（PCは Ctrl+V）して、プロンプトを貼り付けてください。';
    if (!$('#dlgImport').open) $('#dlgImport').showModal();
  }
  // 貼り付け1回で反映：クリップボードのプロンプトで置き換え、「元に戻す」を出す
  function applyPasted(txt) {
    const r = splitParams(txt);
    if (!r.pos && !r.neg) return false;
    S.pos = P.parse(r.pos);
    if (r.neg !== null) S.neg = P.parse(r.neg);
    renderPrompt(); renderLoraItems();
    toastLoaded(S.pos.length + (r.neg !== null ? S.neg.length : 0));
    return true;
  }
  // 読み込んだあとのお知らせ。辞書に無いタグがあれば、そこから登録できる
  function toastLoaded(all) {
    const n = unknownTags().length;
    if (n) toast(`${all} 個を読み込みました。辞書に無いタグが ${n} 個あります`, 8000, { label: '登録', fn: () => openRegister(unknownTags()) });
    else toast(`${all} 個を読み込みました`, 5000, { label: '元に戻す', fn: undo });
  }
  async function quickPaste() {
    let txt = '';
    try { txt = await readClip(); } catch (e) { txt = ''; }
    if (txt && txt.trim() && applyPasted(txt)) return;
    openImport(true);
    $('#impPos').focus();
  }
  // WebUI の「PNG Info」形式（本文 / Negative prompt: / Steps: …）を分ける
  function splitParams(txt) {
    let t = String(txt || '').replace(/\r/g, '').trim();
    const st = t.search(/\n\s*Steps:\s*\d/); if (st >= 0) t = t.slice(0, st);
    const ni = t.search(/(^|\n)\s*Negative prompt:/i);
    if (ni < 0) return { pos: t.trim(), neg: null };
    return { pos: t.slice(0, ni).trim(), neg: t.slice(ni).replace(/^\s*Negative prompt:\s*/i, '').trim() };
  }
  async function readClip() {
    if (window.AndroidBridge && AndroidBridge.readText) return AndroidBridge.readText() || '';
    return navigator.clipboard.readText();
  }
  $$('[data-import]').forEach(b => b.addEventListener('click', () => openImport()));
  $$('[data-qpaste]').forEach(b => b.addEventListener('click', quickPaste));
  // PC：入力欄の外で Ctrl+V を押したら、そのまま反映する
  document.addEventListener('paste', e => {
    const el = e.target;
    if (el && el.closest && el.closest('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('dialog[open]') || S.view === 'gallery') return;
    const txt = e.clipboardData && e.clipboardData.getData('text');
    if (txt && txt.trim() && applyPasted(txt)) e.preventDefault();
  });
  $('#impClear').addEventListener('click', () => { $('#impPos').value = ''; $('#impNeg').value = ''; $('#impPos').focus(); });
  $('#impNow').addEventListener('click', () => { $('#impPos').value = buildPos(); $('#impNeg').value = buildNeg(); });
  // 欄に PNG Info 形式を貼り付けたときは、ポジティブとネガティブに分ける
  $('#impPos').addEventListener('paste', e => {
    const txt = e.clipboardData && e.clipboardData.getData('text');
    if (txt && splitParams(txt).neg !== null) { e.preventDefault(); fillImport(txt); }
  });
  $('#impApply').addEventListener('click', () => {
    const p = P.parse($('#impPos').value), n = P.parse($('#impNeg').value);
    if (!p.length && !n.length) { toast('プロンプトが空です'); return; }
    if (p.length) S.pos = p;
    if (n.length) S.neg = n;
    renderPrompt(); renderLoraItems();
    $('#dlgImport').close(); toastLoaded(p.length + n.length);
  });
  // LoRA
  $('#loraRefresh').addEventListener('click', () => openLora(true));
  $('#loraSearch').addEventListener('input', renderLoraItems);
  $('#dlgLora').addEventListener('click', e => { const b = e.target.closest('[data-ltab]'); if (b) { S.loraTab = b.dataset.ltab; renderLoraItems(); $('#dlgLora .dlg-b').scrollTop = 0; } });
  $('#genMain').addEventListener('click', e => {
    const t = e.target.closest('[data-ktab]'); if (!t) return;
    S.kindTab = t.dataset.ktab; save('kindTab', S.kindTab); setLoraTop(); renderGen(); $('#genMain [data-keep^="l"]').scrollLeft = 0;
  });
  $('#loraItems').addEventListener('click', e => {
    const b = e.target.closest('[data-lora]'); if (!b) return;
    toggleLora(b.dataset.lora);
  });
  $('#modelItems').addEventListener('click', e => {
    const b = e.target.closest('[data-model]'); if (!b) return;
    $('#dlgModel').close(); setGen('model', b.dataset.model);
  });
  $('#genMain').addEventListener('click', e => {
    const m = e.target.closest('[data-model]'), l = e.target.closest('[data-lora]');
    if (m) { if (m.dataset.model !== S.gen.model) setGen('model', m.dataset.model); } else if (l) toggleLora(l.dataset.lora);
  });

  // ギャラリー・ビューア
  // タップで開く（選択中は選ぶ・外す）、長押し・右クリックで選択を始める。長押しのまま動かすと、続けて選べる
  function galToggle(i) {
    const r = S.gal[i]; if (!r) return;
    if (!S.galSel) S.galSel = new Set();
    if (S.galSel.has(r.id)) S.galSel.delete(r.id); else S.galSel.add(r.id);
    galDelArmed = false; renderGallery();
  }
  let galLp = null, galLpAt = 0, galSkip = false;
  $('#galGrid').addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary) return;
    galSkip = false;
    const b = e.target.closest('[data-gi]'); if (!b || e.button > 0) return;
    galLpCancel();
    const p = galLp = { i: +b.dataset.gi, x: e.clientX, y: e.clientY, id: e.pointerId, el: b.parentNode, mouse: e.pointerType === 'mouse', timer: setTimeout(() => {
      galLp = null; galLpAt = Date.now();
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* 無視 */ }
      startDrag(p.i, p.x, p.y, p.id, p.el);
    }, 450) };
  });
  const galLpCancel = () => { if (galLp) { clearTimeout(galLp.timer); galLp = null; } };
  $('#galGrid').addEventListener('pointermove', e => {
    if (drag) { if (e.isPrimary) moveDrag(e.clientX, e.clientY); return; }
    if (!galLp) return;
    const p = galLp, dx = Math.abs(e.clientX - p.x), dy = Math.abs(e.clientY - p.y);
    if (Math.hypot(dx, dy) <= 10) return;
    galLpCancel();
    if (p.mouse || (S.galSel && dx > dy)) { startDrag(p.i, p.x, p.y, p.id, p.el); if (drag) moveDrag(e.clientX, e.clientY); }
  });
  ['pointerup', 'pointercancel'].forEach(ev => $('#galGrid').addEventListener(ev, e => { if (e.isPrimary) { galLpCancel(); endDrag(); } }));
  $('#galGrid').addEventListener('pointerleave', galLpCancel);
  // なぞっている間は、画面が送られないようにする
  $('#galGrid').addEventListener('touchmove', e => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });
  $('#galGrid').addEventListener('dragstart', e => e.preventDefault());
  window.addEventListener('scroll', galLpCancel, { passive: true, capture: true });
  $('#galGrid').addEventListener('contextmenu', e => {
    const b = e.target.closest('[data-gi]'); if (!b) return;
    e.preventDefault(); galLpCancel();
    if (!drag && Date.now() - galLpAt > 1000) galToggle(+b.dataset.gi);
  });
  $('#galGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-gi]'); if (!b) return;
    if (galSkip) { galSkip = false; return; }
    if (S.galSel) { galToggle(+b.dataset.gi); return; }
    openViewer(S.gal, +b.dataset.gi);
  });
  $('#vPrev').addEventListener('click', () => { if (vIdx > 0) { vIdx--; resetDel(); renderViewer(); } });
  $('#vNext').addEventListener('click', () => { if (vIdx < vList.length - 1) { vIdx++; resetDel(); renderViewer(); } });
  $('#vReuse').addEventListener('click', () => reuse(vList[vIdx], false));
  $('#vReuseSeed').addEventListener('click', () => reuse(vList[vIdx], true));
  $('#vSave').addEventListener('click', () => saveToDevice(vList[vIdx]));
  $('#vDelete').addEventListener('click', deleteCurrent);
  $('#vFav').addEventListener('click', () => toggleFav(vList[vIdx]));
  $('#vI2i').addEventListener('click', () => startI2i(vList[vIdx]));
  $('#vStyle').addEventListener('click', () => { const r = vList[vIdx]; $('#dlgView').close(); useStyle({ file: r.file }); });
  $('#galFav').addEventListener('click', () => { S.galFav = !S.galFav; S.galSel = null; renderGalleryBar(); loadGallery(); });
  $('#galSel').addEventListener('click', () => setGalSel(true));
  $('#galSelCancel').addEventListener('click', () => setGalSel(false));
  $('#galSelAll').addEventListener('click', async () => {
    try { S.galSel = new Set((await Api.historyIds(galFilter())).ids); } catch (e) { toast(e.message); return; }
    galDelArmed = false; renderGallery();
  });
  $('#galSelDel').addEventListener('click', deleteSelected);
  $('#dlgView').addEventListener('close', resetDel);
  let touchX = null;
  $('#dlgView').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  $('#dlgView').addEventListener('touchend', e => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 60) $(dx < 0 ? '#vNext' : '#vPrev').click();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && S.view === 'gallery' && !document.querySelector('dialog[open]')) { if (S.galSel) setGalSel(false); else setView('gen'); return; }
    if ($('#dlgView').open) { if (e.key === 'ArrowLeft') $('#vPrev').click(); if (e.key === 'ArrowRight') $('#vNext').click(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) generate();
    const typing = e.target.closest && e.target.closest('input, textarea, select');
    if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !$$('dialog[open]').length) {
      e.preventDefault(); if (e.shiftKey) redo(); else undo();
    }
    if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !$$('dialog[open]').length) { e.preventDefault(); redo(); }
  });

  // 設定
  $('#btnSettings').addEventListener('click', openSettings);
  $('#sTest').addEventListener('click', async () => {
    Api.setConn($('#sBase').value, $('#sKey').value);
    $('#sBase').value = Api.conn.base; $('#sKey').value = Api.conn.key;
    const m = $('#sTestMsg'); m.className = 'test-msg'; m.textContent = '接続しています…';
    await connect();
    m.className = 'test-msg ' + (S.online ? 'ok' : 'ng');
    m.textContent = S.online ? '接続しました' : $('#connText').textContent;
    if (S.online) setTimeout(() => $('#dlgSettings').close(), 700);
  });
  $('#hSave').addEventListener('click', async () => {
    try { await Api.saveHost({ forge_url: $('#hForge').value.trim() }); $('#hMsg').className = 'test-msg ok'; $('#hMsg').textContent = '保存しました'; connect(); }
    catch (e) { $('#hMsg').className = 'test-msg ng'; $('#hMsg').textContent = e.message; }
  });
  $('#hRegen').addEventListener('click', async () => {
    try { const r = await Api.saveHost({ regenerate_key: true }); $('#hKey').textContent = r.access_key; $('#hMsg').className = 'test-msg ok'; $('#hMsg').textContent = 'スマホ側のキーも入れ直してください'; }
    catch (e) { $('#hMsg').textContent = e.message; }
  });
  $('#hOpenDir').addEventListener('click', () => Api.openFolder().catch(e => toast(e.message)));
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-copytext]'); if (!b) return;
    toast(await copyText($('#' + b.dataset.copytext).textContent) ? 'コピーしました' : 'コピーできませんでした');
  });
  $('#pAdult').addEventListener('change', e => setPref('adult', e.target.checked));
  $('#pBlur').addEventListener('change', e => setPref('blur', e.target.checked));
  $('#catAddForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('#catAddName').value.trim(); if (!name) return;
    S.lib.cats.push({ id: 'c' + Date.now().toString(36), name });
    $('#catAddName').value = '';
    indexMyTags(); libChanged(); renderCustomCats(); renderCats();
    toast(`カテゴリ「${name}」を追加しました`);
  });
  $('#customCats').addEventListener('change', e => {
    const row = e.target.closest('[data-cc]'); if (!row) return;
    const c = S.lib.cats.find(x => x.id === row.dataset.cc), name = e.target.value.trim();
    if (!c || !name) return;
    c.name = name; indexMyTags(); libChanged(); renderCats();
  });
  $('#customCats').addEventListener('click', e => {
    const d = e.target.closest('[data-ccdel]'); if (!d) return;
    const id = d.closest('[data-cc]').dataset.cc;
    if (d.dataset.armed !== '1') { d.dataset.armed = '1'; d.textContent = 'もう一度押すと削除'; return; }
    const moved = S.lib.mytags[id] || [];
    if (moved.length) S.lib.mytags.other = (S.lib.mytags.other || []).concat(moved.map(x => x.slice(0, 2)));
    delete S.lib.mytags[id];
    S.lib.cats = S.lib.cats.filter(x => x.id !== id);
    if (S.cat === id) S.cat = 'quality';
    indexMyTags();
    libChanged(); renderCustomCats(); renderCats(); renderPalette();
    toast(moved.length ? `カテゴリを削除しました。中のタグ ${moved.length} 個は「その他」へ移しました` : '削除しました');
  });

  // Android の戻るボタン
  window.onAndroidBack = function () {
    const open = $$('dialog[open]');
    if (open.length) { open[open.length - 1].close(); return true; }
    if (S.edit) { setEdit(false); return true; }
    if (S.galSel && S.view === 'gallery') { setGalSel(false); return true; }
    if (S.view === 'gallery' && finding()) { closeFind(); return true; }
    if (S.view === 'gallery' && S.galQ.length) { setGalQ([]); return true; }
    if (S.view === 'gallery') { setView('gen'); return true; }
    if (S.wmode) { S.wmode = false; renderChips(); return true; }
    if (GW.open) { gwAsk(false); return true; }
    if (S.cat === 'series' && S.series != null && !S.q && (S.view === 'tags' || !mobile())) { S.series = null; renderHint(); renderPalette(); return true; }
    if (S.q) { S.q = ''; $('#search').value = ''; renderCats(); renderHint(); renderPalette(); return true; }
    if (S.view !== 'gen') { setView('gen'); return true; }
    return false;
  };
  matchMedia(NARROW).addEventListener('change', () => { growWords(false, true); if (S.view === 'tags') setView('gen'); renderChips(); renderGen(); });

  // ── 起動 ──
  if (S.cat !== 'fav' && !catOf(S.cat)) S.cat = 'quality';
  $('#optArtist').value = S.opt.artist || 'raw';
  $('#optArtist').addEventListener('change', e => { S.opt.artist = e.target.value; save('opt', S.opt); renderPrompt(); });
  $('#optSort').checked = S.opt.sort; $('#optUnderscore').checked = S.opt.underscore; $('#optBreak').checked = S.opt.brk;
  $('#app').classList.toggle('blur', !!S.prefs.blur);
  $('#enToggle').setAttribute('aria-pressed', String(!!S.prefs.en));
  renderPresets(); renderHint(); renderPalette(); renderPrompt(); setView('gen'); showOffline(null); renderQueue();
  bootDict();
  if (Api.isAndroid && !Api.configured()) setTimeout(openSettings, 300);
  connect();
  setInterval(() => { if (!activeJobs().length && document.visibilityState === 'visible') connect(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !S.online) connect(); });
})();
