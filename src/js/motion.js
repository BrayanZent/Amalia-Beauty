(function () {
  const prefiereMenosMovimiento =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- Revelado de secciones al hacer scroll ---
  const secciones = document.querySelectorAll('.fusion-reveal');
  const observerSecciones =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entradas) => {
            entradas.forEach((entrada) => {
              if (entrada.isIntersecting) {
                entrada.target.classList.add('is-visible');
                observerSecciones.unobserve(entrada.target);
              }
            });
          },
          { threshold: 0.15 }
        )
      : null;

  if (observerSecciones) {
    secciones.forEach((s) => observerSecciones.observe(s));
  } else {
    secciones.forEach((s) => s.classList.add('is-visible'));
  }

  // --- Giro 3D al aparecer (tarjetas de servicio y reseñas) ---
  const observerFlip =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entradas) => {
            entradas.forEach((entrada) => {
              if (entrada.isIntersecting) {
                entrada.target.classList.add('is-visible');
                observerFlip.unobserve(entrada.target);
              }
            });
          },
          { threshold: 0.2 }
        )
      : null;

  function observarFlip(el) {
    if (!observerFlip) {
      el.classList.add('is-visible');
      return;
    }
    observerFlip.observe(el);
  }

  document.querySelectorAll('.fusion-flip').forEach(observarFlip);

  // Las tarjetas de servicio las crea services.js de forma dinámica —
  // las detectamos cuando aparecen para aplicarles el mismo efecto.
  const listaServicios = document.getElementById('services-list');
  if (listaServicios && typeof MutationObserver !== 'undefined') {
    const mutObserver = new MutationObserver(() => {
      listaServicios.querySelectorAll('.service-card').forEach((tarjeta) => {
        if (!tarjeta.dataset.flipObservado) {
          tarjeta.dataset.flipObservado = 'true';
          observarFlip(tarjeta);
        }
      });
    });
    mutObserver.observe(listaServicios, { childList: true, subtree: true });
  }

  // --- Ondas de fondo ---
  // Están fijas a la pantalla y su patrón se repite sin fin, así que basta con
  // correr el punto de inicio del patrón para que fluyan durante todo el scroll.
  const ondas = document.querySelectorAll('.fusion-onda');

  function colocarOndas(scrollY) {
    ondas.forEach((onda) => {
      const velocidad = parseFloat(onda.dataset.velocidad || '0.2');
      onda.style.backgroundPositionY = -scrollY * velocidad + 'px';
    });
  }

  if (prefiereMenosMovimiento) return;

  // --- Parallax del hero ---
  const capasHero = document.querySelectorAll('.fusion-hero .fusion-parallax-layer');
  let ticking = false;

  function actualizarParallax() {
    ticking = false;
    const scrollY = window.scrollY || window.pageYOffset;

    capasHero.forEach((capa) => {
      const velocidad = parseFloat(capa.dataset.velocidad || '0.3');
      capa.style.transform = `translateY(${scrollY * velocidad}px)`;
    });

    colocarOndas(scrollY);
  }


  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        window.requestAnimationFrame(actualizarParallax);
        ticking = true;
      }
    },
    { passive: true }
  );

  actualizarParallax();

  // --- Efecto "florece" al tocar un día del calendario ---
  document.addEventListener(
    'pointerdown',
    (evento) => {
      const dia = evento.target.closest('.cal-day');
      if (!dia) return;
      dia.classList.remove('fusion-bloom');
      // Forzar reflow para poder reiniciar la animación si se toca varias veces seguidas.
      void dia.offsetWidth;
      dia.classList.add('fusion-bloom');
      dia.addEventListener(
        'animationend',
        () => dia.classList.remove('fusion-bloom'),
        { once: true }
      );
    },
    { passive: true }
  );
})();
