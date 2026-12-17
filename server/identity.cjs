"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const QR = require("qrcode"),
  C = require("./identity-crypto.cjs"),
  Policy = require("../assets/js/credentials.js");
const { openStore } = require("./identity-store.cjs");
const fail = (status, message) => {
  throw Object.assign(Error(message), { status });
};
const asText = (value, max = 200) =>
  typeof value === "string" && value.length <= max
    ? value
    : fail(400, "Campo inválido.");
const emailOf = (value) => {
  const email = asText(value, 254).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail(400, "Informe um e-mail válido.");
  return email;
};
function publicKey(value) {
  if (
    !value ||
    value.kty !== "EC" ||
    value.crv !== "P-256" ||
    typeof value.x !== "string" ||
    typeof value.y !== "string" ||
    value.d ||
    value.x.length !== 43 ||
    value.y.length !== 43
  )
    fail(400, "Chave pública inválida.");
  try {
    crypto.createPublicKey({
      key: { kty: "EC", crv: "P-256", x: value.x, y: value.y },
      format: "jwk",
    });
  } catch {
    fail(400, "Chave pública inválida.");
  }
  return { kty: "EC", crv: "P-256", x: value.x, y: value.y };
}
function wrappedKey(value) {
  if (
    !value ||
    typeof value.iv !== "string" ||
    typeof value.ciphertext !== "string" ||
    value.iv.length !== 16 ||
    value.ciphertext.length > 4096 ||
    !value.ciphertext.length
  )
    fail(400, "Chave de recuperação inválida.");
  return { iv: value.iv, ciphertext: value.ciphertext };
}
function envelope(value) {
  if (
    !value ||
    value.v !== 1 ||
    typeof value.ciphertext !== "string" ||
    !value.ciphertext.length ||
    value.ciphertext.length > 7e6 ||
    typeof value.salt !== "string" ||
    value.salt.length !== 44 ||
    typeof value.iv !== "string" ||
    value.iv.length !== 16
  )
    fail(400, "Envelope criptografado inválido.");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value.ciphertext))
    fail(400, "Conteúdo inválido.");
  return {
    v: 1,
    ephemeral: publicKey(value.ephemeral),
    salt: value.salt,
    iv: value.iv,
    ciphertext: value.ciphertext,
  };
}
function createIdentity(env, helpers) {
  const store = openStore(env.MLG_DATA_DIR || path.join(__dirname, "../data"));
  const { db, key } = store;
  const { body, json } = helpers,
    origin = env.PUBLIC_ORIGIN || `http://127.0.0.1:${env.PORT || 3000}`,
    secure = origin.startsWith("https://");
  let activeHashes = 0,
    activeRequests = 0,
    activeVaults = 0;
  async function hashing(fn) {
    if (activeHashes >= 2) fail(429, "Aguarde um instante e tente novamente.");
    activeHashes++;
    try {
      return await fn();
    } finally {
      activeHashes--;
    }
  }
  const cookieToken = (req) =>
    (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("mlg_account="))
      ?.slice(12) || "";
  function session(req) {
    const raw = cookieToken(req);
    if (!raw) return null;
    return (
      db
        .prepare(
          "SELECT users.*,sessions.token_hash,sessions.mfa_at,sessions.created_at AS login_at FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires>? AND users.disabled=0",
        )
        .get(C.digest(raw), Date.now()) || null
    );
  }
  function requireUser(req) {
    const user = session(req);
    if (!user) fail(401, "Entre na sua conta MLG.");
    return user;
  }
  function admin(req) {
    const user = requireUser(req);
    if (
      user.role !== "admin" ||
      !user.totp_secret ||
      user.mfa_at < Date.now() - 30 * 60000
    )
      fail(403, "A administração exige senha e Authenticator recente.");
    return user;
  }
  const view = (user) => ({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    mfa: !!user.totp_secret,
    recovery: recoveryService.status(user),
    publicKey: JSON.parse(user.public_key),
    wrappedKey: JSON.parse(user.wrapped_key),
  });
  function setSession(res, user, mfaAt = 0) {
    store.clean();
    db.prepare(
      "DELETE FROM sessions WHERE user_id=? AND token_hash NOT IN (SELECT token_hash FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 9)",
    ).run(user.id, user.id);
    const raw = C.token();
    db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?)").run(
      C.digest(raw),
      user.id,
      Date.now() + 8 * 3600000,
      mfaAt,
      Date.now(),
    );
    res.setHeader(
      "Set-Cookie",
      `mlg_account=${raw}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=28800${secure ? "; Secure" : ""}`,
    );
    return view(user);
  }
  function verifyTotp(user, code, secret = null) {
    if (!store.rate("totp:" + user.id, 8, 300000))
      fail(429, "Aguarde cinco minutos antes de tentar outro código.");
    const step = C.checkTotp(
      secret || C.unseal(key, user.totp_secret, user.id),
      code,
      user.totp_step,
    );
    if (step < 0) fail(401, "Código inválido, expirado ou já utilizado.");
    const changed = db
      .prepare("UPDATE users SET totp_step=? WHERE id=? AND totp_step<?")
      .run(step, user.id, step);
    if (!changed.changes) fail(401, "Código já utilizado.");
    return Date.now();
  }
  function challenge(user, kind, payload = {}, ttl = 300000) {
    store.clean();
    if (db.prepare("SELECT count(*) AS n FROM challenges").get().n >= 1000)
      fail(429, "Muitas solicitações. Aguarde.");
    const token = C.token();
    db.prepare(
      "INSERT INTO challenges(token_hash,user_id,kind,payload,expires) VALUES(?,?,?,?,?)",
    ).run(
      C.digest(token),
      user?.id || null,
      kind,
      JSON.stringify(payload),
      Date.now() + ttl,
    );
    return token;
  }
  function getChallenge(token, kind) {
    const row = db
      .prepare(
        "SELECT * FROM challenges WHERE token_hash=? AND kind=? AND expires>? AND attempts<5",
      )
      .get(C.digest(asText(token, 200)), kind, Date.now());
    if (!row) fail(401, "Solicitação expirada. Comece novamente.");
    return row;
  }
  const consume = (row) =>
    db.prepare("DELETE FROM challenges WHERE token_hash=?").run(row.token_hash);
  const recoveryService = require("./recovery.cjs").createRecovery(env, store, {
    body,
    json,
    requireUser,
    admin,
    hashing,
    verifyTotp,
    challenge,
    getChallenge,
    consume,
    mailSend: helpers.mailSend,
  });
  async function handle(req, res, url) {
    if (
      !/^\/api\/(auth|vault|admin|store|qr|builder|integrations)(?:\/|$)/.test(
        url.pathname,
      )
    )
      return false;
    const heavy = req.method === "POST" && url.pathname === "/api/vault";
    if (activeRequests >= 12 || (heavy && activeVaults >= 2)) {
      json(res, 429, { error: "Servidor ocupado. Aguarde um instante." });
      return true;
    }
    activeRequests++;
    if (heavy) activeVaults++;
    try {
      const ip = req.socket.remoteAddress || "local";
      if (!store.rate("http:" + ip, 180, 60000))
        fail(429, "Muitos pedidos. Aguarde um minuto.");
      if (!["GET", "POST"].includes(req.method))
        fail(405, "Método não permitido.");
      if (
        req.method === "POST" &&
        (req.headers.origin !== origin ||
          req.headers["sec-fetch-site"] === "cross-site")
      )
        fail(403, "Origem não permitida.");
      const route = url.pathname,
        post = req.method === "POST";
      let payload;
      const input = async (max = 20000) => (payload ||= await body(req, max));
      if (await recoveryService.handle(req, res, url, ip)) return true;
      if (route === "/api/auth/session" && !post) {
        const user = session(req);
        json(res, 200, { user: user ? view(user) : null });
        return true;
      }
      if (route === "/api/auth/register" && post) {
        if (!store.rate("register:" + ip, 3, 3600000))
          fail(429, "Limite de cadastros atingido. Tente mais tarde.");
        const p = await input(),
          email = emailOf(p.email),
          name = asText(p.name, 60).trim();
        const owner = db
          .prepare("SELECT value FROM settings WHERE key='owner-email'")
          .get()?.value;
        let ownerClaim = false;
        if (owner && email === owner) {
          const claim = db
            .prepare("SELECT value FROM settings WHERE key='owner-claim'")
            .get()?.value;
          let valid;
          try {
            valid = JSON.parse(claim || "null");
          } catch {}
          if (
            !valid ||
            valid.expires < Date.now() ||
            !C.same(valid.hash, C.digest(asText(p.adminClaim || "", 200)))
          )
            fail(
              403,
              "Este endereço está reservado ao administrador. Use o link privado de configuração.",
            );
          ownerClaim = true;
        }
        if (name.length < 2) fail(400, "Informe seu nome.");
        if (!Policy.inspect(asText(p.password, 128)).valid)
          fail(400, Policy.inspect(p.password).message);
        if (
          db.prepare("SELECT count(*) AS n FROM users").get().n >=
          Math.min(50, Number(env.MLG_MAX_ACCOUNTS) || 50)
        )
          fail(503, "A capacidade gratuita de contas foi atingida.");
        if (db.prepare("SELECT id FROM users WHERE email=?").get(email))
          fail(
            409,
            "Não foi possível cadastrar. Tente entrar ou recuperar o acesso.",
          );
        const id = asText(p.id, 64);
        if (!/^[0-9a-f-]{36}$/.test(id)) fail(400, "Identificador inválido.");
        const pub = JSON.stringify(publicKey(p.publicKey)),
          wrapped = JSON.stringify(wrappedKey(p.wrappedKey)),
          recovery = asText(p.recoveryProof, 100);
        if (!/^[A-Za-z0-9+/]{43}=$/.test(recovery))
          fail(400, "Gere seu kit de recuperação.");
        let assistedKey = null;
        if (p.assistedKey) {
          if (p.assistedConsent !== true)
            fail(400, "Confirme a recuperação assistida.");
          assistedKey = p.assistedKey;
        }
        const hash = await hashing(() => C.passwordHash(p.password));
        store.transaction(() => {
          if (
            db.prepare("SELECT count(*) AS n FROM users").get().n >=
            Math.min(50, Number(env.MLG_MAX_ACCOUNTS) || 50)
          )
            fail(503, "Capacidade gratuita atingida.");
          if (
            db
              .prepare("SELECT id FROM users WHERE email=? OR id=?")
              .get(email, id)
          )
            fail(409, "Conta já cadastrada. Entre ou recupere o acesso.");
          db.prepare(
            "INSERT INTO users(id,email,name,password_hash,public_key,wrapped_key,recovery_hash,created_at) VALUES(?,?,?,?,?,?,?,?)",
          ).run(
            id,
            email,
            name,
            hash,
            pub,
            wrapped,
            C.digest(recovery),
            Date.now(),
          );
          if (assistedKey)
            recoveryService.enroll(
              db.prepare("SELECT * FROM users WHERE id=?").get(id),
              assistedKey,
            );
        });
        if (ownerClaim) {
          db.prepare("UPDATE users SET role='admin' WHERE id=?").run(id);
          db.prepare("DELETE FROM settings WHERE key='owner-claim'").run();
        }
        const user = db.prepare("SELECT * FROM users WHERE id=?").get(id);
        store.event(id, "account.created");
        json(res, 201, { user: setSession(res, user) });
        return true;
      }
      if (route === "/api/auth/login" && post) {
        const p = await input(),
          email = emailOf(p.email);
        if (
          !store.rate("login:" + C.digest(email), 6, 300000) ||
          !store.rate("login-ip:" + ip, 30, 300000)
        )
          fail(429, "Aguarde cinco minutos antes de tentar novamente.");
        const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
        const ok = await hashing(() =>
          C.verifyPassword(
            asText(p.password, 128),
            user?.password_hash ||
              "00000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000",
          ),
        );
        if (!ok || !user || user.disabled)
          fail(401, "E-mail ou senha incorretos.");
        if (user.totp_secret) {
          json(res, 200, {
            mfaRequired: true,
            challenge: challenge(user, "mfa"),
          });
          return true;
        }
        json(res, 200, { user: setSession(res, user) });
        return true;
      }
      if (route === "/api/auth/mfa/login" && post) {
        const p = await input(),
          row = getChallenge(p.challenge, "mfa");
        db.prepare(
          "UPDATE challenges SET attempts=attempts+1 WHERE token_hash=?",
        ).run(row.token_hash);
        const user = db
          .prepare("SELECT * FROM users WHERE id=? AND disabled=0")
          .get(row.user_id);
        if (!user) fail(401, "Acesso indisponível.");
        const at = verifyTotp(user, p.code);
        consume(row);
        store.event(user.id, "login.mfa");
        json(res, 200, { user: setSession(res, user, at) });
        return true;
      }
      if (route === "/api/auth/logout" && post) {
        db.prepare("DELETE FROM sessions WHERE token_hash=?").run(
          C.digest(cookieToken(req)),
        );
        res.setHeader(
          "Set-Cookie",
          `mlg_account=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0${secure ? "; Secure" : ""}`,
        );
        json(res, 200, { ok: true });
        return true;
      }
      if (route === "/api/auth/delete" && post) {
        const user = requireUser(req),
          p = await input();
        if (p.confirm !== "EXCLUIR CONTA") fail(400, "Confirme a exclusão.");
        if (!store.rate("sensitive:" + user.id, 6, 300000))
          fail(429, "Aguarde antes de tentar novamente.");
        if (
          !(await hashing(() =>
            C.verifyPassword(asText(p.password, 128), user.password_hash),
          ))
        )
          fail(401, "Senha incorreta.");
        if (user.totp_secret) verifyTotp(user, p.code);
        if (user.role === "admin")
          fail(
            403,
            "O administrador principal precisa transferir a administração pelo servidor antes de excluir sua conta.",
          );
        db.prepare("DELETE FROM users WHERE id=?").run(user.id);
        store.event(user.id, "account.deleted");
        res.setHeader(
          "Set-Cookie",
          `mlg_account=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0${secure ? "; Secure" : ""}`,
        );
        json(res, 200, { ok: true });
        return true;
      }
      if (route === "/api/auth/recover" && post) {
        const p = await input(),
          email = emailOf(p.email);
        if (!store.rate("recover:" + C.digest(email), 5, 3600000))
          fail(429, "Aguarde antes de tentar novamente.");
        const user = db
          .prepare("SELECT * FROM users WHERE email=? AND disabled=0")
          .get(email);
        if (
          !user ||
          !C.same(C.digest(asText(p.recoveryProof, 100)), user.recovery_hash)
        )
          fail(401, "Kit de recuperação inválido.");
        const password = asText(p.password, 128);
        if (!Policy.inspect(password).valid)
          fail(
            400,
            "Use uma senha média ou forte, com pelo menos 8 caracteres.",
          );
        const hash = await hashing(() => C.passwordHash(password));
        store.transaction(() => {
          db.prepare(
            "UPDATE users SET password_hash=?,totp_secret=NULL,totp_pending=NULL,totp_step=-1,version=version+1 WHERE id=?",
          ).run(hash, user.id);
          db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
          db.prepare("DELETE FROM challenges WHERE user_id=?").run(user.id);
        });
        store.event(user.id, "account.recovered");
        json(res, 200, {
          user: setSession(
            res,
            db.prepare("SELECT * FROM users WHERE id=?").get(user.id),
          ),
        });
        return true;
      }
      if (route === "/api/auth/mfa/setup" && post) {
        const user = requireUser(req),
          p = await input();
        if (!store.rate("sensitive:" + user.id, 6, 300000))
          fail(429, "Aguarde antes de tentar novamente.");
        if (
          !(await hashing(() =>
            C.verifyPassword(asText(p.password, 128), user.password_hash),
          ))
        )
          fail(401, "Senha incorreta.");
        if (user.totp_secret) verifyTotp(user, p.code);
        const secret = C.base32(crypto.randomBytes(20));
        db.prepare("UPDATE users SET totp_pending=? WHERE id=?").run(
          C.seal(key, secret, user.id),
          user.id,
        );
        const uri = `otpauth://totp/MLG:${encodeURIComponent(user.email)}?secret=${secret}&issuer=MLG&algorithm=SHA1&digits=6&period=30`;
        json(res, 200, {
          secret,
          qr: await QR.toDataURL(uri, {
            width: 256,
            margin: 4,
            errorCorrectionLevel: "M",
          }),
        });
        return true;
      }
      if (route === "/api/auth/mfa/confirm" && post) {
        const user = requireUser(req),
          p = await input();
        if (!user.totp_pending)
          fail(409, "Configure o Authenticator primeiro.");
        const secret = C.unseal(key, user.totp_pending, user.id);
        const at = verifyTotp(user, p.code, secret);
        db.prepare(
          "UPDATE users SET totp_secret=totp_pending,totp_pending=NULL WHERE id=?",
        ).run(user.id);
        db.prepare("UPDATE sessions SET mfa_at=? WHERE token_hash=?").run(
          at,
          user.token_hash,
        );
        store.event(user.id, "mfa.enabled");
        json(res, 200, { ok: true });
        return true;
      }
      if (route === "/api/auth/password" && post) {
        const user = requireUser(req),
          p = await input();
        if (!store.rate("sensitive:" + user.id, 6, 300000))
          fail(429, "Aguarde antes de tentar novamente.");
        if (
          !(await hashing(() =>
            C.verifyPassword(
              asText(p.currentPassword, 128),
              user.password_hash,
            ),
          ))
        )
          fail(401, "Senha incorreta.");
        if (user.totp_secret) verifyTotp(user, p.code);
        const password = asText(p.password, 128);
        if (!Policy.inspect(password).valid)
          fail(
            400,
            "Use uma senha média ou forte, com pelo menos 8 caracteres.",
          );
        const hash = await hashing(() => C.passwordHash(password));
        store.transaction(() => {
          db.prepare(
            "UPDATE users SET password_hash=?,version=version+1 WHERE id=?",
          ).run(hash, user.id);
          db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
          db.prepare("DELETE FROM challenges WHERE user_id=?").run(user.id);
        });
        json(res, 200, {
          user: setSession(
            res,
            db.prepare("SELECT * FROM users WHERE id=?").get(user.id),
            user.totp_secret ? Date.now() : 0,
          ),
        });
        return true;
      }
      if (route === "/api/vault") {
        const user = requireUser(req);
        if (!post) {
          const row = db
            .prepare("SELECT content,revision FROM vaults WHERE user_id=?")
            .get(user.id);
          json(res, 200, {
            envelope: row ? JSON.parse(row.content) : null,
            revision: row?.revision || 0,
          });
          return true;
        }
        const p = await input(7.1e6),
          content = JSON.stringify(envelope(p.envelope));
        if (Buffer.byteLength(content) > 5 * 1024 * 1024)
          fail(
            413,
            "Seu espaço criptografado permite até 5 MB. Exporte um backup e reduza imagens.",
          );
        if (!Number.isSafeInteger(p.revision) || p.revision < 0)
          fail(400, "Revisão inválida.");
        const revision = store.transaction(() => {
          const row = db
            .prepare("SELECT revision FROM vaults WHERE user_id=?")
            .get(user.id);
          if ((row?.revision || 0) !== p.revision)
            fail(
              409,
              "Há alterações em outro dispositivo. Recarregue antes de salvar.",
            );
          const next = p.revision + 1;
          db.prepare(
            "INSERT INTO vaults VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET content=excluded.content,revision=excluded.revision,updated_at=excluded.updated_at",
          ).run(user.id, content, next, Date.now());
          return next;
        });
        json(res, 200, { revision });
        return true;
      }
      if (route === "/api/qr/start" && post) {
        if (!store.rate("qr:" + ip, 10, 300000))
          fail(429, "Aguarde antes de gerar outro QR.");
        const p = await input(),
          pub = publicKey(p.publicKey),
          code = String(crypto.randomInt(100000, 1000000));
        const poll = challenge(null, "qr", { pub, code }, 120000),
          approval = challenge(
            null,
            "qr-approval",
            { pollHash: C.digest(poll) },
            120000,
          );
        const link =
          origin + "/#approve-device=" + encodeURIComponent(approval);
        json(res, 200, {
          poll,
          code,
          expiresIn: 120,
          qr: await QR.toDataURL(link, { width: 240, margin: 1 }),
        });
        return true;
      }
      if (route === "/api/qr/info" && post) {
        requireUser(req);
        const p = await input(),
          approval = getChallenge(p.token, "qr-approval"),
          row = db
            .prepare(
              "SELECT * FROM challenges WHERE token_hash=? AND expires>?",
            )
            .get(JSON.parse(approval.payload).pollHash, Date.now());
        if (!row) fail(401, "QR expirado.");
        const data = JSON.parse(row.payload);
        json(res, 200, { publicKey: data.pub, code: data.code });
        return true;
      }
      if (route === "/api/qr/approve" && post) {
        const user = requireUser(req),
          p = await input(),
          approval = getChallenge(p.token, "qr-approval"),
          row = db
            .prepare(
              "SELECT * FROM challenges WHERE token_hash=? AND expires>?",
            )
            .get(JSON.parse(approval.payload).pollHash, Date.now());
        if (!row) fail(401, "QR expirado.");
        const data = JSON.parse(row.payload);
        if (row.user_id || data.approved) fail(409, "QR já utilizado.");
        if (p.confirmCode !== data.code)
          fail(400, "Confira o código exibido no outro aparelho.");
        if (user.totp_secret) verifyTotp(user, p.code);
        if (user.role === "admin" && !user.totp_secret)
          fail(403, "Ative o Authenticator.");
        const packet = envelope(p.envelope);
        data.approved = packet;
        data.accountVersion = user.version;
        data.mfa = !!user.totp_secret;
        store.transaction(() => {
          consume(approval);
          db.prepare(
            "UPDATE challenges SET user_id=?,payload=? WHERE token_hash=?",
          ).run(user.id, JSON.stringify(data), row.token_hash);
        });
        store.event(user.id, "device.approved");
        json(res, 200, { ok: true });
        return true;
      }
      if (route === "/api/qr/poll" && post) {
        const p = await input(),
          row = getChallenge(p.token, "qr"),
          data = JSON.parse(row.payload);
        if (!data.approved) {
          json(res, 200, { pending: true });
          return true;
        }
        const user = db
          .prepare("SELECT * FROM users WHERE id=? AND disabled=0")
          .get(row.user_id);
        if (!user || user.version !== data.accountVersion)
          fail(401, "Acesso revogado.");
        consume(row);
        json(res, 200, {
          user: setSession(res, user, data.mfa ? Date.now() : 0),
          envelope: data.approved,
        });
        return true;
      }
      if (route === "/api/store" && !post) {
        json(res, 200, {
          apps: db
            .prepare(
              "SELECT id,name,description,version,created_at FROM apps WHERE status='public' ORDER BY created_at DESC LIMIT 200",
            )
            .all(),
        });
        return true;
      }
      if (route === "/api/integrations/request" && post) {
        const user = requireUser(req),
          p = await input(80000);
        if (!store.rate("integration:" + user.id, 20, 60000))
          fail(429, "Limite de integrações atingido.");
        if (
          p.consent !== true ||
          !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(p.method)
        )
          fail(400, "Confirme a solicitação e o método.");
        const raw = asText(p.url, 2000),
          authorization = p.authorization ? asText(p.authorization, 1000) : "";
        if (/[\r\n]/.test(authorization)) fail(400, "Credencial inválida.");
        try {
          const result = await require("./outbound.cjs").requestJSON(raw, {
            method: p.method,
            body: p.method === "GET" ? undefined : p.body,
            authorization,
          });
          json(res, 200, { result });
        } catch {
          fail(
            502,
            "Não foi possível consultar essa API. Verifique se é HTTPS pública, retorna JSON e não redireciona.",
          );
        }
        return true;
      }
      if (route === "/api/builder/check" && post) {
        const user = requireUser(req);
        if (!store.rate("builder-check:" + user.id, 6, 600000))
          fail(
            429,
            "Aguarde alguns minutos antes de consultar o modelo novamente.",
          );
        const result = await require("./builder.cjs").checkOpenAI(
          await input(2048),
          helpers.upstreamFetch,
        );
        json(res, 200, result);
        return true;
      }
      if (route === "/api/builder" && post) {
        const user = requireUser(req),
          p = await input(10000);
        if (
          !store.rate(
            "builder-day:" +
              user.id +
              ":" +
              new Date().toISOString().slice(0, 10),
            5,
            86400000,
          ) ||
          !store.rate(
            "builder-month:" +
              user.id +
              ":" +
              new Date().toISOString().slice(0, 7),
            20,
            32 * 86400000,
          )
        )
          fail(429, "Limite de criação: 5 pedidos/dia e 20/mês por conta.");
        const builder = require("./builder.cjs");
        const result = await (
          p.mode === "search" ? builder.search : builder.build
        )(p, helpers.upstreamFetch);
        store.event(user.id, "app.generated");
        json(res, 200, result);
        return true;
      }
      if (route === "/api/store/publish" && post) {
        const user = requireUser(req),
          p = await input(250000);
        if (p.consent !== true)
          fail(400, "Confirme que deseja tornar o código público.");
        if (!store.rate("publish:" + user.id, 5, 86400000))
          fail(429, "Limite de publicações do dia.");
        if (db.prepare("SELECT count(*) AS n FROM apps").get().n >= 200)
          fail(503, "Catálogo gratuito cheio.");
        const name = asText(p.name, 60).trim(),
          description = asText(p.description, 500).trim(),
          code = asText(p.code, 200000);
        if (!name || !code) fail(400, "Informe nome e código.");
        if (
          /AIza[\w-]{35}|sk-(?:ant-)?[\w-]{20,}|-----BEGIN .*PRIVATE KEY/.test(
            code,
          )
        )
          fail(400, "Remova credenciais antes de publicar.");
        const id = crypto.randomUUID();
        db.prepare(
          "INSERT INTO apps(id,owner_id,name,description,code,created_at) VALUES(?,?,?,?,?,?)",
        ).run(id, user.id, name, description, code, Date.now());
        store.event(user.id, "app.submitted", id);
        json(res, 201, { id, status: "pending" });
        return true;
      }
      if (route === "/api/store/install" && post) {
        const user = requireUser(req),
          p = await input(),
          app = db
            .prepare(
              "SELECT id,name,description,code,version FROM apps WHERE id=? AND status='public'",
            )
            .get(asText(p.id, 64));
        if (!app) fail(404, "App não disponível.");
        db.prepare("INSERT OR IGNORE INTO installs VALUES(?,?)").run(
          user.id,
          app.id,
        );
        json(res, 200, { app });
        return true;
      }
      if (route === "/api/admin/overview" && !post) {
        admin(req);
        json(res, 200, {
          users: db
            .prepare(
              "SELECT id,email,name,role,disabled,created_at,totp_secret IS NOT NULL AS mfa FROM users ORDER BY created_at DESC LIMIT 100",
            )
            .all(),
          apps: db
            .prepare(
              "SELECT id,owner_id,name,description,status,version,created_at FROM apps ORDER BY created_at DESC LIMIT 200",
            )
            .all(),
          events: db
            .prepare("SELECT * FROM events ORDER BY id DESC LIMIT 100")
            .all(),
          usage: {
            accounts: db.prepare("SELECT count(*) AS n FROM users").get().n,
            maxAccounts: 50,
            databaseBytes: fs.statSync(store.filename).size,
            vaultBytes: db
              .prepare(
                "SELECT coalesce(sum(length(content)),0) AS n FROM vaults",
              )
              .get().n,
          },
          version: require("../package.json").version,
        });
        return true;
      }
      if (route === "/api/admin/history" && !post) {
        admin(req);
        json(res, 200, require("./history.cjs").history());
        return true;
      }
      if (route === "/api/admin/version" && post) {
        admin(req);
        const p = await input();
        json(res, 200, { detail: require("./history.cjs").detail(p.id) });
        return true;
      }
      if (route === "/api/admin/app-code" && post) {
        admin(req);
        const p = await input(),
          app = db
            .prepare("SELECT id,name,code FROM apps WHERE id=?")
            .get(asText(p.id, 64));
        if (!app) fail(404, "App não encontrado.");
        json(res, 200, { app });
        return true;
      }
      if (route === "/api/admin/user" && post) {
        const user = admin(req),
          p = await input(),
          id = asText(p.id, 64);
        if (id === user.id)
          fail(400, "Use outro administrador para alterar sua própria conta.");
        const target = db.prepare("SELECT id FROM users WHERE id=?").get(id);
        if (!target) fail(404, "Conta não encontrada.");
        if (!["disable", "enable", "delete", "revoke"].includes(p.action))
          fail(400, "Ação inválida.");
        if (p.action === "delete" && p.confirm !== "EXCLUIR CONTA")
          fail(400, "Confirme a exclusão.");
        store.transaction(() => {
          if (p.action === "delete")
            db.prepare("DELETE FROM users WHERE id=?").run(id);
          else if (p.action !== "revoke")
            db.prepare(
              "UPDATE users SET disabled=?,version=version+1 WHERE id=?",
            ).run(p.action === "disable" ? 1 : 0, id);
          db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
          db.prepare("DELETE FROM challenges WHERE user_id=?").run(id);
        });
        store.event(user.id, "admin." + p.action, id);
        json(res, 200, { ok: true });
        return true;
      }
      if (route === "/api/admin/app" && post) {
        const user = admin(req),
          p = await input();
        if (!["public", "rejected"].includes(p.status))
          fail(400, "Status inválido.");
        const id = asText(p.id, 64);
        db.prepare("UPDATE apps SET status=? WHERE id=?").run(p.status, id);
        store.event(user.id, "app." + p.status, id);
        json(res, 200, { ok: true });
        return true;
      }
      fail(404, "Rota não encontrada.");
    } catch (error) {
      json(res, error.status || 500, {
        error: error.status
          ? error.message
          : "Não foi possível concluir. Nenhum detalhe interno foi exposto.",
      });
    } finally {
      activeRequests--;
      if (heavy) activeVaults--;
    }
    return true;
  }
  return {
    handle,
    session,
    requireUser,
    admin,
    store,
    close: () => store.close(),
  };
}
module.exports = { createIdentity, envelope, publicKey };
