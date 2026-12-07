// Entrar amb Face ID / Touch ID. Es crea una clau d'accés (passkey) al Clauer del dispositiu.
// Si el dispositiu ho permet (extensió PRF), la mateixa clau d'accés genera el secret que xifra la clau
// de les dades: sense Face ID no es pot obrir. Si no ho permet, Face ID fa de porta i el secret queda al dispositiu.
const Bio = (() => {
  const KEY = 'avata-finances:faceid';
  const ls = {
    get() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } },
    set(v) { localStorage.setItem(KEY, JSON.stringify(v)); },
    del() { try { localStorage.removeItem(KEY); } catch { /* res */ } },
  };
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const clau = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

  async function demanar(id, prfSalt) {
    const cred = await navigator.credentials.get({ publicKey: {
      challenge: rnd(32), allowCredentials: [{ type: 'public-key', id }], userVerification: 'required', timeout: 60000,
      ...(prfSalt ? { extensions: { prf: { eval: { first: prfSalt } } } } : {}),
    } });
    return cred.getClientExtensionResults().prf?.results?.first || null;
  }

  return {
    disponible: () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext),
    activat: () => !!ls.get(),
    desactivar: () => ls.del(),

    // material = { k, salt, tok }: la clau de les dades, la seva sal i el codi d'accés de GitHub.
    async activar(material) {
      const prfSalt = rnd(32);
      const cred = await navigator.credentials.create({ publicKey: {
        challenge: rnd(32),
        rp: { name: 'Finances' },
        user: { id: rnd(16), name: 'ruben', displayName: 'Finances Ruben' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000,
        extensions: { prf: { eval: { first: prfSalt } } },
      } });
      const id = new Uint8Array(cred.rawId);
      const prf = cred.getClientExtensionResults().prf;
      let secret = prf?.results?.first || null;
      // Alguns dispositius només donen el secret en entrar: ho provem un cop ara (torna a demanar Face ID).
      if (!secret && prf?.enabled) secret = await demanar(id, prfSalt);
      const raw = secret ? null : rnd(32);
      const env = await Vault.encrypt(await clau(secret || raw), material);
      ls.set({ mode: secret ? 'prf' : 'porta', id: Vault.toB64(id), prfSalt: Vault.toB64(prfSalt), ...(raw ? { raw: Vault.toB64(raw) } : {}), ...env });
      return secret ? 'prf' : 'porta';
    },

    // Demana Face ID i retorna el material desat.
    async obrir() {
      const d = ls.get();
      if (!d) throw new Error('Face ID no està activat en aquest dispositiu.');
      const secret = await demanar(Vault.fromB64(d.id), d.mode === 'prf' ? Vault.fromB64(d.prfSalt) : null);
      const raw = d.mode === 'prf' ? secret : Vault.fromB64(d.raw);
      if (!raw) throw new Error('El dispositiu no ha retornat la clau de Face ID. Entra amb la contrasenya i torna a activar-lo.');
      try { return await Vault.decrypt(await clau(raw), d); }
      catch { throw new Error('No s’ha pogut obrir amb Face ID. Entra amb la contrasenya i torna a activar-lo.'); }
    },
  };
})();
