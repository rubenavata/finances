// Efectes visuals: fons de partícules i xifres que compten. Respecta "reduir moviment".
const Fx = (() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Fons de partícules ----------
  function particles(canvas) {
    const ctx = canvas.getContext('2d');
    const mouse = { x: -9999, y: -9999 };
    let w, h, dpr, pts = [], raf = null;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(90, Math.max(28, w * h / 16000)));
      pts = Array.from({ length: n }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25,
        r: Math.random() * 1.4 + 0.4,
        hue: Math.random() < 0.75 ? '127,209,174' : '120,150,255',
      }));
      if (reduce) draw();
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      const max = 130;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (!reduce) {
          // lleugera repulsió del cursor
          const dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy;
          if (d2 < 140 * 140) { const f = (1 - Math.sqrt(d2) / 140) * 0.04; p.vx += dx * f / 40; p.vy += dy * f / 40; }
          p.vx *= 0.985; p.vy *= 0.985;
          p.vx += (Math.random() - 0.5) * 0.01; p.vy += (Math.random() - 0.5) * 0.01;
          p.x += p.vx; p.y += p.vy;
          if (p.x < -10) p.x = w + 10; if (p.x > w + 10) p.x = -10;
          if (p.y < -10) p.y = h + 10; if (p.y > h + 10) p.y = -10;
        }
        for (let j = i + 1; j < pts.length; j++) {
          const q = pts[j], dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy);
          if (d < max) {
            ctx.strokeStyle = `rgba(127,209,174,${(1 - d / max) * 0.12})`;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
          }
        }
        ctx.fillStyle = `rgba(${p.hue},0.7)`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
    window.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
    document.addEventListener('visibilitychange', () => {
      if (reduce) return;
      if (document.hidden) { cancelAnimationFrame(raf); raf = null; } else if (!raf) raf = requestAnimationFrame(draw);
    });
    resize();
    if (!reduce) raf = requestAnimationFrame(draw);
  }

  // ---------- Xifres que compten ----------
  // Llegeix "4.669,10 €" o "6,0 %" del text i l'anima des de 0 fins al valor.
  function countUp(root) {
    if (reduce) return;
    root.querySelectorAll('.hero-value, .tile-value, .actiu-valor, .trim-total strong').forEach(el => {
      const txt = el.textContent.trim();
      const m = txt.match(/^(−|-)?([\d.]+,\d{1,2})\s*(€|%)$/);
      if (!m) return;
      const signe = m[1] ? -1 : 1;
      const final = signe * parseFloat(m[2].replace(/\./g, '').replace(',', '.'));
      if (!final) return;
      const fmt = m[3] === '€' ? Fmt.eur : Fmt.pct;
      const t0 = performance.now(), dur = 900;
      const step = now => {
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4);
        el.textContent = k < 1 ? fmt(final * e) : txt;
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  // Efecte de llum que segueix el cursor a les targetes.
  function glow(root) {
    root.addEventListener('pointermove', e => {
      const c = e.target.closest('.card, .tile');
      if (!c) return;
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', `${e.clientX - r.left}px`);
      c.style.setProperty('--my', `${e.clientY - r.top}px`);
    }, { passive: true });
  }

  return { particles, countUp, glow, reduce };
})();
