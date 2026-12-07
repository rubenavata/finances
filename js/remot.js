// Dades al núvol: fitxers xifrats al repositori privat de GitHub, perquè el PC i el mòbil vegin el mateix.
//   vault.json → totes les dades, xifrades amb la contrasenya
//   csv.json   → el CSV que omple Claude, xifrat amb la mateixa clau
// El codi d'accés de GitHub es desa a cada dispositiu, xifrat amb la contrasenya.
const Remot = (() => {
  const REPO = 'rubenavata/finances-dades';
  const TKEY = 'avata-finances:github';
  const te = new TextEncoder(), td = new TextDecoder();
  let token = null;
  const sha = {};

  const b64 = s => Vault.toB64(te.encode(s));
  const deB64 = s => td.decode(Vault.fromB64(s.replace(/\s/g, '')));

  async function api(fitxer, opts = {}) {
    let r;
    try {
      r = await fetch(`https://api.github.com/repos/${REPO}/contents/${fitxer}`, {
        cache: 'no-store', ...opts,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      });
    } catch { throw new Error('No hi ha connexió a internet.'); }
    if (r.status === 401) throw new Error('El codi d’accés de GitHub no és vàlid o ha caducat. Torna a connectar aquest dispositiu.');
    return r;
  }

  async function llegir(fitxer) {
    const r = await api(fitxer);
    if (r.status === 404) { delete sha[fitxer]; return null; }
    if (r.status === 403) throw new Error('El codi d’accés de GitHub no té permís per llegir les dades.');
    if (!r.ok) throw new Error(`GitHub ha respost ${r.status}.`);
    const j = await r.json();
    sha[fitxer] = j.sha;
    return JSON.parse(deB64(j.content));
  }

  async function desar(fitxer, obj, missatge) {
    const r = await api(fitxer, {
      method: 'PUT',
      body: JSON.stringify({ message: missatge, content: b64(JSON.stringify(obj)), ...(sha[fitxer] ? { sha: sha[fitxer] } : {}) }),
    });
    // 409/422: algú (l'altre dispositiu) ha desat abans. No es trepitja.
    if (r.status === 409 || r.status === 422) throw Object.assign(new Error('Hi ha canvis d’un altre dispositiu.'), { conflicte: true });
    if (r.status === 403) throw new Error('El codi d’accés de GitHub no té permís per desar. Ha de tenir «Contents: Read and write».');
    if (!r.ok) throw new Error(`GitHub ha respost ${r.status}.`);
    sha[fitxer] = (await r.json()).content.sha;
  }

  // ---------- Codi d'accés desat al dispositiu ----------
  const ls = {
    get() { try { return JSON.parse(localStorage.getItem(TKEY)); } catch { return null; } },
    set(v) { localStorage.setItem(TKEY, JSON.stringify(v)); },
    del() { try { localStorage.removeItem(TKEY); } catch { /* res */ } },
  };

  async function guardarToken(password) {
    const salt = Vault.randomSalt();
    const k = await Vault.deriveKey(password, salt);
    ls.set({ salt: Vault.toB64(salt), ...(await Vault.encrypt(k, { token })) });
  }

  async function obrirToken(password) {
    const env = ls.get();
    if (!env) throw new Error('Aquest dispositiu no està connectat.');
    const k = await Vault.deriveKey(password, Vault.fromB64(env.salt));
    try { token = (await Vault.decrypt(k, env)).token; }
    catch { throw new Error('Contrasenya incorrecta. Si l’has canviada en un altre dispositiu, torna a connectar aquest.'); }
  }

  return {
    llegir, desar, guardarToken, obrirToken,
    connectat: () => !!ls.get(),
    desconnectar() { ls.del(); token = null; },
    get token() { return token; },
    set token(t) { token = t ? String(t).trim() : null; },
    sha: fitxer => sha[fitxer],
  };
})();

if (typeof module !== 'undefined') module.exports = Remot;
