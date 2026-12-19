"use strict";
const crypto = require("node:crypto"),
  C = require("./identity-crypto.cjs"),
  Policy = require("../assets/js/credentials.js");
const fail = (status, message) => {
  throw Object.assign(Error(message), { status });
};
function createRecovery(env, store, h) {
  const { db, key } = store,
    {
      json,
      body,
      requireUser,
      admin,
      hashing,
      verifyTotp,
      challenge,
      getChallenge,
      consume,
    } = h;
  const origin = env.PUBLIC_ORIGIN || "http://localhost";
  db.exec(
    `CREATE TABLE IF NOT EXISTS recovery_keys(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,sealed_key TEXT NOT NULL,verified_at INTEGER NOT NULL DEFAULT 0);`,
  );
  function config() {
    const row = db
      .prepare("SELECT value FROM settings WHERE key='mail-config'")
      .get();
    if (row) {
      try {
        return JSON.parse(C.unseal(key, row.value, "mail-config"));
      } catch {
        return null;
      }
    }
    return env.SMTP_USER && env.SMTP_PASSWORD
      ? { user: env.SMTP_USER, password: env.SMTP_PASSWORD }
      : null;
  }
  function configured() {
    return !!(h.mailSend || config());
  }
  function transportFor(c) {
    return require("nodemailer").createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: c.user, pass: c.password },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
  async function send(to, subject, text) {
    if (!/^[a-z0-9._%+'-]+@[a-z0-9.-]+[.][a-z]{2,63}$/i.test(to))
      fail(400, "Endereço de e-mail inválido.");
    if (!store.rate("mail-day", 50, 86400000))
      fail(429, "Limite diário de e-mails atingido. Tente amanhã.");
    if (h.mailSend) return h.mailSend({ to, subject, text });
    const c = config();
    if (!c) fail(503, "O administrador precisa configurar o Gmail.");
    const transport = transportFor(c);
    try {
      await transport.sendMail({
        from: { name: "MLG", address: c.user },
        to: { address: to },
        subject,
        text,
      });
    } catch {
      fail(
        503,
        "Não foi possível enviar o e-mail. Confira a configuração do Gmail no Admin.",
      );
    } finally {
      transport.close();
    }
  }
  function enroll(user, raw) {
    if (
      typeof raw !== "string" ||
      raw.length > 4096 ||
      !/^[A-Za-z0-9+/]+=*$/.test(raw)
    )
      fail(400, "Chave inválida.");
    try {
      const priv = crypto.createPrivateKey({
          key: Buffer.from(raw, "base64"),
          format: "der",
          type: "pkcs8",
        }),
        pub = crypto.createPublicKey(priv).export({ format: "jwk" }),
        expected = JSON.parse(user.public_key);
      if (pub.crv !== "P-256" || pub.x !== expected.x || pub.y !== expected.y)
        throw Error();
      // Derive the point from the private scalar too, rather than trusting
      // the optional public point supplied inside a PKCS#8 container.
      const ecdh = crypto.createECDH("prime256v1");
      ecdh.setPrivateKey(
        Buffer.from(priv.export({ format: "jwk" }).d, "base64url"),
      );
      const point = ecdh.getPublicKey();
      if (
        point.subarray(1, 33).toString("base64url") !== expected.x ||
        point.subarray(33).toString("base64url") !== expected.y
      )
        throw Error();
    } catch {
      fail(400, "A chave não pertence a esta conta.");
    }
    db.prepare(
      "INSERT INTO recovery_keys(user_id,sealed_key) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET sealed_key=excluded.sealed_key",
    ).run(user.id, C.seal(key, raw, "recovery:" + user.id));
  }
  const status = (user) => ({
    assisted: !!db
      .prepare("SELECT user_id FROM recovery_keys WHERE user_id=?")
      .get(user.id),
    verified: !!db
      .prepare("SELECT verified_at FROM recovery_keys WHERE user_id=?")
      .get(user.id)?.verified_at,
    mailConfigured: configured(),
  });
  async function handle(req, res, url, ip) {
    const route = url.pathname,
      post = req.method === "POST";
    if (route === "/api/admin/mail") {
      const operator = admin(req),
        sender =
          db.prepare("SELECT value FROM settings WHERE key='owner-email'").get()
            ?.value || operator.email;
      if (!post) {
        json(res, 200, { configured: configured(), sender });
        return true;
      }
      const p = await body(req, 4096);
      if (
        p.user !== sender ||
        !/^[-a-z0-9._+]+@gmail[.]com$/i.test(sender) ||
        typeof p.password !== "string" ||
        !/^[a-zA-Z0-9]{16}$/.test(p.password.replace(/ /g, ""))
      )
        fail(
          400,
          "Use a senha de app de 16 caracteres da conta Gmail do titular.",
        );
      if (!store.rate("mail-config", 5, 3600000))
        fail(429, "Aguarde antes de configurar novamente.");
      const transport = transportFor({
        user: p.user,
        password: p.password.replace(/ /g, ""),
      });
      try {
        await transport.verify();
      } catch {
        fail(
          422,
          "O Gmail não confirmou o acesso. Verifique a conta e a senha de app.",
        );
      } finally {
        transport.close();
      }
      admin(req);
      db.prepare(
        "INSERT INTO settings VALUES('mail-config',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      ).run(
        C.seal(
          key,
          JSON.stringify({
            user: p.user,
            password: p.password.replace(/ /g, ""),
          }),
          "mail-config",
        ),
      );
      store.event(null, "mail.configured");
      json(res, 200, { ok: true });
      return true;
    }
    if (route === "/api/auth/recovery-status") {
      const user = requireUser(req);
      json(res, 200, status(user));
      return true;
    }
    if (route === "/api/auth/device-key") {
      const user = requireUser(req);
      if (user.totp_secret && !user.mfa_at)
        fail(403, "Confirme o Authenticator.");
      const row = db
        .prepare("SELECT sealed_key FROM recovery_keys WHERE user_id=?")
        .get(user.id);
      if (!row) {
        json(res, 409, {
          code: "KEY_PENDING",
          error: "A chave da conta ainda não foi sincronizada.",
        });
        return true;
      }
      json(res, 200, {
        accountId: user.id,
        privateKey: C.unseal(key, row.sealed_key, "recovery:" + user.id),
      });
      return true;
    }
    if (route === "/api/auth/sync-device" && post) {
      const p = await body(req, 8192);
      const user = requireUser(req);
      if (user.totp_secret && !user.mfa_at)
        fail(403, "Confirme o Authenticator.");
      if (p.accountId !== undefined && p.accountId !== user.id)
        fail(403, "A sessão mudou.");
      if (!store.rate("device-sync:" + user.id, 5, 900000))
        fail(429, "Tente novamente mais tarde.");
      // Upgrade only the signed-in account, only once, with proof of possession.
      if (!status(user).assisted) {
        enroll(user, p.privateKey);
        store.event(user.id, "account.device-synced");
      }
      json(res, 200, status(user));
      return true;
    }
    if (route === "/api/auth/recovery-enroll" && post) {
      const user = requireUser(req),
        p = await body(req, 8192);
      if (!store.rate("enroll:" + user.id, 5, 900000))
        fail(429, "Aguarde antes de tentar novamente.");
      if (p.consent !== true) fail(400, "Confirme a recuperação assistida.");
      if (
        !(await hashing(() =>
          C.verifyPassword(String(p.password || ""), user.password_hash),
        ))
      )
        fail(401, "Senha incorreta.");
      requireUser(req);
      if (user.totp_secret) verifyTotp(user, p.code);
      enroll(user, p.privateKey);
      store.event(user.id, "recovery.enabled");
      json(res, 200, status(user));
      return true;
    }
    if (route === "/api/auth/email-send" && post) {
      const user = requireUser(req);
      if (!status(user).assisted)
        fail(409, "Ative primeiro a recuperação assistida neste aparelho.");
      if (!configured())
        fail(
          503,
          "O administrador ainda precisa configurar o envio pelo Gmail.",
        );
      if (!store.rate("email-verify:" + user.id, 3, 3600000))
        fail(429, "Aguarde antes de solicitar outro e-mail.");
      const token = challenge(
        user,
        "email-verify",
        { version: user.version },
        1800000,
      );
      try {
        await send(
          user.email,
          "Confirme seu e-mail no MLG",
          "Confirme seu e-mail para recuperar a conta e os dados. Este link vale por 30 minutos:\n" +
            origin +
            "/#verify-email=" +
            token +
            "\nSe não solicitou, ignore esta mensagem.",
        );
      } catch (e) {
        db.prepare("DELETE FROM challenges WHERE token_hash=?").run(
          C.digest(token),
        );
        throw e;
      }
      json(res, 200, { ok: true });
      return true;
    }
    if (route === "/api/auth/email-confirm" && post) {
      const p = await body(req, 4096),
        row = getChallenge(p.token, "email-verify"),
        user = db.prepare("SELECT * FROM users WHERE id=?").get(row.user_id);
      if (
        !user ||
        user.disabled ||
        JSON.parse(row.payload).version !== user.version
      )
        fail(401, "Link expirado.");
      store.transaction(() => {
        consume(row);
        db.prepare(
          "UPDATE recovery_keys SET verified_at=? WHERE user_id=?",
        ).run(Date.now(), user.id);
      });
      store.event(user.id, "email.verified");
      json(res, 200, { ok: true });
      return true;
    }
    if (route === "/api/auth/reset-request" && post) {
      const p = await body(req, 4096),
        email = String(p.email || "")
          .trim()
          .toLowerCase();
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        fail(400, "Informe um e-mail válido.");
      if (!configured())
        fail(
          503,
          "O envio de e-mails ainda precisa ser configurado pelo administrador.",
        );
      if (
        !store.rate("reset-ip:" + ip, 10, 3600000) ||
        !store.rate("reset-email:" + C.digest(email), 3, 3600000)
      )
        fail(429, "Aguarde antes de tentar novamente.");
      const user = db
        .prepare(
          "SELECT users.* FROM users JOIN recovery_keys r ON r.user_id=users.id WHERE email=? AND disabled=0 AND r.verified_at>0",
        )
        .get(email);
      if (user) {
        const token = challenge(
          user,
          "email-reset",
          { version: user.version },
          900000,
        );
        void send(
          user.email,
          "Redefinir sua senha do MLG",
          "Use o link de uso único para escolher uma nova senha. Expira em 15 minutos:\n" +
            origin +
            "/#reset-password=" +
            token +
            "\nO Authenticator continua necessário se estiver ativado. Se não pediu, ignore.",
        ).catch(() => {
          db.prepare("DELETE FROM challenges WHERE token_hash=?").run(
            C.digest(token),
          );
          store.event(user.id, "mail.failed");
        });
      }
      json(res, 200, {
        ok: true,
        message:
          "Se houver uma conta com e-mail confirmado, enviaremos o link. Confira também o spam.",
      });
      return true;
    }
    if (route === "/api/auth/reset-confirm" && post) {
      const p = await body(req, 4096),
        row = getChallenge(p.token, "email-reset"),
        user = db.prepare("SELECT * FROM users WHERE id=?").get(row.user_id),
        version = JSON.parse(row.payload).version;
      if (!user || user.disabled || user.version !== version)
        fail(401, "Link inválido ou expirado.");
      if (typeof p.password !== "string" || !Policy.inspect(p.password).valid)
        fail(400, Policy.inspect(p.password).message);
      if (user.totp_secret) {
        try {
          verifyTotp(user, p.code);
        } catch (e) {
          db.prepare(
            "UPDATE challenges SET attempts=attempts+1 WHERE token_hash=?",
          ).run(row.token_hash);
          throw e;
        }
      }
      const hash = await hashing(() => C.passwordHash(p.password));
      store.transaction(() => {
        const fresh = getChallenge(p.token, "email-reset");
        if (
          !db
            .prepare(
              "SELECT id FROM users WHERE id=? AND version=? AND disabled=0",
            )
            .get(user.id, version)
        )
          fail(401, "Link já utilizado.");
        consume(fresh);
        db.prepare(
          "UPDATE users SET password_hash=?,version=version+1 WHERE id=?",
        ).run(hash, user.id);
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
        db.prepare("DELETE FROM challenges WHERE user_id=?").run(user.id);
      });
      store.event(user.id, "password.email_reset");
      json(res, 200, { ok: true });
      return true;
    }
    return false;
  }
  return { handle, enroll, status, configured };
}
module.exports = { createRecovery };
