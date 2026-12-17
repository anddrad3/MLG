/* ECDH P-256 + HKDF-SHA256 + AES-256-GCM. The account server protects keys for authenticated cross-device access. */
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
  async function generatePair() {
    const pair = await subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    );
    return {
      privateKey: pair.privateKey,
      publicKey: await subtle.exportKey("jwk", pair.publicKey),
    };
  }
  async function create(id) {
    const pair = await generatePair();
    const recovery = b64(random(32));
    return {
      ...pair,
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
  // Portable backup is independent of the account key and cannot log in.
  const backupFormat = "MLG-DATA-1";
  async function fileKey(password, salt) {
    const material = await subtle.importKey(
      "raw",
      enc.encode(password),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  async function sealBackup(data, password) {
    if (
      typeof password !== "string" ||
      password.length < 10 ||
      password.length > 128
    )
      throw Error("Escolha de 10 a 128 caracteres para proteger o arquivo.");
    const salt = random(16),
      iv = random(12);
    const ciphertext = await subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(backupFormat) },
      await fileKey(password, salt),
      enc.encode(JSON.stringify(data)),
    );
    return {
      format: backupFormat,
      salt: b64(salt),
      iv: b64(iv),
      ciphertext: b64(ciphertext),
    };
  }
  async function openBackup(packet, password) {
    if (
      packet?.format !== backupFormat ||
      packet.salt?.length !== 24 ||
      packet.iv?.length !== 16 ||
      typeof packet.ciphertext !== "string" ||
      packet.ciphertext.length > 7e6
    )
      throw Error("Escolha um backup cifrado do MLG.");
    try {
      const data = await subtle.decrypt(
        {
          name: "AES-GCM",
          iv: bytes(packet.iv),
          additionalData: enc.encode(backupFormat),
        },
        await fileKey(password, bytes(packet.salt)),
        bytes(packet.ciphertext),
      );
      return JSON.parse(dec.decode(data));
    } catch {
      throw Error("Senha do arquivo incorreta ou backup danificado.");
    }
  }
  return {
    sealBackup,
    openBackup,
    create,
    generatePair,
    wrap,
    unwrap,
    recoveryProof,
    encrypt,
    decrypt,
    exportPrivate,
    importPrivate,
  };
});
