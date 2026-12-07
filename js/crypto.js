// Xifrat local: PBKDF2-SHA256 per derivar la clau i AES-GCM 256 per xifrar.
const Vault = (() => {
  const ITER = 310000;
  const te = new TextEncoder();
  const td = new TextDecoder();

  const toB64 = buf => {
    const b = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

  // `extractable` permet guardar la clau a la sessió de la pestanya (per no demanar la contrasenya en recarregar).
  async function deriveKey(password, salt, iterations = ITER, extractable = false) {
    const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      extractable,
      ['encrypt', 'decrypt']
    );
  }

  const exportKey = async key => toB64(await crypto.subtle.exportKey('raw', key));
  const importKey = b64 => crypto.subtle.importKey('raw', fromB64(b64), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);

  async function encrypt(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(obj)));
    return { iv: toB64(iv), ct: toB64(ct) };
  }

  async function decrypt(key, env) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) }, key, fromB64(env.ct));
    return JSON.parse(td.decode(pt));
  }

  return {
    ITER, toB64, fromB64, deriveKey, encrypt, decrypt, exportKey, importKey,
    randomSalt: () => crypto.getRandomValues(new Uint8Array(16)),
    available: () => !!(globalThis.crypto && globalThis.crypto.subtle),
  };
})();

if (typeof module !== 'undefined') module.exports = Vault;
