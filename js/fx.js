// Efectes visuals: xifres que compten. Respecta "reduir moviment".
const Fx = (() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Xifres que compten ----------
  // Llegeix "4.669,10 €" o "6,0 %" del text i l'anima des de 0 fins al valor.
  function countUp(root) {
    if (reduce) return;
    root.querySelectorAll('.hero-big, .hero-value, .tile-value, .actiu-valor, .trim-total strong').forEach(el => {
      const txt = el.textContent.trim();
      const m = txt.match(/^(−|-)?([\d.]+(?:,\d{1,2})?)\s*(€|%)$/);
      if (!m) return;
      const signe = m[1] ? -1 : 1;
      const final = signe * parseFloat(m[2].replace(/\./g, '').replace(',', '.'));
      if (!final) return;
      const fmt = m[3] === '%' ? Fmt.pct : m[2].includes(',') ? Fmt.eur : Fmt.eur0;
      const t0 = performance.now(), dur = 900;
      const step = now => {
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
        el.textContent = k < 1 ? fmt(final * e) : txt;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  // Només els crida una arrencada antiga que el mòbil tenia guardada (barreja de versions):
  // no han de fallar mai, i es torna a carregar la pàgina per agafar-ho tot nou.
  function particles() {
    try {
      if (Date.now() - (+sessionStorage.getItem('avata-finances:barreja') || 0) < 60000) return;
      sessionStorage.setItem('avata-finances:barreja', Date.now());
      location.reload();
    } catch { /* continua amb el que hi ha */ }
  }
  const glow = () => {};

  return { countUp, reduce, particles, glow };
})();
