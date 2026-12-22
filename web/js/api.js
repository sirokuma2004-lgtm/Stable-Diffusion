// ホスト（Windows 版サーバー）との通信
(function () {
  const LS = 'pa.conn';
  const isAndroid = !!window.AndroidBridge || location.hostname === 'appassets.androidplatform.net';
  // ホストから直接配信されている（Windows 版ウインドウ、またはブラウザで直接開いた）場合は同じオリジンを使う
  const servedByHost = !isAndroid && /^https?:$/.test(location.protocol);

  let conn = { base: '', key: '' };
  try { Object.assign(conn, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) { /* 保存領域が使えない */ }

  function base() {
    if (conn.base) return conn.base.replace(/\/+$/, '');
    return servedByHost ? '' : null;
  }
  function configured() { return base() !== null; }

  function normalizeBase(s) {
    s = String(s || '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    try {
      const u = new URL(s);
      if (!u.port && u.protocol === 'http:') u.port = '7870';
      return u.origin;
    } catch (e) { return s; }
  }

  function setConn(b, k) {
    conn = { base: normalizeBase(b), key: String(k || '').trim().toUpperCase() };
    try { localStorage.setItem(LS, JSON.stringify(conn)); } catch (e) { /* 無視 */ }
  }

  class ApiError extends Error {
    constructor(msg, status, kind) { super(msg); this.status = status; this.kind = kind; }
  }

  async function req(path, { method = 'GET', body, timeout = 15000 } = {}) {
    const b = base();
    if (b === null) throw new ApiError('接続先が設定されていません', 0, 'noconf');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    let res;
    try {
      res = await fetch(b + path, {
        method, signal: ctl.signal,
        headers: Object.assign({ 'X-Access-Key': conn.key || '' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new ApiError(e.name === 'AbortError' ? 'ホストからの応答がありません' : 'ホストに接続できません', 0, 'network');
    } finally { clearTimeout(timer); }
    let data = null;
    try { data = await res.json(); } catch (e) { /* JSON 以外 */ }
    if (!res.ok) {
      if (res.status === 401) throw new ApiError('アクセスキーが違います', 401, 'auth');
      throw new ApiError((data && data.error) || `エラー (${res.status})`, res.status, data && data.kind || 'http');
    }
    return data;
  }

  // size：true か 'thumb' は一覧用の縮小版、'view' は表示用の軽い版、省略で元の PNG
  function imageUrl(file, size) {
    const b = base() || '';
    const q = new URLSearchParams();
    if (conn.key) q.set('k', conn.key);
    if (size === 'view') q.set('view', '1');
    else if (size) q.set('thumb', '1');
    const qs = q.toString();
    return `${b}/img/${encodeURIComponent(file)}${qs ? '?' + qs : ''}`;
  }

  function catalogImageUrl(name) {
    const b = base() || '';
    return `${b}/api/catalog/img/${encodeURIComponent(name)}${conn.key ? '?k=' + encodeURIComponent(conn.key) : ''}`;
  }

  function danImageUrl(u) {
    const b = base() || '';
    return `${b}/api/danbooru/img?u=${encodeURIComponent(u)}${conn.key ? '&k=' + encodeURIComponent(conn.key) : ''}`;
  }

  function filterQs(f) {
    f = f || {};
    return (f.fav ? '&fav=1' : '') + (f.q && f.q.length ? '&q=' + encodeURIComponent(JSON.stringify(f.q)) : '');
  }

  window.Api = {
    isAndroid, servedByHost, configured, setConn, normalizeBase, ApiError, imageUrl, catalogImageUrl, danImageUrl,
    get conn() { return Object.assign({}, conn); },
    ping: () => req('/api/ping', { timeout: 6000 }),
    info: () => req('/api/info', { timeout: 20000 }),
    catalog: () => req('/api/catalog', { timeout: 30000 }),
    usage: () => req('/api/usage', { timeout: 20000 }),
    danbooru: q => req('/api/danbooru/search?q=' + encodeURIComponent(q), { timeout: 60000 }),
    danLookup: tags => req('/api/danbooru/lookup', { method: 'POST', body: { tags }, timeout: 60000 }),
    danSamples: tag => req('/api/danbooru/samples?tag=' + encodeURIComponent(tag), { timeout: 30000 }),
    ipa: () => req('/api/ipa', { timeout: 20000 }),
    ipaInstall: id => req('/api/ipa/install', { method: 'POST', body: { id } }),
    loras: refresh => req('/api/loras' + (refresh ? '?refresh=1' : ''), { timeout: 30000 }),
    generate: params => req('/api/generate', { method: 'POST', body: params }),
    job: id => req('/api/jobs/' + encodeURIComponent(id), { timeout: 10000 }),
    jobs: () => req('/api/jobs', { timeout: 10000 }),
    cancelJob: id => req('/api/jobs/' + encodeURIComponent(id), { method: 'DELETE' }),
    interrupt: all => req('/api/interrupt', { method: 'POST', body: { all: !!all } }),
    // f：絞り込み。{ fav, q: [['tag', 語], ['model', 名前], ['lora', 名前]] }
    history: (offset, limit, f) => req(`/api/history?offset=${offset}&limit=${limit}${filterQs(f)}`),
    historyIds: f => req('/api/history/ids?x=1' + filterQs(f)),
    facets: f => req('/api/history/facets?x=1' + filterQs(f), { timeout: 30000 }),
    deleteImage: id => req('/api/history/' + encodeURIComponent(id), { method: 'DELETE' }),
    deleteImages: async ids => {
      let deleted = 0;
      for (let i = 0; i < ids.length; i += 500) deleted += (await req('/api/history/delete', { method: 'POST', body: { ids: ids.slice(i, i + 500) }, timeout: 60000 })).deleted || 0;
      return { deleted };
    },
    setFav: (id, fav) => req('/api/history/' + encodeURIComponent(id) + '/fav', { method: 'POST', body: { fav: !!fav } }),
    dict: (name, v) => req(`/api/dict?name=${name}&v=${encodeURIComponent(v || '')}`, { timeout: 60000 }),
    updateDict: () => req('/api/dict/update', { method: 'POST', body: {}, timeout: 120000 }),
    tagger: () => req('/api/tagger'),
    taggerDownload: () => req('/api/tagger/download', { method: 'POST', body: {} }),
    inspect: body => req('/api/image/inspect', { method: 'POST', body, timeout: 180000 }),
    civitai: (queries, hashes) => req('/api/civitai/search', { method: 'POST', body: { queries, hashes }, timeout: 90000 }),
    openUrl: url => req('/api/host/open-url', { method: 'POST', body: { url } }),
    library: () => req('/api/library'),
    saveLibrary: lib => req('/api/library', { method: 'PUT', body: lib }),
    hostInfo: () => req('/api/host'),
    saveHost: cfg => req('/api/host', { method: 'PUT', body: cfg }),
    openFolder: () => req('/api/host/open-folder', { method: 'POST', body: {} }),
    fetchBlob: async (file) => {
      const r = await fetch(imageUrl(file, false));
      if (!r.ok) throw new ApiError('画像を取得できません', r.status, 'http');
      return r.blob();
    },
  };
})();
