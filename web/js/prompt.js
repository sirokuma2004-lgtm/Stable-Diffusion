// プロンプトの組み立て・解析と、タグ辞書の検索（画面に依存しない処理）
(function () {
  const DATA = window.TAG_DATA;
  const ORDER = {};      // カテゴリID → 出力順
  const BLOCK = {};      // カテゴリID → BREAK で区切るブロック番号
  const BLOCKS = [['quality', 'style'], ['subject', 'character', 'series', 'body', 'hair', 'face', 'clothing', 'props'], ['pose', 'action', 'play'],
    ['composition', 'background', 'lighting', 'colors', 'atmosphere', 'other']];
  function setOrder(cats) {
    Object.keys(ORDER).forEach(k => delete ORDER[k]);
    cats.forEach((c, i) => { ORDER[c.id] = i; });
  }
  setOrder(DATA.categories);
  BLOCKS.forEach((ids, b) => ids.forEach(id => { BLOCK[id] = b; }));
  const CAT = {};
  DATA.categories.forEach(c => { CAT[c.id] = c; });

  const norm = s => String(s).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

  // 定番のタグの索引（英語タグ → 情報）
  const INDEX = new Map();
  const LOWER = new Map();
  DATA.categories.forEach(c => c.groups.forEach(g => g.tags.forEach(([en, ja, x]) => {
    INDEX.set(en, { ja: ja || en, cat: c.id, adult: !!(x || c.adult) });
    LOWER.set(norm(en), en);
  })));
  // 定番のタグの小分け。ランダム枠の候補にも使う
  const GROUP_OF = new Map();
  DATA.categories.forEach(c => c.groups.forEach(g => g.tags.forEach(([en]) => { if (!GROUP_OF.has(norm(en))) GROUP_OF.set(norm(en), g); })));
  // 同じ意味なのでまとめたタグ（前の綴り → 残した綴り）と、その逆引き
  const MERGED = new Map(Object.entries(DATA.merged || {})), MERGED_INTO = new Map();
  MERGED.forEach((to, from) => { const k = norm(to); MERGED_INTO.set(k, (MERGED_INTO.get(k) || '') + '\u0001' + from); });

  // ── 辞書 ──
  const DICT = new Map();          // 正規化したタグ → エントリ
  const BYCAT = {};                // カテゴリID → エントリの配列（件数の多い順）
  let dictState = 'none';          // none | loading | ready | error
  let dictPromise = null;

  // src は URL か、読み込み済みの行の配列（ホストから取り込んだ辞書）。fresh なら読み込み済みの辞書を入れ替える
  function loadDict(src, fresh) {
    if (dictPromise && !fresh) return dictPromise;
    dictState = 'loading';
    dictPromise = (Array.isArray(src) ? Promise.resolve(src) : fetch(src || 'data/dict.json')
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }))
      .then(rows => {
        DICT.clear(); Object.keys(BYCAT).forEach(k => delete BYCAT[k]);
        rows.forEach(([t, count, cat, ja, alias, adult, series, sub]) => {
          const e = { t, count, cat, ja: ja || '', alias: alias || [], adult: !!adult, key: norm(t), series: series ? norm(series) : '', sub: sub || '' };
          e.hay = [e.key].concat(e.ja ? [e.ja] : [], e.alias).join('\u0001').toLowerCase();
          DICT.set(e.key, e);
          (BYCAT[cat] = BYCAT[cat] || []).push(e);
        });
        dictState = 'ready';
      })
      .catch(err => { dictState = 'error'; throw err; });
    return dictPromise;
  }

  // ── 利用者が足したタグと、名前や分類を直したタグ ──
  // ライブラリの mytags は { カテゴリID: [[英語, 日本語名, 小分け, 作品の日本語名], ...] }。
  // 小分けは、キャラクターだけ作品のタグを入れる。空なら元の場所（足したタグは英語の語から決める）
  const MINE = new Map();
  function setMine(mytags) {
    MINE.clear();
    Object.entries(mytags || {}).forEach(([cat, list]) => (list || []).forEach(([en, ja, sub, sja]) => {
      MINE.set(norm(en), { t: en, key: norm(en), ja: ja && ja !== en ? ja : '', cat: CAT[cat] ? cat : 'other', sub: sub || '', sja: sja || '' });
    }));
  }
  // 定番か辞書にある、元の情報。無ければ null
  function base(t) {
    const k = norm(t), en = INDEX.has(t) ? t : LOWER.get(k), d = DICT.get(k);
    if (en) {
      const i = INDEX.get(en);
      return { t: en, ja: i.ja !== en ? i.ja : (d && d.ja) || en, cat: i.cat, sub: GROUP_OF.get(k).name, series: '', adult: i.adult || !!(d && d.adult), count: d ? d.count : 0 };
    }
    if (MERGED.has(k)) return Object.assign(base(MERGED.get(k)), { t: k });
    if (d) return { t: d.t, ja: d.ja || d.t, cat: d.cat, sub: d.cat === 'character' ? '' : d.sub, series: d.series, adult: d.adult, count: d.count };
    return null;
  }
  const isOwn = t => MINE.has(norm(t)) && !base(t);
  const isEdited = t => MINE.has(norm(t)) && !!base(t);

  // タグの今の情報。place が真なら、小分けや作品の中など元の場所に置いたまま
  function lookup(t) {
    const m = MINE.get(norm(t)), b = base(t);
    if (!m) return b && Object.assign(b, { place: true });
    const place = !!b && m.cat === b.cat && !m.sub;
    const o = { t: m.t, ja: m.ja || (b ? b.ja : m.t), cat: m.cat, count: b ? b.count : 0, adult: !!(b && b.adult) || !!(CAT[m.cat] && CAT[m.cat].adult),
      own: !b, edited: !!b, place, series: '', sub: '' };
    if (m.cat === 'character') { o.series = m.sub ? norm(m.sub) : (b && b.series) || qualifier(m.key); o.sja = m.sja; }
    else if (place) { o.sub = b.sub; o.series = b.series; }
    else o.sub = m.sub || subOf(m.key, m.cat);
    return o;
  }
  function canonical(t) {
    const k = norm(t);
    if (INDEX.has(t)) return t;
    if (LOWER.has(k)) return LOWER.get(k);
    if (DICT.has(k)) return DICT.get(k).t;
    if (MINE.has(k)) return MINE.get(k).t;
    return t;
  }
  function jaLabel(t) { const i = lookup(t); return i && i.ja && i.ja !== t ? i.ja : ''; }

  // ── 辞書に無いタグの置き場所の見当 ──
  const RULES = window.TAG_RULES || { suffix: [], subs: {}, default: {} };
  const SUB_RE = {}, SUF_RE = RULES.suffix.map(([p, c]) => [new RegExp(p), c]);
  Object.entries(RULES.subs).forEach(([c, v]) => { SUB_RE[c] = v.map(([n, p]) => [n, new RegExp(p)]); });
  function subOf(t, cat) {
    const v = SUB_RE[cat]; if (!v) return '';
    const hit = v.find(([, re]) => re.test(norm(t)));
    return hit ? hit[0] : RULES.default[cat] || '';
  }
  // 名前の括弧書きが知っている作品なら、その作品
  function qualifier(t) {
    const m = norm(t).match(/\(([^()]+)\)$/);
    return m && isSeries(m[1]) ? norm(m[1]) : '';
  }
  function isSeries(t) { const i = lookup(t); return !!i && i.cat === 'series'; }
  // 終わりの語が同じ辞書のタグに倣う（tiered skirt → 〜 skirt の多くと同じ 服装・ボトムス）
  function guess(t) {
    const k = norm(t);
    if (isArtist(k)) return { cat: 'style', sub: '作家' };
    const s = qualifier(k); if (s) return { cat: 'character', sub: s };
    if (/^holding /.test(k)) return { cat: 'action', sub: '持つ' };
    if (/\blighting$|\blight$/.test(k)) return { cat: 'lighting', sub: '' };
    const words = k.replace(/\s*\([^()]*\)$/, '').split(' ');
    const vote = (need, test) => {
      const by = new Map();
      DICT.forEach(e => {
        if (e.key === k || e.cat === 'character' || e.cat === 'series') return;
        const w = test(e.key); if (!w) return;
        const c = lookup(e.t).cat;
        by.set(c, (by.get(c) || 0) + w);
      });
      const top = Array.from(by).sort((a, b) => b[1] - a[1])[0];
      return top && top[1] >= need ? { cat: top[0], sub: subOf(k, top[0]) } : null;
    };
    for (let n = Math.min(3, words.length); n > 0; n--) {
      const tail = words.slice(-n).join(' '), g = vote(2, x => (x === tail ? 3 : x.endsWith(' ' + tail) ? 1 : 0));
      if (g) return g;
    }
    const u = k.replace(/ /g, '_'), hit = SUF_RE.find(([re]) => re.test(u));
    if (hit) return { cat: hit[1], sub: subOf(k, hit[1]) };
    const last = words[words.length - 1];
    return (words.length > 1 && vote(2, x => (x === words[0] ? 3 : x.startsWith(words[0] + ' ') ? 1 : 0)))
      || vote(1, x => (x.endsWith(' ' + last) ? 1 : 0)) || { cat: 'other', sub: subOf(k, 'other') };
  }

  // カテゴリの中に出すタグ（作品の中に出す衣装を除く）。足したタグ、定番のタグ、辞書のタグ（件数の多い順）の順に並べる
  function tagsForCat(cat, adultOk) {
    const own = [], first = [], rest = [];
    const put = (to, t, key) => {
      const i = lookup(t);
      if (i.cat !== cat || HIDDEN.has(key) || (!adultOk && i.adult) || (i.series && cat !== 'character')) return;
      to.push({ t, key, ja: i.ja, sub: i.sub, count: i.count, own: !!i.own });
    };
    // 別のカテゴリから移したタグは、元のカテゴリの並びに出てこないのでここで足す
    MINE.forEach((m, key) => { const b = base(m.t); if (!b) put(own, m.t, key); else if (b.cat !== cat || MERGED.has(key)) put(rest, m.t, key); });
    ((CAT[cat] || {}).groups || []).forEach(g => g.tags.forEach(([en]) => put(first, en, norm(en))));
    (BYCAT[cat] || []).forEach(e => { if (!LOWER.has(e.key) && !MERGED.has(e.key)) put(rest, e.t, e.key); });
    return own.concat(first, rest.sort((a, b) => b.count - a.count));
  }

  // 利用者が一覧から消したタグ（小文字・空白区切りで持つ）
  const HIDDEN = new Set();
  // 作家（絵師）タグ。書き出すときに「artist:」「by」を付けられる
  const ARTISTS = new Set();
  let artistsAdded = [];
  function setArtists(list) { ARTISTS.clear(); (list || []).forEach(t => ARTISTS.add(norm(t))); }
  const isArtist = t => ARTISTS.has(norm(t));
  // 貼り付けたプロンプトの「artist:名前」から新しく見つけた作家（アプリ側で保存する）
  function takeNewArtists() { const a = artistsAdded; artistsAdded = []; return a; }
  function setHidden(list) { HIDDEN.clear(); (list || []).forEach(t => HIDDEN.add(norm(t))); }
  const isHidden = t => HIDDEN.has(norm(t));

  // 作品ごとのキャラクターと衣装。作品が辞書に無い（または消した）キャラは「その他の作品」（key ''）へ
  function seriesGroups(adultOk) {
    const groups = new Map(), rest = { series: null, chars: [], costumes: [] };
    const skip = e => HIDDEN.has(e.key) || (!adultOk && e.adult);
    const own = [];
    MINE.forEach((m, key) => { const i = lookup(m.t); own.push(Object.assign({ key }, i, { t: m.t, sja: m.sja })); });
    const addSeries = e => { if (!skip(e) && !groups.has(e.key)) groups.set(e.key, { series: e, chars: [], costumes: [] }); };
    own.filter(e => e.cat === 'series' && !e.edited).forEach(addSeries);
    // 登録したキャラの作品がまだ無ければ、作品の見出しも作る
    own.filter(e => e.cat === 'character' && e.series && e.sja && !isSeries(e.series)).forEach(e => addSeries({ t: e.series, key: e.series, ja: e.sja, adult: false }));
    own.filter(e => e.cat === 'series' && e.edited && !e.place).forEach(addSeries);
    (BYCAT.series || []).forEach(e => {
      const i = MINE.has(e.key) ? lookup(e.t) : e;
      if (i.cat === 'series') addSeries(i === e ? e : Object.assign({}, e, { ja: i.ja }));
    });
    const put = (e, series) => { if (!skip(e)) (groups.get(series) || rest).chars.push(e); };
    own.filter(e => e.cat === 'character').forEach(e => put(e, e.series));
    (BYCAT.character || []).forEach(e => { if (!MINE.has(e.key)) put(e, e.series); });
    (BYCAT.clothing || []).forEach(e => {
      if (!e.series || LOWER.has(e.key) || skip(e)) return;
      const i = MINE.has(e.key) ? lookup(e.t) : null;
      if (i && !i.place) return;
      const g = groups.get(e.series);
      if (g) g.costumes.push(i ? Object.assign({}, e, { ja: i.ja }) : e);
    });
    const list = Array.from(groups.values());
    if (rest.chars.length) list.push(rest);
    return list;
  }

  // 検索。定番・足したタグ・辞書をまとめて並べる。hidden なら消したタグだけを探す
  function search(q, adultOk, limit, hidden) {
    q = norm(q);
    if (!q) return [];
    const res = [], seen = new Set();
    const score = (key, ja, hay) => {
      if (key === q || ja === q) return 0;
      if (('\u0001' + hay + '\u0001').includes('\u0001' + q + '\u0001')) return 0.5;
      if (key.startsWith(q) || (ja && ja.startsWith(q))) return 1;
      if ((' ' + key).includes(' ' + q)) return 2;
      if (hay.includes(q)) return 3;
      return -1;
    };
    const add = (en, key, first) => {
      if (seen.has(key)) return;
      seen.add(key);
      if (MERGED.has(key) && !MINE.has(key)) return;
      const also = MERGED_INTO.get(key) || '';
      if (HIDDEN.has(key) !== !!hidden) return;
      const d = DICT.get(key), m = MINE.has(key);
      let ja, i = null;
      if (first || m) { i = lookup(en); ja = i.ja !== en ? i.ja : ''; } else ja = d.ja;
      const low = ja.toLowerCase();
      // 直したタグは、元の日本語名でも見つかるようにする
      const s = score(key, low, (d ? d.hay + (first || m ? '\u0001' + low : '') : key + '\u0001' + low) + also);
      if (s < 0) return;
      i = i || lookup(en);
      if (!adultOk && i.adult) return;
      res.push({ t: en, ja, cat: i.cat, sub: i.sub, count: i.count, adult: i.adult, s: first ? s - 0.5 : s, own: i.own });
    };
    MINE.forEach((m, key) => { if (!base(m.t)) add(m.t, key, true); });
    INDEX.forEach((info, en) => add(en, norm(en), true));
    DICT.forEach(e => add(e.t, e.key, false));
    return res.sort((a, b) => (a.s - b.s) || (b.count - a.count)).slice(0, limit || 150);
  }

  // 同じ種類のタグ（同じカテゴリで、最後の語が同じもの。〜hair、〜eyes など）。ランダム枠の候補に使う
  function similar(t, adultOk, limit) {
    const info = lookup(t); if (!info || !info.cat) return [];
    const key = norm(t), last = key.split(' ').pop(), out = new Map();
    const ok = (k, adult) => k !== key && k.split(' ').pop() === last && !HIDDEN.has(k) && (adultOk || !adult) && !out.has(k);
    const g = GROUP_OF.get(key);
    // 同じ小分けの定番のタグ。終わりの語が同じもの（髪色どうし・目の色どうしなど）を先に
    if (g) [true, false].forEach(same => g.tags.forEach(([en, , x]) => {
      const k = norm(en);
      if ((k.split(' ').pop() === last) === same && k !== key && !HIDDEN.has(k) && (adultOk || !x)) out.set(k, { t: en });
    }));
    const add = (en, k, adult) => { if (ok(k, adult)) out.set(k, { t: en, ja: '' }); };
    MINE.forEach((m, k) => { const i = lookup(m.t); if (i.cat === info.cat) add(m.t, k, i.adult); });
    INDEX.forEach((i, en) => { if (i.cat === info.cat) add(en, norm(en), i.adult); });
    (BYCAT[info.cat] || []).forEach(e => add(e.t, e.key, e.adult));
    return Array.from(out.values()).slice(0, limit || 12).map(x => ({ t: x.t, ja: jaLabel(x.t) }));
  }

  // ── 同時に入れると食い違うタグ ──
  const CONFLICTS = [
    ['very short hair', 'short hair', 'medium hair', 'long hair', 'very long hair', 'absurdly long hair'],
    ['upper body', 'cowboy shot', 'full body', 'lower body', 'portrait'],
    ['day', 'night'],
    ['indoors', 'outdoors'],
    ['from above', 'from below'],
    ['open mouth', 'closed mouth'],
    ['closed eyes', 'looking at viewer'],
    ['smile', 'frown', 'expressionless'],
    ['flat chest', 'small breasts', 'medium breasts', 'large breasts', 'huge breasts', 'gigantic breasts'],
  ];
  const MANY = ['multiple girls', '2girls', '3girls', '4girls', '5girls', '6+girls', 'multiple boys', '2boys', '3boys', '4boys', '5boys', '6+boys', 'group'];
  // [[タグ, タグ, ...], ...]：食い違う組み合わせごとに、入っているタグ
  function conflicts(pos, neg) {
    const have = new Map();
    pos.forEach(it => { if (!isLora(it) && !isGroup(it)) have.set(norm(it.t), it.t); });
    const out = [];
    CONFLICTS.forEach(set => {
      const hit = set.filter(t => have.has(t)).map(t => have.get(t));
      if (hit.length > 1) out.push({ kind: 'both', tags: hit });
    });
    const many = MANY.filter(t => have.has(t));
    if (have.has('solo') && many.length) out.push({ kind: 'both', tags: [have.get('solo'), have.get(many[0])] });
    neg.forEach(it => { if (have.has(norm(it.t))) out.push({ kind: 'posneg', tags: [it.t] }); });
    return out;
  }

  // ── ランダム枠 {a|b|c}：生成するたびにどれか1つを使う ──
  const isGroup = item => /^\{[^{}]*\}$/.test(item.t);
  const groupOpts = t => t.slice(1, -1).split('|').map(x => x.trim()).filter(Boolean);
  const makeGroup = opts => '{' + Array.from(new Set(opts)).join('|') + '}';

  const isLora = item => item.t.startsWith('<lora:');
  const loraName = t => t.slice(6, -1);
  const round = w => Math.round(w * 100) / 100;
  const fmtW = w => {
    const r = round(w);
    return r.toFixed(Math.round(r * 100) % 10 ? 2 : 1);
  };

  // 並べ替え。辞書にないタグは直前のタグと同じ位置に留まる（安定ソート）。
  function ordered(items, sort) {
    if (!sort) return items.slice();
    let prev = -1;
    const keyed = items.map((it, i) => {
      let o;
      if (isLora(it)) o = 1000;
      else {
        const info = lookup(isGroup(it) ? groupOpts(it.t)[0] || '' : it.t);
        o = info && ORDER[info.cat] !== undefined ? ORDER[info.cat] : prev;
        prev = o;
      }
      return { it, o, i };
    });
    keyed.sort((a, b) => (a.o - b.o) || (a.i - b.i));
    return keyed.map(k => k.it);
  }

  function escapeTag(s) {
    return s.replace(/\\/g, '\\\\').replace(/([()[\]])/g, '\\$1');
  }

  function formatItem(it, opt) {
    if (isLora(it)) return `<lora:${loraName(it.t)}:${fmtW(it.w)}>`;
    if (isGroup(it)) {
      const g = '{' + groupOpts(it.t).map(x => escapeTag(opt.underscore ? x.replace(/_/g, ' ') : x)).join('|') + '}';
      return round(it.w) === 1 ? g : `(${g}:${fmtW(it.w)})`;
    }
    let s = it.t;
    if (opt.underscore) s = s.replace(/_/g, ' ');
    s = escapeTag(s);
    if (opt.artist && opt.artist !== 'raw' && isArtist(it.t)) s = (opt.artist === 'by' ? 'by ' : 'artist:') + s;
    return round(it.w) === 1 ? s : `(${s}:${fmtW(it.w)})`;
  }

  // opt: { sort, underscore, brk }
  function build(items, opt) {
    const arr = ordered(items, opt.sort);
    if (!opt.brk || !opt.sort) return arr.map(it => formatItem(it, opt)).join(', ');
    const parts = [];
    let cur = null, buf = [];
    arr.forEach(it => {
      const info = isLora(it) ? null : lookup(isGroup(it) ? groupOpts(it.t)[0] || '' : it.t);
      const b = info && BLOCK[info.cat] !== undefined ? BLOCK[info.cat] : cur;
      if (cur !== null && b !== null && b !== cur && !isLora(it)) { parts.push(buf.join(', ')); buf = []; }
      if (b !== null) cur = b;
      buf.push(formatItem(it, opt));
    });
    if (buf.length) parts.push(buf.join(', '));
    return parts.join(',\nBREAK\n');
  }

  // CLIP トークン数のおおよその目安
  function estimateTokens(s) {
    if (!s) return 0;
    const clean = s.replace(/<lora:[^>]*>/g, '').replace(/\bBREAK\b/g, '').replace(/\{([^{}|]*)[^{}]*\}/g, '$1');
    let n = 0;
    (clean.match(/[A-Za-z]+|\d+|[^\sA-Za-z\d]/g) || []).forEach(w => {
      if (/[()\\:]/.test(w)) return;
      n += /[A-Za-z]/.test(w) ? Math.max(1, Math.ceil(w.length / 7)) : 1;
    });
    return n;
  }

  // ── 既存プロンプトの解析 ──
  function splitTop(s) {
    const out = [];
    let depth = 0, buf = '', esc = false;
    for (const ch of s) {
      if (esc) { buf += ch; esc = false; continue; }
      if (ch === '\\') { buf += ch; esc = true; continue; }
      if (ch === '(' || ch === '[' || ch === '<' || ch === '{') depth++;
      if (ch === ')' || ch === ']' || ch === '>' || ch === '}') depth = Math.max(0, depth - 1);
      if ((ch === ',' || ch === '\n') && depth === 0) { out.push(buf); buf = ''; continue; }
      buf += ch;
    }
    out.push(buf);
    return out.map(x => x.trim()).filter(Boolean);
  }
  const unescape = s => s.replace(/\\([()[\]\\])/g, '$1');

  function parseOne(tok, mul, out) {
    tok = tok.trim();
    if (!tok || /^BREAK$/.test(tok)) return;
    let m = tok.match(/^<lora:([^:>]+)(?::([\d.]+))?(?::[^>]*)?>$/i);
    if (m) { out.push({ t: `<lora:${m[1]}>`, w: m[2] ? parseFloat(m[2]) : 1 }); return; }
    m = tok.match(/^\{([^{}]*)\}$/);
    if (m) { out.push({ t: makeGroup(m[1].split('|').map(x => canonical(unescape(x.trim()).replace(/\s+/g, ' '))).filter(Boolean)), w: round(mul) }); return; }
    if (/^BREAK\s/.test(tok) || /\sBREAK$/.test(tok)) { tok.split(/\s*BREAK\s*/).forEach(x => parseOne(x, mul, out)); return; }
    m = tok.match(/^\((.*):\s*([\d.]+)\s*\)$/s);
    if (m && !m[1].endsWith('\\')) { splitTop(m[1]).forEach(x => parseOne(x, mul * parseFloat(m[2]), out)); return; }
    m = tok.match(/^\((.*)\)$/s);
    if (m && !tok.endsWith('\\)')) { splitTop(m[1]).forEach(x => parseOne(x, mul * 1.1, out)); return; }
    m = tok.match(/^\[(.*)\]$/s);
    if (m && !tok.endsWith('\\]')) { splitTop(m[1]).forEach(x => parseOne(x, mul / 1.1, out)); return; }
    let raw = unescape(tok).replace(/\s+/g, ' ');
    // 「artist:名前」は作家タグ。「by 名前」は知っている作家のときだけ外す（by は普通の英語にも出てくるため）
    const am = raw.match(/^artist:\s*(.+)$/i) || raw.match(/^by (.+)$/i);
    if (am && (/^artist:/i.test(raw) || isArtist(am[1]))) {
      raw = am[1].trim();
      if (!isArtist(raw)) { ARTISTS.add(norm(raw)); artistsAdded.push(norm(raw)); }
    }
    const t = canonical(raw);
    out.push({ t, w: round(mul) });
  }

  function parse(s) {
    const out = [];
    splitTop(String(s || '')).forEach(tok => parseOne(tok, 1, out));
    const seen = new Set();
    return out.filter(it => (seen.has(it.t) ? false : seen.add(it.t)));
  }

  // 自分で追加したカテゴリを、出力順の「その他」の手前に差し込む
  function setCustomCats(custom) {
    const base = DATA.categories.filter(c => !c.custom);
    const i = base.findIndex(c => c.id === 'other');
    const list = base.slice(0, i).concat(custom.map(c => ({ id: c.id, name: c.name, groups: [], custom: true })), base.slice(i));
    setOrder(list);
    list.forEach(c => { CAT[c.id] = c; });
    return list;
  }

  window.Prompt = {
    ORDER, CAT, INDEX, setMine, base, isOwn, isEdited, isSeries, guess, subOf, lookup, canonical, jaLabel, norm, isLora, loraName, fmtW, round, ordered, build, estimateTokens, parse,
    loadDict, tagsForCat, search, setCustomCats, setHidden, isHidden, seriesGroups, setArtists, isArtist, takeNewArtists,
    similar, conflicts, isGroup, groupOpts, makeGroup,
    get dictState() { return dictState; }, get dictSize() { return DICT.size; },
  };
})();
