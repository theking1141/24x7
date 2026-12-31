/* ==========================================================================
   Портал заявок Zammad — основная логика (Vanilla JS, без сборщиков)
   --------------------------------------------------------------------------
   Подключение на странице компании:
     <script src="config.js"></script>          ← window.COMPANY_CONFIG
     <script src="../../assets/app.js"></script>
   Вся связь с Zammad идёт ТОЛЬКО через Cloudflare Worker (config.workerUrl).
   Секретов (API-токенов) в этом коде нет и быть не должно.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
   * 1. Конфигурация компании и значения по умолчанию
   * ------------------------------------------------------------------ */

  var CFG = window.COMPANY_CONFIG || {};

  // URL воркера: пустая строка = тот же origin (используется в локальном демо)
  var WORKER_URL = String(CFG.workerUrl == null ? '' : CFG.workerUrl).replace(/\/+$/, '');

  var COMPANY_NAME = CFG.companyName || 'Компания';
  var ORG_ID = CFG.organizationId;

  // Настройки с разумными значениями по умолчанию (можно переопределить в config.js)
  var POLL_INTERVAL = Number(CFG.pollInterval) > 0 ? Number(CFG.pollInterval) : 15000; // мс
  var CHUNK_SIZE_MB = Number(CFG.chunkSizeMB) > 0 ? Number(CFG.chunkSizeMB) : 45;      // размер чанка
  var MAX_TOTAL_MB = Number(CFG.maxTotalMB) > 0 ? Number(CFG.maxTotalMB) : 500;        // лимит на заявку
  var MAX_FILE_MB = Number(CFG.maxFileMB) > 0 ? Number(CFG.maxFileMB) : 100;           // лимит на файл
  var BRANCHES = Array.isArray(CFG.branches) ? CFG.branches : [];
  var GROUP = CFG.group || null; // необязательно: имя/ID группы Zammad (иначе группа по умолчанию воркера)

  var CATEGORIES = ['Инцидент', 'Запрос', 'Консультация'];

  // Статусы Zammad → человекочитаемые подписи
  var STATUS_MAP = {
    'new': { label: 'Новая', cls: 'status-new' },
    'open': { label: 'В работе', cls: 'status-open' },
    'pending reminder': { label: 'Ожидает ответа', cls: 'status-pending' },
    'pending close': { label: 'Ожидает ответа', cls: 'status-pending' },
    'closed': { label: 'Закрыта', cls: 'status-closed' },
    'merged': { label: 'Объединена', cls: 'status-closed' }
  };

  // Slug компании из URL: /companies/<slug>/...
  var SLUG = (location.pathname.match(/companies\/([^/]+)/) || [])[1] || 'default';
  var SESSION_KEY = 'zammadPortal.' + SLUG + '.session';
  var THEME_KEY = 'zammadPortal.theme';

  // URL звука уведомления — рядом с этим скриптом (assets/notify.wav)
  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
  var SOUND_URL = SCRIPT_SRC ? SCRIPT_SRC.replace(/app\.js(\?.*)?$/, 'notify.wav') : '../../assets/notify.wav';

  /* ------------------------------------------------------------------
   * 2. Утилиты
   * ------------------------------------------------------------------ */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function digitsOnly(s) { return String(s || '').replace(/\D/g, ''); }

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' Б';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace('.', ',') + ' КБ';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';
    return (n / 1024 / 1024 / 1024).toFixed(2).replace('.', ',') + ' ГБ';
  }

  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function relTime(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var diff = Math.max(0, Date.now() - d.getTime());
    var min = Math.floor(diff / 60000);
    if (min < 1) return 'только что';
    if (min < 60) return min + ' мин назад';
    var h = Math.floor(min / 60);
    if (h < 24) return h + ' ч назад';
    var days = Math.floor(h / 24);
    if (days === 1) return 'вчера';
    if (days < 7) return days + ' дн назад';
    return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }

  // Случисный числовой form_id для кэша вложений Zammad (upload_caches/:id)
  function genFormId() {
    return String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
  }

  // HTML-тело ответа оператора → безопасный plain text (без вставки HTML в DOM)
  function htmlToText(html) {
    try {
      var doc = new DOMParser().parseFromString(String(html), 'text/html');
      $all('script, style, head', doc).forEach(function (n) { n.remove(); });
      $all('br', doc).forEach(function (n) { n.replaceWith('\n'); });
      $all('a[href]', doc).forEach(function (n) {
        var href = n.getAttribute('href') || '';
        var text = n.textContent || '';
        if (href && text && href !== text && !/^cid:/i.test(href)) n.replaceWith(text + ' (' + href + ')');
      });
      $all('p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote, table', doc).forEach(function (n) {
        n.appendChild(doc.createTextNode('\n'));
      });
      var text = doc.body ? doc.body.textContent : '';
      return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    } catch (e) {
      return String(html).replace(/<[^>]*>/g, ' ');
    }
  }

  /* ------------------------------------------------------------------
   * 3. Сессия (localStorage): customer_id + телефон
   * ------------------------------------------------------------------ */

  function loadSession() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && Number(s.customerId) > 0 && s.phone) return s;
    } catch (e) { /* повреждённые данные игнорируем */ }
    return null;
  }

  function saveSession(s) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* приватный режим */ }
  }

  function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* noop */ }
  }

  /* ------------------------------------------------------------------
   * 4. Клиент API воркера
   * ------------------------------------------------------------------ */

  function ApiError(status, message) {
    this.name = 'ApiError';
    this.status = status;
    this.message = message;
  }
  ApiError.prototype = Object.create(Error.prototype);

  // Человекопонятные сообщения об ошибках (на русском)
  function ruError(status, serverMessage) {
    if (serverMessage) return serverMessage;
    if (status === 0) return 'Не удалось связаться с сервером. Проверьте интернет и попробуйте ещё раз.';
    if (status === 401 || status === 403) return 'Ошибка доступа к системе заявок. Сообщите администратору.';
    if (status === 404) return 'Запрошенные данные не найдены.';
    if (status === 413) return 'Файл слишком большой для сервера. Уменьшите размер вложения.';
    if (status === 422) return 'Сервер отклонил данные. Проверьте заполненные поля.';
    if (status >= 500) return 'Сервис заявок временно недоступен. Попробуйте позже.';
    return 'Ошибка запроса (код ' + status + ').';
  }

  /**
   * JSON-запрос к воркеру.
   * opts: { method, json, signal, timeoutMs }
   */
  function api(path, opts) {
    opts = opts || {};
    var controller = new AbortController();
    var timeoutMs = opts.timeoutMs || 30000;
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', function () { controller.abort(); });
    }
    var init = {
      method: opts.method || 'GET',
      signal: controller.signal,
      headers: {}
    };
    if (opts.json !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.json);
    }
    return fetch(WORKER_URL + path, init).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { /* не JSON */ }
        if (!res.ok) {
          var msg = data && (data.error || data.message);
          throw new ApiError(res.status, ruError(res.status, msg));
        }
        return data;
      });
    }).catch(function (err) {
      clearTimeout(timer);
      if (err instanceof ApiError) throw err;
      if (err && err.name === 'AbortError') {
        if (opts.signal && opts.signal.aborted) throw new ApiError(0, 'Операция отменена.');
        throw new ApiError(0, 'Сервер не ответил вовремя. Попробуйте ещё раз.');
      }
      throw new ApiError(0, ruError(0));
    });
  }

  /**
   * Загрузка одного чанка (или целого небольшого файла) через XHR —
   * XHR даёт реальный прогресс отправки (upload.onprogress), чего нет у fetch.
   * Бинарное тело + метаданные в заголовках (см. worker.js, /api/upload/chunk).
   */
  function uploadChunkXHR(params) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', WORKER_URL + '/api/upload/chunk');
      xhr.responseType = 'json';
      xhr.timeout = 10 * 60 * 1000; // большие чанки на медленном мобильном интернете
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.setRequestHeader('X-Form-Id', params.formId);
      xhr.setRequestHeader('X-Filename', encodeURIComponent(params.filename));
      xhr.setRequestHeader('X-Mime-Type', params.mime || 'application/octet-stream');
      xhr.setRequestHeader('X-Chunk-Index', String(params.chunkIndex));
      xhr.setRequestHeader('X-Chunk-Count', String(params.chunkCount));
      xhr.setRequestHeader('X-File-Size', String(params.fileSize));
      if (params.single) xhr.setRequestHeader('X-Single', '1');
      if (params.uploadToken) xhr.setRequestHeader('X-Upload-Token', params.uploadToken);

      xhr.upload.onprogress = function (e) {
        if (params.onProgress && e.lengthComputable) params.onProgress(e.loaded);
      };
      xhr.onload = function () {
        var data = xhr.response;
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else reject(new ApiError(xhr.status, ruError(xhr.status, data && data.error)));
      };
      xhr.onerror = function () { reject(new ApiError(0, ruError(0))); };
      xhr.ontimeout = function () { reject(new ApiError(0, 'Сервер не ответил вовремя при загрузке файла.')); };
      xhr.onabort = function () { reject(new ApiError(0, 'Операция отменена.')); };

      if (params.signal) {
        if (params.signal.aborted) { xhr.abort(); return; }
        params.signal.addEventListener('abort', function () { xhr.abort(); });
      }
      xhr.send(params.blob);
    });
  }

  /* ------------------------------------------------------------------
   * 5. Состояние приложения
   * ------------------------------------------------------------------ */

  var state = {
    session: loadSession(),          // { customerId, phone }
    tickets: [],                     // список заявок
    ticketsLoaded: false,
    listError: null,
    activeTicketId: null,
    activeTicket: null,              // { ticket, articles }
    // Служебные данные для уведомлений (не уведомляем при первом рендере):
    knownCounts: {},                 // ticketId → article_count
    lastOpArticle: {},               // ticketId → id последней статьи оператора
    initialized: {},                 // ticketId → true после первого рендера
    unread: {},                      // ticketId → true (есть непрочитанный ответ)
    limits: { maxFileMB: MAX_FILE_MB, r2: true },
    pollTimer: null,
    titleTimer: null,
    baseTitle: document.title,
    submitting: false
  };

  /* ------------------------------------------------------------------
   * 6. Иконки (inline SVG)
   * ------------------------------------------------------------------ */

  var ICONS = {
    plus: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m7-7-7 7 7 7"/></svg>',
    phone: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    clip: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
    send: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
    file: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/></svg>',
    download: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
    x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    refresh: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    inbox: '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
    alert: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/></svg>',
    check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>',
    bell: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    sun: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>',
    moon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>'
  };

  /* ------------------------------------------------------------------
   * 7. Тосты, тема, звук, мигание заголовком
   * ------------------------------------------------------------------ */

  function toast(message, type, timeout) {
    var box = $('#toasts');
    if (!box) return;
    var t = document.createElement('div');
    t.className = 'toast' + (type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : '');
    t.innerHTML = (type === 'error' ? ICONS.alert : type === 'success' ? ICONS.check : ICONS.bell) +
      '<div>' + esc(message) + '</div>';
    box.appendChild(t);
    setTimeout(function () {
      t.style.opacity = '0';
      t.style.transition = 'opacity .3s';
      setTimeout(function () { t.remove(); }, 320);
    }, timeout || (type === 'error' ? 7000 : 4200));
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var btn = $('#themeToggle');
    if (btn) {
      btn.innerHTML = theme === 'dark' ? ICONS.sun : ICONS.moon;
      btn.title = theme === 'dark' ? 'Светлая тема' : 'Тёмная тема';
    }
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0e1420' : '#ffffff');
  }

  function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) { /* noop */ }
    var theme = saved || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(theme);
    var btn = $('#themeToggle');
    if (btn) btn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* noop */ }
    });
  }

  // Звук уведомления: файл assets/notify.wav; при блокировке автоплея — Web Audio API
  var notifyAudio = null;
  var audioCtx = null;

  function unlockAudio() {
    // Вызывается при первом жесте пользователя — снимает ограничение автоплея
    if (!notifyAudio) {
      notifyAudio = new Audio(SOUND_URL);
      notifyAudio.preload = 'auto';
    }
    notifyAudio.volume = 0;
    var p = notifyAudio.play();
    if (p && p.then) p.then(function () {
      notifyAudio.pause();
      notifyAudio.currentTime = 0;
      notifyAudio.volume = 1;
    }).catch(function () { notifyAudio.volume = 1; });
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* Web Audio недоступен */ }
  }

  function beepFallback() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var t0 = audioCtx.currentTime;
      [880, 1318.5].forEach(function (freq, i) {
        var osc = audioCtx.createOscillator();
        var gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0 + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.14 + 0.3);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t0 + i * 0.14);
        osc.stop(t0 + i * 0.14 + 0.32);
      });
    } catch (e) { /* звук не критичен */ }
  }

  function playNotifySound() {
    if (notifyAudio) {
      notifyAudio.volume = 1;
      notifyAudio.currentTime = 0;
      var p = notifyAudio.play();
      if (p && p.catch) p.catch(beepFallback);
    } else {
      beepFallback();
    }
  }

  function startTitleBlink() {
    if (state.titleTimer) return;
    var flip = false;
    state.titleTimer = setInterval(function () {
      flip = !flip;
      document.title = flip ? '🔔 Новый ответ оператора!' : state.baseTitle;
    }, 1200);
  }

  function stopTitleBlink() {
    if (state.titleTimer) { clearInterval(state.titleTimer); state.titleTimer = null; }
    document.title = state.baseTitle;
  }

  /* ------------------------------------------------------------------
   * 8. Представления (views) + лёгкая hash-навигация
   * ------------------------------------------------------------------ */

  function showView(name) {
    ['phone', 'main', 'create', 'ticket'].forEach(function (v) {
      var sec = $('#view-' + v);
      if (sec) sec.hidden = v !== name;
    });
    var chip = $('#phoneChip');
    if (chip) chip.hidden = !state.session || name === 'phone';
    window.scrollTo(0, 0);
  }

  function navigate(hash, replace) {
    if (replace) history.replaceState(null, '', hash || location.pathname + location.search);
    else location.hash = hash;
    route();
  }

  // Маршрутизация: '' → список/телефон, '#new' → форма, '#ticket-<id>' → диалог
  function route() {
    if (!state.session) { showView('phone'); return; }
    var h = location.hash;
    var m = h.match(/^#ticket-(\d+)$/);
    if (m) {
      var tid = Number(m[1]);
      // Повторный вызов (hashchange после navigate) — не дёргаем API дважды
      if (state.activeTicketId === tid && state.activeTicket) { showView('ticket'); return; }
      openTicket(tid);
      return;
    }
    if (h === '#new') {
      if (state.session) $('#createPhone').value = state.session.phone;
      showView('create');
      return;
    }
    showView('main');
    state.activeTicketId = null;
    state.activeTicket = null;
  }

  window.addEventListener('hashchange', route);

  /* ------------------------------------------------------------------
   * 9. Идентификация по телефону
   * ------------------------------------------------------------------ */

  function setBusy(btn, busy, labelBusy) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.innerHTML;
      btn.classList.add('is-busy');
      btn.disabled = true;
      if (labelBusy) btn.innerHTML = '<span>' + esc(labelBusy) + '</span>';
    } else {
      btn.classList.remove('is-busy');
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  }

  function validPhone(phone) {
    return digitsOnly(phone).length >= 10;
  }

  /** Поиск/создание Customer в Zammad через воркер. */
  function findOrCreateCustomer(phone) {
    return api('/api/customers/find-or-create', {
      method: 'POST',
      json: {
        phone: String(phone).trim(),
        organization_id: ORG_ID,
        company_name: COMPANY_NAME
      },
      timeoutMs: 30000
    });
  }

  function initPhoneGate() {
    var form = $('#phoneForm');
    var input = $('#phoneInput');
    var errEl = $('#phoneError');
    var gateCompany = $('#gateCompany');
    if (gateCompany) gateCompany.textContent = COMPANY_NAME;
    if (state.session && input) input.value = state.session.phone;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var phone = input.value.trim();
      errEl.hidden = true;
      input.closest('.field').classList.remove('is-invalid');
      if (!validPhone(phone)) {
        errEl.textContent = 'Введите номер телефона — минимум 10 цифр.';
        errEl.hidden = false;
        input.closest('.field').classList.add('is-invalid');
        input.focus();
        return;
      }
      var btn = $('#phoneSubmit');
      setBusy(btn, true, 'Проверяем номер…');
      findOrCreateCustomer(phone).then(function (res) {
        var changed = !state.session || String(state.session.customerId) !== String(res.customer_id);
        state.session = { customerId: res.customer_id, phone: phone };
        saveSession(state.session);
        if (changed) {
          // Новый сотрудник (или сменил номер) — сбрасываем кэш заявок
          state.tickets = [];
          state.ticketsLoaded = false;
          state.knownCounts = {};
          state.lastOpArticle = {};
          state.initialized = {};
          state.unread = {};
        }
        updatePhoneChip();
        navigate('', true);
        loadTickets(true);
        startPolling();
        if (res.created) toast('Номер подтверждён. Добро пожаловать!', 'success');
      }).catch(function (err) {
        errEl.textContent = err.message || ruError(0);
        errEl.hidden = false;
      }).finally(function () {
        setBusy(btn, false);
      });
    });
  }

  function updatePhoneChip() {
    var chip = $('#phoneChip');
    var text = $('#phoneChipText');
    if (!chip) return;
    if (state.session) {
      chip.hidden = false;
      if (text) text.textContent = state.session.phone;
      chip.title = 'Сменить номер телефона';
    } else {
      chip.hidden = true;
    }
  }

  /* ------------------------------------------------------------------
   * 10. Список заявок
   * ------------------------------------------------------------------ */

  function statusChip(stateName) {
    var s = STATUS_MAP[stateName] || { label: 'В обработке', cls: 'status-open' };
    return '<span class="status-chip ' + s.cls + '">' + esc(s.label) + '</span>';
  }

  function renderSkeletons() {
    var list = $('#ticketList');
    var html = '';
    for (var i = 0; i < 3; i++) {
      html += '<div class="skeleton-row"><div class="skeleton-line" style="width:40%"></div>' +
        '<div class="skeleton-line" style="width:85%"></div><div class="skeleton-line"></div></div>';
    }
    list.innerHTML = html;
  }

  function renderTickets() {
    var list = $('#ticketList');
    if (!list) return;
    if (state.listError && !state.ticketsLoaded) {
      list.innerHTML = '<div class="error-banner">' + ICONS.alert +
        '<span style="flex:1">' + esc(state.listError) + '</span>' +
        '<button class="btn btn-secondary" id="retryList">Повторить</button></div>';
      var retry = $('#retryList');
      if (retry) retry.addEventListener('click', function () { loadTickets(true); });
      return;
    }
    if (!state.tickets.length) {
      list.innerHTML = '<div class="empty-state">' + ICONS.inbox +
        '<p><strong>У вас пока нет заявок</strong></p>' +
        '<p>Нажмите «Создать заявку», чтобы сообщить о проблеме.</p></div>';
      return;
    }
    var html = '';
    state.tickets.forEach(function (t) {
      var unread = !!state.unread[t.id];
      html += '<button class="ticket-row' + (unread ? ' has-unread' : '') + '" data-ticket="' + t.id + '">' +
        '<div class="ticket-row-top"><span class="ticket-number">№ ' + esc(t.number) + '</span>' +
        (unread ? '<span class="unread-badge">' + ICONS.bell + ' Новый ответ</span>' : '') +
        '<span style="margin-left:auto">' + statusChip(t.state) + '</span></div>' +
        '<p class="ticket-title">' + esc(t.title) + '</p>' +
        '<div class="ticket-row-bottom"><span class="ticket-time">Обновлено: ' + esc(relTime(t.updated_at)) + '</span></div>' +
        '</button>';
    });
    list.innerHTML = html;
    $all('.ticket-row', list).forEach(function (row) {
      row.addEventListener('click', function () {
        var id = Number(row.getAttribute('data-ticket'));
        state.unread[id] = false;
        navigate('#ticket-' + id);
      });
    });
  }

  /** Загрузка списка заявок сотрудника (только его customer_id). */
  function loadTickets(showSkeleton) {
    if (!state.session) return Promise.resolve();
    if (showSkeleton && !state.ticketsLoaded) renderSkeletons();
    return api('/api/tickets?customer_id=' + encodeURIComponent(state.session.customerId))
      .then(function (res) {
        state.listError = null;
        var tickets = (res && res.tickets) || [];
        tickets.sort(function (a, b) { return new Date(b.updated_at) - new Date(a.updated_at); });
        var prevCounts = state.knownCounts;
        state.tickets = tickets;
        state.ticketsLoaded = true;
        // Отслеживаем рост числа статей для уведомлений (кроме первого рендера)
        var toInspect = [];
        tickets.forEach(function (t) {
          var prev = prevCounts[t.id];
          if (prev === undefined) {
            state.knownCounts[t.id] = t.article_count;
          } else {
            if (t.article_count > prev && t.id !== state.activeTicketId) toInspect.push(t.id);
            state.knownCounts[t.id] = t.article_count;
          }
        });
        renderTickets();
        // Если статей стало больше — проверяем, не ответил ли оператор
        toInspect.forEach(function (id) { inspectTicketForNotify(id); });
      })
      .catch(function (err) {
        if (err.status === 403 || err.status === 404) {
          // Сессия устарела — просим ввести телефон заново
          clearSession();
          state.session = null;
          updatePhoneChip();
          showView('phone');
          toast('Сессия устарела. Введите номер телефона заново.', 'error');
          return;
        }
        state.listError = err.message;
        if (!state.ticketsLoaded) renderTickets();
      });
  }

  /* ------------------------------------------------------------------
   * 11. Диалог заявки (лента статей + ответ)
   * ------------------------------------------------------------------ */

  function attachmentUrl(ticketId, articleId, attId) {
    return WORKER_URL + '/api/attachments/' + ticketId + '/' + articleId + '/' + attId +
      '?customer_id=' + encodeURIComponent(state.session.customerId);
  }

  function renderArticle(a, ticketId, isNew) {
    var mine = a.sender === 'customer';
    var body = a.content_type && /html/i.test(a.content_type) ? htmlToText(a.body) : String(a.body || '');
    // Служебный блок (--- Компания/Филиал/...) отделяем визуально
    var main = body, metaBlock = '';
    var sepIdx = body.lastIndexOf('\n---\n');
    if (sepIdx > -1 && /Компания:/.test(body.slice(sepIdx))) {
      main = body.slice(0, sepIdx);
      metaBlock = body.slice(sepIdx + 5);
    }
    var atts = '';
    (a.attachments || []).forEach(function (att) {
      atts += '<a class="attachment-chip" target="_blank" rel="noopener" href="' +
        esc(attachmentUrl(ticketId, a.id, att.id)) + '">' + ICONS.download +
        '<span class="attachment-chip-name">' + esc(att.filename) + '</span>' +
        '<span class="attachment-chip-size">' + esc(fmtBytes(att.size)) + '</span></a>';
    });
    return '<div class="article' + (mine ? ' is-mine' : '') + (isNew ? ' is-new' : '') + '" data-article="' + a.id + '">' +
      '<div class="article-meta"><span class="article-author">' + (mine ? 'Вы' : 'Оператор') + '</span>' +
      '<span class="article-time">' + esc(fmtDateTime(a.created_at)) + '</span></div>' +
      '<div class="article-body">' + esc(main) + '</div>' +
      (metaBlock ? '<div class="article-meta-block">' + esc(metaBlock) + '</div>' : '') +
      (atts ? '<div class="article-attachments">' + atts + '</div>' : '') +
      '</div>';
  }

  function renderTicketView(newArticleIds) {
    var data = state.activeTicket;
    if (!data) return;
    var head = $('#ticketHeadInfo');
    head.innerHTML = '<p class="ticket-head-title">' + esc(data.ticket.title) + '</p>' +
      '<div class="ticket-head-meta"><span>№ ' + esc(data.ticket.number) + '</span>' +
      statusChip(data.ticket.state) + '</div>';
    var box = $('#articleList');
    var html = '';
    data.articles.forEach(function (a) {
      html += renderArticle(a, data.ticket.id, newArticleIds && newArticleIds.indexOf(a.id) > -1);
    });
    if (!data.articles.length) {
      html = '<div class="empty-state"><p>Сообщений пока нет.</p></div>';
    }
    box.innerHTML = html;
  }

  function scrollArticlesToEnd(smooth) {
    var last = $('#articleList .article:last-child');
    if (last) last.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' });
  }

  /** Открытие заявки: загрузка тикета и всех статей. */
  function openTicket(id) {
    state.activeTicketId = id;
    state.unread[id] = false;
    stopTitleBlink();
    showView('ticket');
    var box = $('#articleList');
    box.innerHTML = '<div class="skeleton-row"><div class="skeleton-line" style="width:50%"></div>' +
      '<div class="skeleton-line"></div><div class="skeleton-line" style="width:70%"></div></div>';
    $('#ticketHeadInfo').innerHTML = '';
    return api('/api/tickets/' + id + '?customer_id=' + encodeURIComponent(state.session.customerId))
      .then(function (res) {
        if (state.activeTicketId !== id) return; // пользователь уже ушёл
        state.activeTicket = res;
        // Первый рендер — запоминаем последнюю статью оператора БЕЗ уведомления
        var lastOp = 0;
        res.articles.forEach(function (a) {
          if (a.sender !== 'customer' && a.id > lastOp) lastOp = a.id;
        });
        if (!state.initialized[id]) {
          state.initialized[id] = true;
          state.lastOpArticle[id] = lastOp;
        }
        state.knownCounts[id] = res.ticket.article_count != null ? res.ticket.article_count : res.articles.length;
        renderTicketView();
        scrollArticlesToEnd(false);
        renderTickets();
      })
      .catch(function (err) {
        if (state.activeTicketId !== id) return;
        box.innerHTML = '<div class="error-banner">' + ICONS.alert +
          '<span style="flex:1">' + esc(err.message) + '</span>' +
          '<button class="btn btn-secondary" id="retryTicket">Повторить</button></div>';
        var retry = $('#retryTicket');
        if (retry) retry.addEventListener('click', function () { openTicket(id); });
      });
  }

  /** Проверка тикета на новые ответы оператора (для списка, неактивных заявок). */
  function inspectTicketForNotify(id) {
    if (!state.session) return;
    api('/api/tickets/' + id + '?customer_id=' + encodeURIComponent(state.session.customerId))
      .then(function (res) {
        var lastOp = state.lastOpArticle[id] || 0;
        var newOp = res.articles.filter(function (a) { return a.sender !== 'customer' && a.id > lastOp; });
        res.articles.forEach(function (a) {
          if (a.sender !== 'customer' && a.id > lastOp) lastOp = a.id;
        });
        state.lastOpArticle[id] = lastOp;
        state.initialized[id] = true;
        if (newOp.length) notifyNewOperatorReply(id, res.ticket.number);
      })
      .catch(function () { /* тихо: следующий опрос повторит */ });
  }

  function notifyNewOperatorReply(ticketId, number) {
    state.unread[ticketId] = true;
    playNotifySound();
    toast('Новый ответ оператора в заявке № ' + number, 'info', 6000);
    startTitleBlink();
    renderTickets();
  }

  /* ------------------------------------------------------------------
   * 12. Компонент выбора файлов (используется в форме и в ответе)
   * ------------------------------------------------------------------ */

  function createFilePicker(container, opts) {
    opts = opts || {};
    var files = [];
    var inputId = 'file-input-' + Math.random().toString(36).slice(2);

    container.innerHTML =
      '<label class="dropzone" for="' + inputId + '">' + ICONS.clip +
      '<span>' + esc(opts.label || 'Прикрепить файлы (фото, документы…)') + '</span></label>' +
      '<input type="file" id="' + inputId + '" multiple hidden>' +
      '<ul class="file-list"></ul>' +
      '<div class="file-total"></div>';

    var input = $('input', container);
    var listEl = $('.file-list', container);
    var totalEl = $('.file-total', container);
    var dropzone = $('.dropzone', container);

    function totalBytes() {
      return files.reduce(function (s, f) { return s + f.size; }, 0);
    }

    function limits() {
      return {
        maxFile: state.limits.maxFileMB * 1024 * 1024,
        maxTotal: MAX_TOTAL_MB * 1024 * 1024
      };
    }

    function render() {
      var html = '';
      files.forEach(function (f, i) {
        html += '<li class="file-item">' + ICONS.file +
          '<span class="file-item-name">' + esc(f.name) + '</span>' +
          '<span class="file-item-size">' + esc(fmtBytes(f.size)) + '</span>' +
          '<button type="button" class="file-remove" data-i="' + i + '" title="Убрать файл">' + ICONS.x + '</button></li>';
      });
      listEl.innerHTML = html;
      $all('.file-remove', listEl).forEach(function (btn) {
        btn.addEventListener('click', function () {
          files.splice(Number(btn.getAttribute('data-i')), 1);
          render();
          if (opts.onChange) opts.onChange(files);
        });
      });
      var lim = limits();
      var total = totalBytes();
      totalEl.textContent = files.length
        ? 'Файлов: ' + files.length + ' · всего ' + fmtBytes(total) + ' из ' + MAX_TOTAL_MB + ' МБ'
        : 'Максимум ' + state.limits.maxFileMB + ' МБ на файл, ' + MAX_TOTAL_MB + ' МБ на заявку';
      totalEl.classList.toggle('is-over', total > lim.maxTotal);
      if (opts.onChange) opts.onChange(files);
    }

    function addFiles(fileList) {
      var lim = limits();
      var added = 0;
      Array.prototype.forEach.call(fileList, function (f) {
        if (f.size > lim.maxFile) {
          toast('Файл «' + f.name + '» больше ' + state.limits.maxFileMB + ' МБ и не был добавлен.', 'error');
          return;
        }
        if (files.some(function (x) { return x.name === f.name && x.size === f.size; })) return;
        if (totalBytes() + f.size > lim.maxTotal) {
          toast('Превышен общий лимит ' + MAX_TOTAL_MB + ' МБ на заявку.', 'error');
          return;
        }
        files.push(f);
        added++;
      });
      if (added) render();
      input.value = '';
    }

    input.addEventListener('change', function () { addFiles(input.files); });

    // Drag & drop (удобно на десктопе; на мобильном — обычный выбор файлов)
    ['dragenter', 'dragover'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dropzone.addEventListener(ev, function (e) {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    });
    dropzone.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    render();

    return {
      getFiles: function () { return files.slice(); },
      clear: function () { files = []; render(); },
      totalBytes: totalBytes,
      setDisabled: function (dis) {
        input.disabled = dis;
        dropzone.style.pointerEvents = dis ? 'none' : '';
        dropzone.style.opacity = dis ? '.5' : '';
        $all('.file-remove', listEl).forEach(function (b) { b.disabled = dis; });
      }
    };
  }

  /* ------------------------------------------------------------------
   * 13. Загрузка вложений (чанки 40–50 МБ → Worker → Zammad upload_caches)
   * ------------------------------------------------------------------
   * Маленький файл (<= CHUNK_SIZE_MB) уходит одним запросом (X-Single: 1).
   * Большой файл режется на чанки; Worker собирает их в R2 и передаёт
   * в Zammad целиком. Привязка к статье — по form_id при создании тикета/статьи.
   */

  function uploadFiles(files, formId, progress, signal) {
    var chunkBytes = CHUNK_SIZE_MB * 1024 * 1024;
    var totalBytes = files.reduce(function (s, f) { return s + f.size; }, 0) || 1;
    var doneBytesBefore = 0;

    function setProgress(label, fraction, indeterminate) {
      if (!progress) return;
      progress.wrap.hidden = false;
      progress.label.textContent = label;
      progress.fill.classList.toggle('is-indeterminate', !!indeterminate);
      if (!indeterminate) progress.fill.style.width = Math.round(fraction * 100) + '%';
    }

    function uploadOne(file, fileIdx) {
      var mime = file.type || 'application/octet-stream';
      var single = file.size <= chunkBytes;
      var chunkCount = single ? 1 : Math.ceil(file.size / chunkBytes);
      var baseLabel = 'Файл ' + (fileIdx + 1) + ' из ' + files.length + ': ' + file.name;

      if (single) {
        // Один запрос: весь файл сразу в кэш Zammad
        setProgress(baseLabel + ' — отправка…', (doneBytesBefore + file.size * 0.5) / totalBytes, true);
        return uploadChunkXHR({
          blob: file, formId: formId, filename: file.name, mime: mime,
          chunkIndex: 0, chunkCount: 1, fileSize: file.size, single: true, signal: signal,
          onProgress: function (loaded) {
            setProgress(baseLabel + ' — ' + fmtBytes(loaded) + ' из ' + fmtBytes(file.size),
              (doneBytesBefore + loaded) / totalBytes, false);
          }
        }).then(function () { doneBytesBefore += file.size; });
      }

      // Большой файл: чанки по CHUNK_SIZE_MB, затем финализация
      var uploadToken = null;
      var parts = [];
      var chain = Promise.resolve();
      for (var i = 0; i < chunkCount; i++) {
        (function (idx) {
          chain = chain.then(function () {
            if (signal && signal.aborted) throw new ApiError(0, 'Операция отменена.');
            var start = idx * chunkBytes;
            var blob = file.slice(start, Math.min(start + chunkBytes, file.size));
            return uploadChunkXHR({
              blob: blob, formId: formId, filename: file.name, mime: mime,
              chunkIndex: idx, chunkCount: chunkCount, fileSize: file.size,
              uploadToken: uploadToken, signal: signal,
              onProgress: function (loaded) {
                setProgress(baseLabel + ' — часть ' + (idx + 1) + '/' + chunkCount +
                  ' (' + fmtBytes(loaded) + ' из ' + fmtBytes(blob.size) + ')',
                  (doneBytesBefore + start + loaded) / totalBytes, false);
              }
            }).then(function (res) {
              uploadToken = res.upload_token;
              parts.push(res.part);
            });
          });
        })(i);
      }
      return chain.then(function () {
        setProgress(baseLabel + ' — сборка файла на сервере…', (doneBytesBefore + file.size) / totalBytes, true);
        return api('/api/upload/finish', {
          method: 'POST',
          json: {
            upload_token: uploadToken,
            parts: parts,
            form_id: formId,
            filename: file.name,
            mime_type: mime,
            size: file.size
          },
          signal: signal,
          timeoutMs: 10 * 60 * 1000
        });
      }).then(function () { doneBytesBefore += file.size; });
    }

    var chain = Promise.resolve();
    files.forEach(function (f, idx) {
      chain = chain.then(function () { return uploadOne(f, idx); });
    });
    return chain.then(function () {
      if (progress) {
        progress.fill.classList.remove('is-indeterminate');
        progress.fill.style.width = '100%';
        progress.label.textContent = 'Вложения загружены';
      }
    }).catch(function (err) {
      // Незавершённые сборки в R2 автоматически удаляются правилом lifecycle (см. README)
      if (progress) progress.wrap.hidden = true;
      throw err;
    });
  }

  /* ------------------------------------------------------------------
   * 14. Форма создания заявки
   * ------------------------------------------------------------------ */

  var createPicker = null;
  var createAbort = null;

  function initCreateForm() {
    var form = $('#createForm');
    var branchSel = $('#branchSelect');
    var catSel = $('#categorySelect');

    // Филиалы — фиксированный список из config.js (не из Zammad)
    BRANCHES.forEach(function (b) {
      var opt = document.createElement('option');
      opt.value = b;
      opt.textContent = b;
      branchSel.appendChild(opt);
    });
    CATEGORIES.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      catSel.appendChild(opt);
    });

    createPicker = createFilePicker($('#createFiles'), {});

    $('#newTicketBtn').addEventListener('click', function () {
      $('#createPhone').value = state.session ? state.session.phone : '';
      navigate('#new');
    });

    var progress = {
      wrap: $('#createProgress'),
      label: $('#createProgress .progress-label'),
      fill: $('#createProgress .progress-fill')
    };

    $('#createCancelUpload').addEventListener('click', function () {
      if (createAbort) createAbort.abort();
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (state.submitting) return;

      // Валидация обязательных полей
      var checks = [
        { el: branchSel, ok: !!branchSel.value, msg: 'Выберите филиал.' },
        { el: $('#subjectInput'), ok: !!$('#subjectInput').value.trim(), msg: 'Укажите тему заявки.' },
        { el: catSel, ok: !!catSel.value, msg: 'Выберите категорию.' },
        { el: $('#descriptionInput'), ok: !!$('#descriptionInput').value.trim(), msg: 'Опишите проблему.' },
        { el: $('#createPhone'), ok: validPhone($('#createPhone').value), msg: 'Телефон: минимум 10 цифр.' }
      ];
      var firstBad = null;
      checks.forEach(function (c) {
        var field = c.el.closest('.field');
        var err = $('.field-error', field);
        field.classList.toggle('is-invalid', !c.ok);
        if (err) { err.textContent = c.ok ? '' : c.msg; err.hidden = c.ok; }
        if (!c.ok && !firstBad) firstBad = c.el;
      });
      if (firstBad) { firstBad.focus(); return; }

      var files = createPicker.getFiles();
      var phone = $('#createPhone').value.trim();
      var formId = genFormId();
      var submitBtn = $('#createSubmit');

      state.submitting = true;
      createAbort = new AbortController();
      setBusy(submitBtn, true, files.length ? 'Загрузка вложений…' : 'Создание заявки…');
      $('#createCancelUpload').hidden = !files.length;
      createPicker.setDisabled(true);

      // Если телефон изменили — заново находим/создаём Customer
      var ensureCustomer = (state.session && state.session.phone === phone)
        ? Promise.resolve(state.session)
        : findOrCreateCustomer(phone).then(function (res) {
          state.session = { customerId: res.customer_id, phone: phone };
          saveSession(state.session);
          updatePhoneChip();
          state.tickets = [];
          state.ticketsLoaded = false;
          state.knownCounts = {};
          state.lastOpArticle = {};
          state.initialized = {};
          return state.session;
        });

      ensureCustomer
        .then(function (session) {
          if (!files.length) return;
          return uploadFiles(files, formId, progress, createAbort.signal);
        })
        .then(function () {
          setBusy(submitBtn, true, 'Создание заявки…');
          // Создание тикета: вложения привяжутся по form_id (upload_caches)
          return api('/api/tickets', {
            method: 'POST',
            json: {
              customer_id: state.session.customerId,
              organization_id: ORG_ID,
              company_name: COMPANY_NAME,
              group: GROUP,
              title: $('#subjectInput').value.trim(),
              body: $('#descriptionInput').value.trim(),
              category: catSel.value,
              branch: branchSel.value,
              computer: $('#computerInput').value.trim(),
              phone: phone,
              form_id: files.length ? formId : null
            },
            signal: createAbort.signal,
            timeoutMs: 120000
          });
        })
        .then(function (res) {
          var t = res.ticket;
          toast('Заявка № ' + t.number + ' создана', 'success');
          form.reset();
          createPicker.clear();
          progress.wrap.hidden = true;
          state.knownCounts[t.id] = t.article_count || 1;
          return loadTickets(false).then(function () {
            navigate('#ticket-' + t.id);
          });
        })
        .catch(function (err) {
          if (err.message !== 'Операция отменена.') toast(err.message, 'error');
          else toast('Создание заявки отменено.', 'info');
        })
        .finally(function () {
          state.submitting = false;
          createAbort = null;
          setBusy(submitBtn, false);
          $('#createCancelUpload').hidden = true;
          createPicker.setDisabled(false);
          progress.wrap.hidden = true;
        });
    });
  }

  /* ------------------------------------------------------------------
   * 15. Ответ в существующем тикете
   * ------------------------------------------------------------------ */

  var replyFiles = [];
  var replyAbort = null;

  function initReplyForm() {
    var form = $('#replyForm');
    var text = $('#replyText');
    var fileInput = $('#replyFileInput');
    var chipsBox = $('#replyFiles');

    function renderChips() {
      var html = '';
      replyFiles.forEach(function (f, i) {
        html += '<span class="reply-file-chip">' + ICONS.file +
          '<span>' + esc(f.name) + ' · ' + esc(fmtBytes(f.size)) + '</span>' +
          '<button type="button" data-i="' + i + '" title="Убрать">' + ICONS.x + '</button></span>';
      });
      chipsBox.innerHTML = html;
      $all('button', chipsBox).forEach(function (b) {
        b.addEventListener('click', function () {
          replyFiles.splice(Number(b.getAttribute('data-i')), 1);
          renderChips();
        });
      });
    }

    $('#replyAttachBtn').addEventListener('click', function () { fileInput.click(); });

    fileInput.addEventListener('change', function () {
      var maxFile = state.limits.maxFileMB * 1024 * 1024;
      var maxTotal = MAX_TOTAL_MB * 1024 * 1024;
      Array.prototype.forEach.call(fileInput.files, function (f) {
        if (f.size > maxFile) { toast('Файл «' + f.name + '» больше ' + state.limits.maxFileMB + ' МБ.', 'error'); return; }
        var total = replyFiles.reduce(function (s, x) { return s + x.size; }, 0);
        if (total + f.size > maxTotal) { toast('Превышен лимит ' + MAX_TOTAL_MB + ' МБ.', 'error'); return; }
        if (replyFiles.some(function (x) { return x.name === f.name && x.size === f.size; })) return;
        replyFiles.push(f);
      });
      fileInput.value = '';
      renderChips();
    });

    // Авторост поля ответа
    text.addEventListener('input', function () {
      text.style.height = 'auto';
      text.style.height = Math.min(text.scrollHeight, 160) + 'px';
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (state.submitting || !state.activeTicketId) return;
      var body = text.value.trim();
      if (!body && !replyFiles.length) {
        toast('Напишите сообщение или прикрепите файл.', 'error');
        text.focus();
        return;
      }
      var ticketId = state.activeTicketId;
      var formId = genFormId();
      var sendBtn = $('#replySendBtn');
      state.submitting = true;
      replyAbort = new AbortController();
      setBusy(sendBtn, true);
      text.disabled = true;

      var progress = {
        wrap: $('#replyProgress'),
        label: $('#replyProgress .progress-label'),
        fill: $('#replyProgress .progress-fill')
      };

      var files = replyFiles.slice();
      var p = files.length
        ? uploadFiles(files, formId, progress, replyAbort.signal)
        : Promise.resolve();

      p.then(function () {
        // POST /api/tickets/:id/articles — новая статья от сотрудника
        return api('/api/tickets/' + ticketId + '/articles', {
          method: 'POST',
          json: {
            customer_id: state.session.customerId,
            body: body || '(вложение)',
            form_id: files.length ? formId : null
          },
          signal: replyAbort.signal,
          timeoutMs: 120000
        });
      }).then(function () {
        text.value = '';
        text.style.height = 'auto';
        replyFiles = [];
        renderChips();
        return openTicket(ticketId).then(function () {
          scrollArticlesToEnd(true);
        });
      }).catch(function (err) {
        toast(err.message, 'error');
      }).finally(function () {
        state.submitting = false;
        replyAbort = null;
        setBusy(sendBtn, false);
        text.disabled = false;
        progress.wrap.hidden = true;
      });
    });
  }

  /* ------------------------------------------------------------------
   * 16. Автообновление (polling каждые N секунд)
   * ------------------------------------------------------------------ */

  function pollTick() {
    if (!state.session || document.hidden) return;
    loadTickets(false);
    if (state.activeTicketId) {
      var id = state.activeTicketId;
      api('/api/tickets/' + id + '?customer_id=' + encodeURIComponent(state.session.customerId))
        .then(function (res) {
          if (state.activeTicketId !== id) return;
          var lastOp = state.lastOpArticle[id] || 0;
          var newIds = [];
          var newOp = false;
          res.articles.forEach(function (a) {
            if (a.id > lastOp && a.sender !== 'customer') { newOp = true; }
            if (a.id > lastOp) newIds.push(a.id);
            if (a.sender !== 'customer' && a.id > lastOp) lastOp = a.id;
          });
          var hadNew = newIds.length > 0;
          state.lastOpArticle[id] = lastOp;
          state.knownCounts[id] = res.ticket.article_count != null ? res.ticket.article_count : res.articles.length;
          if (hadNew) {
            var wasAtBottom = isNearBottom();
            state.activeTicket = res;
            renderTicketView(newIds);
            if (wasAtBottom) scrollArticlesToEnd(true);
            if (newOp) {
              playNotifySound();
              toast('Новый ответ оператора', 'info');
            }
          } else if (res.ticket.state !== (state.activeTicket && state.activeTicket.ticket.state)) {
            state.activeTicket = res;
            renderTicketView();
          }
        })
        .catch(function () { /* тихо: следующий опрос повторит */ });
    }
  }

  function isNearBottom() {
    return (window.innerHeight + window.scrollY) >= document.body.offsetHeight - 240;
  }

  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(pollTick, POLL_INTERVAL);
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.session) {
      stopTitleBlink();
      pollTick(); // сразу обновляем при возвращении на вкладку
    }
  });
  window.addEventListener('focus', stopTitleBlink);

  /* ------------------------------------------------------------------
   * 17. Инициализация
   * ------------------------------------------------------------------ */

  function checkConfig() {
    var problems = [];
    if (!ORG_ID || Number(ORG_ID) <= 0) problems.push('organizationId');
    if (CFG.workerUrl == null) problems.push('workerUrl');
    if (problems.length) {
      document.body.innerHTML = '<main><div class="card" style="margin-top:40px">' +
        '<h1>Страница не настроена</h1><p class="muted">В файле config.js не заполнены обязательные поля: ' +
        esc(problems.join(', ')) + '. Обратитесь к администратору портала.</p></div></main>';
      return false;
    }
    return true;
  }

  function init() {
    if (!checkConfig()) return;

    document.title = 'Заявки — ' + COMPANY_NAME;
    state.baseTitle = document.title;
    var brandName = $('#companyName');
    if (brandName) brandName.textContent = COMPANY_NAME;

    initTheme();

    // Демо-баннер (только если задан в config.js)
    if (CFG.demoNotice) {
      var banner = $('#demoBanner');
      if (banner) { banner.textContent = CFG.demoNotice; banner.hidden = false; }
    }

    // Разблокировка звука при первом жесте пользователя
    var unlockOnce = function () {
      unlockAudio();
      document.removeEventListener('pointerdown', unlockOnce);
      document.removeEventListener('keydown', unlockOnce);
    };
    document.addEventListener('pointerdown', unlockOnce);
    document.addEventListener('keydown', unlockOnce);

    // Кнопка «сменить телефон»
    var chip = $('#phoneChip');
    if (chip) chip.addEventListener('click', function () {
      $('#phoneInput').value = state.session ? state.session.phone : '';
      showView('phone');
      $('#phoneInput').focus();
    });

    // Кнопки «назад»
    $all('[data-back]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (history.length > 1) history.back();
        else navigate('', true);
      });
    });

    var refreshBtn = $('#refreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', function () {
      setBusy(refreshBtn, true);
      loadTickets(false).finally(function () { setBusy(refreshBtn, false); });
    });

    initPhoneGate();
    initCreateForm();
    initReplyForm();

    // Узнаём лимиты воркера (доступен ли R2 для больших файлов)
    api('/health', { timeoutMs: 8000 }).then(function (h) {
      var chunkMB = Number(h.max_chunk_mb) || CHUNK_SIZE_MB;
      if (h.r2_configured === false) {
        // Без R2 большие файлы недоступны: лимит на файл = размер одного чанка
        state.limits.maxFileMB = Math.min(MAX_FILE_MB, chunkMB);
        state.limits.r2 = false;
      } else {
        state.limits.maxFileMB = MAX_FILE_MB;
      }
    }).catch(function () {
      toast('Сервер заявок сейчас недоступен. Попробуйте обновить страницу позже.', 'error', 9000);
    });

    updatePhoneChip();

    if (state.session) {
      route();
      loadTickets(true);
      startPolling();
    } else {
      showView('phone');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
