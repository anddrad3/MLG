const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { createServer } = require("../server/index.cjs"),
  V = require("../assets/js/vault-crypto.js"),
  C = require("../server/identity-crypto.cjs");
const password = "V7!pR9#mK4$zL8";
async function fixture(t, options = {}, upstream, services = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlg-identity-")),
    server = createServer(
      {
        MLG_ACCOUNTS_ENABLED: "true",
        MLG_DATA_DIR: dir,
        AI_USAGE_FILE: path.join(dir, "usage.json"),
        PUBLIC_ORIGIN: "http://localhost",
        SECURITY_LOG_ENABLED: "false",
        ...options,
      },
      upstream ||
        (async () => {
          throw Error("Paid network calls forbidden in tests");
        }),
      services,
    );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  async function call(
    route,
    payload,
    cookie = "",
    origin = "http://localhost",
  ) {
    const res = await fetch(base + "/api/" + route, {
      method: payload === undefined ? "GET" : "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    return {
      status: res.status,
      data: await res.json(),
      cookie: res.headers.get("set-cookie")?.split(";")[0] || "",
      headers: res.headers,
    };
  }
  async function register(
    email = "a@example.test",
    accountPassword = password,
  ) {
    const id = crypto.randomUUID(),
      keys = await V.create(id);
    const result = await call("auth/register", {
      id,
      email,
      name: "Teste",
      password: accountPassword,
      publicKey: keys.publicKey,
      assistedKey: await V.exportPrivate(keys.privateKey),
      assistedConsent: true,
    });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return { ...result, id, keys, email };
  }
  return { server, call, register, dir };
}
test("ECDH vault authenticates ciphertext, account context and recovery key", async () => {
  const id = crypto.randomUUID(),
    keys = await V.create(id),
    packet = await V.encrypt(keys.publicKey, { private: "dados" }, id);
  assert.deepEqual(await V.decrypt(keys.privateKey, packet, id), {
    private: "dados",
  });
  assert.deepEqual(
    await V.decrypt(
      await V.unwrap(keys.wrapped, keys.recovery, id),
      packet,
      id,
    ),
    { private: "dados" },
  );
  await assert.rejects(V.decrypt(keys.privateKey, packet, "other-account"));
  await assert.rejects(
    V.decrypt(
      keys.privateKey,
      { ...packet, ciphertext: "AAAA" + packet.ciphertext.slice(4) },
      id,
    ),
  );
  const other = await V.create(id);
  await assert.rejects(V.unwrap(keys.wrapped, other.recovery, id));
});
test("RFC6238 vector and replay prevention; secrets are authenticated at rest", () => {
  const secret = C.base32(Buffer.from("12345678901234567890"));
  assert.equal(C.totp(secret, 1, 8), "94287082");
  assert.equal(C.checkTotp(secret, C.totp(secret, 1), -1, 59000), 1);
  assert.equal(C.checkTotp(secret, C.totp(secret, 1), 1, 59000), -1);
  const key = crypto.randomBytes(32),
    sealed = C.seal(key, secret, "owner");
  assert.equal(C.unseal(key, sealed, "owner"), secret);
  assert.throws(() => C.unseal(key, sealed, "other"));
});
test("SQLite ownership blocks IDOR, mass assignment, SQL injection and revision loss", async (t) => {
  const { call, register, server } = await fixture(t),
    a = await register(),
    b = await register("b@example.test"),
    packet = await V.encrypt(a.keys.publicKey, { amount: 42 }, a.id);
  assert.equal(
    (
      await call(
        "vault",
        { envelope: packet, revision: 0, userId: b.id, role: "admin" },
        a.cookie,
      )
    ).status,
    200,
  );
  assert.equal((await call("vault", undefined, b.cookie)).data.envelope, null);
  assert.equal((await call("vault", undefined, a.cookie)).data.revision, 1);
  assert.equal(
    (await call("vault", { envelope: packet, revision: 0 }, a.cookie)).status,
    409,
  );
  assert.equal((await call("admin/overview", undefined, a.cookie)).status, 403);
  assert.equal(
    (
      await call(
        "admin/user",
        { id: b.id, action: "delete", confirm: "EXCLUIR CONTA" },
        a.cookie,
      )
    ).status,
    403,
  );
  assert.equal((await call("vault")).status, 401);
  assert.equal(
    (await call("auth/login", { email: "' OR 1=1 --@x.test", password }))
      .status,
    400,
  );
  assert.equal(
    server.identity.store.db.prepare("SELECT count(*) AS n FROM users").get().n,
    2,
  );
  assert.equal(
    (
      await call(
        "vault",
        { envelope: packet, revision: 1 },
        a.cookie,
        "https://evil.test",
      )
    ).status,
    403,
  );
});
test("file credentials cannot reset passwords or disable MFA, and new registrations require a protected key", async (t) => {
  const { call, register } = await fixture(t),
    a = await register();
  const request = {
    email: a.email,
    recoveryProof: a.keys.recoveryProof,
    password: "L9%qR7!sT4#vM2",
  };
  assert.equal((await call("auth/recover", request)).status, 410);
  assert.equal(
    (await call("auth/login", { email: a.email, password })).status,
    200,
  );
  const other = {
    email: "new@example.test",
    id: crypto.randomUUID(),
    name: "Example",
    publicKey: a.keys.publicKey,
    password,
  };
  assert.equal((await call("auth/register", other)).status, 400);
  assert.equal(
    (
      await call("auth/register", {
        ...other,
        assistedConsent: true,
        assistedKey: await V.exportPrivate((await V.generatePair()).privateKey),
      })
    ).status,
    400,
  );
});
test("registration commits data and protected key together, stale tabs cannot write to a different account", async (t) => {
  const { call, register } = await fixture(t);
  const id = crypto.randomUUID(),
    pair = await V.generatePair();
  const initialEnvelope = await V.encrypt(
    pair.publicKey,
    { profile: { name: "Teste" }, storage: {} },
    id,
  );
  const signup = await call("auth/register", {
    email: "initial@example.test",
    id,
    password,
    name: "Teste",
    publicKey: pair.publicKey,
    assistedKey: await V.exportPrivate(pair.privateKey),
    assistedConsent: true,
    initialEnvelope,
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.recovery.assisted, true);
  const initial = (await call("vault", undefined, signup.cookie)).data;
  assert.equal(initial.revision, 1);
  assert.equal(initial.accountId, id);
  assert.deepEqual(await V.decrypt(pair.privateKey, initial.envelope, id), {
    profile: { name: "Teste" }, storage: {},
  });
  const b = await register();
  assert.equal(
    (
      await call(
        "vault",
        { accountId: id, revision: 0, envelope: initialEnvelope },
        b.cookie,
      )
    ).status,
    403,
  );
  assert.equal((await call("vault", undefined, b.cookie)).data.revision, 0);
});
test("legacy key synchronization requires an active session, matching key, MFA, and cannot overwrite another account", async (t) => {
  const { server, call, register } = await fixture(t),
    a = await register(),
    b = await register("b@example.test");
  const db = server.identity.store.db;
  db.prepare("DELETE FROM recovery_keys WHERE user_id=?").run(a.id);
  const payload = {
    privateKey: await V.exportPrivate(a.keys.privateKey),
    userId: b.id,
  };
  const sync = (cookie, data = payload) =>
    call("auth/sync-device", data, cookie);
  assert.equal((await sync("")).status, 401);
  const pending = await call("auth/device-key", undefined, a.cookie);
  assert.equal(pending.status, 409);
  assert.equal(pending.data.code, "KEY_PENDING");
  assert.equal(pending.data.privateKey, undefined);
  assert.equal((await sync(a.cookie, {...payload, accountId:b.id})).status, 403);
  assert.equal(
    (
      await sync(a.cookie, {
        privateKey: await V.exportPrivate(b.keys.privateKey),
      })
    ).status,
    400,
  );
  db.prepare("UPDATE users SET totp_secret='configured' WHERE id=?").run(a.id);
  assert.equal((await sync(a.cookie)).status, 403);
  db.prepare("UPDATE sessions SET mfa_at=? WHERE user_id=?").run(
    Date.now(),
    a.id,
  );
  assert.equal((await sync(a.cookie)).status, 200);
  assert.equal(
    (await call("auth/device-key", undefined, a.cookie)).data.privateKey,
    payload.privateKey,
  );
  assert.equal(
    (await call("auth/device-key", undefined, b.cookie)).data.privateKey,
    await V.exportPrivate(b.keys.privateKey),
  );
  db.prepare("UPDATE sessions SET expires=0 WHERE user_id=?").run(a.id);
  assert.equal((await sync(a.cookie)).status, 401);
  assert.equal(
    (await call("auth/device-key", undefined, a.cookie)).status,
    401,
  );
  await call("auth/logout", {}, b.cookie);
  assert.equal((await sync(b.cookie)).status, 401);
});
test("admin requires role plus recent MFA, TOTP login cannot replay a code", async (t) => {
  const { call, register, server } = await fixture(t),
    a = await register(),
    db = server.identity.store.db;
  const setup = await call("auth/mfa/setup", { password }, a.cookie);
  assert.equal(setup.status, 200);
  const step = Math.floor(Date.now() / 30000),
    code = C.totp(setup.data.secret, step);
  assert.equal(
    (await call("auth/mfa/confirm", { code }, a.cookie)).status,
    200,
  );
  db.prepare("UPDATE users SET role='admin' WHERE id=?").run(a.id);
  assert.equal((await call("admin/overview", undefined, a.cookie)).status, 200);
  db.prepare("UPDATE sessions SET mfa_at=0").run();
  assert.equal((await call("admin/overview", undefined, a.cookie)).status, 403);
  db.prepare("UPDATE users SET role='user' WHERE id=?").run(a.id);
  const login = await call("auth/login", { email: a.email, password });
  assert.equal(login.data.mfaRequired, true);
  assert.equal(
    (await call("auth/mfa/login", { challenge: login.data.challenge, code }))
      .status,
    401,
  );
  const signed = await call("auth/mfa/login", {
    challenge: login.data.challenge,
    code: C.totp(setup.data.secret, step + 1),
  });
  assert.equal(signed.status, 200);
  assert.equal(
    (
      await call("auth/mfa/login", {
        challenge: login.data.challenge,
        code: C.totp(setup.data.secret, step + 1),
      })
    ).status,
    401,
  );
});
test("QR approval token cannot poll a session; transfer is single-use and encrypted to receiver", async (t) => {
  const { call, register, server } = await fixture(t),
    a = await register(),
    keys = await V.create("receiver");
  const QR = require("qrcode"),
    original = QR.toDataURL;
  let link;
  QR.toDataURL = async (value) => {
    link = value;
    return "data:image/png;base64,AA==";
  };
  let start;
  try {
    start = await call("qr/start", { publicKey: keys.publicKey });
  } finally {
    QR.toDataURL = original;
  }
  const approval = new URL(link).hash.split("=")[1];
  assert.notEqual(approval, start.data.poll);
  assert.equal((await call("qr/poll", { token: approval })).status, 401);
  assert.equal((await call("qr/info", { token: approval })).status, 401);
  const info = await call("qr/info", { token: approval }, a.cookie);
  assert.equal(info.status, 200);
  const packet = await V.encrypt(
    info.data.publicKey,
    { privateKey: await V.exportPrivate(a.keys.privateKey) },
    "device-transfer",
  );
  assert.equal(
    (
      await call(
        "qr/approve",
        { token: approval, confirmCode: start.data.code, envelope: packet },
        a.cookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        "qr/approve",
        { token: approval, confirmCode: start.data.code, envelope: packet },
        a.cookie,
      )
    ).status,
    401,
  );
  const result = await call("qr/poll", { token: start.data.poll });
  assert.equal(result.status, 200);
  assert.equal(result.data.user.id, a.id);
  assert.ok(
    (await V.decrypt(keys.privateKey, result.data.envelope, "device-transfer"))
      .privateKey,
  );
  assert.equal((await call("qr/poll", { token: start.data.poll })).status, 401);
  assert.equal(
    server.identity.store.db
      .prepare("SELECT count(*) AS n FROM challenges")
      .get().n,
    0,
  );
});
test("weak passwords are rejected, private server files are never served, public apps require moderation", async (t) => {
  const { call, register, server } = await fixture(t),
    a = await register();
  for (const route of ["auth/password"])
    assert.equal(
      (
        await call(
          route,
          { currentPassword: password, password: "Short8!" },
          a.cookie,
        )
      ).status,
      400,
    );
  const sent = await call(
    "store/publish",
    {
      name: "Exemplo",
      description: "Fictício",
      code: "<h1>Olá</h1>",
      consent: true,
    },
    a.cookie,
  );
  assert.equal(sent.status, 201);
  assert.equal((await call("store")).data.apps.length, 0);
  assert.equal(
    (await call("store/install", { id: sent.data.id }, a.cookie)).status,
    404,
  );
  assert.equal(
    (
      await call(
        "store/publish",
        {
          name: "Chave",
          description: "",
          code: "sk-" + "a".repeat(40),
          consent: true,
        },
        a.cookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "builder",
        {
          provider: "evil",
          apiKey: "x".repeat(40),
          prompt: "app",
          consent: true,
        },
        a.cookie,
      )
    ).status,
    400,
  );
});
test("outbound integration validation blocks internal/reserved addresses and redirects before request", async () => {
  const {
    isPublicIP,
    destination,
    requestJSON,
  } = require("../server/outbound.cjs");
  for (const ip of [
    "127.0.0.1",
    "10.2.3.4",
    "172.16.4.2",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
    "2001:db8::1",
    "100.64.2.1",
  ])
    assert.equal(isPublicIP(ip), false, ip);
  assert.equal(isPublicIP("8.8.8.8"), true);
  for (const url of [
    "http://example.com",
    "https://u:p@example.com",
    "https://127.0.0.1",
    "https://example.com:8080",
  ])
    assert.throws(() => destination(url));
  await assert.rejects(
    requestJSON("https://example.com", {}, async () => [
      { address: "127.0.0.1", family: 4 },
    ]),
    /bloqueado/,
  );
});

test("owner bootstrap reserves email and accepts medium password while requiring MFA", async (t) => {
  const { call, server } = await fixture(t),
    db = server.identity.store.db,
    id = crypto.randomUUID(),
    keys = await V.create(id),
    claim = C.token();
  db.prepare("INSERT INTO settings VALUES('owner-email',?)").run(
    "owner@example.test",
  );
  db.prepare("INSERT INTO settings VALUES('owner-claim',?)").run(
    JSON.stringify({ hash: C.digest(claim), expires: Date.now() + 60000 }),
  );
  const payload = {
    id,
    email: "owner@example.test",
    name: "Owner",
    password,
    publicKey: keys.publicKey,
    assistedKey: await V.exportPrivate(keys.privateKey),
    assistedConsent: true,
  };
  assert.equal((await call("auth/register", payload)).status, 403);
  assert.equal(
    (
      await call("auth/register", {
        ...payload,
        adminClaim: claim,
        password: "weak",
      })
    ).status,
    400,
  );
  const signed = await call("auth/register", {
    ...payload,
    adminClaim: claim,
    password: "V7!pR9#m",
  });
  assert.equal(signed.status, 201);
  assert.equal(signed.data.user.role, "admin");
  assert.equal(
    (await call("admin/overview", undefined, signed.cookie)).status,
    403,
  );
  assert.equal(
    db.prepare("SELECT value FROM settings WHERE key='owner-claim'").get(),
    undefined,
  );
});
test("CSP uses per-response nonce and private database/configuration paths are denied", async (t) => {
  const { server } = await fixture(t),
    base = "http://127.0.0.1:" + server.address().port,
    a = await fetch(base),
    b = await fetch(base),
    csp = a.headers.get("content-security-policy");
  assert.match(csp, /script-src-attr 'none'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.notEqual(csp, b.headers.get("content-security-policy"));
  const html = await a.text(),
    nonce = /nonce-([^']+)/.exec(csp)[1];
  assert.ok(html.includes('nonce="' + nonce + '"'));
  for (const route of [
    "/.env",
    "/data/identity.sqlite",
    "/data/identity.key",
    "/.git/config",
    "/server/identity.cjs",
    "/.private/qa-recovery.json",
  ])
    assert.equal((await fetch(base + route)).status, 404, route);
});
test("builder rejects truncated responses and constrains AI search to the supplied catalog", async () => {
  const B = require("../server/builder.cjs"),
    payload = {
      provider: "openai",
      apiKey: "test-key-only-xxxxxxxxxxxx",
      consent: true,
      prompt: "Contador",
    };
  await assert.rejects(
    B.build(payload, async () => ({
      ok: true,
      json: async () => ({
        status: "incomplete",
        output: [{ content: [{ type: "output_text", text: "<h1>half" }] }],
      }),
    })),
    /limite de tamanho/,
  );
  const result = await B.search(
    { ...payload, mode: "search", catalog: [{ id: "notas", name: "Notas" }] },
    async () => ({
      ok: true,
      json: async () => ({
        output: [
          {
            content: [
              { type: "output_text", text: '["admin","notas","notas"]' },
            ],
          },
        ],
      }),
    }),
  );
  assert.deepEqual(result.ids, ["notas"]);
});

test("financial AI requires a database session and shares the existing site quota", async (t) => {
  let calls = 0;
  const { call, register } = await fixture(
    t,
    {
      AI_PUBLIC_ENABLED: "true",
      GEMINI_API_KEY: "test-only",
      AI_DAILY_REQUEST_LIMIT: "1",
      AI_MONTHLY_REQUEST_LIMIT: "1",
    },
    async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      type: "despesas",
                      name: "mercado",
                      amount: 12,
                      date: "2026-11-01",
                      installments: 1,
                      amountMode: "total",
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    },
  );
  const command = { text: "gastei 12 no mercado", referenceDate: "2026-11-30" };
  assert.equal((await call("command", command)).status, 401);
  assert.equal((await call("session", {})).status, 401);
  assert.equal(calls, 0);
  const a = await register();
  assert.equal((await call("command", command, a.cookie)).status, 200);
  assert.equal((await call("command", command, a.cookie)).status, 429);
  assert.equal(calls, 1);
});

test("medium passwords work in register, sign-in and password change", async (t) => {
  const { call, register } = await fixture(t),
    medium = "V7!pR9#m",
    a = await register("medium@example.test", medium);
  assert.equal(
    (await call("auth/login", { email: a.email, password: medium })).status,
    200,
  );
  const changed = await call(
    "auth/password",
    { currentPassword: medium, password: "K8!mT5&r" },
    a.cookie,
  );
  assert.equal(changed.status, 200);
  assert.equal(
    (await call("auth/login", { email: a.email, password: "K8!mT5&r" })).status,
    200,
  );
});

test("Authenticator QR PNG decodes to a valid otpauth enrollment and activates TOTP", async (t) => {
  const { call, register } = await fixture(t),
    a = await register(),
    setup = await call("auth/mfa/setup", { password }, a.cookie);
  assert.equal(setup.status, 200);
  const { PNG } = require("pngjs"),
    decode = require("jsqr"),
    png = PNG.sync.read(Buffer.from(setup.data.qr.split(",")[1], "base64"));
  const qr = decode(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(qr);
  const uri = new URL(qr.data);
  assert.equal(uri.protocol, "otpauth:");
  assert.equal(uri.hostname, "totp");
  assert.equal(decodeURIComponent(uri.pathname), "/MLG:" + a.email);
  assert.equal(uri.searchParams.get("secret"), setup.data.secret);
  assert.equal(uri.searchParams.get("issuer"), "MLG");
  assert.equal(uri.searchParams.get("period"), "30");
  assert.equal(
    (
      await call(
        "auth/mfa/confirm",
        { code: C.totp(uri.searchParams.get("secret")) },
        a.cookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call("auth/login", { email: a.email, password })).data.mfaRequired,
    true,
  );
});

test("assisted recovery verifies email, rejects expired/replayed tokens and revokes sessions without changing vault", async (t) => {
  const messages = [],
    { server, call, register } = await fixture(t, {}, undefined, {
      mailSend: async (m) => messages.push(m),
    }),
    a = await register(),
    b = await register("other@example.test"),
    db = server.identity.store.db;
  assert.equal((await call("auth/device-key")).status, 401);
  assert.equal(
    (
      await call(
        "auth/recovery-enroll",
        {
          password,
          privateKey: await V.exportPrivate(b.keys.privateKey),
          consent: true,
        },
        a.cookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "auth/recovery-enroll",
        {
          password,
          privateKey: await V.exportPrivate(a.keys.privateKey),
          consent: true,
        },
        a.cookie,
      )
    ).status,
    200,
  );
  const encrypted = await V.encrypt(
    a.keys.publicKey,
    { note: "Keep my data" },
    a.id,
  );
  await call("vault", { revision: 0, envelope: encrypted }, a.cookie);
  assert.equal(
    (await call("auth/reset-request", { email: a.email })).status,
    200,
  );
  assert.equal(messages.length, 0);
  await call("auth/email-send", {}, a.cookie);
  const verification = messages.at(-1).text.match(/verify-email=([^\s]+)/)[1];
  assert.equal(
    (await call("auth/email-confirm", { token: verification })).status,
    200,
  );
  assert.equal(
    (await call("auth/email-confirm", { token: verification })).status,
    401,
  );
  const unknown = await call("auth/reset-request", {
      email: "unknown@example.test",
    }),
    known = await call("auth/reset-request", { email: a.email });
  assert.deepEqual(unknown.data, known.data);
  const reset = messages.at(-1).text.match(/reset-password=([^\s]+)/)[1];
  assert.equal(
    (await call("auth/reset-confirm", { token: reset, password: "weak" }))
      .status,
    400,
  );
  const next = "Abcd!9xy";
  assert.equal(
    (await call("auth/reset-confirm", { token: reset, password: next })).status,
    200,
  );
  assert.equal(
    (await call("auth/reset-confirm", { token: reset, password: next })).status,
    401,
  );
  assert.equal((await call("vault", undefined, a.cookie)).status, 401);
  const login = await call("auth/login", { email: a.email, password: next });
  assert.equal(login.status, 200);
  const restored = await call("auth/device-key", undefined, login.cookie);
  assert.equal(restored.status, 200);
  assert.deepEqual(
    await V.decrypt(
      await V.importPrivate(restored.data.privateKey),
      encrypted,
      a.id,
    ),
    { note: "Keep my data" },
  );
  const otherKey = await call("auth/device-key", undefined, b.cookie);
  assert.equal(otherKey.status, 200);
  assert.notEqual(otherKey.data.privateKey, restored.data.privateKey);
  const raw = db
    .prepare("SELECT sealed_key FROM recovery_keys WHERE user_id=?")
    .get(a.id).sealed_key;
  assert.equal(raw.includes(restored.data.privateKey), false);
  await call("auth/email-send", {}, login.cookie);
  const expired = messages.at(-1).text.match(/verify-email=([^\s]+)/)[1];
  db.prepare("UPDATE challenges SET expires=0 WHERE token_hash=?").run(
    C.digest(expired),
  );
  assert.equal(
    (await call("auth/email-confirm", { token: expired })).status,
    401,
  );
});
test("email reset retains MFA and mail settings require an authenticated administrator", async (t) => {
  const messages = [],
    { server, call, register } = await fixture(t, {}, undefined, {
      mailSend: async (m) => messages.push(m),
    }),
    a = await register(),
    db = server.identity.store.db;
  await call(
    "auth/recovery-enroll",
    {
      password,
      privateKey: await V.exportPrivate(a.keys.privateKey),
      consent: true,
    },
    a.cookie,
  );
  db.prepare("UPDATE recovery_keys SET verified_at=? WHERE user_id=?").run(
    Date.now(),
    a.id,
  );
  const setup = await call("auth/mfa/setup", { password }, a.cookie);
  await call("auth/mfa/confirm", { code: C.totp(setup.data.secret) }, a.cookie);
  assert.equal(
    (
      await call(
        "admin/mail",
        { user: "owner@example.test", password: "testpasswordtest" },
        a.cookie,
      )
    ).status,
    403,
  );
  await call("auth/reset-request", { email: a.email });
  const reset = messages.at(-1).text.match(/reset-password=([^\s]+)/)[1];
  assert.equal(
    (
      await call("auth/reset-confirm", {
        token: reset,
        password: "Abcd!9xy",
        code: "invalid",
      })
    ).status,
    401,
  );
  // A fresh time step is required; avoid sleeping in a test.
  db.prepare("UPDATE users SET totp_step=-1 WHERE id=?").run(a.id);
  assert.equal(
    (
      await call("auth/reset-confirm", {
        token: reset,
        password: "Abcd!9xy",
        code: C.totp(setup.data.secret),
      })
    ).status,
    200,
  );
  assert.ok(
    db.prepare("SELECT totp_secret FROM users WHERE id=?").get(a.id)
      .totp_secret,
  );
  const login = await call("auth/login", {
    email: a.email,
    password: "Abcd!9xy",
  });
  assert.equal(login.data.mfaRequired, true);
  assert.equal(
    (await call("auth/device-key", undefined, login.cookie)).status,
    401,
  );
});
test("Gemini and Grok builders route keys only to fixed endpoints and reject truncated output", async () => {
  const B = require("../server/builder.cjs");
  for (const provider of ["gemini", "grok"]) {
    let target, request;
    const result = await B.build(
      {
        provider,
        apiKey: "test-key-not-a-real-key-12345",
        prompt: "Create a counter",
        consent: true,
      },
      async (url, options) => {
        target = url;
        request = options;
        return {
          ok: true,
          json: async () =>
            provider === "gemini"
              ? {
                  candidates: [
                    {
                      finishReason: "STOP",
                      content: { parts: [{ text: "<h1>Counter</h1>" }] },
                    },
                  ],
                }
              : {
                  output: [
                    {
                      content: [
                        { type: "output_text", text: "<h1>Counter</h1>" },
                      ],
                    },
                  ],
                },
        };
      },
    );
    assert.equal(result.code, "<h1>Counter</h1>");
    assert.equal(
      new URL(target).hostname,
      provider === "gemini" ? "generativelanguage.googleapis.com" : "api.x.ai",
    );
    assert.equal(target.includes("test-key"), false);
    assert.equal(
      JSON.parse(request.body)[
        provider === "gemini" ? "generationConfig" : "max_output_tokens"
      ] !== undefined,
      true,
    );
  }
  await assert.rejects(
    () =>
      B.build({
        provider: "gemini",
        model: "../../evil",
        apiKey: "test-key-not-a-real-key-12345",
        prompt: "x",
        consent: true,
      }),
    /modelo/,
  );
  await assert.rejects(
    () =>
      B.build(
        {
          provider: "gemini",
          apiKey: "test-key-not-a-real-key-12345",
          prompt: "x",
          consent: true,
        },
        async () => ({
          ok: true,
          json: async () => ({ candidates: [{ finishReason: "MAX_TOKENS" }] }),
        }),
      ),
    /limite/,
  );
});

test("expired reset and SMTP failures preserve login and do not reveal membership", async (t) => {
  const messages = [];
  let offline = false;
  const { call, server, register } = await fixture(t, {}, undefined, {
    mailSend: async (m) => {
      if (offline) throw Error("simulated");
      messages.push(m);
    },
  });
  const a = await register();
  const enroll = {
    consent: true,
    password,
    privateKey: await V.exportPrivate(a.keys.privateKey),
  };
  assert.equal(
    (await call("auth/recovery-enroll", enroll, a.cookie)).status,
    200,
  );
  await call("auth/email-send", {}, a.cookie);
  const verify = messages.at(-1).text.match(/verify-email=(\S+)/)[1];
  assert.equal(
    (await call("auth/email-confirm", { token: verify })).status,
    200,
  );
  await call("auth/reset-request", { email: a.email });
  const token = messages.at(-1).text.match(/reset-password=(\S+)/)[1];
  const db = server.identity.store.db;
  db.prepare("UPDATE challenges SET expires=0 WHERE token_hash=?").run(
    C.digest(token),
  );
  assert.equal(
    (await call("auth/reset-confirm", { token, password: "Good!17a" })).status,
    401,
  );
  offline = true;
  const unknown = await call("auth/reset-request", {
      email: "unregistered@example.test",
    }),
    known = await call("auth/reset-request", { email: a.email });
  assert.equal(known.status, 200);
  assert.deepEqual(unknown.data, known.data);
  assert.equal(
    (await call("auth/login", { email: a.email, password })).status,
    200,
  );
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM challenges WHERE kind='email-reset' AND expires>?",
      )
      .get(Date.now()).n,
    0,
  );
  await call("auth/reset-request", { email: a.email });
  assert.equal(
    (await call("auth/reset-request", { email: a.email })).status,
    429,
  );
});

test("OpenAI model lookup is authenticated, bounded, and independent of creation limits", async (t) => {
  const calls = [];
  const { call, register } = await fixture(t, {}, async (url, opts) => {
    calls.push({ url, opts });
    return Response.json(
      opts.method === "GET"
        ? { object: "model", id: "gpt-5-mini" }
        : {
            output: [
              { content: [{ type: "output_text", text: "<h1>OK</h1>" }] },
            ],
          },
    );
  });
  const { cookie } = await register();
  const credentials = {
    provider: "openai",
    apiKey: "mock-credential-no-real-token",
    consent: true,
  };
  assert.equal((await call("builder/check", credentials)).status, 401);
  assert.equal(
    (
      await call(
        "builder/check",
        { ...credentials, model: "../unexpected" },
        cookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (await call("builder/check", { ...credentials, consent: false }, cookie))
      .status,
    400,
  );
  assert.equal(
    (await call("builder/check", { ...credentials, provider: "grok" }, cookie))
      .status,
    400,
  );
  assert.equal(calls.length, 0);
  for (let i = 0; i < 3; i++) {
    const r = await call("builder/check", credentials, cookie);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { available: true, model: "gpt-5-mini" });
  }
  assert.equal((await call("builder/check", credentials, cookie)).status, 429);
  const first = calls[0];
  assert.equal(first.url, "https://api.openai.com/v1/models/gpt-5-mini");
  assert.equal(first.opts.method, "GET");
  assert.equal(first.opts.body, undefined);
  assert.equal(
    first.opts.headers.Authorization,
    "Bearer " + credentials.apiKey,
  );
  assert.equal(first.opts.redirect, "error");
  for (let i = 0; i < 5; i++) {
    assert.equal(
      (await call("builder", { ...credentials, prompt: "Contador" }, cookie))
        .data.code,
      "<h1>OK</h1>",
    );
  }
  assert.equal(
    (await call("builder", { ...credentials, prompt: "Contador" }, cookie))
      .status,
    429,
  );
  assert.equal(calls.length, 8);
  assert.equal(calls[3].url, "https://api.openai.com/v1/responses");
  const request = JSON.parse(calls[3].opts.body);
  assert.equal(request.store, false);
  assert.equal(request.model, "gpt-5-mini");
  assert.equal(request.input, "Contador");
  assert.equal(request.max_output_tokens, 4000);
});

test("OpenAI rejection categories reach the UI without exposing upstream messages or secrets", async (t) => {
  const payload = {
    provider: "openai",
    apiKey: "dummy-credential-private-test",
    consent: true,
    prompt: "private prompt",
  };
  const { call, register } = await fixture(t, {}, async () =>
    Response.json(
      {
        error: {
          code: "insufficient_quota",
          message: payload.apiKey + " " + payload.prompt,
        },
      },
      { status: 429 },
    ),
  );
  const { cookie } = await register();
  const result = await call("builder", payload, cookie);
  assert.equal(result.status, 502);
  assert.match(result.data.error, /OpenAI \(HTTP 429\).*Saldo/);
  assert.doesNotMatch(result.data.error, /private|dummy/);
  const B = require("../server/builder.cjs");
  for (const [status, code, text] of [
    [401, "invalid_api_key", /autenticação/],
    [404, "model_not_found", /Modelo indisponível/],
    [403, "insufficient_permissions", /permissões/],
    [429, "rate_limit_exceeded", /requisições/],
    [429, "credit_balance_exhausted", /Saldo/],
    [429, "project_spend_limit_exceeded", /Limite de uso/],
    [400, "unsupported_parameter", /incompatível/],
    [503, "server_error", /temporariamente/],
  ]) {
    await assert.rejects(
      B.build(payload, async () =>
        Response.json(
          { error: { code, message: payload.apiKey, param: payload.prompt } },
          { status },
        ),
      ),
      (e) =>
        e.status === 502 &&
        text.test(e.message) &&
        !e.message.includes("private"),
    );
  }
  await assert.rejects(
    B.build(payload, async () => new Response("secret", { status: 502 })),
    /temporariamente/,
  );
  await assert.rejects(
    B.checkOpenAI(payload, async () =>
      Response.json({ error: { message: "secret" } }, { status: 403 }),
    ),
    /consultar modelos/,
  );
  await assert.rejects(
    B.build(payload, async () => {
      throw new DOMException("secret", "TimeoutError");
    }),
    /demorou/,
  );
});

test("builder blocks recognizable provider mix-ups, masked secrets and session tokens before any outbound request", async () => {
  const B = require("../server/builder.cjs");
  const issue = require("../assets/js/provider-key.js");
  const common = { provider: "openai", prompt: "Teste", consent: true };
  let sent = 0;
  const upstream = async () => {
    sent++;
    throw Error("unexpected request");
  };
  for (const [prefix, hint] of [
    ["AIza", /Google/],
    ["sk-ant-", /Anthropic/],
    ["xai-", /Grok/],
    ["sk-or-", /outro serviço/],
    ["sk-admin-", /administração/],
    ["Bearer ", /somente/],
    ["sk-...a", /mascarada/],
    ["sk-****", /mascarada/],
    ["OPENAI_API_KEY=", /somente/],
  ]) {
    const apiKey = prefix + "example-credential-for-test";
    assert.match(issue("openai", apiKey), hint);
    await assert.rejects(B.checkOpenAI({ ...common, apiKey }, upstream), hint);
    await assert.rejects(B.build({ ...common, apiKey }, upstream), hint);
  }
  assert.equal(sent, 0);
  assert.equal(issue("openai", "sk-proj-" + "example-credential-for-test"), "");
  assert.match(
    issue("gemini", "sk-proj-" + "example-credential-for-test"),
    /OpenAI/,
  );
  assert.equal(issue("gemini", "AIza" + "example-credential-for-test"), "");
});

test("OpenAI 401 diagnostics distinguish credentials, network restrictions and membership without echoing secrets", async () => {
  const B = require("../server/builder.cjs");
  const payload = {
    provider: "openai",
    consent: true,
    apiKey: "temporary-example-for-testing",
  };
  for (const [code, message, pattern] of [
    ["invalid_api_key", "Rejected", /rejeitou a chave/],
    [null, "Incorrect API key provided", /rejeitou a chave/],
    [null, "IP not authorized", /IP de saída/],
    [null, "You must be a member of an organization", /organização/],
    [null, "Other error", /Falha de autenticação/],
  ]) {
    const upstream = async () =>
      Response.json(
        { error: { code, message: message + " " + payload.apiKey } },
        { status: 401 },
      );
    await assert.rejects(
      B.checkOpenAI(payload, upstream),
      (err) =>
        err.status === 502 &&
        pattern.test(err.message) &&
        !err.message.includes(payload.apiKey),
    );
  }
});

test("builder refunds provider rejections across accounts and providers, keeps billable failures and isolates metadata checks", async (t) => {
  let status = 401,
    posts = 0,
    checks = 0;
  const { call, register } = await fixture(t, {}, async (url, opts) => {
    if (opts.method === "GET") {
      checks++;
      assert.equal(
        url,
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite",
      );
      assert.equal(
        opts.headers["x-goog-api-key"],
        "mock-provider-key-for-testing",
      );
      assert.equal(opts.body, undefined);
      return Response.json({
        name: "models/gemini-3.5-flash-lite",
        supportedGenerationMethods: ["generateContent"],
      });
    }
    posts++;
    if (status !== 200)
      return Response.json({ error: { code: "invalid_api_key" } }, { status });
    return Response.json({
      candidates: [{ content: { parts: [{ text: "<h1>Ok</h1>" }] } }],
    });
  });
  const a = await register(),
    b = await register("two@example.test");
  const payload = {
    provider: "gemini",
    apiKey: "mock-provider-key-for-testing",
    prompt: "Teste",
    consent: true,
  };
  const usage = async (cookie) =>
    (await call("builder/usage", undefined, cookie)).data;
  assert.equal((await call("builder/usage")).status, 401);
  assert.equal((await call("builder/check", payload, a.cookie)).status, 200);
  assert.equal(checks, 1);
  assert.equal(
    (await call("builder", { ...payload, prompt: "" }, a.cookie)).status,
    400,
  );
  for (const code of [401, 401, 403, 429, 400]) {
    status = code;
    assert.equal(
      (await call("builder", { ...payload, provider: "openai" }, a.cookie))
        .status,
      502,
    );
  }
  assert.equal(posts, 5);
  assert.equal((await usage(a.cookie)).day.remaining, 5);
  assert.equal((await usage(a.cookie)).month.remaining, 20);
  status = 200;
  assert.equal((await call("builder", payload, a.cookie)).status, 200);
  status = 503;
  assert.equal((await call("builder", payload, a.cookie)).status, 502);
  assert.equal((await usage(a.cookie)).day.remaining, 3);
  assert.equal((await usage(a.cookie)).month.remaining, 18);
  assert.equal((await usage(b.cookie)).day.remaining, 5);
});

test("Gemini check rejects unsupported generation methods and distinguishes invalid keys", async () => {
  const { checkModel } = require("../server/builder.cjs");
  const p = {
    provider: "gemini",
    apiKey: "mock-provider-key-for-testing",
    consent: true,
  };
  await assert.rejects(
    checkModel(p, async () =>
      Response.json({
        name: "models/embed",
        supportedGenerationMethods: ["embedContent"],
      }),
    ),
    /incompatível/,
  );
  await assert.rejects(
    checkModel(p, async () =>
      Response.json(
        { error: { details: [{ reason: "API_KEY_INVALID" }] } },
        { status: 400 },
      ),
    ),
    /recusou a chave/,
  );
});
