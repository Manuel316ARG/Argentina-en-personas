/**
 * main.js – Argentina en Personas
 *
 * Contenido:
 *   1. Idioma y personalización cultural (DOM + i18n)
 *   2. Mensaje de bienvenida según la hora del día y el idioma
 *   3. Menús desplegables (eventos mouseover / mouseout)
 *   4. Slider de imágenes (setInterval + navegación manual)
 *   5. Inicio
 *
 * Buenas prácticas aplicadas:
 *   - Mejora progresiva: el HTML funciona sin JavaScript; el script solo lo mejora.
 *   - Todo dentro de una IIFE con "use strict" (no se contamina el ámbito global).
 *   - Textos insertados con textContent / createElement (nunca innerHTML) para evitar XSS.
 *   - Accesibilidad: ARIA, teclado (Tab, Enter, Espacio, Esc, flechas), foco visible,
 *     pausa del slider (WCAG 2.2.2) y respeto de "prefers-reduced-motion".
 *   - localStorage dentro de try/catch (puede estar bloqueado por el navegador).
 */
(function () {
  'use strict';

  var I18N = window.AEP_I18N || { en: {}, ui: { es: {}, en: {} } };
  var IDIOMAS = ['es', 'en'];
  var CLAVE_IDIOMA = 'aep-idioma';
  var idioma = 'es';

  /* ===================================================================
   * 1. IDIOMA Y PERSONALIZACIÓN CULTURAL
   * =================================================================== */

  /** Devuelve un texto de interfaz en el idioma actual (puede ser función). */
  function ui(clave) {
    var valor = (I18N.ui[idioma] || {})[clave];
    if (typeof valor === 'function') {
      return valor.apply(null, Array.prototype.slice.call(arguments, 1));
    }
    return valor === undefined ? '' : valor;
  }

  function leerPreferencia() {
    try { return localStorage.getItem(CLAVE_IDIOMA); } catch (e) { return null; }
  }

  function guardarPreferencia(lang) {
    try { localStorage.setItem(CLAVE_IDIOMA, lang); } catch (e) { /* almacenamiento bloqueado */ }
  }

  /** Prioridad: elección guardada > idioma del navegador > español. */
  function detectarIdioma() {
    var guardado = leerPreferencia();
    if (IDIOMAS.indexOf(guardado) !== -1) return guardado;
    var preferidos = navigator.languages && navigator.languages.length
      ? navigator.languages : [navigator.language || 'es'];
    for (var i = 0; i < preferidos.length; i++) {
      var base = String(preferidos[i]).toLowerCase().slice(0, 2);
      if (IDIOMAS.indexOf(base) !== -1) return base;
    }
    return 'es';
  }

  // Guarda el contenido original (español) para poder restaurarlo al volver a "ES".
  var originales = new WeakMap();
  function obtenerOriginal(el) {
    var o = originales.get(el);
    if (!o) {
      o = { texto: el.textContent, attrs: {} };
      originales.set(el, o);
    }
    return o;
  }

  /** Recorre el DOM y reemplaza textos y atributos según data-i18n / data-i18n-attr. */
  function traducirDOM(lang) {
    var diccionario = I18N[lang] || {};

    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var o = obtenerOriginal(el);
      var traduccion = diccionario[el.getAttribute('data-i18n')];
      el.textContent = (lang === 'es' || traduccion === undefined) ? o.texto : traduccion;
    });

    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      var o = obtenerOriginal(el);
      el.getAttribute('data-i18n-attr').split(';').forEach(function (par) {
        var partes = par.split(':');
        var atributo = partes[0];
        var traduccion = diccionario[partes[1]];
        if (!(atributo in o.attrs)) o.attrs[atributo] = el.getAttribute(atributo);
        el.setAttribute(atributo, (lang === 'es' || traduccion === undefined) ? o.attrs[atributo] : traduccion);
      });
    });

    document.documentElement.setAttribute('lang', lang);

    // El contenido que todavía no está traducido (biografías, etc.) se declara
    // en español para que los lectores de pantalla lo pronuncien correctamente.
    document.querySelectorAll('[data-es-only]').forEach(function (el) {
      if (lang === 'es') el.removeAttribute('lang'); else el.setAttribute('lang', 'es');
    });
  }

  /**
   * Ajuste cultural de la navegación.
   * - Público local (español): orden habitual, con los personajes primero porque ya
   *   son figuras conocidas.
   * - Público internacional (inglés): "Identidad" va antes de "Personajes", ya que
   *   quien no conoce el país necesita primero el contexto cultural.
   */
  var ORDEN_NAV = {
    es: ['home', 'characters', 'identity', 'timeline', 'lang'],
    en: ['home', 'identity', 'characters', 'timeline', 'lang']
  };

  function adaptarNavegacion(lang) {
    var lista = document.querySelector('.nav-list');
    if (!lista) return;
    var porId = {};
    Array.prototype.forEach.call(lista.children, function (li) { porId[li.getAttribute('data-nav')] = li; });
    ORDEN_NAV[lang].forEach(function (id) { if (porId[id]) lista.appendChild(porId[id]); });
    document.body.setAttribute('data-audiencia', lang === 'en' ? 'internacional' : 'local');
  }

  function actualizarBotonesIdioma(lang) {
    document.querySelectorAll('.lang-switch button[data-lang]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-lang') === lang));
    });
  }

  function cambiarIdioma(lang, persistir) {
    if (IDIOMAS.indexOf(lang) === -1) return;
    idioma = lang;
    traducirDOM(lang);
    adaptarNavegacion(lang);
    actualizarBotonesIdioma(lang);
    renderBienvenida();
    // Los demás componentes (slider, menús) actualizan sus etiquetas ARIA.
    document.dispatchEvent(new CustomEvent('aep:idioma', { detail: { lang: lang } }));
    if (persistir) guardarPreferencia(lang);
  }

  function iniciarSelectorIdioma() {
    document.querySelectorAll('.lang-switch button[data-lang]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        cambiarIdioma(btn.getAttribute('data-lang'), true);
      });
    });
  }

  /* ===================================================================
   * 2. MENSAJE DE BIENVENIDA (hora del día + idioma)
   * =================================================================== */

  var periodoMostrado = null;
  var relojAR = null;

  /** mañana 5–11 h, tarde 12–19 h, noche 20–4 h (hora local del visitante). */
  function periodoDelDia(hora) {
    if (hora >= 5 && hora < 12) return 'manana';
    if (hora >= 12 && hora < 20) return 'tarde';
    return 'noche';
  }

  function formatear(opciones) {
    try {
      return new Intl.DateTimeFormat(ui('locale'), opciones).format(new Date());
    } catch (e) {
      return '';
    }
  }

  function renderBienvenida() {
    var contenedor = document.getElementById('welcome-message');
    if (!contenedor) return;

    periodoMostrado = periodoDelDia(new Date().getHours());

    var saludo = document.createElement('strong');
    saludo.className = 'welcome-greeting';
    saludo.textContent = ui('greeting_' + periodoMostrado);

    var mensaje = document.createElement('span');
    mensaje.className = 'welcome-text';
    mensaje.textContent = ui('welcome_' + periodoMostrado);

    var hijos = [saludo, mensaje];

    // Sugerencia cultural solo para el público internacional.
    if (idioma === 'en') {
      var tip = document.createElement('a');
      tip.className = 'welcome-tip';
      tip.href = 'identidad.html';
      tip.textContent = ui('tip');
      hijos.push(tip);
    }

    // La hora se actualiza aparte para no re-leer todo el mensaje en voz alta.
    relojAR = document.createElement('span');
    relojAR.className = 'welcome-meta';
    relojAR.setAttribute('aria-live', 'off');
    hijos.push(relojAR);

    contenedor.replaceChildren.apply(contenedor, hijos);
    actualizarReloj();
  }

  function actualizarReloj() {
    if (!relojAR) return;
    var fecha = formatear({ weekday: 'long', day: 'numeric', month: 'long' });
    var hora = formatear({ hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });
    relojAR.textContent = fecha && hora ? ui('today') + ' ' + fecha + ' · ' + ui('timeAR') + ': ' + hora : '';

    // Si cambió el período del día (p. ej. de tarde a noche), se renueva el saludo.
    if (periodoDelDia(new Date().getHours()) !== periodoMostrado) renderBienvenida();
  }

  function iniciarBienvenida() {
    if (!document.getElementById('welcome-message')) return;
    setInterval(actualizarReloj, 30000);
  }

  /* ===================================================================
   * 3. MENÚS DESPLEGABLES (mouseover / mouseout)
   * =================================================================== */

  function iniciarMenus() {
    var menus = document.querySelectorAll('.has-dropdown');
    var DEMORA_CIERRE = 200; // ms: evita que el menú parpadee al mover el mouse entre opciones

    menus.forEach(function (item) {
      var enlace = item.querySelector(':scope > a');
      var submenu = item.querySelector(':scope > .dropdown');
      if (!enlace || !submenu) return;

      // Botón que permite abrir el submenú con teclado y pantallas táctiles.
      var boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'dropdown-toggle';
      boton.setAttribute('aria-expanded', 'false');
      boton.setAttribute('aria-controls', submenu.id);
      boton.textContent = '▾';
      enlace.insertAdjacentElement('afterend', boton);

      var temporizador = null;
      var tipoPuntero = 'mouse';

      function abrir() {
        clearTimeout(temporizador);
        // Cierra los demás menús abiertos.
        menus.forEach(function (otro) { if (otro !== item) otro.classList.remove('is-open'); });
        item.classList.add('is-open');
        boton.setAttribute('aria-expanded', 'true');
      }

      function cerrar() {
        clearTimeout(temporizador);
        item.classList.remove('is-open');
        boton.setAttribute('aria-expanded', 'false');
      }

      // Los toques en pantallas táctiles generan mouseover/mouseout "emulados" que
      // abrirían y cerrarían el menú al instante: se detecta el tipo de puntero y,
      // si es táctil, el menú se maneja solo con el botón (evento click).
      item.addEventListener('pointerover', function (e) { tipoPuntero = e.pointerType; }, true);

      // --- Eventos pedidos: mouseover abre, mouseout cierra ---
      item.addEventListener('mouseover', function () {
        if (tipoPuntero === 'touch') return;
        abrir();
      });
      item.addEventListener('mouseout', function (e) {
        if (tipoPuntero === 'touch') return;
        // mouseout se dispara también al pasar entre hijos: solo cerramos si el
        // mouse salió realmente del elemento <li>.
        if (e.relatedTarget && item.contains(e.relatedTarget)) return;
        clearTimeout(temporizador);
        temporizador = setTimeout(cerrar, DEMORA_CIERRE);
      });

      // --- Teclado y táctil ---
      boton.addEventListener('click', function () {
        if (item.classList.contains('is-open')) cerrar(); else abrir();
      });

      item.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && item.classList.contains('is-open')) {
          cerrar();
          boton.focus();
        }
      });

      item.addEventListener('focusout', function (e) {
        if (!e.relatedTarget || !item.contains(e.relatedTarget)) cerrar();
      });

      function actualizarEtiqueta() {
        boton.setAttribute('aria-label', ui('submenu', enlace.textContent.trim()));
      }
      document.addEventListener('aep:idioma', actualizarEtiqueta);
      actualizarEtiqueta();
    });

    // Un clic fuera de la navegación cierra cualquier menú abierto.
    document.addEventListener('click', function (e) {
      menus.forEach(function (item) {
        if (!item.contains(e.target)) {
          item.classList.remove('is-open');
          var b = item.querySelector('.dropdown-toggle');
          if (b) b.setAttribute('aria-expanded', 'false');
        }
      });
    });
  }

  /* ===================================================================
   * 4. SLIDER DE IMÁGENES (setInterval + navegación manual)
   * =================================================================== */

  function iniciarSlider(raiz) {
    var pista = raiz.querySelector('.slider-track');
    var slides = Array.prototype.slice.call(pista.children);
    if (slides.length < 2) return;

    var INTERVALO = 5000; // ms entre diapositivas
    var actual = 0;
    var temporizador = null;
    var pausadoPorUsuario = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var pausadoTemporal = false; // mouse o foco dentro del slider

    raiz.classList.add('is-ready');
    raiz.setAttribute('role', 'region');

    // --- Controles creados con el DOM ---
    function crearBoton(clase, texto) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = clase;
      b.textContent = texto;
      return b;
    }

    var controles = document.createElement('div');
    controles.className = 'slider-controls';
    var btnPrev = crearBoton('slider-btn', '‹');
    var btnNext = crearBoton('slider-btn', '›');
    var btnPausa = crearBoton('slider-pause', '');
    var puntos = document.createElement('div');
    puntos.className = 'slider-dots';

    var dots = slides.map(function (_, i) {
      var d = crearBoton('slider-dot', '');
      d.addEventListener('click', function () { irA(i); });
      puntos.appendChild(d);
      return d;
    });

    controles.appendChild(btnPrev);
    controles.appendChild(puntos);
    controles.appendChild(btnNext);
    controles.appendChild(btnPausa);
    raiz.appendChild(controles);

    // --- Lógica ---
    function mostrar(indice) {
      actual = (indice + slides.length) % slides.length;
      slides.forEach(function (s, i) { s.classList.toggle('is-active', i === actual); });
      dots.forEach(function (d, i) {
        if (i === actual) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
    }

    function detener() {
      if (temporizador !== null) {
        clearInterval(temporizador);
        temporizador = null;
      }
    }

    function iniciar() {
      detener();
      if (!pausadoPorUsuario && !pausadoTemporal && !document.hidden) {
        temporizador = setInterval(function () { mostrar(actual + 1); }, INTERVALO);
      }
      // Mientras avanza solo, no se anuncia cada cambio; si está detenido, sí.
      pista.setAttribute('aria-live', temporizador === null ? 'polite' : 'off');
    }

    function irA(indice) {
      mostrar(indice);
      iniciar(); // reinicia la cuenta para que la diapositiva elegida no cambie enseguida
    }

    function actualizarEtiquetas() {
      raiz.setAttribute('aria-roledescription', ui('carousel'));
      slides.forEach(function (s, i) {
        s.setAttribute('role', 'group');
        s.setAttribute('aria-roledescription', ui('slide'));
        s.setAttribute('aria-label', ui('slideOf', i + 1, slides.length));
      });
      dots.forEach(function (d, i) { d.setAttribute('aria-label', ui('goTo', i + 1)); });
      btnPrev.setAttribute('aria-label', ui('prev'));
      btnNext.setAttribute('aria-label', ui('next'));
      btnPausa.textContent = pausadoPorUsuario ? ui('play') : ui('pause');
      btnPausa.setAttribute('aria-label', pausadoPorUsuario ? ui('playLabel') : ui('pauseLabel'));
      btnPausa.setAttribute('aria-pressed', String(pausadoPorUsuario));
    }

    // --- Eventos ---
    btnPrev.addEventListener('click', function () { irA(actual - 1); });
    btnNext.addEventListener('click', function () { irA(actual + 1); });
    btnPausa.addEventListener('click', function () {
      pausadoPorUsuario = !pausadoPorUsuario;
      actualizarEtiquetas();
      iniciar();
    });

    // Pausa mientras el usuario interactúa con el slider.
    raiz.addEventListener('mouseenter', function () { pausadoTemporal = true; iniciar(); });
    raiz.addEventListener('mouseleave', function () { pausadoTemporal = false; iniciar(); });
    raiz.addEventListener('focusin', function () { pausadoTemporal = true; iniciar(); });
    raiz.addEventListener('focusout', function (e) {
      if (!e.relatedTarget || !raiz.contains(e.relatedTarget)) { pausadoTemporal = false; iniciar(); }
    });

    // No gastar recursos si la pestaña no está visible.
    document.addEventListener('visibilitychange', iniciar);

    // Flechas del teclado.
    raiz.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { irA(actual - 1); e.preventDefault(); }
      if (e.key === 'ArrowRight') { irA(actual + 1); e.preventDefault(); }
    });

    // Deslizar con el dedo en pantallas táctiles.
    var inicioX = null;
    var inicioY = null;
    pista.addEventListener('pointerdown', function (e) { inicioX = e.clientX; inicioY = e.clientY; });
    pista.addEventListener('pointerup', function (e) {
      if (inicioX === null) return;
      var dx = e.clientX - inicioX;
      var dy = e.clientY - inicioY;
      inicioX = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) irA(actual + (dx < 0 ? 1 : -1));
    });
    pista.addEventListener('pointercancel', function () { inicioX = null; });

    document.addEventListener('aep:idioma', actualizarEtiquetas);

    mostrar(0);
    actualizarEtiquetas();
    iniciar();
  }

  /* ===================================================================
   * 5. INICIO
   * =================================================================== */

  function init() {
    iniciarMenus();
    document.querySelectorAll('.slider').forEach(iniciarSlider);
    iniciarSelectorIdioma();
    iniciarBienvenida();
    cambiarIdioma(detectarIdioma(), false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
