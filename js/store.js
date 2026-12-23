// Estat de l'aplicació, desat xifrat al núvol (Remot). Importació i exportació CSV.
const Store = (() => {
  const VAULT = 'vault.json', CSVF = 'csv.json', HOOBAF = 'hooba.json';
  const HOOBA_DES_DE = '2026-10-01'; // el que és anterior ja es va apuntar i revisar a mà

  const CATEGORIES = {
    personal: {
      despesa: {
        casa: 'Aportació a casa', alimentacio: 'Alimentació', oci: 'Restaurants i oci', transport: 'Transport i cotxe',
        roba: 'Roba', regals: 'Regals', subscripcions: 'Subscripcions', salut: 'Salut i esport', formacio: 'Formació',
        viatges: 'Viatges', tecnologia: 'Tecnologia', altres: 'Altres',
      },
      ingres: { regals: 'Regals', interessos: 'Interessos', venda: 'Vendes de segona mà', altres: 'Altres' },
    },
    activitat: {
      ingres: { serveis: 'Serveis (factures)', altres: 'Altres ingressos' },
      despesa: {
        'quota-autonoms': 'Quota d’autònoms', programari: 'Programari i subscripcions', equip: 'Equip i maquinari',
        gestoria: 'Gestoria', publicitat: 'Publicitat', telefon: 'Telèfon i internet', desplacaments: 'Desplaçaments',
        formacio: 'Formació', altres: 'Altres',
      },
    },
  };

  let key = null, salt = null, state = null, darrer = null, csvSha = null; // darrer = últim sobre xifrat llegit o desat

  // Sessió de la pestanya: guarda la clau (no la contrasenya) i el codi d'accés a sessionStorage amb caducitat.
  const SKEY = 'avata-finances:sessio';
  const sess = {
    get() { try { return JSON.parse(sessionStorage.getItem(SKEY)); } catch { return null; } },
    set(v) { try { sessionStorage.setItem(SKEY, JSON.stringify(v)); } catch { /* sense sessió */ } },
    del() { try { sessionStorage.removeItem(SKEY); } catch { /* res */ } },
  };
  async function guardarSessio(minuts) {
    if (!key) return;
    sess.set({ k: await Vault.exportKey(key), salt: Vault.toB64(salt), tok: Remot.token, exp: Date.now() + minuts * 60000 });
  }

  const sobre = async () => ({ app: 'avata-finances', v: 1, iter: Vault.ITER, salt: Vault.toB64(salt), ...(await Vault.encrypt(key, state)), desat: new Date().toISOString() });
  const dispositiu = () => (/iPhone|iPad|Android/i.test(navigator.userAgent) ? 'mòbil' : 'ordinador');

  // Obre un sobre amb una contrasenya. Llança «Contrasenya incorrecta» si no coincideix.
  async function obrirSobre(env, password) {
    const s = Vault.fromB64(env.salt);
    const k = await Vault.deriveKey(password, s, env.iter || Vault.ITER, true);
    let data;
    try { data = await Vault.decrypt(k, env); } catch { throw new Error('Contrasenya incorrecta'); }
    salt = s; key = k; state = migrate(data); darrer = env; csvSha = null;
  }

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  function defaults() {
    return {
      versio: 1,
      config: { retencioIRPF: 15, iva: 21, quotaAutonoms: 0, dificilJustificacio: 5, autoBloqueigMin: 10 },
      pagats: {}, // { '2026-T3': true, '2026-renda': true }
      aplicats: [], // files especials del CSV ja aplicades
      subscripcions: [], // { id, nom, import (amb IVA), ambit, categoria, ivaPct, dia, inici: 'AAAA-MM' }
      esborrats: [], // moviments esborrats a l'app que no s'han de reimportar
      moviments: [],
      actius: [
        { id: uid(), nom: 'Compte remunerat', entitat: '', tipus: 'compte', historic: [] },
        { id: uid(), nom: 'Cartera de metalls', entitat: 'MyInvestor', tipus: 'inversio', historic: [] },
      ],
    };
  }

  function migrate(s) {
    const d = defaults();
    return { ...d, ...s, config: { ...d.config, ...(s.config || {}) }, pagats: s.pagats || {}, moviments: s.moviments || [], actius: s.actius || [], aplicats: s.aplicats || [], esborrats: s.esborrats || [], subscripcions: s.subscripcions || [] };
  }

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(v => v.trim() !== ''));
  }

  const firma = m => [m.data, m.ambit, m.tipus, m.categoria, Number(m.import).toFixed(2), (m.nota || '').trim()].join('|');

  function normAmbit(v) { return /^(activitat|avata|empresa|negoci)/i.test(v.trim()) ? 'activitat' : 'personal'; }
  function normTipus(v) { return /^ingr/i.test(v.trim()) ? 'ingres' : 'despesa'; }

  function importCSV(text) {
    const rows = parseCSV(text.replace(/^﻿/, ''));
    if (!rows.length) return { afegits: 0, duplicats: 0, errors: 0, especials: 0 };
    const head = rows[0].map(h => h.trim().toLowerCase());
    const col = name => head.indexOf(name);
    const idx = {
      data: col('data'), ambit: col('ambit'), tipus: col('tipus'), categoria: col('categoria'),
      import: col('import_eur') >= 0 ? col('import_eur') : col('import'), nota: col('nota'),
      iva: col('iva_pct'), ret: col('retencio_pct'), ded: col('deduible'), aportat: col('aportat'), cobrat: col('cobrat'), operatiu: col('operatiu'), tae: col('tae'),
    };
    const existents = new Set(state.moviments.map(firma));
    const esborrats = new Set(state.esborrats);
    const aplicats = new Set(state.aplicats);
    const cfg = state.config;
    let afegits = 0, duplicats = 0, errors = 0, especials = 0;
    for (const r of rows.slice(1)) {
      const get = i => (i >= 0 && r[i] !== undefined ? r[i].trim() : '');
      const data = get(idx.data), imp = Fmt.num(get(idx.import));
      const especial = get(idx.ambit).toLowerCase();
      // Files especials: ajustos, pagaments reals a Hisenda i saldos de patrimoni.
      // S'apliquen una sola vegada, per no trepitjar el que canviïs després a l'app.
      const esp = especial === 'config' || especial === 'hisenda' || especial === 'patrimoni' || especial === 'subscripcio' || especial === 'clau' || especial.startsWith('esborrar:');
      const sig = r.map(v => v.trim()).join('|');
      if (esp && aplicats.has(sig)) continue;
      if (esp) { aplicats.add(sig); state.aplicats.push(sig); }
      if (especial === 'config') {
        const k = get(idx.categoria);
        if (k in cfg) { cfg[k] = imp; especials++; } else errors++;
        continue;
      }
      if (especial === 'clau') { state.hoobaKey = get(idx.nota); especials++; continue; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { errors++; continue; }
      // "esborrar:<ambit>" elimina un moviment importat abans que ha quedat corregit.
      if (especial.startsWith('esborrar:')) {
        const f = firma({ data, ambit: normAmbit(especial.slice(9)), tipus: normTipus(get(idx.tipus)), categoria: get(idx.categoria).toLowerCase(), import: imp, nota: get(idx.nota) });
        const abans = state.moviments.length;
        state.moviments = state.moviments.filter(m => firma(m) !== f);
        existents.delete(f);
        if (state.moviments.length < abans) especials++;
        continue;
      }
      if (especial === 'subscripcio') {
        const nom = get(idx.nota) || get(idx.categoria);
        if (idx.cobrat >= 0 && /^baixa$/i.test(get(idx.cobrat))) {
          // Baixa: deixa de generar càrrecs nous; els ja generats es mantenen.
          const b = state.subscripcions.find(x => x.nom.toLowerCase() === nom.toLowerCase());
          if (b) { b.actiu = false; especials++; } else errors++;
          continue;
        }
        const ambitS = normAmbit(get(idx.tipus));
        const sub = {
          id: uid(), nom, import: Fmt.r2(imp), ambit: ambitS,
          categoria: get(idx.categoria).toLowerCase() || (ambitS === 'activitat' ? 'programari' : 'subscripcions'),
          ivaPct: ambitS === 'activitat' ? (get(idx.iva) !== '' ? Fmt.num(get(idx.iva)) : 21) : 0,
          dia: +data.slice(8, 10), inici: data.slice(0, 7),
        };
        const ex = state.subscripcions.find(x => x.nom.toLowerCase() === nom.toLowerCase());
        if (ex) Object.assign(ex, { ...sub, id: ex.id }); else state.subscripcions.push(sub);
        especials++;
        continue;
      }
      if (especial === 'hisenda') {
        const clau = `${Fmt.year(data)}-T${Fmt.quarter(data)}`;
        const prev = state.pagats[clau] && typeof state.pagats[clau] === 'object' ? state.pagats[clau] : { iva: null, irpf: null };
        const camp = get(idx.categoria) === '303' ? 'iva' : get(idx.categoria) === '130' ? 'irpf' : null;
        if (!camp) { errors++; continue; }
        state.pagats[clau] = { ...prev, [camp]: Fmt.r2(imp) };
        especials++;
        continue;
      }
      if (especial === 'patrimoni') {
        const nom = get(idx.categoria);
        let a = state.actius.find(x => x.nom.toLowerCase() === nom.toLowerCase());
        if (!a) { a = { id: uid(), nom, entitat: get(idx.nota), tipus: /inver/i.test(get(idx.tipus)) ? 'inversio' : 'compte', historic: [] }; state.actius.push(a); }
        if (idx.operatiu >= 0 && /^(si|sí|true|1)$/i.test(get(idx.operatiu))) state.actius.forEach(x => { x.operatiu = x === a; });
        if (idx.tae >= 0 && get(idx.tae) !== '') a.tae = Fmt.num(get(idx.tae));
        const aportat = idx.aportat >= 0 && get(idx.aportat) !== '' ? Fmt.num(get(idx.aportat)) : (a.historic.at(-1)?.aportat ?? imp);
        a.historic = a.historic.filter(h => h.data !== data);
        a.historic.push({ data, valor: Fmt.r2(imp), aportat: Fmt.r2(aportat) });
        a.historic.sort((x, y) => x.data.localeCompare(y.data));
        especials++;
        continue;
      }
      if (!(imp > 0)) { errors++; continue; }
      const ambit = normAmbit(get(idx.ambit)), tipus = normTipus(get(idx.tipus));
      const act = ambit === 'activitat';
      const m = {
        id: uid(), creat: Date.now(), data, ambit, tipus,
        categoria: get(idx.categoria).toLowerCase() || 'altres',
        import: Fmt.r2(imp), nota: get(idx.nota),
        ivaPct: act ? (get(idx.iva) !== '' ? Fmt.num(get(idx.iva)) : cfg.iva) : 0,
        retencioPct: act && tipus === 'ingres' ? (get(idx.ret) !== '' ? Fmt.num(get(idx.ret)) : cfg.retencioIRPF) : 0,
        deduible: !/^(no|false|0)$/i.test(get(idx.ded)),
        cobrat: !(act && tipus === 'ingres' && /^(no|false|0)$/i.test(get(idx.cobrat))),
      };
      if (existents.has(firma(m))) {
        // Ja hi era: només s'actualitza si ara consta com a cobrada (mai es desfà un cobrament)
        const ex = state.moviments.find(x => firma(x) === firma(m));
        if (ex && idx.cobrat >= 0 && ex.cobrat === false && m.cobrat) { ex.cobrat = true; ex.dataCobrament = Fmt.today(); especials++; }
        duplicats++; continue;
      }
      if (esborrats.has(firma(m))) continue; // l'has esborrat a l'app: no el tornem a afegir
      if (m.cobrat) m.dataCobrament = m.data;
      existents.add(firma(m));
      state.moviments.push(m);
      afegits++;
    }
    return { afegits, duplicats, errors, especials };
  }

  // Factures de Hooba. Es reconeixen pel número, que és a la nota: no es dupliquen mai.
  function importHooba(factures) {
    let afegits = 0, cobrades = 0;
    for (const f of factures) {
      if (!f.num || f.data < HOOBA_DES_DE || !(f.base > 0)) continue;
      const hiSon = state.moviments.filter(m => m.ambit === 'activitat' && m.tipus === 'ingres' && (m.nota || '').includes(f.num));
      if (hiSon.length) {
        // Mai es desfà un cobrament
        if (f.cobrada) for (const m of hiSon) if (m.cobrat === false) { m.cobrat = true; m.dataCobrament = Fmt.today(); cobrades++; }
        continue;
      }
      if (state.esborrats.some(x => x.includes(f.num))) continue;
      state.moviments.push({
        id: uid(), creat: Date.now(), data: f.data, ambit: 'activitat', tipus: 'ingres', categoria: 'serveis',
        import: Fmt.r2(f.base), nota: `${f.num} ${f.client}`,
        ivaPct: f.irpf ? state.config.iva : Math.round((f.total / f.base - 1) * 100),
        retencioPct: f.irpf ? state.config.retencioIRPF : 0,
        deduible: true, cobrat: f.cobrada, ...(f.cobrada ? { dataCobrament: f.data } : {}),
      });
      afegits++;
    }
    return { afegits, cobrades };
  }

  // Crea el càrrec de cada subscripció per a cada mes fins avui (sense duplicar).
  function generarSubscripcions(avui = Fmt.today()) {
    let n = 0;
    const esborrats = new Set(state.esborrats);
    for (const sub of state.subscripcions) {
      if (sub.actiu === false) continue;
      let [y, m] = sub.inici.split('-').map(Number);
      const [ya, ma] = avui.split('-').map(Number);
      while (y < ya || (y === ya && m <= ma)) {
        const mes = `${y}-${String(m).padStart(2, '0')}`;
        const dia = Math.min(sub.dia || 1, 28);
        const data = `${mes}-${String(dia).padStart(2, '0')}`;
        if (data <= avui && !state.moviments.some(x => x.subId === sub.id && x.mes === mes)) {
          const act = sub.ambit === 'activitat';
          const base = act ? Fmt.r2(sub.import / (1 + (sub.ivaPct || 0) / 100)) : sub.import;
          const mov = { id: uid(), creat: Date.now(), data, ambit: sub.ambit, tipus: 'despesa', categoria: sub.categoria,
            import: base, nota: `${sub.nom} · subscripció`, ivaPct: act ? sub.ivaPct || 0 : 0, retencioPct: 0, deduible: true, subId: sub.id, mes };
          if (!esborrats.has(firma(mov))) { state.moviments.push(mov); n++; }
        }
        if (++m > 12) { m = 1; y++; }
      }
    }
    return n;
  }

  function exportCSV() {
    const q = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const head = 'data,ambit,tipus,categoria,import_eur,nota,iva_pct,retencio_pct,deduible';
    const rows = [...state.moviments].sort((a, b) => a.data.localeCompare(b.data)).map(m => [
      m.data, m.ambit, m.tipus, m.categoria, Number(m.import).toFixed(2), m.nota || '',
      m.ambit === 'activitat' ? m.ivaPct : '', m.ambit === 'activitat' && m.tipus === 'ingres' ? m.retencioPct : '',
      m.ambit === 'activitat' && m.tipus === 'despesa' ? (m.deduible === false ? 'no' : 'si') : '',
    ].map(q).join(','));
    return [head, ...rows].join('\n') + '\n';
  }

  return {
    CATEGORIES, uid, importCSV, importHooba, exportCSV, firma, generarSubscripcions,
    get state() { return state; },
    connectat: () => Remot.connectat(),

    // Primer cop en aquest dispositiu: codi d'accés de GitHub + contrasenya.
    // Si al núvol encara no hi ha dades, se'n creen de noves amb aquesta contrasenya.
    async connectar(token, password) {
      Remot.token = token;
      const env = await Remot.llegir(VAULT);
      if (env) await obrirSobre(env, password);
      else {
        salt = Vault.randomSalt();
        key = await Vault.deriveKey(password, salt, Vault.ITER, true);
        state = defaults();
        await this.save();
      }
      await Remot.guardarToken(password);
    },

    async unlock(password) {
      await Remot.obrirToken(password);
      const env = await Remot.llegir(VAULT);
      if (!env) throw new Error('No hi ha dades al núvol.');
      await obrirSobre(env, password);
    },

    // Desa al núvol. Si un altre dispositiu ha desat abans, llança un error amb `conflicte`.
    async save() {
      const env = await sobre();
      await Remot.desar(VAULT, env, `Desat des de l’${dispositiu()}`);
      darrer = env;
    },

    // Porta els canvis desats des d'un altre dispositiu. Retorna true si n'hi havia.
    async refrescar() {
      const abans = Remot.sha(VAULT);
      const env = await Remot.llegir(VAULT);
      if (!env || Remot.sha(VAULT) === abans) return false;
      if (env.salt !== Vault.toB64(salt)) throw Object.assign(new Error('La contrasenya s’ha canviat en un altre dispositiu. Entra amb la nova.'), { bloquejar: true });
      // Es reemplaça el contingut del mateix objecte: les pantalles obertes hi tenen referències
      // i, si en creéssim un de nou, el que s'hi fes es perdria en desar.
      const nou = migrate(await Vault.decrypt(key, env));
      Object.keys(state).forEach(k => delete state[k]);
      Object.assign(state, nou);
      darrer = env;
      csvSha = null; // l'estat nou potser no té el CSV importat: es torna a comprovar
      return true;
    },

    // El CSV que omple Claude (xifrat amb la mateixa clau). Retorna el text només si ha canviat.
    async llegirCSV() {
      const env = await Remot.llegir(CSVF);
      if (!env || Remot.sha(CSVF) === csvSha) return null;
      if (env.salt !== Vault.toB64(salt)) return null; // xifrat amb una contrasenya antiga: Claude l'ha de tornar a pujar
      const { csv } = await Vault.decrypt(key, env);
      csvSha = Remot.sha(CSVF);
      return csv;
    },

    // Les factures que porta la tasca de GitHub, xifrades amb una clau a part.
    async llegirHooba() {
      if (!state.hoobaKey) return null;
      const env = await Remot.llegir(HOOBAF);
      if (!env) return null;
      try { return (await Vault.decrypt(await Vault.importKey(state.hoobaKey), env)).factures; }
      catch { return null; }
    },

    lock() { key = null; salt = null; state = null; darrer = null; csvSha = null; Remot.token = null; sess.del(); },

    // Reprèn la sessió de la pestanya si no ha caducat (recarregar la pàgina no demana contrasenya).
    async resume() {
      const sv = sess.get();
      if (!sv || !sv.tok || sv.exp < Date.now() || !Remot.connectat()) { sess.del(); return false; }
      try { await this.obrirAmbClau({ k: sv.k, salt: sv.salt, tok: sv.tok }); return true; }
      catch { sess.del(); return false; }
    },
    touch: minuts => guardarSessio(minuts),

    // Per a Face ID: la clau de les dades (no la contrasenya), la seva sal i el codi d'accés.
    material: async () => ({ k: await Vault.exportKey(key), salt: Vault.toB64(salt), tok: Remot.token }),

    async obrirAmbClau({ k, salt: s, tok }) {
      Remot.token = tok;
      try {
        const env = await Remot.llegir(VAULT);
        if (!env) throw new Error('No hi ha dades al núvol.');
        if (env.salt !== s) throw Object.assign(new Error('La contrasenya ha canviat. Entra amb la contrasenya i torna a activar Face ID a Ajustos.'), { caducat: true });
        const ck = await Vault.importKey(k);
        state = migrate(await Vault.decrypt(ck, env));
        key = ck; salt = Vault.fromB64(env.salt); darrer = env; csvSha = null;
      } catch (e) { Remot.token = null; throw e; }
    },

    async changePassword(actual, nova) {
      const k = await Vault.deriveKey(actual, salt, darrer.iter || Vault.ITER);
      try { await Vault.decrypt(k, darrer); } catch { throw new Error('La contrasenya actual no és correcta'); }
      const [sAnt, kAnt] = [salt, key];
      salt = Vault.randomSalt();
      key = await Vault.deriveKey(nova, salt, Vault.ITER, true);
      try { await this.save(); } catch (e) { salt = sAnt; key = kAnt; throw e; }
      await Remot.guardarToken(nova);
      Bio.desactivar(); // la clau desada amb Face ID ja no obre les dades noves
      csvSha = null;
    },

    backup: () => JSON.stringify(darrer),

    // Puja una còpia descarregada abans i la deixa com a dades actuals.
    async restore(text) {
      let env;
      try { env = JSON.parse(text); } catch { throw new Error('El fitxer no és una còpia vàlida'); }
      if (env.app !== 'avata-finances' || !env.ct || !env.salt) throw new Error('El fitxer no és una còpia vàlida');
      await Remot.llegir(VAULT); // agafa el sha actual per poder-lo substituir
      await Remot.desar(VAULT, env, 'Còpia restaurada');
      this.lock();
    },

    // Esborra el codi d'accés d'aquest dispositiu. Les dades continuen al núvol.
    wipe() { this.lock(); Remot.desconnectar(); Bio.desactivar(); },
  };
})();
