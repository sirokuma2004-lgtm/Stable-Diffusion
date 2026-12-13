// Prompt Atelier — 画面の制御
(function () {
  'use strict';
  const P = window.Prompt, Api = window.Api, DATA = window.TAG_DATA;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mobile = () => matchMedia('(max-width: 1000px)').matches;
  const hasJa = s => /[぀-ヿ㐀-鿿]/.test(s);

  // ── 保存領域 ──
  function load(key, def) {
    try { const v = localStorage.getItem('pa.' + key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(key, v) { try { localStorage.setItem('pa.' + key, JSON.stringify(v)); } catch (e) { /* 無視 */ } }

  const GEN_DEFAULT = { model: '', aspect: '2:3', base: 'auto', w: 512, h: 768, steps: 25, cfg: 7, sampler: 'Euler a', scheduler: 'Automatic', seed: -1, batch: 1 };
  const ASPECTS = ['1:1', '3:4', '2:3', '9:16', '4:3', '3:2', '16:9'];
  const SIZE_TABLE = {
    512: { '1:1': [512, 512], '3:4': [576, 768], '2:3': [512, 768], '9:16': [432, 768], '4:3': [768, 576], '3:2': [768, 512], '16:9': [768, 432] },
    768: { '1:1': [768, 768], '3:4': [672, 896], '2:3': [640, 960], '9:16': [576, 1024], '4:3': [896, 672], '3:2': [960, 640], '16:9': [1024, 576] },
    1024: { '1:1': [1024, 1024], '3:4': [896, 1152], '2:3': [832, 1216], '9:16': [768, 1344], '4:3': [1152, 896], '3:2': [1216, 832], '16:9': [1344, 768] },
  };
  const COUNTS = [1, 2, 4, 8];
  const WPRESETS = [0.8, 0.9, 1, 1.2, 1.4];
  const DICT_PAGE = 120;

  const S = {
    pos: load('pos', null), neg: load('neg', null),
    opt: Object.assign({ sort: true, underscore: false, brk: false }, load('opt', {})),
    gen: Object.assign({}, GEN_DEFAULT, load('gen', {})),
    lib: Object.assign({ updated: 0, mytags: {}, presets: [], cats: [], hidden: [] }, load('lib', {})),
    prefs: Object.assign({ adult: true, blur: false, en: false }, load('prefs', {})),
    recent: load('recent', []),
    edit: false, series: null, view: 'tags', cat: load('cat', 'quality'), q: '', dictShown: {}, tr: null,
    info: null, loras: null, online: false, lastSeed: load('lastSeed', null),
    job: load('job', null), lastResults: [],
    gal: [], galTotal: 0, galLoaded: false,
  };
  if (!S.pos) { const p = DATA.presets[0]; S.pos = p.pos.map(t => ({ t, w: 1 })); S.neg = p.neg.map(t => ({ t, w: 1 })); }
  if (!S.neg) S.neg = [];
  if (!Array.isArray(S.lib.cats)) S.lib.cats = [];
  if (!Array.isArray(S.lib.hidden)) S.lib.hidden = [];
  P.setHidden(S.lib.hidden);
  let CATS = P.setCustomCats(S.lib.cats);

  function persistPrompt() { save('pos', S.pos); save('neg', S.neg); }

  // ── トースト ──
  let toastTimer;
  let toastFn = null;
  function toast(msg, ms = 2000, act) {
    const t = $('#toast'), b = $('#toastAct');
    $('#toastMsg').textContent = msg;
    toastFn = act ? act.fn : null;
    b.hidden = !act; b.textContent = act ? act.label : '';
    t.classList.toggle('has-act', !!act); t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.remove('show', 'has-act'); toastFn = null; }, act ? Math.max(ms, 5000) : ms);
  }
  $('#toastAct').addEventListener('click', () => {
    const fn = toastFn; toastFn = null; $('#toast').classList.remove('show', 'has-act'); clearTimeout(toastTimer);
    if (fn) fn();
  });

  // ── 消したタグ ──
  function setHiddenList(list) {
    S.lib.hidden = Array.from(new Set(list));
    P.setHidden(S.lib.hidden); libChanged();
    renderPalette();
    if ($('#dlgSettings').open) renderHiddenTags();
  }
  function hideTag(en) {
    if (P.isHidden(en)) return;
    const before = S.lib.hidden.slice();
    setHiddenList(before.concat([en]));
    const label = P.jaLabel(en) || en;
    toast(`「${label}」を一覧から消しました`, 5000, { label: '元に戻す', fn: () => setHiddenList(before) });
  }
  function restoreTag(en) { setHiddenList(S.lib.hidden.filter(t => P.norm(t) !== P.norm(en))); }
  function renderHiddenTags() {
    const list = S.lib.hidden;
    $('#hiddenTags').innerHTML = list.length
      ? list.map(t => { const ja = P.jaLabel(t); return `<span class="hidtag"><span>${esc(ja || t)}${ja ? ` <small>${esc(t)}</small>` : ''}</span><button class="btn sm" data-unhide="${esc(t)}">戻す</button></span>`; }).join('')
        + (list.length > 1 ? `<button class="btn sm" data-unhide-all>すべて戻す</button>` : '')
      : '<p class="note">ありません。タグの一覧で「整理」を押すと、要らないタグを押して消せます。</p>';
  }
  function setEdit(on) {
    S.edit = !!on;
    $('#editToggle').setAttribute('aria-pressed', String(S.edit));
    $('.palette').classList.toggle('editing', S.edit);
    renderHint();
  }

  // ── マイタグ・カテゴリ ──
  function indexMyTags() {
    CATS = P.setCustomCats(S.lib.cats || []);
    Object.entries(S.lib.mytags).forEach(([cat, list]) => list.forEach(([en, ja]) => P.indexTag(en, ja || en, P.CAT[cat] ? cat : 'other', true)));
  }
  indexMyTags();
  const catOf = id => CATS.find(c => c.id === id);
  // キャラクターは「作品」から選ぶので、カテゴリの列には出さない
  const visibleCats = () => CATS.filter(c => c.id !== 'character' && (S.prefs.adult || !c.adult));
  if (S.cat === 'character') S.cat = 'series';

  // ── 画面切り替え ──
  function setView(v) {
    if (v === 'gen' && !mobile()) v = 'tags';
    S.view = v;
    $('#app').dataset.view = v;
    closeSheet();
    $$('.bottomnav button').forEach(b => b.classList.toggle('on', b.dataset.go === v));
    $('#tnCreate').classList.toggle('on', v !== 'gallery');
    $('#tnGallery').classList.toggle('on', v === 'gallery');
    if (v === 'gallery' && !S.galLoaded) loadGallery(true);
  }
  function openSheet() { $('#app').classList.add('sheet'); }
  function closeSheet() { $('#app').classList.remove('sheet'); }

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
    let html = `<button class="cat fav ${on('recent')}" data-cat="recent">よく使う</button>`;
    html += visibleCats().map(c => {
      const n = countIn(c.id);
      return `<button class="cat ${on(c.id)} ${c.negative ? 'neg-cat' : ''}" data-cat="${esc(c.id)}">${esc(c.name)}<span class="n">${n || ''}</span></button>`;
    }).join('');
    $('#cats').innerHTML = html;
  }

  // ── タグパレット ──
  function tagBtn(en, ja, extra) {
    extra = extra || {};
    const label = ja && ja !== en ? ja : en;
    const mono = label === en;
    const sub = !mono && S.prefs.en ? `<span class="en">${esc(en)}</span>` : '';
    return `<button class="tag ${extra.mine ? 'mine' : ''} ${extra.raw ? 'raw' : ''}" data-en="${esc(en)}"${extra.ja ? ` data-ja="${esc(extra.ja)}"` : ''}${extra.cat ? ` data-cat="${esc(extra.cat)}"` : ''} title="${esc(en)}"><span class="ja ${mono ? 'mono' : ''}">${esc(label)}</span>${sub}${extra.note ? `<span class="cnt">${esc(extra.note)}</span>` : ''}</button>`;
  }
  const group = (title, inner, sub) => `<div class="group"><h3>${esc(title)}${sub ? ` <small>${esc(sub)}</small>` : ''}</h3><div class="tags">${inner}</div></div>`;
  const okTag = (en, x) => !P.isHidden(en) && (S.prefs.adult || !(x || (P.lookup(en) || {}).adult));

  function renderHint() {
    const q = S.q.trim();
    const neg = !q && catOf(S.cat) && catOf(S.cat).negative;
    const touch = matchMedia('(pointer: coarse)').matches;
    if (S.edit) {
      $('#hint').innerHTML = `<span><b class="ed">整理中</b>：${touch ? 'タップ' : 'クリック'}したタグを一覧から消します</span><span>終わったら「整理」をもう一度押してください</span>`;
      return;
    }
    if (!q && S.cat === 'series' && S.series == null) {
      $('#hint').innerHTML = '<span>「›」の付いた作品は、押すとキャラクターと衣装が出ます</span><span>作品名のタグは中で選べます</span>';
      return;
    }
    $('#hint').innerHTML = neg
      ? `<span>このカテゴリのタグは <b class="ng">ネガティブ</b> に入ります</span>`
      : touch ? `<span>タップ：<b class="ps">ポジティブ</b></span><span>長押し：<b class="ng">ネガティブ</b></span><span>もう一度押すと外れます</span>`
        : `<span>クリック：<b class="ps">ポジティブ</b></span><span>右クリック：<b class="ng">ネガティブ</b></span><span>もう一度押すと外れます</span>`;
  }

  function renderPalette() {
    const q = S.q.trim();
    let html = '';
    if (q) html = renderSearch(q);
    else if (S.cat === 'recent') {
      const list = S.recent.filter(t => okTag(t));
      html = list.length ? group('最近使ったタグ', list.map(t => tagBtn(t, P.jaLabel(t))).join(''))
        : '<p class="empty">使ったタグがここに並びます。</p>';
    } else {
      const c = catOf(S.cat) || CATS[0];
      if (c.id === 'series') { $('#palette').innerHTML = renderSeries() || '<p class="empty">作品がありません。</p>'; markPalette(); return; }
      c.groups.forEach(g => {
        const t = g.tags.filter(([en, , x]) => okTag(en, x));
        if (t.length) html += group(g.name, t.map(([en, ja]) => tagBtn(en, ja)).join(''));
      });
      const mine = (S.lib.mytags[c.id] || []).filter(([en]) => okTag(en));
      if (mine.length) html += group('マイタグ', mine.map(([en, ja]) => tagBtn(en, ja, { mine: true })).join(''));
      if (P.dictState === 'ready') {
        const all = P.dictForCat(c.id, S.prefs.adult);
        const n = S.dictShown[c.id] || DICT_PAGE;
        if (all.length) {
          html += group('辞書のタグ', all.slice(0, n).map(e => tagBtn(e.t, e.ja)).join(''), `使われている順・${all.length} 語`);
          if (all.length > n) html += `<button class="btn sm more" data-more="${esc(c.id)}">さらに表示（残り ${all.length - n} 語）</button>`;
        }
      } else if (P.dictState === 'loading') html += '<p class="empty">辞書を読み込んでいます…</p>';
      if (!html) html = '<p class="empty">まだタグがありません。上の検索から探して追加するか、選んだタグを「マイタグ」に登録してください。</p>';
    }
    $('#palette').innerHTML = html;
    markPalette();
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
        if (g.series) h += group('作品名', tagBtn(g.series.t, g.series.ja));
        if (g.chars.length) h += group('キャラクター', g.chars.map(e => tagBtn(e.t, e.ja)).join(''), '人気順');
        if (g.costumes.length) h += group('衣装', g.costumes.map(e => tagBtn(e.t, e.ja)).join(''), '人気順');
        if (!g.chars.length && !g.costumes.length) h += '<p class="empty">この作品のキャラクターは辞書にありません。</p>';
        return h;
      }
      S.series = null;
    }
    let html = '';
    const mine = ['series', 'character'].flatMap(id => S.lib.mytags[id] || []).filter(([en]) => okTag(en));
    if (mine.length) html += group('マイタグ', mine.map(([en, ja]) => tagBtn(en, ja, { mine: true })).join(''));
    html += group('作品', gs.map(g => {
      // キャラのいない作品は、ふつうのタグとしてその場で選べるようにする
      if (g.series && !g.chars.length && !g.costumes.length) return tagBtn(g.series.t, g.series.ja);
      const en = g.series ? g.series.t : '', label = g.series ? g.series.ja || en : 'その他の作品';
      const sub = S.prefs.en && en && label !== en ? `<span class="en">${esc(en)}</span>` : '';
      return `<button class="tag sitem" data-series="${esc(keyOf(g))}"${en ? ` data-en="${esc(en)}"` : ''} title="${esc(en || label)}"><span class="ja">${esc(label)}</span>${sub}<span class="cnt">${cntText(g)} ›</span></button>`;
    }).join(''), `${gs.length} 作品・人気順`);
    return html;
  }

  function renderSearch(q) {
    const res = P.search(q, S.prefs.adult, 150);
    const name = id => (P.CAT[id] ? P.CAT[id].name : '');
    let html = res.length
      ? group(`「${q}」の検索結果`, res.map(r => tagBtn(r.t, r.ja, { mine: r.mine, note: name(r.cat) })).join(''), res.length >= 150 ? '上位 150 件' : `${res.length} 件`)
      : `<p class="empty">「${esc(q)}」に一致するタグは見つかりませんでした。</p>`;
    const exact = res.some(r => P.norm(r.t) === P.norm(q) || (r.ja && r.ja === q));
    if (hasJa(q)) {
      if (S.tr && S.tr.q === q) {
        if (S.tr.state === 'busy') html += '<p class="empty">翻訳しています…</p>';
        else if (S.tr.state === 'error') html += '<p class="empty">翻訳できませんでした。英語で検索してみてください。</p>';
        else {
          const en = S.tr.en, more = P.search(en, S.prefs.adult, 40).filter(r => !res.some(x => x.t === r.t));
          html += group(`翻訳「${en}」で見つかったタグ`, more.map(r => tagBtn(r.t, r.ja, { note: name(r.cat) })).join('') + tagBtn(en, q, { raw: true, ja: q, note: '訳語をそのまま使う' }));
        }
      } else if (!exact) html += `<button class="btn sm more" data-act="translate">英語に翻訳して探す</button>`;
    } else if (P.isHidden(q)) {
      html += `<p class="empty">「${esc(q)}」は消したタグです。 <button class="link" data-unhide-q="${esc(q)}">一覧に戻す</button></p>`;
    } else if (!exact) {
      html += group('辞書にないタグ', tagBtn(q, '', { raw: true, note: 'このまま使う' }));
    }
    return html;
  }

  // 選択状態だけを付け直す（並べ直さないので、スクロール位置が保たれる）
  function markPalette() {
    const pm = new Map(S.pos.map(i => [i.t, i])), nm = new Map(S.neg.map(i => [i.t, i]));
    $$('#palette .tag').forEach(b => {
      const en = b.dataset.en, it = pm.get(en) || nm.get(en);
      b.classList.toggle('pos', pm.has(en)); b.classList.toggle('neg', nm.has(en));
      let wb = b.querySelector('.wb');
      if (it && P.round(it.w) !== 1) { if (!wb) { wb = document.createElement('span'); wb.className = 'wb'; b.appendChild(wb); } wb.textContent = P.fmtW(it.w); }
      else if (wb) wb.remove();
    });
  }

  // ── 選択中のタグ ──
  function chipHtml(it, type) {
    const lora = P.isLora(it);
    const ja = lora ? '' : P.jaLabel(it.t);
    const label = lora ? P.loraName(it.t) : ja || it.t;
    const w = P.round(it.w) === 1 ? '' : P.fmtW(it.w);
    const sub = ja && S.prefs.en ? `<span class="e">${esc(it.t)}</span>` : '';
    return `<button class="chip ${type === 'neg' ? 'neg' : ''} ${lora ? 'lora' : ''}" data-t="${esc(it.t)}" data-type="${type}" title="${esc(lora ? 'LoRA ' + label : it.t)}"><span class="t">${esc(label)}</span>${sub}${w ? `<span class="w">${w}</span>` : ''}</button>`;
  }
  const buildPos = () => P.build(S.pos, S.opt);
  const buildNeg = () => P.build(S.neg, Object.assign({}, S.opt, { brk: false }));
  function renderChips() {
    const pos = P.ordered(S.pos, S.opt.sort), neg = P.ordered(S.neg, S.opt.sort);
    $('#chipsP').innerHTML = pos.length ? pos.map(i => chipHtml(i, 'pos')).join('') : '<span class="empty">タグを押すと、ここに並びます</span>';
    $('#chipsN').innerHTML = neg.length ? neg.map(i => chipHtml(i, 'neg')).join('') : '<span class="empty">ネガティブのタグはまだありません</span>';
    $('#trayMini').innerHTML = pos.map(i => chipHtml(i, 'pos')).concat(neg.map(i => chipHtml(i, 'neg'))).join('') || '<span class="empty">タグを押すと、ここに並びます</span>';
    $('#trayCount').textContent = `${S.pos.length} タグ` + (S.neg.length ? ` ／ ネガ ${S.neg.length}` : '');
    $('#genSummary').innerHTML = pos.length
      ? pos.map(i => chipHtml(i, 'pos')).join('') + (neg.length ? `<span class="tok">ネガティブ ${neg.length} 個</span>` : '')
      : '<span class="empty">プロンプトが空です。「タグ」から選んでください。</span>';
  }
  function renderOut() {
    [['P', buildPos()], ['N', buildNeg()]].forEach(([k, s]) => {
      $('#out' + k).textContent = s || '—';
      const n = P.estimateTokens(s), el = $('#tok' + k);
      el.textContent = `約 ${n} トークン`;
      el.title = '75 トークンごとに区切って処理されます（目安）';
      el.classList.toggle('over', n > 75);
      if (k === 'P') $('#trayTok').textContent = `約 ${n} トークン`;
    });
  }
  function renderPrompt() {
    renderCats(); markPalette(); renderChips(); renderOut(); renderGen(); persistPrompt();
  }

  function recordRecent(t) {
    if (P.isLora({ t })) return;
    S.recent = [t].concat(S.recent.filter(x => x !== t)).slice(0, 60);
    save('recent', S.recent);
  }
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
      recordRecent(en);
    }
    renderPrompt();
  }
  function defaultType(en) {
    if (S.cat === 'recent' || S.q.trim()) { const i = P.lookup(en); return i && i.cat === 'negative' ? 'neg' : 'pos'; }
    return catOf(S.cat) && catOf(S.cat).negative ? 'neg' : 'pos';
  }

  // ── プリセット ──
  function renderPresets() {
    const b = DATA.presets.map(p => `<button class="pchip" data-preset="${p.id}">${esc(p.name)}</button>`);
    const u = S.lib.presets.map(p => `<span class="pchip user" data-upreset="${esc(p.id)}" role="button" tabindex="0">${esc(p.name)}<span class="x" data-delpreset="${esc(p.id)}" role="button" aria-label="${esc(p.name)} を削除">✕</span></span>`);
    $('#presets').innerHTML = b.concat(u).join('') + '<button class="pchip" id="presetSave">＋ 今の内容を保存</button><button class="pchip" id="clearAll">すべて消去</button>';
  }
  function applyPreset(pos, neg, name) {
    S.pos = pos.map(x => (typeof x === 'string' ? { t: x, w: 1 } : Object.assign({}, x)));
    S.neg = neg.map(x => (typeof x === 'string' ? { t: x, w: 1 } : Object.assign({}, x)));
    renderPrompt();
    toast(`「${name}」を読み込みました`);
  }

  // ── 翻訳（辞書で見つからない日本語だけ） ──
  async function translate(text) {
    const r = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=ja|en');
    const d = await r.json();
    if (d.responseStatus !== 200) throw new Error('translate');
    return d.responseData.translatedText.toLowerCase().replace(/[.。]$/, '').trim();
  }
  async function runTranslate() {
    const q = S.q.trim();
    S.tr = { q, state: 'busy' }; renderPalette();
    try { const en = await translate(q); if (S.q.trim() === q) S.tr = { q, state: 'ok', en }; }
    catch (e) { if (S.q.trim() === q) S.tr = { q, state: 'error' }; }
    if (S.q.trim() === q) renderPalette();
  }

  // ── 汎用の選択ダイアログ ──
  let pickHandler = null;
  function openPick(title, html, handler) {
    $('#pickTitle').textContent = title; $('#pickBody').innerHTML = html; pickHandler = handler;
    if (!$('#dlgPick').open) $('#dlgPick').showModal();
  }
  $('#pickBody').addEventListener('click', e => { if (pickHandler && pickHandler(e)) $('#dlgPick').close(); });
  $('#pickBody').addEventListener('submit', e => e.preventDefault());

  // ── ライブラリ（マイタグ・プリセット・カテゴリ）の同期 ──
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
        S.lib = Object.assign({ mytags: {}, presets: [], cats: [], hidden: [] }, remote);
        if (!Array.isArray(S.lib.hidden)) S.lib.hidden = [];
        P.setHidden(S.lib.hidden);
        save('lib', S.lib); indexMyTags(); renderPresets(); renderCats(); renderPalette(); renderPrompt();
      } else if (S.lib.updated > ((remote && remote.updated) || 0)) {
        await Api.saveLibrary(S.lib);
      }
    } catch (e) { /* 古いホストなど。同期しない */ }
  }

  // マイタグに登録（カテゴリと日本語名を選ぶ）
  function registerMyTag(en, after) {
    const info = P.lookup(en) || {};
    let cur = Object.keys(S.lib.mytags).find(c => S.lib.mytags[c].some(x => x[0] === en));
    let cat = cur || info.cat || (S.cat !== 'recent' && catOf(S.cat) ? S.cat : 'other');
    const ja0 = cur ? S.lib.mytags[cur].find(x => x[0] === en)[1] : info.ja && info.ja !== en ? info.ja : '';
    const grid = () => visibleCats().map(c => `<button type="button" class="btn sm ${c.id === cat ? 'on' : ''}" data-pickcat="${esc(c.id)}">${esc(c.name)}</button>`).join('');
    openPick('マイタグに登録', `<p class="note"><code>${esc(en)}</code></p>
      <div class="field"><label for="mtJa">日本語名</label><input class="input" id="mtJa" value="${esc(ja0)}" placeholder="空なら英語のまま表示"></div>
      <div class="field"><label>カテゴリ</label><div class="pick-grid" id="mtCats">${grid()}</div></div>
      <div class="row2">${cur ? '<button type="button" class="btn danger" data-mtdel>マイタグから外す</button>' : ''}<button type="button" class="btn primary" data-mtsave>登録</button></div>`, e => {
      const c = e.target.closest('[data-pickcat]');
      if (c) { cat = c.dataset.pickcat; $('#mtCats').innerHTML = grid(); return false; }
      const del = e.target.closest('[data-mtdel]');
      if (del) {
        S.lib.mytags[cur] = S.lib.mytags[cur].filter(x => x[0] !== en);
        libChanged(); renderPalette(); renderPrompt(); toast('マイタグから外しました');
        return true;
      }
      if (!e.target.closest('[data-mtsave]')) return false;
      const ja = $('#mtJa').value.trim();
      Object.keys(S.lib.mytags).forEach(k => { S.lib.mytags[k] = S.lib.mytags[k].filter(x => x[0] !== en); });
      (S.lib.mytags[cat] = S.lib.mytags[cat] || []).push([en, ja || en]);
      P.indexTag(en, ja || en, cat, true);
      libChanged(); renderPalette(); renderPrompt();
      toast(`「${ja || en}」を ${catOf(cat).name} に登録しました`);
      if (after) after();
      return true;
    });
  }

  // ── タグの操作ダイアログ ──
  let tagCtx = null;
  function openTag(type, t) {
    const it = S[type].find(x => x.t === t); if (!it) return;
    tagCtx = { type, t };
    const lora = P.isLora(it);
    $('#tagJa').textContent = lora ? P.loraName(t) : P.jaLabel(t) || t;
    $('#tagEn').textContent = lora ? 'LoRA' : t;
    $('#tagFlip').hidden = lora; $('#tagMine').hidden = lora; $('#tagHide').hidden = lora;
    $('#tagHide').textContent = P.isHidden(t) ? '一覧に戻す（消したタグ）' : 'このタグを一覧から消す';
    $('#tagFlip').textContent = type === 'pos' ? 'ネガティブへ移す' : 'ポジティブへ移す';
    $('#tagFlip').className = 'btn ' + (type === 'pos' ? 'neg' : 'pos');
    const mine = Object.values(S.lib.mytags).some(l => l.some(x => x[0] === t));
    $('#tagMine').textContent = mine ? 'マイタグの設定を変える' : 'カテゴリ・日本語名を設定してマイタグに登録';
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
    syncTagW(it.w); renderPrompt();
  }
  $('#tagRange').addEventListener('input', e => setTagW(parseFloat(e.target.value)));
  $('#tagPre').addEventListener('click', e => { const b = e.target.closest('[data-w]'); if (b) setTagW(+b.dataset.w); });
  $('#tagFlip').addEventListener('click', () => {
    const { type, t } = tagCtx, other = type === 'pos' ? 'neg' : 'pos';
    const it = S[type].find(x => x.t === t);
    S[type] = S[type].filter(x => x.t !== t); S[other] = S[other].filter(x => x.t !== t).concat(it ? [it] : []);
    renderPrompt(); $('#dlgTag').close();
  });
  $('#tagRemove').addEventListener('click', () => {
    S[tagCtx.type] = S[tagCtx.type].filter(x => x.t !== tagCtx.t);
    renderPrompt(); renderLoraItems(); $('#dlgTag').close();
  });
  $('#tagMine').addEventListener('click', () => { const t = tagCtx.t; $('#dlgTag').close(); registerMyTag(t); });
  $('#tagHide').addEventListener('click', () => {
    const t = tagCtx.t; $('#dlgTag').close();
    if (P.isHidden(t)) { restoreTag(t); toast('一覧に戻しました'); } else hideTag(t);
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
  async function copyPrompt(which) {
    const s = which === 'pos' ? buildPos() : buildNeg();
    if (!s) { toast('コピーするタグがありません'); return; }
    toast(await copyText(s) ? (which === 'pos' ? 'ポジティブをコピーしました' : 'ネガティブをコピーしました') : 'コピーできませんでした。出力欄を長押しして選択してください');
  }

  // ── 接続 ──
  function setConnPill(state, text) {
    $('#connDot').className = 'dot ' + state;
    $('#connText').textContent = text;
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
    $$('[data-generate]').forEach(b => { b.disabled = !!offlineMsg || !!S.job; b.textContent = S.job ? '生成中…' : '生成する'; });
    $$('[data-stop]').forEach(b => { b.hidden = !S.job; });
    $('#bnGen').hidden = !S.job;
  }
  async function connect() {
    if (!Api.configured()) {
      S.online = false;
      setConnPill('', '接続先が未設定');
      showOffline('ホストPCの接続先が設定されていません。プロンプトの作成とコピーは今のまま使えます。');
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
      } else {
        setConnPill('warn', 'Forge が応答しません');
        showOffline(`ホストには接続できましたが、Forge（${info.forge.url}）が応答しません。Forge を --api 付きで起動してください。`);
      }
      if (!wasOnline) {
        syncLibrary();
        if (S.job) pollJob();
        if (S.view === 'gallery') loadGallery(true);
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
  const curBase = () => (S.gen.base === 'auto' ? modelBase(S.gen.model) : +S.gen.base);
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
  function genMainHtml(dock) {
    const info = S.info || {};
    const models = info.models || [];
    if (!S.gen.model || (models.length && !models.includes(S.gen.model))) S.gen.model = info.current_model || models[0] || S.gen.model;
    const g = S.gen, [w, h] = curSize();
    const loras = S.pos.filter(P.isLora);
    const model = `<div class="field"><label>モデル</label><select class="input" data-g="model" aria-label="モデル">${models.length ? opts(models, g.model) : `<option>${esc(g.model || '（未取得）')}</option>`}</select></div>`;
    const lora = dock
      ? `<button class="btn sm" data-act="lora">LoRA${loras.length ? ` ${loras.length} 個` : ' を追加'}</button>`
      : `<div class="field"><div class="lab">LoRA</div><div class="lora-row">${loras.map(i => chipHtml(i, 'pos')).join('')}<button class="btn sm" data-act="lora">＋ LoRA</button></div></div>`;
    const asp = ASPECTS.map(a => {
      const [aw, ah] = a.split(':').map(Number), k = 14 / Math.max(aw, ah);
      return `<button class="asp ${g.aspect === a ? 'on' : ''}" data-asp="${a}" title="${(SIZE_TABLE[curBase()] || SIZE_TABLE[512])[a].join('×')}"><i style="width:${Math.round(aw * k)}px;height:${Math.round(ah * k)}px"></i>${a}</button>`;
    }).join('');
    const aspects = `<div class="field"><div class="lab">縦横比<span class="size-t">${w}×${h}</span></div><div class="aspects">${asp}</div></div>`;
    const count = `<div class="field"><label>枚数</label><div class="seg">${COUNTS.map(n => `<button data-n="${n}" class="${g.batch === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
    return model + lora + aspects + count;
  }
  function advHtml() {
    const info = S.info || {}, g = S.gen, [w, h] = curSize();
    const samplers = info.samplers && info.samplers.length ? info.samplers : ['Euler a', 'Euler', 'DPM++ 2M', 'DPM++ SDE'];
    const scheds = info.schedulers && info.schedulers.length ? info.schedulers : ['Automatic', 'Karras', 'Exponential'];
    const baseOpt = [['auto', `自動（このモデルは ${modelBase(g.model)}）`], ['512', '512（SD1.5）'], ['768', '768'], ['1024', '1024（SDXL）']]
      .map(([v, l]) => `<option value="${v}" ${String(g.base) === v ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="advgrid">
      <div class="field"><label>ステップ数</label><input class="input num" type="number" min="1" max="150" data-g="steps" value="${g.steps}"></div>
      <div class="field"><label>CFG</label><input class="input num" type="number" min="1" max="30" step="0.5" data-g="cfg" value="${g.cfg}"></div>
      <div class="field"><label>サンプラー</label><select class="input" data-g="sampler">${opts(samplers, g.sampler)}</select></div>
      <div class="field"><label>スケジューラ</label><select class="input" data-g="scheduler">${opts(scheds, g.scheduler)}</select></div>
      <div class="field wide"><label>シード（-1 でランダム）</label><div class="seed"><input class="input num" type="number" data-g="seed" value="${g.seed}"><button class="btn sm" data-act="seedRandom">ランダム</button><button class="btn sm" data-act="seedLast">前回</button></div></div>
      <div class="field"><label>基準サイズ</label><select class="input" data-g="base">${baseOpt}</select></div>
      <div class="field"><label>幅 × 高さ（直接指定）</label><div class="wh"><input class="input num" type="number" step="8" min="64" max="2048" data-g="w" value="${w}">×<input class="input num" type="number" step="8" min="64" max="2048" data-g="h" value="${h}"></div></div>
    </div>`;
  }
  function renderGen() {
    $('#genMain').innerHTML = genMainHtml(false);
    $('#genDock').innerHTML = genMainHtml(true);
    $$('[data-advslot]').forEach(el => { el.innerHTML = advHtml(); });
    const g = S.gen;
    $$('[data-advsum]').forEach(el => { el.textContent = `${g.steps} steps · CFG ${g.cfg} · ${g.sampler} · ${g.seed < 0 ? 'シード ランダム' : 'シード ' + g.seed}`; });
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
    else g[key] = val;
    save('gen', g); renderGen();
  }
  document.addEventListener('change', e => {
    const el = e.target.closest('[data-g]'); if (el) setGen(el.dataset.g, el.value);
  });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-asp]');
    if (a) { S.gen.aspect = a.dataset.asp; save('gen', S.gen); renderGen(); return; }
    const n = e.target.closest('[data-n]');
    if (n) { S.gen.batch = +n.dataset.n; save('gen', S.gen); renderGen(); return; }
    const act = e.target.closest('[data-act]');
    if (act) {
      const k = act.dataset.act;
      if (k === 'lora') openLora(false);
      else if (k === 'seedRandom') setGen('seed', -1);
      else if (k === 'seedLast') { if (S.lastSeed == null) toast('まだ生成していません'); else { setGen('seed', S.lastSeed); toast(`シード ${S.lastSeed} を使います`); } }
      else if (k === 'retry') connect();
      else if (k === 'settings') openSettings();
      else if (k === 'translate') runTranslate();
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) { setView(go.dataset.go); return; }
    const cp = e.target.closest('[data-copy]');
    if (cp) { copyPrompt(cp.dataset.copy); return; }
    const gen = e.target.closest('[data-generate]');
    if (gen) { generate(); return; }
    const stop = e.target.closest('[data-stop]');
    if (stop) { Api.interrupt().then(() => setProg(null, '中断しています…')).catch(err => toast(err.message)); return; }
    const chip = e.target.closest('.chip[data-t]');
    if (chip) { openTag(chip.dataset.type, chip.dataset.t); return; }
  });

  // ── 生成 ──
  let pollTimer = null;
  async function generate() {
    if (S.job) return;
    const prompt = buildPos();
    if (!prompt) { toast('ポジティブプロンプトが空です'); return; }
    const g = S.gen, [w, h] = curSize();
    const body = {
      prompt, negative_prompt: buildNeg(), width: w, height: h, steps: g.steps, cfg_scale: g.cfg,
      sampler_name: g.sampler, scheduler: g.scheduler, seed: g.seed, batch_size: g.batch, model: g.model,
      items: { pos: S.pos, neg: S.neg },
    };
    $$('[data-generate]').forEach(b => { b.disabled = true; });
    try {
      const r = await Api.generate(body);
      S.job = r.job_id; save('job', S.job);
      pollJob();
    } catch (e) {
      syncGenButtons();
      toast('生成を開始できません：' + e.message, 3500);
    }
  }
  function setProg(pct, text) {
    $$('[data-progress]').forEach(el => { el.hidden = false; if (pct != null) el.querySelector('.bar i').style.width = pct + '%'; });
    $$('[data-progress] .prog-t, [data-progtext]').forEach(el => { el.textContent = text; });
  }
  function endProgressUI() {
    $$('[data-progress]').forEach(el => { el.hidden = true; });
    $$('[data-progtext]').forEach(el => { el.textContent = ''; });
    syncGenButtons();
  }
  function pollJob() {
    clearTimeout(pollTimer);
    if (!S.job) return;
    syncGenButtons(); setProg(0, '順番待ち…');
    const tick = async () => {
      let j;
      try { j = await Api.job(S.job); } catch (e) {
        if (e.status === 404) { S.job = null; save('job', null); endProgressUI(); return; }
        setProg(null, '接続が途切れました。再接続しています…（生成はホストで続いています）');
        pollTimer = setTimeout(tick, 3000); return;
      }
      if (j.state === 'queued') setProg(0, j.queue_pos > 0 ? `順番待ち（前に ${j.queue_pos} 件）` : '開始待ち…');
      else if (j.state === 'running') {
        const pct = Math.round((j.progress || 0) * 100);
        setProg(pct, `${pct}%` + (j.eta ? `　残り約 ${Math.ceil(j.eta)} 秒` : '') + (j.step_text ? `　${j.step_text}` : ''));
        if (j.preview) showLivePreview(j.preview);
      }
      if (['done', 'error', 'interrupted'].includes(j.state)) {
        S.job = null; save('job', null); endProgressUI();
        if (j.results && j.results.length) {
          S.lastResults = j.results; renderResults();
          S.lastSeed = j.results[0].seed; save('lastSeed', S.lastSeed);
          S.galLoaded = false;
          toast(j.state === 'interrupted' ? `中断しました（${j.results.length} 枚を保存）` : `${j.results.length} 枚生成しました`);
        } else if (j.state === 'error') toast('生成に失敗しました：' + (j.error || ''), 5000);
        else if (j.state === 'interrupted') toast('中断しました');
        return;
      }
      pollTimer = setTimeout(tick, 800);
    };
    tick();
  }
  function showLivePreview(src) {
    let live = $('#results .live');
    if (!live) { $('#results').innerHTML = '<img class="live shown" alt="生成途中のプレビュー">'; live = $('#results .live'); }
    live.src = src;
  }
  function renderResults() {
    const imgs = S.lastResults.map((r, i) => `<img src="${esc(Api.imageUrl(r.file, false))}" data-ri="${i}" alt="生成画像 ${i + 1}" loading="lazy">`).join('');
    $('#results').innerHTML = imgs;
    $('#thumbs').innerHTML = S.lastResults.slice(0, 8).map((r, i) => `<img src="${esc(Api.imageUrl(r.file, true))}" data-ri="${i}" alt="生成画像 ${i + 1}">`).join('');
  }
  ['#results', '#thumbs'].forEach(id => $(id).addEventListener('click', e => { const i = e.target.closest('[data-ri]'); if (i) openViewer(S.lastResults, +i.dataset.ri); }));

  // ── ギャラリー ──
  const PAGE = 60;
  async function loadGallery(reset) {
    if (!S.online) { $('#galGrid').innerHTML = '<p class="empty">ホストPCに接続すると、生成した画像がここに並びます。</p>'; $('#galMore').hidden = true; return; }
    try {
      const r = await Api.history(reset ? 0 : S.gal.length, PAGE);
      S.gal = reset ? r.items : S.gal.concat(r.items);
      S.galTotal = r.total; S.galLoaded = true;
      renderGallery();
    } catch (e) { toast('ギャラリーを読み込めません：' + e.message); }
  }
  function renderGallery() {
    $('#galCount').textContent = `${S.galTotal} 枚`;
    $('#galGrid').innerHTML = S.gal.length
      ? S.gal.map((r, i) => `<button data-gi="${i}" aria-label="画像 ${i + 1} を開く"><img src="${esc(Api.imageUrl(r.file, true))}" alt="" loading="lazy"></button>`).join('')
      : '<p class="empty">まだ画像がありません。「生成」から作ってみてください。</p>';
    $('#galMore').hidden = S.gal.length >= S.galTotal;
  }

  // ── ビューア ──
  let vList = [], vIdx = 0;
  function openViewer(list, idx) { vList = list; vIdx = idx; renderViewer(); if (!$('#dlgView').open) $('#dlgView').showModal(); }
  function renderViewer() {
    const r = vList[vIdx]; if (!r) { $('#dlgView').close(); return; }
    $('#vImgWrap').classList.toggle('hide', !!S.prefs.blur);
    $('#vImg').src = Api.imageUrl(r.file, false);
    $('#vPos').textContent = `${vIdx + 1} / ${vList.length}`;
    $('#vPrev').disabled = vIdx <= 0; $('#vNext').disabled = vIdx >= vList.length - 1;
    const rows = [
      ['日時', new Date(r.created * 1000).toLocaleString('ja-JP')], ['シード', r.seed], ['サイズ', `${r.width}×${r.height}`],
      ['モデル', r.model], ['サンプラー', `${r.sampler_name} / ${r.scheduler} / ${r.steps} steps / CFG ${r.cfg_scale}`],
      ['ポジティブ', r.prompt], ['ネガティブ', r.negative_prompt || '—'],
    ];
    $('#vMeta').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v == null ? '' : v)}</dd>`).join('');
    $('#vSave').textContent = Api.isAndroid ? '端末に保存' : 'フォルダを開く';
    $('#vSave').hidden = !Api.isAndroid && !(S.info && S.info.host_local);
  }
  $('#vImgWrap').addEventListener('click', () => $('#vImgWrap').classList.remove('hide'));
  function reuse(r, withSeed) {
    S.pos = r.items && r.items.pos ? r.items.pos.map(x => Object.assign({}, x)) : P.parse(r.prompt);
    S.neg = r.items && r.items.neg ? r.items.neg.map(x => Object.assign({}, x)) : P.parse(r.negative_prompt);
    const g = S.gen;
    Object.assign(g, { steps: r.steps, cfg: r.cfg_scale, sampler: r.sampler_name, scheduler: r.scheduler, model: r.model || g.model, seed: withSeed ? r.seed : -1 });
    const [w, h] = curSize();
    if (w !== r.width || h !== r.height) { g.aspect = 'custom'; g.w = r.width; g.h = r.height; }
    save('gen', g);
    renderPrompt();
    $('#dlgView').close();
    setView(mobile() ? 'gen' : 'tags');
    toast(withSeed ? 'シードを固定して設定を読み込みました' : '設定を読み込みました');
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
    if (delArmed !== r.id) { delArmed = r.id; $('#vDelete').textContent = 'もう一度押すと削除'; return; }
    try {
      await Api.deleteImage(r.id);
      S.gal = S.gal.filter(x => x.id !== r.id); S.galTotal = Math.max(0, S.galTotal - 1);
      S.lastResults = S.lastResults.filter(x => x.id !== r.id);
      vList = vList.filter(x => x.id !== r.id);
      if (vIdx >= vList.length) vIdx = vList.length - 1;
      renderGallery(); renderResults();
      toast('削除しました');
      if (!vList.length) $('#dlgView').close(); else renderViewer();
    } catch (e) { toast('削除できません：' + e.message); }
    resetDel();
  }
  function resetDel() { delArmed = null; $('#vDelete').textContent = '削除'; }

  // ── LoRA ──
  async function openLora(refresh) {
    if (!$('#dlgLora').open) $('#dlgLora').showModal();
    if (!S.online) { $('#loraItems').innerHTML = '<p class="empty">ホストPCに接続すると LoRA の一覧を読み込めます。</p>'; return; }
    if (!S.loras || refresh) {
      $('#loraItems').innerHTML = '<p class="empty">読み込み中…</p>';
      try { S.loras = (await Api.loras(refresh)).items; } catch (e) { $('#loraItems').innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    }
    renderLoraItems();
  }
  function renderLoraItems() {
    if (!$('#dlgLora').open) return;
    const q = $('#loraSearch').value.trim().toLowerCase();
    const active = new Set(S.pos.filter(P.isLora).map(i => P.loraName(i.t)));
    const list = (S.loras || []).filter(l => !q || l.name.toLowerCase().includes(q) || (l.alias || '').toLowerCase().includes(q));
    $('#loraItems').innerHTML = list.length
      ? list.map(l => `<button class="lora-item" data-lora="${esc(l.name)}"><span class="nm">${esc(l.name)}</span>${active.has(l.name) ? '<span class="on">追加済み（押すと外す）</span>' : ''}</button>`).join('')
      : '<p class="empty">LoRA が見つかりません。</p>';
  }

  // ── 読み込み・まとめて登録 ──
  function renderImportNew(tags) {
    if (!tags.length) { $('#impNew').innerHTML = ''; return; }
    const catOpts = visibleCats().map(c => `<option value="${esc(c.id)}" ${c.id === 'other' ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    $('#impNew').innerHTML = `<section><h3>辞書にないタグ（${tags.length} 個）</h3>
      <p class="note">チェックしたタグをマイタグに登録します。日本語名は空でもかまいません。</p>
      <div class="newtags">${tags.map(t => `<label class="newtag" data-nt="${esc(t)}"><input type="checkbox" checked><code title="${esc(t)}">${esc(t)}</code><input class="input" placeholder="日本語名"><select class="input">${catOpts}</select></label>`).join('')}</div>
      <div class="row"><button class="btn primary" id="impReg">まとめて登録</button></div></section>`;
  }

  // ── 設定ダイアログ ──
  async function openSettings() {
    const c = Api.conn;
    $('#sBase').value = c.base; $('#sKey').value = c.key; $('#sTestMsg').textContent = '';
    const local = S.info && S.info.host_local;
    $('#setRemote').hidden = !!local; $('#setHost').hidden = !local;
    $('#pAdult').checked = S.prefs.adult; $('#pBlur').checked = S.prefs.blur; $('#pEn').checked = S.prefs.en;
    renderCustomCats(); renderHiddenTags(); renderDictInfo();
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
      : P.dictState === 'error' ? 'タグ辞書を読み込めませんでした。手選びのタグとマイタグは使えます。' : 'タグ辞書を読み込んでいます…';
  }
  function setPref(k, v) {
    S.prefs[k] = v; save('prefs', S.prefs);
    $('#app').classList.toggle('blur', !!S.prefs.blur);
    $('#enToggle').setAttribute('aria-pressed', String(!!S.prefs.en));
    if (k === 'adult' && !v && catOf(S.cat) && catOf(S.cat).adult) S.cat = 'quality';
    renderCats(); renderPalette(); renderChips();
  }

  // ── イベント：タグ ──
  $('#cats').addEventListener('click', e => {
    const b = e.target.closest('.cat'); if (!b) return;
    S.cat = b.dataset.cat; save('cat', S.cat); S.series = null;
    S.q = ''; $('#search').value = ''; S.tr = null;
    renderCats(); renderHint(); renderPalette();
    $('#palette').scrollTop = 0;
    if (mobile()) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  });
  let searchTimer = null;
  $('#search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { S.q = e.target.value; S.tr = null; renderCats(); renderHint(); renderPalette(); $('#palette').scrollTop = 0; }, 120);
  });
  $('#enToggle').addEventListener('click', () => setPref('en', !S.prefs.en));
  $('#editToggle').addEventListener('click', () => setEdit(!S.edit));
  $('#hiddenTags').addEventListener('click', e => {
    const one = e.target.closest('[data-unhide]');
    if (one) { restoreTag(one.dataset.unhide); toast('一覧に戻しました'); return; }
    if (e.target.closest('[data-unhide-all]')) { setHiddenList([]); toast('すべて一覧に戻しました'); }
  });

  // タップ＝ポジティブ、長押し・右クリック＝ネガティブ
  let lp = null, lpFired = 0;
  const pal = $('#palette');
  pal.addEventListener('pointerdown', e => {
    const b = e.target.closest('.tag'); if (!b || e.button > 0 || S.edit || b.classList.contains('sitem')) return;
    lp = { b, x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      lpFired = Date.now(); b.classList.remove('press');
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (er) { /* 無視 */ }
      tagPicked(b, 'neg');
    }, 450) };
    b.classList.add('press');
  });
  const lpCancel = () => { if (lp) { clearTimeout(lp.timer); lp.b.classList.remove('press'); lp = null; } };
  pal.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) lpCancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => pal.addEventListener(ev, lpCancel));
  pal.addEventListener('scroll', lpCancel, { passive: true });
  pal.addEventListener('click', e => {
    const uq = e.target.closest('[data-unhide-q]');
    if (uq) { restoreTag(uq.dataset.unhideQ); toast('一覧に戻しました'); return; }
    const m = e.target.closest('[data-more]');
    if (m) { S.dictShown[m.dataset.more] = (S.dictShown[m.dataset.more] || DICT_PAGE) + DICT_PAGE * 2; renderPalette(); return; }
    if (e.target.closest('[data-sback]')) { S.series = null; renderHint(); renderPalette(); pal.scrollTop = 0; return; }
    const si = e.target.closest('.sitem');
    if (si) {
      if (S.edit) { if (si.dataset.en) hideTag(si.dataset.en); return; }
      S.series = si.dataset.series; renderHint(); renderPalette(); pal.scrollTop = 0; return;
    }
    const b = e.target.closest('.tag'); if (!b) return;
    if (S.edit) { if (!b.classList.contains('raw')) hideTag(b.dataset.en); return; }
    if (Date.now() - lpFired < 600) return;
    tagPicked(b, null);
  });
  pal.addEventListener('contextmenu', e => {
    const b = e.target.closest('.tag'); if (!b) return;
    e.preventDefault();
    if (S.edit || b.classList.contains('sitem') || Date.now() - lpFired < 800) return;
    lpCancel(); tagPicked(b, 'neg');
  });
  function tagPicked(b, type) {
    const en = b.dataset.en;
    if (b.dataset.ja && !P.lookup(en)) P.indexTag(en, b.dataset.ja, null, false);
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
    renderPrompt();
  }, { passive: false }));

  // プロンプト欄
  $('#composer').addEventListener('click', e => {
    const c = e.target.closest('[data-clear]');
    if (c) { S[c.dataset.clear] = []; renderPrompt(); }
  });
  ['optSort', 'optUnderscore', 'optBreak'].forEach(id => $('#' + id).addEventListener('change', () => {
    S.opt = { sort: $('#optSort').checked, underscore: $('#optUnderscore').checked, brk: $('#optBreak').checked };
    save('opt', S.opt); renderPrompt();
  }));
  $('#trayOpen').addEventListener('click', openSheet);
  $('#closeSheet').addEventListener('click', closeSheet);
  $('#app').addEventListener('click', e => { if (e.target === $('#app')) closeSheet(); });

  $('#presets').addEventListener('click', e => {
    const dp = e.target.closest('[data-delpreset]');
    if (dp) { S.lib.presets = S.lib.presets.filter(p => p.id !== dp.dataset.delpreset); libChanged(); toast('プリセットを削除しました'); return; }
    const b = e.target.closest('[data-preset]');
    if (b) { const p = DATA.presets.find(x => x.id === b.dataset.preset); applyPreset(p.pos, p.neg, p.name); return; }
    const u = e.target.closest('[data-upreset]');
    if (u) { const p = S.lib.presets.find(x => x.id === u.dataset.upreset); if (p) applyPreset(p.pos, p.neg, p.name); return; }
    if (e.target.closest('#clearAll')) { S.pos = []; S.neg = []; renderPrompt(); toast('すべて消去しました'); return; }
    if (e.target.closest('#presetSave')) {
      openPick('プリセットとして保存', '<form class="row" id="psForm"><input class="input" id="psName" placeholder="プリセットの名前" required><button class="btn primary" type="submit">保存</button></form>', () => false);
      $('#psForm').addEventListener('submit', ev => {
        ev.preventDefault();
        const name = $('#psName').value.trim(); if (!name) return;
        S.lib.presets.push({ id: 'u' + Date.now().toString(36), name, pos: S.pos.map(x => Object.assign({}, x)), neg: S.neg.map(x => Object.assign({}, x)) });
        libChanged(); $('#dlgPick').close(); toast(`「${name}」を保存しました`);
      });
      setTimeout(() => $('#psName').focus(), 30);
    }
  });

  // 読み込み
  $('#btnImport').addEventListener('click', () => { $('#impPos').value = buildPos(); $('#impNeg').value = buildNeg(); $('#impNew').innerHTML = ''; $('#dlgImport').showModal(); });
  $('#impApply').addEventListener('click', () => {
    S.pos = P.parse($('#impPos').value); S.neg = P.parse($('#impNeg').value);
    S.pos.concat(S.neg).forEach(i => recordRecent(i.t));
    renderPrompt();
    const unknown = S.pos.concat(S.neg).filter(i => !P.isLora(i) && !P.lookup(i.t)).map(i => i.t);
    toast(`${S.pos.length + S.neg.length} 個のタグを読み込みました`);
    if (unknown.length) renderImportNew(unknown); else $('#dlgImport').close();
  });
  $('#impNew').addEventListener('click', e => {
    if (!e.target.closest('#impReg')) return;
    let n = 0;
    $$('#impNew [data-nt]').forEach(row => {
      if (!row.querySelector('input[type=checkbox]').checked) return;
      const en = row.dataset.nt, ja = row.querySelector('input.input').value.trim() || en, cat = row.querySelector('select').value;
      Object.keys(S.lib.mytags).forEach(k => { S.lib.mytags[k] = S.lib.mytags[k].filter(x => x[0] !== en); });
      (S.lib.mytags[cat] = S.lib.mytags[cat] || []).push([en, ja]);
      P.indexTag(en, ja, cat, true); n++;
    });
    if (n) { libChanged(); renderPalette(); renderPrompt(); toast(`${n} 個をマイタグに登録しました`); }
    $('#dlgImport').close();
  });

  // LoRA
  $('#loraRefresh').addEventListener('click', () => openLora(true));
  $('#loraSearch').addEventListener('input', renderLoraItems);
  $('#loraItems').addEventListener('click', e => {
    const b = e.target.closest('[data-lora]'); if (!b) return;
    const t = `<lora:${b.dataset.lora}>`;
    if (S.pos.some(x => x.t === t)) S.pos = S.pos.filter(x => x.t !== t);
    else S.pos.push({ t, w: 0.8 });
    renderPrompt(); renderLoraItems();
  });
  $('#btnAdv').addEventListener('click', () => { renderGen(); $('#dlgAdv').showModal(); });

  // ギャラリー・ビューア
  $('#galGrid').addEventListener('click', e => { const b = e.target.closest('[data-gi]'); if (b) openViewer(S.gal, +b.dataset.gi); });
  $('#galMore').addEventListener('click', () => loadGallery(false));
  $('#galReload').addEventListener('click', () => loadGallery(true));
  $('#vPrev').addEventListener('click', () => { if (vIdx > 0) { vIdx--; resetDel(); renderViewer(); } });
  $('#vNext').addEventListener('click', () => { if (vIdx < vList.length - 1) { vIdx++; resetDel(); renderViewer(); } });
  $('#vReuse').addEventListener('click', () => reuse(vList[vIdx], false));
  $('#vReuseSeed').addEventListener('click', () => reuse(vList[vIdx], true));
  $('#vSave').addEventListener('click', () => saveToDevice(vList[vIdx]));
  $('#vDelete').addEventListener('click', deleteCurrent);
  $('#dlgView').addEventListener('close', resetDel);
  let touchX = null;
  $('#dlgView').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  $('#dlgView').addEventListener('touchend', e => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 60) $(dx < 0 ? '#vNext' : '#vPrev').click();
  });
  document.addEventListener('keydown', e => {
    if ($('#dlgView').open) { if (e.key === 'ArrowLeft') $('#vPrev').click(); if (e.key === 'ArrowRight') $('#vNext').click(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) generate();
  });

  // 設定
  $('#connPill').addEventListener('click', openSettings);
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
  $('#pEn').addEventListener('change', e => setPref('en', e.target.checked));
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
    if (d.dataset.armed !== '1') { d.dataset.armed = '1'; d.textContent = 'もう一度押す'; return; }
    const moved = S.lib.mytags[id] || [];
    if (moved.length) S.lib.mytags.other = (S.lib.mytags.other || []).concat(moved);
    delete S.lib.mytags[id];
    S.lib.cats = S.lib.cats.filter(x => x.id !== id);
    if (S.cat === id) S.cat = 'quality';
    indexMyTags(); moved.forEach(([en, ja]) => P.indexTag(en, ja, 'other', true));
    libChanged(); renderCustomCats(); renderCats(); renderPalette();
    toast(moved.length ? `削除しました（マイタグ ${moved.length} 個は「その他」へ移しました）` : '削除しました');
  });

  // Android の戻るボタン
  window.onAndroidBack = function () {
    const open = $$('dialog[open]');
    if (open.length) { open[open.length - 1].close(); return true; }
    if ($('#app').classList.contains('sheet')) { closeSheet(); return true; }
    if (S.edit) { setEdit(false); return true; }
    if (S.cat === 'series' && S.series != null && !S.q) { S.series = null; renderHint(); renderPalette(); return true; }
    if (S.q) { S.q = ''; $('#search').value = ''; renderCats(); renderHint(); renderPalette(); return true; }
    if (mobile() && S.view !== 'tags') { setView('tags'); return true; }
    return false;
  };
  matchMedia('(max-width: 1000px)').addEventListener('change', () => { if (!mobile() && S.view === 'gen') setView('tags'); closeSheet(); });

  // ── 起動 ──
  if (S.cat !== 'recent' && !catOf(S.cat)) S.cat = 'quality';
  $('#optSort').checked = S.opt.sort; $('#optUnderscore').checked = S.opt.underscore; $('#optBreak').checked = S.opt.brk;
  $('#app').classList.toggle('blur', !!S.prefs.blur);
  $('#enToggle').setAttribute('aria-pressed', String(!!S.prefs.en));
  renderPresets(); renderHint(); renderPalette(); renderPrompt(); setView('tags'); showOffline(null);
  P.loadDict('data/dict.json').then(() => {
    // 古い保存データのタグを辞書の表記にそろえる
    ['pos', 'neg'].forEach(k => { S[k].forEach(i => { if (!P.isLora(i)) i.t = P.canonical(i.t); }); });
    renderPalette(); renderPrompt(); renderDictInfo();
  }).catch(() => { renderPalette(); renderDictInfo(); });
  if (Api.isAndroid && !Api.configured()) setTimeout(openSettings, 300);
  connect();
  setInterval(() => { if (!S.job && document.visibilityState === 'visible') connect(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !S.online) connect(); });
})();
