/* ECDH P-256 + HKDF-SHA256 + AES-256-GCM. Private keys never go to the API unwrapped. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object") module.exports = api;
  else root.MLGVaultCrypto = api;
})(globalThis, () => {
  const enc = new TextEncoder(),
    dec = new TextDecoder(),
    subtle = crypto.subtle;
  const b64 = (b) => {
    const value = new Uint8Array(b);
    let text = "";
    for (let i = 0; i < value.length; i += 16384)
      text += String.fromCharCode(...value.subarray(i, i + 16384));
    return btoa(text);
  };
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  const context = (id) => enc.encode("MLG/v2/vault/" + id);
  async function recoveryProof(secret) {
    return b64(
      await subtle.digest("SHA-256", enc.encode("MLG/recovery/auth/" + secret)),
    );
  }
  async function recoveryKey(secret) {
    return subtle.importKey("raw", bytes(secret), { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
  }
  async function wrap(privateKey, secret, id) {
    const iv = random(12),
      key = await recoveryKey(secret);
    const raw = await subtle.exportKey("pkcs8", privateKey);
    return {
      iv: b64(iv),
      ciphertext: b64(
        await subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: context(id) },
          key,
          raw,
        ),
      ),
    };
  }
  async function unwrap(wrapped, secret, id) {
    const raw = await subtle.decrypt(
      { name: "AES-GCM", iv: bytes(wrapped.iv), additionalData: context(id) },
      await recoveryKey(secret),
      bytes(wrapped.ciphertext),
    );
    return subtle.importKey(
      "pkcs8",
      raw,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
  }
  async function create(id) {
    const pair = await subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    const recovery = b64(random(32));
    return {
      privateKey: pair.privateKey,
      publicKey: await subtle.exportKey("jwk", pair.publicKey),
      recovery,
      recoveryProof: await recoveryProof(recovery),
      wrapped: await wrap(pair.privateKey, recovery, id),
    };
  }
  async function derive(privateKey, publicKey, salt, id) {
    const shared = await subtle.deriveBits(
      { name: "ECDH", public: publicKey },
      privateKey,
      256,
    );
    const material = await subtle.importKey("raw", shared, "HKDF", false, [
      "deriveKey",
    ]);
    return subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt, info: context(id) },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  async function encrypt(publicJwk, value, id) {
    const ephemeral = await subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    const target = await subtle.importKey(
        "jwk",
        publicJwk,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        [],
      ),
      salt = random(32),
      iv = random(12);
    const key = await derive(ephemeral.privateKey, target, salt, id);
    return {
      v: 1,
      ephemeral: await subtle.exportKey("jwk", ephemeral.publicKey),
      salt: b64(salt),
      iv: b64(iv),
      ciphertext: b64(
        await subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: context(id) },
          key,
          enc.encode(JSON.stringify(value)),
        ),
      ),
    };
  }
  async function decrypt(privateKey, envelope, id) {
    if (envelope.v !== 1) throw Error("Formato de criptografia desconhecido.");
    const pub = await subtle.importKey(
      "jwk",
      envelope.ephemeral,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const key = await derive(privateKey, pub, bytes(envelope.salt), id);
    return JSON.parse(
      dec.decode(
        await subtle.decrypt(
          {
            name: "AES-GCM",
            iv: bytes(envelope.iv),
            additionalData: context(id),
          },
          key,
          bytes(envelope.ciphertext),
        ),
      ),
    );
  }
  async function exportPrivate(key) {
    return b64(await subtle.exportKey("pkcs8", key));
  }
  async function importPrivate(raw) {
    return subtle.importKey(
      "pkcs8",
      bytes(raw),
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
  }
  return {
    create,
    wrap,
    unwrap,
    recoveryProof,
    encrypt,
    decrypt,
    exportPrivate,
    importPrivate,
  };
});
