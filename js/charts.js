// Gràfics SVG/HTML sense llibreries externes. Tots tenen tooltip en passar el ratolí (atribut data-tip).
const Charts = (() => {
  const esc = Fmt.esc;
  const MAX_SLOTS = 5; // paleta categòrica validada (blau, taronja, aqua, groc, magenta); la resta va a "Altres"

  function niceMax(v) {
    if (v <= 0) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / e;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * e;
  }

  // Amplada real disponible; `mig` per als gràfics que van en mitja columna.
  const amplada = (mig = false) => {
    const vw = document.documentElement.clientWidth || 1000;
    const total = Math.max(300, Math.min(1080, vw - (vw > 860 ? 300 : 66)));
    return Math.round(mig && vw > 860 ? (total - 60) / 2 : total);
  };

  // ---------- Tooltip global ----------
  let tip = null;
  function initTip() {
    if (tip || typeof document === 'undefined') return;
    tip = document.createElement('div');
    tip.className = 'viz-tip';
    tip.hidden = true;
    document.body.append(tip);
    document.addEventListener('pointermove', e => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (!t) { tip.hidden = true; return; }
      tip.innerHTML = t.getAttribute('data-tip');
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      let x = e.clientX + 14, y = e.clientY - r.height - 12;
      if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 14;
      if (y < 8) y = e.clientY + 18;
      tip.style.transform = `translate(${x}px, ${y}px)`;
    }, { passive: true });
    document.addEventListener('pointerleave', () => { tip.hidden = true; });
    // En pantalles tàctils: tocar un element el mostra; tocar fora l'amaga.
    document.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (!t) { tip.hidden = true; return; }
      tip.innerHTML = t.getAttribute('data-tip');
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      const x = Math.min(Math.max(8, e.clientX - r.width / 2), window.innerWidth - r.width - 8);
      const y = e.clientY - r.height - 16 < 8 ? e.clientY + 20 : e.clientY - r.height - 16;
      tip.style.transform = `translate(${x}px, ${y}px)`;
    }, { passive: true });
  }
  const tipAttr = html => `data-tip="${esc(html)}"`;

  const eixos = (W, pl, pr, pt, ih, max, min = 0) => {
    let s = '';
    const passos = min < 0 ? [min, 0, max] : [0, max / 2, max];
    for (const v of passos) {
      const y = pt + ih * (1 - (v - min) / (max - min));
      s += `<line class="grid${v === 0 ? ' zero' : ''}" x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}"/><text class="axis" x="${pl - 8}" y="${y + 4}" text-anchor="end">${esc(Fmt.eurCompact(v))}</text>`;
    }
    return s;
  };

  // Dues sèries per grup. data: [{ label, a, b }]; opts: { H, noms: ['Ingressos','Despeses'], mig }
  function bars(data, opts = {}) {
    if (typeof opts === 'number') opts = { H: opts };
    const H = opts.H || 210, noms = opts.noms || ['Ingressos', 'Despeses'];
    const W = amplada(opts.mig), pl = 52, pr = 8, pt = 10, pb = 26;
    const pasEtiqueta = (W - pl) / data.length < 48 ? 2 : 1;
    const max = niceMax(Math.max(0, ...data.flatMap(d => [d.a, d.b])));
    const ih = H - pt - pb, gw = (W - pl - pr) / data.length;
    const bw = Math.max(4, Math.min(26, (gw - 14) / 2));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(noms.join(' i '))}">` + eixos(W, pl, pr, pt, ih, max);
    data.forEach((d, i) => {
      const cx = pl + gw * i + gw / 2;
      const ha = d.a / max * ih, hb = d.b / max * ih;
      const t = tipAttr(`<b>${esc(d.label)}</b><br><i class="sw c1"></i>${esc(noms[0])}: ${esc(Fmt.eur(d.a))}<br><i class="sw c2"></i>${esc(noms[1])}: ${esc(Fmt.eur(d.b))}`);
      s += `<g class="hit" ${t}><rect class="hit-area" x="${cx - gw / 2}" y="${pt}" width="${gw}" height="${ih}"/>`;
      s += `<path class="bar c1" d="${colPath(cx - bw - 1, pt + ih, bw, ha)}"/>`;
      s += `<path class="bar c2" d="${colPath(cx + 1, pt + ih, bw, hb)}"/></g>`;
      if ((data.length - 1 - i) % pasEtiqueta === 0) s += `<text class="axis" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`;
    });
    return s + '</svg>';
  }

  // Columna amb el cap arrodonit (4px) i ancorada a la base. h pot ser negatiu (cap avall).
  function colPath(x, base, w, h) {
    if (Math.abs(h) < 0.5) return '';
    const r = Math.min(4, w / 2, Math.abs(h));
    if (h > 0) {
      const top = base - h;
      return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${base}Z`;
    }
    const bot = base - h;
    return `M${x},${base}V${bot - r}Q${x},${bot} ${x + r},${bot}H${x + w - r}Q${x + w},${bot} ${x + w},${bot - r}V${base}Z`;
  }

  // Una sola sèrie en columnes, amb línia de mitjana. data: [{ label, value, tip, suau }]; opts: { avg, H, mig, nomMitjana }
  function columns(data, opts = {}) {
    const H = opts.H || 230, W = amplada(opts.mig), pl = 56, pr = 10, pt = 18, pb = 26;
    const vals = data.map(d => d.value);
    const max = niceMax(Math.max(0, ...vals, opts.avg || 0));
    const min = Math.min(0, ...vals) < 0 ? -niceMax(-Math.min(...vals)) : 0;
    const ih = H - pt - pb, gw = (W - pl - pr) / data.length;
    const bw = Math.max(6, Math.min(40, gw * 0.62));
    const y = v => pt + ih * (1 - (v - min) / (max - min));
    const pasEtiqueta = (W - pl) / data.length < 48 ? 2 : 1;
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.aria || 'Columnes')}">` + eixos(W, pl, pr, pt, ih, max, min);
    data.forEach((d, i) => {
      const cx = pl + gw * i + gw / 2;
      s += `<g class="hit" ${tipAttr(d.tip || `<b>${esc(d.label)}</b><br>${esc(Fmt.eur(d.value))}`)}><rect class="hit-area" x="${cx - gw / 2}" y="${pt}" width="${gw}" height="${ih}"/>`;
      s += `<path class="bar ${d.value < 0 ? 'neg' : 'c-accent'}${d.suau ? ' suau' : ''}" d="${colPath(cx - bw / 2, y(0), bw, y(0) - y(d.value))}"/></g>`;
      if ((data.length - 1 - i) % pasEtiqueta === 0) s += `<text class="axis" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`;
    });
    if (opts.avg != null) {
      const ya = y(opts.avg);
      s += `<line class="avg" x1="${pl}" x2="${W - pr}" y1="${ya}" y2="${ya}"/><text class="avg-label" x="${W - pr}" y="${ya - 6}" text-anchor="end">${esc(opts.nomMitjana || 'Mitjana')} ${esc(Fmt.eur0(opts.avg))}</text>`;
    }
    return s + '</svg>';
  }

  // Formatget (donut). items: [{ label, value }]; opts: { centre, sub, mida }
  function donut(items, opts = {}) {
    items = items.filter(i => i.value > 0.005).sort((a, b) => b.value - a.value);
    if (items.length > MAX_SLOTS) {
      const resta = items.slice(MAX_SLOTS - 1).reduce((a, i) => a + i.value, 0);
      items = [...items.slice(0, MAX_SLOTS - 1), { label: 'Altres', value: resta, altres: true }];
    }
    const total = items.reduce((a, i) => a + i.value, 0);
    if (!total) return '<p class="empty">Encara no hi ha dades.</p>';
    const mida = opts.mida || 200, r = 74, gruix = 22, C = 2 * Math.PI * r, gap = items.length > 1 ? 3 : 0;
    let acc = 0, arcs = '';
    items.forEach((it, i) => {
      const len = it.value / total * C;
      const cls = it.altres ? 'c-altres' : `c${i + 1}`;
      const t = tipAttr(`<b>${esc(it.label)}</b><br>${esc(Fmt.eur(it.value))} · ${esc(Fmt.pct(it.value / total * 100))}${it.detall ? `<br>${it.detall}` : ''}`);
      arcs += `<circle class="arc ${cls}" ${t} r="${r}" cx="100" cy="100" fill="none" stroke-width="${gruix}"
        stroke-dasharray="${Math.max(0.1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}" style="--d:${(i * 0.08).toFixed(2)}s"/>`;
      acc += len;
    });
    const llegenda = items.map((it, i) => `
      <li ${tipAttr(`<b>${esc(it.label)}</b><br>${esc(Fmt.eur(it.value))}${it.detall ? `<br>${it.detall}` : ''}`)}><i class="sw ${it.altres ? 'c-altres' : `c${i + 1}`}"></i>
        <span class="lg-label">${esc(it.label)}</span><span class="lg-pct">${esc(Fmt.pct(it.value / total * 100))}</span></li>`).join('');
    return `<div class="donut">
      <div class="donut-fig" style="width:${mida}px;height:${mida}px">
        <svg viewBox="0 0 200 200" role="img" aria-label="${esc(opts.aria || 'Distribució')}"><g transform="rotate(-90 100 100)">
          <circle r="${r}" cx="100" cy="100" fill="none" stroke-width="${gruix}" class="arc-bg"/>${arcs}</g></svg>
        <div class="donut-centre"><strong>${esc(opts.centre ?? Fmt.eur0(total))}</strong>${opts.sub ? `<span>${esc(opts.sub)}</span>` : ''}</div>
      </div>
      <ul class="legend-list">${llegenda}</ul>
    </div>`;
  }

  // points: [{ label, value }]
  function line(points, H = 190) {
    const W = amplada(), pl = 52, pr = 12, pt = 12, pb = 26;
    const vals = points.map(p => p.value);
    const max = niceMax(Math.max(...vals));
    const ih = H - pt - pb, iw = W - pl - pr;
    const x = i => pl + (points.length === 1 ? iw / 2 : iw * i / (points.length - 1));
    const y = v => pt + ih * (1 - v / max);
    const pts = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolució del patrimoni">` + eixos(W, pl, pr, pt, ih, max);
    s += `<polygon class="area" points="${x(0)},${pt + ih} ${pts} ${x(points.length - 1)},${pt + ih}"/>`;
    s += `<polyline class="line" points="${pts}"/>`;
    const step = Math.ceil(points.length / 8);
    points.forEach((p, i) => {
      s += `<circle class="dot" cx="${x(i)}" cy="${y(p.value)}" r="4.5" ${tipAttr(`<b>${esc(p.label)}</b><br>${esc(Fmt.eur(p.value))}`)}/>`;
      const ancora = points.length > 1 && i === points.length - 1 ? 'end' : points.length > 1 && i === 0 ? 'start' : 'middle';
      if (i % step === 0 || i === points.length - 1) s += `<text class="axis" x="${x(i)}" y="${H - 8}" text-anchor="${ancora}">${esc(p.label)}</text>`;
    });
    return s + '</svg>';
  }

  // items: [{ label, value, sub }] → barres horitzontals en HTML
  function hbars(items, opts = {}) {
    const max = Math.max(...items.map(i => i.value), 1);
    const total = items.reduce((a, i) => a + i.value, 0);
    return `<ul class="hbars">${items.map(i => `
      <li ${tipAttr(`<b>${esc(i.label)}</b><br>${esc(Fmt.eur(i.value))}${total ? ` · ${esc(Fmt.pct(i.value / total * 100))}` : ''}${i.sub ? `<br>${esc(i.sub)}` : ''}`)}><span class="hb-label">${esc(i.label)}</span>
      <span class="hb-track"><span class="hb-fill" style="width:${(i.value / max * 100).toFixed(1)}%"></span></span>
      <span class="hb-val">${esc(Fmt.eur0(i.value))}</span></li>`).join('')}</ul>`;
  }

  // Línia mínima sense eixos ni xifres (per sota d'una xifra gran). points: [{ label, value }]
  function spark(points, opts = {}) {
    if (points.length < 2) return '';
    const W = 300, H = opts.H || 56, p = 4;
    const vals = points.map(q => q.value), lo = Math.min(...vals), hi = Math.max(...vals), rang = hi - lo || 1;
    const x = i => p + (W - 2 * p) * i / (points.length - 1);
    const y = v => p + (H - 2 * p) * (1 - (v - lo) / rang);
    const pts = points.map((q, i) => `${x(i).toFixed(1)},${y(q.value).toFixed(1)}`).join(' ');
    const ult = points[points.length - 1];
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(opts.aria || 'Evolució')}">
      <polygon class="area" points="${x(0)},${H} ${pts} ${x(points.length - 1)},${H}"/>
      <polyline class="line" points="${pts}" vector-effect="non-scaling-stroke"/>
      ${points.map((q, i) => `<rect class="hit-area" x="${(x(i) - (W - 2 * p) / (points.length - 1) / 2).toFixed(1)}" y="0" width="${((W - 2 * p) / (points.length - 1)).toFixed(1)}" height="${H}" ${tipAttr(`<b>${esc(q.label)}</b><br>${esc(Fmt.eur(q.value))}`)}/>`).join('')}
    </svg><div class="spark-eix"><span>${esc(points[0].label)}</span><span>${esc(ult.label)}</span></div>`;
  }

  initTip();
  return { bars, columns, donut, line, hbars, spark };
})();
