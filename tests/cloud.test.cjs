const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { JSDOM, VirtualConsole } = require("jsdom"),
  { IDBFactory } = require("fake-indexeddb"),
  { createServer } = require("../server/index.cjs");
async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlg-cloud-")),
    server = createServer(
      {
        MLG_ACCOUNTS_ENABLED: "true",
        MLG_DATA_DIR: dir,
        PUBLIC_ORIGIN: "http://localhost",
        SECURITY_LOG_ENABLED: "false",
      },
      () => {
        throw Error("No paid calls");
      },
    );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  let cookie = "";
  const idb = new IDBFactory();
  async function boot(storage = {}, device = idb) {
    const dom = new JSDOM("<html><body></body></html>", {
      url: "http://localhost/",
      runScripts: "outside-only",
      pretendToBeVisual: true,
      virtualConsole: new VirtualConsole(),
    });
    t.after(() => dom.window.close());
    const w = dom.window;
    Object.defineProperty(w, "crypto", { value: crypto.webcrypto });
    w.TextEncoder = TextEncoder;
    w.TextDecoder = TextDecoder;
    w.AbortSignal = AbortSignal;
    w.indexedDB = device;
    w.fetch = async (url, options = {}) => {
      const res = await fetch(base + url, {
        ...options,
        headers: {
          ...options.headers,
          Origin: "http://localhost",
          Cookie: cookie,
        },
      });
      if (res.headers.get("set-cookie"))
        cookie = res.headers.get("set-cookie").split(";")[0];
      return res;
    };
    w.URL.createObjectURL = () => "blob:test";
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = () => {};
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new w.Event("close"));
    };
    for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
    for (const f of [
      "storage",
      "credentials",
      "pattern",
      "profile",
      "vault-crypto",
      "quick-access",
      "cloud",
    ])
      w.eval(fs.readFileSync("assets/js/" + f + ".js", "utf8"));
    await w.MLGCloud.ready;
    return w;
  }
  return { server, boot };
}
test("cloud registration enrolls both methods, does not offer login files, persists ciphertext and restores across reload", async (t) => {
  const { server, boot } = await fixture(t),
    w = await boot();
  const d = w.MLGCloud.login("register"),
    f = d.querySelector("form");
  assert.equal(d.querySelectorAll(".mlg-method-tabs button").length, 2);
  f.elements.name.value = "Teste Nuvem";
  f.elements.email.value = "cloud@example.test";
  await f.onsubmit({ preventDefault() {} });
  f.elements.password.value = f.elements.confirm.value = "V7!pR9#m";
  await f.onsubmit({ preventDefault() {} });
  f.elements.pin.value = f.elements.pinConfirm.value = "4829";
  f.elements.recoveryAck.checked = true;
  for (const container of ["[data-pattern]", "[data-confirm-pattern]"])
    for (const n of [1, 2, 5, 9])
      f.querySelector(container + ' [data-point="' + n + '"]').click();
  await f.onsubmit({ preventDefault() {} });
  assert.match(d.textContent, /Conta criada/);
  assert.doesNotMatch(d.textContent, /kit/i);
  const user = w.MLGCloud.user;
  assert.ok(user?.id);
  const registry = JSON.parse(w.localStorage.getItem("mlg.accounts.v2")),
    p = registry.profiles[0];
  assert.ok(p.pinHash && p.patternHash);
  assert.equal(p.pinMode, "both");
  assert.equal(JSON.stringify(p).includes("4829"), false);
  w.MLGStorage.setItem("mlg.notes.v1", "Minha nota secreta 7823");
  await w.MLGCloud.save();
  assert.equal(
    [...Array(w.localStorage.length)]
      .map((_, i) => w.localStorage.getItem(w.localStorage.key(i)))
      .some((s) => s.includes("Minha nota secreta")),
    false,
  );
  const raw = server.identity.store.db
    .prepare("SELECT content FROM vaults WHERE user_id=?")
    .get(user.id).content;
  assert.equal(raw.includes("Minha nota secreta"), false);
  const stored = Object.fromEntries(
    [...Array(w.localStorage.length)].map((_, i) => [
      w.localStorage.key(i),
      w.localStorage.getItem(w.localStorage.key(i)),
    ]),
  );
  const reloaded = await boot(stored);
  assert.equal(reloaded.MLGCloud.user.id, user.id);
  assert.equal(
    reloaded.MLGStorage.getItem("mlg.notes.v1"),
    "Minha nota secreta 7823",
  );
  await reloaded.MLGCloud.mfaSetup();
  const mfa = reloaded.document.querySelector("dialog"),
    form = mfa.querySelector("form");
  assert.equal(mfa.querySelector("[data-current-mfa]").hidden, true);
  form.elements.password.value = "V7!pR9#m";
  await form.onsubmit({ preventDefault() {} });
  assert.match(mfa.textContent, /Leia dentro do Authenticator/);
  assert.match(mfa.textContent, /Inserir chave de configuração/);
  assert.match(mfa.textContent, /câmera ou o Lens/);
  const secret = mfa.querySelector(
    ".mlg-authenticator-manual code",
  ).textContent;
  form.elements.code.value = require("../server/identity-crypto.cjs").totp(
    secret,
  );
  await form.onsubmit({ preventDefault() {} });
  assert.equal(reloaded.MLGCloud.user.mfa, true);
});
test("cloud access offers sign in and registration without an existing browser profile", async (t) => {
  const { boot } = await fixture(t),
    w = await boot(),
    d = w.MLGCloud.login();
  assert.ok(d.querySelector("input[name=email]"));
  assert.ok(d.querySelector("[data-register]"));
  assert.equal(
    d.querySelector("[data-body] h3").textContent,
    "Entre no seu espaço",
  );
  d.querySelector("[data-register]").click();
  assert.equal(d.querySelector("[data-body] h3").textContent, "Crie sua conta");
  d.querySelector(".mlg-method-tabs button").click();
  assert.equal(
    d.querySelector("[data-body] h3").textContent,
    "Entre no seu espaço",
  );
  assert.equal(d.querySelectorAll("[data-auth-pane]").length, 1);
});

test("temporary vault failure preserves an encrypted draft and explicit flush retries it", async (t) => {
  const { server, boot, w } = await registered(t);
  const fetchOK = w.fetch;
  let failed = false;
  w.fetch = async (url, options) => {
    if (url === "/api/vault" && options?.method === "POST" && !failed) {
      failed = true;
      throw Error("offline");
    }
    return fetchOK(url, options);
  };
  w.MLGStorage.setItem("mlg.notes.v1", "draft retained");
  await assert.rejects(w.MLGCloud.save(), /offline/);
  assert.match(
    w.document.getElementById("mlg-sync-status").textContent,
    /Rascunho cifrado/,
  );
  await w.MLGCloud.flush();
  assert.equal(
    w.document.getElementById("mlg-sync-status").dataset.state,
    "saved",
  );
  const row = server.identity.store.db
    .prepare("SELECT content,revision FROM vaults WHERE user_id=?")
    .get(w.MLGCloud.user.id);
  assert.equal(row.revision, 2);
  assert.ok(!row.content.includes("draft retained"));
});

async function registered(t) {
  const { server, boot } = await fixture(t),
    w = await boot();
  await createTestAccount(w);
  return { server, boot, w };
}
async function createTestAccount(w) {
  const d = w.MLGCloud.login("register"),
    f = d.querySelector("form");
  f.elements.name.value = "Retry Test";
  f.elements.email.value = "retry@example.test";
  await f.onsubmit({ preventDefault() {} });
  f.elements.password.value = f.elements.confirm.value = "V7!pR9#mK4$zL8";
  await f.onsubmit({ preventDefault() {} });
  f.elements.pin.value = f.elements.pinConfirm.value = "4829";
  f.elements.recoveryAck.checked = true;
  for (const target of ["[data-pattern]", "[data-confirm-pattern]"])
    for (const n of [1, 2, 5, 9])
      f.querySelector(target + ' [data-point="' + n + '"]').click();
  await f.onsubmit({ preventDefault() {} });
}
test("login and registration offer accounts only even with a legacy registry", async (t) => {
  const { boot } = await fixture(t);
  const w = await boot({
    "mlg.accounts.v2": JSON.stringify({ profiles: [{ id: "legacy" }] }),
  });
  const d = w.MLGCloud.login();
  assert.doesNotMatch(d.textContent, /perfil antigo/i);
  d.querySelector("[data-register]").click();
  assert.doesNotMatch(d.textContent, /perfil antigo/i);
});
test("lost acknowledgement and an unchanged write do not block or duplicate vault revisions", async (t) => {
  const { boot, w } = await registered(t);
  const original = w.fetch;
  w.fetch = async (url, opts) => {
    const response = await original(url, opts);
    if (url === "/api/vault" && opts.method === "POST")
      throw Error("connection reset");
    return response;
  };
  w.MLGStorage.setItem("mlg.notes.v1", "saved once");
  await assert.rejects(w.MLGCloud.flush(), /connection reset/);
  const second = await boot();
  assert.equal(second.MLGStorage.getItem("mlg.notes.v1"), "saved once");
  second.MLGStorage.setItem("mlg.notes.v1", "saved once");
  await second.MLGCloud.flush();
  assert.equal((await second.MLGCloud.api("vault")).revision, 2);
  await second.MLGCloud.resolveConflict();
  assert.equal(second.document.querySelector("[data-recovered]"), null);
});
test("stale offline draft keeps an encrypted copy without blocking later edits", async (t) => {
  const { boot, w } = await registered(t);
  const parallel = await boot();
  parallel.MLGStorage.setItem("mlg.notes.v1", "version in account");
  await parallel.MLGCloud.flush();
  w.fetch = async () => {
    throw Error("offline");
  };
  w.MLGStorage.setItem("mlg.notes.v1", "local draft");
  await assert.rejects(w.MLGCloud.flush(), /offline/);
  const next = await boot();
  assert.equal(next.MLGStorage.getItem("mlg.notes.v1"), "version in account");
  assert.equal(
    next.document.querySelector("#mlg-sync-status[data-state=error]"),
    null,
  );
  await next.MLGCloud.resolveConflict();
  assert.ok(next.document.querySelector("[data-recovered]"));
  assert.doesNotMatch(next.document.body.textContent, /local draft/);
  next.MLGStorage.setItem("mlg.notes.v1", "edit after recovery");
  await next.MLGCloud.flush();
  assert.equal(
    (await boot()).MLGStorage.getItem("mlg.notes.v1"),
    "edit after recovery",
  );
});

test("simultaneous conflicting writes still require a choice before overwriting the account", async (t) => {
  const { boot, w } = await registered(t);
  const parallel = await boot();
  parallel.MLGStorage.setItem("mlg.notes.v1", "first write");
  await parallel.MLGCloud.flush();
  w.MLGStorage.setItem("mlg.notes.v1", "concurrent write");
  await assert.rejects(w.MLGCloud.flush(), (e) => e.status === 409);
  assert.equal((await w.MLGCloud.api("vault")).revision, 2);
  await w.MLGCloud.resolveConflict();
  const keep = [...w.document.querySelectorAll("button")].find((b) =>
    b.textContent.startsWith("Manter alterações"),
  );
  assert.ok(keep);
  await keep.onclick();
  assert.equal(
    (await boot()).MLGStorage.getItem("mlg.notes.v1"),
    "concurrent write",
  );
});

test("old device upgrades once, and a clean browser signs in with just email and password", async (t) => {
  const { server, boot, w } = await registered(t);
  w.MLGStorage.setItem("mlg.notes.v1", "shared note");
  await w.MLGCloud.flush();
  const db = server.identity.store.db;
  db.prepare("DELETE FROM recovery_keys WHERE user_id=?").run(
    w.MLGCloud.user.id,
  );
  const unlinked = await boot({}, new IDBFactory());
  assert.equal(unlinked.MLGCloud.hasKey, false);
  assert.equal(unlinked.MLGCloud.waiting, true);
  assert.equal(unlinked.MLGCloud.user.id, w.MLGCloud.user.id);
  assert.doesNotMatch(
    unlinked.document.body.textContent,
    /navegador original|Abra o MLG|Sincronização indisponível/,
  );
  assert.equal(unlinked.document.querySelectorAll("dialog").length, 1);
  assert.equal(unlinked.document.querySelector("input[type=password]"), null);
  const before = db.prepare("SELECT revision,content FROM vaults").get();
  const original = await boot();
  assert.equal(original.MLGCloud.user.recovery.assisted, true);
  await unlinked.document.querySelector("[data-check]").onclick();
  assert.equal(unlinked.MLGCloud.waiting, false);
  assert.equal(unlinked.MLGCloud.hasKey, true);
  assert.equal(unlinked.MLGStorage.getItem("mlg.notes.v1"), "shared note");
  assert.deepEqual(
    db.prepare("SELECT revision,content FROM vaults").get(),
    before,
  );
  assert.equal(original.MLGStorage.getItem("mlg.notes.v1"), "shared note");
  await original.MLGCloud.api("auth/logout", {});
  const second = await boot({}, new IDBFactory());
  assert.equal(second.MLGCloud.user, null);
  const d = second.MLGCloud.login(),
    form = d.querySelector("form");
  assert.equal(form.querySelector("input[type=file]"), null);
  assert.doesNotMatch(form.textContent, /kit/i);
  form.elements.email.value = "retry@example.test";
  form.elements.password.value = "V7!pR9#mK4$zL8";
  await form.onsubmit({ preventDefault() {} });
  assert.equal(second.MLGStorage.getItem("mlg.notes.v1"), "shared note");
  assert.equal(second.MLGCloud.user.id, w.MLGCloud.user.id);
});
test("pending login is authenticated, stops on session revocation and cannot replace a vault", async (t) => {
  const { server, boot, w } = await registered(t);
  const db = server.identity.store.db;
  const before = db.prepare("SELECT revision,content FROM vaults").get();
  db.prepare("DELETE FROM recovery_keys WHERE user_id=?").run(
    w.MLGCloud.user.id,
  );
  await w.MLGCloud.api("auth/logout", {});
  const mobile = await boot({}, new IDBFactory());
  const form = mobile.MLGCloud.login().querySelector("form");
  form.elements.email.value = "retry@example.test";
  form.elements.password.value = "V7!pR9#mK4$zL8";
  await form.onsubmit({ preventDefault() {} });
  assert.equal(mobile.MLGCloud.user.id, w.MLGCloud.user.id);
  assert.equal(mobile.MLGCloud.waiting, true);
  assert.equal(mobile.document.querySelector("input[type=password]"), null);
  const panel = mobile.MLGCloud.login();
  assert.equal(mobile.document.querySelectorAll("dialog").length, 1);
  await mobile.MLGCloud.save();
  await w.MLGCloud.api("auth/logout", {});
  await panel.querySelector("[data-check]").onclick();
  assert.equal(mobile.MLGCloud.user, null);
  assert.equal(mobile.MLGCloud.hasKey, false);
  assert.equal(mobile.MLGCloud.waiting, false);
  assert.deepEqual(
    db.prepare("SELECT revision,content FROM vaults").get(),
    before,
  );
});

test("first sign-in sets both unlock methods once and restores them on another device", async (t) => {
  const { server, boot, w } = await registered(t);
  const db = server.identity.store.db;
  const { id, publicKey } = w.MLGCloud.user;
  const initial = await w.MLGVaultCrypto.encrypt(
    publicKey,
    {
      profile: { name: "Demo", salt: "test", needsQuickAccess: true },
      storage: {},
    },
    id,
  );
  db.prepare("UPDATE vaults SET content=? WHERE user_id=?").run(
    JSON.stringify(initial),
    id,
  );
  await w.MLGCloud.api("auth/logout", {});
  const mobile = await boot({}, new IDBFactory());
  const form = mobile.MLGCloud.login().querySelector("form");
  form.elements.email.value = "retry@example.test";
  form.elements.password.value = "V7!pR9#mK4$zL8";
  const login = form.onsubmit({ preventDefault() {} });
  for (
    let i = 0;
    i < 200 && !mobile.document.querySelector(".mlg-pin-dialog");
    i++
  )
    await new Promise((r) => setTimeout(r, 20));
  const first = mobile.document.querySelector(".mlg-pin-dialog form");
  assert.ok(first);
  first.elements.pin.value = first.elements.confirm.value = "4829";
  for (const sel of ["[data-pattern]", "[data-repeat]"])
    for (const n of [1, 2, 5, 9])
      first.querySelector(sel + ' [data-point="' + n + '"]').click();
  await first.onsubmit({ preventDefault() {} });
  await login;
  const p = JSON.parse(mobile.localStorage.getItem("mlg.accounts.v2"))
    .profiles[0];
  assert.ok(p.pinHash && p.patternHash && !p.needsQuickAccess);
  const fresh = await boot({}, new IDBFactory());
  assert.equal(fresh.document.querySelector("dialog"), null);
  assert.deepEqual(
    JSON.parse(fresh.localStorage.getItem("mlg.accounts.v2")).profiles[0],
    p,
  );
});

test("optional encrypted profile backup restores to a fresh account after deletion without keys or identity", async (t) => {
  const { boot, w } = await registered(t);
  const old = w.MLGCloud.user.id;
  w.MLGStorage.setItem("mlg.notes.v1", "saved user data");
  w.MLGStorage.setItem("mlg.aiKeys", "connection secret");
  w.MLGStorage.setItem(
    "financialControlState",
    JSON.stringify({ months: [1, 2] }),
  );
  await w.MLGCloud.flush();
  let file;
  w.URL.createObjectURL = (blob) => {
    file = blob;
    return "blob:test";
  };
  const exportForm = w.MLGCloud.backupDialog().querySelector("form");
  exportForm.elements.filePassword.value = exportForm.elements.confirm.value =
    "file-only-test-1";
  await exportForm.onsubmit({ preventDefault() {} });
  const text = await new Promise((resolve) => {
    const reader = new w.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(file);
  });
  assert.doesNotMatch(text, /saved user data|connection secret/);
  const packet = JSON.parse(text);
  await assert.rejects(w.MLGVaultCrypto.openBackup(packet, "wrong-password"));
  const content = await w.MLGVaultCrypto.openBackup(packet, "file-only-test-1");
  assert.doesNotMatch(
    JSON.stringify(content),
    /connection secret|pinHash|patternHash|passwordHash|privateKey|retry@example/,
  );
  await w.MLGCloud.api("auth/delete", {
    password: "V7!pR9#mK4$zL8",
    confirm: "EXCLUIR CONTA",
    code: "",
  });
  const fresh = await boot({}, new IDBFactory());
  await createTestAccount(fresh);
  const newId = fresh.MLGCloud.user.id;
  assert.notEqual(newId, old);
  const form = fresh.MLGCloud.backupDialog(true).querySelector("form");
  Object.defineProperty(form.elements.file, "files", {
    value: [{ text: async () => text, size: text.length }],
  });
  form.elements.filePassword.value = "file-only-test-1";
  form.elements.confirm.value = "RESTAURAR";
  await form.onsubmit({ preventDefault() {} });
  const restored = await boot({}, new IDBFactory());
  assert.equal(restored.MLGCloud.user.id, newId);
  assert.equal(restored.MLGStorage.getItem("mlg.notes.v1"), "saved user data");
  assert.equal(
    restored.MLGStorage.getItem("financialControlState"),
    JSON.stringify({ months: [1, 2] }),
  );
  assert.equal(restored.MLGStorage.getItem("mlg.aiKeys"), null);
});
