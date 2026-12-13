// Prompt Atelier — 画面の制御
(function () {
  'use strict';
  const P = window.Prompt, Api = window.Api, DATA = window.TAG_DATA;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mobile = () => matchMedia('(max-width: 1000px)').matches;

  // ── 保存領域 ──
  function load(key, def) {
    try { const v = localStorage.getItem('pa.' + key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function save(key, v) { try { localStorage.setItem('pa.' + key, JSON.stringify(v)); } catch (e) { /* 無視 */ } }

  const GEN_DEFAULT = { model: '', w: 512, h: 768, steps: 25, cfg: 7, sampler: 'Euler a', scheduler: 'Automatic', seed: -1, batch: 1 };
  const SIZES = [[512, 512], [512, 768], [768, 512], [1024, 1024], [832, 1216], [1216, 832], [896, 1152], [1152, 896]];

  const S = {
    pos: load('pos', null), neg: load('neg', null),
    opt: Object.assign({ sort: true, underscore: false, brk: false }, load('opt', {})),
    gen: Object.assign({}, GEN_DEFAULT, load('gen', {})),
    lib: Object.assign({ updated: 0, mytags: {}, presets: [] }, load('lib', {})),
    view: 'tags', cat: DATA.categories[0].id, mode: 'pos', q: '',
    info: null, loras: null, online: false, lastSeed: load('lastSeed', null),
    job: load('job', null), lastResults: [],
    gal: [], galTotal: 0, galLoaded: false,
  };
  if (!S.pos) { const p = DATA.presets[0]; S.pos = p.pos.map(t => ({ t, w: 1 })); S.neg = p.neg.map(t => ({ t, w: 1 })); }
  if (!S.neg) S.neg = [];

  function persistPrompt() { save('pos', S.pos); save('neg', S.neg); }

  // ── トースト ──
  let toastTimer;
  function toast(msg, ms = 2000) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ── マイタグを索引に登録 ──
  function indexMyTags() {
    Object.entries(S.lib.mytags).forEach(([cat, list]) => list.forEach(([en, ja]) => P.indexTag(en, ja || en, cat, true)));
  }
  indexMyTags();

  // ── 画面切り替え ──
  function setView(v) {
    S.view = v;
    $('#app').dataset.view = v;
    $$('.bottomnav button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    $('#tnCreate').classList.toggle('on', v !== 'gallery');
    $('#tnGallery').classList.toggle('on', v === 'gallery');
    if (v === 'gallery' && !S.galLoaded) loadGallery(true);
    if (v === 'gen') renderGenSummary();
  }

  // ── カテゴリ ──
  function countIn(catId) {
    let n = 0;
    const check = t => { const i = P.lookup(t); return i && i.cat === catId; };
    S.pos.forEach(it => { if (check(it.t)) n++; });
    S.neg.forEach(it => { if (check(it.t)) n++; });
    return n;
  }
  function renderCats() {
    $('#cats').innerHTML = DATA.categories.map(c => {
      const n = countIn(c.id);
      return `<button class="cat ${c.id === S.cat && !S.q ? 'on' : ''} ${c.negative ? 'neg-cat' : ''}" data-cat="${c.id}">${esc(c.name)}<span class="n ${n ? 'has' : ''}">${n || ''}</span></button>`;
    }).join('');
  }

  // ── タグパレット ──
  const posSet = () => new Set(S.pos.map(i => i.t));
  const negSet = () => new Set(S.neg.map(i => i.t));
  function tagBtn(en, ja, ps, ns, mine, cat) {
    const cls = ps.has(en) ? 'pos' : ns.has(en) ? 'neg' : '';
    return `<button class="tag ${cls} ${mine ? 'mine' : ''}" data-en="${esc(en)}"><span class="ja">${esc(ja || en)}</span><span class="en">${esc(en)}</span>${mine ? `<span class="del" data-del="${esc(cat)}" title="マイタグから削除" role="button" aria-label="${esc(en)} を削除">✕</span>` : ''}</button>`;
  }
  function renderPalette() {
    const q = S.q.trim().toLowerCase();
    const ps = posSet(), ns = negSet();
    const list = q ? DATA.categories : DATA.categories.filter(c => c.id === S.cat);
    let html = '';
    list.forEach(c => {
      const groups = c.groups.map(g => ({ name: g.name, tags: g.tags, mine: false }));
      const mine = S.lib.mytags[c.id] || [];
      if (mine.length) groups.push({ name: 'マイタグ', tags: mine, mine: true });
      groups.forEach(g => {
        const t = q ? g.tags.filter(([en, ja]) => en.toLowerCase().includes(q) || (ja || '').includes(q)) : g.tags;
        if (!t.length) return;
        html += `<div class="group"><h3>${q ? esc(c.name) + ' / ' : ''}${esc(g.name)}</h3><div class="tags">${t.map(([en, ja]) => tagBtn(en, ja, ps, ns, g.mine, c.id)).join('')}</div></div>`;
      });
    });
    $('#palette').innerHTML = html || `<p class="empty">「${esc(S.q)}」に一致するタグはありません。下の自由入力から追加できます。</p>`;
  }

  // ── 選択中のタグ ──
  function chipHtml(it, type) {
    const lora = P.isLora(it);
    const info = lora ? null : P.lookup(it.t);
    const label = lora ? P.loraName(it.t) : it.t;
    const w = P.round(it.w) === 1 && !lora ? '' : P.fmtW(it.w);
    return `<span class="chip ${lora ? 'lora' : ''}" data-t="${esc(it.t)}" data-type="${type}" title="${esc(info ? info.ja : lora ? 'LoRA' : '')}"><span class="t">${esc(label)}</span><span class="w">${w}</span><button data-w="-0.1" aria-label="弱める">−</button><button data-w="0.1" aria-label="強める">＋</button><button data-rm aria-label="外す">✕</button></span>`;
  }
  function renderChips() {
    const pos = P.ordered(S.pos, S.opt.sort), neg = P.ordered(S.neg, S.opt.sort);
    $('#chipsP').innerHTML = pos.length ? pos.map(i => chipHtml(i, 'pos')).join('') : '<span class="empty">タグをクリックすると、ここに並びます</span>';
    $('#chipsN').innerHTML = neg.length ? neg.map(i => chipHtml(i, 'neg')).join('') : '<span class="empty">ネガティブに入れるタグはまだありません</span>';
    $('#bnCount').textContent = S.pos.length + S.neg.length || '';
  }
  const buildPos = () => P.build(S.pos, S.opt);
  const buildNeg = () => P.build(S.neg, Object.assign({}, S.opt, { brk: false }));
  function renderOut() {
    [['P', buildPos()], ['N', buildNeg()]].forEach(([k, s]) => {
      $('#out' + k).textContent = s || '—';
      const n = P.estimateTokens(s), el = $('#tok' + k);
      el.textContent = `約 ${n} トークン`;
      el.title = '75 トークンごとに区切って処理されます（目安）';
      el.classList.toggle('over', n > 75);
    });
  }
  function renderLoraActive() {
    const l = S.pos.filter(P.isLora);
    $('#loraActive').innerHTML = l.length ? l.map(i => chipHtml(i, 'pos')).join('') : '<span class="empty">なし</span>';
  }
  function renderGenSummary() {
    const s = buildPos();
    $('#genSummary').textContent = s ? s.replace(/\n/g, ' ') : 'プロンプトが空です。「タグ」からタグを選んでください。';
  }
  function renderPrompt() {
    renderCats(); renderPalette(); renderChips(); renderOut(); renderLoraActive(); renderGenSummary(); persistPrompt();
  }

  function toggleTag(en, type) {
    const other = type === 'pos' ? 'neg' : 'pos';
    const i = S[type].findIndex(x => x.t === en);
    if (i >= 0) S[type].splice(i, 1);
    else {
      S[other] = S[other].filter(x => x.t !== en);
      S[type].push({ t: en, w: 1 });
    }
    renderPrompt();
  }
  function addItems(type, items) {
    items.forEach(it => {
      const other = type === 'pos' ? 'neg' : 'pos';
      S[other] = S[other].filter(x => x.t !== it.t);
      const ex = S[type].find(x => x.t === it.t);
      if (ex) ex.w = it.w; else S[type].push({ t: it.t, w: it.w });
    });
    renderPrompt();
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

  // ── 自由入力（日本語は翻訳） ──
  let myPending = null, myTimer = null;
  const hasJa = s => /[぀-ヿ㐀-鿿]/.test(s);
  async function translate(text) {
    const r = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=ja|en');
    const d = await r.json();
    if (d.responseStatus !== 200) throw new Error('translate');
    return d.responseData.translatedText.toLowerCase().replace(/[.。]$/, '').trim();
  }
  function onMyInput() {
    const v = $('#myInput').value.trim();
    clearTimeout(myTimer);
    if (!v) { myPending = null; $('#myPreview').textContent = ''; return; }
    if (!hasJa(v)) { myPending = { en: v, ja: v }; $('#myPreview').textContent = ''; return; }
    myPending = null;
    $('#myPreview').textContent = '翻訳中…';
    myTimer = setTimeout(async () => {
      try {
        const en = await translate(v);
        if ($('#myInput').value.trim() !== v) return;
        myPending = { en, ja: v };
        $('#myPreview').textContent = '→ ' + en;
      } catch (e) {
        myPending = null;
        $('#myPreview').textContent = '翻訳できませんでした。英語で入力してください。';
      }
    }, 500);
  }
  function myResolved() {
    const v = $('#myInput').value.trim();
    if (!v) return null;
    if (myPending) return myPending;
    if (!hasJa(v)) return { en: v, ja: v };
    toast('翻訳が終わるまでお待ちください');
    return null;
  }
  function myAdd(type) {
    const r = myResolved(); if (!r) return;
    const items = P.parse(r.en);
    if (r.ja !== r.en && items.length === 1 && !P.lookup(items[0].t)) P.indexTag(items[0].t, r.ja, null, true);
    addItems(type, items);
    $('#myInput').value = ''; myPending = null; $('#myPreview').textContent = '';
  }
  function mySave() {
    const r = myResolved(); if (!r) return;
    openPick('保存先のカテゴリ', `<div class="pick-grid">${DATA.categories.map(c => `<button class="btn sm" data-pickcat="${c.id}">${esc(c.name)}</button>`).join('')}</div>`, e => {
      const b = e.target.closest('[data-pickcat]'); if (!b) return false;
      const cat = b.dataset.pickcat;
      const list = S.lib.mytags[cat] = S.lib.mytags[cat] || [];
      if (!list.some(x => x[0] === r.en)) list.push([r.en, r.ja]);
      P.indexTag(r.en, r.ja, cat, true);
      libChanged();
      const type = DATA.categories.find(c => c.id === cat).negative ? 'neg' : 'pos';
      if (!S[type].some(x => x.t === r.en)) S[type].push({ t: r.en, w: 1 });
      S.cat = cat; S.q = ''; $('#search').value = '';
      $('#myInput').value = ''; myPending = null; $('#myPreview').textContent = '';
      renderPrompt();
      toast(`「${r.ja}」をマイタグに保存しました`);
      return true;
    });
  }

  // ── 汎用の選択ダイアログ ──
  let pickHandler = null;
  function openPick(title, html, handler) {
    $('#pickTitle').textContent = title; $('#pickBody').innerHTML = html; pickHandler = handler;
    $('#dlgPick').showModal();
  }
  $('#pickBody').addEventListener('click', e => { if (pickHandler && pickHandler(e)) $('#dlgPick').close(); });
  $('#pickBody').addEventListener('submit', e => e.preventDefault());

  // ── ライブラリ（マイタグ・プリセット）の同期 ──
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
        S.lib = Object.assign({ mytags: {}, presets: [] }, remote);
        save('lib', S.lib); indexMyTags(); renderPresets(); renderPrompt();
      } else if (S.lib.updated > ((remote && remote.updated) || 0)) {
        await Api.saveLibrary(S.lib);
      }
    } catch (e) { /* 古いホストなど。同期しない */ }
  }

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
  }
  function showOffline(msg) {
    $('#genOffline').hidden = !msg;
    if (msg) $('#genOfflineMsg').textContent = msg;
    $('#btnGenerate').disabled = !!msg || !!S.job;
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
      fillGenSelects();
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
      if (e.kind === 'auth' && !Api.conn.key) { setConnPill('warn', 'アクセスキーを入力してください'); showOffline('このホストに接続するにはアクセスキーが必要です。右上の表示を押して入力してください。'); }
      else if (e.kind === 'auth') { setConnPill('ng', 'アクセスキーが違います'); showOffline('アクセスキーが違います。接続設定を確認してください。'); }
      else { setConnPill('ng', '接続できません'); showOffline('ホストPCに接続できません。PC の Prompt Atelier が起動しているか、Tailscale がオンになっているかを確認してください。'); }
    }
  }

  // ── 生成設定 ──
  function opts(list, cur) {
    const l = list.slice();
    if (cur && !l.includes(cur)) l.unshift(cur);
    return l.map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  }
  function fillGenSelects() {
    const info = S.info || { models: [], samplers: [], schedulers: [] };
    const models = info.models || [];
    if (!S.gen.model || (models.length && !models.includes(S.gen.model))) S.gen.model = info.current_model || models[0] || '';
    $('#gModel').innerHTML = models.length ? opts(models, S.gen.model) : `<option>${esc(S.gen.model || '（未取得）')}</option>`;
    $('#gSampler').innerHTML = opts(info.samplers && info.samplers.length ? info.samplers : ['Euler a', 'Euler', 'DPM++ 2M', 'DPM++ SDE'], S.gen.sampler);
    $('#gScheduler').innerHTML = opts(info.schedulers && info.schedulers.length ? info.schedulers : ['Automatic', 'Karras', 'Exponential'], S.gen.scheduler);
  }
  function renderGen() {
    const g = S.gen;
    $('#gW').value = g.w; $('#gH').value = g.h; $('#gSteps').value = g.steps; $('#gCfg').value = g.cfg;
    $('#gSeed').value = g.seed; $('#gBatch').value = String(g.batch);
    $('#sizes').innerHTML = SIZES.map(([w, h]) => `<button class="size ${w === g.w && h === g.h ? 'on' : ''}" data-size="${w}x${h}">${w}×${h}</button>`).join('');
    fillGenSelects();
  }
  function readGen() {
    const n = (id, d) => { const v = parseFloat($(id).value); return isNaN(v) ? d : v; };
    const g = S.gen;
    g.w = Math.round(n('#gW', g.w) / 8) * 8; g.h = Math.round(n('#gH', g.h) / 8) * 8;
    g.steps = Math.round(n('#gSteps', g.steps)); g.cfg = n('#gCfg', g.cfg);
    g.seed = Math.round(n('#gSeed', -1)); g.batch = parseInt($('#gBatch').value, 10) || 1;
    g.model = $('#gModel').value; g.sampler = $('#gSampler').value; g.scheduler = $('#gScheduler').value;
    save('gen', g);
  }

  // ── 生成 ──
  let pollTimer = null;
  async function generate() {
    if (S.job) return;
    readGen();
    const prompt = buildPos();
    if (!prompt) { toast('ポジティブプロンプトが空です'); return; }
    const g = S.gen;
    const body = {
      prompt, negative_prompt: buildNeg(), width: g.w, height: g.h, steps: g.steps, cfg_scale: g.cfg,
      sampler_name: g.sampler, scheduler: g.scheduler, seed: g.seed, batch_size: g.batch, model: g.model,
      items: { pos: S.pos, neg: S.neg },
    };
    $('#btnGenerate').disabled = true;
    try {
      const r = await Api.generate(body);
      S.job = r.job_id; save('job', S.job);
      startProgressUI();
      pollJob();
    } catch (e) {
      $('#btnGenerate').disabled = false;
      toast('生成を開始できません：' + e.message, 3500);
    }
  }
  function startProgressUI() {
    $('#progress').hidden = false; $('#btnStop').hidden = false; $('#btnGenerate').disabled = true;
    $('#btnGenerate').textContent = '生成中…'; $('#bnGen').hidden = false;
    $('#progBar').style.width = '0%'; $('#progText').textContent = '順番待ち…';
  }
  function endProgressUI() {
    $('#progress').hidden = true; $('#btnStop').hidden = true;
    $('#btnGenerate').textContent = '生成する'; $('#bnGen').hidden = true;
    $('#btnGenerate').disabled = !S.online || !(S.info && S.info.forge.ok);
  }
  function pollJob() {
    clearTimeout(pollTimer);
    if (!S.job) return;
    startProgressUI();
    const tick = async () => {
      let j;
      try { j = await Api.job(S.job); } catch (e) {
        if (e.status === 404) { S.job = null; save('job', null); endProgressUI(); return; }
        $('#progText').textContent = '接続が途切れました。再接続を試みています…（生成はホストで続いています）';
        pollTimer = setTimeout(tick, 3000); return;
      }
      if (j.state === 'queued') {
        $('#progText').textContent = j.queue_pos > 0 ? `順番待ち（前に ${j.queue_pos} 件）` : '開始待ち…';
      } else if (j.state === 'running') {
        const pct = Math.round((j.progress || 0) * 100);
        $('#progBar').style.width = pct + '%';
        $('#progText').textContent = `${pct}%` + (j.eta ? `　残り約 ${Math.ceil(j.eta)} 秒` : '') + (j.step_text ? `　${j.step_text}` : '');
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
    if (!live) { $('#results').innerHTML = '<img class="live" alt="生成途中のプレビュー">'; live = $('#results .live'); }
    live.src = src;
  }
  function renderResults() {
    $('#results').innerHTML = S.lastResults.map((r, i) => `<img src="${esc(Api.imageUrl(r.file, false))}" data-ri="${i}" alt="生成画像 ${i + 1}" loading="lazy">`).join('');
  }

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
  function reuse(r, withSeed) {
    S.pos = r.items && r.items.pos ? r.items.pos.map(x => Object.assign({}, x)) : P.parse(r.prompt);
    S.neg = r.items && r.items.neg ? r.items.neg.map(x => Object.assign({}, x)) : P.parse(r.negative_prompt);
    Object.assign(S.gen, {
      w: r.width, h: r.height, steps: r.steps, cfg: r.cfg_scale, sampler: r.sampler_name, scheduler: r.scheduler,
      model: r.model || S.gen.model, seed: withSeed ? r.seed : -1,
    });
    save('gen', S.gen);
    renderGen(); renderPrompt();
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
    $('#dlgLora').open || $('#dlgLora').showModal();
    if (!S.online) { $('#loraItems').innerHTML = '<p class="empty">ホストPCに接続すると LoRA の一覧を読み込めます。</p>'; return; }
    if (!S.loras || refresh) {
      $('#loraItems').innerHTML = '<p class="empty">読み込み中…</p>';
      try { S.loras = (await Api.loras(refresh)).items; } catch (e) { $('#loraItems').innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    }
    renderLoraItems();
  }
  function renderLoraItems() {
    const q = $('#loraSearch').value.trim().toLowerCase();
    const active = new Set(S.pos.filter(P.isLora).map(i => P.loraName(i.t)));
    const list = (S.loras || []).filter(l => !q || l.name.toLowerCase().includes(q) || (l.alias || '').toLowerCase().includes(q));
    $('#loraItems').innerHTML = list.length
      ? list.map(l => `<button class="lora-item" data-lora="${esc(l.name)}"><span class="nm">${esc(l.name)}</span>${active.has(l.name) ? '<span class="on">追加済み</span>' : ''}</button>`).join('')
      : '<p class="empty">LoRA が見つかりません。</p>';
  }

  // ── 設定ダイアログ ──
  async function openSettings() {
    const c = Api.conn;
    $('#sBase').value = c.base; $('#sKey').value = c.key; $('#sTestMsg').textContent = '';
    const local = S.info && S.info.host_local;
    $('#setRemote').hidden = !!local; $('#setHost').hidden = !local;
    $('#dlgSettings').showModal();
    if (local) {
      try {
        const h = await Api.hostInfo();
        $('#hKey').textContent = h.access_key; $('#hForge').value = h.forge_url; $('#hDir').textContent = h.output_dir;
        $('#hAddrs').innerHTML = h.addresses.map(a => `<div class="addr"><span class="lbl ${a.kind === 'tailscale' ? 'ts' : ''}">${a.kind === 'tailscale' ? '外出先（Tailscale）' : '自宅 Wi-Fi'}</span><code>${esc(a.url)}</code></div>`).join('')
          || '<p class="note">ネットワークのアドレスが見つかりません。</p>';
      } catch (e) { $('#hMsg').textContent = e.message; }
    }
  }

  // ── イベント ──
  $('#cats').addEventListener('click', e => {
    const b = e.target.closest('.cat'); if (!b) return;
    S.cat = b.dataset.cat; S.q = ''; $('#search').value = '';
    const neg = DATA.categories.find(c => c.id === S.cat).negative;
    setMode(neg ? 'neg' : 'pos');
    renderCats(); renderPalette();
    $('#palette').scrollTop = 0;
  });
  $('#search').addEventListener('input', e => { S.q = e.target.value; renderCats(); renderPalette(); });
  function setMode(m) { S.mode = m; $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); }
  $('#modeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); });

  $('#palette').addEventListener('click', e => {
    const d = e.target.closest('[data-del]');
    if (d) {
      const en = d.closest('.tag').dataset.en, cat = d.dataset.del;
      S.lib.mytags[cat] = (S.lib.mytags[cat] || []).filter(x => x[0] !== en);
      libChanged(); renderPalette(); toast('マイタグから削除しました');
      return;
    }
    const b = e.target.closest('.tag'); if (b) toggleTag(b.dataset.en, S.mode);
  });
  $('#palette').addEventListener('contextmenu', e => {
    const b = e.target.closest('.tag'); if (!b) return;
    e.preventDefault(); toggleTag(b.dataset.en, S.mode === 'pos' ? 'neg' : 'pos');
  });

  function onChipClick(e) {
    const chip = e.target.closest('.chip'); if (!chip) return;
    const b = e.target.closest('button'); if (!b) return;
    const { t, type } = chip.dataset;
    const list = S[type], it = list.find(x => x.t === t); if (!it) return;
    if ('rm' in b.dataset) S[type] = list.filter(x => x !== it);
    else it.w = Math.min(2, Math.max(0, P.round(it.w + parseFloat(b.dataset.w))));
    renderPrompt();
  }
  $('#chipsP').addEventListener('click', onChipClick);
  $('#chipsN').addEventListener('click', onChipClick);
  $('#loraActive').addEventListener('click', onChipClick);

  $('.composer').addEventListener('click', async e => {
    const c = e.target.closest('[data-clear]');
    if (c) { S[c.dataset.clear] = []; renderPrompt(); return; }
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      const s = cp.dataset.copy === 'pos' ? buildPos() : buildNeg();
      if (!s) { toast('コピーするタグがありません'); return; }
      toast(await copyText(s) ? (cp.dataset.copy === 'pos' ? 'ポジティブをコピーしました' : 'ネガティブをコピーしました') : 'コピーできませんでした。出力欄を長押しして選択してください');
    }
  });
  ['optSort', 'optUnderscore', 'optBreak'].forEach(id => $('#' + id).addEventListener('change', () => {
    S.opt = { sort: $('#optSort').checked, underscore: $('#optUnderscore').checked, brk: $('#optBreak').checked };
    save('opt', S.opt); renderPrompt();
  }));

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

  $('#myInput').addEventListener('input', onMyInput);
  $('#myInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) myAdd(S.mode); });
  $('#myAddPos').addEventListener('click', () => myAdd('pos'));
  $('#myAddNeg').addEventListener('click', () => myAdd('neg'));
  $('#mySave').addEventListener('click', mySave);

  $('#btnImport').addEventListener('click', () => { $('#impPos').value = buildPos(); $('#impNeg').value = buildNeg(); $('#dlgImport').showModal(); });
  $('#impApply').addEventListener('click', () => {
    S.pos = P.parse($('#impPos').value); S.neg = P.parse($('#impNeg').value);
    renderPrompt(); $('#dlgImport').close(); toast(`${S.pos.length + S.neg.length} 個のタグを読み込みました`);
  });

  // 生成設定
  $('#sizes').addEventListener('click', e => {
    const b = e.target.closest('[data-size]'); if (!b) return;
    const [w, h] = b.dataset.size.split('x').map(Number);
    $('#gW').value = w; $('#gH').value = h; readGen(); renderGen();
  });
  $('#swapWH').addEventListener('click', () => { const w = $('#gW').value; $('#gW').value = $('#gH').value; $('#gH').value = w; readGen(); renderGen(); });
  ['#gW', '#gH', '#gSteps', '#gCfg', '#gSeed', '#gBatch', '#gModel', '#gSampler', '#gScheduler'].forEach(id => $(id).addEventListener('change', () => { readGen(); if (id === '#gW' || id === '#gH') renderGen(); }));
  $('#seedRandom').addEventListener('click', () => { $('#gSeed').value = -1; readGen(); });
  $('#seedLast').addEventListener('click', () => {
    if (S.lastSeed == null) { toast('まだ生成していません'); return; }
    $('#gSeed').value = S.lastSeed; readGen(); toast(`シード ${S.lastSeed} を使います`);
  });
  $('#btnGenerate').addEventListener('click', generate);
  $('#btnStop').addEventListener('click', async () => { try { await Api.interrupt(); $('#progText').textContent = '中断しています…'; } catch (e) { toast(e.message); } });
  $('#results').addEventListener('click', e => { const i = e.target.closest('[data-ri]'); if (i) openViewer(S.lastResults, +i.dataset.ri); });
  $('#genRetry').addEventListener('click', connect);
  $('#genOpenSettings').addEventListener('click', openSettings);
  $('#btnLora').addEventListener('click', () => openLora(false));
  $('#loraRefresh').addEventListener('click', () => openLora(true));
  $('#loraSearch').addEventListener('input', renderLoraItems);
  $('#loraItems').addEventListener('click', e => {
    const b = e.target.closest('[data-lora]'); if (!b) return;
    const t = `<lora:${b.dataset.lora}>`;
    if (S.pos.some(x => x.t === t)) S.pos = S.pos.filter(x => x.t !== t);
    else S.pos.push({ t, w: 0.8 });
    renderPrompt(); renderLoraItems();
  });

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
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !$('#btnGenerate').disabled) generate();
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

  // 画面切り替え
  $$('.bottomnav button').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
  $('#tnCreate').addEventListener('click', () => setView('tags'));
  $('#tnGallery').addEventListener('click', () => setView('gallery'));

  // Android の戻るボタン
  window.onAndroidBack = function () {
    const open = $$('dialog[open]');
    if (open.length) { open[open.length - 1].close(); return true; }
    if (mobile() && S.view !== 'tags') { setView('tags'); return true; }
    return false;
  };

  // ── 起動 ──
  setMode('pos');
  $('#optSort').checked = S.opt.sort; $('#optUnderscore').checked = S.opt.underscore; $('#optBreak').checked = S.opt.brk;
  renderPresets(); renderGen(); renderPrompt(); setView('tags');
  if (Api.isAndroid && !Api.configured()) setTimeout(openSettings, 300);
  connect();
  setInterval(() => { if (!S.job && document.visibilityState === 'visible') connect(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !S.online) connect(); });
})();
