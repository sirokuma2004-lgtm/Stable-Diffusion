// プロンプトの組み立て・解析と、タグ辞書の検索（画面に依存しない処理）
(function () {
  const DATA = window.TAG_DATA;
  const ORDER = {};      // カテゴリID → 出力順
  const BLOCK = {};      // カテゴリID → BREAK で区切るブロック番号
  const BLOCKS = [['quality', 'style'], ['subject', 'character', 'series', 'body', 'hair', 'face', 'clothing'], ['pose', 'action', 'play'],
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

  // 手選び・マイタグの索引（英語タグ → 情報）
  const INDEX = new Map();
  const LOWER = new Map();
  function indexTag(en, ja, cat, mine, adult) {
    const prev = INDEX.get(en) || {};
    INDEX.set(en, { ja: ja || prev.ja || en, cat: cat || prev.cat, mine: !!mine, adult: !!(adult || prev.adult || (CAT[cat] && CAT[cat].adult)) });
    LOWER.set(norm(en), en);
  }
  DATA.categories.forEach(c => c.groups.forEach(g => g.tags.forEach(([en, ja, x]) => indexTag(en, ja, c.id, false, x))));
  // 手選びのタグのグループ（髪色・目の色など）。ランダム枠の候補に使う
  const GROUP_OF = new Map();
  DATA.categories.forEach(c => c.groups.forEach(g => g.tags.forEach(([en]) => { if (!GROUP_OF.has(norm(en))) GROUP_OF.set(norm(en), g); })));

  // ── 辞書 ──
  const DICT = new Map();          // 正規化したタグ → エントリ
  const BYCAT = {};                // カテゴリID → エントリの配列（件数の多い順）
  let dictState = 'none';          // none | loading | ready | error
  let dictPromise = null;

  // src は URL か、読み込み済みの行の配列（ホストから取り込んだ辞書）
  function loadDict(src) {
    if (dictPromise) return dictPromise;
    dictState = 'loading';
    dictPromise = (Array.isArray(src) ? Promise.resolve(src) : fetch(src || 'data/dict.json')
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }))
      .then(rows => {
        rows.forEach(([t, count, cat, ja, alias, adult, series]) => {
          const e = { t, count, cat, ja: ja || '', alias: alias || [], adult: !!adult, key: norm(t), series: series ? norm(series) : '' };
          e.hay = [e.key].concat(e.ja ? [e.ja] : [], e.alias).join('\u0001').toLowerCase();
          DICT.set(e.key, e);
          (BYCAT[cat] = BYCAT[cat] || []).push(e);
        });
        dictState = 'ready';
      })
      .catch(err => { dictState = 'error'; throw err; });
    return dictPromise;
  }

  function lookup(t) {
    const k = norm(t);
    const en = INDEX.has(t) ? t : LOWER.get(k);
    const d = DICT.get(k);
    if (en) {
      const i = INDEX.get(en);
      return { ja: i.ja !== en ? i.ja : (d && d.ja) || i.ja, cat: i.cat, mine: i.mine, adult: i.adult || !!(d && d.adult), count: d ? d.count : 0, curated: true };
    }
    if (d) return { ja: d.ja || d.t, cat: d.cat, adult: d.adult, count: d.count, curated: false };
    return null;
  }
  function canonical(t) {
    const k = norm(t);
    if (INDEX.has(t)) return t;
    if (LOWER.has(k)) return LOWER.get(k);
    if (DICT.has(k)) return DICT.get(k).t;
    return t;
  }
  function jaLabel(t) { const i = lookup(t); return i && i.ja && i.ja !== t ? i.ja : ''; }

  // カテゴリの辞書タグ（手選びに無いもの）を件数順に
  function dictForCat(cat, adultOk) {
    // 作品の衣装（服装で作品が付いているもの）は、作品の中に出す
    return (BYCAT[cat] || []).filter(e => !LOWER.has(e.key) && !HIDDEN.has(e.key) && (adultOk || !e.adult) && !(e.series && cat !== 'character'));
  }

  // 利用者が一覧から消したタグ（小文字・空白区切りで持つ）
  const HIDDEN = new Set();
  function setHidden(list) { HIDDEN.clear(); (list || []).forEach(t => HIDDEN.add(norm(t))); }
  const isHidden = t => HIDDEN.has(norm(t));

  // 作品ごとのキャラクター。作品が辞書に無い（または消した）キャラは「その他の作品」（key ''）へ
  function seriesGroups(adultOk) {
    const groups = new Map();
    (BYCAT.series || []).forEach(e => { if (!HIDDEN.has(e.key) && (adultOk || !e.adult)) groups.set(e.key, { series: e, chars: [], costumes: [] }); });
    const rest = { series: null, chars: [], costumes: [] };
    (BYCAT.character || []).forEach(e => {
      if (HIDDEN.has(e.key) || (!adultOk && e.adult)) return;
      (groups.get(e.series) || rest).chars.push(e);
    });
    (BYCAT.clothing || []).forEach(e => {
      if (!e.series || HIDDEN.has(e.key) || LOWER.has(e.key) || (!adultOk && e.adult)) return;
      const g = groups.get(e.series);
      if (g) g.costumes.push(e);
    });
    const list = Array.from(groups.values());
    if (rest.chars.length) list.push(rest);
    return list;
  }

  // 検索。手選び・マイタグ・辞書をまとめて並べる
  function search(q, adultOk, limit) {
    q = norm(q);
    if (!q) return [];
    const res = new Map();
    const score = (key, ja, hay) => {
      if (key === q || ja === q) return 0;
      if (('\u0001' + hay + '\u0001').includes('\u0001' + q + '\u0001')) return 0.5;
      if (key.startsWith(q) || (ja && ja.startsWith(q))) return 1;
      if ((' ' + key).includes(' ' + q)) return 2;
      if (hay.includes(q)) return 3;
      return -1;
    };
    INDEX.forEach((info, en) => {
      if (!adultOk && info.adult) return;
      if (HIDDEN.has(norm(en))) return;
      const key = norm(en), ja = (info.ja || '').toLowerCase();
      const s = score(key, ja, key + '\u0001' + ja);
      if (s < 0) return;
      const d = DICT.get(key);
      res.set(key, { t: en, ja: info.ja !== en ? info.ja : (d && d.ja) || '', cat: info.cat, count: d ? d.count : 0, adult: info.adult, s: s - 0.5, mine: info.mine });
    });
    DICT.forEach(e => {
      if (res.has(e.key) || HIDDEN.has(e.key) || (!adultOk && e.adult)) return;
      const s = score(e.key, e.ja.toLowerCase(), e.hay);
      if (s < 0) return;
      res.set(e.key, { t: e.t, ja: e.ja, cat: e.cat, count: e.count, adult: e.adult, s });
    });
    return Array.from(res.values()).sort((a, b) => (a.s - b.s) || (b.count - a.count)).slice(0, limit || 150);
  }

  // ── 関連タグ（一緒によく使うタグ） ──
  const REL = new Map();
  function loadRelated(obj) {
    REL.clear();
    Object.entries(obj || {}).forEach(([t, list]) => REL.set(norm(t), list));
  }
  // 選んでいるタグ全体から、次に選びそうなタグを集める。新しく選んだタグほど重くみる
  function related(items, adultOk, limit) {
    const have = new Set();
    items.forEach(it => (isGroup(it) ? groupOpts(it.t) : [it.t]).forEach(t => have.add(norm(t))));
    const score = new Map();
    const src = items.filter(it => !isLora(it) && !isGroup(it));
    src.forEach((it, i) => {
      const list = REL.get(norm(it.t)); if (!list) return;
      // 1girl のようにどこにでも付くタグは、提案への影響を小さくする
      const d = DICT.get(norm(it.t)), common = d && d.count > 1000000 ? 0.3 : 1;
      const recency = common * (1 + i / Math.max(1, src.length));
      list.forEach((t, r) => {
        const k = norm(t);
        if (have.has(k) || HIDDEN.has(k)) return;
        score.set(k, (score.get(k) || 0) + recency * (1 - r / (list.length + 2)));
      });
    });
    const out = [];
    Array.from(score.entries()).sort((a, b) => b[1] - a[1]).forEach(([k]) => {
      if (out.length >= (limit || 16)) return;
      const d = DICT.get(k); if (!d || (!adultOk && d.adult)) return;
      out.push({ t: d.t, ja: d.ja, cat: d.cat });
    });
    return out;
  }
  const hasRelated = () => REL.size > 0;
  // 同じ種類のタグ（同じカテゴリで、最後の語が同じもの。〜hair、〜eyes など）。ランダム枠の候補に使う
  function similar(t, adultOk, limit) {
    const info = lookup(t); if (!info || !info.cat) return [];
    const key = norm(t), last = key.split(' ').pop(), out = new Map();
    const ok = (k, adult) => k !== key && k.split(' ').pop() === last && !HIDDEN.has(k) && (adultOk || !adult) && !out.has(k);
    const g = GROUP_OF.get(key);
    if (g) g.tags.forEach(([en, ja, x]) => { const k = norm(en); if (k !== key && !HIDDEN.has(k) && (adultOk || !x)) out.set(k, { t: en, ja: ja || '' }); });
    INDEX.forEach((i, en) => { const k = norm(en); if (i.cat === info.cat && ok(k, i.adult)) out.set(k, { t: en, ja: i.ja !== en ? i.ja : '' }); });
    (BYCAT[info.cat] || []).forEach(e => { if (ok(e.key, e.adult)) out.set(e.key, { t: e.t, ja: e.ja }); });
    return Array.from(out.values()).slice(0, limit || 12);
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
    const t = canonical(unescape(tok).replace(/\s+/g, ' '));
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
    ORDER, CAT, INDEX, indexTag, lookup, canonical, jaLabel, norm, isLora, loraName, fmtW, round, ordered, build, estimateTokens, parse,
    loadDict, dictForCat, search, setCustomCats, setHidden, isHidden, seriesGroups,
    loadRelated, related, hasRelated, similar, conflicts, isGroup, groupOpts, makeGroup,
    get dictState() { return dictState; }, get dictSize() { return DICT.size; },
  };
})();
