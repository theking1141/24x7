/* ==========================================================================
   РК-Инжиниринг — Vanilla JS (Zero Dependencies)
   Theme | Mobile Drawer | Parallax | Reveal | Counters | Quizzes | Forms
   ========================================================================== */

(function () {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isDesktop = () => window.innerWidth >= 1024;

  /* ---------- 1. Theme Toggle ---------- */
  function initTheme() {
    const toggleBtn = document.querySelector('[data-theme-toggle]');
    const metaTheme = document.querySelector('meta[name="theme-color"]');

    function applyTheme(theme, persist) {
      document.documentElement.setAttribute('data-theme', theme);
      if (persist) {
        try { localStorage.setItem('rk_theme', theme); } catch (e) {}
      }
      if (toggleBtn) {
        const isDark = theme === 'dark';
        toggleBtn.setAttribute('aria-pressed', String(isDark));
        toggleBtn.setAttribute('aria-label', isDark ? 'Включить светлую тему' : 'Включить тёмную тему');
      }
      if (metaTheme) {
        metaTheme.setAttribute('content', theme === 'dark' ? '#0F1519' : '#FFFFFF');
      }
    }

    const current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current, false);

    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyTheme(next, true);
      });
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', function (e) {
      try {
        if (!localStorage.getItem('rk_theme')) {
          applyTheme(e.matches ? 'dark' : 'light', false);
        }
      } catch (err) {}
    });
  }

  /* ---------- 2. Sticky Header, Services Dropdown & Mobile Drawer ---------- */
  function initNavigation() {
    const header = document.querySelector('.site-header');
    const stickyBar = document.querySelector('.mobile-sticky-bar');

    function onScroll() {
      const y = window.scrollY || window.pageYOffset;
      if (header) header.classList.toggle('is-scrolled', y > 24);
      if (stickyBar) stickyBar.classList.toggle('is-visible', y > 140);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Desktop dropdown
    const dropdown = document.querySelector('.nav-dropdown');
    const trigger = dropdown ? dropdown.querySelector('.nav-dropdown-trigger') : null;

    if (dropdown && trigger) {
      trigger.addEventListener('click', function (e) {
        e.stopPropagation();
        const open = dropdown.classList.toggle('is-open');
        trigger.setAttribute('aria-expanded', String(open));
      });

      document.addEventListener('click', function (e) {
        if (!dropdown.contains(e.target)) {
          dropdown.classList.remove('is-open');
          trigger.setAttribute('aria-expanded', 'false');
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          dropdown.classList.remove('is-open');
          trigger.setAttribute('aria-expanded', 'false');
        }
      });
    }

    // Mobile bottom-sheet drawer
    const burger = document.querySelector('[data-drawer-open]');
    const drawer = document.getElementById('mobile-drawer');
    const backdrop = document.getElementById('drawer-backdrop');
    const closeBtns = document.querySelectorAll('[data-drawer-close]');

    function setDrawer(open) {
      if (!drawer || !backdrop) return;
      drawer.classList.toggle('is-open', open);
      backdrop.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', String(!open));
      document.body.style.overflow = open ? 'hidden' : '';
      if (burger) burger.setAttribute('aria-expanded', String(open));
    }

    if (burger) {
      burger.addEventListener('click', function () { setDrawer(true); });
    }
    closeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () { setDrawer(false); });
    });
    if (backdrop) {
      backdrop.addEventListener('click', function () { setDrawer(false); });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setDrawer(false);
    });

    // Smooth scroll to inline callback form (no modals)
    document.querySelectorAll('[data-scroll-to-form]').forEach(function (link) {
      link.addEventListener('click', function (e) {
        const targetId = link.getAttribute('data-scroll-to-form') || 'callback-form';
        const target = document.getElementById(targetId);
        if (target) {
          e.preventDefault();
          setDrawer(false);
          target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
          const firstInput = target.querySelector('input:not([type="checkbox"]), select');
          if (firstInput) {
            setTimeout(function () { firstInput.focus({ preventScroll: true }); }, 450);
          }
        }
      });
    });
  }

  /* ---------- 3. Button Ripple Effect ---------- */
  function initRipple() {
    if (prefersReducedMotion) return;
    document.addEventListener('click', function (e) {
      const btn = e.target.closest('.btn');
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      const wave = document.createElement('span');
      wave.className = 'ripple-wave';
      wave.style.width = wave.style.height = size + 'px';
      wave.style.left = (e.clientX - rect.left - size / 2) + 'px';
      wave.style.top = (e.clientY - rect.top - size / 2) + 'px';
      btn.appendChild(wave);
      setTimeout(function () { wave.remove(); }, 600);
    });
  }

  /* ---------- 4. Scroll Reveal & Animated Counters ---------- */
  function initScrollEffects() {
    const revealEls = document.querySelectorAll('[data-reveal]');
    if (revealEls.length) {
      if (prefersReducedMotion || !('IntersectionObserver' in window)) {
        revealEls.forEach(function (el) { el.classList.add('is-revealed'); });
      } else {
        const io = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-revealed');
              io.unobserve(entry.target);
            }
          });
        }, { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });

        revealEls.forEach(function (el) { io.observe(el); });
      }
    }

    const counters = document.querySelectorAll('[data-counter]');
    if (counters.length) {
      function animateCounter(el) {
        const target = parseInt(el.getAttribute('data-counter'), 10);
        const suffix = el.getAttribute('data-suffix') || '';
        const prefix = el.getAttribute('data-prefix') || '';
        if (isNaN(target)) return;

        if (prefersReducedMotion) {
          el.textContent = prefix + target + suffix;
          return;
        }

        const duration = 1100;
        const start = performance.now();
        function tick(now) {
          const progress = Math.min((now - start) / duration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          const val = Math.round(eased * target);
          el.textContent = prefix + val + suffix;
          if (progress < 1) requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }

      if (!('IntersectionObserver' in window)) {
        counters.forEach(animateCounter);
      } else {
        const cio = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              animateCounter(entry.target);
              cio.unobserve(entry.target);
            }
          });
        }, { threshold: 0.35 });

        counters.forEach(function (el) { cio.observe(el); });
      }
    }
  }

  /* ---------- 5. Hero Multi-Layer Parallax (Desktop Only) ---------- */
  function initParallax() {
    if (prefersReducedMotion) return;
    const layers = document.querySelectorAll('[data-parallax]');
    if (!layers.length) return;

    let ticking = false;
    function update() {
      ticking = false;
      if (!isDesktop()) {
        layers.forEach(function (l) { l.style.transform = ''; });
        return;
      }
      const scrollY = Math.min(window.scrollY || 0, 720);
      layers.forEach(function (layer) {
        const speed = parseFloat(layer.getAttribute('data-parallax')) || 0.12;
        layer.style.transform = 'translate3d(0, ' + (scrollY * speed).toFixed(1) + 'px, 0)';
      });
    }

    window.addEventListener('scroll', function () {
      if (!ticking) {
        requestAnimationFrame(update);
        ticking = true;
      }
    }, { passive: true });
  }

  /* ---------- 6. FAQ Accordion (Collapsed by Default) ---------- */
  function initFaq() {
    document.querySelectorAll('.faq-trigger').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const item = btn.closest('.faq-item');
        const isOpen = item.classList.contains('is-open');
        item.classList.toggle('is-open', !isOpen);
        btn.setAttribute('aria-expanded', String(!isOpen));
      });
    });
  }

  /* ---------- 7. Swipe Carousels Controls ---------- */
  function initCarousels() {
    document.querySelectorAll('[data-carousel]').forEach(function (shell) {
      const track = shell.querySelector('.snap-carousel');
      const prev = shell.querySelector('[data-carousel-prev]');
      const next = shell.querySelector('[data-carousel-next]');
      if (!track) return;

      function step(dir) {
        const slide = track.querySelector('.snap-slide');
        const width = slide ? slide.getBoundingClientRect().width + 16 : 320;
        track.scrollBy({ left: dir * width, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      }

      if (prev) prev.addEventListener('click', function () { step(-1); });
      if (next) next.addEventListener('click', function () { step(1); });
    });
  }

  /* ---------- 8. Quiz Calculator «Подобрать обслуживание за 1 минуту» ---------- */
  function initServiceQuiz() {
    const quiz = document.getElementById('service-quiz');
    if (!quiz) return;

    const steps = Array.from(quiz.querySelectorAll('.quiz-step'));
    const fill = quiz.querySelector('.quiz-progress-fill');
    const stepLabel = quiz.querySelector('.quiz-step-label');
    const prevBtn = quiz.querySelector('[data-quiz-prev]');
    const nextBtn = quiz.querySelector('[data-quiz-next]');
    let current = 0;

    const state = {
      format: 'Ресторан / гастробар',
      registers: '2 кассы',
      modules: [],
      district: 'ЦАО / Центр Москвы'
    };

    function updateStep() {
      steps.forEach(function (s, idx) {
        s.classList.toggle('is-active', idx === current);
      });
      if (fill) fill.style.width = (((current + 1) / steps.length) * 100) + '%';
      if (stepLabel) stepLabel.textContent = 'Шаг ' + (current + 1) + ' из ' + steps.length;
      if (prevBtn) prevBtn.style.visibility = current === 0 ? 'hidden' : 'visible';
      if (nextBtn) {
        nextBtn.style.display = current === steps.length - 1 ? 'none' : 'inline-flex';
      }
      if (current === steps.length - 1) renderRecommendation();
    }

    function renderRecommendation() {
      let plan = 'Standart';
      let price = 'от 6 000 ₽/мес';
      let note = 'Оптимально для стабильной работы касс, ЕГАИС/Честного Знака и быстрой удалённой поддержки.';

      const hasComplex = state.modules.includes('ЕГАИС / Честный Знак') || state.modules.includes('StoreHouse / Склад') || state.modules.includes('1С / CRM / QR-меню');
      const hasInfra = state.modules.includes('Сервер в ДЦ / Бэкапы') || state.modules.includes('Телефония Asterisk');
      const manyRegs = state.registers === '3–4 кассы' || state.registers === '5+ касс';

      if (hasInfra || (manyRegs && hasComplex)) {
        plan = 'All Inclusive';
        price = 'индивидуально (ориентир от 9 500 ₽/мес)';
        note = 'Приоритетный SLA 15 минут, круглосуточный мониторинг, резервирование и выделенный инженер по Москве и МО.';
      } else if (state.registers === '1 касса' && !hasComplex) {
        plan = 'Lite';
        price = 'от 4 000 ₽/мес';
        note = 'Базовая защита одной кассы, удалённая диагностика и плановое обновление r_keeper.';
      }

      const planEl = quiz.querySelector('[data-quiz-plan]');
      const priceEl = quiz.querySelector('[data-quiz-price]');
      const noteEl = quiz.querySelector('[data-quiz-note]');
      const summaryEl = quiz.querySelector('[data-quiz-summary]');
      const hiddenComment = quiz.querySelector('input[name="comment"]');

      if (planEl) planEl.textContent = 'Тариф ' + plan;
      if (priceEl) priceEl.textContent = price;
      if (noteEl) noteEl.textContent = note;

      const summaryText = state.format + ', ' + state.registers + ', район: ' + state.district +
        (state.modules.length ? ', модули: ' + state.modules.join(', ') : ', базовый контур');
      if (summaryEl) summaryEl.textContent = summaryText;
      if (hiddenComment) hiddenComment.value = 'Квиз: ' + summaryText + ' → ' + plan;
    }

    quiz.querySelectorAll('[data-quiz-single]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const group = btn.getAttribute('data-quiz-single');
        quiz.querySelectorAll('[data-quiz-single="' + group + '"]').forEach(function (b) {
          b.classList.remove('is-selected');
        });
        btn.classList.add('is-selected');
        state[group] = btn.getAttribute('data-value');
      });
    });

    quiz.querySelectorAll('[data-quiz-multi]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        const val = btn.getAttribute('data-value');
        btn.classList.toggle('is-selected');
        const idx = state.modules.indexOf(val);
        if (idx >= 0) state.modules.splice(idx, 1);
        else state.modules.push(val);
      });
    });

    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (current > 0) { current--; updateStep(); }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (current < steps.length - 1) { current++; updateStep(); }
      });
    }

    updateStep();
  }

  /* ---------- 9. Mini-Quiz «Что у вас сломалось?» (Аварийная помощь) ---------- */
  function initSosMiniQuiz() {
    const box = document.getElementById('sos-mini-quiz');
    if (!box) return;

    const advice = {
      kassa: {
        title: 'Касса / фискальный регистратор не печатает или зависла',
        steps: [
          'Не выключайте фискальный регистратор из розетки резко — проверьте, открыта ли смена и нет ли замятия чековой ленты.',
          'Убедитесь, что на системном блоке кассы горит индикатор сети и запущена служба Cash Server.',
          'Если чек не уходит в ОФД, касса может работать автономно до 30 дней — продажи не потеряются.'
        ],
        preset: 'Срочно: проблема с кассой / фискальным регистратором'
      },
      egais: {
        title: 'Касса не уходит в ЕГАИС (ошибка УТМ / таймаут)',
        steps: [
          'Не паникуйте — в 80% случаев это зависание службы транспорта УТМ или обрыв обмена rkDExch.',
          'Проверьте интернет на кассовом сервере и убедитесь, что срок действия JaCarta / Рутокен ЭЦП 2.0 не истёк.',
          'Перезапускать УТМ вручную во время чека рискованно — инженер удалённо поднимет обмен за 15–30 минут.'
        ],
        preset: 'Срочно: касса не уходит в ЕГАИС'
      },
      chestnyjznak: {
        title: 'Не проходит проверка маркировки «Честный Знак»',
        steps: [
          'Проверьте, включён ли 2D-сканер в режим COM/HID и не перекрыт ли DataMatrix бликом или плёнкой.',
          'Убедитесь, что на кассе активен разрешительный режим и запущен локальный модуль ТС ПИоТ / rkDExch.',
          'При ошибке токена X-API-Key не перепривязывайте кассу сами — мы восстановим ключи по инструкции.'
        ],
        preset: 'Срочно: не работает Честный Знак / разрешительный режим'
      },
      storehouse: {
        title: 'StoreHouse не выгружает накладные или «поехали» остатки',
        steps: [
          'Не проводите повторную инвентаризацию поверх текущей — это задвоит списания.',
          'Проверьте, не заблокирована ли база StoreHouse антивирусом или не закончилось ли место на диске C:.',
          'Мы сделаем безопасный бэкап .SH и восстановим обмен с кассой и 1С без потери истории.'
        ],
        preset: 'Срочно: сбой StoreHouse / складского учёта'
      },
      network: {
        title: 'Пропала сеть, не видят друг друга кассы и кухонный принтер',
        steps: [
          'Проверьте питание коммутатора в кассовом шкафу (не отошёл ли патч-корд или ИБП).',
          'Если гости жалуются на Wi-Fi, а кассы стоят — проблема в гостевом VLAN, касса продолжит работу.',
          'Если стоит вся сеть, переключите резервный 4G-модем (если установлен) и оставьте заявку инженеру.'
        ],
        preset: 'Срочно: пропала локальная сеть / кассы не видят сервер'
      }
    };

    const panel = box.querySelector('.sos-advice-panel');
    const titleEl = box.querySelector('[data-sos-title]');
    const listEl = box.querySelector('[data-sos-list]');
    const callBtn = box.querySelector('[data-sos-call]');

    box.querySelectorAll('[data-sos-key]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        const key = chip.getAttribute('data-sos-key');
        const data = advice[key];
        if (!data) return;

        box.querySelectorAll('[data-sos-key]').forEach(function (c) { c.classList.remove('is-active'); });
        chip.classList.add('is-active');

        if (titleEl) titleEl.textContent = data.title;
        if (listEl) {
          listEl.innerHTML = data.steps.map(function (s) { return '<li>' + s + '</li>'; }).join('');
        }
        if (callBtn) {
          callBtn.setAttribute('data-preset-comment', data.preset);
        }
        if (panel) panel.hidden = false;
      });
    });

    if (callBtn) {
      callBtn.addEventListener('click', function () {
        const preset = callBtn.getAttribute('data-preset-comment') || '';
        const targetForm = document.getElementById('callback-form');
        if (targetForm && preset) {
          const commentField = targetForm.querySelector('textarea[name="comment"]');
          if (commentField) commentField.value = preset;
          targetForm.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'center' });
        }
      });
    }
  }

  /* ---------- 10. Pricing Toggle (tarify.html) ---------- */
  function initBillingToggle() {
    const toggleWrap = document.querySelector('[data-billing-switch]');
    if (!toggleWrap) return;

    const buttons = toggleWrap.querySelectorAll('[data-billing]');
    const priceNodes = document.querySelectorAll('[data-price-monthly]');

    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const mode = btn.getAttribute('data-billing');
        buttons.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        priceNodes.forEach(function (node) {
          node.textContent = mode === 'yearly'
            ? node.getAttribute('data-price-yearly')
            : node.getAttribute('data-price-monthly');
        });
      });
    });
  }

  /* ---------- 11. Datacenter Comparison Switcher (uslugi-datacenter.html) ---------- */
  function initDatacenterSwitcher() {
    const wrap = document.getElementById('dc-switcher');
    if (!wrap) return;
    const tabs = wrap.querySelectorAll('[data-dc-tab]');
    const panels = wrap.querySelectorAll('[data-dc-panel]');

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        const key = tab.getAttribute('data-dc-tab');
        tabs.forEach(function (t) { t.classList.toggle('is-active', t === tab); });
        panels.forEach(function (p) {
          p.classList.toggle('is-active', p.getAttribute('data-dc-panel') === key);
        });
      });
    });
  }

  /* ---------- 12. Pricing Filter & Search (ceny.html) ---------- */
  function initPricingFilter() {
    const table = document.getElementById('prices-table');
    if (!table) return;
    const pills = document.querySelectorAll('[data-price-filter]');
    const search = document.getElementById('price-search');
    const rows = Array.from(table.querySelectorAll('tbody tr'));

    let activeCat = 'all';

    function applyFilter() {
      const q = (search ? search.value : '').trim().toLowerCase();
      rows.forEach(function (row) {
        const cat = row.getAttribute('data-cat') || '';
        const text = row.textContent.toLowerCase();
        const matchCat = activeCat === 'all' || cat === activeCat;
        const matchText = !q || text.includes(q);
        row.style.display = (matchCat && matchText) ? '' : 'none';
      });
    }

    pills.forEach(function (pill) {
      pill.addEventListener('click', function () {
        activeCat = pill.getAttribute('data-price-filter');
        pills.forEach(function (p) { p.classList.toggle('is-active', p === pill); });
        applyFilter();
      });
    });

    if (search) {
      search.addEventListener('input', applyFilter);
    }
  }

  /* ---------- 13. Inline Forms (Demo Storage + Validation + Geo + Lead Magnet) ---------- */
  function initForms() {
    const moscowGeoDb = [
      { keys: ['цао', 'тверск', 'арбат', 'китай-город', 'белорус', 'центр', 'пресн', 'басман', 'замосквореч', 'мещан', 'таган', 'якиман', 'красносельск', 'сокольники'], eta: '30–50 минут', zone: 'ЦАО Москвы' },
      { keys: ['сао', 'свао', 'сокол', 'аэропорт', 'динамо', 'войков', 'отрадное', 'вднх', 'алтуфьев', 'дегунин', 'тимиряз'], eta: '35–55 минут', zone: 'САО / СВАО Москвы' },
      { keys: ['юао', 'ювао', 'речной', 'нагатин', 'коломн', 'орехов', 'марьин', 'кузьминк', 'люблин', 'текстильщик', 'печатник'], eta: '35–60 минут', zone: 'ЮАО / ЮВАО Москвы' },
      { keys: ['зао', 'сзао', 'строгин', 'щёпк', 'хорош', 'крылат', 'фили', 'кунцев', 'молодёж', 'проспект вернадского', 'раменк'], eta: '40–65 минут', zone: 'ЗАО / СЗАО Москвы' },
      { keys: ['вао', 'перов', 'новое косино', 'новокосино', 'измайлов', 'соколиная', 'восточн', 'черкизов'], eta: '40–65 минут', zone: 'ВАО Москвы' },
      { keys: ['зеленоград', 'крюково'], eta: '75–110 минут', zone: 'Зеленоград (МО)' },
      { keys: ['химки', 'куркино', 'сходня'], eta: '40–65 минут', zone: 'Химки (МО)' },
      { keys: ['мытищи', 'королёв', 'королев', 'долгие пруды', 'пушкино', 'ивантеев'], eta: '45–70 минут', zone: 'Северо-Восток МО' },
      { keys: ['красногорск', 'одинцово', 'новоиванов', 'барвих', 'строгин', 'нахабин', 'рублёв', 'рублев'], eta: '40–65 минут', zone: 'Запад Подмосковья' },
      { keys: ['балашиха', 'люберцы', 'реутов', 'железнодорож', 'щелково', 'щёлково', 'лыткарино', 'домодедово', 'подольск', 'видное', 'красногорск'], eta: '45–75 минут', zone: 'Ближнее Подмосковье' }
    ];

    document.querySelectorAll('form[data-ajax-form]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        const statusEl = form.querySelector('.form-status');
        const phoneInput = form.querySelector('input[type="tel"]');
        const emailInput = form.querySelector('input[type="email"]');
        const consent = form.querySelector('input[type="checkbox"][required]');

        function showStatus(type, html) {
          if (!statusEl) return;
          statusEl.className = 'form-status ' + (type === 'error' ? 'is-error' : 'is-success');
          statusEl.innerHTML = html;
        }

        if (consent && !consent.checked) {
          showStatus('error', 'Подтвердите согласие на обработку персональных данных, чтобы инженер мог вам перезвонить.');
          return;
        }

        if (phoneInput && phoneInput.value.replace(/\D/g, '').length < 10) {
          showStatus('error', 'Пожалуйста, укажите корректный номер телефона (например, +7 495 128-45-90 или +7 9XX XXX-XX-XX).');
          phoneInput.focus();
          return;
        }

        if (emailInput && emailInput.value && !emailInput.value.includes('@')) {
          showStatus('error', 'Проверьте адрес электронной почты.');
          emailInput.focus();
          return;
        }

        const formData = Object.fromEntries(new FormData(form).entries());
        const ticketId = 'MSK-' + Math.floor(10000 + Math.random() * 89999);
        const record = {
          id: ticketId,
          form: form.getAttribute('data-ajax-form') || 'lead',
          page: window.location.pathname,
          timestamp: new Date().toISOString(),
          data: formData
        };

        try {
          const existing = JSON.parse(localStorage.getItem('rk_leads_demo') || '[]');
          existing.push(record);
          localStorage.setItem('rk_leads_demo', JSON.stringify(existing));
        } catch (err) {}

        console.info('[РК-Инжиниринг Demo Lead]', record);

        // Special interactive response for Geo Checker
        if (form.getAttribute('data-ajax-form') === 'geo-check') {
          const query = (formData.district || '').toLowerCase();
          let matched = null;
          for (let i = 0; i < moscowGeoDb.length; i++) {
            if (moscowGeoDb[i].keys.some(function (k) { return query.includes(k); })) {
              matched = moscowGeoDb[i];
              break;
            }
          }
          if (matched) {
            showStatus('success', '<strong>Да, мы обслуживаем ' + matched.zone + '!</strong> Расчётное время приезда инженера: <strong>' + matched.eta + '</strong>, удалённое подключение — <strong>за 15 минут</strong>. Заявка №' + ticketId + ' принята, перезвоним в течение 15 минут.');
          } else if (query.includes('москв') || query.includes('мо') || query.includes('подмоск') || query.includes('област') || query.length > 2) {
            showStatus('success', '<strong>Да, выезжаем в ваш район Москвы и Московской области!</strong> Удалённая диагностика — 15 минут, выезд инженера — 45–90 минут. Заявка №' + ticketId + ' сохранена.');
          } else {
            showStatus('error', 'Укажите округ Москвы или город Московской области (например: ЦАО, Химки, Мытищи, Красногорск, Люберцы).');
            return;
          }
          form.reset();
          return;
        }

        // Special interactive response for Lead Magnet Checklist
        if (form.getAttribute('data-ajax-form') === 'lead-magnet') {
          showStatus('success', '<strong>Чек-лист готов!</strong> Скачивание файла началось автоматически, копия заявки №' + ticketId + ' сохранена — инженер свяжется в течение 15 минут, если нужна помощь.');
          const checklistText = [
            'ЧЕК-ЛИСТ: ЧТО ДЕЛАТЬ, ЕСЛИ КАССА r_keeper НЕ УХОДИТ В ЕГАИС',
            'РК-Инжиниринг · Обслуживание r_keeper в Москве и МО · +7 (495) 128-45-90',
            '------------------------------------------------------------',
            '1. Не паникуйте и НЕ перезагружайте резко сервер касс во время открытого чека.',
            '2. Проверьте индикатор сети на системном блоке и доступность интернета.',
            '3. Откройте http://localhost:8080 в браузере на кассовом сервере — работает ли веб-интерфейс УТМ?',
            '4. Если УТМ не открывается — проверьте запущена ли служба Transport (Службы Windows -> Transport).',
            '5. Проверьте срок действия сертификата на носителе JaCarta-2 / Рутокен ЭЦП 2.0.',
            '6. Проверьте, запущена ли служба rkDExch (обмен ЕГАИС в r_keeper) и нет ли ошибки в логе C:\\UCS\\rkDExch\\Logs.',
            '7. Убедитесь, что антивирус или брандмауэр не заблокировал порт 8080/8082.',
            '8. Если за 10 минут причина не найдена — звоните +7 (495) 128-45-90 (Москва и МО, 24/7). Восстановим обмен удалённо за 20–40 минут.'
          ].join('\n');
          const blob = new Blob([checklistText], { type: 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'checklist-egais-rkeeper-msk.txt';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
          form.reset();
          return;
        }

        showStatus(
          'success',
          '<strong>Спасибо! Заявка №' + ticketId + ' принята.</strong> Дежурный инженер свяжется с вами в течение <strong>15 минут</strong> (обслуживаем только Москву и Московскую область).'
        );
        form.reset();
      });
    });
  }

  /* ---------- Boot ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    initTheme();
    initNavigation();
    initRipple();
    initScrollEffects();
    initParallax();
    initFaq();
    initCarousels();
    initServiceQuiz();
    initSosMiniQuiz();
    initBillingToggle();
    initDatacenterSwitcher();
    initPricingFilter();
    initForms();
  });
})();
