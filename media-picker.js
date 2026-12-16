/*!
 * Media Picker 2.1.0 — vanilla JS media library modal.
 *
 * File-explorer UI matching the target layout:
 * - Top address/navigation bar (Home, Back, Forward, Up, Refresh, Breadcrumb + Search)
 * - Left sidebar with Quick Access / folder tree + emerald active highlight
 * - Secondary action bar (+ Add files, New folder, Rename, Copy URL, Move, Delete, Sort, View, Filter)
 * - Clean icon-first file grid with green selection frames & checkmarks
 * - Truly dark dark-mode & clean light-mode driven by [data-theme]
 *
 *   MediaPicker.open({ multiple: true, accept: ['image'] }).then(files => { … });   // null if cancelled
 *
 * Or declaratively:
 *   <button type="button" data-media-picker data-mp-target="#cover" data-mp-preview="#coverImg">Choose</button>
 *
 * Options: multiple, accept (['image','video','audio','document','archive','image/*','.pdf']),
 *          title, confirmLabel, folder, allowUpload, allowManage, onSelect, onCancel
 * Events (also dispatched on document as "mediapicker:<name>"): open, select, cancel, close, upload, error
 */
(function (window, document) {
  'use strict';

  if (window.MediaPicker && window.MediaPicker.__mp) { return; }

  const VERSION = '2.1.0';
  const KINDS = ['image', 'video', 'audio', 'document', 'archive'];
  const KIND_LABELS = { image: 'Image', video: 'Video', audio: 'Audio', document: 'Document', archive: 'Archive', other: 'File' };
  const PREF_KEY = 'mp:prefs';
  const MAX_PARALLEL_UPLOADS = 3;
  const TEXT_PREVIEW_MAX = 512 * 1024;

  /* ------------------------------------------------------------------ */
  /*  Endpoint: api.php next to this script                              */
  /* ------------------------------------------------------------------ */

  const API_URL = (function () {
    let src = '';
    if (document.currentScript && document.currentScript.src) {
      src = document.currentScript.src;
    } else {
      const s = Array.prototype.find.call(document.scripts, function (x) { return /media-picker(\.min)?\.js(\?|#|$)/.test(x.src); });
      src = s ? s.src : location.href;
    }
    return new URL('api.php', src).href;
  })();

  /* ------------------------------------------------------------------ */
  /*  Icons (SVG sprite, styled in CSS)                                  */
  /* ------------------------------------------------------------------ */

  const ICONS = {
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    'folder-plus': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v6M9 14h6"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-9 9"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    audio: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    document: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>',
    upload: '<path d="M12 16V4m0 0L8 8m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    'plus-circle': '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    move: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    check: '<path d="m5 12 5 5L20 7"/>',
    'arrow-up': '<path d="M12 19V5m-6 6 6-6 6 6"/>',
    'arrow-down': '<path d="M12 5v14m-6-6 6 6 6-6"/>',
    'arrow-left': '<path d="M19 12H5m6 6-6-6 6-6"/>',
    'arrow-right': '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    alert: '<path d="M12 9v4m0 4h.01M10.3 4l-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0z"/>',
    home: '<path d="m3 11 9-8 9 8M5 10v10h14V10"/>'
  };
  const SPRITE = '<svg class="mp-sprite" aria-hidden="true" focusable="false">' + Object.keys(ICONS).map(function (k) {
    return '<symbol id="mp-i-' + k + '" viewBox="0 0 24 24">' + ICONS[k] + '</symbol>';
  }).join('') + '</svg>';
  const ico = function (name, cls) {
    return '<svg class="mp-icon' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false"><use href="#mp-i-' + name + '"></use></svg>';
  };

  /* ------------------------------------------------------------------ */
  /*  Markup template                                                    */
  /* ------------------------------------------------------------------ */

  const TEMPLATE =
    SPRITE +
    '<div class="mp-backdrop" data-mp-act="cancel"></div>' +
    '<div class="mp-dialog" role="dialog" aria-modal="true" aria-labelledby="mp-title" tabindex="-1" data-ref="dialog">' +
      /* Row 1: Explorer navigation bar + combined breadcrumb/search address bar */
      '<header class="mp-topbar">' +
        '<div class="mp-nav-group">' +
          '<button type="button" class="mp-btn mp-btn--icon mp-narrow-only" data-mp-act="sidebar" aria-label="Show folders" aria-expanded="false">' + ico('menu') + '</button>' +
          '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="go" data-path="" aria-label="Home">' + ico('home') + '</button>' +
          '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="nav-back" aria-label="Back">' + ico('arrow-left') + '</button>' +
          '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="nav-fwd" aria-label="Forward">' + ico('arrow-right') + '</button>' +
          '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="nav-up" data-ref="navup" aria-label="Up one folder">' + ico('arrow-up') + '</button>' +
          '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="retry" aria-label="Refresh">' + ico('refresh') + '</button>' +
        '</div>' +
        '<div class="mp-addrbar" data-ref="addrbar">' +
          '<nav class="mp-crumbs" aria-label="Current location" data-ref="crumbs"></nav>' +
          '<label class="mp-search">' + ico('search') +
            '<span class="mp-sr">Search files and folders</span>' +
            '<input type="search" class="mp-search-input" data-ref="search" placeholder="Search" autocomplete="off" spellcheck="false" maxlength="100">' +
          '</label>' +
        '</div>' +
        '<div class="mp-title-badge">' +
          '<span id="mp-title" data-ref="title">Media Library</span>' +
          '<span class="mp-title-avatar" aria-hidden="true">M</span>' +
        '</div>' +
        '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="cancel" aria-label="Close">' + ico('close') + '</button>' +
      '</header>' +

      '<div class="mp-body" data-ref="body">' +
        /* Left Sidebar: Quick Access / folder tree + bottom drop zone */
        '<nav class="mp-sidebar" aria-label="Folders" data-ref="sidebar">' +
          '<div class="mp-scroll mp-tree-wrap" data-ref="tree"></div>' +
          '<div class="mp-sidebar-drop" data-ref="sidebardrop" data-drop-path="">' +
            ico('file') +
            '<span>Drag and Drop items here to upload</span>' +
          '</div>' +
        '</nav>' +

        /* Right Main Pane */
        '<div class="mp-main">' +
          /* Row 2: Action Toolbar matching screenshot */
          '<div class="mp-toolbar">' +
            '<button type="button" class="mp-btn mp-btn--primary" data-mp-act="upload" data-ref="uploadbtn">' + ico('plus-circle') + '<span>Add files</span></button>' +
            '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="new-folder" data-ref="newfolder" title="New folder" aria-label="New folder">' + ico('folder-plus') + '</button>' +
            '<div class="mp-toolbar-sep" data-ref="sel_sep"></div>' +
            '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="sel-rename" data-ref="sel_rename" title="Rename" aria-label="Rename" disabled>' + ico('edit') + '</button>' +
            '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="sel-copy" data-ref="sel_copy" title="Copy URL" aria-label="Copy URL" disabled>' + ico('copy') + '</button>' +
            '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="sel-move" data-ref="sel_move" title="Move to…" aria-label="Move to…" disabled>' + ico('move') + '</button>' +
            '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="sel-preview" data-ref="sel_preview" title="Details & preview" aria-label="Details & preview">' + ico('eye') + '</button>' +
            '<button type="button" class="mp-btn mp-btn--icon mp-btn--danger" data-mp-act="sel-delete" data-ref="sel_delete" title="Delete" aria-label="Delete" disabled>' + ico('trash') + '</button>' +
            '<div class="mp-toolbar-sep"></div>' +
            '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="sort-dir" data-ref="sortdir" aria-label="Sort direction"></button>' +
            '<select class="mp-select" data-ref="sort" aria-label="Sort by">' +
              '<option value="name">Sort: Name</option><option value="date">Sort: Date</option><option value="size">Sort: Size</option><option value="type">Sort: Type</option>' +
            '</select>' +
            '<div class="mp-view-toggle" role="group" aria-label="View">' +
              '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="view-grid" data-ref="vgrid" title="Grid view" aria-label="Grid view" aria-pressed="true">' + ico('grid') + '</button>' +
              '<button type="button" class="mp-btn mp-btn--icon" data-mp-act="view-list" data-ref="vlist" title="List view" aria-label="List view" aria-pressed="false">' + ico('list') + '</button>' +
            '</div>' +
            '<select class="mp-select" data-ref="filter" aria-label="Filter">' +
              '<option value="all">Filter: All</option><option value="image">Images</option><option value="video">Video</option>' +
              '<option value="audio">Audio</option><option value="document">Documents</option><option value="archive">Archives</option>' +
            '</select>' +
            '<div class="mp-toolbar-spacer"></div>' +
          '</div>' +

          '<div class="mp-pane" data-ref="pane">' +
            '<div class="mp-listhead" data-ref="listhead">' +
              '<button type="button" class="mp-lh mp-lh--name" data-mp-act="sortby" data-key="name">Name</button>' +
              '<button type="button" class="mp-lh mp-lh--type" data-mp-act="sortby" data-key="type">Type</button>' +
              '<button type="button" class="mp-lh mp-lh--size" data-mp-act="sortby" data-key="size">Size</button>' +
              '<button type="button" class="mp-lh mp-lh--date" data-mp-act="sortby" data-key="date">Modified</button>' +
            '</div>' +
            '<div class="mp-scroll mp-content" data-ref="content" role="listbox" aria-multiselectable="false" aria-label="Files and folders"></div>' +
            '<div class="mp-drop" aria-hidden="true">' + ico('upload', 'mp-drop-icon') + '<p>Drop files to upload to <strong data-ref="dropname"></strong></p></div>' +
          '</div>' +

          '<section class="mp-uploads" data-ref="uploads" aria-label="Uploads" hidden>' +
            '<div class="mp-uploads-head"><strong data-ref="uploadtitle">Uploads</strong>' +
            '<button type="button" class="mp-link" data-mp-act="uploads-clear">Clear finished</button></div>' +
            '<ul class="mp-uploads-list" data-ref="uploadlist"></ul>' +
          '</section>' +
        '</div>' +

        '<aside class="mp-preview" data-ref="preview" aria-label="Preview and details"></aside>' +
      '</div>' +

      '<footer class="mp-footer">' +
        '<div class="mp-status" data-ref="status" aria-live="polite"></div>' +
        '<button type="button" class="mp-btn mp-btn--outline" data-mp-act="cancel">Cancel</button>' +
        '<button type="button" class="mp-btn mp-btn--primary" data-mp-act="confirm" data-ref="confirm" disabled>Select</button>' +
      '</footer>' +
      '<div class="mp-layer" data-ref="layer" hidden></div>' +
    '</div>' +
    '<div class="mp-toasts" data-ref="toasts" role="status" aria-live="polite"></div>' +
    '<input type="file" class="mp-sr" multiple tabindex="-1" aria-hidden="true" data-ref="file">';

  /* ------------------------------------------------------------------ */
  /*  State                                                              */
  /* ------------------------------------------------------------------ */

  const state = {
    built: false, open: false, opts: null, resolve: null, promise: null,
    server: null, csrf: null, initPromise: null,
    path: '', query: '', folders: [], files: [], truncated: false, tree: null, expanded: new Set(['']),
    loading: false, error: null, reqId: 0, abort: null,
    selected: new Map(), anchor: null, previewPath: null, focusPath: null, index: new Map(),
    view: 'grid', sortKey: 'name', sortDir: 'asc', filter: 'all',
    uploads: [], uploadRunning: 0, uploadSeq: 0,
    menu: null, prompt: null, prevFocus: null, closeTimer: 0, dragPaths: null,
    history: [], histIndex: -1
  };
  let root = null;
  const refs = {};
  const listeners = {};
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const dateTimeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                            */
  /* ------------------------------------------------------------------ */

  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text !== undefined && text !== null) { n.textContent = text; }
    return n;
  }
  function debounce(fn, ms) {
    let t = 0;
    return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
  }
  function formatSize(b) {
    if (!b && b !== 0) { return ''; }
    if (b < 1024) { return b + ' B'; }
    const u = ['KB', 'MB', 'GB']; let i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return (b >= 10 || i === 0 ? Math.round(b) : b.toFixed(1)) + ' ' + u[i];
  }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function absUrl(u) { return new URL(u, location.href).href; }
  function kindIcon(it) { return it.kind === 'folder' ? 'folder' : (ICONS[it.type] ? it.type : 'file'); }
  function typeLabel(it) {
    if (it.kind === 'folder') { return 'Folder'; }
    return (it.ext || '').toUpperCase() + ' ' + (KIND_LABELS[it.type] || 'File').toLowerCase();
  }
  function publicFile(it) {
    const o = Object.assign({}, it);
    delete o.kind;
    o.fullUrl = absUrl(it.url);
    return o;
  }
  function ancestors(path) {
    const out = ['']; const parts = path ? path.split('/') : [];
    for (let i = 1; i <= parts.length; i++) { out.push(parts.slice(0, i).join('/')); }
    return out;
  }
  function esc(s) { return window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); }
  function emit(name, detail) {
    (listeners[name] ? Array.from(listeners[name]) : []).forEach(function (fn) { try { fn(detail); } catch (e) { console.error(e); } });
    document.dispatchEvent(new CustomEvent('mediapicker:' + name, { detail: detail }));
  }
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      if (p.view === 'grid' || p.view === 'list') { state.view = p.view; }
      if (['name', 'date', 'size', 'type'].indexOf(p.sortKey) > -1) { state.sortKey = p.sortKey; }
      if (p.sortDir === 'asc' || p.sortDir === 'desc') { state.sortDir = p.sortDir; }
    } catch (e) { /* storage unavailable */ }
  }
  function savePrefs() {
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ view: state.view, sortKey: state.sortKey, sortDir: state.sortDir })); } catch (e) { /* ignore */ }
  }

  function compileAccept(accept) {
    if (!accept || (Array.isArray(accept) && !accept.length)) { return null; }
    const list = (Array.isArray(accept) ? accept : String(accept).split(',')).map(function (s) { return String(s).trim().toLowerCase(); }).filter(Boolean);
    if (!list.length) { return null; }
    return function (f) {
      return list.some(function (a) {
        const k = a.replace(/s$/, '');
        if (KINDS.indexOf(k) > -1) { return f.type === k; }
        if (a.charAt(0) === '.') { return '.' + f.ext === a; }
        if (a.slice(-2) === '/*') { return (f.mime || '').indexOf(a.slice(0, -1)) === 0; }
        return f.mime === a;
      });
    };
  }
  function isAccepted(f) { return !state.acceptFn || state.acceptFn(f); }
  function isDisabled(it) { return it.kind === 'file' && !isAccepted(it); }

  /* ------------------------------------------------------------------ */
  /*  API                                                                */
  /* ------------------------------------------------------------------ */

  function ApiError(message, code, status) {
    const e = new Error(message); e.name = 'ApiError'; e.code = code; e.status = status; return e;
  }

  async function request(action, o) {
    o = o || {};
    const method = o.method || 'GET';
    const url = new URL(API_URL);
    url.searchParams.set('action', action);
    const headers = { 'Accept': 'application/json' };
    if (method === 'GET') {
      Object.keys(o.params || {}).forEach(function (k) {
        const v = o.params[k];
        if (v !== undefined && v !== null && v !== '') { url.searchParams.set(k, String(v)); }
      });
    } else {
      if (action !== 'init') { await ensureInit(); }
      headers['X-CSRF-Token'] = state.csrf || '';
      headers['Content-Type'] = 'application/json';
    }
    let res;
    try {
      res = await fetch(url.href, {
        method: method, headers: headers, credentials: 'same-origin', cache: 'no-store', signal: o.signal,
        body: method === 'GET' ? undefined : JSON.stringify(o.body || {})
      });
    } catch (err) {
      if (err && err.name === 'AbortError') { throw err; }
      throw ApiError('Network error. Check your connection and try again.', 'network', 0);
    }
    let json = null;
    try { json = await res.json(); } catch (e) { /* non-JSON response */ }
    if (!res.ok || !json || json.ok !== true) {
      const er = (json && json.error) || {};
      if (er.code === 'csrf' && o.retry !== false) {
        await ensureInit(true);
        return request(action, Object.assign({}, o, { retry: false }));
      }
      const fallback = res.status === 404 && !json ? 'The media API (api.php) was not found next to media-picker.js.' : 'Request failed (' + res.status + ').';
      throw ApiError(er.message || fallback, er.code || 'http_' + res.status, res.status);
    }
    return json.data;
  }

  function ensureInit(force) {
    if (force) { state.initPromise = null; }
    if (!state.initPromise) {
      state.initPromise = request('init').then(function (d) {
        state.server = d; state.csrf = d.csrf; return d;
      }).catch(function (e) { state.initPromise = null; throw e; });
    }
    return state.initPromise;
  }

  /* ------------------------------------------------------------------ */
  /*  Build DOM (once)                                                   */
  /* ------------------------------------------------------------------ */

  function build() {
    if (state.built) { return; }
    const existing = document.getElementById('mp-root');
    if (existing) { existing.remove(); }
    root = h('div', 'mp-root');
    root.id = 'mp-root';
    root.hidden = true;
    root.innerHTML = TEMPLATE;
    root.querySelectorAll('[data-ref]').forEach(function (n) { refs[n.getAttribute('data-ref')] = n; });
    document.body.appendChild(root);
    bind();
    state.built = true;
  }

  function bind() {
    root.addEventListener('click', onRootClick);
    root.addEventListener('keydown', function (e) { if (e.target.closest && e.target.closest('.mp-menu')) { menuKey(e); } });
    root.addEventListener('pointerdown', function (e) {
      if (state.menu && !e.target.closest('.mp-menu') && !e.target.closest('.mp-more')) { closeMenu(); }
    });
    refs.content.addEventListener('click', onContentClick);
    refs.content.addEventListener('dblclick', onContentDblClick);
    refs.content.addEventListener('contextmenu', onContentContext);
    refs.content.addEventListener('keydown', onContentKey);
    refs.content.addEventListener('focusin', function (e) {
      const it = e.target.closest && e.target.closest('.mp-item');
      if (it) { setRoving(it); }
    });
    refs.tree.addEventListener('click', onTreeClick);
    refs.tree.addEventListener('contextmenu', onTreeContext);
    refs.tree.addEventListener('keydown', function (e) {
      if (e.target.closest('.mp-menu')) { return; }
      const n = e.target.closest('.mp-node');
      if (n && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) { e.preventDefault(); openMenu(n.parentNode, treeItem(n)); }
    });
    refs.filter.addEventListener('change', function () { state.filter = refs.filter.value; renderContent(); renderFooter(); });
    refs.sort.addEventListener('change', function () { state.sortKey = refs.sort.value; savePrefs(); updateToolbar(); renderContent(); });
    refs.search.addEventListener('input', debounce(function () {
      state.query = refs.search.value.trim();
      refs.addrbar.classList.toggle('is-searching', state.query.length > 0);
      load();
    }, 250));
    refs.search.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && refs.search.value) { e.stopPropagation(); clearSearch(); }
    });
    refs.file.addEventListener('change', function () {
      if (refs.file.files.length) { enqueue(Array.from(refs.file.files), state.path); }
      refs.file.value = '';
    });
    root.addEventListener('dragstart', onDragStart);
    root.addEventListener('dragend', clearDrag);
    root.addEventListener('dragover', onDragOver);
    root.addEventListener('dragleave', function (e) { if (!e.relatedTarget || !root.contains(e.relatedTarget)) { clearDrag(); } });
    root.addEventListener('drop', onDrop);
    window.addEventListener('resize', onResize);
  }
  function onResize() { if (state.open) { closeMenu(); } }

  /* ------------------------------------------------------------------ */
  /*  Open / close                                                       */
  /* ------------------------------------------------------------------ */

  const DEFAULTS = {
    multiple: false, accept: null, title: 'Media library', confirmLabel: 'Select', folder: '',
    allowUpload: true, allowManage: true, onSelect: null, onCancel: null
  };

  function open(options) {
    if (state.open) { console.warn('MediaPicker is already open.'); return state.promise; }
    build();
    loadPrefs();
    clearTimeout(state.closeTimer);
    const host = document.querySelector('.modal.show') || document.body;
    if (root.parentNode !== host) { host.appendChild(root); }
    const opts = Object.assign({}, DEFAULTS, options || {});
    state.opts = opts;
    state.acceptFn = compileAccept(opts.accept);
    state.path = String(opts.folder || '').replace(/^\/+|\/+$/g, '');
    state.query = ''; state.filter = 'all'; state.focusPath = null; state.previewPath = null;
    state.selected = new Map(); state.anchor = null; state.folders = []; state.files = []; state.error = null;
    state.expanded = new Set(ancestors(state.path));
    state.prevFocus = document.activeElement;
    state.history = [state.path]; state.histIndex = 0;
    refs.search.value = '';
    refs.addrbar.classList.remove('is-searching');
    refs.title.textContent = opts.title;
    refs.confirm.textContent = opts.confirmLabel;
    refs.content.setAttribute('aria-multiselectable', String(!!opts.multiple));
    refs.uploadbtn.hidden = !opts.allowUpload;
    refs.newfolder.hidden = !opts.allowManage;
    refs.sidebardrop.hidden = !opts.allowUpload;
    refs.sel_rename.hidden = !opts.allowManage;
    refs.sel_move.hidden = !opts.allowManage;
    refs.sel_delete.hidden = !opts.allowManage;
    refs.dialog.classList.remove('is-sidebar-open', 'is-preview-open');
    refs.filter.value = 'all';

    state.open = true;
    state.promise = new Promise(function (resolve) { state.resolve = resolve; });

    root.hidden = false;
    document.documentElement.classList.add('mp-lock');
    document.addEventListener('keydown', onDocKey, true);
    requestAnimationFrame(function () { root.classList.add('is-open'); refs.dialog.focus({ preventScroll: true }); });

    updateToolbar();
    renderPreview();
    renderFooter();
    renderUploads();
    load();
    loadTree();
    emit('open', { options: opts });
    return state.promise;
  }

  async function requestClose() {
    if (state.uploadRunning > 0) {
      const ok = await ask({ title: 'Uploads in progress', message: 'Closing now will cancel the files that are still uploading.', confirm: 'Cancel uploads and close', danger: true });
      if (!ok) { return; }
      cancelAllUploads();
    }
    finish(null);
  }

  function confirmSelection() {
    const arr = Array.from(state.selected.values());
    if (!arr.length) { return; }
    finish(state.opts.multiple ? arr : [arr[arr.length - 1]]);
  }

  function finish(files) {
    if (!state.open) { return; }
    const opts = state.opts, resolve = state.resolve;
    const result = files ? files.map(publicFile) : null;
    teardown();
    try {
      if (result) { emit('select', { files: result }); if (typeof opts.onSelect === 'function') { opts.onSelect(result); } }
      else { emit('cancel', {}); if (typeof opts.onCancel === 'function') { opts.onCancel(); } }
      emit('close', { selected: !!result });
    } finally { resolve(result); }
  }

  function teardown() {
    state.open = false;
    closeMenu();
    if (state.prompt) { state.prompt.cancel(); }
    if (state.abort) { state.abort.abort(); }
    document.removeEventListener('keydown', onDocKey, true);
    document.documentElement.classList.remove('mp-lock');
    root.classList.remove('is-open');
    refs.preview.textContent = '';
    state.closeTimer = setTimeout(function () { if (!state.open) { root.hidden = true; } }, 200);
    const prev = state.prevFocus;
    if (prev && prev.focus && document.contains(prev)) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
  }

  function destroy() {
    if (state.open) { finish(null); }
    cancelAllUploads();
    window.removeEventListener('resize', onResize);
    if (root) { root.remove(); }
    root = null; state.built = false;
    Object.keys(refs).forEach(function (k) { delete refs[k]; });
  }

  /* ------------------------------------------------------------------ */
  /*  Loading data                                                       */
  /* ------------------------------------------------------------------ */

  async function load(silent) {
    if (state.abort) { state.abort.abort(); }
    const ctrl = new AbortController();
    state.abort = ctrl;
    const id = ++state.reqId;
    if (!silent) { state.loading = true; state.error = null; renderContent(); renderFooter(); }
    try {
      await ensureInit();
      const q = state.query;
      const data = q
        ? await request('search', { params: { q: q, path: state.path }, signal: ctrl.signal })
        : await request('list', { params: { path: state.path }, signal: ctrl.signal });
      if (id !== state.reqId) { return; }
      state.folders = data.folders.map(function (f) { return Object.assign({}, f, { kind: 'folder' }); });
      state.files = data.files.map(function (f) { return Object.assign({}, f, { kind: 'file' }); });
      state.truncated = !!data.truncated;
      state.path = data.path;
      state.error = null;
      ancestors(state.path).forEach(function (p) { state.expanded.add(p); });
    } catch (err) {
      if ((err && err.name === 'AbortError') || id !== state.reqId) { return; }
      if (err.code === 'not_found' && state.path) { state.path = ''; return load(silent); }
      state.error = err; state.folders = []; state.files = [];
      emit('error', { error: err });
    } finally {
      if (id === state.reqId) { state.loading = false; renderAll(); }
    }
  }

  async function loadTree() {
    try {
      await ensureInit();
      state.tree = await request('tree');
    } catch (e) { state.tree = state.tree || { children: [] }; }
    if (state.open) { renderTree(); }
  }

  function refresh() { return Promise.all([load(true), loadTree()]); }

  function pushHistory(path) {
    if (state.history[state.histIndex] === path) { return; }
    state.history = state.history.slice(0, state.histIndex + 1);
    state.history.push(path);
    state.histIndex = state.history.length - 1;
  }
  function updateNavButtons() {
    const back = root.querySelector('[data-mp-act="nav-back"]');
    const fwd = root.querySelector('[data-mp-act="nav-fwd"]');
    if (back) { back.disabled = state.histIndex <= 0; }
    if (fwd) { fwd.disabled = state.histIndex >= state.history.length - 1; }
    if (refs.navup) { refs.navup.disabled = !state.path; }
  }

  function navigate(path) {
    state.path = path; state.query = ''; state.focusPath = null;
    refs.search.value = '';
    refs.addrbar.classList.remove('is-searching');
    pushHistory(path);
    refs.dialog.classList.remove('is-sidebar-open');
    root.querySelector('[data-mp-act="sidebar"]').setAttribute('aria-expanded', 'false');
    refs.content.scrollTop = 0;
    return load();
  }
  function clearSearch() {
    refs.search.value = '';
    state.query = '';
    refs.addrbar.classList.remove('is-searching');
    load();
  }

  /* ------------------------------------------------------------------ */
  /*  Derived lists                                                      */
  /* ------------------------------------------------------------------ */

  function getVisible() {
    const dir = state.sortDir === 'asc' ? 1 : -1;
    const byName = function (a, b) { return collator.compare(a.name, b.name); };
    let files = state.files.slice();
    if (state.filter !== 'all') { files = files.filter(function (f) { return f.type === state.filter; }); }
    const k = state.sortKey;
    files.sort(function (a, b) {
      if (k === 'date') { return ((a.modified - b.modified) * dir) || byName(a, b); }
      if (k === 'size') { return ((a.size - b.size) * dir) || byName(a, b); }
      if (k === 'type') { return ((collator.compare(a.type, b.type) || collator.compare(a.ext, b.ext)) * dir) || byName(a, b); }
      return byName(a, b) * dir;
    });
    const folders = state.folders.slice().sort(function (a, b) {
      if (k === 'date') { return ((a.modified - b.modified) * dir) || byName(a, b); }
      return byName(a, b) * (k === 'name' ? dir : 1);
    });
    return folders.concat(files);
  }
  function selectableFiles() { return getVisible().filter(function (i) { return i.kind === 'file' && !isDisabled(i); }); }

  /* ------------------------------------------------------------------ */
  /*  Rendering                                                          */
  /* ------------------------------------------------------------------ */

  function renderAll() { renderCrumbs(); renderTree(); renderContent(); renderFooter(); updateToolbar(); updateNavButtons(); }

  function updateToolbar() {
    refs.filter.value = state.filter;
    refs.sort.value = state.sortKey;
    refs.sortdir.innerHTML = ico(state.sortDir === 'asc' ? 'arrow-up' : 'arrow-down');
    refs.sortdir.setAttribute('aria-label', state.sortDir === 'asc' ? 'Sorted ascending. Switch to descending' : 'Sorted descending. Switch to ascending');
    refs.vgrid.setAttribute('aria-pressed', String(state.view === 'grid'));
    refs.vlist.setAttribute('aria-pressed', String(state.view === 'list'));
    refs.dropname.textContent = state.path ? state.path.split('/').pop() : 'Home';
    refs.sidebardrop.dataset.dropPath = state.path;

    const selCount = state.selected.size;
    refs.sel_rename.disabled = selCount !== 1;
    refs.sel_copy.disabled = selCount !== 1;
    refs.sel_move.disabled = selCount === 0;
    refs.sel_delete.disabled = selCount === 0;
  }

  function renderCrumbs() {
    const nav = refs.crumbs; nav.textContent = '';
    const parts = state.path ? state.path.split('/') : [];
    const mk = function (label, path, current) {
      const b = h('button', 'mp-crumb');
      b.type = 'button'; b.dataset.mpAct = 'go'; b.dataset.path = path; b.dataset.dropPath = path;
      if (current && !state.query) { b.setAttribute('aria-current', 'page'); }
      if (path === '') { b.insertAdjacentHTML('afterbegin', ico('home')); }
      b.appendChild(h('span', '', label));
      return b;
    };
    nav.appendChild(mk('Home', '', parts.length === 0));
    parts.forEach(function (p, i) {
      nav.appendChild(h('span', 'mp-crumb-sep', '›'));
      nav.appendChild(mk(p, parts.slice(0, i + 1).join('/'), i === parts.length - 1));
    });
    if (state.query) {
      nav.appendChild(h('span', 'mp-crumb-sep', '›'));
      const chip = h('button', 'mp-chip'); chip.type = 'button'; chip.dataset.mpAct = 'clear-search';
      chip.setAttribute('aria-label', 'Clear search for ' + state.query);
      chip.appendChild(h('span', '', 'Search: ' + state.query));
      chip.insertAdjacentHTML('beforeend', ico('close'));
      nav.appendChild(chip);
    }
  }

  function treeItem(btn) {
    return { kind: 'folder', path: btn.dataset.path, name: btn.dataset.name, isRoot: btn.dataset.path === '' };
  }

  function renderTree() {
    const wrap = refs.tree; wrap.textContent = '';
    wrap.appendChild(h('div', 'mp-tree-label', 'Quick Access'));
    const ul = h('ul', 'mp-tree');
    const rootNode = { name: 'Home', path: '', children: (state.tree && state.tree.children) || [] };
    ul.appendChild(treeNode(rootNode, true));
    wrap.appendChild(ul);
  }
  function treeNode(node, isRoot) {
    const li = h('li', 'mp-tree-item');
    const row = h('div', 'mp-node-row');
    const has = node.children && node.children.length;
    const open = state.expanded.has(node.path);
    if (!isRoot) {
      if (has) {
        const tw = h('button', 'mp-twist' + (open ? ' is-open' : '')); tw.type = 'button'; tw.tabIndex = -1;
        tw.dataset.twist = node.path;
        tw.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + node.name);
        tw.setAttribute('aria-expanded', String(open));
        tw.innerHTML = ico('chevron');
        row.appendChild(tw);
      } else { row.appendChild(h('span', 'mp-twist-gap')); }
    }
    const b = h('button', 'mp-node' + (isRoot ? ' mp-node--root' : '')); b.type = 'button';
    b.dataset.path = node.path; b.dataset.name = node.name; b.dataset.dropPath = node.path;
    if (node.path === state.path) { b.classList.add('is-current'); b.setAttribute('aria-current', 'true'); }
    b.insertAdjacentHTML('afterbegin', ico(isRoot ? 'home' : 'folder'));
    b.appendChild(h('span', 'mp-node-label', node.name));
    if (!isRoot && has) {
      b.insertAdjacentHTML('beforeend', ico('chevron', 'mp-node-arrow'));
    }
    row.appendChild(b);
    li.appendChild(row);
    if (has && open) {
      const ul = h('ul', 'mp-tree mp-tree--nested');
      node.children.forEach(function (c) { ul.appendChild(treeNode(c, false)); });
      li.appendChild(ul);
    }
    return li;
  }

  function skeleton() {
    let s = '';
    for (let i = 0; i < 12; i++) {
      s += '<div class="mp-item mp-skeleton" aria-hidden="true"><div class="mp-thumb"></div><div class="mp-meta"><span class="mp-sk-line"></span></div></div>';
    }
    return s;
  }

  function stateBlock(icon, title, text, actions) {
    const d = h('div', 'mp-state');
    d.insertAdjacentHTML('afterbegin', '<div class="mp-state-icon">' + ico(icon) + '</div>');
    d.appendChild(h('h3', 'mp-state-title', title));
    if (text) { d.appendChild(h('p', 'mp-state-text', text)); }
    (actions || []).forEach(function (a) {
      const b = h('button', 'mp-btn' + (a.primary ? ' mp-btn--primary' : ' mp-btn--outline'), a.label);
      b.type = 'button'; b.dataset.mpAct = a.act; d.appendChild(b);
    });
    return d;
  }

  function renderContent() {
    if (!refs.content) { return; }
    closeMenu();
    const c = refs.content;
    refs.pane.classList.toggle('mp-view-list', state.view === 'list');
    refs.pane.classList.toggle('mp-view-grid', state.view === 'grid');
    c.setAttribute('aria-busy', String(state.loading));
    c.classList.toggle('is-state', false);
    c.classList.toggle('mp-multi', !!(state.opts && state.opts.multiple));
    state.index = new Map();

    if (state.loading && !state.folders.length && !state.files.length) {
      c.innerHTML = skeleton(); return;
    }
    if (state.error) {
      c.classList.add('is-state'); c.textContent = '';
      c.appendChild(stateBlock('alert', 'The library could not be loaded', state.error.message, [{ label: 'Try again', act: 'retry', primary: true }]));
      return;
    }
    const items = getVisible();
    c.textContent = '';
    if (!items.length) {
      c.classList.add('is-state');
      const canUp = state.opts && state.opts.allowUpload;
      if (state.query) {
        c.appendChild(stateBlock('search', 'No matches', 'Nothing in ' + (state.path ? '“' + state.path.split('/').pop() + '”' : 'Home') + ' matches “' + state.query + '”.', [{ label: 'Clear search', act: 'clear-search' }]));
      } else if (state.filter !== 'all' && (state.files.length || state.folders.length)) {
        c.appendChild(stateBlock('file', 'No ' + state.filter + ' files here', 'Change the filter to see everything in this folder.', [{ label: 'Show all types', act: 'filter-all' }]));
      } else {
        c.appendChild(stateBlock('upload', 'This folder is empty', canUp ? 'Drop files anywhere here, or click Add files.' : 'Nothing has been added to this folder yet.',
          canUp ? [{ label: 'Add files', act: 'upload', primary: true }] : []));
      }
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach(function (it) { state.index.set(it.path, it); frag.appendChild(renderItem(it)); });
    c.appendChild(frag);
    if (state.truncated) { c.appendChild(h('p', 'mp-note', 'Showing the first results. Refine your search to narrow them down.')); }
    const first = (state.focusPath && c.querySelector('[data-path="' + esc(state.focusPath) + '"]')) || c.querySelector('.mp-item');
    if (first) { first.tabIndex = 0; }
  }

  function renderItem(it) {
    const isFolder = it.kind === 'folder';
    const el = h('div', 'mp-item mp-item--' + it.kind);
    el.dataset.path = it.path; el.dataset.kind = it.kind; el.tabIndex = -1;
    if (isFolder) {
      el.dataset.dropPath = it.path;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-label', 'Folder ' + it.name);
    } else {
      const sel = state.selected.has(it.path), dis = isDisabled(it);
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', String(sel));
      if (sel) { el.classList.add('is-selected'); }
      if (dis) { el.classList.add('is-disabled'); el.setAttribute('aria-disabled', 'true'); }
      if (state.opts.allowManage && !dis) { el.draggable = true; }
    }

    if (!isFolder) {
      el.insertAdjacentHTML('beforeend', '<span class="mp-check">' + ico('check') + '</span>');
    }

    const th = h('div', 'mp-thumb mp-thumb--' + (isFolder ? 'folder' : it.type));
    if (!isFolder && it.type === 'image') {
      const img = h('img', 'mp-img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.draggable = false; img.src = it.url;
      img.addEventListener('error', function () { img.remove(); th.insertAdjacentHTML('afterbegin', ico('image', 'mp-glyph')); });
      th.appendChild(img);
    } else {
      th.insertAdjacentHTML('afterbegin', ico(kindIcon(it), 'mp-glyph'));
    }
    el.appendChild(th);

    const meta = h('div', 'mp-meta');
    const name = h('span', 'mp-name', it.name); name.title = it.name;
    meta.appendChild(name);
    let sub;
    if (state.query) { sub = 'in ' + (it.folder || 'Home'); }
    else if (isFolder) { sub = plural(it.items || 0, 'item'); }
    else { sub = formatSize(it.size); }
    meta.appendChild(h('span', 'mp-sub' + (state.query ? ' mp-sub--loc' : ''), sub));
    el.appendChild(meta);

    const cols = h('div', 'mp-cols');
    cols.appendChild(h('span', 'mp-col mp-col--type', typeLabel(it)));
    cols.appendChild(h('span', 'mp-col mp-col--size', isFolder ? plural(it.items || 0, 'item') : formatSize(it.size)));
    cols.appendChild(h('span', 'mp-col mp-col--date', it.modified ? dateFmt.format(new Date(it.modified * 1000)) : ''));
    el.appendChild(cols);

    const more = h('button', 'mp-more'); more.type = 'button'; more.tabIndex = -1;
    more.setAttribute('aria-label', 'Actions for ' + it.name); more.setAttribute('aria-haspopup', 'menu');
    more.innerHTML = ico('more');
    el.appendChild(more);
    return el;
  }

  function syncSelectionUI() {
    refs.content.querySelectorAll('.mp-item--file').forEach(function (el) {
      const sel = state.selected.has(el.dataset.path);
      el.classList.toggle('is-selected', sel);
      el.setAttribute('aria-selected', String(sel));
    });
    updateToolbar();
    renderFooter();
    renderPreview();
  }

  function renderFooter() {
    if (!refs.status) { return; }
    const n = state.selected.size;
    refs.confirm.disabled = n === 0;
    refs.confirm.textContent = n > 1 && state.opts.multiple ? 'Select ' + n + ' files' : state.opts.confirmLabel;
    if (n) {
      let total = 0; state.selected.forEach(function (f) { total += f.size || 0; });
      refs.status.textContent = n + ' selected · ' + formatSize(total);
    } else if (state.loading) {
      refs.status.textContent = 'Loading…';
    } else if (state.error) {
      refs.status.textContent = '';
    } else {
      refs.status.textContent = plural(state.folders.length + state.files.length, 'item');
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Preview panel                                                      */
  /* ------------------------------------------------------------------ */

  function previewItem() {
    const path = state.previewPath;
    if (!path) { return null; }
    return state.index.get(path) || state.selected.get(path) || null;
  }

  function renderPreview() {
    const p = refs.preview;
    if (!p) { return; }
    const it = previewItem();
    p.textContent = '';
    if (!it) {
      const head = h('div', 'mp-preview-head');
      head.appendChild(h('h3', '', 'Details'));
      const close = h('button', 'mp-btn mp-btn--icon');
      close.type = 'button'; close.dataset.mpAct = 'preview-close'; close.setAttribute('aria-label', 'Close details');
      close.innerHTML = ico('close');
      head.appendChild(close);
      p.appendChild(head);

      const empty = h('div', 'mp-preview-empty');
      empty.insertAdjacentHTML('afterbegin', ico('eye'));
      empty.appendChild(h('p', '', 'Select a file to inspect its preview and details.'));
      p.appendChild(empty);
      return;
    }
    const head = h('div', 'mp-preview-head');
    head.appendChild(h('h3', '', it.name));
    const close = h('button', 'mp-btn mp-btn--icon');
    close.type = 'button'; close.dataset.mpAct = 'preview-close'; close.setAttribute('aria-label', 'Close details');
    close.innerHTML = ico('close');
    head.appendChild(close);
    p.appendChild(head);

    const stage = h('div', 'mp-stage' + (it.type === 'image' ? ' mp-stage--image' : ''));
    if (it.kind === 'folder') {
      stage.insertAdjacentHTML('afterbegin', ico('folder', 'mp-glyph'));
    } else if (it.type === 'image') {
      const img = h('img', 'mp-media'); img.src = it.url; img.alt = it.name;
      stage.appendChild(img);
    } else if (it.type === 'video') {
      const v = h('video', 'mp-media'); v.src = it.url; v.controls = true; v.preload = 'metadata';
      stage.appendChild(v);
    } else if (it.type === 'audio') {
      const a = h('audio', 'mp-media mp-audio'); a.src = it.url; a.controls = true; a.preload = 'metadata';
      stage.appendChild(a);
    } else if (it.type === 'document' && it.ext === 'pdf') {
      const f = h('iframe', 'mp-frame'); f.src = it.url; f.title = it.name;
      stage.appendChild(f);
    } else if (it.type === 'document' && (it.ext === 'txt' || it.ext === 'csv')) {
      const pre = h('pre', 'mp-text', 'Loading…');
      stage.appendChild(pre);
      if (it.size <= TEXT_PREVIEW_MAX) {
        fetch(it.url, { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (t) {
          pre.textContent = t || '(empty file)';
        }).catch(function () { pre.textContent = 'Preview unavailable.'; });
      } else { pre.textContent = 'Text preview is disabled for files larger than 512 KB.'; }
    } else {
      stage.insertAdjacentHTML('afterbegin', ico(kindIcon(it), 'mp-glyph'));
    }
    p.appendChild(stage);

    p.appendChild(h('div', 'mp-preview-name', it.name));

    const dl = h('dl', 'mp-facts');
    const facts = [];
    if (it.kind === 'folder') {
      facts.push(['Type', 'Folder']);
      facts.push(['Items', String(it.items || 0)]);
    } else {
      facts.push(['Type', typeLabel(it)]);
      facts.push(['Size', formatSize(it.size)]);
      if (it.width && it.height) { facts.push(['Dimensions', it.width + ' × ' + it.height + ' px']); }
    }
    if (it.modified) { facts.push(['Modified', dateTimeFmt.format(new Date(it.modified * 1000))]); }
    facts.push(['Path', it.path || '/']);
    facts.forEach(function (f) {
      const row = h('div', 'mp-fact');
      row.appendChild(h('dt', '', f[0]));
      row.appendChild(h('dd', '', f[1]));
      dl.appendChild(row);
    });
    p.appendChild(dl);

    if (it.kind === 'file') {
      const row = h('div', 'mp-urlrow');
      const input = h('input', 'mp-input mp-input--url'); input.type = 'text'; input.readOnly = true; input.value = absUrl(it.url);
      input.setAttribute('aria-label', 'File URL');
      const copy = h('button', 'mp-btn mp-btn--outline', 'Copy');
      copy.type = 'button';
      copy.addEventListener('click', function () {
        input.select();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(input.value).then(function () { toast('URL copied', 'success'); });
        } else {
          try { document.execCommand('copy'); toast('URL copied', 'success'); } catch (e) { /* ignore */ }
        }
      });
      row.appendChild(input); row.appendChild(copy);
      p.appendChild(row);

      const actions = h('div', 'mp-preview-actions');
      const open = h('a', 'mp-btn mp-btn--outline'); open.href = it.url; open.target = '_blank'; open.rel = 'noopener';
      open.innerHTML = ico('external') + '<span>Open</span>';
      actions.appendChild(open);
      if (state.opts.allowManage) {
        const del = h('button', 'mp-btn mp-btn--outline mp-btn--danger'); del.type = 'button'; del.dataset.mpAct = 'delete'; del.dataset.path = it.path;
        del.innerHTML = ico('trash') + '<span>Delete</span>';
        actions.appendChild(del);
      }
      p.appendChild(actions);
    }
  }

  function openPreview(path) {
    if (path) { state.previewPath = path; }
    refs.dialog.classList.add('is-preview-open');
    renderPreview();
  }
  function closePreview() {
    refs.dialog.classList.remove('is-preview-open');
  }

  /* ------------------------------------------------------------------ */
  /*  Selection                                                          */
  /* ------------------------------------------------------------------ */

  function setRoving(el) {
    refs.content.querySelectorAll('.mp-item').forEach(function (i) { i.tabIndex = -1; });
    el.tabIndex = 0;
    el.focus({ preventScroll: true });
    state.focusPath = el.dataset.path;
  }

  function selectFile(item, mode) {
    if (!item || item.kind !== 'file' || isDisabled(item)) { return; }
    const multi = !!(state.opts && state.opts.multiple);
    if (!multi) {
      state.selected.clear();
      state.selected.set(item.path, item);
    } else if (mode === 'toggle') {
      if (state.selected.has(item.path)) { state.selected.delete(item.path); }
      else { state.selected.set(item.path, item); }
    } else if (mode === 'range' && state.anchor) {
      const list = selectableFiles();
      const a = list.findIndex(function (x) { return x.path === state.anchor; });
      const b = list.findIndex(function (x) { return x.path === item.path; });
      if (a > -1 && b > -1) {
        const from = Math.min(a, b), to = Math.max(a, b);
        state.selected.clear();
        for (let i = from; i <= to; i++) { state.selected.set(list[i].path, list[i]); }
      } else { state.selected.set(item.path, item); }
    } else {
      state.selected.clear();
      state.selected.set(item.path, item);
    }
    if (mode !== 'range') { state.anchor = item.path; }
    state.previewPath = item.path;
    syncSelectionUI();
  }

  function clearSelection() {
    state.selected.clear();
    state.anchor = null;
    state.previewPath = null;
    syncSelectionUI();
  }

  /* ------------------------------------------------------------------ */
  /*  Menu                                                               */
  /* ------------------------------------------------------------------ */

  function closeMenu() {
    if (!state.menu) { return; }
    const r = state.menu.row;
    if (r) { r.classList.remove('has-menu'); }
    if (state.menu.el && state.menu.el.parentNode) { state.menu.el.parentNode.removeChild(state.menu.el); }
    state.menu = null;
  }

  function openMenu(row, item) {
    closeMenu();
    const menu = h('div', 'mp-menu');
    menu.setAttribute('role', 'menu');
    const add = function (label, iconName, act, danger) {
      const b = h('button', 'mp-menu-item' + (danger ? ' is-danger' : ''));
      b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.dataset.mpAct = act; b.dataset.path = item.path || '';
      if (item.kind === 'folder') { b.dataset.folder = '1'; }
      b.innerHTML = ico(iconName) + '<span>' + label + '</span>';
      menu.appendChild(b);
    };
    if (item.kind === 'folder') {
      add('Open', 'folder', 'go');
      if (state.opts.allowManage && !item.isRoot) {
        add('Rename', 'edit', 'rename');
        add('Delete', 'trash', 'delete', true);
      }
    } else {
      add('Preview', 'eye', 'preview');
      add('Copy URL', 'copy', 'copy-url');
      add('Open in new tab', 'external', 'open-url');
      if (state.opts.allowManage) {
        menu.appendChild(h('div', 'mp-menu-sep'));
        add('Rename', 'edit', 'rename');
        add('Duplicate', 'copy', 'duplicate');
        add('Move to…', 'move', 'move');
        add('Delete', 'trash', 'delete', true);
      }
    }
    row.appendChild(menu);
    row.classList.add('has-menu');
    state.menu = { el: menu, row: row, item: item };
    const rect = menu.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - 8) { menu.classList.add('mp-menu--up'); }
    if (rect.right > window.innerWidth - 8) { menu.classList.add('mp-menu--end'); }
    const first = menu.querySelector('.mp-menu-item');
    if (first) { first.focus(); }
  }

  function menuKey(e) {
    if (!state.menu) { return; }
    const items = Array.from(state.menu.el.querySelectorAll('.mp-menu-item'));
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(idx + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(idx - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Tab') { closeMenu(); }
  }

  /* ------------------------------------------------------------------ */
  /*  Row & toolbar actions                                              */
  /* ------------------------------------------------------------------ */

  function getItem(row) {
    const path = row.dataset.path;
    return state.index.get(path) || (row.querySelector('.mp-node') ? treeItem(row.querySelector('.mp-node')) : null);
  }

  async function actionFor(act, item) {
    if (!item) { return; }
    if (act === 'go') { closeMenu(); navigate(item.path); return; }
    if (act === 'preview') { closeMenu(); openPreview(item.path); return; }
    if (act === 'copy-url') {
      closeMenu();
      const url = absUrl(item.url);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { toast('URL copied', 'success'); });
      } else { toast('Could not copy URL', 'error'); }
      return;
    }
    if (act === 'open-url') { closeMenu(); window.open(item.url, '_blank', 'noopener'); return; }
    if (act === 'rename') { closeMenu(); await renameItem(item); return; }
    if (act === 'duplicate') { closeMenu(); await duplicateItem(item); return; }
    if (act === 'move') { closeMenu(); await moveItems([item]); return; }
    if (act === 'delete') { closeMenu(); await deleteItems([item]); return; }
  }

  async function renameItem(item) {
    const isFolder = item.kind === 'folder';
    const base = isFolder ? item.name : item.name.replace(/\.[^.]+$/, '');
    const name = await prompt({
      title: (isFolder ? 'Rename folder' : 'Rename file'),
      message: 'Enter a new name' + (isFolder ? '.' : ' (extension stays the same).'),
      value: base
    });
    if (!name || name === base) { return; }
    try {
      if (isFolder) { await request('rename_folder', { method: 'PATCH', body: { path: item.path, name: name } }); }
      else { await request('rename_file', { method: 'PATCH', body: { path: item.path, name: name } }); }
      toast('Renamed', 'success');
      state.selected.delete(item.path);
      await refresh();
    } catch (e) { toast(e.message || 'Rename failed', 'error'); }
  }

  async function duplicateItem(item) {
    try {
      const res = await fetch(item.url, { credentials: 'same-origin' });
      if (!res.ok) { throw new Error('Could not fetch the original file.'); }
      const blob = await res.blob();
      const ext = item.ext ? '.' + item.ext : '';
      const base = item.name.replace(/\.[^.]+$/, '');
      const file = new File([blob], base + ' (copy)' + ext, { type: blob.type });
      const fd = new FormData();
      fd.append('folder', state.path);
      fd.append('files[]', file);
      await ensureInit();
      const r = await fetch(API_URL + '?action=upload', {
        method: 'POST',
        headers: { 'X-CSRF-Token': state.csrf || '', 'Accept': 'application/json' },
        body: fd, credentials: 'same-origin'
      });
      const json = await r.json().catch(function () { return null; });
      if (!r.ok || !json || !json.ok) { throw new Error((json && json.error && json.error.message) || 'Duplicate failed'); }
      toast('Duplicated', 'success');
      await refresh();
    } catch (e) { toast(e.message || 'Duplicate failed', 'error'); }
  }

  async function moveItems(items) {
    if (!items.length) { return; }
    const dest = await prompt({
      title: 'Move ' + plural(items.length, 'file'),
      message: 'Enter a destination folder path (e.g. archive/2026). Leave empty for Home.',
      value: state.path,
      confirm: 'Move'
    });
    if (dest === null) { return; }
    try {
      await request('move', { method: 'PATCH', body: { paths: items.map(function (i) { return i.path; }), destination: dest } });
      toast('Moved', 'success');
      items.forEach(function (i) { state.selected.delete(i.path); });
      await refresh();
    } catch (e) { toast(e.message || 'Move failed', 'error'); }
  }

  async function deleteItems(items) {
    if (!items.length) { return; }
    const isFolder = items[0].kind === 'folder';
    const ok = await ask({
      title: isFolder ? 'Delete folder?' : 'Delete ' + plural(items.length, 'file') + '?',
      message: isFolder ? 'This will permanently delete the folder and everything inside it.' : 'This action cannot be undone.',
      confirm: 'Delete', danger: true
    });
    if (!ok) { return; }
    try {
      if (isFolder) {
        await request('delete_folder', { method: 'DELETE', body: { path: items[0].path, recursive: true } });
      } else {
        await request('delete_file', { method: 'DELETE', body: { paths: items.map(function (i) { return i.path; }) } });
        items.forEach(function (i) { state.selected.delete(i.path); });
      }
      toast('Deleted', 'success');
      if (state.previewPath && items.some(function (i) { return i.path === state.previewPath; })) { closePreview(); }
      await refresh();
    } catch (e) { toast(e.message || 'Delete failed', 'error'); }
  }

  /* ------------------------------------------------------------------ */
  /*  Uploads                                                            */
  /* ------------------------------------------------------------------ */

  function renderUploads() {
    const wrap = refs.uploads, list = refs.uploadlist;
    if (!wrap || !list) { return; }
    const running = state.uploads.filter(function (u) { return u.status === 'queued' || u.status === 'uploading'; });
    const done = state.uploads.filter(function (u) { return u.status !== 'queued' && u.status !== 'uploading'; });
    wrap.hidden = state.uploads.length === 0;
    refs.uploadtitle.textContent = running.length ? 'Uploading ' + (state.uploads.length - done.length) + ' of ' + state.uploads.length : 'Uploads';
    list.textContent = '';
    state.uploads.forEach(function (u) {
      const li = h('li', 'mp-up-row mp-up--' + u.status);
      li.dataset.id = String(u.id);
      const name = h('span', 'mp-up-name', u.name); name.title = u.name;
      const status = h('span', 'mp-up-status');
      if (u.status === 'queued') { status.textContent = 'Queued'; }
      else if (u.status === 'uploading') { status.textContent = Math.round(u.progress) + '%'; }
      else if (u.status === 'done') { status.textContent = 'Done'; }
      else if (u.status === 'canceled') { status.textContent = 'Canceled'; }
      else { status.textContent = u.error || 'Failed'; }
      const prog = h('progress', 'mp-progress'); prog.max = 100; prog.value = u.progress || 0;
      li.appendChild(name);
      li.appendChild(prog);
      li.appendChild(status);
      if (u.status === 'queued' || u.status === 'uploading') {
        const x = h('button', 'mp-btn mp-btn--icon mp-btn--ghost'); x.type = 'button'; x.dataset.mpAct = 'upload-cancel'; x.dataset.id = String(u.id);
        x.setAttribute('aria-label', 'Cancel upload'); x.innerHTML = ico('close');
        li.appendChild(x);
      }
      list.appendChild(li);
    });
  }

  function enqueue(files, folder) {
    if (!state.opts.allowUpload) { return; }
    const max = (state.server && state.server.maxUploads) || 20;
    const limit = (state.server && state.server.maxFileSize) || 0;
    const types = (state.server && state.server.types) || {};
    files.slice(0, max).forEach(function (file) {
      const id = ++state.uploadSeq;
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const entry = { id: id, file: file, name: file.name, progress: 0, status: 'queued', folder: folder, error: '', xhr: null };
      if (limit && file.size > limit) { entry.status = 'error'; entry.error = 'Too large'; }
      else if (Object.keys(types).length && !types[ext]) { entry.status = 'error'; entry.error = 'Type not allowed'; }
      state.uploads.push(entry);
    });
    renderUploads();
    pumpUploads();
  }

  function pumpUploads() {
    while (state.uploadRunning < MAX_PARALLEL_UPLOADS) {
      const next = state.uploads.find(function (u) { return u.status === 'queued'; });
      if (!next) { break; }
      startUpload(next);
    }
  }

  function startUpload(u) {
    u.status = 'uploading';
    state.uploadRunning++;
    renderUploads();
    const xhr = new XMLHttpRequest();
    u.xhr = xhr;
    xhr.open('POST', API_URL + '?action=upload', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-CSRF-Token', state.csrf || '');
    xhr.upload.onprogress = function (e) {
      if (!e.lengthComputable) { return; }
      u.progress = (e.loaded / e.total) * 100;
      const row = refs.uploadlist && refs.uploadlist.querySelector('[data-id="' + u.id + '"]');
      if (row) {
        const p = row.querySelector('.mp-progress'); if (p) { p.value = u.progress; }
        const s = row.querySelector('.mp-up-status'); if (s) { s.textContent = Math.round(u.progress) + '%'; }
      }
    };
    xhr.onload = function () {
      state.uploadRunning--;
      u.xhr = null;
      if (xhr.status >= 200 && xhr.status < 300) {
        let json = null; try { json = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
        if (json && json.ok) {
          u.status = 'done'; u.progress = 100;
          (json.data.uploaded || []).forEach(function (f) {
            emit('upload', { file: f });
            if (f.folder === state.path && !state.files.some(function (x) { return x.path === f.path; })) {
              state.files.push(Object.assign({}, f, { kind: 'file' }));
            }
          });
        } else { u.status = 'error'; u.error = (json && json.error && json.error.message) || 'Upload failed'; }
      } else {
        let json = null; try { json = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
        u.status = 'error'; u.error = (json && json.error && json.error.message) || ('Upload failed (' + xhr.status + ')');
      }
      renderUploads();
      if (u.status === 'done') {
        renderContent(); renderFooter();
        loadTree();
      } else if (u.status === 'error') {
        toast(u.name + ': ' + u.error, 'error');
      }
      pumpUploads();
    };
    xhr.onerror = function () {
      state.uploadRunning--;
      u.xhr = null; u.status = 'error'; u.error = 'Network error';
      renderUploads(); toast(u.name + ': network error', 'error'); pumpUploads();
    };
    xhr.onabort = function () {
      state.uploadRunning--;
      u.xhr = null; u.status = 'canceled';
      renderUploads(); pumpUploads();
    };
    const fd = new FormData();
    fd.append('folder', u.folder || '');
    fd.append('files[]', u.file, u.file.name);
    xhr.send(fd);
  }

  function cancelUpload(id) {
    const u = state.uploads.find(function (x) { return x.id === id; });
    if (!u) { return; }
    if (u.xhr) { u.xhr.abort(); } else { u.status = 'canceled'; renderUploads(); }
  }
  function cancelAllUploads() {
    state.uploads.forEach(function (u) { if (u.xhr) { u.xhr.abort(); } });
  }
  function clearFinishedUploads() {
    state.uploads = state.uploads.filter(function (u) { return u.status === 'queued' || u.status === 'uploading'; });
    renderUploads();
  }

  /* ------------------------------------------------------------------ */
  /*  Drag & drop                                                        */
  /* ------------------------------------------------------------------ */

  function clearDrag() {
    state.dragPaths = null;
    refs.pane.classList.remove('is-dragover');
    root.querySelectorAll('.is-drop-target').forEach(function (n) { n.classList.remove('is-drop-target'); });
  }

  function onDragStart(e) {
    const item = e.target.closest && e.target.closest('.mp-item[data-kind="file"]');
    if (!item || !state.opts.allowManage) { return; }
    const p = item.dataset.path;
    state.dragPaths = state.selected.has(p) ? Array.from(state.selected.keys()) : [p];
    item.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', p);
  }

  function onDragOver(e) {
    if (!state.opts) { return; }
    const hasFiles = e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') > -1;
    const movable = state.dragPaths && state.dragPaths.length > 0;
    const target = e.target.closest && e.target.closest('.mp-item[data-drop-path], .mp-node[data-drop-path], .mp-crumb[data-drop-path], .mp-sidebar-drop[data-drop-path]');
    if (target) {
      e.preventDefault();
      e.dataTransfer.dropEffect = movable ? 'move' : 'copy';
      root.querySelectorAll('.is-drop-target').forEach(function (n) { if (n !== target) { n.classList.remove('is-drop-target'); } });
      target.classList.add('is-drop-target');
      return;
    }
    if (hasFiles && state.opts.allowUpload) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      refs.pane.classList.add('is-dragover');
    }
  }

  function onDrop(e) {
    const files = e.dataTransfer && e.dataTransfer.files;
    const target = e.target.closest && e.target.closest('.mp-item[data-drop-path], .mp-node[data-drop-path], .mp-crumb[data-drop-path], .mp-sidebar-drop[data-drop-path]');
    const dest = target ? target.dataset.dropPath : null;
    if (files && files.length && state.opts.allowUpload) {
      e.preventDefault();
      enqueue(Array.from(files), dest !== null ? dest : state.path);
      clearDrag();
      return;
    }
    if (state.dragPaths && state.dragPaths.length) {
      e.preventDefault();
      if (dest !== null && dest !== state.path) { moveDragged(dest); }
      clearDrag();
    }
  }

  function moveDragged(dest) {
    const paths = state.dragPaths;
    request('move', { method: 'PATCH', body: { paths: paths, destination: dest } }).then(function (res) {
      toast('Moved ' + plural(paths.length, 'file'), 'success');
      (res.moved || []).forEach(function (m) { state.selected.delete(m.from); });
      refresh();
    }).catch(function (e) { toast(e.message || 'Move failed', 'error'); });
  }

  /* ------------------------------------------------------------------ */
  /*  Prompt / confirm                                                   */
  /* ------------------------------------------------------------------ */

  function ask(opt) {
    return new Promise(function (resolve) {
      if (!refs.layer) { resolve(false); return; }
      refs.layer.hidden = false;
      const wrap = h('div', 'mp-prompt-wrap');
      const box = h('div', 'mp-prompt');
      box.setAttribute('role', 'alertdialog'); box.setAttribute('aria-modal', 'true');
      box.appendChild(h('h3', 'mp-prompt-title', opt.title || 'Are you sure?'));
      if (opt.message) { box.appendChild(h('p', 'mp-prompt-text', opt.message)); }
      const actions = h('div', 'mp-prompt-actions');
      const cancel = h('button', 'mp-btn mp-btn--outline', opt.cancel || 'Cancel'); cancel.type = 'button';
      const okBtn = h('button', 'mp-btn ' + (opt.danger ? 'mp-btn--danger-solid' : 'mp-btn--primary'), opt.confirm || 'OK'); okBtn.type = 'button';
      actions.appendChild(cancel); actions.appendChild(okBtn);
      box.appendChild(actions);
      wrap.appendChild(box);
      refs.layer.textContent = '';
      refs.layer.appendChild(wrap);

      const finish = function (val) {
        refs.layer.hidden = true; refs.layer.textContent = '';
        state.prompt = null;
        document.removeEventListener('keydown', escHandler, true);
        resolve(val);
      };
      const escHandler = function (e) { if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
      document.addEventListener('keydown', escHandler, true);
      state.prompt = { cancel: function () { finish(false); } };
      cancel.addEventListener('click', function () { finish(false); });
      okBtn.addEventListener('click', function () { finish(true); });
      okBtn.focus();
    });
  }

  function prompt(opt) {
    return new Promise(function (resolve) {
      if (!refs.layer) { resolve(null); return; }
      refs.layer.hidden = false;
      const wrap = h('div', 'mp-prompt-wrap');
      const box = h('div', 'mp-prompt');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      box.appendChild(h('h3', 'mp-prompt-title', opt.title || 'Enter a value'));
      if (opt.message) { box.appendChild(h('p', 'mp-prompt-text', opt.message)); }
      const label = h('label', 'mp-label', opt.label || 'Name');
      const input = h('input', 'mp-input'); input.type = 'text'; input.value = opt.value || ''; input.autocomplete = 'off';
      label.appendChild(input);
      box.appendChild(label);
      if (opt.hint) { box.appendChild(h('p', 'mp-hint', opt.hint)); }
      const actions = h('div', 'mp-prompt-actions');
      const cancel = h('button', 'mp-btn mp-btn--outline', opt.cancel || 'Cancel'); cancel.type = 'button';
      const okBtn = h('button', 'mp-btn mp-btn--primary', opt.confirm || 'OK'); okBtn.type = 'button';
      actions.appendChild(cancel); actions.appendChild(okBtn);
      box.appendChild(actions);
      wrap.appendChild(box);
      refs.layer.textContent = '';
      refs.layer.appendChild(wrap);

      const finish = function (val) {
        refs.layer.hidden = true; refs.layer.textContent = '';
        state.prompt = null;
        document.removeEventListener('keydown', escHandler, true);
        resolve(val);
      };
      const escHandler = function (e) { if (e.key === 'Escape') { e.preventDefault(); finish(null); } };
      document.addEventListener('keydown', escHandler, true);
      state.prompt = { cancel: function () { finish(null); } };
      cancel.addEventListener('click', function () { finish(null); });
      okBtn.addEventListener('click', function () { finish(input.value.trim()); });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finish(input.value.trim()); } });
      input.focus(); input.select();
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Toasts                                                             */
  /* ------------------------------------------------------------------ */

  function toast(message, kind) {
    if (!refs.toasts) { return; }
    const t = h('div', 'mp-toast' + (kind ? ' mp-toast--' + kind : ''));
    t.insertAdjacentHTML('afterbegin', ico(kind === 'error' ? 'alert' : (kind === 'success' ? 'check' : 'eye')));
    t.appendChild(h('span', '', message));
    refs.toasts.appendChild(t);
    setTimeout(function () { t.classList.add('is-leaving'); }, 3200);
    setTimeout(function () { if (t.parentNode) { t.parentNode.removeChild(t); } }, 3500);
  }

  /* ------------------------------------------------------------------ */
  /*  Event handling                                                     */
  /* ------------------------------------------------------------------ */

  function onRootClick(e) {
    const actEl = e.target.closest && e.target.closest('[data-mp-act]');
    const row = e.target.closest && e.target.closest('.mp-node-row');
    if (row && actEl) {
      const menu = row.querySelector('.mp-menu');
      if (menu && menu.contains(e.target)) {
        const item = state.menu ? state.menu.item : null;
        actionFor(actEl.dataset.mpAct, item || getItem(row));
        return;
      }
    }
    if (!actEl) { return; }
    const act = actEl.dataset.mpAct;
    if (act === 'cancel') { requestClose(); return; }
    if (act === 'confirm') { confirmSelection(); return; }
    if (act === 'sidebar') {
      const open = refs.dialog.classList.toggle('is-sidebar-open');
      actEl.setAttribute('aria-expanded', String(open));
      return;
    }
    if (act === 'nav-back') {
      if (state.histIndex > 0) { state.histIndex--; state.path = state.history[state.histIndex]; load(); updateNavButtons(); }
      return;
    }
    if (act === 'nav-fwd') {
      if (state.histIndex < state.history.length - 1) { state.histIndex++; state.path = state.history[state.histIndex]; load(); updateNavButtons(); }
      return;
    }
    if (act === 'nav-up') {
      if (state.path) {
        const parts = state.path.split('/');
        parts.pop();
        navigate(parts.join('/'));
      }
      return;
    }
    if (act === 'view-grid') { state.view = 'grid'; savePrefs(); updateToolbar(); renderContent(); return; }
    if (act === 'view-list') { state.view = 'list'; savePrefs(); updateToolbar(); renderContent(); return; }
    if (act === 'sort-dir') { state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc'; savePrefs(); updateToolbar(); renderContent(); return; }
    if (act === 'sortby') { state.sortKey = actEl.dataset.key; savePrefs(); updateToolbar(); renderContent(); return; }
    if (act === 'new-folder') { createFolder(); return; }
    if (act === 'upload') { refs.file.click(); return; }
    if (act === 'retry') { load(); return; }
    if (act === 'clear-search') { clearSearch(); return; }
    if (act === 'filter-all') { state.filter = 'all'; refs.filter.value = 'all'; renderContent(); renderFooter(); return; }
    if (act === 'sel-preview') {
      const open = refs.dialog.classList.toggle('is-preview-open');
      if (open) { renderPreview(); }
      return;
    }
    if (act === 'sel-rename') {
      const sel = Array.from(state.selected.values());
      if (sel.length === 1) { renameItem(sel[0]); }
      return;
    }
    if (act === 'sel-copy') {
      const sel = Array.from(state.selected.values());
      if (sel.length === 1) { actionFor('copy-url', sel[0]); }
      return;
    }
    if (act === 'sel-move') {
      const sel = Array.from(state.selected.values());
      if (sel.length) { moveItems(sel); }
      return;
    }
    if (act === 'sel-delete') {
      const sel = Array.from(state.selected.values());
      if (sel.length) { deleteItems(sel); }
      return;
    }
    if (act === 'preview-close') { closePreview(); return; }
    if (act === 'uploads-clear') { clearFinishedUploads(); return; }
    if (act === 'upload-cancel') { cancelUpload(Number(actEl.dataset.id)); return; }
    if (act === 'go') { navigate(actEl.dataset.path); return; }
    if (act === 'preview' || act === 'copy-url' || act === 'open-url' || act === 'rename' || act === 'duplicate' || act === 'move' || act === 'delete') {
      const item = state.index.get(actEl.dataset.path) || state.selected.get(actEl.dataset.path);
      actionFor(act, item);
      return;
    }
  }

  function onContentClick(e) {
    const more = e.target.closest && e.target.closest('.mp-more');
    const check = e.target.closest && e.target.closest('.mp-check');
    const row = e.target.closest && e.target.closest('.mp-item');
    if (!row) { clearSelection(); return; }
    const item = state.index.get(row.dataset.path);
    if (!item) { return; }
    if (more) {
      e.stopPropagation();
      if (state.menu && state.menu.row === row) { closeMenu(); } else { openMenu(row, item); }
      return;
    }
    if (item.kind === 'folder') { return; }
    if (isDisabled(item)) { toast('This file type is not allowed here.', 'error'); return; }
    const mode = check ? 'toggle' : (e.shiftKey ? 'range' : (e.ctrlKey || e.metaKey ? 'toggle' : 'set'));
    selectFile(item, mode);
  }

  function onContentDblClick(e) {
    const row = e.target.closest && e.target.closest('.mp-item');
    if (!row) { return; }
    const item = state.index.get(row.dataset.path);
    if (!item) { return; }
    if (item.kind === 'folder') { navigate(item.path); }
    else if (!isDisabled(item)) { selectFile(item, 'set'); confirmSelection(); }
  }

  function onContentContext(e) {
    const row = e.target.closest && e.target.closest('.mp-item');
    if (!row) { return; }
    e.preventDefault();
    const item = state.index.get(row.dataset.path);
    if (!item) { return; }
    if (item.kind === 'file' && !isDisabled(item) && !state.selected.has(item.path)) { selectFile(item, 'set'); }
    openMenu(row, item);
  }

  function onContentKey(e) {
    if (state.menu) { return; }
    const row = e.target.closest && e.target.closest('.mp-item');
    const items = Array.from(refs.content.querySelectorAll('.mp-item'));
    if (!items.length) { return; }
    const idx = row ? items.indexOf(row) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      setRoving(items[Math.min(items.length - 1, idx + 1)]);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setRoving(items[Math.max(0, idx - 1)]);
    } else if (e.key === ' ' || e.key === 'Enter') {
      if (!row) { return; }
      e.preventDefault();
      const item = state.index.get(row.dataset.path);
      if (!item) { return; }
      if (item.kind === 'folder') {
        if (e.key === 'Enter') { navigate(item.path); }
      } else if (!isDisabled(item)) {
        if (e.key === ' ') { selectFile(item, (e.ctrlKey || e.metaKey) ? 'toggle' : 'set'); }
        else { selectFile(item, 'set'); confirmSelection(); }
      }
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey) && state.opts.multiple) {
      e.preventDefault();
      selectableFiles().forEach(function (i) { state.selected.set(i.path, i); });
      syncSelectionUI();
    } else if (e.key === 'Delete' && state.opts.allowManage) {
      const sel = Array.from(state.selected.values());
      if (sel.length) { e.preventDefault(); deleteItems(sel); }
    } else if (e.key === 'Escape') {
      if (state.selected.size) { e.preventDefault(); clearSelection(); }
    }
  }

  function onTreeClick(e) {
    const tw = e.target.closest && e.target.closest('.mp-twist');
    if (tw) {
      const p = tw.dataset.twist;
      if (state.expanded.has(p)) { state.expanded.delete(p); } else { state.expanded.add(p); }
      renderTree();
      return;
    }
    const n = e.target.closest && e.target.closest('.mp-node');
    if (!n) { return; }
    const item = treeItem(n);
    if (item.path !== state.path) { navigate(item.path); }
    else {
      if (state.expanded.has(item.path)) { state.expanded.delete(item.path); } else { state.expanded.add(item.path); }
      renderTree();
    }
    refs.dialog.classList.remove('is-sidebar-open');
    root.querySelector('[data-mp-act="sidebar"]').setAttribute('aria-expanded', 'false');
  }

  function onTreeContext(e) {
    const n = e.target.closest && e.target.closest('.mp-node');
    if (!n) { return; }
    e.preventDefault();
    const item = treeItem(n);
    if (item.path !== state.path) { navigate(item.path); }
    openMenu(n.parentNode, item);
  }

  function onDocKey(e) {
    if (!state.open) { return; }
    if (e.key === 'Escape') {
      if (state.prompt) { return; }
      if (state.menu) { e.preventDefault(); closeMenu(); return; }
      if (refs.dialog.classList.contains('is-preview-open')) { closePreview(); return; }
      if (refs.dialog.classList.contains('is-sidebar-open')) {
        refs.dialog.classList.remove('is-sidebar-open');
        root.querySelector('[data-mp-act="sidebar"]').setAttribute('aria-expanded', 'false');
        return;
      }
      e.preventDefault();
      requestClose();
      return;
    }
    if (e.key === 'Tab') {
      const dlg = refs.dialog;
      const focusables = dlg.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusables.length) { return; }
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Folder creation                                                    */
  /* ------------------------------------------------------------------ */

  async function createFolder() {
    const name = await prompt({ title: 'New folder', message: 'Enter a name for the new folder.', label: 'Folder name', value: '', confirm: 'Create' });
    if (!name) { return; }
    try {
      const res = await request('create_folder', { method: 'POST', body: { path: state.path, name: name } });
      toast('Folder created', 'success');
      const f = res.item;
      if (f && f.folder === state.path && !state.folders.some(function (x) { return x.path === f.path; })) {
        state.folders.push(Object.assign({}, f, { kind: 'folder' }));
        state.folders.sort(function (a, b) { return collator.compare(a.name, b.name); });
      }
      renderContent(); renderFooter(); loadTree();
    } catch (e) { toast(e.message || 'Could not create folder', 'error'); }
  }

  /* ------------------------------------------------------------------ */
  /*  Declarative triggers                                               */
  /* ------------------------------------------------------------------ */

  function parseBool(v) { return !(v === false || v === 'false' || v === '0' || v === 0); }

  document.addEventListener('click', function (e) {
    const btn = e.target.closest && e.target.closest('[data-media-picker]');
    if (!btn) { return; }
    e.preventDefault();
    const accept = btn.getAttribute('data-mp-accept');
    const folder = btn.getAttribute('data-mp-folder') || '';
    const multiple = parseBool(btn.getAttribute('data-mp-multiple'));
    const allowUpload = btn.hasAttribute('data-mp-allow-upload') ? parseBool(btn.getAttribute('data-mp-allow-upload')) : true;
    const allowManage = btn.hasAttribute('data-mp-allow-manage') ? parseBool(btn.getAttribute('data-mp-allow-manage')) : true;
    const target = btn.getAttribute('data-mp-target');
    const preview = btn.getAttribute('data-mp-preview');
    const title = btn.getAttribute('data-mp-title') || undefined;
    const confirmLabel = btn.getAttribute('data-mp-confirm-label') || undefined;

    MediaPicker.open({
      multiple: multiple, accept: accept ? accept.split(',') : null, folder: folder,
      title: title, confirmLabel: confirmLabel, allowUpload: allowUpload, allowManage: allowManage
    }).then(function (files) {
      if (!files || !files.length) { return; }
      const file = files[0];
      const inputEl = target ? document.querySelector(target) : null;
      if (inputEl) { inputEl.value = file.url; }
      const imgEl = preview ? document.querySelector(preview) : null;
      if (imgEl) {
        if ((file.type || '').indexOf('image') === 0) { imgEl.src = file.url; imgEl.hidden = false; }
        else { imgEl.hidden = true; imgEl.removeAttribute('src'); }
      }
      document.dispatchEvent(new CustomEvent('mediapicker:select', { detail: { files: files, trigger: btn } }));
    });
  });

  /* ------------------------------------------------------------------ */
  /*  Public API                                                         */
  /* ------------------------------------------------------------------ */

  const MediaPicker = {
    __mp: true,
    version: VERSION,
    apiUrl: API_URL,
    open: open,
    close: function () { if (state.open) { finish(null); } },
    destroy: destroy,
    on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); return MediaPicker; },
    off: function (name, fn) {
      const l = listeners[name]; if (!l) { return MediaPicker; }
      const i = l.indexOf(fn); if (i > -1) { l.splice(i, 1); }
      return MediaPicker;
    }
  };
  window.MediaPicker = MediaPicker;
})(window, document);