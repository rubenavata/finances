// Arrencada: pantalla de bloqueig, navegació i bloqueig per inactivitat.
(() => {
  const $ = s => document.querySelector(s);
  const lockEl = $('#lock'), appEl = $('#app'), viewEl = $('#view');
  const RUTES = ['resum', 'moviments', 'patrimoni', 'fiscal', 'ajustos'];
  let idle = null;

  function toast(msg, tipus = 'ok') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast ' + tipus;
    t.hidden = false;
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.hidden = true; }, 3500);
  }

  const ctx = {
    toast,
    render,
    lock,
    async save() {
      try { await Store.save(); }
      catch (e) {
        if (e.conflicte) {
          // L'altre dispositiu ha desat abans: carreguem el que hi ha i no trepitgem res.
          try { await Store.refrescar(); } catch { /* es tornarà a provar en tornar a la pestanya */ }
          ultimaRuta = null; render();
          toast('Hi havia canvis de l’altre dispositiu i ja s’han carregat. Torna a fer l’últim canvi.', 'err');
        } else toast('No s’ha pogut desar: ' + e.message, 'err');
        throw e;
      }
    },
  };

  function render() {
    if (!Store.state) return;
    const nom = RUTES.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'resum';
    document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === nom));
    const nova = nom !== ultimaRuta; // animacions d'entrada només en canviar de secció
    ultimaRuta = nom;
    const el = document.createElement('div');
    el.className = 'page' + (nova ? ' enter' : '');
    viewEl.replaceChildren(el);
    Views[nom](el, ctx);
    if (nova) { Fx.countUp(el); window.scrollTo({ top: 0 }); }
  }
  let ultimaRuta = null;

  // Porta els canvis de l'altre dispositiu i el CSV que omple Claude. Idempotent: el que ja hi és no es duplica.
  // Retorna true si alguna cosa ha canviat.
  async function sincronitzar(silenci = false) {
    if (!Store.state) return false;
    try {
      const remot = await Store.refrescar();
      const csv = await Store.llegirCSV();
      const r = csv ? Store.importCSV(csv) : { afegits: 0, especials: 0 };
      r.afegits += Store.generarSubscripcions();
      if (r.afegits || r.especials) await ctx.save();
      const nous = r.afegits || r.especials;
      if (nous) toast(`Dades actualitzades: ${r.afegits} moviments nous${r.especials ? ` · ${r.especials} ajustos` : ''}`);
      else if (remot && !silenci) toast('Actualitzat amb els canvis de l’altre dispositiu');
      else if (!silenci) toast('Ja estava tot al dia');
      return !!(remot || nous);
    } catch (e) {
      if (e.bloquejar) { lock(e.message); return false; }
      if (!e.conflicte && !silenci) toast('No s’han pogut carregar les dades: ' + e.message, 'err');
      return false;
    }
  }
  ctx.sincronitzar = async () => { await sincronitzar(false); render(); };

  function resetIdle() {
    clearTimeout(idle);
    if (!Store.state) return;
    const min = Store.state.config.autoBloqueigMin;
    idle = setTimeout(() => lock('Bloquejat per inactivitat.'), min * 60000);
    // Allarga la sessió de la pestanya mentre hi ha activitat (com a molt cada 15 s)
    if (Date.now() - ultimToc > 15000) { ultimToc = Date.now(); Store.touch(min); }
  }
  let ultimToc = 0;

  // Face ID automàtic: en obrir l'app i en tornar-hi amb la pantalla bloquejada.
  let faceIdSol = true, demanarFaceId = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { faceIdSol = true; return; }
    if (faceIdSol && !lockEl.hidden && demanarFaceId) { faceIdSol = false; setTimeout(demanarFaceId, 250); }
  });

  function lock(msg = '', manual = false) {
    if (manual) faceIdSol = false; // l'has bloquejat tu: no el tornem a demanar fins que tornis a l'app
    Store.lock();
    ultimaRuta = null;
    clearTimeout(idle);
    viewEl.replaceChildren();
    appEl.hidden = true;
    showLock(msg);
  }

  function showLock(msg = '') {
    const nou = !Store.connectat(); // primer cop en aquest dispositiu: cal el codi d'accés de GitHub
    lockEl.hidden = false;
    lockEl.innerHTML = `
      <div class="lock-card">
        <div class="brand big">Ruben<span>Blasco</span></div>
        <h1>${nou ? 'Connecta aquest dispositiu' : 'Desbloqueja'}</h1>
        <p class="muted">${nou ? 'Només el primer cop: enganxa el codi d’accés de GitHub i escriu la contrasenya de les finances.' : 'Les teves finances, xifrades i sincronitzades entre el PC i el mòbil.'}</p>
        ${msg ? `<p class="lock-msg">${Fmt.esc(msg)}</p>` : ''}
        ${!nou && Bio.activat() ? '<button type="button" class="btn-primary block" data-faceid>Entrar amb Face ID</button><p class="muted" style="text-align:center;margin:0">o amb la contrasenya</p>' : ''}
        <form class="fields one" novalidate>
          ${nou ? '<label>Codi d’accés de GitHub<input type="password" name="token" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></label>' : ''}
          <input type="text" name="username" autocomplete="username" value="ruben" tabindex="-1" aria-hidden="true" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none">
          <label>Contrasenya<input type="password" name="pw" autocomplete="current-password"></label>
          <p class="err" role="alert"></p>
          <button class="btn-primary block">${nou ? 'Connectar i entrar' : 'Entrar'}</button>
        </form>
        ${!Bio.activat() && Bio.disponible() ? '<p class="hint">Després d’entrar, pots activar Face ID a Ajustos.</p>' : ''}
        ${nou ? '' : '<button type="button" class="link" data-reconnecta style="background:none;border:0;padding:0;cursor:pointer">Tornar a connectar aquest dispositiu</button>'}
      </div>`;

    const form = lockEl.querySelector('form'), err = lockEl.querySelector('.err'), btn = form.querySelector('button');
    const bio = lockEl.querySelector('[data-faceid]');
    // Amb Face ID activat no obrim el teclat: el botó és el camí principal.
    if (!bio) setTimeout(() => (nou ? form.token : form.pw).focus(), 30);

    const entrar = async () => {
      lockEl.hidden = true;
      lockEl.innerHTML = '';
      appEl.hidden = false;
      resetIdle();
      await sincronitzar(true);
      render();
    };

    const ambFaceId = async auto => {
      if (!bio || bio.disabled) return;
      err.textContent = '';
      bio.disabled = true;
      bio.textContent = 'Obrint…';
      try {
        await Store.obrirAmbClau(await Bio.obrir());
        await entrar();
      } catch (ex) {
        if (ex.caducat) Bio.desactivar();
        // Si s'ha demanat sol i el mòbil no ho ha deixat (o l'has cancel·lat), no molestem: queda el botó.
        if (!(auto && ex.name === 'NotAllowedError')) {
          err.textContent = ex.name === 'NotAllowedError' ? 'Face ID cancel·lat. Torna-ho a provar o entra amb la contrasenya.' : (ex.message || 'No s’ha pogut obrir amb Face ID.');
        }
        bio.disabled = false;
        bio.textContent = 'Entrar amb Face ID';
      }
    };
    bio?.addEventListener('click', () => ambFaceId(false));
    demanarFaceId = () => ambFaceId(true);
    // Face ID directe en obrir l'app o en tornar-hi (no just després de bloquejar a mà).
    if (bio && faceIdSol && !document.hidden) { faceIdSol = false; setTimeout(demanarFaceId, 250); }

    form.addEventListener('submit', async e => {
      e.preventDefault();
      err.textContent = '';
      const pw = form.pw.value;
      if (nou && !form.token.value.trim()) { err.textContent = 'Enganxa el codi d’accés de GitHub.'; return; }
      if (!pw) { err.textContent = 'Escriu la contrasenya.'; return; }
      btn.disabled = true;
      btn.textContent = nou ? 'Connectant…' : 'Desxifrant…';
      try {
        if (nou) await Store.connectar(form.token.value, pw); else await Store.unlock(pw);
        await entrar();
      } catch (ex) {
        Store.lock();
        err.textContent = ex.message || 'No s’ha pogut obrir.';
        btn.disabled = false;
        btn.textContent = nou ? 'Connectar i entrar' : 'Entrar';
        form.pw.select();
      }
    });

    lockEl.querySelector('[data-reconnecta]')?.addEventListener('click', () => {
      if (!confirm('Hauràs de tornar a enganxar el codi d’accés de GitHub. Les dades no es toquen. Continuar?')) return;
      Store.wipe();
      showLock();
    });
  }

  // Inici
  if (!Vault.available()) {
    lockEl.hidden = false;
    lockEl.innerHTML = '<div class="lock-card"><h1>Navegador no compatible</h1><p class="muted">Cal un navegador amb xifrat (Web Crypto). Obre-ho amb Chrome, Safari o Firefox actualitzats.</p></div>';
    return;
  }
  // Quan tornes a l'app (i cada minut mentre la tens oberta) carrega els canvis de l'altre dispositiu i de Claude.
  let ultimaSync = 0;
  const syncEnTornar = async () => {
    if (document.hidden || !Store.state || Date.now() - ultimaSync < 5000) return;
    ultimaSync = Date.now();
    // No redibuixem mentre s'escriu en un formulari, per no perdre el que hi ha.
    if (await sincronitzar(true) && !document.activeElement?.closest('form')) { ultimaRuta = null; render(); }
  };
  document.addEventListener('visibilitychange', syncEnTornar);
  window.addEventListener('focus', syncEnTornar);
  setInterval(syncEnTornar, 60000);

  Fx.particles($('#bg'));
  Fx.glow(document.body);
  window.addEventListener('hashchange', render);
  let ampladaAnterior = window.innerWidth, resizeT = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      // Només redibuixa a Resum/Patrimoni (gràfics) per no perdre el que s'està escrivint.
      if (Math.abs(window.innerWidth - ampladaAnterior) > 40 && /^#?(resum|patrimoni)?$/.test(location.hash)) { ampladaAnterior = window.innerWidth; render(); }
    }, 250);
  });
  ['pointerdown', 'keydown', 'scroll'].forEach(ev => window.addEventListener(ev, resetIdle, { passive: true }));
  $('[data-lock]').addEventListener('click', () => lock('', true));
  // Si la pestanya ja estava desbloquejada fa poc, no tornem a demanar la contrasenya.
  Store.resume().then(async ok => {
    if (!ok) return showLock();
    appEl.hidden = false;
    resetIdle();
    await sincronitzar(true);
    render();
  });
})();
