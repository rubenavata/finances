// Vistes de l'aplicació. Cada vista rep un contenidor buit i el context (desar, avisos, re-render).
const Views = (() => {
  const F = Fmt, esc = Fmt.esc;
  const ui = { filtres: { mes: null, ambit: 'tots', tipus: 'tots' }, fiscalAny: null, formAnterior: null };

  // ---------- Peces comunes ----------
  // "F-26-000035 Avi Lluís · Juliol" → "Avi Lluís"
  const nomClient = nota => {
    const t = String(nota || '').replace(/^[FR]-?[\d-]+\s*/, '').split(' · ')[0].replace(/\s*\(.*\)\s*$/, '').trim();
    return t || 'Sense nom';
  };
  const catLabel = m => Store.CATEGORIES[m.ambit]?.[m.tipus]?.[m.categoria] || m.categoria || '—';
  const ambitLabel = a => (a === 'activitat' ? 'Avata Studio' : 'Personal');
  const head = (t, sub = '') => `<header class="page-head"><h1>${t}</h1>${sub ? `<p>${sub}</p>` : ''}</header>`;
  const tile = (label, value, sub = '', cls = '') =>
    `<div class="tile ${cls}"><div class="tile-label">${label}</div><div class="tile-value">${value}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ''}</div>`;
  const empty = t => `<p class="empty">${t}</p>`;
  const sorted = movs => [...movs].sort((a, b) => b.data.localeCompare(a.data) || (b.creat || 0) - (a.creat || 0));
  const ultim = a => (a.historic.length ? a.historic[a.historic.length - 1] : null);
  const download = (name, text, type) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const readFile = file => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsText(file); });

  // ---------- Diners que entren i surten de veritat ----------
  const dataPagament = (y, q) => (q === 4 ? `${y + 1}-01-30` : `${y}-${['04', '07', '10'][q - 1]}-20`);
  // Import que passa pel banc: amb IVA i sense la retenció.
  const importCaixa = m => {
    if (m.ambit !== 'activitat') return +m.import || 0;
    const l = Fiscal.linia(m);
    return m.tipus === 'ingres' ? l.total : l.base + l.iva;
  };
  const esCobrat = m => !(m.ambit === 'activitat' && m.tipus === 'ingres' && m.cobrat === false);

  // Suma de cobraments, pagaments i impostos pagats entre `desde` (exclòs) i `fins` (inclòs).
  function flux(s, desde, fins) {
    let total = 0;
    for (const m of s.moviments) {
      if (m.tipus === 'ingres') {
        if (!esCobrat(m)) continue;
        const d = m.dataCobrament || m.data;
        if (d > desde && d <= fins) total += importCaixa(m);
      } else if (m.data > desde && m.data <= fins) total -= importCaixa(m);
    }
    for (let y = F.year(desde) - 1; y <= F.year(fins); y++) {
      for (const t of trimestres(s, y, fins).trimestres) {
        const d = dataPagament(y, t.q);
        if (t.pagat && d > desde && d <= fins) total -= t.pagatTotal ?? t.real.total;
      }
    }
    return total;
  }

  // Saldo d'un compte avui: l'últim saldo posat a mà + el que ha entrat i sortit després (si és el compte operatiu).
  function saldoCompte(s, a, avui = F.today()) {
    const u = ultim(a);
    if (!u) return null;
    const int = interessos(a, u.valor, u.data, avui);
    if (a.tipus !== 'compte' || !a.operatiu) return { valor: u.valor + int, base: u, flux: 0, interes: int };
    const fl = flux(s, u.data, avui);
    return { valor: u.valor + fl + int, base: u, flux: fl, interes: int };
  }

  // Interessos d'un compte remunerat des de l'últim saldo, nets de la retenció del 19% que aplica el banc.
  const RETENCIO_ESTALVI = 0.19;
  function interessos(a, valor, desde, avui) {
    if (a.tipus !== 'compte' || !a.tae) return 0;
    const dies = Math.max(0, (Date.parse(avui) - Date.parse(desde)) / 86400000);
    return valor * a.tae / 100 * dies / 365 * (1 - RETENCIO_ESTALVI);
  }
  const interesMensual = a => {
    const u = ultim(a);
    if (!u || !a.tae) return { brut: 0, net: 0 };
    const brut = u.valor * a.tae / 100 / 12;
    return { brut, net: brut * (1 - RETENCIO_ESTALVI) };
  };
  const subsMensual = s => (s.subscripcions || []).filter(x => x.actiu !== false).reduce((acc, x) => acc + x.import, 0);

  function pendentsCobrar(s) {
    const llista = s.moviments.filter(m => !esCobrat(m));
    // IVA de les factures pendents per trimestre: és d'Hisenda i ja surt dins del trimestre que toca
    const ivaPerTrim = {};
    let base = 0, iva = 0;
    for (const m of llista) {
      const l = Fiscal.linia(m);
      base += l.base - l.ret; iva += l.iva;
      const k = `${F.year(m.data)}-T${F.quarter(m.data)}`;
      ivaPerTrim[k] = (ivaPerTrim[k] || 0) + l.iva;
    }
    return { llista, total: llista.reduce((a, m) => a + importCaixa(m), 0), base, iva, ivaPerTrim };
  }

  // ---------- Càlculs de vista ----------
  function patrimoni(s) {
    let liquid = 0, invValor = 0, invAportat = 0;
    for (const a of s.actius) {
      const sc = saldoCompte(s, a);
      if (!sc) continue;
      if (a.tipus === 'inversio') { invValor += sc.valor; invAportat += sc.base.aportat || 0; } else liquid += sc.valor;
    }
    const rend = invValor - invAportat;
    const cobrar = pendentsCobrar(s);
    return { liquid, invValor, invAportat, total: liquid + invValor, rend, rendPct: invAportat > 0 ? rend / invAportat * 100 : 0, cobrar };
  }

  function seriePatrimoni(s) {
    const dates = [...new Set(s.actius.flatMap(a => a.historic.map(h => h.data)))].sort();
    return dates.map(d => ({
      label: F.date(d).slice(0, 5),
      value: s.actius.reduce((sum, a) => {
        let v = 0;
        for (const h of a.historic) { if (h.data <= d) v = h.valor; else break; }
        return sum + v;
      }, 0),
    }));
  }

  function exempcio(s, y) {
    const prev = Fiscal.exempcio130(s.moviments, y - 1);
    return prev.ingressos > 0 ? { ...prev, ref: y - 1 } : { ...Fiscal.exempcio130(s.moviments, y), ref: y };
  }

  // Imports realment pagats a Hisenda en un trimestre: { iva, irpf } (qualsevol pot ser null).
  const pagatReal = (s, clau) => {
    const p = s.pagats[clau];
    return p && typeof p === 'object' ? p : null;
  };

  // Trimestres d'un any: import real i previsió (amb mesos futurs estimats).
  function trimestres(s, y, avui) {
    const cfg = s.config, ex = exempcio(s, y);
    const yAvui = F.year(avui), qAvui = F.quarter(avui);
    const proj = y === yAvui ? Fiscal.projeccioAny(s.moviments, avui).moviments : s.moviments;
    const reals = {};
    for (let q = 1; q <= 4; q++) {
      const p = pagatReal(s, `${y}-T${q}`);
      if (p && p.irpf != null) reals[q] = p.irpf;
    }
    const out = [];
    let compReal = 0, compProj = 0; // IVA negatiu a compensar
    for (let q = 1; q <= 4; q++) {
      const estat = y < yAvui || (y === yAvui && q < qAvui) ? 'tancat' : q === qAvui && y === yAvui ? 'en-curs' : 'futur';
      const calc = (movs, comp) => {
        const iva = Fiscal.model303(movs, y, q);
        const net = iva.resultat + comp;
        const m130 = Fiscal.model130(movs, y, q, cfg, reals);
        const irpf = ex.exempt ? 0 : m130.aPagar;
        return { iva, m130, ivaPagar: Math.max(0, net), comp: net < 0 && q < 4 ? net : 0, irpf, total: Math.max(0, net) + irpf, retorn: q === 4 && net < 0 ? -net : 0 };
      };
      const real = calc(s.moviments, compReal);
      const prev = calc(proj, compProj);
      compReal = real.comp; compProj = prev.comp;
      const clau = `${y}-T${q}`, rp = pagatReal(s, clau);
      const pagatTotal = rp ? (rp.iva ?? real.ivaPagar) + (rp.irpf ?? real.irpf) : null;
      out.push({ q, clau, estat, real, prev, pagat: !!s.pagats[clau], realPagat: rp, pagatTotal, termini: Fiscal.TERMINIS[q] + (q === 4 ? ` de ${y + 1}` : ` de ${y}`) });
    }
    return { trimestres: out, exempt: ex };
  }

  function renda(s, y, avui, projectar) {
    const ex = exempcio(s, y);
    const yAvui = F.year(avui);
    const proj = projectar && y === yAvui;
    const movs = proj ? Fiscal.projeccioAny(s.moviments, avui).moviments : s.moviments;
    // Pagaments del 130: els reals quan es coneixen; si no, els calculats.
    let pagaments130 = 0;
    for (const t of trimestres(s, y, avui).trimestres) {
      if (t.realPagat && t.realPagat.irpf != null) pagaments130 += t.realPagat.irpf;
      else if (proj) pagaments130 += t.prev.irpf;
      else if (t.estat !== 'futur') pagaments130 += t.real.irpf;
    }
    return Fiscal.previsioRenda(movs, y, s.config, { exempt130: ex.exempt, pagaments130 });
  }

  // Tipus efectiu d'IRPF sobre el benefici (ingressos − despeses) de l'any, amb previsió.
  function tipusEfectiu(s, avui) {
    const r = renda(s, F.year(avui), avui, true);
    const benefici = r.ingressos - r.despeses;
    return benefici > 0 ? Math.min(1, r.quota / benefici) : 0;
  }

  // Tot el que encara s'ha de pagar a Hisenda fins avui (meritat i no marcat com a pagat).
  function pendents(s, avui) {
    const y = F.year(avui), llista = [];
    const afegir = (clau, titol, imp, termini) => { if (imp > 0.005 && !s.pagats[clau]) llista.push({ clau, titol, import: imp, termini }); };
    if (F.month(avui) === 1) {
      const t4 = trimestres(s, y - 1, avui).trimestres[3];
      afegir(t4.clau, `T4 ${y - 1}`, t4.real.total, t4.termini);
    }
    if (F.month(avui) <= 6) afegir(`${y - 1}-renda`, `Renda ${y - 1}`, renda(s, y - 1, avui, false).resultat, `30 de juny de ${y}`);
    for (const t of trimestres(s, y, avui).trimestres) {
      if (t.estat === 'futur') continue;
      afegir(t.clau, `T${t.q} ${y}${t.estat === 'en-curs' ? ' (fins avui)' : ''}`, t.real.total, t.termini);
    }
    afegir(`${y}-renda`, `Renda ${y} (meritada fins avui)`, renda(s, y, avui, false).resultat, `30 de juny de ${y + 1}`);
    return { llista, total: llista.reduce((a, b) => a + b.import, 0) };
  }

  function importHTML(m) {
    const signe = m.tipus === 'ingres' ? '+' : '−';
    return `<span class="${m.tipus === 'ingres' ? 'pos' : ''}">${signe}${esc(F.eur(+m.import))}</span>`;
  }

  function movList(movs) {
    return `<ul class="mov-list">${movs.map(m => `
      <li><span class="mov-date">${F.date(m.data).slice(0, 5)}</span>
        <span class="mov-main"><span>${esc(catLabel(m))}</span>${m.nota ? `<span class="muted small">${esc(m.nota)}</span>` : ''}</span>
        <span class="chip ${m.ambit}">${ambitLabel(m.ambit)}</span>
        <span class="num">${importHTML(m)}</span></li>`).join('')}</ul>`;
  }

  // ---------- RESUM ----------
  function resum(el, ctx) {
    const s = Store.state, avui = F.today(), mesKey = F.monthKey(avui);
    const p = patrimoni(s), pend = pendents(s, avui), te = tipusEfectiu(s, avui);
    const netReal = p.liquid + p.invValor - pend.total; // comptes + inversions − impostos pendents
    // Si tothom pagués: s'hi suma el que et deuen amb IVA (els seus impostos ja són dins de pend)
    const netCobrat = netReal + p.cobrar.total;
    const serie = Fiscal.serieMensual(s.moviments, 'activitat', F.lastMonths(12, mesKey));
    const benefici = n => serie.slice(-n).reduce((a, b) => a + b.ingressos - b.despeses, 0) / n * (1 - te);
    const tAvui = trimestres(s, F.year(avui), avui).trimestres[F.quarter(avui) - 1];

    const persMes = s.moviments.filter(m => m.ambit === 'personal' && m.tipus === 'despesa' && F.monthKey(m.data) === mesKey);
    const perCat = {};
    persMes.forEach(m => { perCat[catLabel(m)] = (perCat[catLabel(m)] || 0) + +m.import; });
    const items = Object.entries(perCat).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const totalMes = items.reduce((a, b) => a + b.value, 0);
    const ant = Fiscal.serieMensual(s.moviments, 'personal', F.lastMonths(7, mesKey).slice(0, 6));
    const mitjPers = ant.reduce((a, b) => a + b.despeses, 0) / 6;

    // Balanç: el que tinc i el que dec
    const y = F.year(avui);
    const rendaAvui = renda(s, y, avui, false).resultat;
    const retorn = rendaAvui < 0 ? -rendaAvui : 0;
    const tinc = p.liquid + p.invValor + p.cobrar.total + retorn;
    const netTotal = tinc - pend.total;

    // Caixa de l'any: diners de l'activitat que han passat pel banc
    const caixa = { cobrat: 0, proveidors: 0, quota: 0, impostos: 0 };
    for (const m of s.moviments) {
      if (m.ambit !== 'activitat') continue;
      if (m.tipus === 'ingres') { if (esCobrat(m) && F.year(m.dataCobrament || m.data) === y) caixa.cobrat += importCaixa(m); }
      else if (F.year(m.data) === y) caixa[m.categoria === 'quota-autonoms' ? 'quota' : 'proveidors'] += importCaixa(m);
    }
    for (const yy of [y - 1, y]) {
      for (const t of trimestres(s, yy, avui).trimestres) {
        if (t.pagat && F.year(dataPagament(yy, t.q)) === y) caixa.impostos += t.pagatTotal ?? t.real.total;
      }
    }
    const caixaNet = caixa.cobrat - caixa.proveidors - caixa.quota - caixa.impostos;
    // Comptes líquids i compte d'impostos (l'operatiu, on carrega Hisenda)
    const comptes = s.actius.filter(a => a.tipus === 'compte').map(a => ({ ...a, valor: saldoCompte(s, a, avui)?.valor })).filter(c => c.valor != null);
    const operatiu = comptes.find(c => c.operatiu);
    const cobertura = operatiu ? operatiu.valor + p.cobrar.total - tAvui.prev.total : 0;
    const li = (k, v, cls = '') => `<li class="${cls}"><span>${k}</span><strong>${esc(F.eur(v))}</strong></li>`;

    // Net de cada mes de l'any: facturat sense IVA − despeses − IRPF estimat
    const mesosAny = F.lastMonths(F.month(avui), mesKey);
    const netMes = Fiscal.serieMensual(s.moviments, 'activitat', mesosAny).map(x => {
      const benefici = x.ingressos - x.despeses;
      const irpf = benefici > 0 ? benefici * te : 0;
      return { ...x, irpf, net: benefici - irpf, enCurs: x.key === mesKey };
    });
    const tancats = netMes.filter(x => !x.enCurs);
    const mitjanaNet = tancats.length ? tancats.reduce((a, x) => a + x.net, 0) / tancats.length : 0;
    const mitjanaFact = tancats.length ? tancats.reduce((a, x) => a + x.ingressos, 0) / tancats.length : 0;
    const millor = tancats.reduce((a, x) => (!a || x.net > a.net ? x : a), null);
    const pitjor = tancats.reduce((a, x) => (!a || x.net < a.net ? x : a), null);
    const maxNet = Math.max(1, ...netMes.map(x => Math.abs(x.net)));

    // Composició: on tens els diners
    const dinersItems = [
      ...s.actius.filter(a => ultim(a)).map(a => ({ label: a.nom, value: saldoCompte(s, a, avui).valor })),
      { label: 'Et deuen clients (net)', value: p.cobrar.base, detall: p.cobrar.llista.map(m => `${nomClient(m.nota)}: ${F.eur(Fiscal.linia(m).base)}`).join('<br>') },
    ];
    const dinersTotal = dinersItems.reduce((a, i) => a + Math.max(0, i.value), 0);
    // On va el que factures aquest any (sense IVA)
    const anyAct = s.moviments.filter(m => m.ambit === 'activitat' && F.year(m.data) === y);
    const suma = arr => arr.reduce((a, m) => a + (+m.import || 0), 0);
    const factAny = suma(anyAct.filter(m => m.tipus === 'ingres'));
    const quotaAny = suma(anyAct.filter(m => m.tipus === 'despesa' && m.categoria === 'quota-autonoms'));
    const despAny = suma(anyAct.filter(m => m.tipus === 'despesa' && m.categoria !== 'quota-autonoms'));
    const benefAny = factAny - despAny - quotaAny;
    const irpfAny = benefAny > 0 ? benefAny * te : 0;
    const repartiment = [
      { label: 'Net per a tu', value: benefAny - irpfAny },
      { label: 'Despeses de l’activitat', value: despAny },
      { label: 'Quota d’autònoms', value: quotaAny },
      { label: 'IRPF estimat', value: irpfAny },
    ];
    // Clients i despeses per categoria
    const perClient = {};
    anyAct.filter(m => m.tipus === 'ingres' && m.categoria !== 'altres').forEach(m => { const c = nomClient(m.nota); perClient[c] = (perClient[c] || 0) + (+m.import); });
    const clients = Object.entries(perClient).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const perCatAct = {};
    anyAct.filter(m => m.tipus === 'despesa').forEach(m => { const k = catLabel(m); perCatAct[k] = (perCatAct[k] || 0) + (+m.import); });
    const catAct = Object.entries(perCatAct).map(([label, value]) => ({ label, value }));

    el.innerHTML = `
      ${head('Resum', esc(F.dateLong(avui)))}
      <section class="hero card">
        <div class="hero-main">
          <div class="tile-label">Líquid net total</div>
          <div class="hero-value ${netCobrat < 0 ? 'neg' : ''}">${esc(F.eur(netCobrat))}</div>
          <div class="tile-sub">Comptes + inversió + el que et deuen, descomptats l’IVA i l’IRPF (${esc(F.eur(pend.total))} d’impostos separats)</div>
          ${p.cobrar.total ? `<div class="hero-alt">
            <div class="tile-label">Només el que tens ara, sense comptar factures pendents</div>
            <strong class="${netReal < 0 ? 'neg' : ''}">${esc(F.eur(netReal))}</strong>
            <div class="tile-sub">Els clients et deuen ${esc(F.eur(p.cobrar.base))} sense IVA</div>
          </div>` : ''}
        </div>
        <ul class="breakdown">
          ${s.actius.filter(a => a.tipus === 'inversio' && ultim(a)).map(a => `<li><span>${esc(a.nom)} <em>inversió</em></span><strong>${esc(F.eur(saldoCompte(s, a, avui).valor))}</strong></li>`).join('')}
          ${comptes.length ? comptes.map(c => `<li><span>${esc(c.nom)}${c.operatiu ? ' <em>compte d’impostos</em>' : ''}</span><strong>${esc(F.eur(c.valor))}</strong></li>`).join('')
            : `<li><span>Líquid total en comptes</span><strong>${esc(F.eur(p.liquid))}</strong></li>`}
          <li class="total"><span>Tot el que tens</span><strong>${esc(F.eur(p.liquid + p.invValor))}</strong></li>
          ${pend.llista.map(x => `<li class="minus"><span>− Impostos apartats · ${esc(x.titol)} <em>${esc(x.termini)}</em></span><strong>${esc(F.eur(x.import))}</strong></li>`).join('')}
          ${pend.llista.length ? '' : '<li class="minus"><span>Res pendent amb Hisenda</span><strong>0,00 €</strong></li>'}
          <li class="total"><span>Teu, net net</span><strong>${esc(F.eur(netReal))}</strong></li>
        </ul>
      </section>

      ${p.cobrar.llista.length ? `
      <section class="card">
        <div class="card-head"><h2>El que em deuen <span class="muted small">${p.cobrar.llista.length} ${p.cobrar.llista.length === 1 ? 'factura' : 'factures'} · net, sense IVA</span></h2><strong>${esc(F.eur(p.cobrar.base))}</strong></div>
        <ul class="deutors-list">${sorted(p.cobrar.llista).reverse().map(m => {
          const l = Fiscal.linia(m);
          const dies = Math.round((Date.parse(avui) - Date.parse(m.data)) / 86400000);
          const venc = (m.nota.match(/venç (\d{1,2}\/\d{1,2})/) || [])[1];
          return `<li>
            <div class="deutor-qui"><b>${esc(nomClient(m.nota))}</b>
              <span class="muted small">${esc(m.nota.split(' ')[0])} · ${F.date(m.data)} · fa ${dies} dies${venc ? ` · venç el ${esc(venc)}` : ''}</span></div>
            <div class="deutor-imp"><strong>${esc(F.eur(l.base - l.ret))}</strong></div>
            <button type="button" class="chip pendent" data-cobrar-resum="${m.id}" title="Marcar com a cobrada avui">Ja l’he cobrat</button>
          </li>`;
        }).join('')}</ul>
      </section>` : ''}

      ${operatiu ? `
      <section class="card reserva ${cobertura < 0 ? 'falta' : ''}">
        <div class="card-head"><h2>${esc(operatiu.nom)} · reserva per a Hisenda</h2><span class="muted small">Aquí et carreguen l’IVA i l’IRPF</span></div>
        <div class="reserva-grid">
          <div><span>Saldo avui</span><strong>${esc(F.eur(operatiu.valor))}</strong></div>
          <div><span>T${tAvui.q} meritat fins avui</span><strong class="warn">− ${esc(F.eur(tAvui.real.total))}</strong></div>
          <div><span>Lliure al compte</span><strong class="${operatiu.valor - tAvui.real.total < 0 ? 'neg' : 'pos'}">${esc(F.eur(operatiu.valor - tAvui.real.total))}</strong></div>
          <div><span>Previsió T${tAvui.q} completa</span><strong>${esc(F.eur(tAvui.prev.total))}</strong></div>
        </div>
        <p class="muted small">${cobertura >= 0
          ? `Amb el saldo i els ${esc(F.eur(p.cobrar.total))} pendents de cobrar cobreixes la previsió del T${tAvui.q} (${esc(F.dateLong(dataPagament(F.year(avui), tAvui.q)))}) i et sobren ${esc(F.eur(cobertura))}.`
          : `Et falten ${esc(F.eur(-cobertura))} per cobrir la previsió del T${tAvui.q}, fins i tot cobrant les factures pendents. Passa-hi diners del compte remunerat abans del ${esc(F.dateLong(dataPagament(F.year(avui), tAvui.q)))}.`}</p>
      </section>` : ''}

      <section class="tiles">
        ${tile(`Previsió T${tAvui.q} (a pagar)`, esc(F.eur(tAvui.prev.total)), `IVA ${esc(F.eur(tAvui.prev.ivaPagar))} · IRPF ${esc(F.eur(tAvui.prev.irpf))} · fins al ${esc(tAvui.termini)}`, 'warn')}
        ${tile('Patrimoni net real', esc(F.eur(netTotal)), `Tot el que tens i et deuen, menys el que deus`)}
        ${tile('Subscripcions', esc(F.eur(subsMensual(s))) + '<small>/mes</small>', `${esc(F.eur(subsMensual(s) * 12))} a l’any · ${(s.subscripcions || []).filter(x => x.actiu !== false).length} actives`)}
        ${(() => { const int = s.actius.filter(a => a.tae).reduce((acc, a) => acc + interesMensual(a).net, 0); return tile('Interessos del compte', esc(F.eur(int)) + '<small>/mes</small>', int ? `Nets, ${esc(F.eur(int * 12))} a l’any (2,5% TAE − 19%)` : 'Posa la TAE del compte remunerat', 'pos'); })()}
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-head"><h2>On tens els diners</h2><span class="muted small">Comptes, inversions i el que et deuen</span></div>
          ${Charts.donut(dinersItems, { centre: F.eur(dinersTotal), sub: 'en total', aria: 'On tens els diners' })}
        </section>
        <section class="card">
          <div class="card-head"><h2>On va el que factures · ${y}</h2><span class="muted small">Sense IVA</span></div>
          ${Charts.donut(repartiment, { centre: F.eur(factAny), sub: 'facturat', aria: 'Repartiment del que factures' })}
        </section>
      </div>

      <section class="card">
        <div class="card-head"><h2>El que cobres net cada mes · ${y}</h2><span class="muted small">Facturat sense IVA − despeses − IRPF estimat (${esc(F.pct(te * 100))})</span></div>
        <div class="reserva-grid">
          <div><span>Mitjana neta al mes</span><strong class="pos">${esc(F.eur(mitjanaNet))}</strong></div>
          <div><span>Mitjana facturada al mes</span><strong>${esc(F.eur(mitjanaFact))}</strong></div>
          <div><span>Millor mes</span><strong>${millor ? esc(F.eur(millor.net)) : '—'}</strong><span>${millor ? esc(F.monthName(millor.key)) : ''}</span></div>
          <div><span>Pitjor mes</span><strong>${pitjor ? esc(F.eur(pitjor.net)) : '—'}</strong><span>${pitjor ? esc(F.monthName(pitjor.key)) : ''}</span></div>
        </div>
        ${Charts.columns(netMes.map(x => ({
          label: F.monthLabel(x.key), value: x.net, suau: x.enCurs,
          tip: `<b>${esc(F.monthName(x.key))}${x.enCurs ? ' (en curs)' : ''}</b><br>Facturat: ${esc(F.eur(x.ingressos))}<br>Despeses: −${esc(F.eur(x.despeses))}<br>IRPF: −${esc(F.eur(x.irpf))}<br><b>Net: ${esc(F.eur(x.net))}</b>`,
        })), { avg: mitjanaNet, nomMitjana: 'Mitjana', aria: 'Net per mes' })}
        <details><summary>Veure la taula</summary>
        <div class="table-wrap"><table class="table net-mes">
          <thead><tr><th>Mes</th><th class="num">Facturat</th><th class="num">Despeses</th><th class="num">IRPF</th><th class="num">Net per a tu</th><th class="bar-col"></th></tr></thead>
          <tbody>${netMes.map(x => `<tr class="${x.enCurs ? 'en-curs' : ''}">
            <td class="nowrap">${esc(F.monthName(x.key))}${x.enCurs ? ' <span class="muted small">(en curs)</span>' : ''}</td>
            <td class="num">${esc(F.eur(x.ingressos))}</td>
            <td class="num muted">− ${esc(F.eur(x.despeses))}</td>
            <td class="num muted">− ${esc(F.eur(x.irpf))}</td>
            <td class="num"><strong class="${x.net < 0 ? 'neg' : 'pos'}">${esc(F.eur(x.net))}</strong></td>
            <td class="bar-col"><span class="mini-bar ${x.net < 0 ? 'neg' : ''}" style="width:${(Math.abs(x.net) / maxNet * 100).toFixed(1)}%"></span></td>
          </tr>`).join('')}</tbody>
          <tfoot><tr><td>Mitjana (mesos tancats)</td><td class="num">${esc(F.eur(mitjanaFact))}</td><td></td><td></td><td class="num"><strong class="pos">${esc(F.eur(mitjanaNet))}</strong></td><td></td></tr></tfoot>
        </table></div>
        </details>
        <p class="muted small">Els mesos amb compres grans d’equip (gener, agost) surten baixos perquè la despesa compta tota aquell mes. El mes en curs surt més clar.</p>
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-head"><h2>El que tinc i el que dec</h2><strong class="${netTotal < 0 ? 'neg' : 'pos'}">${esc(F.eur(netTotal))}</strong></div>
          <ul class="breakdown">
            ${li('Diners als comptes', p.liquid)}
            ${p.invValor ? li('Inversions', p.invValor) : ''}
            ${p.cobrar.total ? `<li class="plus clicable" data-toggle-deutors role="button" tabindex="0" aria-expanded="false">
              <span>Et deuen clients <em>${p.cobrar.llista.length} ${p.cobrar.llista.length === 1 ? 'factura' : 'factures'} · net, sense IVA</em> <i class="chev">▾</i></span><strong>${esc(F.eur(p.cobrar.base))}</strong></li>
            <li class="deutors" hidden><ul class="deutors-list">${sorted(p.cobrar.llista).map(m => {
              const l = Fiscal.linia(m);
              const dies = Math.round((Date.parse(avui) - Date.parse(m.data)) / 86400000);
              const venc = (m.nota.match(/venç (\d{1,2}\/\d{1,2})/) || [])[1];
              return `<li>
                <div class="deutor-qui"><b>${esc(nomClient(m.nota))}</b>
                  <span class="muted small">${esc(m.nota.split(' ')[0])} · ${F.date(m.data)} · fa ${dies} dies${venc ? ` · venç el ${esc(venc)}` : ''}</span></div>
                <div class="deutor-imp"><strong>${esc(F.eur(l.base - l.ret))}</strong><span class="muted small">${esc(F.eur(l.total))} amb IVA</span></div>
                <button type="button" class="chip pendent" data-cobrar-resum="${m.id}" title="Marcar com a cobrada avui">Ja l’he cobrat</button>
              </li>`;
            }).join('')}</ul></li>` : ''}
            ${retorn ? li(`Hisenda et retornarà <em>renda ${y}, estimat</em>`, retorn, 'plus') : ''}
            ${pend.llista.map(x => {
              // L'IVA de les factures pendents ja s'ha tret dels clients: no es resta dues vegades
              const ivaP = p.cobrar.ivaPerTrim[x.clau] || 0;
              return li(`− ${esc(x.titol)} <em>${ivaP ? `sense els ${esc(F.eur(ivaP))} d’IVA de factures pendents` : esc(x.termini)}</em>`, x.import - ivaP, 'minus');
            }).join('')}
            <li class="total"><span>Patrimoni net real</span><strong>${esc(F.eur(netTotal))}</strong></li>
          </ul>
        </section>
        <section class="card">
          <div class="card-head"><h2>Caixa ${y} · Avata Studio</h2><strong class="${caixaNet < 0 ? 'neg' : 'pos'}">${esc(F.eur(caixaNet))}</strong></div>
          <ul class="breakdown">
            ${li('Cobrat de clients <em>amb IVA</em>', caixa.cobrat, 'plus')}
            ${li('− Pagat a proveïdors <em>amb IVA</em>', caixa.proveidors, 'minus')}
            ${li('− Quota d’autònoms', caixa.quota, 'minus')}
            ${li('− Impostos pagats <em>303 + 130</em>', caixa.impostos, 'minus')}
            <li class="total"><span>Ha quedat per a tu</span><strong>${esc(F.eur(caixaNet))}</strong></li>
          </ul>
          <p class="muted small">Diners de l’activitat que han passat pel banc aquest any. La subvenció del Kit Digital compta com a cobrada perquè es va pagar directament als proveïdors.</p>
        </section>
      </div>


      <section class="card">
        <div class="card-head"><h2>Avata Studio · últims 12 mesos <span class="muted small">(sense IVA)</span></h2>
          <div class="legend"><span><i class="sw c1"></i>Ingressos</span><span><i class="sw c2"></i>Despeses</span></div></div>
        ${Charts.bars(serie.map(x => ({ label: F.monthLabel(x.key), a: x.ingressos, b: x.despeses })))}
        <div class="mini-stats">${[3, 6, 12].map(n => `<div><span>Benefici net · mitjana ${n} m</span><strong>${esc(F.eur(benefici(n)))}</strong></div>`).join('')}</div>
      </section>

      <div class="grid-2">
        <section class="card">
          <div class="card-head"><h2>Els teus clients · ${y}</h2><span class="muted small">Facturat sense IVA</span></div>
          ${clients.length ? Charts.hbars(clients.slice(0, 8)) : empty('Encara no hi ha factures aquest any.')}
          ${clients.length > 8 ? `<p class="muted small">I ${clients.length - 8} clients més per ${esc(F.eur(clients.slice(8).reduce((a, c) => a + c.value, 0)))}.</p>` : ''}
        </section>
        <section class="card">
          <div class="card-head"><h2>En què gastes · Avata Studio ${y}</h2><span class="muted small">Sense IVA</span></div>
          ${Charts.donut(catAct, { sub: 'despeses', aria: 'Despeses per categoria' })}
        </section>
      </div>

      <div class="grid-2">
        <section class="card">
          <div class="card-head"><h2>Despesa personal · ${esc(F.monthName(mesKey))}</h2><strong>${esc(F.eur(totalMes))}</strong></div>
          ${items.length ? Charts.donut(items, { sub: 'aquest mes', aria: 'Despesa personal per categoria' }) : empty('Encara no hi ha despeses personals aquest mes. Digues-me-les i les afegeixo.')}
          <p class="muted small">Mitjana dels 6 mesos anteriors: ${esc(F.eur(mitjPers))}</p>
        </section>
        <section class="card">
          <div class="card-head"><h2>Últims moviments</h2><a href="#moviments" class="link">Veure’ls tots</a></div>
          ${s.moviments.length ? movList(sorted(s.moviments).slice(0, 8)) : empty('Encara no hi ha moviments.')}
        </section>
      </div>`;

    // Qui et deu: desplegar la llista i marcar com a cobrada
    const tog = el.querySelector('[data-toggle-deutors]');
    if (tog) {
      const obrir = () => { const d = tog.nextElementSibling; d.hidden = !d.hidden; tog.classList.toggle('obert', !d.hidden); tog.setAttribute('aria-expanded', String(!d.hidden)); };
      tog.addEventListener('click', obrir);
      tog.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); obrir(); } });
    }
    el.querySelectorAll('[data-cobrar-resum]').forEach(b => b.addEventListener('click', async () => {
      const m = s.moviments.find(x => x.id === b.dataset.cobrarResum);
      m.cobrat = true; m.dataCobrament = F.today();
      await ctx.save(); ctx.toast(`${nomClient(m.nota)}: cobrada`); ctx.render();
    }));
  }

  // ---------- MOVIMENTS ----------
  function moviments(el, ctx) {
    const s = Store.state, cfg = s.config, f = ui.filtres, avui = F.today();
    if (f.mes === null) f.mes = F.monthKey(avui);
    const te = tipusEfectiu(s, avui);
    const mesos = [...new Set([F.monthKey(avui), ...s.moviments.map(m => F.monthKey(m.data))])].sort().reverse();
    const llista = sorted(s.moviments.filter(m =>
      (f.mes === 'tots' || F.monthKey(m.data) === f.mes) && (f.ambit === 'tots' || m.ambit === f.ambit) && (f.tipus === 'tots' || m.tipus === f.tipus)));
    const tot = llista.reduce((a, m) => { a[m.tipus === 'ingres' ? 'i' : 'd'] += +m.import; return a; }, { i: 0, d: 0 });
    const opt = (v, t, sel) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${t}</option>`;
    const fa = ui.formAnterior || { ambit: 'personal', tipus: 'despesa', data: avui };

    el.innerHTML = `
      ${head('Moviments', 'A Avata Studio, l’import és la base imposable (sense IVA). L’IVA i la retenció es calculen a part.')}
      <form id="mf" class="card form" autocomplete="off" novalidate>
        <input type="hidden" name="id">
        <div class="seg" role="group" aria-label="Àmbit">
          <label><input type="radio" name="ambit" value="personal" ${fa.ambit === 'personal' ? 'checked' : ''}><span>Personal</span></label>
          <label><input type="radio" name="ambit" value="activitat" ${fa.ambit === 'activitat' ? 'checked' : ''}><span>Avata Studio</span></label>
        </div>
        <div class="seg" role="group" aria-label="Tipus">
          <label><input type="radio" name="tipus" value="despesa" ${fa.tipus === 'despesa' ? 'checked' : ''}><span>Despesa</span></label>
          <label><input type="radio" name="tipus" value="ingres" ${fa.tipus === 'ingres' ? 'checked' : ''}><span>Ingrés</span></label>
        </div>
        <div class="fields">
          <label>Data<input type="date" name="data" value="${fa.data}" required></label>
          <label>Categoria<select name="categoria"></select></label>
          <label><span data-import-label>Import (€)</span><input name="import" inputmode="decimal" placeholder="0,00" required></label>
          <label class="wide">Nota<input name="nota" maxlength="120" placeholder="Opcional"></label>
          <label class="act-only">IVA %<input name="ivaPct" inputmode="decimal" value="${cfg.iva}"></label>
          <label class="act-only ing-only">Retenció IRPF %<input name="retencioPct" inputmode="decimal" value="${cfg.retencioIRPF}"></label>
          <label class="act-only desp-only check"><input type="checkbox" name="deduible" checked> Deduïble</label>
          <label class="act-only ing-only check"><input type="checkbox" name="cobrat" checked> Cobrada</label>
        </div>
        <div class="form-foot">
          <p class="preview" data-preview></p>
          <div class="actions"><button type="button" class="btn-ghost" data-cancel hidden>Cancel·lar</button><button class="btn-primary" data-submit>Afegir moviment</button></div>
        </div>
      </form>

      <section class="card">
        <div class="card-head"><h2>Subscripcions</h2><strong>${esc(F.eur(subsMensual(s)))}/mes · ${esc(F.eur(subsMensual(s) * 12))}/any</strong></div>
        <div class="subs-grid">
          <div>${Charts.donut((s.subscripcions || []).filter(x => x.actiu !== false).map(x => ({ label: x.nom, value: x.import })), { sub: 'al mes', aria: 'Subscripcions', mida: 170 })}</div>
          <div>
            <ul class="subs-list">${(s.subscripcions || []).filter(x => x.actiu !== false).sort((a, b) => b.import - a.import).map(x => `
              <li><span class="subs-nom">${esc(x.nom)}</span><span class="chip ${x.ambit}">${ambitLabel(x.ambit)}</span>
                <span class="muted small">dia ${x.dia}</span><strong>${esc(F.eur(x.import))}</strong>
                <button type="button" class="btn-icon" data-del-sub="${x.id}" title="Donar de baixa">✕</button></li>`).join('') || '<li class="muted">Encara no n’hi ha cap.</li>'}</ul>
            <form id="sf" class="subs-form" novalidate>
              <input name="nom" placeholder="Nom (p. ex. Netflix)">
              <input name="import" inputmode="decimal" placeholder="€/mes amb IVA">
              <select name="ambit"><option value="activitat">Avata Studio</option><option value="personal">Personal</option></select>
              <input name="dia" inputmode="numeric" placeholder="Dia" value="1">
              <button class="btn-ghost">Afegir</button>
            </form>
            <p class="muted small">Cada mes es crea sola la despesa el dia del cobrament. A Avata Studio es compta amb el 21% d’IVA deduïble.</p>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="toolbar">
          <select data-f="mes" aria-label="Mes">${opt('tots', 'Tots els mesos', f.mes)}${mesos.map(k => opt(k, esc(F.monthName(k)), f.mes)).join('')}</select>
          <select data-f="ambit" aria-label="Àmbit">${opt('tots', 'Tots els àmbits', f.ambit)}${opt('personal', 'Personal', f.ambit)}${opt('activitat', 'Avata Studio', f.ambit)}</select>
          <select data-f="tipus" aria-label="Tipus">${opt('tots', 'Ingressos i despeses', f.tipus)}${opt('ingres', 'Ingressos', f.tipus)}${opt('despesa', 'Despeses', f.tipus)}</select>
          <span class="spacer"></span>
          <button type="button" class="btn-ghost" data-sync>Actualitzar dades</button>
          <label class="btn-ghost">Importar CSV<input type="file" accept=".csv,text/csv" data-import hidden></label>
          <button type="button" class="btn-ghost" data-export>Exportar CSV</button>
        </div>
        <div class="totals">
          <span>Ingressos <strong class="pos">${esc(F.eur(tot.i))}</strong></span>
          <span>Despeses <strong>${esc(F.eur(tot.d))}</strong></span>
          <span>Saldo <strong>${esc(F.eur(tot.i - tot.d))}</strong></span>
        </div>
        ${llista.length ? `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Data</th><th>Concepte</th><th>Àmbit</th><th class="num">Import</th><th></th></tr></thead>
          <tbody>${llista.map(m => {
            const act = m.ambit === 'activitat', l = Fiscal.linia(m);
            const detall = !act ? '' : m.tipus === 'ingres'
              ? `IVA ${F.eur(l.iva)} · ret. ${F.eur(l.ret)} · <b>net real ≈ ${F.eur(l.base * (1 - te))}</b>`
              : `IVA ${F.eur(l.iva)}${m.deduible === false ? ' · no deduïble' : ''}`;
            return `<tr>
              <td class="nowrap">${F.date(m.data)}</td>
              <td><div>${esc(catLabel(m))}</div>${m.nota ? `<div class="muted small">${esc(m.nota)}</div>` : ''}</td>
              <td><span class="chip ${m.ambit}">${ambitLabel(m.ambit)}</span>${esCobrat(m) ? '' : ` <button type="button" class="chip pendent" data-cobrar="${m.id}" title="Marcar com a cobrada avui">Pendent de cobrar</button>`}</td>
              <td class="num">${importHTML(m)}${detall ? `<div class="muted small">${detall}</div>` : ''}</td>
              <td class="row-actions"><button type="button" class="btn-icon" data-edit="${m.id}" title="Editar">✎</button><button type="button" class="btn-icon" data-del="${m.id}" title="Esborrar">✕</button></td>
            </tr>`;
          }).join('')}</tbody></table></div>` : empty('No hi ha moviments amb aquests filtres.')}
      </section>`;

    const form = el.querySelector('#mf'), pv = el.querySelector('[data-preview]');
    const val = n => form.querySelector(`[name="${n}"]:checked`)?.value;

    const llegir = () => {
      const ambit = val('ambit'), tipus = val('tipus'), act = ambit === 'activitat';
      return {
        ambit, tipus, data: form.data.value, categoria: form.categoria.value,
        import: F.r2(F.num(form.import.value)), nota: form.nota.value.trim(),
        ivaPct: act ? F.num(form.ivaPct.value) : 0,
        retencioPct: act && tipus === 'ingres' ? F.num(form.retencioPct.value) : 0,
        deduible: act && tipus === 'despesa' ? form.deduible.checked : true,
        cobrat: act && tipus === 'ingres' ? form.cobrat.checked : true,
      };
    };
    const preview = () => {
      const m = llegir();
      if (m.ambit !== 'activitat' || !m.import) { pv.textContent = ''; return; }
      const l = Fiscal.linia(m);
      pv.innerHTML = m.tipus === 'ingres'
        ? `Factura: ${F.eur(l.base)} + IVA ${F.eur(l.iva)} − retenció ${F.eur(l.ret)} = <strong>${F.eur(l.total)}</strong> cobrats · teu de veritat ≈ <strong>${F.eur(l.base * (1 - te))}</strong>`
        : `Total pagat: <strong>${F.eur(l.base + l.iva)}</strong> (IVA ${F.eur(l.iva)}${m.deduible ? ' recuperable' : ''})`;
    };
    const sync = () => {
      const a = val('ambit'), t = val('tipus'), cats = Store.CATEGORIES[a][t], prev = form.categoria.value;
      form.categoria.innerHTML = Object.entries(cats).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
      if (cats[prev]) form.categoria.value = prev;
      form.classList.toggle('is-act', a === 'activitat');
      form.classList.toggle('is-ing', t === 'ingres');
      el.querySelector('[data-import-label]').textContent = a === 'activitat' ? 'Base imposable (€, sense IVA)' : 'Import (€)';
      preview();
    };
    form.addEventListener('change', e => {
      if (e.target.name === 'categoria' && e.target.value === 'quota-autonoms') form.ivaPct.value = 0;
      if (e.target.name === 'tipus' || e.target.name === 'ambit') {
        sync();
        if (form.categoria.value === 'quota-autonoms') form.ivaPct.value = 0;
        else if (F.num(form.ivaPct.value) === 0 && !form.id.value) form.ivaPct.value = cfg.iva;
      }
      preview();
    });
    form.addEventListener('input', preview);
    sync();
    if (fa.categoria && Store.CATEGORIES[fa.ambit][fa.tipus][fa.categoria]) form.categoria.value = fa.categoria;

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const m = llegir();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(m.data)) return ctx.toast('Posa una data vàlida', 'err');
      if (!(m.import > 0)) { form.import.focus(); return ctx.toast('Posa un import més gran que zero', 'err'); }
      const id = form.id.value;
      const prev = id ? s.moviments.find(x => x.id === id) : null;
      if (m.cobrat && (!prev || prev.cobrat === false)) m.dataCobrament = prev ? F.today() : m.data;
      if (!m.cobrat) m.dataCobrament = null;
      if (id) Object.assign(prev, m);
      else s.moviments.push({ id: Store.uid(), creat: Date.now(), ...m });
      ui.formAnterior = { ambit: m.ambit, tipus: m.tipus, data: m.data, categoria: m.categoria };
      await ctx.save();
      ctx.toast(id ? 'Moviment actualitzat' : 'Moviment afegit');
      ctx.render();
    });

    el.querySelector('[data-cancel]').addEventListener('click', () => ctx.render());

    el.addEventListener('click', async e => {
      const ds = e.target.closest('[data-del-sub]');
      if (ds) {
        const sub = s.subscripcions.find(x => x.id === ds.dataset.delSub);
        if (sub && confirm(`Vols donar de baixa ${sub.nom}? Els càrrecs ja fets es mantenen.`)) {
          sub.actiu = false; await ctx.save(); ctx.toast(`${sub.nom} donada de baixa`); ctx.render();
        }
        return;
      }
      const cob = e.target.closest('[data-cobrar]');
      if (cob) {
        const m = s.moviments.find(x => x.id === cob.dataset.cobrar);
        m.cobrat = true; m.dataCobrament = F.today();
        await ctx.save(); ctx.toast('Factura marcada com a cobrada'); ctx.render();
        return;
      }
      const ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
      if (ed) {
        const m = s.moviments.find(x => x.id === ed.dataset.edit);
        form.querySelector(`[name="ambit"][value="${m.ambit}"]`).checked = true;
        form.querySelector(`[name="tipus"][value="${m.tipus}"]`).checked = true;
        sync();
        form.id.value = m.id; form.data.value = m.data; form.categoria.value = m.categoria;
        form.import.value = String(m.import).replace('.', ','); form.nota.value = m.nota || '';
        form.ivaPct.value = m.ivaPct ?? cfg.iva; form.retencioPct.value = m.retencioPct ?? cfg.retencioIRPF; form.deduible.checked = m.deduible !== false; form.cobrat.checked = m.cobrat !== false;
        el.querySelector('[data-submit]').textContent = 'Desar canvis';
        el.querySelector('[data-cancel]').hidden = false;
        preview();
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (del && confirm('Vols esborrar aquest moviment?')) {
        const mDel = s.moviments.find(x => x.id === del.dataset.del);
        if (mDel) s.esborrats.push(Store.firma(mDel));
        s.moviments = s.moviments.filter(x => x.id !== del.dataset.del);
        await ctx.save();
        ctx.toast('Moviment esborrat');
        ctx.render();
      }
    });

    el.querySelectorAll('[data-f]').forEach(sel => sel.addEventListener('change', () => { f[sel.dataset.f] = sel.value; ctx.render(); }));

    el.querySelector('[data-import]').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const r = Store.importCSV(await readFile(file));
      if (r.afegits || r.especials) await ctx.save();
      ctx.toast(`${r.afegits} moviments afegits · ${r.duplicats} ja hi eren${r.especials ? ` · ${r.especials} ajustos/saldos/pagaments` : ''}${r.errors ? ` · ${r.errors} files no vàlides` : ''}`, r.errors ? 'err' : 'ok');
      f.mes = 'tots';
      ctx.render();
    });

    el.querySelector('[data-sync]').addEventListener('click', () => ctx.sincronitzar());
    el.querySelector('#sf').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, nom = f.nom.value.trim(), imp = F.num(f.import.value);
      if (!nom || !(imp > 0)) return ctx.toast('Posa el nom i l’import', 'err');
      const ambit = f.ambit.value;
      s.subscripcions.push({ id: Store.uid(), nom, import: F.r2(imp), ambit, categoria: ambit === 'activitat' ? 'programari' : 'subscripcions',
        ivaPct: ambit === 'activitat' ? 21 : 0, dia: Math.min(28, Math.max(1, Math.round(F.num(f.dia.value)) || 1)), inici: F.monthKey(F.today()) });
      Store.generarSubscripcions();
      await ctx.save(); ctx.toast('Subscripció afegida'); ctx.render();
    });
    el.querySelector('[data-export]').addEventListener('click', () => download(`moviments-${avui}.csv`, Store.exportCSV(), 'text/csv;charset=utf-8'));
  }

  // ---------- PATRIMONI ----------
  function actiuCard(a, avui) {
    const u = ultim(a), inv = a.tipus === 'inversio';
    const rend = u ? u.valor - (u.aportat ?? u.valor) : 0;
    const pct = u && u.aportat > 0 ? rend / u.aportat * 100 : 0;
    return `
      <section class="card actiu">
        <div class="card-head">
          <div><h2>${esc(a.nom)}</h2><p class="muted small">${esc(a.entitat || 'Sense entitat')} · ${inv ? 'Inversió' : 'Líquid'}</p></div>
          <button type="button" class="btn-icon" data-del-actiu="${a.id}" title="Eliminar actiu">✕</button>
        </div>
        <div class="actiu-valor">${u ? esc(F.eur(saldoCompte(Store.state, a, avui).valor)) : '—'}</div>
        ${a.tae ? (() => { const im = interesMensual(a); return `<div class="tae-box"><span><b>${esc(F.pct(a.tae))} TAE</b></span><span>≈ ${esc(F.eur(im.net))}/mes nets</span><span class="muted">${esc(F.eur(im.net * 12))}/any · bruts ${esc(F.eur(im.brut))}/mes, el banc reté el 19%</span></div>`; })() : ''}
        ${!inv ? `<label class="check small"><input type="checkbox" data-operatiu="${a.id}" ${a.operatiu ? 'checked' : ''}> Compte operatiu: hi entren els cobraments i hi surten pagaments i impostos</label>` : ''}
        ${a.operatiu && u ? (() => { const sc = saldoCompte(Store.state, a, avui); return `<p class="muted small">Saldo del ${F.date(u.data)}: ${esc(F.eur(u.valor))} · moviments posteriors: ${sc.flux >= 0 ? '+' : ''}${esc(F.eur(sc.flux))}</p>`; })() : ''}
        <dl class="kv">
          <dt>${inv ? 'Aportat' : 'Capital ingressat'}</dt><dd>${u ? esc(F.eur(u.aportat ?? u.valor)) : '—'}</dd>
          <dt>${inv ? 'Rendibilitat' : 'Interessos acumulats'}</dt><dd class="${rend < 0 ? 'neg' : rend > 0 ? 'pos' : ''}">${u ? `${esc(F.eur(rend))} · ${esc(F.pct(pct))}` : '—'}</dd>
          <dt>Actualitzat</dt><dd>${u ? F.date(u.data) : 'Mai'}</dd>
        </dl>
        <form class="snap" data-snap="${a.id}" novalidate>
          <label>Data<input type="date" name="data" value="${avui}"></label>
          <label>Valor actual (€)<input name="valor" inputmode="decimal" placeholder="0,00"></label>
          <label>${inv ? 'Total aportat (€)' : 'Capital ingressat (€)'}<input name="aportat" inputmode="decimal" value="${u?.aportat != null ? String(u.aportat).replace('.', ',') : ''}" placeholder="Igual que el valor"></label>
          <button class="btn-primary">Actualitzar</button>
        </form>
        ${a.historic.length ? `<details><summary>Històric (${a.historic.length})</summary>
          <table class="table compact"><tbody>${[...a.historic].reverse().map(h => `
            <tr><td>${F.date(h.data)}</td><td class="num">${esc(F.eur(h.valor))}</td><td class="num muted">${esc(F.eur(h.aportat ?? h.valor))} aportat</td>
            <td class="row-actions"><button type="button" class="btn-icon" data-del-snap="${a.id}|${h.data}" title="Esborrar">✕</button></td></tr>`).join('')}
          </tbody></table></details>` : ''}
      </section>`;
  }

  function patrimoniView(el, ctx) {
    const s = Store.state, avui = F.today(), p = patrimoni(s), serie = seriePatrimoni(s);
    el.innerHTML = `
      ${head('Patrimoni', 'Actualitza els saldos quan els consultis. La rendibilitat és el valor actual menys el que hi has aportat.')}
      <section class="tiles">
        ${tile('Líquid total', esc(F.eur(p.liquid)), 'Comptes i diners disponibles')}
        ${tile('Inversions', esc(F.eur(p.invValor)), `${esc(F.eur(p.invAportat))} aportat`)}
        ${tile('Rendibilitat', esc(F.eur(p.rend)), esc(F.pct(p.rendPct)), p.rend < 0 ? 'neg' : '')}
        ${tile('Total brut', esc(F.eur(p.total)), 'Abans d’impostos pendents')}
      </section>
      <section class="card">
        <div class="card-head"><h2>Com està repartit</h2></div>
        ${Charts.donut(s.actius.filter(a => ultim(a)).map(a => ({ label: a.nom, value: saldoCompte(s, a, avui).valor })), { sub: 'patrimoni', aria: 'Repartiment del patrimoni' })}
      </section>
      ${serie.length > 1 ? `<section class="card"><div class="card-head"><h2>Evolució del patrimoni</h2></div>${Charts.line(serie)}</section>` : ''}
      <div class="grid-2">${s.actius.map(a => actiuCard(a, avui)).join('')}</div>
      <section class="card">
        <h2>Afegir un compte o una inversió</h2>
        <form id="af" class="snap" novalidate>
          <label>Nom<input name="nom" required placeholder="Ex.: Compte corrent"></label>
          <label>Entitat<input name="entitat" placeholder="Ex.: MyInvestor"></label>
          <label>Tipus<select name="tipus"><option value="compte">Líquid (compte)</option><option value="inversio">Inversió</option></select></label>
          <button class="btn-primary">Afegir</button>
        </form>
      </section>`;

    el.querySelectorAll('[data-snap]').forEach(form => form.addEventListener('submit', async e => {
      e.preventDefault();
      const a = s.actius.find(x => x.id === form.dataset.snap);
      const valor = F.num(form.valor.value);
      if (!form.valor.value.trim() || valor < 0) return ctx.toast('Posa el valor actual', 'err');
      const aportat = form.aportat.value.trim() ? F.num(form.aportat.value) : (ultim(a)?.aportat ?? valor);
      const data = form.data.value || avui;
      a.historic = a.historic.filter(h => h.data !== data);
      a.historic.push({ data, valor: F.r2(valor), aportat: F.r2(aportat) });
      a.historic.sort((x, y) => x.data.localeCompare(y.data));
      await ctx.save();
      ctx.toast(`${a.nom} actualitzat`);
      ctx.render();
    }));

    el.querySelector('#af').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, nom = f.nom.value.trim();
      if (!nom) return ctx.toast('Posa un nom', 'err');
      s.actius.push({ id: Store.uid(), nom, entitat: f.entitat.value.trim(), tipus: f.tipus.value, historic: [] });
      await ctx.save();
      ctx.render();
    });

    el.addEventListener('click', async e => {
      const op = e.target.closest('[data-operatiu]');
      if (op) {
        s.actius.forEach(x => { x.operatiu = x.id === op.dataset.operatiu ? op.checked : false; });
        await ctx.save(); ctx.render();
        return;
      }
      const da = e.target.closest('[data-del-actiu]'), ds = e.target.closest('[data-del-snap]');
      if (da) {
        const a = s.actius.find(x => x.id === da.dataset.delActiu);
        if (!confirm(`Vols eliminar «${a.nom}» i tot el seu històric?`)) return;
        s.actius = s.actius.filter(x => x !== a);
        await ctx.save(); ctx.render();
      }
      if (ds) {
        const [id, data] = ds.dataset.delSnap.split('|');
        const a = s.actius.find(x => x.id === id);
        a.historic = a.historic.filter(h => h.data !== data);
        await ctx.save(); ctx.render();
      }
    });
  }

  // ---------- FISCAL ----------
  function fiscal(el, ctx) {
    const s = Store.state, cfg = s.config, avui = F.today(), yAvui = F.year(avui);
    const anys = [...new Set([yAvui, ...s.moviments.filter(m => m.ambit === 'activitat').map(m => F.year(m.data))])].sort((a, b) => b - a);
    const y = ui.fiscalAny ?? yAvui;
    const { trimestres: ts, exempt } = trimestres(s, y, avui);
    const proj = y === yAvui ? Fiscal.projeccioAny(s.moviments, avui) : null;
    const rReal = renda(s, y, avui, false), rProj = renda(s, y, avui, true);
    const mesKey = F.monthKey(avui);
    const quotaMes = s.moviments.some(m => m.ambit === 'activitat' && m.categoria === 'quota-autonoms' && F.monthKey(m.data) === mesKey);
    const quotesAny = s.moviments.filter(m => m.ambit === 'activitat' && m.categoria === 'quota-autonoms' && F.year(m.data) === y).reduce((a, m) => a + +m.import, 0);
    const totalAny = ts.reduce((a, t) => a + (t.pagatTotal ?? (t.estat === 'tancat' ? t.real.total : t.prev.total)), 0);

    const fila = (k, v, cls = '') => `<dt>${k}</dt><dd class="${cls}">${v}</dd>`;
    const etiqueta = t => t.pagat ? '<span class="badge ok">Pagat</span>'
      : t.estat === 'tancat' && t.real.total < 0.005 ? '<span class="badge muted">Res a pagar</span>'
      : t.estat === 'tancat' ? '<span class="badge warn">Pendent</span>'
      : t.estat === 'en-curs' ? '<span class="badge">En curs</span>' : '<span class="badge muted">Previsió</span>';

    const trimCard = t => {
      const d = t.estat === 'tancat' ? t.real : t.prev;
      return `
      <section class="card trim ${t.estat}${t.pagat ? ' pagat' : ''}">
        <div class="card-head"><h2>T${t.q} ${y}</h2>${etiqueta(t)}</div>
        ${t.realPagat
          ? `<div class="trim-total real"><span>Pagat a Hisenda</span><strong>${esc(F.eur(t.pagatTotal))}</strong></div>
             <p class="muted small">IVA ${t.realPagat.iva != null ? esc(F.eur(t.realPagat.iva)) : 'calculat'} · IRPF ${t.realPagat.irpf != null ? esc(F.eur(t.realPagat.irpf)) : 'calculat'} · l’app calculava ${esc(F.eur(d.total))}</p>`
          : `<div class="trim-total"><span>${t.estat === 'tancat' ? 'A pagar' : 'Previsió a pagar'}</span><strong>${esc(F.eur(d.total))}</strong></div>`}
        ${t.estat === 'en-curs' ? `<p class="muted small">Fins avui: ${esc(F.eur(t.real.total))}</p>` : ''}
        <dl class="kv">
          <dt class="kv-head">IVA · model 303</dt>
          ${fila('IVA repercutit', esc(F.eur(d.iva.repercutit)))}
          ${fila('IVA suportat', '− ' + esc(F.eur(d.iva.suportat)))}
          ${d.ivaPagar === 0 && d.iva.resultat < 0 ? fila(t.q === 4 ? 'A retornar' : 'A compensar', esc(F.eur(-d.iva.resultat)), 'pos') : fila('A pagar', esc(F.eur(d.ivaPagar)))}
          <dt class="kv-head">IRPF · model 130</dt>
          ${exempt.exempt ? fila('Exempt', 'Retencions ≥ 70%') : `
          ${fila('Rendiment acumulat', esc(F.eur(d.m130.rendiment)))}
          ${fila('20% del rendiment', esc(F.eur(d.m130.quota)))}
          ${fila('Retencions', '− ' + esc(F.eur(d.m130.retencions)))}
          ${fila('Trimestres anteriors', '− ' + esc(F.eur(d.m130.anteriors)))}
          ${fila('A pagar', esc(F.eur(d.irpf)))}`}
        </dl>
        <div class="trim-foot">
          <span class="muted small">Termini: ${esc(t.termini)}</span>
          ${t.estat !== 'futur' ? `<label class="check small"><input type="checkbox" data-pagat="${t.clau}" ${t.pagat ? 'checked' : ''}> Pagat</label>` : ''}
        </div>
        ${t.pagat ? `<form class="pagat-real" data-pagat-real="${t.clau}" novalidate>
          <label>IVA pagat<input name="iva" inputmode="decimal" placeholder="—" value="${t.realPagat?.iva != null ? String(t.realPagat.iva).replace('.', ',') : ''}"></label>
          <label>IRPF pagat<input name="irpf" inputmode="decimal" placeholder="—" value="${t.realPagat?.irpf != null ? String(t.realPagat.irpf).replace('.', ',') : ''}"></label>
          <button class="btn-ghost">Desar</button>
        </form>` : ''}
      </section>`;
    };

    const rendaCard = (r, titol, nota) => `
      <section class="card">
        <div class="card-head"><h2>${titol}</h2><span class="muted small">${nota}</span></div>
        <dl class="kv">
          ${fila('Ingressos (sense IVA)', esc(F.eur(r.ingressos)))}
          ${fila('Despeses deduïbles', '− ' + esc(F.eur(r.despeses)))}
          ${fila(`Difícil justificació (${cfg.dificilJustificacio}%)`, '− ' + esc(F.eur(r.dificil)))}
          ${fila('Rendiment net', esc(F.eur(r.rendiment)))}
          ${fila('Quota IRPF estimada', esc(F.eur(r.quota)) + ` <span class="muted small">(${esc(F.pct(r.tipusMitja))})</span>`)}
          ${fila('Retencions dels clients', '− ' + esc(F.eur(r.retencions)))}
          ${fila('Pagaments del 130', '− ' + esc(F.eur(r.pagaments130)))}
        </dl>
        <div class="trim-total"><span>${r.resultat >= 0 ? 'A pagar a la renda' : 'A retornar a la renda'}</span><strong class="${r.resultat < 0 ? 'pos' : ''}">${esc(F.eur(Math.abs(r.resultat)))}</strong></div>
      </section>`;

    el.innerHTML = `
      ${head('Fiscal', 'Autònom en estimació directa simplificada. IVA trimestral (303) i IRPF fraccionat (130).')}
      <div class="toolbar">
        <select data-any aria-label="Any">${anys.map(a => `<option value="${a}" ${a === y ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <span class="spacer"></span>
        ${cfg.quotaAutonoms > 0 && !quotaMes && y === yAvui ? `<button type="button" class="btn-ghost" data-quota>Afegir la quota d’autònoms d’aquest mes (${esc(F.eur(cfg.quotaAutonoms))})</button>` : ''}
      </div>
      <section class="tiles">
        ${tile(`Previsió total ${y}`, esc(F.eur(totalAny)), 'Suma dels quatre trimestres (303 + 130)', 'warn')}
        ${tile('Quota d’autònoms', esc(F.eur(quotesAny)), cfg.quotaAutonoms > 0 ? `${esc(F.eur(cfg.quotaAutonoms))}/mes · deduïble` : 'Configura-la a Ajustos')}
        ${tile('Ingressos amb retenció', esc(F.pct(exempt.pct)), exempt.exempt ? `≥ 70% el ${exempt.ref}: no cal presentar el 130` : `Per sota del 70% el ${exempt.ref}: cal presentar el 130`)}
        ${tile('Tipus efectiu estimat', esc(F.pct(rProj.ingressos - rProj.despeses > 0 ? rProj.quota / (rProj.ingressos - rProj.despeses) * 100 : 0)), 'IRPF sobre el benefici de l’any (el que es descompta als imports nets)')}
      </section>
      <section class="card">
        <div class="card-head"><h2>Què pagues a Hisenda cada trimestre · ${y}</h2>
          <div class="legend"><span><i class="sw c1"></i>IVA (303)</span><span><i class="sw c2"></i>IRPF (130)</span></div></div>
        ${Charts.bars(ts.map(t => {
          const iva = t.realPagat?.iva ?? (t.estat === 'tancat' ? t.real.ivaPagar : t.prev.ivaPagar);
          const irpf = t.realPagat?.irpf ?? (t.estat === 'tancat' ? t.real.irpf : t.prev.irpf);
          return { label: `T${t.q}${t.pagat ? ' · pagat' : t.estat === 'futur' ? ' · previsió' : t.estat === 'en-curs' ? ' · en curs' : ''}`, a: iva, b: irpf };
        }), { noms: ['IVA (303)', 'IRPF (130)'], H: 220 })}
      </section>
      ${proj ? `<p class="note">Els mesos que falten de ${y} s’estimen amb la mitjana ${proj.mesosBase.length === 1 ? 'del mes anterior' : `dels ${proj.mesosBase.length} mesos anteriors`} amb activitat: ${esc(F.eur(proj.mitjana.ingressos))} d’ingressos i ${esc(F.eur(proj.mitjana.despeses))} de despeses al mes.</p>` : ''}
      <div class="grid-4">${ts.map(trimCard).join('')}</div>
      <div class="grid-2">
        ${rendaCard(rReal, `Renda ${y} · fins avui`, 'Amb les dades reals')}
        ${y === yAvui ? rendaCard(rProj, `Renda ${y} · previsió anual`, 'Amb els mesos que falten estimats') : ''}
      </div>
      <p class="note">Estimació orientativa: escala general d’IRPF, mínim personal de 5.550 €, sense altres rendes, reduccions ni deduccions autonòmiques. Els béns de més de 300 € s’haurien d’amortitzar. Si tens 7% de retenció com a autònom nou, canvia-ho a Ajustos. Confirma les xifres amb la gestoria abans de presentar-les.</p>`;

    el.querySelector('[data-any]').addEventListener('change', e => { ui.fiscalAny = +e.target.value; ctx.render(); });
    el.querySelectorAll('[data-pagat]').forEach(c => c.addEventListener('change', async () => {
      if (c.checked) s.pagats[c.dataset.pagat] = true; else delete s.pagats[c.dataset.pagat];
      await ctx.save(); ctx.render();
    }));
    el.querySelectorAll('[data-pagat-real]').forEach(f => f.addEventListener('submit', async e => {
      e.preventDefault();
      const v = x => (x.trim() === '' ? null : F.r2(F.num(x)));
      const iva = v(f.iva.value), irpf = v(f.irpf.value);
      s.pagats[f.dataset.pagatReal] = iva == null && irpf == null ? true : { iva, irpf };
      await ctx.save(); ctx.toast('Imports reals desats'); ctx.render();
    }));
    el.querySelector('[data-quota]')?.addEventListener('click', async () => {
      s.moviments.push({ id: Store.uid(), creat: Date.now(), data: avui, ambit: 'activitat', tipus: 'despesa', categoria: 'quota-autonoms', import: cfg.quotaAutonoms, nota: 'Quota d’autònoms', ivaPct: 0, retencioPct: 0, deduible: true });
      await ctx.save(); ctx.toast('Quota afegida'); ctx.render();
    });
  }

  // ---------- AJUSTOS ----------
  function ajustos(el, ctx) {
    const s = Store.state, c = s.config;
    el.innerHTML = `
      ${head('Ajustos')}
      <section class="card">
        <h2>Fiscalitat</h2>
        <form id="cf" class="fields" novalidate>
          <label>Retenció IRPF a les factures
            <select name="retencioIRPF">
              <option value="15" ${c.retencioIRPF == 15 ? 'selected' : ''}>15% · general</option>
              <option value="7" ${c.retencioIRPF == 7 ? 'selected' : ''}>7% · any d’alta i els dos següents</option>
              <option value="0" ${c.retencioIRPF == 0 ? 'selected' : ''}>0% · sense retenció</option>
            </select></label>
          <label>IVA general %<input name="iva" inputmode="decimal" value="${c.iva}"></label>
          <label>Quota d’autònoms (€/mes)<input name="quotaAutonoms" inputmode="decimal" value="${String(c.quotaAutonoms).replace('.', ',')}"></label>
          <label>Despeses de difícil justificació %<input name="dificilJustificacio" inputmode="decimal" value="${c.dificilJustificacio}"></label>
          <label>Bloqueig automàtic (minuts)<input name="autoBloqueigMin" inputmode="numeric" value="${c.autoBloqueigMin}"></label>
          <div class="actions wide"><button class="btn-primary">Desar ajustos</button></div>
        </form>
      </section>
      <div class="grid-2">
        <section class="card">
          <h2>Contrasenya</h2>
          <form id="pf" class="fields one" novalidate>
            <label>Contrasenya actual<input type="password" name="actual" autocomplete="current-password"></label>
            <label>Contrasenya nova<input type="password" name="nova" autocomplete="new-password" minlength="8"></label>
            <label>Repeteix-la<input type="password" name="nova2" autocomplete="new-password"></label>
            <div class="actions"><button class="btn-primary">Canviar contrasenya</button></div>
          </form>
        </section>
        ${Bio.disponible() ? `<section class="card">
          <h2>Face ID</h2>
          <p class="muted">${Bio.activat() ? 'Activat en aquest dispositiu: hi entres amb Face ID (o Touch ID) sense escriure la contrasenya.' : 'Entra en aquest dispositiu amb Face ID (o Touch ID), sense escriure la contrasenya. La contrasenya continua funcionant.'}</p>
          <div class="actions start"><button type="button" class="${Bio.activat() ? 'btn-ghost' : 'btn-primary'}" data-bio>${Bio.activat() ? 'Desactivar Face ID' : 'Activar Face ID'}</button></div>
        </section>` : ''}
        <section class="card">
          <h2>Còpies de seguretat</h2>
          <p class="muted">Les dades es desen xifrades al núvol i GitHub guarda cada versió. Si vols, descarrega també una còpia xifrada i desa-la al disc extern. Sense la contrasenya no es pot obrir.</p>
          <div class="actions start">
            <button type="button" class="btn-primary" data-backup>Descarregar còpia xifrada</button>
            <label class="btn-ghost">Restaurar una còpia<input type="file" accept=".json,application/json" data-restore hidden></label>
          </div>
          <hr>
          <h2 class="neg">Aquest dispositiu</h2>
          <p class="muted">Esborra el codi d’accés d’aquest dispositiu (per exemple, si el perds o el deixes). Les dades continuen al núvol i als altres dispositius.</p>
          <button type="button" class="btn-danger" data-wipe>Desconnectar aquest dispositiu</button>
        </section>
      </div>`;

    el.querySelector('#cf').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      Object.assign(c, {
        retencioIRPF: F.num(f.retencioIRPF.value), iva: F.num(f.iva.value), quotaAutonoms: F.r2(F.num(f.quotaAutonoms.value)),
        dificilJustificacio: F.num(f.dificilJustificacio.value), autoBloqueigMin: Math.max(1, Math.round(F.num(f.autoBloqueigMin.value)) || 10),
      });
      await ctx.save(); ctx.toast('Ajustos desats'); ctx.render();
    });

    el.querySelector('#pf').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      if (f.nova.value.length < 8) return ctx.toast('La contrasenya nova ha de tenir almenys 8 caràcters', 'err');
      if (f.nova.value !== f.nova2.value) return ctx.toast('Les contrasenyes noves no coincideixen', 'err');
      try { await Store.changePassword(f.actual.value, f.nova.value); ctx.toast('Contrasenya canviada'); f.reset(); }
      catch (err) { ctx.toast(err.message, 'err'); }
    });

    el.querySelector('[data-bio]')?.addEventListener('click', async e => {
      if (Bio.activat()) { Bio.desactivar(); ctx.toast('Face ID desactivat en aquest dispositiu'); ctx.render(); return; }
      const b = e.currentTarget;
      b.disabled = true;
      try {
        await Bio.activar(await Store.material());
        ctx.toast('Face ID activat. La pròxima vegada entra amb el botó «Entrar amb Face ID».');
      } catch (err) {
        ctx.toast(err.name === 'NotAllowedError' ? 'Face ID cancel·lat' : 'No s’ha pogut activar Face ID: ' + err.message, 'err');
      }
      ctx.render();
    });

    el.querySelector('[data-backup]').addEventListener('click', () => download(`avata-finances-copia-${F.today()}.json`, Store.backup(), 'application/json'));

    el.querySelector('[data-restore]').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file || !confirm('Restaurar substituirà les dades actuals (també a l’altre dispositiu) per les de la còpia. Vols continuar?')) return;
      try { await Store.restore(await readFile(file)); ctx.lock('Còpia restaurada. Entra amb la contrasenya de la còpia (si és diferent, torna a connectar aquest dispositiu).'); }
      catch (err) { ctx.toast(err.message, 'err'); }
    });

    el.querySelector('[data-wipe]').addEventListener('click', () => {
      if (!confirm('Vols desconnectar aquest dispositiu? Per tornar a entrar caldrà el codi d’accés de GitHub.')) return;
      Store.wipe(); ctx.lock('Dispositiu desconnectat.');
    });
  }

  return { resum, moviments, patrimoni: patrimoniView, fiscal, ajustos };
})();
