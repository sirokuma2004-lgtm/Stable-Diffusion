// プロンプトの組み立て・解析（画面に依存しない処理）
(function () {
  const CATS = window.TAG_DATA.categories;
  const ORDER = {};      // カテゴリID → 出力順
  const BLOCK = {};      // カテゴリID → BREAK で区切るブロック番号
  const BLOCKS = [['quality', 'style'], ['subject', 'hair', 'face', 'clothing'], ['pose', 'action', 'play'],
    ['composition', 'background', 'lighting', 'colors', 'atmosphere']];
  CATS.forEach((c, i) => { ORDER[c.id] = i; });
  BLOCKS.forEach((ids, b) => ids.forEach(id => { BLOCK[id] = b; }));

  // 英語タグ → { ja, cat }（大文字小文字を区別しない索引も持つ）
  const INDEX = new Map();
  const LOWER = new Map();
  function indexTag(en, ja, cat, mine) {
    INDEX.set(en, { ja, cat, mine: !!mine });
    LOWER.set(en.toLowerCase(), en);
  }
  CATS.forEach(c => c.groups.forEach(g => g.tags.forEach(([en, ja]) => indexTag(en, ja, c.id))));

  function lookup(t) {
    if (INDEX.has(t)) return INDEX.get(t);
    const k = LOWER.get(String(t).toLowerCase());
    return k ? INDEX.get(k) : null;
  }
  function canonical(t) {
    return INDEX.has(t) ? t : (LOWER.get(String(t).toLowerCase()) || t);
  }

  const isLora = item => item.t.startsWith('<lora:');
  const loraName = t => t.slice(6, -1);
  const round = w => Math.round(w * 100) / 100;
  const fmtW = w => {
    const r = round(w);
    return r.toFixed(r * 10 % 1 === 0 ? 1 : 2);
  };

  // 並べ替え。辞書にないタグは直前のタグと同じ位置に留まる（安定ソート）。
  function ordered(items, sort) {
    if (!sort) return items.slice();
    let prev = -1;
    const keyed = items.map((it, i) => {
      let o;
      if (isLora(it)) o = 1000;
      else {
        const info = lookup(it.t);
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
      const info = isLora(it) ? null : lookup(it.t);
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
    const clean = s.replace(/<lora:[^>]*>/g, '').replace(/\bBREAK\b/g, '');
    let n = 0;
    (clean.match(/[A-Za-z]+|\d+|[^\sA-Za-z\d]/g) || []).forEach(w => {
      if (/[()\\:]/.test(w)) return;            // 強調記法はトークンに数えない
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
      if (ch === '(' || ch === '[' || ch === '<') depth++;
      if (ch === ')' || ch === ']' || ch === '>') depth = Math.max(0, depth - 1);
      if ((ch === ',' || ch === '\n') && depth === 0) { out.push(buf); buf = ''; continue; }
      buf += ch;
    }
    out.push(buf);
    return out.map(x => x.trim()).filter(Boolean);
  }
  const unescape = s => s.replace(/\\([()[\]\\])/g, '$1');

  function parseOne(tok, mul, out) {
    tok = tok.trim();
    if (!tok) return;
    if (/^BREAK$/.test(tok)) return;
    let m = tok.match(/^<lora:([^:>]+)(?::([\d.]+))?(?::[^>]*)?>$/i);
    if (m) { out.push({ t: `<lora:${m[1]}>`, w: m[2] ? parseFloat(m[2]) : 1 }); return; }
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

  window.Prompt = { ORDER, INDEX, indexTag, lookup, canonical, isLora, loraName, fmtW, round, ordered, build, estimateTokens, parse };
})();
