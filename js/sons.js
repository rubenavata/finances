// Sorollets de l'app, generats al moment (sense fitxers). Es poden apagar a Ajustos, per dispositiu.
const Sons = (() => {
  const KEY = 'avata-finances:sons';
  let ac = null, ultim = 0;
  const actiu = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };

  // Una nota curta: freqüència inicial i final, quan comença, quant dura i volum
  function nota(f0, f1, quan, dura, vol, tipus = 'sine') {
    const t = ac.currentTime + quan, o = ac.createOscillator(), g = ac.createGain();
    o.type = tipus;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dura);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    o.connect(g).connect(ac.destination);
    o.start(t); o.stop(t + dura + 0.02);
  }
  const SONS = {
    toc: () => nota(620, 420, 0, 0.06, 0.09),
    pestanya: () => nota(480, 640, 0, 0.07, 0.08),
    ull: () => { nota(700, 500, 0, 0.06, 0.08); nota(500, 760, 0.06, 0.08, 0.07); },
    be: () => { nota(784, 784, 0, 0.12, 0.1); nota(1175, 1175, 0.09, 0.26, 0.1); },
    mal: () => { nota(240, 190, 0, 0.14, 0.12, 'triangle'); nota(190, 150, 0.12, 0.18, 0.1, 'triangle'); },
  };
  function toca(nom) {
    if (!ac || !actiu()) return;
    // Els avisos només sonen si acabes de tocar alguna cosa, no quan l'app se sincronitza sola
    if ((nom === 'be' || nom === 'mal') && Date.now() - ultim > 6000) return;
    SONS[nom]();
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('button, a, summary, select, .seg label, label.btn-ghost, input[type="checkbox"]');
    if (!b || b.disabled || !actiu()) return;
    if (e.target.matches('.seg input')) return; // el toc a l'etiqueta ja ha sonat
    ultim = Date.now();
    try {
      if (!ac) {
        // «ambient»: no atura la música i respecta l'interruptor de silenci de l'iPhone
        if (navigator.audioSession) navigator.audioSession.type = 'ambient';
        ac = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (ac.state !== 'running') ac.resume();
      toca(b.matches('[data-ull]') ? 'ull' : b.matches('[data-nav]') ? 'pestanya' : 'toc');
    } catch { ac = null; /* sense so */ }
  }, true);

  return { toca, actiu, posa(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* només aquesta visita */ } } };
})();
globalThis.Sons = Sons;
