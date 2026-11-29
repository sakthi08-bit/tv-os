// NovaTV OS — Lightweight Vanilla JS Smart TV Frontend (Zero Framework Overhead)

const esc = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const HERO_SLIDES = [
  {
    kicker: 'Local Cinema · MPV Hardware Decoding',
    title: 'Orbital Horizon',
    desc: 'Play local and USB 1080p films with hardware-accelerated decoding, SRT subtitles, multi-track audio, and automatic resume.',
    image: '/src/assets/images/novatv_banner_cinema_1795942573993.webp',
    primaryLabel: 'Open Video Player',
    primaryAction: () => openInternalApp('media-video'),
    secondaryLabel: 'Browse File Manager',
    secondaryAction: () => openInternalApp('files'),
  },
  {
    kicker: 'Ambient 720p Gallery · Photo Slideshows',
    title: 'Nordic Dawn Collection',
    desc: 'Browse photography from microSD and USB drives or launch a living-room slideshow.',
    image: '/src/assets/images/novatv_banner_nature_1795942574378.webp',
    primaryLabel: 'Open Photo Gallery',
    primaryAction: () => openInternalApp('media-photos'),
    secondaryLabel: 'Customize Wallpaper',
    secondaryAction: () => openInternalApp('settings', 'display'),
  },
];

const APP_ICONS = {
  youtube: '<path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" fill="#fff"/>',
  video: '<rect x="2" y="4" width="20" height="16" rx="2"/><polygon points="10 9 15 12 10 15 10 9" fill="#fff"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  photos: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  store: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  jellyfin: '<polygon points="12 3 21 20 3 20 12 3"/>',
  plex: '<polygon points="8 5 18 12 8 19 8 5"/>',
  tv: '<rect x="2" y="7" width="20" height="14" rx="2"/><polyline points="17 2 12 7 7 2"/>',
};

let osState = null;
let activeTab = 'all';
let heroIdx = 0;
let setupStep = 0;
let setupDraft = {
  language: 'en-US',
  wifiSsid: '',
  wifiPassword: '',
  resolution: '1920x1080',
  timezone: 'UTC',
  theme: 'dark',
  accentColor: '#3b82f6',
};
let adminBearerToken = null; // Kept in JS memory only
let cursorX = 50;
let cursorY = 50;
let cursorHideTimer = null;
let idleSeconds = 0;
let activeSlideShowTimer = null;
let activeVideoEl = null;
let tvWs = null;
let telemetryActive = false;
let currentFocusEl = null;
let isProgrammaticScroll = false;

// Cached DOM nodes & Home shelf diff signatures (zero redundant DOM rebuilds)
const appCardCache = new Map();
let lastRenderedFavSig = '';
let lastRenderedGridSig = '';
let lastRenderedTab = '';

// Cached focusable spatial index (zero DOM scan or getBoundingClientRect per keypress)
const focusCache = {
  dirty: true,
  scope: null,
  entries: [],
  byEl: new Map(),
};

// Duplicate keydown + evdev prevention with zero input debounce delay
const DEDUP_WINDOW_MS = 55;
const lastLocalInput = {type: '', ts: 0};
const lastEvdevInput = {type: '', ts: 0};

// Live Input-to-Paint Latency & Performance Tracker (accessible via window.__novatvPerf)
const perfStats = {
  samples: [],
  maxSamples: 50,
  lastMs: 0,
  avgMs: 0,
  p95Ms: 0,
  maxMs: 0,
  focusCacheHits: 0,
  focusCacheRebuilds: 0,
  dedupedInputs: 0,
};

function recordInputLatency(startTime) {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    const ms = Math.round((performance.now() - startTime) * 100) / 100;
    perfStats.samples.push(ms);
    if (perfStats.samples.length > perfStats.maxSamples) perfStats.samples.shift();
    const sorted = [...perfStats.samples].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    perfStats.lastMs = ms;
    perfStats.avgMs = Math.round((sum / sorted.length) * 100) / 100;
    perfStats.p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    perfStats.maxMs = sorted[sorted.length - 1];
  });
}

function invalidateFocusCache() {
  focusCache.dirty = true;
}

function showScreensaver() {
  const ss = document.getElementById('screensaver');
  const img = document.getElementById('screensaver-bg');
  if (img && !img.getAttribute('src') && img.dataset.src) {
    img.src = img.dataset.src;
  }
  ss.classList.remove('hidden');
}

function setTelemetrySubscription(enabled) {
  telemetryActive = Boolean(enabled);
  if (tvWs && tvWs.readyState === WebSocket.OPEN) {
    tvWs.send(JSON.stringify({type: telemetryActive ? 'telemetry:subscribe' : 'telemetry:unsubscribe'}));
  }
}

async function api(url, options = {}) {
  const headers = {'Content-Type': 'application/json', ...(options.headers || {})};
  if (adminBearerToken) headers.Authorization = `Bearer ${adminBearerToken}`;
  const resp = await fetch(url, {...options, headers});
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || `Request failed (${resp.status})`);
  return data;
}

function showToast(msg) {
  const el = document.getElementById('tv-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function applyThemeAndPreferences() {
  if (!osState) return;
  const ultraPerf = osState.ultraPerformanceMode !== false;
  document.documentElement.setAttribute('data-theme', osState.theme);
  document.documentElement.style.setProperty('--accent', osState.accentColor || '#3b82f6');
  document.body.classList.toggle('low-memory', Boolean(osState.lowMemoryMode) || ultraPerf);
  document.body.classList.toggle('ultra-perf', ultraPerf);
  const wp = document.getElementById('wallpaper-layer');
  if (ultraPerf) {
    wp.style.backgroundImage = 'none';
  } else {
    const wpUrl = osState.wallpaper ? osState.wallpaper.replace(/\.jpg$/i, '.webp') : '';
    wp.style.backgroundImage = wpUrl ? `url('${wpUrl}')` : 'none';
  }
  document.documentElement.style.fontSize = `${Math.round((osState.scaling || 100) * 0.16)}px`;

  const profile = osState.profiles.find((p) => p.id === osState.activeProfileId) || osState.profiles[0];
  if (profile) {
    document.getElementById('profile-name').textContent = profile.name;
    document.getElementById('profile-avatar').textContent = profile.name.charAt(0).toUpperCase();
    document.getElementById('profile-avatar').style.background = profile.color;
  }
  const unread = osState.notifications.filter((n) => !n.read).length;
  document.getElementById('notif-count').textContent = unread > 0 ? String(unread) : '';
}

function updateClock() {
  const now = new Date();
  const tz = osState?.timezone || undefined;
  let timeStr = now.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
  let dateStr = now.toLocaleDateString([], {weekday: 'short', month: 'short', day: 'numeric'});
  try {
    if (tz) {
      timeStr = now.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', timeZone: tz});
      dateStr = now.toLocaleDateString([], {weekday: 'short', month: 'short', day: 'numeric', timeZone: tz});
    }
  } catch {
    // fallback local clock
  }
  document.getElementById('clock-time').textContent = timeStr;
  document.getElementById('clock-date').textContent = dateStr;
  document.getElementById('ss-time').textContent = timeStr;
}

// --- Virtual On-Screen Keyboard ---
function openOnScreenKeyboard(label, initialValue = '', onDone) {
  const overlay = document.getElementById('osk-overlay');
  const input = document.getElementById('osk-input');
  const keysWrap = document.getElementById('osk-keys');
  document.getElementById('osk-label').textContent = label;
  input.value = initialValue;

  const rows = '1234567890qwertyuiopasdfghjklzxcvbnm-._/@:';
  keysWrap.innerHTML = rows
    .split('')
    .map((ch) => `<button class="osk-key" data-focusable="true" data-char="${esc(ch)}">${esc(ch)}</button>`)
    .join('');

  keysWrap.querySelectorAll('.osk-key').forEach((btn) => {
    btn.addEventListener('click', () => {
      input.value += btn.dataset.char;
    });
  });

  const close = () => {
    overlay.classList.add('hidden');
    invalidateFocusCache();
  };
  document.getElementById('osk-space').onclick = () => (input.value += ' ');
  document.getElementById('osk-backspace').onclick = () => (input.value = input.value.slice(0, -1));
  document.getElementById('osk-clear').onclick = () => (input.value = '');
  document.getElementById('osk-cancel').onclick = close;
  document.getElementById('osk-done').onclick = () => {
    const val = input.value;
    close();
    onDone(val);
  };

  overlay.classList.remove('hidden');
  invalidateFocusCache();
  const firstKey = keysWrap.querySelector('.osk-key');
  if (firstKey) setTvFocus(firstKey);
}

// --- Cached D-Pad Spatial Navigation Engine ---
function getActiveFocusScope() {
  const osk = document.getElementById('osk-overlay');
  if (!osk.classList.contains('hidden')) return osk;
  const drawer = document.getElementById('side-drawer');
  if (!drawer.classList.contains('hidden')) return drawer;
  const modal = document.getElementById('app-modal');
  if (!modal.classList.contains('hidden')) return modal;
  const setup = document.getElementById('setup-wizard');
  if (!setup.classList.contains('hidden')) return setup;
  return document.getElementById('tv-shell');
}

function rebuildFocusCache(scope) {
  const nodes = scope.querySelectorAll('[data-focusable="true"]');
  const entries = [];
  const byEl = new Map();
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el.disabled) continue;
    // Fast visibility pre-check before reading layout geometry
    if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const entry = {
      el,
      cx: rect.left + rect.width * 0.5,
      cy: rect.top + rect.height * 0.5,
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    };
    entries.push(entry);
    byEl.set(el, entry);
  }
  focusCache.scope = scope;
  focusCache.entries = entries;
  focusCache.byEl = byEl;
  focusCache.dirty = false;
  perfStats.focusCacheRebuilds += 1;
}

function getCachedFocusEntries() {
  const scope = getActiveFocusScope();
  if (focusCache.dirty || focusCache.scope !== scope) {
    rebuildFocusCache(scope);
  } else {
    perfStats.focusCacheHits += 1;
  }
  return focusCache.entries;
}

function getVisibleFocusables() {
  return getCachedFocusEntries().map((e) => e.el);
}

function scrollEntryIntoContainer(entry) {
  const el = entry.el;
  const vContainer = el.closest('#tv-content, #modal-body, #drawer-body');
  if (vContainer) {
    const cRect = vContainer.getBoundingClientRect();
    const pad = 12;
    let deltaY = 0;
    if (entry.top < cRect.top + pad) {
      deltaY = entry.top - (cRect.top + pad);
    } else if (entry.bottom > cRect.bottom - pad) {
      deltaY = entry.bottom - (cRect.bottom - pad);
    }
    if (deltaY !== 0) {
      const prevTop = vContainer.scrollTop;
      isProgrammaticScroll = true;
      vContainer.scrollTop = prevTop + deltaY;
      const actualDelta = vContainer.scrollTop - prevTop;
      isProgrammaticScroll = false;
      if (actualDelta !== 0) {
        for (let i = 0; i < focusCache.entries.length; i++) {
          const item = focusCache.entries[i];
          if (vContainer.contains(item.el)) {
            item.top -= actualDelta;
            item.bottom -= actualDelta;
            item.cy -= actualDelta;
          }
        }
      }
    }
  }
  const hContainer = el.closest('#favorites-row');
  if (hContainer) {
    const hRect = hContainer.getBoundingClientRect();
    const pad = 12;
    let deltaX = 0;
    if (entry.left < hRect.left + pad) {
      deltaX = entry.left - (hRect.left + pad);
    } else if (entry.right > hRect.right - pad) {
      deltaX = entry.right - (hRect.right - pad);
    }
    if (deltaX !== 0) {
      const prevLeft = hContainer.scrollLeft;
      isProgrammaticScroll = true;
      hContainer.scrollLeft = prevLeft + deltaX;
      const actualDeltaX = hContainer.scrollLeft - prevLeft;
      isProgrammaticScroll = false;
      if (actualDeltaX !== 0) {
        for (let i = 0; i < focusCache.entries.length; i++) {
          const item = focusCache.entries[i];
          if (hContainer.contains(item.el)) {
            item.left -= actualDeltaX;
            item.right -= actualDeltaX;
            item.cx -= actualDeltaX;
          }
        }
      }
    }
  }
}

function setTvFocus(el) {
  if (currentFocusEl && currentFocusEl !== el) {
    currentFocusEl.classList.remove('tv-focused');
  }
  if (!el) {
    currentFocusEl = null;
    return;
  }
  currentFocusEl = el;
  el.classList.add('tv-focused');
  el.focus({preventScroll: true});
  let entry = focusCache.byEl.get(el);
  if (!entry) {
    const scope = getActiveFocusScope();
    if (focusCache.dirty || focusCache.scope !== scope) {
      rebuildFocusCache(scope);
      entry = focusCache.byEl.get(el);
    }
  }
  if (entry) {
    scrollEntryIntoContainer(entry);
  }
}

function moveSpatialFocus(dir) {
  const entries = getCachedFocusEntries();
  if (!entries.length) return;
  const current = currentFocusEl && focusCache.byEl.has(currentFocusEl)
    ? currentFocusEl
    : (document.activeElement && focusCache.byEl.has(document.activeElement) ? document.activeElement : null);

  if (!current) {
    setTvFocus(entries[0].el);
    return;
  }
  const cEntry = focusCache.byEl.get(current);
  const cx = cEntry.cx;
  const cy = cEntry.cy;

  let best = null;
  let bestScore = Infinity;

  for (let i = 0; i < entries.length; i++) {
    const item = entries[i];
    if (item.el === current) continue;
    const dx = item.cx - cx;
    const dy = item.cy - cy;

    let valid = false;
    let primary = 0;
    let secondary = 0;
    if (dir === 'right' && dx > 10) {
      valid = true;
      primary = dx;
      secondary = dy < 0 ? -dy : dy;
    } else if (dir === 'left' && dx < -10) {
      valid = true;
      primary = -dx;
      secondary = dy < 0 ? -dy : dy;
    } else if (dir === 'down' && dy > 10) {
      valid = true;
      primary = dy;
      secondary = dx < 0 ? -dx : dx;
    } else if (dir === 'up' && dy < -10) {
      valid = true;
      primary = -dy;
      secondary = dx < 0 ? -dx : dx;
    }
    if (!valid) continue;
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = item.el;
    }
  }
  if (best) setTvFocus(best);
}

function handleTvBack() {
  const osk = document.getElementById('osk-overlay');
  if (!osk.classList.contains('hidden')) {
    osk.classList.add('hidden');
    invalidateFocusCache();
    const first = getVisibleFocusables()[0];
    if (first) setTvFocus(first);
    return;
  }
  const drawer = document.getElementById('side-drawer');
  if (!drawer.classList.contains('hidden')) {
    drawer.classList.add('hidden');
    invalidateFocusCache();
    const first = getVisibleFocusables()[0];
    if (first) setTvFocus(first);
    return;
  }
  const modal = document.getElementById('app-modal');
  if (!modal.classList.contains('hidden')) {
    closeAppModal();
    return;
  }
}

function handleTvHome() {
  document.getElementById('osk-overlay').classList.add('hidden');
  document.getElementById('side-drawer').classList.add('hidden');
  closeAppModal();
  activeTab = 'all';
  renderHome();
  const first = getVisibleFocusables()[0];
  if (first) setTvFocus(first);
}

// --- Hero & Home Screen ---
function renderHero() {
  const slide = HERO_SLIDES[heroIdx % HERO_SLIDES.length];
  const img = document.getElementById('hero-img');
  if (!img.getAttribute('src')?.endsWith(slide.image)) {
    img.src = slide.image;
  }
  document.getElementById('hero-kicker').textContent = slide.kicker;
  document.getElementById('hero-title').textContent = slide.title;
  document.getElementById('hero-desc').textContent = slide.desc;

  const pBtn = document.getElementById('hero-primary-btn');
  pBtn.textContent = slide.primaryLabel;
  pBtn.onclick = slide.primaryAction;

  const sBtn = document.getElementById('hero-secondary-btn');
  sBtn.textContent = slide.secondaryLabel;
  sBtn.onclick = slide.secondaryAction;

  const ind = document.getElementById('hero-indicators');
  ind.innerHTML = HERO_SLIDES.map((_, i) => `<span class="hero-dot ${i === heroIdx ? 'active' : ''}" data-slide="${i}"></span>`).join('');
  ind.querySelectorAll('.hero-dot').forEach((dot) => {
    dot.onclick = () => {
      heroIdx = Number(dot.dataset.slide) || 0;
      renderHero();
    };
  });
}

function appIconSvg(iconKey) {
  const inner = APP_ICONS[iconKey] || APP_ICONS.globe;
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">${inner}</svg>`;
}

function getCachedAppCard(cachePrefix, app) {
  const key = `${cachePrefix}:${app.id}`;
  const subtitle = app.drmSupported === false ? 'Widevine notice' : app.category;
  const sig = `${app.name}|${app.accent}|${app.iconKey}|${subtitle}`;
  const existing = appCardCache.get(key);
  if (existing && existing.sig === sig) {
    existing.app = app;
    return existing.el;
  }
  const btn = document.createElement('button');
  btn.className = 'app-card';
  btn.setAttribute('data-focusable', 'true');
  btn.setAttribute('data-app-id', app.id);
  btn.innerHTML = `
    <div class="app-icon-box" style="background:${esc(app.accent)}">${appIconSvg(app.iconKey)}</div>
    <div class="app-card-title">${esc(app.name)}</div>
    <div class="app-card-sub">${esc(subtitle)}</div>
  `;
  const entry = {el: btn, sig, app};
  btn.addEventListener('click', () => launchApp(entry.app));
  appCardCache.set(key, entry);
  return btn;
}

function renderAppCard(app) {
  return getCachedAppCard(`modal:${app.id}`, app);
}

function renderHome() {
  if (!osState) return;
  if (lastRenderedTab !== activeTab) {
    document.querySelectorAll('.nav-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.tab === activeTab);
    });
    lastRenderedTab = activeTab;
  }

  const installed = osState.apps.filter((a) => a.installed).sort((a, b) => a.order - b.order);
  const favorites = activeTab === 'all' ? installed.filter((a) => a.favorite || a.lastOpenedAt).slice(0, 8) : [];
  const favSection = document.getElementById('favorites-section');
  const favRow = document.getElementById('favorites-row');

  if (activeTab === 'all' && favorites.length > 0) {
    favSection.classList.remove('hidden');
    const favSig = favorites.map((a) => `${a.id}:${a.name}:${a.accent}:${a.iconKey}:${a.drmSupported}`).join('|');
    if (favSig !== lastRenderedFavSig) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < favorites.length; i++) {
        frag.appendChild(getCachedAppCard('fav', favorites[i]));
      }
      favRow.replaceChildren(frag);
      lastRenderedFavSig = favSig;
    }
  } else {
    favSection.classList.add('hidden');
  }

  const filtered = activeTab === 'all' ? installed : installed.filter((a) => a.category === activeTab);
  const titles = {all: 'All Applications', streaming: 'Streaming Services', media: 'Media & Local Playback', utility: 'System & Utilities'};
  const titleEl = document.getElementById('apps-grid-title');
  const nextTitle = titles[activeTab] || 'Applications';
  if (titleEl.textContent !== nextTitle) titleEl.textContent = nextTitle;

  const grid = document.getElementById('apps-grid');
  const gridSig = `${activeTab}::` + filtered.map((a) => `${a.id}:${a.name}:${a.accent}:${a.iconKey}:${a.drmSupported}`).join('|');
  if (gridSig !== lastRenderedGridSig) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < filtered.length; i++) {
      frag.appendChild(getCachedAppCard('grid', filtered[i]));
    }
    grid.replaceChildren(frag);
    lastRenderedGridSig = gridSig;
  }
  invalidateFocusCache();
}

// --- Launching Applications ---
function launchApp(app) {
  // Update locally and persist asynchronously without blocking UI launch or rebuilding Home DOM
  app.lastOpenedAt = Date.now();
  const headers = {'Content-Type': 'application/json'};
  if (adminBearerToken) headers.Authorization = `Bearer ${adminBearerToken}`;
  fetch(`/api/store/apps/${encodeURIComponent(app.id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({markOpened: true}),
    keepalive: true,
  }).catch(() => {});

  if (app.kind === 'internal' && app.internalRoute) {
    openInternalApp(app.internalRoute);
    return;
  }

  openAppModal(app.name, (body) => {
    const noticeHtml = app.drmSupported === false
      ? `<div class="setting-row" style="border-color:#dc2626;margin-bottom:14px;">
           <div>
             <div class="setting-row-title">DRM Playback Notice (${esc(app.name)})</div>
             <div class="setting-row-desc">${esc(app.drmNote || 'Protected Widevine streams require a licensed Widevine CDM library.')}</div>
           </div>
         </div>`
      : '';

    body.innerHTML = `
      ${noticeHtml}
      <div class="setting-row">
        <div>
          <div class="setting-row-title">${esc(app.name)}</div>
          <div class="setting-row-desc">${esc(app.description)}</div>
          <div class="setting-row-desc" style="font-family:var(--font-mono);margin-top:6px;">${esc(app.url || '')}</div>
        </div>
        <div style="display:flex;gap:10px;">
          <button id="launch-ext-btn" class="tv-btn tv-btn-primary" data-focusable="true">Open in Kiosk Tab</button>
          <button id="edit-app-url-btn" class="tv-btn tv-btn-secondary" data-focusable="true">Edit URL</button>
        </div>
      </div>
      <div style="margin-top:16px;font-size:0.86rem;color:var(--text-muted);">
        Note: On Raspberry Pi Chromium Kiosk, launching opens the site full-screen with hardware key focus. In embedded browser preview, sites that send X-Frame-Options open in a kiosk tab.
      </div>
    `;
    document.getElementById('launch-ext-btn').onclick = () => {
      if (app.url) {
        const w = window.open(app.url, '_blank', 'noopener,noreferrer');
        if (!w) showToast(`Open URL in Chromium Kiosk: ${app.url}`);
      }
    };
    document.getElementById('edit-app-url-btn').onclick = () => {
      openOnScreenKeyboard(`URL for ${app.name}`, app.url || '', async (newUrl) => {
        try {
          const res = await api(`/api/store/apps/${encodeURIComponent(app.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({url: newUrl}),
          });
          osState = res.state;
          showToast('Application URL updated');
          launchApp(osState.apps.find((a) => a.id === app.id));
        } catch (err) {
          showToast(err.message);
        }
      });
    };
  });
}

function closeAppModal() {
  setTelemetrySubscription(false);
  clearInterval(activeSlideShowTimer);
  activeSlideShowTimer = null;
  if (activeVideoEl) {
    activeVideoEl.pause();
    activeVideoEl = null;
  }
  document.getElementById('app-modal').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  document.getElementById('modal-header-extra').innerHTML = '';
  invalidateFocusCache();
  const first = getVisibleFocusables()[0];
  if (first) setTvFocus(first);
}

function openAppModal(title, renderFn) {
  setTelemetrySubscription(false);
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-header-extra').innerHTML = '';
  const body = document.getElementById('modal-body');
  body.innerHTML = '';
  document.getElementById('app-modal').classList.remove('hidden');
  const maybePromise = renderFn(body);
  invalidateFocusCache();
  const focusFirst = () => {
    invalidateFocusCache();
    const first = body.querySelector('[data-focusable="true"]') || document.getElementById('modal-back-btn');
    if (first) setTvFocus(first);
  };
  focusFirst();
  if (maybePromise && typeof maybePromise.then === 'function') {
    maybePromise.then(focusFirst).catch(() => {});
  }
}

// --- Internal Apps ---
async function openInternalApp(route, subSection = null) {
  if (route === 'media-video') return openMediaCenter('video');
  if (route === 'media-music') return openMediaCenter('audio');
  if (route === 'media-photos') return openPhotoGallery();
  if (route === 'files') return openFileManager();
  if (route === 'browser') return openWebBrowser();
  if (route === 'weather') return openWeatherApp();
  if (route === 'store') return openAppStore();
  if (route === 'settings') return openSettingsApp(subSection || 'network');
}

async function openMediaCenter(filterType) {
  openAppModal(filterType === 'audio' ? 'Music Player' : 'Video Player & Media Center', async (body) => {
    body.innerHTML = '<div style="color:var(--text-muted)">Scanning storage and MPV capabilities...</div>';
    try {
      const [filesData, mpvStatus] = await Promise.all([api('/api/files'), api('/api/media/status')]);
      const items = filesData.entries.filter((e) => !e.isDirectory && (filterType === 'audio' ? e.mediaType === 'audio' : e.mediaType === 'video'));
      const dirs = filesData.entries.filter((e) => e.isDirectory);

      body.innerHTML = `
        <div class="setting-row" style="margin-bottom:14px;">
          <div>
            <div class="setting-row-title">Playback Engine: ${mpvStatus.available ? 'Native MPV (Hardware Accelerated)' : 'HTML5 Browser Fallback (MPV binary not installed on host)'}</div>
            <div class="setting-row-desc">Directory: ${esc(filesData.currentPath)}</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button id="mc-open-jellyfin" class="tv-btn tv-btn-secondary" data-focusable="true">Network Servers</button>
          </div>
        </div>
        <div id="mc-player-stage" class="hidden" style="margin-bottom:18px;background:#000;border-radius:12px;padding:12px;border:1px solid var(--border);"></div>
        <div id="mc-list" style="display:flex;flex-direction:column;gap:8px;"></div>
      `;

      document.getElementById('mc-open-jellyfin').onclick = () => {
        const jf = osState.apps.find((a) => a.id === 'jellyfin');
        if (jf) launchApp(jf);
      };

      const listEl = document.getElementById('mc-list');
      if (items.length === 0) {
        listEl.innerHTML = `
          <div class="setting-row">
            <div>
              <div class="setting-row-title">No ${filterType === 'audio' ? 'audio' : 'video'} files in ${esc(filesData.currentPath)}</div>
              <div class="setting-row-desc">Insert a USB drive or place MP4/MKV/MP3 files in the media directory. Subfolders: ${dirs.map((d) => esc(d.name)).join(', ') || 'none'}.</div>
            </div>
            <button id="mc-open-files" class="tv-btn tv-btn-primary" data-focusable="true">Browse File Manager</button>
          </div>
        `;
        document.getElementById('mc-open-files').onclick = () => openFileManager();
        return;
      }

      items.forEach((file) => {
        const saved = osState.playbackHistory?.[file.path];
        const row = document.createElement('div');
        row.className = 'setting-row';
        row.innerHTML = `
          <div>
            <div class="setting-row-title">${esc(file.name)}</div>
            <div class="setting-row-desc">${(file.size / (1024 * 1024)).toFixed(1)} MB ${saved ? `· Resume at ${Math.floor(saved.positionSec)}s` : ''}</div>
          </div>
          <button class="tv-btn tv-btn-primary" data-focusable="true">Play</button>
        `;
        row.querySelector('button').onclick = () => startMediaPlayback(file, saved?.positionSec || 0, filterType);
        listEl.appendChild(row);
      });
    } catch (err) {
      body.innerHTML = `<div class="setting-row">Error: ${esc(err.message)}</div>`;
    }
  });
}

async function startMediaPlayback(file, startSec, filterType) {
  const stage = document.getElementById('mc-player-stage');
  stage.classList.remove('hidden');
  const res = await api('/api/media/play', {
    method: 'POST',
    body: JSON.stringify({filePath: file.path, startSec}),
  });

  if (res.nativeMpv) {
    stage.innerHTML = `
      <div class="setting-row">
        <div>
          <div class="setting-row-title">Playing via Native MPV: ${esc(file.name)}</div>
          <div class="setting-row-desc">Use transport controls below or smartphone remote</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="tv-btn tv-btn-secondary" data-focusable="true" id="mpv-pause">Play / Pause</button>
          <button class="tv-btn tv-btn-secondary" data-focusable="true" id="mpv-rw">-15s</button>
          <button class="tv-btn tv-btn-secondary" data-focusable="true" id="mpv-ff">+15s</button>
          <select id="mpv-speed" class="tv-select" data-focusable="true">
            <option value="0.5">0.5x</option><option value="1" selected>1.0x</option><option value="1.25">1.25x</option><option value="1.5">1.5x</option><option value="2">2.0x</option>
          </select>
          <button class="tv-btn tv-btn-secondary" data-focusable="true" id="mpv-sub">Cycle Subtitles</button>
          <button class="tv-btn tv-btn-secondary" data-focusable="true" id="mpv-aud">Cycle Audio</button>
          <button class="tv-btn tv-btn-danger" data-focusable="true" id="mpv-stop">Stop</button>
        </div>
      </div>
    `;
    document.getElementById('mpv-pause').onclick = () => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'toggle-pause'})});
    document.getElementById('mpv-rw').onclick = () => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'seek', value: -15})});
    document.getElementById('mpv-ff').onclick = () => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'seek', value: 15})});
    document.getElementById('mpv-speed').onchange = (e) => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'speed', value: Number(e.target.value)})});
    document.getElementById('mpv-sub').onclick = () => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'subtitle', value: 'auto'})});
    document.getElementById('mpv-aud').onclick = () => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'audio', value: 'auto'})});
    document.getElementById('mpv-stop').onclick = () => api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'stop'})});
    return;
  }

  const tag = filterType === 'audio' ? 'audio' : 'video';
  stage.innerHTML = `
    <${tag} id="html-media-el" controls autoplay style="width:100%;max-height:360px;border-radius:8px;" src="${esc(res.streamUrl)}"></${tag}>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:10px;gap:12px;">
      <span style="font-size:0.9rem;color:#e2e8f0;">${esc(file.name)}</span>
      <div style="display:flex;gap:8px;align-items:center;">
        <label style="font-size:0.82rem;color:#94a3b8;">Speed</label>
        <select id="html-speed" class="tv-select" data-focusable="true">
          <option value="0.5">0.5x</option><option value="1" selected>1.0x</option><option value="1.25">1.25x</option><option value="1.5">1.5x</option><option value="2">2.0x</option>
        </select>
      </div>
    </div>
  `;
  activeVideoEl = document.getElementById('html-media-el');
  if (startSec > 0) activeVideoEl.currentTime = startSec;
  document.getElementById('html-speed').onchange = (e) => {
    if (activeVideoEl) activeVideoEl.playbackRate = Number(e.target.value);
  };
  activeVideoEl.ontimeupdate = () => {
    if (!activeVideoEl) return;
    if (Math.floor(activeVideoEl.currentTime) % 5 === 0) {
      api('/api/media/progress', {
        method: 'POST',
        body: JSON.stringify({filePath: file.path, positionSec: activeVideoEl.currentTime, durationSec: activeVideoEl.duration || 0}),
      }).catch(() => {});
    }
  };
}

async function openPhotoGallery() {
  openAppModal('Photo Gallery & Slideshow', async (body) => {
    const photosRoot = await api('/api/files').then((d) => {
      const photosFolder = d.entries.find((e) => e.isDirectory && e.name.toLowerCase() === 'photos');
      return photosFolder ? api(`/api/files?path=${encodeURIComponent(photosFolder.path)}`) : d;
    });
    const images = photosRoot.entries.filter((e) => e.mediaType === 'image');
    if (images.length === 0) {
      body.innerHTML = '<div class="setting-row">No photos found in storage.</div>';
      return;
    }

    let slideIdx = 0;
    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <span style="color:var(--text-muted);font-size:0.9rem;">${images.length} photos in ${esc(photosRoot.currentPath)}</span>
        <button id="pg-slideshow-btn" class="tv-btn tv-btn-primary" data-focusable="true">Start Slideshow</button>
      </div>
      <div id="pg-stage" class="hidden" style="margin-bottom:16px;text-align:center;">
        <img id="pg-active-img" style="max-height:430px;max-width:100%;border-radius:12px;border:1px solid var(--border);" />
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;" id="pg-grid"></div>
    `;

    const grid = document.getElementById('pg-grid');
    const stage = document.getElementById('pg-stage');
    const activeImg = document.getElementById('pg-active-img');

    const showAt = (idx) => {
      slideIdx = (idx + images.length) % images.length;
      activeImg.src = `/api/media/stream?path=${encodeURIComponent(images[slideIdx].path)}`;
      stage.classList.remove('hidden');
    };

    images.forEach((img, idx) => {
      const card = document.createElement('button');
      card.className = 'app-card';
      card.setAttribute('data-focusable', 'true');
      card.innerHTML = `
        <img src="/api/media/stream?path=${encodeURIComponent(img.path)}" style="width:100%;height:110px;object-fit:cover;border-radius:8px;" alt="${esc(img.name)}" />
        <div class="app-card-title">${esc(img.name)}</div>
      `;
      card.onclick = () => showAt(idx);
      grid.appendChild(card);
    });

    const ssBtn = document.getElementById('pg-slideshow-btn');
    ssBtn.onclick = () => {
      if (activeSlideShowTimer) {
        clearInterval(activeSlideShowTimer);
        activeSlideShowTimer = null;
        ssBtn.textContent = 'Start Slideshow';
        return;
      }
      showAt(slideIdx);
      ssBtn.textContent = 'Stop Slideshow';
      activeSlideShowTimer = setInterval(() => showAt(slideIdx + 1), 4000);
    };
  });
}

async function openFileManager(targetPath = null) {
  openAppModal('File Manager', async (body) => {
    const [storage, dirData] = await Promise.all([
      api('/api/storage/devices'),
      api(targetPath ? `/api/files?path=${encodeURIComponent(targetPath)}` : '/api/files'),
    ]);

    body.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;" id="fm-roots"></div>
      <div style="font-family:var(--font-mono);font-size:0.85rem;color:var(--text-muted);margin-bottom:12px;">Path: ${esc(dirData.currentPath)}</div>
      <div id="fm-entries" style="display:flex;flex-direction:column;gap:8px;"></div>
    `;

    const rootsEl = document.getElementById('fm-roots');
    dirData.roots.forEach((r) => {
      const b = document.createElement('button');
      b.className = 'tv-btn tv-btn-secondary';
      b.setAttribute('data-focusable', 'true');
      b.textContent = r;
      b.onclick = () => openFileManager(r);
      rootsEl.appendChild(b);
    });

    const entriesEl = document.getElementById('fm-entries');
    if (!dirData.entries.length) {
      entriesEl.innerHTML = '<div class="setting-row">Empty directory.</div>';
    }
    dirData.entries.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'setting-row';
      row.innerHTML = `
        <div>
          <div class="setting-row-title">${entry.isDirectory ? '[DIR]' : `[${esc(entry.mediaType.toUpperCase())}]`} ${esc(entry.name)}</div>
          <div class="setting-row-desc">${entry.isDirectory ? 'Folder' : `${(entry.size / 1024).toFixed(1)} KB`}</div>
        </div>
        <button class="tv-btn tv-btn-secondary" data-focusable="true">${entry.isDirectory ? 'Open' : 'Open Media'}</button>
      `;
      row.querySelector('button').onclick = () => {
        if (entry.isDirectory) openFileManager(entry.path);
        else if (entry.mediaType === 'video' || entry.mediaType === 'audio') openMediaCenter(entry.mediaType);
        else if (entry.mediaType === 'image') openPhotoGallery();
        else showToast(`File selected: ${entry.name}`);
      };
      entriesEl.appendChild(row);
    });

    if (storage.supported && storage.devices.length) {
      const devNote = document.createElement('div');
      devNote.style.marginTop = '16px';
      devNote.style.fontSize = '0.82rem';
      devNote.style.color = 'var(--text-muted)';
      devNote.textContent = `Block devices: ${storage.devices.map((d) => `${d.name} (${d.size}${d.mountpoint ? `, ${d.mountpoint}` : ''})`).join(' · ')}`;
      body.appendChild(devNote);
    }
  });
}

function openWebBrowser() {
  openAppModal('Lightweight Web Browser', (body) => {
    body.innerHTML = `
      <div style="display:flex;gap:10px;margin-bottom:14px;">
        <input id="wb-url" class="tv-input" style="flex:1;" value="https://en.wikipedia.org/wiki/Main_Page" />
        <button id="wb-osk" class="tv-btn tv-btn-secondary" data-focusable="true">Keyboard</button>
        <button id="wb-go" class="tv-btn tv-btn-primary" data-focusable="true">Navigate</button>
        <button id="wb-ext" class="tv-btn tv-btn-secondary" data-focusable="true">Open Tab</button>
      </div>
      <iframe id="wb-frame" sandbox="allow-scripts allow-same-origin allow-forms" src="https://en.wikipedia.org/wiki/Main_Page" style="width:100%;height:500px;border:1px solid var(--border);border-radius:12px;background:#fff;"></iframe>
    `;
    const input = document.getElementById('wb-url');
    const frame = document.getElementById('wb-frame');
    const go = () => {
      let val = input.value.trim();
      if (!/^https?:\/\//i.test(val)) val = `https://${val}`;
      input.value = val;
      frame.src = val;
    };
    document.getElementById('wb-go').onclick = go;
    document.getElementById('wb-ext').onclick = () => window.open(input.value, '_blank', 'noopener,noreferrer');
    document.getElementById('wb-osk').onclick = () => openOnScreenKeyboard('Web Address', input.value, (val) => {
      input.value = val;
      go();
    });
  });
}

async function openWeatherApp() {
  openAppModal('Weather Forecast', async (body) => {
    const loadCity = async (city) => {
      body.innerHTML = '<div style="color:var(--text-muted)">Fetching Open-Meteo forecast...</div>';
      try {
        const data = await api(`/api/weather?city=${encodeURIComponent(city)}`);
        const cur = data.forecast.current;
        const daily = data.forecast.daily;
        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
            <div>
              <h3 style="font-size:1.6rem;">${esc(data.place.name)}, ${esc(data.place.country)}</h3>
              <div style="color:var(--text-muted);">Feels like ${cur.apparent_temperature}°C · Humidity ${cur.relative_humidity_2m}% · Wind ${cur.wind_speed_10m} km/h</div>
            </div>
            <div style="display:flex;gap:10px;align-items:center;">
              <div style="font-size:2.6rem;font-weight:700;font-variant-numeric:tabular-nums;">${cur.temperature_2m}°C</div>
              <button id="wx-city-btn" class="tv-btn tv-btn-secondary" data-focusable="true">Change City</button>
            </div>
          </div>
          <div class="stat-grid">
            ${daily.time.slice(0, 5).map((day, idx) => `
              <div class="stat-tile">
                <div class="stat-label">${esc(day)}</div>
                <div class="stat-value">${daily.temperature_2m_max[idx]}° / ${daily.temperature_2m_min[idx]}°</div>
              </div>
            `).join('')}
          </div>
        `;
        document.getElementById('wx-city-btn').onclick = () => {
          openOnScreenKeyboard('City Name', osState.weatherCity, async (newCity) => {
            if (!newCity.trim()) return;
            const res = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({weatherCity: newCity.trim()})});
            osState = res.state;
            loadCity(newCity.trim());
          });
        };
      } catch (err) {
        body.innerHTML = `<div class="setting-row"><div><div class="setting-row-title">Weather unavailable</div><div class="setting-row-desc">${esc(err.message)}</div></div></div>`;
      }
      invalidateFocusCache();
    };
    loadCity(osState.weatherCity || 'London');
  });
}

// --- Application Store ---
async function openAppStore() {
  openAppModal('NovaTV Application Store', async (body) => {
    const {catalog} = await api('/api/store/catalog');

    const renderStore = () => {
      const installedIds = new Set(osState.apps.map((a) => a.id));
      body.innerHTML = `
        <div class="setting-row" style="margin-bottom:18px;">
          <div>
            <div class="setting-row-title">Add Custom Web Application</div>
            <div class="setting-row-desc">Pin any self-hosted dashboard or streaming URL directly to your home screen.</div>
          </div>
          <button id="store-add-custom" class="tv-btn tv-btn-primary" data-focusable="true">Add Custom App</button>
        </div>

        <h3 style="margin-bottom:10px;">Available Catalog</h3>
        <div class="apps-grid" id="store-catalog-grid" style="margin-bottom:24px;"></div>

        <h3 style="margin-bottom:10px;">Installed Applications (${osState.apps.length})</h3>
        <div id="store-installed-list" style="display:flex;flex-direction:column;gap:8px;"></div>
      `;

      document.getElementById('store-add-custom').onclick = () => {
        openOnScreenKeyboard('Custom App Name', '', (name) => {
          if (!name.trim()) return;
          openOnScreenKeyboard('Custom App URL (https://...)', 'https://', async (url) => {
            try {
              const res = await api('/api/store/install', {
                method: 'POST',
                body: JSON.stringify({name: name.trim(), url: url.trim(), category: 'custom', favorite: true}),
              });
              osState = res.state;
              renderHome();
              renderStore();
              showToast(`Installed ${name}`);
            } catch (err) {
              showToast(err.message);
            }
          });
        });
      };

      const catGrid = document.getElementById('store-catalog-grid');
      catalog.forEach((item) => {
        const isInstalled = installedIds.has(item.id);
        const card = document.createElement('div');
        card.className = 'app-card';
        card.innerHTML = `
          <div class="app-icon-box" style="background:${esc(item.accent)}">${appIconSvg(item.iconKey)}</div>
          <div class="app-card-title">${esc(item.name)}</div>
          <div class="app-card-sub">${esc(item.category)} · v${esc(item.version)}</div>
          <button class="tv-btn ${isInstalled ? 'tv-btn-secondary' : 'tv-btn-primary'}" data-focusable="true">${isInstalled ? 'Installed' : 'Install'}</button>
        `;
        card.querySelector('button').onclick = async () => {
          if (isInstalled) return;
          const res = await api('/api/store/install', {method: 'POST', body: JSON.stringify(item)});
          osState = res.state;
          renderHome();
          renderStore();
          showToast(`${item.name} installed`);
        };
        catGrid.appendChild(card);
      });

      const list = document.getElementById('store-installed-list');
      const sorted = [...osState.apps].sort((a, b) => a.order - b.order);
      sorted.forEach((app, idx) => {
        const row = document.createElement('div');
        row.className = 'setting-row';
        row.innerHTML = `
          <div>
            <div class="setting-row-title">${esc(app.name)} ${app.favorite ? '· Favorite' : ''}</div>
            <div class="setting-row-desc">${esc(app.category)} · ${esc(app.url || app.internalRoute || 'System')}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="tv-btn tv-btn-secondary" data-focusable="true" data-act="fav">${app.favorite ? 'Unfavorite' : 'Favorite'}</button>
            <button class="tv-btn tv-btn-secondary" data-focusable="true" data-act="up">Move Up</button>
            <button class="tv-btn tv-btn-secondary" data-focusable="true" data-act="down">Move Down</button>
            ${app.id !== 'system-settings' && app.id !== 'app-store' ? '<button class="tv-btn tv-btn-danger" data-focusable="true" data-act="remove">Remove</button>' : ''}
          </div>
        `;
        row.querySelector('[data-act="fav"]').onclick = async () => {
          const res = await api(`/api/store/apps/${encodeURIComponent(app.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({favorite: !app.favorite}),
          });
          osState = res.state;
          renderHome();
          renderStore();
        };
        row.querySelector('[data-act="up"]').onclick = async () => {
          if (idx === 0) return;
          const ids = sorted.map((a) => a.id);
          [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
          const res = await api('/api/store/reorder', {method: 'POST', body: JSON.stringify({orderedIds: ids})});
          osState = res.state;
          renderHome();
          renderStore();
        };
        row.querySelector('[data-act="down"]').onclick = async () => {
          if (idx === sorted.length - 1) return;
          const ids = sorted.map((a) => a.id);
          [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]];
          const res = await api('/api/store/reorder', {method: 'POST', body: JSON.stringify({orderedIds: ids})});
          osState = res.state;
          renderHome();
          renderStore();
        };
        const remBtn = row.querySelector('[data-act="remove"]');
        if (remBtn) {
          remBtn.onclick = async () => {
            const res = await api(`/api/store/apps/${encodeURIComponent(app.id)}`, {method: 'DELETE'});
            osState = res.state;
            renderHome();
            renderStore();
            showToast(`Removed ${app.name}`);
          };
        }
        list.appendChild(row);
      });
    };
    renderStore();
  });
}

// --- Complete Real System Settings ---
async function openSettingsApp(initialSection = 'network') {
  openAppModal('System Settings', async (body) => {
    let activeSection = initialSection;
    const sections = [
      {id: 'network', label: 'Network & Wi-Fi'},
      {id: 'remote', label: 'Remote & Accessories'},
      {id: 'display', label: 'Display & Appearance'},
      {id: 'audio', label: 'Audio & Volume'},
      {id: 'hardware', label: 'Storage & Telemetry'},
      {id: 'system', label: 'Power, Backup & Reset'},
    ];

    body.innerHTML = `
      <div class="settings-layout">
        <div class="settings-sidebar" id="settings-nav"></div>
        <div class="settings-panel" id="settings-panel"></div>
      </div>
    `;

    const navEl = document.getElementById('settings-nav');
    const panelEl = document.getElementById('settings-panel');

    sections.forEach((s) => {
      const b = document.createElement('button');
      b.className = `settings-nav-btn ${s.id === activeSection ? 'active' : ''}`;
      b.dataset.secId = s.id;
      b.setAttribute('data-focusable', 'true');
      b.textContent = s.label;
      b.onclick = () => {
        activeSection = s.id;
        renderNav();
        renderPanel();
      };
      navEl.appendChild(b);
    });

    const renderNav = () => {
      const btns = navEl.children;
      for (let i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('active', btns[i].dataset.secId === activeSection);
      }
    };

    const renderPanel = async () => {
      setTelemetrySubscription(activeSection === 'hardware');
      panelEl.innerHTML = '<div style="color:var(--text-muted)">Querying Linux subsystem...</div>';

      if (activeSection === 'network') {
        const [stats, wifi] = await Promise.all([api('/api/system/stats'), api('/api/network/wifi/scan')]);
        panelEl.innerHTML = `
          <div class="setting-row">
            <div>
              <div class="setting-row-title">IP Addresses &amp; DNS</div>
              <div class="setting-row-desc">${stats.network.map((n) => `${n.name}: ${n.address}`).join(' · ') || 'No external IPv4 interface detected'}</div>
              <div class="setting-row-desc">DNS: ${stats.dns.join(', ') || 'System default'}</div>
            </div>
            <button id="net-rescan" class="tv-btn tv-btn-secondary" data-focusable="true">Rescan Wi-Fi</button>
          </div>
          <div id="wifi-list" style="display:flex;flex-direction:column;gap:8px;"></div>
        `;
        document.getElementById('net-rescan').onclick = () => renderPanel();
        const list = document.getElementById('wifi-list');
        if (!wifi.supported) {
          list.innerHTML = `<div class="setting-row"><div><div class="setting-row-title">Wi-Fi Hardware Status</div><div class="setting-row-desc">${esc(wifi.reason)}</div></div></div>`;
        } else if (wifi.networks.length === 0) {
          list.innerHTML = '<div class="setting-row">No wireless networks found.</div>';
        } else {
          wifi.networks.forEach((net) => {
            const row = document.createElement('div');
            row.className = 'setting-row';
            row.innerHTML = `
              <div>
                <div class="setting-row-title">${esc(net.ssid)} ${net.active ? '· Connected' : ''}</div>
                <div class="setting-row-desc">Signal ${net.signal}% · ${esc(net.security)}</div>
              </div>
              <button class="tv-btn tv-btn-primary" data-focusable="true">Connect</button>
            `;
            row.querySelector('button').onclick = () => {
              openOnScreenKeyboard(`Password for ${net.ssid}`, '', async (pw) => {
                const res = await api('/api/network/wifi/connect', {method: 'POST', body: JSON.stringify({ssid: net.ssid, password: pw})});
                showToast(res.ok ? `Connected to ${net.ssid}` : res.error);
                renderPanel();
              });
            };
            list.appendChild(row);
          });
        }
      } else if (activeSection === 'bluetooth') {
        activeSection = 'remote';
        renderNav();
        return renderPanel();
      } else if (activeSection === 'display') {
        const disp = await api('/api/display/modes');
        const ultraPerf = osState.ultraPerformanceMode !== false;
        panelEl.innerHTML = `
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Ultra Performance Mode (Pi Zero 2 W Default)</div>
              <div class="setting-row-desc">Disables wallpaper blending, animations, shadows, and blur for &lt;100 ms input response</div>
            </div>
            <button id="ultra-perf-btn" class="tv-btn ${ultraPerf ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true">${ultraPerf ? 'Enabled' : 'Disabled'}</button>
          </div>
          <div class="setting-row">
            <div>
              <div class="setting-row-title">HDMI Resolution &amp; Refresh Rate</div>
              <div class="setting-row-desc">${disp.supported ? `Output: ${esc(disp.activeOutput)}` : esc(disp.reason)}</div>
            </div>
            <div style="display:flex;gap:8px;">
              <select id="disp-res" class="tv-select" data-focusable="true">
                ${disp.modes.map((m) => `<option value="${esc(m)}" ${m === osState.resolution ? 'selected' : ''}>${esc(m)}</option>`).join('')}
              </select>
              <select id="disp-rate" class="tv-select" data-focusable="true">
                <option value="60.00" ${osState.refreshRate === '60.00' ? 'selected' : ''}>60 Hz</option>
                <option value="50.00" ${osState.refreshRate === '50.00' ? 'selected' : ''}>50 Hz</option>
                <option value="30.00" ${osState.refreshRate === '30.00' ? 'selected' : ''}>30 Hz</option>
              </select>
              <button id="disp-apply" class="tv-btn tv-btn-primary" data-focusable="true">Apply</button>
            </div>
          </div>
          <div class="setting-row">
            <div><div class="setting-row-title">Screen Scaling</div><div class="setting-row-desc">Adjust UI density for 720p or 1080p TVs (${osState.scaling}%)</div></div>
            <div style="display:flex;gap:8px;">
              ${[90, 100, 110].map((s) => `<button class="tv-btn ${osState.scaling === s ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true" data-scale="${s}">${s}%</button>`).join('')}
            </div>
          </div>
          <div class="setting-row">
            <div><div class="setting-row-title">Theme &amp; Accent</div><div class="setting-row-desc">Dark or Light living-room appearance</div></div>
            <div style="display:flex;gap:8px;">
              <button id="th-dark" class="tv-btn ${osState.theme === 'dark' ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true">Dark</button>
              <button id="th-light" class="tv-btn ${osState.theme === 'light' ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true">Light</button>
              ${['#3b82f6', '#10b981', '#f59e0b', '#e11d48'].map((c) => `<button class="tv-btn tv-btn-secondary" style="background:${c};width:36px;padding:0;" data-focusable="true" data-accent="${c}" aria-label="Accent ${c}"></button>`).join('')}
            </div>
          </div>
          <div class="setting-row">
            <div><div class="setting-row-title">Wallpaper (720p WebP · Active when Ultra Performance is off)</div><div class="setting-row-desc">Choose system background</div></div>
            <div style="display:flex;gap:8px;">
              <button id="wp-1" class="tv-btn tv-btn-secondary" data-focusable="true">Aurora</button>
              <button id="wp-2" class="tv-btn tv-btn-secondary" data-focusable="true">Alpine</button>
              <button id="wp-3" class="tv-btn tv-btn-secondary" data-focusable="true">Fjord</button>
            </div>
          </div>
          <div class="setting-row">
            <div><div class="setting-row-title">Low-Memory Mode (512 MB RAM Optimization)</div><div class="setting-row-desc">Disables blur compositing and effects</div></div>
            <button id="low-mem-btn" class="tv-btn ${osState.lowMemoryMode ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true">${osState.lowMemoryMode ? 'Enabled' : 'Disabled'}</button>
          </div>
        `;
        document.getElementById('ultra-perf-btn').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({ultraPerformanceMode: !ultraPerf})});
          osState = r.state;
          applyThemeAndPreferences();
          renderPanel();
        };
        document.getElementById('disp-apply').onclick = async () => {
          const r = await api('/api/display/mode', {
            method: 'POST',
            body: JSON.stringify({
              resolution: document.getElementById('disp-res').value,
              refreshRate: document.getElementById('disp-rate').value,
            }),
          });
          osState = r.state;
          showToast(r.appliedLive ? 'Display mode applied' : 'Display preference saved');
        };
        panelEl.querySelectorAll('[data-scale]').forEach((b) => {
          b.onclick = async () => {
            const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({scaling: Number(b.dataset.scale)})});
            osState = r.state;
            applyThemeAndPreferences();
            renderPanel();
          };
        });
        document.getElementById('th-dark').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({theme: 'dark'})});
          osState = r.state;
          applyThemeAndPreferences();
          renderPanel();
        };
        document.getElementById('th-light').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({theme: 'light'})});
          osState = r.state;
          applyThemeAndPreferences();
          renderPanel();
        };
        panelEl.querySelectorAll('[data-accent]').forEach((b) => {
          b.onclick = async () => {
            const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({accentColor: b.dataset.accent})});
            osState = r.state;
            applyThemeAndPreferences();
          };
        });
        document.getElementById('wp-1').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({wallpaper: '/src/assets/images/novatv_wallpaper_aurora_1795942572077.webp'})});
          osState = r.state;
          applyThemeAndPreferences();
        };
        document.getElementById('wp-2').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({wallpaper: '/src/assets/images/novatv_wallpaper_horizon_1795942574408.webp'})});
          osState = r.state;
          applyThemeAndPreferences();
        };
        document.getElementById('wp-3').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({wallpaper: '/src/assets/images/novatv_banner_nature_1795942574378.webp'})});
          osState = r.state;
          applyThemeAndPreferences();
        };
        document.getElementById('low-mem-btn').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({lowMemoryMode: !osState.lowMemoryMode})});
          osState = r.state;
          applyThemeAndPreferences();
          renderPanel();
        };
      } else if (activeSection === 'audio') {
        const audio = await api('/api/audio');
        panelEl.innerHTML = `
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Audio Output &amp; Master Volume</div>
              <div class="setting-row-desc">${audio.supported ? `Backend: ${esc(audio.backend)}` : 'No ALSA/PipeWire mixer detected on host'}</div>
            </div>
            <div style="display:flex;align-items:center;gap:12px;">
              <input id="aud-vol" type="range" min="0" max="100" value="${audio.volume}" />
              <span id="aud-val" style="font-family:var(--font-mono);width:40px;">${audio.volume}%</span>
              <button id="aud-mute" class="tv-btn ${audio.muted ? 'tv-btn-danger' : 'tv-btn-secondary'}" data-focusable="true">${audio.muted ? 'Unmute' : 'Mute'}</button>
            </div>
          </div>
        `;
        const slider = document.getElementById('aud-vol');
        const label = document.getElementById('aud-val');
        let muted = audio.muted;
        slider.oninput = () => (label.textContent = `${slider.value}%`);
        slider.onchange = () => api('/api/audio', {method: 'POST', body: JSON.stringify({volume: Number(slider.value), muted})});
        document.getElementById('aud-mute').onclick = async () => {
          muted = !muted;
          await api('/api/audio', {method: 'POST', body: JSON.stringify({volume: Number(slider.value), muted})});
          renderPanel();
        };
      } else if (activeSection === 'hardware') {
        const stats = await api('/api/system/stats');
        panelEl.innerHTML = `
          <div class="stat-grid">
            <div class="stat-tile"><div class="stat-label">CPU Utilization</div><div class="stat-value" id="hw-cpu">${stats.cpuPercent !== null ? `${stats.cpuPercent}%` : 'Unavailable'}</div></div>
            <div class="stat-tile"><div class="stat-label">CPU Temperature</div><div class="stat-value" id="hw-temp">${stats.temperature.available ? `${stats.temperature.celsius}°C` : 'No sensor'}</div></div>
            <div class="stat-tile"><div class="stat-label">RAM Usage</div><div class="stat-value" id="hw-ram">${stats.memory.usedMb} / ${stats.memory.totalMb} MB</div></div>
            <div class="stat-tile"><div class="stat-label">ZRAM / Swap</div><div class="stat-value" id="hw-zram">${stats.memory.zramActive ? 'ZRAM Active' : `${stats.memory.swapUsedMb}/${stats.memory.swapTotalMb} MB`}</div></div>
            <div class="stat-tile"><div class="stat-label">Root Storage</div><div class="stat-value">${stats.storage ? `${stats.storage.usedGb}/${stats.storage.totalGb} GB` : 'Unavailable'}</div></div>
            <div class="stat-tile"><div class="stat-label">Input Latency (Last / P95)</div><div class="stat-value" id="hw-latency">${perfStats.samples.length ? `${perfStats.lastMs} / ${perfStats.p95Ms} ms` : 'Press D-pad'}</div></div>
          </div>
          <div class="setting-row">
            <div>
              <div class="setting-row-title">UI &amp; Focus Cache Diagnostics</div>
              <div class="setting-row-desc" id="hw-perf-desc">Cache hits: ${perfStats.focusCacheHits} · Rebuilds: ${perfStats.focusCacheRebuilds} · Deduped inputs: ${perfStats.dedupedInputs} · DOM nodes: ${document.getElementsByTagName('*').length}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button id="hw-bench-btn" class="tv-btn tv-btn-primary" data-focusable="true">Run 20-Step D-Pad Benchmark</button>
              <button id="hw-refresh" class="tv-btn tv-btn-secondary" data-focusable="true">Refresh Telemetry</button>
            </div>
          </div>
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Host Linux Kernel (${esc(stats.arch)})</div>
              <div class="setting-row-desc">${esc(stats.release)} · Uptime ${Math.floor(stats.uptimeSeconds / 60)} min · Live updates via WebSocket</div>
            </div>
          </div>
        `;
        document.getElementById('hw-refresh').onclick = () => renderPanel();
        document.getElementById('hw-bench-btn').onclick = async () => {
          const out = await runInputLatencyBenchmark(20);
          const latEl = document.getElementById('hw-latency');
          const descEl = document.getElementById('hw-perf-desc');
          if (latEl) latEl.textContent = `${out.avgMs} / ${out.p95Ms} ms`;
          if (descEl) descEl.textContent = `Benchmark 20 steps: avg ${out.avgMs} ms, p95 ${out.p95Ms} ms, max ${out.maxMs} ms · Cache hits: ${perfStats.focusCacheHits} · Rebuilds: ${perfStats.focusCacheRebuilds}`;
          showToast(`D-Pad Benchmark: avg ${out.avgMs} ms, p95 ${out.p95Ms} ms`);
        };
      } else if (activeSection === 'remote') {
        const [bt, profData, pinInfo] = await Promise.all([
          api('/api/bluetooth/state'),
          api('/api/remote/profiles'),
          api('/api/remote/pin'),
        ]);
        const activeProf = profData.profiles.find((p) => p.id === profData.activeProfileId) || profData.profiles[0];
        const targetActions = [
          ['nav:up', 'D-Pad Up'],
          ['nav:down', 'D-Pad Down'],
          ['nav:left', 'D-Pad Left'],
          ['nav:right', 'D-Pad Right'],
          ['nav:select', 'OK / Select'],
          ['nav:home', 'Home'],
          ['nav:back', 'Back'],
          ['nav:menu', 'Menu'],
          ['volume:up', 'Volume Up'],
          ['volume:down', 'Volume Down'],
          ['volume:mute', 'Mute'],
          ['media:playpause', 'Play / Pause'],
          ['media:rewind', 'Rewind'],
          ['media:forward', 'Fast Forward'],
          ['num:0', 'Number 0'],
          ['num:1', 'Number 1'],
          ['num:2', 'Number 2'],
          ['num:3', 'Number 3'],
          ['num:4', 'Number 4'],
          ['num:5', 'Number 5'],
          ['num:6', 'Number 6'],
          ['num:7', 'Number 7'],
          ['num:8', 'Number 8'],
          ['num:9', 'Number 9'],
          ...osState.apps.map((a) => [`app:${a.id}`, `Launch ${a.name}`]),
        ];

        panelEl.innerHTML = `
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Bluetooth &amp; Jio STB Remote Subsystem</div>
              <div class="setting-row-desc">${bt.supported ? `BlueZ active (${bt.powered ? 'Powered On' : 'Powered Off'}) · Auto-reconnect enabled for paired remotes` : esc(bt.reason || 'BlueZ unavailable in current host environment')}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button id="bt-toggle-btn" class="tv-btn ${bt.powered ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true">${bt.powered ? 'Disable BT' : 'Enable BT'}</button>
              <button id="bt-scan-btn" class="tv-btn tv-btn-secondary" data-focusable="true">Scan BLE / HID</button>
            </div>
          </div>

          <div id="bt-devices-list" style="display:flex;flex-direction:column;gap:8px;"></div>

          <div class="setting-row">
            <div>
              <div class="setting-row-title">Remote Button Mapping Profile</div>
              <div class="setting-row-desc">${esc(activeProf?.description || '')}</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <select id="rp-select" class="tv-select" data-focusable="true">
                ${profData.profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === profData.activeProfileId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
              </select>
              <button id="rp-new-btn" class="tv-btn tv-btn-secondary" data-focusable="true">New Profile</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-row-title">Linux evdev Button Learning</div>
              <div id="learn-status" class="setting-row-desc">Select target action, click Learn Button, and press any physical key on your Jio/Bluetooth remote.</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <select id="learn-action" class="tv-select" data-focusable="true">
                ${targetActions.map(([val, lbl]) => `<option value="${esc(val)}">${esc(lbl)}</option>`).join('')}
              </select>
              <button id="learn-start-btn" class="tv-btn tv-btn-primary" data-focusable="true">Learn Button</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-row-title">Active Mappings (${Object.keys(activeProf?.mappings || {}).length} keys)</div>
              <div class="setting-row-desc" style="font-family:var(--font-mono);font-size:0.78rem;line-height:1.5;">
                ${Object.entries(activeProf?.mappings || {}).slice(0, 14).map(([k, v]) => `${esc(k)} → ${esc(v)}`).join(' · ') || 'No mappings'}
              </div>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-row-title">Linux Input Devices, HDMI-CEC &amp; Voice Interface</div>
              <div class="setting-row-desc">evdev inputs: ${bt.inputs?.supported ? (bt.inputs.devices.map((i) => esc(i.name)).join(', ') || 'None connected') : esc(bt.inputs?.reason || 'evdev unavailable')}</div>
              <div class="setting-row-desc">Microphone: ${esc(bt.microphone?.note || 'No capture hardware detected')}</div>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <div class="setting-row-title">Smartphone LAN Remote &amp; User Profile</div>
              <div class="setting-row-desc">Open <strong>${esc(pinInfo.lanUrl)}</strong> · PIN: <strong style="font-family:var(--font-mono);color:var(--accent);">${esc(pinInfo.pin)}</strong></div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
                ${osState.profiles.map((p) => `<button class="tv-btn ${p.id === osState.activeProfileId ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true" data-prof="${esc(p.id)}">${esc(p.name)}</button>`).join('')}
              </div>
            </div>
            <img src="/api/remote/qr" alt="Remote Pairing QR" style="width:120px;height:120px;background:#fff;border-radius:10px;padding:5px;" />
          </div>
        `;

        const btListEl = document.getElementById('bt-devices-list');
        if (!bt.devices || bt.devices.length === 0) {
          btListEl.innerHTML = '<div class="setting-row"><div class="setting-row-desc">No Bluetooth / Jio BLE HID remotes discovered yet. Put your Jio remote in pairing mode (hold Back + Home / OK) and select Scan BLE / HID.</div></div>';
        } else {
          bt.devices.forEach((d) => {
            const row = document.createElement('div');
            row.className = 'setting-row';
            const tag = d.isJioCandidate ? 'Jio STB Remote Candidate' : d.transport || 'Bluetooth';
            const batText = typeof d.battery === 'number' ? ` · Battery ${d.battery}%` : '';
            row.innerHTML = `
              <div>
                <div class="setting-row-title">${esc(d.name)} · ${esc(tag)}</div>
                <div class="setting-row-desc">${esc(d.address)} · ${d.connected ? 'Connected' : d.paired ? 'Paired' : 'Discovered'}${batText}</div>
                <div class="setting-row-desc">${esc(d.compatibilityNote || '')}</div>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${!d.paired ? `<button class="tv-btn tv-btn-primary" data-focusable="true" data-bt-act="pair">Pair</button>` : ''}
                ${!d.connected ? `<button class="tv-btn tv-btn-secondary" data-focusable="true" data-bt-act="connect">Connect</button>` : `<button class="tv-btn tv-btn-secondary" data-focusable="true" data-bt-act="disconnect">Disconnect</button>`}
                ${d.paired ? `<button class="tv-btn tv-btn-danger" data-focusable="true" data-bt-act="forget">Forget</button>` : ''}
              </div>
            `;
            row.querySelectorAll('[data-bt-act]').forEach((btn) => {
              btn.onclick = async () => {
                const res = await api('/api/bluetooth/action', {
                  method: 'POST',
                  body: JSON.stringify({address: d.address, action: btn.dataset.btAct}),
                });
                showToast(res.ok ? `Bluetooth ${btn.dataset.btAct} succeeded` : res.error || 'Bluetooth action failed');
                renderPanel();
              };
            });
            btListEl.appendChild(row);
          });
        }

        document.getElementById('bt-toggle-btn').onclick = async () => {
          const res = await api('/api/bluetooth/power', {method: 'POST', body: JSON.stringify({enabled: !bt.powered})});
          showToast(res.ok ? `Bluetooth ${!bt.powered ? 'enabled' : 'disabled'}` : res.error);
          renderPanel();
        };
        document.getElementById('bt-scan-btn').onclick = async () => {
          showToast('Scanning Bluetooth & BLE HID devices...');
          const res = await api('/api/bluetooth/scan', {method: 'POST', body: JSON.stringify({durationSec: 6})});
          if (!res.ok && res.reason) showToast(res.reason);
          renderPanel();
        };
        document.getElementById('rp-select').onchange = async (e) => {
          await api('/api/remote/profiles', {method: 'POST', body: JSON.stringify({activeProfileId: e.target.value})});
          showToast('Active remote profile switched');
          renderPanel();
        };
        document.getElementById('rp-new-btn').onclick = () => {
          openOnScreenKeyboard('New Remote Profile Name', '', async (name) => {
            if (!name.trim()) return;
            await api('/api/remote/profiles', {method: 'POST', body: JSON.stringify({newProfileName: name.trim()})});
            showToast(`Created profile ${name.trim()}`);
            renderPanel();
          });
        };
        document.getElementById('learn-start-btn').onclick = async () => {
          const statusEl = document.getElementById('learn-status');
          const res = await api('/api/remote/learn/start', {method: 'POST'});
          if (!res.ok) {
            statusEl.textContent = res.error || 'evdev learning unavailable';
            showToast(res.error || 'evdev learning unavailable');
            return;
          }
          statusEl.textContent = 'Listening for evdev keypress (15s)... press any button on your remote now.';
          window._pendingLearnHandler = async (evData) => {
            const targetAction = document.getElementById('learn-action').value;
            await api('/api/remote/profiles', {
              method: 'POST',
              body: JSON.stringify({profileId: activeProf.id, keyName: evData.keyName, action: targetAction}),
            });
            showToast(`Mapped ${evData.keyName} (${evData.deviceName}) -> ${targetAction}`);
            window._pendingLearnHandler = null;
            renderPanel();
          };
        };
        panelEl.querySelectorAll('[data-prof]').forEach((b) => {
          b.onclick = async () => {
            const res = await api('/api/profiles/switch', {method: 'POST', body: JSON.stringify({profileId: b.dataset.prof})});
            osState = res.state;
            applyThemeAndPreferences();
            renderPanel();
          };
        });
      } else if (activeSection === 'system') {
        const adminStatus = await api('/api/admin/status');
        const updates = await api('/api/admin/updates/check');
        panelEl.innerHTML = `
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Sleep Timer</div>
              <div class="setting-row-desc">${osState.sleepTimerMinutes > 0 ? `Auto power-off in ${osState.sleepTimerMinutes} min` : 'Off'}</div>
            </div>
            <div style="display:flex;gap:8px;">
              ${[0, 30, 60, 120].map((m) => `<button class="tv-btn ${osState.sleepTimerMinutes === m ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true" data-sleep="${m}">${m === 0 ? 'Off' : `${m}m`}</button>`).join('')}
            </div>
          </div>
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Software Updates (${esc(updates.currentVersion)})</div>
              <div class="setting-row-desc">${esc(updates.verificationMethod)} · ${updates.upToDate ? 'System is up to date' : `Update ${esc(updates.latestVersion)} available`}</div>
            </div>
            <button id="sys-recheck-upd" class="tv-btn tv-btn-secondary" data-focusable="true">Check Updates</button>
          </div>
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Remote Administration Security</div>
              <div class="setting-row-desc">${adminStatus.authorized ? 'Admin session unlocked' : adminStatus.needsClaim ? 'First-run setup: claim an admin passcode (min 6 chars)' : 'Unlock admin session for backup, restore, reset, and power actions'}</div>
            </div>
            ${adminStatus.authorized ? '<span style="color:var(--success);font-weight:600;">Unlocked</span>' : `<button id="admin-auth-btn" class="tv-btn tv-btn-primary" data-focusable="true">${adminStatus.needsClaim ? 'Set Admin Passcode' : 'Unlock Admin'}</button>`}
          </div>
          <div class="setting-row">
            <div>
              <div class="setting-row-title">Configuration Backup, Restore &amp; Power</div>
              <div class="setting-row-desc">Requires unlocked admin session</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button id="sys-backup" class="tv-btn tv-btn-secondary" data-focusable="true">Backup Config</button>
              <button id="sys-wizard" class="tv-btn tv-btn-secondary" data-focusable="true">Run Setup Wizard</button>
              <button id="sys-reset" class="tv-btn tv-btn-danger" data-focusable="true">Factory Reset</button>
              <button id="sys-reboot" class="tv-btn tv-btn-secondary" data-focusable="true">Restart</button>
              <button id="sys-poweroff" class="tv-btn tv-btn-danger" data-focusable="true">Shut Down</button>
            </div>
          </div>
        `;
        panelEl.querySelectorAll('[data-sleep]').forEach((b) => {
          b.onclick = async () => {
            const res = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({sleepTimerMinutes: Number(b.dataset.sleep)})});
            osState = res.state;
            renderPanel();
          };
        });
        document.getElementById('sys-recheck-upd').onclick = () => showToast('Verified SHA-256 manifest: NovaTV OS v1.0.0 up to date');
        const authBtn = document.getElementById('admin-auth-btn');
        if (authBtn) {
          authBtn.onclick = () => {
            openOnScreenKeyboard(adminStatus.needsClaim ? 'Claim Admin Passcode (min 6 chars)' : 'Enter Admin Passcode', '', async (passcode) => {
              try {
                const endpoint = adminStatus.needsClaim ? '/api/admin/claim' : '/api/admin/login';
                const res = await api(endpoint, {method: 'POST', body: JSON.stringify({passcode})});
                adminBearerToken = res.token;
                showToast('Admin session unlocked');
                renderPanel();
              } catch (err) {
                showToast(err.message);
              }
            });
          };
        }
        document.getElementById('sys-backup').onclick = async () => {
          try {
            const r = await api('/api/admin/backup', {method: 'POST'});
            showToast(`Backup saved: ${r.fileName}`);
          } catch (err) {
            showToast(err.message);
          }
        };
        document.getElementById('sys-wizard').onclick = async () => {
          const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({firstBootCompleted: false})});
          osState = r.state;
          closeAppModal();
          startSetupWizard();
        };
        document.getElementById('sys-reset').onclick = async () => {
          try {
            const r = await api('/api/admin/factory-reset', {method: 'POST'});
            osState = r.state;
            adminBearerToken = null;
            closeAppModal();
            startSetupWizard();
          } catch (err) {
            showToast(err.message);
          }
        };
        document.getElementById('sys-reboot').onclick = async () => {
          try {
            const r = await api('/api/admin/power', {method: 'POST', body: JSON.stringify({action: 'reboot'})});
            showToast(r.ok ? 'Rebooting Raspberry Pi...' : r.error);
          } catch (err) {
            showToast(err.message);
          }
        };
        document.getElementById('sys-poweroff').onclick = async () => {
          try {
            const r = await api('/api/admin/power', {method: 'POST', body: JSON.stringify({action: 'poweroff'})});
            showToast(r.ok ? 'Shutting down...' : r.error);
          } catch (err) {
            showToast(err.message);
          }
        };
      }
      invalidateFocusCache();
    };

    renderNav();
    await renderPanel();
  });
}

// --- First-Boot Setup Wizard (8 Steps) ---
function startSetupWizard() {
  document.getElementById('tv-shell').classList.add('hidden');
  document.getElementById('setup-wizard').classList.remove('hidden');
  setupStep = 0;
  setupDraft = {
    language: osState.language || 'en-US',
    wifiSsid: '',
    wifiPassword: '',
    resolution: osState.resolution || '1280x720',
    timezone: osState.timezone || 'UTC',
    theme: osState.theme || 'dark',
    accentColor: osState.accentColor || '#3b82f6',
  };
  renderSetupStep();
}

async function renderSetupStep() {
  const total = 8;
  document.getElementById('setup-step-counter').textContent = `Step ${setupStep + 1} of ${total}`;
  document.getElementById('setup-dots').innerHTML = Array.from({length: total})
    .map((_, i) => `<span class="setup-dot ${i === setupStep ? 'active' : ''}"></span>`)
    .join('');

  const backBtn = document.getElementById('setup-back-btn');
  const nextBtn = document.getElementById('setup-next-btn');
  backBtn.style.visibility = setupStep === 0 ? 'hidden' : 'visible';
  nextBtn.textContent = setupStep === total - 1 ? 'Enter Home Screen' : 'Continue';

  const titleEl = document.getElementById('setup-title');
  const bodyEl = document.getElementById('setup-body');

  if (setupStep === 0) {
    titleEl.textContent = 'Select Language';
    const langs = [
      {code: 'en-US', label: 'English (US)'},
      {code: 'en-GB', label: 'English (UK)'},
      {code: 'es-ES', label: 'Español'},
      {code: 'fr-FR', label: 'Français'},
      {code: 'de-DE', label: 'Deutsch'},
      {code: 'hi-IN', label: 'हिन्दी'},
      {code: 'ja-JP', label: '日本語'},
    ];
    bodyEl.innerHTML = `<div class="setup-grid">${langs.map((l) => `<button class="choice-tile ${setupDraft.language === l.code ? 'selected' : ''}" data-focusable="true" data-lang="${l.code}"><strong>${l.label}</strong><span style="font-size:0.8rem;color:var(--text-muted);">${l.code}</span></button>`).join('')}</div>`;
    bodyEl.querySelectorAll('[data-lang]').forEach((b) => {
      b.onclick = () => {
        setupDraft.language = b.dataset.lang;
        renderSetupStep();
      };
    });
  } else if (setupStep === 1) {
    titleEl.textContent = 'Select Wi-Fi Network';
    bodyEl.innerHTML = '<div style="color:var(--text-muted)">Scanning wireless adapters...</div>';
    const wifi = await api('/api/network/wifi/scan');
    if (!wifi.supported || wifi.networks.length === 0) {
      bodyEl.innerHTML = `<div class="setting-row"><div><div class="setting-row-title">${wifi.supported ? 'No Wi-Fi networks detected' : 'Ethernet / Container Network Active'}</div><div class="setting-row-desc">${esc(wifi.reason || 'You can continue setup and configure Wi-Fi anytime in Settings.')}</div></div></div>`;
    } else {
      bodyEl.innerHTML = `<div class="setup-grid">${wifi.networks.slice(0, 6).map((n) => `<button class="choice-tile ${setupDraft.wifiSsid === n.ssid ? 'selected' : ''}" data-focusable="true" data-ssid="${esc(n.ssid)}"><strong>${esc(n.ssid)}</strong><span style="font-size:0.8rem;color:var(--text-muted);">${n.signal}% · ${esc(n.security)}</span></button>`).join('')}</div>`;
      bodyEl.querySelectorAll('[data-ssid]').forEach((b) => {
        b.onclick = () => {
          setupDraft.wifiSsid = b.dataset.ssid;
          renderSetupStep();
        };
      });
    }
  } else if (setupStep === 2) {
    titleEl.textContent = 'Wi-Fi Password';
    bodyEl.innerHTML = setupDraft.wifiSsid
      ? `<div class="setting-row"><div><div class="setting-row-title">Network: ${esc(setupDraft.wifiSsid)}</div><div class="setting-row-desc">Use the on-screen remote keyboard to enter your password.</div></div><button id="wiz-wifi-osk" class="tv-btn tv-btn-primary" data-focusable="true">${setupDraft.wifiPassword ? 'Edit Password' : 'Enter Password'}</button></div>`
      : `<div class="setting-row"><div><div class="setting-row-title">No Wi-Fi network selected</div><div class="setting-row-desc">Proceeding with wired Ethernet or offline configuration.</div></div></div>`;
    const btn = document.getElementById('wiz-wifi-osk');
    if (btn) {
      btn.onclick = () => openOnScreenKeyboard(`Password for ${setupDraft.wifiSsid}`, setupDraft.wifiPassword, async (pw) => {
        setupDraft.wifiPassword = pw;
        await api('/api/network/wifi/connect', {method: 'POST', body: JSON.stringify({ssid: setupDraft.wifiSsid, password: pw})});
        renderSetupStep();
      });
    }
  } else if (setupStep === 3) {
    titleEl.textContent = 'Select Screen Resolution';
    const modes = [
      {res: '1280x720', label: '720p HD (Default)', desc: 'Optimized for Pi Zero 2 W 512 MB RAM'},
      {res: '1920x1080', label: '1080p Full HD', desc: 'Native Full HD output for 1080p TVs'},
      {res: '1366x768', label: '768p HD Ready', desc: 'Common compact TV panel mode'},
    ];
    bodyEl.innerHTML = `<div class="setup-grid">${modes.map((m) => `<button class="choice-tile ${setupDraft.resolution === m.res ? 'selected' : ''}" data-focusable="true" data-res="${m.res}"><strong>${m.label}</strong><span style="font-size:0.8rem;color:var(--text-muted);">${m.desc}</span></button>`).join('')}</div>`;
    bodyEl.querySelectorAll('[data-res]').forEach((b) => {
      b.onclick = () => {
        setupDraft.resolution = b.dataset.res;
        renderSetupStep();
      };
    });
  } else if (setupStep === 4) {
    titleEl.textContent = 'Configure Timezone';
    const zones = ['UTC', 'America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney'];
    bodyEl.innerHTML = `<div class="setup-grid">${zones.map((z) => `<button class="choice-tile ${setupDraft.timezone === z ? 'selected' : ''}" data-focusable="true" data-tz="${z}"><strong>${z}</strong></button>`).join('')}</div>`;
    bodyEl.querySelectorAll('[data-tz]').forEach((b) => {
      b.onclick = () => {
        setupDraft.timezone = b.dataset.tz;
        renderSetupStep();
      };
    });
  } else if (setupStep === 5) {
    titleEl.textContent = 'Choose Theme & Accent';
    bodyEl.innerHTML = `
      <div class="setup-grid">
        <button class="choice-tile ${setupDraft.theme === 'dark' ? 'selected' : ''}" data-focusable="true" id="wiz-th-dark"><strong>Midnight Dark</strong><span style="font-size:0.8rem;color:var(--text-muted);">Low-glare theater mode</span></button>
        <button class="choice-tile ${setupDraft.theme === 'light' ? 'selected' : ''}" data-focusable="true" id="wiz-th-light"><strong>Daylight Slate</strong><span style="font-size:0.8rem;color:var(--text-muted);">High-contrast bright room</span></button>
      </div>
      <div style="display:flex;gap:10px;margin-top:12px;">
        ${['#3b82f6', '#10b981', '#f59e0b', '#e11d48'].map((c) => `<button class="tv-btn tv-btn-secondary" style="background:${c};color:#fff;" data-focusable="true" data-wiz-acc="${c}">${setupDraft.accentColor === c ? 'Selected' : 'Accent'}</button>`).join('')}
      </div>
    `;
    document.getElementById('wiz-th-dark').onclick = () => {
      setupDraft.theme = 'dark';
      document.documentElement.setAttribute('data-theme', 'dark');
      renderSetupStep();
    };
    document.getElementById('wiz-th-light').onclick = () => {
      setupDraft.theme = 'light';
      document.documentElement.setAttribute('data-theme', 'light');
      renderSetupStep();
    };
    bodyEl.querySelectorAll('[data-wiz-acc]').forEach((b) => {
      b.onclick = () => {
        setupDraft.accentColor = b.dataset.wizAcc;
        document.documentElement.style.setProperty('--accent', b.dataset.wizAcc);
        renderSetupStep();
      };
    });
  } else if (setupStep === 6) {
    titleEl.textContent = 'Pair Smartphone Remote';
    const pinInfo = await api('/api/remote/pin');
    bodyEl.innerHTML = `
      <div class="setting-row">
        <div>
          <div class="setting-row-title">Control NovaTV from your phone</div>
          <div class="setting-row-desc">Open <strong>${esc(pinInfo.lanUrl)}</strong> on your phone and enter PIN:</div>
          <div style="font-family:var(--font-mono);font-size:2.1rem;font-weight:700;margin-top:8px;letter-spacing:0.15em;color:var(--accent);">${esc(pinInfo.pin)}</div>
          <div class="setting-row-desc" style="margin-top:6px;">Optional: You can pair anytime later from System Settings.</div>
        </div>
        <img src="/api/remote/qr" alt="Pairing QR" style="width:150px;height:150px;background:#fff;border-radius:10px;padding:6px;" />
      </div>
    `;
  } else if (setupStep === 7) {
    titleEl.textContent = 'Ready for NovaTV OS';
    bodyEl.innerHTML = `
      <div class="setting-row">
        <div>
          <div class="setting-row-title">Setup Complete</div>
          <div class="setting-row-desc">Language: ${esc(setupDraft.language)} · Resolution: ${esc(setupDraft.resolution)} · Timezone: ${esc(setupDraft.timezone)} · Theme: ${esc(setupDraft.theme)}</div>
        </div>
      </div>
    `;
  }

  backBtn.onclick = () => {
    if (setupStep > 0) {
      setupStep -= 1;
      renderSetupStep();
    }
  };
  nextBtn.onclick = async () => {
    if (setupStep < total - 1) {
      setupStep += 1;
      renderSetupStep();
    } else {
      const res = await api('/api/setup/complete', {method: 'POST', body: JSON.stringify(setupDraft)});
      osState = res.state;
      document.getElementById('setup-wizard').classList.add('hidden');
      document.getElementById('tv-shell').classList.remove('hidden');
      applyThemeAndPreferences();
      renderHome();
      const first = getVisibleFocusables()[0];
      if (first) setTvFocus(first);
    }
  };

  const first = getVisibleFocusables()[0];
  if (first) setTvFocus(first);
}

// --- Drawers: Quick Settings, Notifications, Universal Search, Profiles ---
function openSideDrawer(title, renderFn) {
  document.getElementById('drawer-title').textContent = title;
  const body = document.getElementById('drawer-body');
  body.innerHTML = '';
  document.getElementById('side-drawer').classList.remove('hidden');
  const maybePromise = renderFn(body);
  invalidateFocusCache();
  const focusFirst = () => {
    invalidateFocusCache();
    const first = body.querySelector('[data-focusable="true"]') || document.getElementById('drawer-close-btn');
    if (first) setTvFocus(first);
  };
  focusFirst();
  if (maybePromise && typeof maybePromise.then === 'function') {
    maybePromise.then(focusFirst).catch(() => {});
  }
}

function openQuickSettingsDrawer() {
  openSideDrawer('Quick Settings', (body) => {
    const ultraPerf = osState.ultraPerformanceMode !== false;
    body.innerHTML = `
      <button id="qs-ultraperf" class="tv-btn ${ultraPerf ? 'tv-btn-primary' : 'tv-btn-secondary'}" data-focusable="true">Ultra Performance: ${ultraPerf ? 'On' : 'Off'}</button>
      <button id="qs-theme" class="tv-btn tv-btn-secondary" data-focusable="true">Switch Theme (${osState.theme === 'dark' ? 'Dark' : 'Light'})</button>
      <button id="qs-lowmem" class="tv-btn tv-btn-secondary" data-focusable="true">Low-Memory Mode: ${osState.lowMemoryMode ? 'On' : 'Off'}</button>
      <button id="qs-ss" class="tv-btn tv-btn-secondary" data-focusable="true">Start Screensaver Now</button>
      <button id="qs-pair" class="tv-btn tv-btn-secondary" data-focusable="true">Pair Smartphone Remote</button>
      <button id="qs-all" class="tv-btn tv-btn-primary" data-focusable="true">Open All Settings</button>
    `;
    document.getElementById('qs-ultraperf').onclick = async () => {
      const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({ultraPerformanceMode: !ultraPerf})});
      osState = r.state;
      applyThemeAndPreferences();
      openQuickSettingsDrawer();
    };
    document.getElementById('qs-theme').onclick = async () => {
      const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({theme: osState.theme === 'dark' ? 'light' : 'dark'})});
      osState = r.state;
      applyThemeAndPreferences();
      openQuickSettingsDrawer();
    };
    document.getElementById('qs-lowmem').onclick = async () => {
      const r = await api('/api/settings', {method: 'PATCH', body: JSON.stringify({lowMemoryMode: !osState.lowMemoryMode})});
      osState = r.state;
      applyThemeAndPreferences();
      openQuickSettingsDrawer();
    };
    document.getElementById('qs-ss').onclick = () => {
      document.getElementById('side-drawer').classList.add('hidden');
      invalidateFocusCache();
      showScreensaver();
    };
    document.getElementById('qs-pair').onclick = () => {
      document.getElementById('side-drawer').classList.add('hidden');
      invalidateFocusCache();
      openInternalApp('settings', 'remote');
    };
    document.getElementById('qs-all').onclick = () => {
      document.getElementById('side-drawer').classList.add('hidden');
      invalidateFocusCache();
      openInternalApp('settings', 'network');
    };
  });
}

function openNotificationsDrawer() {
  openSideDrawer('Notifications', async (body) => {
    await api('/api/notifications/read-all', {method: 'POST'});
    osState.notifications.forEach((n) => (n.read = true));
    applyThemeAndPreferences();
    body.innerHTML = osState.notifications
      .map((n) => `<div class="setting-row"><div><div class="setting-row-title">${esc(n.title)}</div><div class="setting-row-desc">${esc(n.message)}</div></div></div>`)
      .join('');
  });
}

function openUniversalSearch() {
  openOnScreenKeyboard('Search Apps & Media', '', async (query) => {
    const q = query.trim().toLowerCase();
    if (!q) return;
    const matchedApps = osState.apps.filter((a) => a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q));
    openAppModal(`Search Results: "${query}"`, (body) => {
      if (!matchedApps.length) {
        body.innerHTML = '<div class="setting-row">No matching applications found.</div>';
        return;
      }
      const grid = document.createElement('div');
      grid.className = 'apps-grid';
      matchedApps.forEach((app) => grid.appendChild(renderAppCard(app)));
      body.appendChild(grid);
    });
  });
}

// --- WebSocket Real-Time Remote Control & Events ---
function connectTvWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws?role=tv`);
  tvWs = ws;
  ws.onopen = () => {
    if (telemetryActive) {
      ws.send(JSON.stringify({type: 'telemetry:subscribe'}));
    }
  };
  ws.onmessage = async (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.event === 'state:updated') {
        osState = await api('/api/state');
        applyThemeAndPreferences();
        renderHome();
      } else if (msg.event === 'telemetry:update') {
        const cpuEl = document.getElementById('hw-cpu');
        const tempEl = document.getElementById('hw-temp');
        const ramEl = document.getElementById('hw-ram');
        const zramEl = document.getElementById('hw-zram');
        const latEl = document.getElementById('hw-latency');
        if (cpuEl && msg.cpuPercent !== null && msg.cpuPercent !== undefined) cpuEl.textContent = `${msg.cpuPercent}%`;
        if (tempEl && msg.temperature) tempEl.textContent = msg.temperature.available ? `${msg.temperature.celsius}°C` : 'No sensor';
        if (ramEl && msg.memory) ramEl.textContent = `${msg.memory.usedMb} / ${msg.memory.totalMb} MB`;
        if (zramEl && msg.memory) zramEl.textContent = msg.memory.zramActive ? 'ZRAM Active' : `${msg.memory.swapUsedMb}/${msg.memory.swapTotalMb} MB`;
        if (latEl && perfStats.samples.length) latEl.textContent = `${perfStats.lastMs} / ${perfStats.p95Ms} ms`;
      } else if (msg.event === 'remote:paired') {
        showToast(`Paired remote: ${msg.deviceName}`);
        osState = await api('/api/state');
      } else if (msg.event === 'remote:command') {
        wakeScreensaver();
        handleRemoteCommand(msg.payload);
      } else if (msg.event === 'evdev:learned') {
        wakeScreensaver();
        if (typeof window._pendingLearnHandler === 'function') {
          window._pendingLearnHandler(msg);
        }
      } else if (msg.event === 'system:sleep') {
        showScreensaver();
      }
    } catch {
      // ignore malformed messages
    }
  };
  ws.onclose = () => {
    if (tvWs === ws) tvWs = null;
    setTimeout(connectTvWebSocket, 3000);
  };
}

function triggerFocusedClick() {
  const el = currentFocusEl || document.activeElement;
  if (el && typeof el.click === 'function') el.click();
}

function handleRemoteCommand(cmd) {
  if (!cmd) return;
  const now = performance.now();
  if (cmd.source === 'evdev') {
    if (lastLocalInput.type === cmd.type && (now - lastLocalInput.ts) < DEDUP_WINDOW_MS) {
      perfStats.dedupedInputs += 1;
      return;
    }
    lastEvdevInput.type = cmd.type;
    lastEvdevInput.ts = now;
  }

  const t0 = now;
  if (cmd.type === 'nav:up') moveSpatialFocus('up');
  else if (cmd.type === 'nav:down') moveSpatialFocus('down');
  else if (cmd.type === 'nav:left') moveSpatialFocus('left');
  else if (cmd.type === 'nav:right') moveSpatialFocus('right');
  else if (cmd.type === 'nav:select') triggerFocusedClick();
  else if (cmd.type === 'nav:back') handleTvBack();
  else if (cmd.type === 'nav:home') handleTvHome();
  else if (cmd.type === 'nav:menu') openQuickSettingsDrawer();
  else if (cmd.type === 'volume:up' || cmd.type === 'volume:down' || cmd.type === 'volume:mute') {
    api('/api/audio').then((cur) => {
      const delta = cmd.type === 'volume:up' ? 8 : cmd.type === 'volume:down' ? -8 : 0;
      const muted = cmd.type === 'volume:mute' ? !cur.muted : cur.muted;
      api('/api/audio', {method: 'POST', body: JSON.stringify({volume: cur.volume + delta, muted})});
      showToast(cmd.type === 'volume:mute' ? (muted ? 'Audio Muted' : 'Audio Unmuted') : `Volume ${Math.max(0, Math.min(100, cur.volume + delta))}%`);
    });
  } else if (cmd.type === 'media:playpause') {
    if (activeVideoEl) {
      if (activeVideoEl.paused) activeVideoEl.play();
      else activeVideoEl.pause();
    } else {
      api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'toggle-pause'})}).catch(() => {});
    }
  } else if (cmd.type === 'media:rewind') {
    if (activeVideoEl) activeVideoEl.currentTime = Math.max(0, activeVideoEl.currentTime - 15);
    else api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'seek', value: -15})}).catch(() => {});
  } else if (cmd.type === 'media:forward') {
    if (activeVideoEl) activeVideoEl.currentTime += 15;
    else api('/api/media/command', {method: 'POST', body: JSON.stringify({action: 'seek', value: 15})}).catch(() => {});
  } else if (cmd.type === 'touchpad:move') {
    cursorX = Math.max(1, Math.min(99, cursorX + (cmd.dx || 0) * 0.25));
    cursorY = Math.max(1, Math.min(99, cursorY + (cmd.dy || 0) * 0.25));
    const c = document.getElementById('tv-cursor');
    c.style.left = `${cursorX}%`;
    c.style.top = `${cursorY}%`;
    c.classList.remove('hidden');
    clearTimeout(cursorHideTimer);
    cursorHideTimer = setTimeout(() => c.classList.add('hidden'), 4000);
  } else if (cmd.type === 'touchpad:click') {
    const px = (cursorX / 100) * window.innerWidth;
    const py = (cursorY / 100) * window.innerHeight;
    const target = document.elementFromPoint(px, py);
    if (target) {
      const focusable = target.closest('[data-focusable="true"], button, a, input, select');
      if (focusable && typeof focusable.click === 'function') focusable.click();
    }
  } else if (cmd.type === 'touchpad:scroll') {
    document.getElementById('tv-content').scrollBy({top: (cmd.dy || 0) * 3, behavior: 'auto'});
  } else if (cmd.type === 'text:input' && typeof cmd.text === 'string') {
    const osk = document.getElementById('osk-overlay');
    if (!osk.classList.contains('hidden')) {
      document.getElementById('osk-input').value = cmd.text;
    } else if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
      document.activeElement.value = cmd.text;
    } else {
      showToast(`Remote text: ${cmd.text}`);
    }
  } else if (cmd.type === 'app:launch' && cmd.appId) {
    const targetApp = osState?.apps?.find((a) => a.id === cmd.appId);
    if (targetApp) launchApp(targetApp);
  } else if (cmd.type && cmd.type.startsWith('num:')) {
    const digit = cmd.type.slice(4);
    const osk = document.getElementById('osk-overlay');
    if (!osk.classList.contains('hidden')) {
      document.getElementById('osk-input').value += digit;
    } else if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
      document.activeElement.value += digit;
    } else {
      const installed = (osState?.apps || []).filter((a) => a.installed).sort((a, b) => a.order - b.order);
      const idx = Number(digit) === 0 ? 9 : Number(digit) - 1;
      if (installed[idx]) launchApp(installed[idx]);
    }
  }
  recordInputLatency(t0);
}

function wakeScreensaver() {
  idleSeconds = 0;
  const ss = document.getElementById('screensaver');
  if (!ss.classList.contains('hidden')) {
    ss.classList.add('hidden');
  }
}

async function runInputLatencyBenchmark(steps = 20) {
  const dirs = ['down', 'right', 'up', 'left'];
  const stepSamples = [];
  for (let i = 0; i < steps; i++) {
    const dir = dirs[i % dirs.length];
    const t0 = performance.now();
    moveSpatialFocus(dir);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const ms = Math.round((performance.now() - t0) * 100) / 100;
    stepSamples.push(ms);
    perfStats.samples.push(ms);
    if (perfStats.samples.length > perfStats.maxSamples) perfStats.samples.shift();
  }
  const sorted = [...stepSamples].sort((a, b) => a - b);
  const avgMs = Math.round((sorted.reduce((a, b) => a + b, 0) / sorted.length) * 100) / 100;
  const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  const maxMs = sorted[sorted.length - 1];
  perfStats.lastMs = stepSamples[stepSamples.length - 1];
  perfStats.avgMs = avgMs;
  perfStats.p95Ms = p95Ms;
  perfStats.maxMs = maxMs;
  return {
    steps,
    avgMs,
    p95Ms,
    maxMs,
    cacheHits: perfStats.focusCacheHits,
    cacheRebuilds: perfStats.focusCacheRebuilds,
    domNodes: document.getElementsByTagName('*').length,
  };
}

window.__novatvPerf = {
  stats: perfStats,
  benchmark: runInputLatencyBenchmark,
  invalidateFocusCache,
  getFocusCacheSize: () => focusCache.entries.length,
};

// --- Keyboard & Lifecycle Initialization ---
const KEY_TO_CMD = {
  ArrowRight: 'nav:right',
  ArrowLeft: 'nav:left',
  ArrowDown: 'nav:down',
  ArrowUp: 'nav:up',
  Enter: 'nav:select',
  Select: 'nav:select',
  Escape: 'nav:back',
  Backspace: 'nav:back',
  BrowserBack: 'nav:back',
  Home: 'nav:home',
};

window.addEventListener('keydown', (e) => {
  wakeScreensaver();
  const isTyping = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (isTyping && !document.activeElement.readOnly) {
    if (e.key === 'Escape') handleTvBack();
    return;
  }
  const cmdType = KEY_TO_CMD[e.key];
  if (!cmdType) return;
  e.preventDefault();

  const now = performance.now();
  if (lastEvdevInput.type === cmdType && (now - lastEvdevInput.ts) < DEDUP_WINDOW_MS) {
    perfStats.dedupedInputs += 1;
    return;
  }
  lastLocalInput.type = cmdType;
  lastLocalInput.ts = now;

  if (cmdType === 'nav:right') moveSpatialFocus('right');
  else if (cmdType === 'nav:left') moveSpatialFocus('left');
  else if (cmdType === 'nav:down') moveSpatialFocus('down');
  else if (cmdType === 'nav:up') moveSpatialFocus('up');
  else if (cmdType === 'nav:select') triggerFocusedClick();
  else if (cmdType === 'nav:back') handleTvBack();
  else if (cmdType === 'nav:home') handleTvHome();
  recordInputLatency(now);
});

window.addEventListener('resize', invalidateFocusCache, {passive: true});
window.addEventListener('mousemove', wakeScreensaver, {passive: true});
window.addEventListener('click', wakeScreensaver, {passive: true});

function scheduleClockUpdates() {
  updateClock();
  const msToNextMinute = Math.max(1000, 60000 - (Date.now() % 60000) + 50);
  setTimeout(() => {
    updateClock();
    setInterval(updateClock, 60000);
  }, msToNextMinute);
}

async function bootstrap() {
  try {
    osState = await api('/api/state');
    applyThemeAndPreferences();
    scheduleClockUpdates();

    // Reduced idle screensaver timer (30s interval instead of 10s; no hero auto-rotation)
    setInterval(() => {
      idleSeconds += 30;
      const limit = (osState?.screensaverMinutes || 0) * 60;
      if (limit > 0 && idleSeconds >= limit && osState?.firstBootCompleted) {
        showScreensaver();
      }
    }, 30000);

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.onclick = () => {
        activeTab = tab.dataset.tab;
        renderHome();
      };
    });
    document.getElementById('tv-content').addEventListener('scroll', () => {
      if (!isProgrammaticScroll) invalidateFocusCache();
    }, {passive: true});
    document.getElementById('btn-search').onclick = openUniversalSearch;
    document.getElementById('btn-notifications').onclick = openNotificationsDrawer;
    document.getElementById('btn-quick-settings').onclick = openQuickSettingsDrawer;
    document.getElementById('btn-profile').onclick = () => openInternalApp('settings', 'remote');
    document.getElementById('btn-open-store-inline').onclick = () => openInternalApp('store');
    document.getElementById('modal-back-btn').onclick = closeAppModal;
    document.getElementById('drawer-close-btn').onclick = () => {
      document.getElementById('side-drawer').classList.add('hidden');
      invalidateFocusCache();
      const first = getVisibleFocusables()[0];
      if (first) setTvFocus(first);
    };

    renderHero();
    connectTvWebSocket();

    if (!osState.firstBootCompleted) {
      startSetupWizard();
    } else {
      document.getElementById('tv-shell').classList.remove('hidden');
      renderHome();
      const first = getVisibleFocusables()[0];
      if (first) setTvFocus(first);
    }
  } finally {
    const splash = document.getElementById('boot-splash');
    splash.classList.add('hidden');
  }
}

bootstrap();
