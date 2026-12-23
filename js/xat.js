// Xat per apuntar despeses i ingressos: s'escriu una frase i s'endevina import, categoria, com s'ha pagat i quin dia.
// Tot passa al dispositiu. Quan corregeixes una categoria, la paraula queda apresa (state.apres).
const Xat = (() => {
  const F = typeof Fmt !== 'undefined' ? Fmt : require('./format.js');
  const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’]/g, "'");

  // Paraules (sense accents, català i castellà). Es comparen pel principi de la paraula.
  const PARAULES = {
    personal: {
      despesa: {
        casa: 'aportacio lloguer alquiler hipoteca',
        alimentacio: 'super mercadona bonpreu esclat lidl aldi consum condis compra fruita verdura carnisser peix pa forn panaderia aliment comida menjar',
        oci: 'sopar dinar cena comida_fora restaurant bar cafe cerves birra copes copa festa discoteca cine concert pizza burger mcdonald kebab esmorzar berenar vermut tapes hotel_bar oci',
        transport: 'gasolina gasoil benzina peatge parking aparcament tren bus metro taxi uber taller itv cotxe moto asseguranca_cotxe',
        roba: 'roba ropa samarreta pantalo sabates bambes zapat jaqueta abric zara decathlon_roba',
        regals: 'regal regalo',
        subscripcions: 'netflix spotify subscripcio suscripcion hbo disney icloud',
        salut: 'farmacia metge medic dentista gimnas gym padel esport decathlon fisio perruquer barber',
        formacio: 'curs curso llibre libro formacio',
        viatges: 'viatge viaje vol vuelo avio hotel airbnb booking ryanair vueling',
        tecnologia: 'mobil ordinador auriculars cargador cable apple amazon tecnologia',
      },
      ingres: { regals: 'regal regalo', interessos: 'interessos intereses', venda: 'venut venda wallapop vinted vendido' },
    },
    activitat: {
      despesa: {
        'quota-autonoms': 'quota cuota autonoms autonomos',
        programari: 'adobe canva vimeo claude chatgpt artlist capcut metricool google programari software llicencia subscripcio',
        equip: 'camera objectiu lent tripode micro focus targeta_sd disc ssd ordinador portatil dron equip material',
        gestoria: 'gestor gestoria assessor',
        publicitat: 'publicitat anunci publicidad promocio ads',
        telefon: 'telefon internet movistar vodafone orange fibra',
        desplacaments: 'gasolina gasoil benzina peatge parking desplacament dietes',
        formacio: 'curs curso formacio',
      },
      ingres: { serveis: 'factura client servei reel video sessio foto' },
    },
  };

  const paraules = t => norm(t).split(/[^a-z0-9_']+/).filter(Boolean);

  function interpretar(text, categories, apres = {}, avui = F.today()) {
    const n = norm(text);
    let resta = ' ' + n + ' ';

    // Dia
    let data = avui;
    const mou = dies => { const d = new Date(avui + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - dies); return d.toISOString().slice(0, 10); };
    if (/abans d'ahir|anteayer|antes de ayer/.test(resta)) data = mou(2);
    else if (/\b(ahir|ayer)\b/.test(resta)) data = mou(1);
    const dia = resta.match(/\b(?:el )?dia (\d{1,2})\b/);
    if (dia && +dia[1] >= 1 && +dia[1] <= 31) {
      let d = `${avui.slice(0, 8)}${dia[1].padStart(2, '0')}`;
      if (d > avui) { const m = new Date(avui.slice(0, 7) + '-15T12:00:00Z'); m.setUTCMonth(m.getUTCMonth() - 1); d = m.toISOString().slice(0, 8) + dia[1].padStart(2, '0'); }
      data = d; resta = resta.replace(dia[0], ' ');
    }

    // Import: primer el que porta €, si no el que té decimals, si no l'últim número
    const NUM = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';
    const amb = resta.match(new RegExp(`(${NUM})\\s*(?:€|eur|euros?|pavos)`)) || resta.match(new RegExp(`€\\s*(${NUM})`));
    const tots = resta.match(new RegExp(NUM, 'g')) || [];
    const cru = amb ? amb[1] : (tots.find(x => /[.,]\d{1,2}$/.test(x)) || tots.at(-1));
    const total = cru ? F.r2(F.num(cru)) : 0;

    const pagament = /efectiu|efectivo|metalic|cash|en ma\b/.test(n) ? 'efectiu' : /targeta|tarjeta|visa|bizum|apple pay|datafon/.test(n) ? 'targeta' : '';
    const tipus = /\b(cobrat|cobro|cobrado|ingres|ingreso|rebut|recibido|m'han pagat|m'han donat|me han pagado|me han dado|venut|vendido|guanyat)\b/.test(n) ? 'ingres' : 'despesa';
    let ambit = /\b(avata|feina|trabajo|negoci|empresa|autonom\w*|factura|client\w*)\b/.test(n) ? 'activitat' : '';

    const mots = paraules(n);
    const busca = a => {
      const cats = categories[a][tipus];
      // El que has corregit tu mana per sobre del diccionari
      for (const w of mots) { const k = apres[w]; if (k && k.ambit === a && k.tipus === tipus && cats[k.categoria]) return k.categoria; }
      for (const [cat, llista] of Object.entries(PARAULES[a][tipus] || {})) {
        if (llista.split(' ').some(p => mots.some(w => (p.length <= 3 ? w === p || w === p + 's' : w.startsWith(p))))) return cat;
      }
      return '';
    };
    if (!ambit) {
      const ap = mots.map(w => apres[w]).find(k => k && k.tipus === tipus);
      ambit = ap ? ap.ambit : busca('personal') ? 'personal' : busca('activitat') ? 'activitat' : 'personal';
    }
    const trobada = busca(ambit);
    return { total, data, pagament, tipus, ambit, categoria: trobada || 'altres', segur: !!trobada, nota: text.trim() };
  }

  // Paraules de la frase que val la pena recordar
  const BUIDES = new Set('avui ahir hoy ayer efectiu efectivo targeta tarjeta bizum euros euro pagat pagado despesa gasto cobrat ingres amb con per para del les los una uns dia'.split(' '));
  const perAprendre = text => paraules(text).filter(w => w.length > 2 && !/\d/.test(w) && !BUIDES.has(w));

  const ICONES = {
    casa: '🏠', alimentacio: '🛒', oci: '🍽️', transport: '🚗', roba: '👕', regals: '🎁', subscripcions: '🔁', salut: '💪', formacio: '🎓',
    viatges: '✈️', tecnologia: '📱', altres: '📦', interessos: '📈', venda: '🏷️', serveis: '🎬', 'quota-autonoms': '🏛️', programari: '💻',
    equip: '📷', gestoria: '🧾', publicitat: '📣', telefon: '📞', desplacaments: '⛽',
  };
  const icona = m => ICONES[m.categoria] || '📦';

  // ---------- Pantalla ----------
  const historial = []; // es manté mentre l'app és oberta

  function view(el, ctx) {
    const s = Store.state, esc = F.esc;
    el.innerHTML = `
      <div class="xat">
        <div class="xat-llista" aria-live="polite"></div>
        <div class="xat-peu">
          <div class="xat-exemples">${['12,50 sopar efectiu', '40 gasolina targeta', 'cobrat 50 regal'].map(x => `<button type="button">${x}</button>`).join('')}</div>
          <form autocomplete="off"><input name="t" placeholder="Què has pagat o cobrat?" enterkeyhint="send" aria-label="Missatge"><button class="btn-primary" aria-label="Enviar">↑</button></form>
        </div>
      </div>`;
    const llista = el.querySelector('.xat-llista'), form = el.querySelector('form');

    const catNom = m => Store.CATEGORIES[m.ambit][m.tipus][m.categoria];
    const targeta = (h, i) => {
      const m = h.mov;
      const opcions = (camp, v, ops) => ops.map(([k, t]) => `<button type="button" data-i="${i}" data-${camp}="${k}" class="${v === k ? 'on' : ''}">${esc(t)}</button>`).join('');
      return `<div class="bombolla bot fitxa${h.fet ? ' fet' : ''}">
        <div class="fitxa-cap"><i class="ico gran" aria-hidden="true">${icona(m)}</i><strong class="${m.tipus === 'ingres' ? 'pos' : ''}">${m.tipus === 'ingres' ? '+' : '−'}${esc(F.eur(m.total))}</strong><span>${esc(catNom(m))}</span></div>
        <p class="muted small">${m.ambit === 'activitat' ? 'Avata Studio' : 'Personal'} · ${m.tipus === 'ingres' ? 'Ingrés' : 'Despesa'} · ${F.date(m.data)}${m.pagament ? ' · ' + (m.pagament === 'efectiu' ? 'Efectiu' : 'Targeta') : ''}</p>
        ${h.fet ? '<p class="fitxa-ok">✓ Desat <button type="button" class="link" data-i="' + i + '" data-desfer>Desfer</button></p>' : `
          <div class="fila">${opcions('tipus', m.tipus, [['despesa', 'Despesa'], ['ingres', 'Ingrés']])}${opcions('ambit', m.ambit, [['personal', 'Personal'], ['activitat', 'Avata']])}</div>
          <div class="cats">${Object.entries(Store.CATEGORIES[m.ambit][m.tipus]).map(([k, t]) => `<button type="button" data-i="${i}" data-cat="${k}" class="${m.categoria === k ? 'on' : ''}"><i aria-hidden="true">${ICONES[k] || '📦'}</i><span>${esc(t)}</span></button>`).join('')}</div>
          ${m.ambit === 'activitat' && m.tipus === 'ingres' ? '<p class="muted small">Les factures ja arriben soles de Hooba: no l’apuntis dos cops.</p>' : ''}
          <div class="desar"><button type="button" class="btn-primary" data-i="${i}" data-desar="targeta">${m.pagament === 'targeta' ? '✓ ' : ''}Targeta</button><button type="button" class="btn-primary" data-i="${i}" data-desar="efectiu">${m.pagament === 'efectiu' ? '✓ ' : ''}Efectiu</button></div>`}
      </div>`;
    };
    const pinta = () => {
      llista.innerHTML = `<div class="bombolla bot">Hola! Escriu-me una despesa o un ingrés com li ho diries a un amic.</div>`
        + historial.map((h, i) => h.jo ? `<div class="bombolla jo">${esc(h.jo)}</div>` : h.bot ? `<div class="bombolla bot">${esc(h.bot)}</div>` : targeta(h, i)).join('');
      llista.scrollTop = llista.scrollHeight;
    };

    const enviar = text => {
      if (!text.trim()) return;
      historial.push({ jo: text.trim() });
      const m = interpretar(text, Store.CATEGORIES, s.apres || {});
      if (m.total > 0) {
        historial.push({ mov: m });
      } else historial.push({ bot: 'No hi veig cap import. Prova, per exemple: «12 sopar efectiu».' });
      pinta();
    };
    form.addEventListener('submit', e => { e.preventDefault(); const v = form.t.value; form.t.value = ''; enviar(v); });
    el.querySelector('.xat-exemples').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { form.t.value = b.textContent; form.t.focus(); } });

    llista.addEventListener('click', async e => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const h = historial[+b.dataset.i], m = h.mov, d = b.dataset;
      if (d.tipus) m.tipus = d.tipus;
      if (d.ambit) m.ambit = d.ambit;
      if (d.tipus || d.ambit) { if (!catNom(m)) m.categoria = 'altres'; h.corregit = true; return pinta(); }
      if (d.cat) { m.categoria = d.cat; h.corregit = true; return pinta(); }
      if ('desfer' in d) {
        s.moviments = s.moviments.filter(x => x.id !== h.id);
        try { await ctx.save(); } catch { return; }
        h.fet = false; return pinta();
      }
      if (d.desar) {
        m.pagament = d.desar;
        llista.querySelectorAll('button').forEach(x => { x.disabled = true; });
        const act = m.ambit === 'activitat';
        const iva = act && m.categoria !== 'quota-autonoms' ? s.config.iva : 0;
        const mov = {
          id: Store.uid(), creat: Date.now(), data: m.data, ambit: m.ambit, tipus: m.tipus, categoria: m.categoria,
          import: F.r2(m.total / (1 + iva / 100)), nota: m.nota, ivaPct: iva, retencioPct: 0, deduible: true,
          cobrat: true, dataCobrament: m.data, pagament: m.pagament,
        };
        s.moviments.push(mov);
        if (h.corregit) {
          s.apres = s.apres || {};
          for (const w of perAprendre(m.nota)) s.apres[w] = { ambit: m.ambit, tipus: m.tipus, categoria: m.categoria };
        }
        try { await ctx.save(); }
        catch { const i = s.moviments.indexOf(mov); if (i >= 0) s.moviments.splice(i, 1); return pinta(); }
        h.id = mov.id; h.fet = true; globalThis.Sons?.toca('be'); pinta();
      }
    });
    pinta();
  }

  return { interpretar, perAprendre, icona, view };
})();

if (typeof module !== 'undefined') module.exports = Xat;
