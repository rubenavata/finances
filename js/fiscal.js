// Motor fiscal per a un autònom en estimació directa simplificada.
// Funcions pures: reben els moviments i la configuració i no toquen la UI.
const Fiscal = (() => {
  const F = typeof Fmt !== 'undefined' ? Fmt : require('./format.js');

  // Escala general IRPF (estatal + autonòmica de referència). Aproximació orientativa.
  const ESCALA = [[12450, 0.19], [20200, 0.24], [35200, 0.30], [60000, 0.37], [300000, 0.45], [Infinity, 0.47]];
  const MINIM_PERSONAL = 5550;
  const LIMIT_DIFICIL_JUSTIFICACIO = 2000;
  const TERMINIS = { 1: '20 d’abril', 2: '20 de juliol', 3: '20 d’octubre', 4: '30 de gener' };

  function escala(base) {
    let quota = 0, anterior = 0;
    for (const [limit, tipus] of ESCALA) {
      if (base <= anterior) break;
      quota += (Math.min(base, limit) - anterior) * tipus;
      anterior = limit;
    }
    return quota;
  }

  // Imports d'un moviment d'activitat: `import` és sempre la base imposable.
  function linia(m) {
    const base = +m.import || 0;
    const iva = base * (+m.ivaPct || 0) / 100;
    const ret = m.tipus === 'ingres' ? base * (+m.retencioPct || 0) / 100 : 0;
    return { base, iva, ret, total: base + iva - ret };
  }

  function resum(movs, year, qFrom, qTo) {
    const r = { ingressos: 0, ivaRepercutit: 0, retencions: 0, ingressosAmbRetencio: 0, despeses: 0, ivaSuportat: 0 };
    for (const m of movs) {
      if (m.ambit !== 'activitat' || F.year(m.data) !== year) continue;
      const q = F.quarter(m.data);
      if (q < qFrom || q > qTo) continue;
      const l = linia(m);
      if (m.tipus === 'ingres') {
        r.ingressos += l.base;
        r.ivaRepercutit += l.iva;
        r.retencions += l.ret;
        if (l.ret > 0) r.ingressosAmbRetencio += l.base;
      } else if (m.deduible !== false) {
        r.despeses += l.base;
        r.ivaSuportat += l.iva;
      }
    }
    return r;
  }

  // Rendiment net en estimació directa simplificada.
  function rendiment(ingressos, despeses, pctDificil) {
    const previ = ingressos - despeses;
    const dificil = previ > 0 ? Math.min(previ * pctDificil / 100, LIMIT_DIFICIL_JUSTIFICACIO) : 0;
    return { previ, dificil, net: previ - dificil };
  }

  // Model 303: IVA del trimestre.
  function model303(movs, year, q) {
    const r = resum(movs, year, q, q);
    return {
      repercutit: F.r2(r.ivaRepercutit),
      suportat: F.r2(r.ivaSuportat),
      resultat: F.r2(r.ivaRepercutit - r.ivaSuportat),
      termini: TERMINIS[q],
    };
  }

  // Model 130: pagament fraccionat, acumulat des de l'1 de gener.
  // `reals` = { trimestre: import realment pagat } per descomptar el que ja s'ha ingressat de veritat.
  function model130(movs, year, q, cfg, reals = {}) {
    let anteriors = 0, out = null;
    for (let t = 1; t <= q; t++) {
      const r = resum(movs, year, 1, t);
      const rend = rendiment(r.ingressos, r.despeses, cfg.dificilJustificacio);
      const quota = Math.max(0, rend.net * 0.20);
      const aPagar = Math.max(0, quota - r.retencions - anteriors);
      out = {
        ingressos: F.r2(r.ingressos),
        despeses: F.r2(r.despeses),
        dificil: F.r2(rend.dificil),
        rendiment: F.r2(rend.net),
        quota: F.r2(quota),
        retencions: F.r2(r.retencions),
        anteriors: F.r2(anteriors),
        aPagar: F.r2(aPagar),
        termini: TERMINIS[q],
      };
      anteriors += reals[t] != null ? reals[t] : aPagar;
    }
    return out;
  }

  // No cal presentar el 130 si l'any anterior almenys el 70% dels ingressos tenien retenció.
  function exempcio130(movs, year) {
    const r = resum(movs, year, 1, 4);
    const pct = r.ingressos > 0 ? r.ingressosAmbRetencio / r.ingressos * 100 : 0;
    return { ingressos: r.ingressos, pct, exempt: r.ingressos > 0 && pct >= 70 };
  }

  // Previsió de l'IRPF anual de l'activitat (sense altres rendes ni deduccions).
  function previsioRenda(movs, year, cfg, opts = {}) {
    const r = resum(movs, year, 1, 4);
    const mesos = opts.mesos || 12;
    const factor = opts.projectar && mesos > 0 && mesos < 12 ? 12 / mesos : 1;
    const ingressos = r.ingressos * factor;
    const despeses = r.despeses * factor;
    const retencions = r.retencions * factor;
    const rend = rendiment(ingressos, despeses, cfg.dificilJustificacio);
    const base = Math.max(0, rend.net);
    const quota = Math.max(0, escala(base) - escala(Math.min(base, MINIM_PERSONAL)));
    const pagaments130 = opts.pagaments130 != null ? opts.pagaments130
      : opts.exempt130 ? 0 : Math.max(0, base * 0.20 - retencions);
    return {
      factor,
      ingressos: F.r2(ingressos),
      despeses: F.r2(despeses),
      dificil: F.r2(rend.dificil),
      rendiment: F.r2(rend.net),
      base: F.r2(base),
      quota: F.r2(quota),
      tipusMitja: base > 0 ? quota / base * 100 : 0,
      retencions: F.r2(retencions),
      pagaments130: F.r2(pagaments130),
      resultat: F.r2(quota - retencions - pagaments130),
    };
  }

  // Ingressos i despeses per mes (base imposable a l'activitat).
  function serieMensual(movs, ambit, mesos) {
    const map = Object.fromEntries(mesos.map(k => [k, { key: k, ingressos: 0, despeses: 0 }]));
    for (const m of movs) {
      if (m.ambit !== ambit) continue;
      const fila = map[F.monthKey(m.data)];
      if (!fila) continue;
      fila[m.tipus === 'ingres' ? 'ingressos' : 'despeses'] += +m.import || 0;
    }
    return mesos.map(k => map[k]);
  }

  // Afegeix a les dades reals uns moviments estimats per als mesos que queden de l'any,
  // a partir de la mitjana dels últims mesos complets amb activitat (màxim 6).
  // Així els trimestres futurs del 303 i del 130 tenen previsió amb el mateix càlcul.
  function projeccioAny(movs, avui) {
    const act = movs.filter(m => m.ambit === 'activitat');
    const mesActual = F.monthKey(avui);
    const primer = act.reduce((min, m) => (F.monthKey(m.data) < min ? F.monthKey(m.data) : min), mesActual);
    let base = F.lastMonths(7, mesActual).slice(0, 6).filter(k => k >= primer);
    if (!base.length) base = [mesActual];
    const sum = { ing: 0, ivaIng: 0, ret: 0, desp: 0, ivaDesp: 0 };
    for (const m of act) {
      if (!base.includes(F.monthKey(m.data))) continue;
      const l = linia(m);
      if (m.tipus === 'ingres') { sum.ing += l.base; sum.ivaIng += l.iva; sum.ret += l.ret; }
      else if (m.deduible !== false) { sum.desp += l.base; sum.ivaDesp += l.iva; }
    }
    const n = base.length;
    const mitjana = {
      ingressos: sum.ing / n,
      despeses: sum.desp / n,
      ivaIng: sum.ing ? sum.ivaIng / sum.ing * 100 : 0,
      ret: sum.ing ? sum.ret / sum.ing * 100 : 0,
      ivaDesp: sum.desp ? sum.ivaDesp / sum.desp * 100 : 0,
    };
    const y = F.year(avui), estimats = [];
    for (let mes = F.month(avui) + 1; mes <= 12; mes++) {
      const data = `${y}-${String(mes).padStart(2, '0')}-15`;
      if (mitjana.ingressos > 0) estimats.push({ ambit: 'activitat', tipus: 'ingres', data, import: mitjana.ingressos, ivaPct: mitjana.ivaIng, retencioPct: mitjana.ret, estimat: true });
      if (mitjana.despeses > 0) estimats.push({ ambit: 'activitat', tipus: 'despesa', data, import: mitjana.despeses, ivaPct: mitjana.ivaDesp, deduible: true, estimat: true });
    }
    return { moviments: movs.concat(estimats), mitjana, mesosBase: base };
  }

  return { ESCALA, MINIM_PERSONAL, TERMINIS, escala, linia, resum, rendiment, model303, model130, exempcio130, previsioRenda, serieMensual, projeccioAny };
})();

if (typeof module !== 'undefined') module.exports = Fiscal;
