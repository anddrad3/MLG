/* The server seals each account key at rest. Transfer only over authenticated HTTPS. */
(() => {
  const V = window.MLGVaultCrypto,
    REG = "mlg.accounts.v2";
  let legacyServer = false,
    enabled = true,
    user = null,
    privateKey = null,
    revision = 0,
    baseline = null,
    timer = null,
    saving = false,
    dirty = false,
    unsaved = false,
    conflict = false,
    hydrating = false;
  const api = async (path, payload) => {
    if (path === "vault" && payload && user)
      payload = { ...payload, accountId: user.id };
    const response = await fetch("/api/" + path, {
      method: payload === undefined ? "GET" : "POST",
      credentials: "same-origin",
      headers:
        payload === undefined ? {} : { "Content-Type": "application/json" },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      signal: AbortSignal.timeout(45000),
    });
    const data = await response.json();
    if (!response.ok)
      throw Object.assign(Error(data.error || "Não foi possível concluir."), {
        status: response.status,
      });
    return data;
  };
  function deviceKey(id, value, expected) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("mlg-device-keys", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("keys");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction(
            "keys",
            value === undefined ? "readonly" : "readwrite",
          ),
          store = tx.objectStore("keys"),
          op =
            value === undefined || expected
              ? store.get(id)
              : store.put(value, id);
        let result;
        op.onsuccess = () => {
          result = op.result;
          // Another tab may already have written a newer draft.
          if (expected && result?.envelope?.ciphertext === expected.ciphertext)
            store.delete(id);
        };
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
  }
  const registry = () => {
    try {
      return (
        JSON.parse(localStorage.getItem(REG)) || {
          version: 2,
          profiles: [],
          legacyOwner: null,
        }
      );
    } catch {
      return { version: 2, profiles: [], legacyOwner: null };
    }
  };
  function localProfile() {
    return registry().profiles.find((p) => p.id === user?.id);
  }
  function emit(state, message = "") {
    window.dispatchEvent(
      new CustomEvent("mlg-sync-state", { detail: { state, message } }),
    );
    let el = document.getElementById("mlg-sync-status");
    if (!el) {
      el = document.createElement("output");
      el.id = "mlg-sync-status";
      el.setAttribute("aria-live", "polite");
      document.body?.append(el);
    }
    el.textContent = message;
    el.dataset.state = state;
    if (state === "error")
      el.onclick = () => (user && privateKey ? resolveConflict() : login());
    else el.onclick = null;
  }
  const snapshot = () => ({
    profile: localProfile(),
    storage: MLGStorage.snapshot(),
  });
  const sameData = (a, b) =>
    ["profile", "storage"].every((part) => {
      const x = a?.[part] || {},
        y = b?.[part] || {};
      return (
        Object.keys(x).length === Object.keys(y).length &&
        Object.keys(x).every(
          (k) =>
            Object.hasOwn(y, k) &&
            (x[k] === y[k] ||
              (typeof x[k] === "object" &&
                JSON.stringify(x[k]) === JSON.stringify(y[k]))),
        )
      );
    });
  async function matchesRemote(local, remote) {
    if (!remote.envelope) return false;
    if (local.envelope.ciphertext === remote.envelope.ciphertext) return true;
    const data = await V.decrypt(privateKey, remote.envelope, user.id);
    try {
      return sameData(
        await V.decrypt(privateKey, local.envelope, user.id),
        data,
      );
    } catch {
      return false;
    }
  }
  async function archive(draft) {
    await deviceKey("recovered:" + user.id, { ...draft, at: Date.now() });
  }
  // An account provisioned without a device has no default PIN or pattern.
  // Commit both in one revision before binding any of its data to the browser.
  async function firstAccess(data) {
    if (!window.MLGQuickAccess && document.readyState !== "complete")
      await new Promise((resolve) =>
        document.addEventListener("DOMContentLoaded", resolve, { once: true }),
      );
    const account = user,
      base = revision;
    return new Promise((resolve, reject) => {
      const d = MLGQuickAccess.setup(data.profile, pinHash, async (next) => {
        if (user !== account) throw Error("A sessão mudou. Entre novamente.");
        const { needsQuickAccess, ...profile } = next;
        const envelope = await V.encrypt(
          account.publicKey,
          { ...data, profile },
          account.id,
        );
        try {
          const saved = await api("vault", { revision: base, envelope });
          revision = saved.revision;
          data.profile = profile;
          resolve();
        } catch (error) {
          if (error.status === 409)
            throw Error(
              "A configuração mudou em outro dispositivo. Recarregue para usar a versão salva.",
            );
          throw error;
        }
      });
      d.querySelector("h2").textContent = "Primeiro acesso";
      d.querySelector("p").textContent =
        "Escolha um PIN e um desenho para desbloquear seus aplicativos. Depois, use qualquer um dos dois.";
      const exit = d.querySelector("[data-cancel]");
      exit.textContent = "Sair da conta";
      d.oncancel = (e) => e.preventDefault();
      exit.onclick = async () => {
        if (d.querySelector(".mlg-primary").disabled) return;
        exit.disabled = true;
        try {
          await api("auth/logout", {});
          user = null;
          sessionStorage.clear();
          d.close();
          reject(Error("Você saiu da conta."));
          location.href = "/";
        } catch {
          exit.disabled = false;
          d.querySelector("[role=status]").textContent =
            "Confira a conexão para sair.";
        }
      };
    });
  }
  async function readVault() {
    const result = await api("vault");
    if (result.accountId && result.accountId !== user.id)
      throw Object.assign(Error("A sessão mudou."), { status: 401 });
    return result;
  }
  async function hydrate(fallback) {
    hydrating = true;
    try {
      let result = await readVault();
      const id = "pending:" + user.id;
      const pending = await deviceKey(id);
      if (pending) {
        if (pending.revision === result.revision) {
          try {
            const saved = await api("vault", pending);
            result = { envelope: pending.envelope, revision: saved.revision };
          } catch (error) {
            if (error.status !== 409) throw error;
            result = await readVault();
          }
        }
        // A lost acknowledgement is common when switching pages. Never replay
        // an older revision over the account or lock future saves on startup.
        if (!(await matchesRemote(pending, result))) await archive(pending);
        await deviceKey(id, null, pending.envelope);
      }
      revision = result.revision;
      const data = result.envelope
        ? await V.decrypt(privateKey, result.envelope, user.id)
        : fallback;
      if (!data?.profile)
        throw Error(
          "A conta ainda não terminou de salvar os dados. Tente novamente em instantes.",
        );
      if (data.profile.needsQuickAccess === true) await firstAccess(data);
      conflict = dirty = unsaved = false;
      const p = {
        ...data.profile,
        id: user.id,
        cloud: true,
        email: user.email,
        name: data.profile.name || user.name,
      };
      const r = registry(),
        i = r.profiles.findIndex((x) => x.id === user.id);
      if (i < 0) r.profiles.push(p);
      else r.profiles[i] = p;
      localStorage.setItem(REG, JSON.stringify(r));
      MLGStorage.bind(p.id, r.legacyOwner);
      for (const key of MLGStorage.allowedKeys) {
        if (Object.hasOwn(data.storage || {}, key))
          MLGStorage.setItem(key, String(data.storage[key]));
        else MLGStorage.removeItem(key);
      }
      localStorage.setItem("mlg.lastProfile", p.id);
      sessionStorage.setItem("mlg.activeProfile", p.id);
      sessionStorage.setItem("mlg.unlocked", p.salt);
      sessionStorage.setItem("mlg.lastActive", String(Date.now()));
      baseline = result.envelope ? snapshot() : null;
      if (!result.envelope) {
        await save();
      }
      return p;
    } finally {
      hydrating = false;
    }
  }
  async function save() {
    if (
      !enabled ||
      !user ||
      !privateKey ||
      conflict ||
      MLGStorage.activeId !== user.id
    )
      return;
    if (saving) {
      dirty = true;
      return;
    }
    dirty = false;
    const data = snapshot();
    if (!unsaved && baseline && sameData(data, baseline)) return;
    saving = true;
    emit("saving", "Salvando com criptografia…");
    try {
      const id = "pending:" + user.id;
      const envelope = await V.encrypt(user.publicKey, data, user.id);
      const draft = { revision, envelope };
      await deviceKey(id, draft);
      try {
        const result = await api("vault", draft);
        revision = result.revision;
      } catch (error) {
        if (error.status !== 409) throw error;
        const current = await readVault();
        if (!(await matchesRemote(draft, current))) throw error;
        revision = current.revision;
      }
      baseline = data;
      await deviceKey(id, null, envelope);
      unsaved = false;
      emit("saved", "");
    } catch (e) {
      unsaved = true;
      if (e.status === 409) conflict = true;
      emit(
        "error",
        e.status === 409
          ? "Alterações simultâneas. Clique para escolher qual versão manter."
          : "Rascunho cifrado preservado neste aparelho. " + e.message,
      );
      throw e;
    } finally {
      saving = false;
      if (dirty && !conflict) schedule();
    }
  }
  function schedule() {
    if (!privateKey || !user || hydrating) return;
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => save().catch(() => {}), 100);
  }
  async function flush() {
    clearTimeout(timer);
    while (saving) await new Promise((resolve) => setTimeout(resolve, 25));
    if (conflict)
      throw Error(
        "Resolva o conflito de sincronização no perfil antes de sair.",
      );
    if (dirty || unsaved) await save();
    while (saving) await new Promise((resolve) => setTimeout(resolve, 25));
  }
  function portableData(data) {
    const profile = {},
      storage = {};
    for (const key of [
      "photo",
      "name",
      "bio",
      "presence",
      "message",
      "emoji",
    ]) {
      if (typeof data.profile?.[key] === "string")
        profile[key] = data.profile[key];
    }
    for (const key of MLGStorage.allowedKeys) {
      if (key !== "mlg.aiKeys" && typeof data.storage?.[key] === "string")
        storage[key] = data.storage[key];
    }
    return { profile, storage, exportedAt: new Date().toISOString() };
  }
  function restoredData(data, destination) {
    if (
      !data?.profile ||
      !data?.storage ||
      typeof data.storage !== "object" ||
      Array.isArray(data.storage)
    )
      throw Error("Conteúdo do backup inválido.");
    const { profile, storage } = portableData(data);
    if (
      profile.photo &&
      !/^data:image\/(jpeg|webp|png|gif);base64,[a-z0-9+/]+=*$/i.test(
        profile.photo,
      )
    )
      throw Error("Foto inválida no backup.");
    if (profile.name) profile.name = profile.name.trim().slice(0, 60);
    if (profile.bio) profile.bio = profile.bio.slice(0, 240);
    if (profile.message) profile.message = profile.message.slice(0, 120);
    if (profile.emoji) profile.emoji = MLGProfile.normalizeEmoji(profile.emoji);
    if (!Object.hasOwn(MLGProfile.statuses, profile.presence))
      delete profile.presence;
    for (const key of [
      "financialControlState",
      "mlg.appColors",
      "mlg.wallpaper",
      "mlg.integrations",
      "mlg.customApps",
      "homeApps",
      "trashApps",
      "mlg.mobileOrder",
    ]) {
      if (!Object.hasOwn(storage, key)) continue;
      const value = JSON.parse(storage[key]);
      const list = [
        "mlg.integrations",
        "mlg.customApps",
        "homeApps",
        "trashApps",
        "mlg.mobileOrder",
      ].includes(key);
      if (!value || typeof value !== "object" || Array.isArray(value) !== list)
        throw Error("Formato de dados incompatível.");
      if (key === "mlg.customApps")
        storage[key] = JSON.stringify(
          value.map((app) => ({ ...app, grants: [] })),
        );
    }
    // Never move secrets or grant an imported app access to existing tokens.
    if (destination.storage["mlg.aiKeys"]) {
      const keys = JSON.parse(destination.storage["mlg.aiKeys"]);
      if (
        destination.storage["mlg.integrations"] !== storage["mlg.integrations"]
      )
        delete keys.integrationTokens;
      storage["mlg.aiKeys"] = JSON.stringify(keys);
    }
    return { profile: { ...destination.profile, ...profile }, storage };
  }
  function backupDialog(restore = false, source = null) {
    const account = user.id;
    const d = modal(restore ? "Restaurar meus dados" : "Backup opcional");
    const body = d.querySelector("[data-body]"),
      form = d.querySelector("form");
    body.innerHTML =
      (restore
        ? '<p>Use apenas um arquivo que você criou. A restauração substitui as finanças, notas, apps e preferências desta conta. Suas credenciais de acesso são mantidas. Reconecte as integrações e revise as permissões dos apps.</p><label>Backup do MLG<input name="file" type="file" accept=".json,application/json" required></label>'
        : "<p>O MLG já salva seus dados na conta. Este arquivo permite restaurar seus dados em outra conta, mesmo depois de excluir a original. Ele não inclui credenciais de acesso, chaves de IA ou tokens de integração.</p><p>Guarde a senha do arquivo. Sem ela, não será possível abrir a cópia.</p>") +
      '<label>Senha do arquivo<input type="password" autocomplete="off" name="filePassword" minlength="10" maxlength="128" required placeholder="Pelo menos 10 caracteres"></label>' +
      (restore
        ? '<label>Digite RESTAURAR para substituir os dados<input name="confirm" required autocomplete="off"></label><button class="mlg-primary">Restaurar dados</button>'
        : '<label>Repita a senha do arquivo<input name="confirm" type="password" autocomplete="off" maxlength="128" required></label><button class="mlg-primary">Baixar backup cifrado</button>');
    eyes(body);
    const b = body.querySelector(".mlg-primary"),
      msg = d.querySelector("[data-error]");
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (b.disabled) return;
      b.disabled = true;
      msg.textContent = "";
      try {
        const password = form.elements.filePassword.value,
          confirm = form.elements.confirm.value;
        if (account !== user?.id || MLGStorage.activeId !== account)
          throw Error("Entre novamente.");
        if (!restore) {
          if (password !== confirm)
            throw Error("As senhas do arquivo são diferentes.");
          const packet = await V.sealBackup(
            portableData(source || snapshot()),
            password,
          );
          if (d.open)
            download(
              packet,
              "MLG-backup-" + new Date().toISOString().slice(0, 10) + ".json",
            );
          d.close();
          return;
        }
        if (confirm !== "RESTAURAR")
          throw Error("Digite RESTAURAR para confirmar.");
        const file = form.elements.file.files[0];
        if (!file || file.size > 7.1e6)
          throw Error("Escolha um arquivo do MLG de até 7 MB.");
        const recovered = await V.openBackup(
          JSON.parse(await file.text()),
          password,
        );
        await flush();
        const current = snapshot(),
          next = restoredData(recovered, current),
          expected = revision;
        const envelope = await V.encrypt(user.publicKey, next, account);
        if (
          !d.open ||
          account !== user?.id ||
          expected !== revision ||
          !sameData(current, snapshot())
        )
          throw Error("Os dados mudaram. Confira a conta e tente novamente.");
        await archive({
          revision: expected,
          envelope: await V.encrypt(user.publicKey, current, account),
        });
        await api("vault", { revision: expected, envelope });
        location.reload();
      } catch (err) {
        msg.textContent =
          err instanceof SyntaxError
            ? "Arquivo de backup inválido."
            : err.message;
      } finally {
        b.disabled = false;
      }
    };
    return d;
  }
  async function resolveConflict() {
    const d = modal("Sincronização da conta"),
      body = d.querySelector("[data-body]"),
      account = user.id;
    body.innerHTML =
      '<p data-info></p><button type="button" data-backup>Baixar cópia atual</button>';
    const error = d.querySelector("[data-error]");
    body.querySelector("[data-info]").textContent = conflict
      ? "Outro aparelho alterou os dados. Escolha a versão que ficará na conta. A outra será guardada cifrada neste aparelho."
      : user.recovery?.assisted
        ? "Sincronização ativa. Você pode entrar em outro dispositivo com seu e-mail e sua senha. O backup é opcional."
        : "A sincronização entre dispositivos está pendente. Reabra o MLG neste navegador. Se necessário, abra Recuperação por e-mail no perfil.";
    const backup = body.querySelector("[data-backup]");
    backup.textContent = "Baixar backup cifrado";
    backup.onclick = () => backupDialog();
    if (!conflict) {
      const restore = document.createElement("button");
      restore.type = "button";
      restore.textContent = "Restaurar backup";
      restore.onclick = () => backupDialog(true);
      body.append(restore);
    }
    try {
      const recovered = await deviceKey("recovered:" + account);
      if (recovered && account === user?.id) {
        const copy = document.createElement("button");
        copy.type = "button";
        copy.dataset.recovered = "";
        copy.textContent =
          "Baixar última cópia divergente · " +
          new Date(recovered.at).toLocaleString("pt-BR");
        copy.onclick = async () => {
          try {
            backupDialog(
              false,
              await V.decrypt(privateKey, recovered.envelope, account),
            );
          } catch {
            error.textContent = "Não foi possível abrir a cópia nesta conta.";
          }
        };
        body.append(copy);
      }
      if (!conflict) return;
      const remote = await readVault();
      for (const source of ["server", "local"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent =
          source === "server"
            ? "Usar versão da conta"
            : "Manter alterações deste aparelho";
        body.append(button);
        button.onclick = async () => {
          if (account !== user?.id || !conflict) return;
          body.querySelectorAll("button").forEach((b) => (b.disabled = true));
          try {
            if (source === "server") {
              await archive({
                revision,
                envelope: await V.encrypt(user.publicKey, snapshot(), account),
              });
              const pending = await deviceKey("pending:" + account);
              if (pending?.revision === revision)
                await deviceKey("pending:" + account, null, pending.envelope);
              await hydrate();
            } else {
              await archive(remote);
              revision = remote.revision;
              conflict = false;
              await flush();
            }
            location.reload();
          } catch (e) {
            error.textContent = e.message;
            body
              .querySelectorAll("button")
              .forEach((b) => (b.disabled = false));
          }
        };
      }
    } catch (e) {
      error.textContent = e.message;
    }
  }
  function download(value, name) {
    const url = URL.createObjectURL(
        new Blob([JSON.stringify(value, null, 2)], {
          type: "application/json",
        }),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function modal(title) {
    const d = document.createElement("dialog");
    d.className = "mlg-dialog mlg-auth-gate mlg-cloud-modal";
    d.innerHTML =
      '<form class="mlg-account-form"><header><a href="/" class="mlg-auth-brand"><img src="/assets/logo.png" alt=""><span>Mlg.<small>my life graphs</small></span></a><button type="button" data-close aria-label="Fechar">×</button></header><div class="mlg-cloud-columns"><aside><span>SEU ESPAÇO, EM TODO LUGAR</span><h2></h2><p>Uma conta para organizar, criar e conectar. Seus dados privados são cifrados antes de sair deste aparelho.</p><small>Confirme seu e-mail para recuperar o acesso. Seus dados e preferências ficam salvos na conta, com recuperação protegida pelo servidor.</small></aside><section data-body></section></div><p role="status" data-error></p></form>';
    d.querySelector("h2").textContent = title;
    d.querySelector("[data-close]").onclick = () => d.close();
    d.addEventListener("close", () => d.remove(), { once: true });
    document.body.append(d);
    d.showModal();
    return d;
  }
  function eyes(container) {
    container.querySelectorAll("input[type=password]").forEach((input) => {
      if (input.parentElement.classList.contains("mlg-secret-field")) return;
      const span = document.createElement("span");
      span.className = "mlg-secret-field";
      input.before(span);
      span.append(input);
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = '<i class="fa-solid fa-eye" aria-hidden="true"></i>';
      b.setAttribute("aria-label", "Mostrar senha ou PIN");
      b.onclick = () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        b.innerHTML = show
          ? '<i class="fa-solid fa-eye-slash" aria-hidden="true"></i>'
          : '<i class="fa-solid fa-eye" aria-hidden="true"></i>';
        b.setAttribute(
          "aria-label",
          show ? "Ocultar senha ou PIN" : "Mostrar senha ou PIN",
        );
      };
      span.append(b);
    });
  }
  function strength(input, el) {
    const render = () => {
      const v = MLGCredentials.inspect(input.value);
      el.replaceChildren();
      const meter = document.createElement("meter");
      meter.min = 0;
      meter.max = 3;
      meter.low = 1.5;
      meter.high = 2.5;
      meter.optimum = 3;
      meter.value = v.score;
      const text = document.createElement("small");
      text.textContent = v.label + " · " + v.message;
      el.append(meter, text);
    };
    input.addEventListener("input", render);
    render();
  }
  async function pinHash(value, salt) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(value),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    return btoa(
      String.fromCharCode(
        ...new Uint8Array(
          await crypto.subtle.deriveBits(
            {
              name: "PBKDF2",
              salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)),
              iterations: 310000,
              hash: "SHA-256",
            },
            key,
            256,
          ),
        ),
      ),
    );
  }
  const salt = () =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  // An authenticated session can predate cross-device key enrollment.
  // Never create a replacement profile or write to the vault in that state.
  let waiting = false,
    panel = null,
    retryTimer,
    checking = false,
    delay = 5000;
  async function matchesAccount(key, account) {
    if (!key) return false;
    try {
      const { x, y } = await crypto.subtle.exportKey("jwk", key);
      return x === account.publicKey.x && y === account.publicKey.y;
    } catch {
      return false;
    }
  }
  async function enrollDevice(account, key) {
    try {
      account.recovery = await api("auth/sync-device", {
        accountId: account.id,
        privateKey: await V.exportPrivate(key),
      });
      clearTimeout(retryTimer);
    } catch {
      if (user !== account || privateKey !== key) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (user === account && privateKey === key) enrollDevice(account, key);
      }, 240000);
    }
  }
  async function openAccount(account) {
    user = account;
    privateKey = null;
    let key = await deviceKey(account.id);
    if (!(await matchesAccount(key, account))) {
      let remote;
      try {
        remote = await api("auth/device-key");
      } catch (error) {
        if (error.status !== 409) throw error;
        return false;
      }
      if (remote.accountId && remote.accountId !== account.id)
        throw Object.assign(Error("A sessão mudou."), { status: 401 });
      key = await V.importPrivate(remote.privateKey);
      if (!(await matchesAccount(key, account)))
        throw Error("Chave da conta inválida.");
      await deviceKey(account.id, key);
    }
    privateKey = key;
    try {
      await hydrate();
    } catch (err) {
      privateKey = null;
      throw err;
    }
    waiting = false;
    if (!account.recovery?.assisted) await enrollDevice(account, key);
    return true;
  }
  function scheduleCheck() {
    clearTimeout(retryTimer);
    if (!waiting || document.hidden || checking) return;
    retryTimer = setTimeout(checkAccount, delay);
    delay = Math.min(60000, delay * 2);
  }
  async function checkAccount(event) {
    if (!waiting || checking || document.hidden) return;
    checking = true;
    clearTimeout(retryTimer);
    const button = panel?.querySelector("[data-check]"),
      status = panel?.querySelector("[data-error]");
    if (button) button.disabled = true;
    if (status) status.textContent = "";
    try {
      const current = (await api("auth/session")).user;
      if (!waiting) return;
      if (!current || current.id !== user.id)
        throw Object.assign(Error("A sessão mudou."), { status: 401 });
      if (current.recovery?.assisted && (await openAccount(current))) {
        panel?.close();
        location.reload();
        return;
      }
      if (status && event?.type === "click")
        status.textContent = "A chave ainda não está disponível.";
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        waiting = false;
        user = null;
        panel?.close();
        location.reload();
      } else if (status) {
        status.textContent =
          "Não foi possível consultar a conta agora. Vamos tentar novamente.";
      }
    } finally {
      checking = false;
      if (button) button.disabled = false;
      scheduleCheck();
    }
  }
  for (const event of ["online", "focus"])
    window.addEventListener(event, checkAccount);
  document.addEventListener("visibilitychange", () =>
    document.hidden ? waiting && clearTimeout(retryTimer) : checkAccount(),
  );
  function accountPanel() {
    if (panel?.open) return panel;
    waiting = true;
    scheduleCheck();
    const d = (panel = modal("Minha conta"));
    d.querySelector("[data-body]").innerHTML =
      '<h3></h3><p>Você entrou na conta. Seus dados estão salvos, mas a chave que protege o histórico ainda está só no dispositivo de cadastro.</p><p>Assim que a chave estiver disponível na conta, seus dados vão abrir automaticamente.</p><button type="button" class="mlg-primary" data-check>Verificar agora</button><button type="button" data-signout>Sair da conta</button>';
    d.querySelector("h3").textContent = "Olá, " + user.name;
    d.querySelector("[data-check]").onclick = checkAccount;
    d.querySelector("[data-signout]").onclick = async () => {
      try {
        await window.MLGCloud.logout();
        d.close();
      } catch {
        d.querySelector("[data-error]").textContent =
          "Não foi possível sair. Confira a conexão.";
      }
    };
    d.addEventListener(
      "close",
      () => {
        if (panel === d) panel = null;
      },
      { once: true },
    );
    return d;
  }
  function login(initial = "login") {
    if (waiting) return accountPanel();
    const d = modal("Bem-vindo ao seu MLG."),
      form = d.querySelector("form"),
      body = d.querySelector("[data-body]"),
      error = d.querySelector("[data-error]");
    let adminClaim =
        new URLSearchParams(location.hash.slice(1)).get("admin-claim") || "",
      mode = adminClaim ? "register" : initial,
      pattern,
      confirmPattern,
      photo,
      pendingMfa = null,
      qrTimer = null,
      step = 1;
    const modeTabs = document.createElement("div");
    modeTabs.className = "mlg-method-tabs";
    const signIn = document.createElement("button"),
      signUp = document.createElement("button");
    signIn.type = signUp.type = "button";
    signIn.textContent = "Entrar";
    signUp.textContent = "Criar conta";
    signIn.onclick = () => {
      mode = "login";
      render();
    };
    signUp.onclick = () => {
      mode = "register";
      render();
    };
    modeTabs.append(signIn, signUp);
    const pane = document.createElement("div");
    pane.dataset.authPane = "";
    body.before(pane);
    pane.append(modeTabs, body);
    const clear = () => {
      clearInterval(qrTimer);
      qrTimer = null;
    };
    d.addEventListener("close", clear);
    function render() {
      clear();
      pendingMfa = null;
      error.textContent = "";
      form.onsubmit = null;
      signIn.setAttribute("aria-pressed", String(mode === "login"));
      signUp.setAttribute("aria-pressed", String(mode === "register"));
      if (mode === "register") {
        body.innerHTML =
          '<div class="mlg-auth-heading"><h3>Crie sua conta</h3><p data-step>1 de 3 · Identidade</p></div><fieldset data-step-one><label>Nome<input name="name" minlength="2" maxlength="60" required autocomplete="name"></label><label>E-mail<input name="email" type="email" required autocomplete="email"></label><div data-photo></div></fieldset><fieldset data-step-two hidden disabled><label>Senha · média ou forte<input name="password" type="password" minlength="8" maxlength="128" required autocomplete="new-password"></label><label>Repita a senha<input name="confirm" type="password" required autocomplete="new-password"></label><div data-strength></div><button type="button" data-suggest>Sugerir senha</button></fieldset><fieldset data-step-three hidden disabled><p>Cadastre os dois. Ao abrir um app, escolha qual usar.</p><div class="mlg-two"><label>PIN · 4 dígitos<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required></label><label>Repita o PIN<input name="pinConfirm" type="password" inputmode="numeric" maxlength="4" required></label></div><div class="mlg-two"><div><small>Desenho · 4 ou mais pontos</small><div data-pattern></div></div><div><small>Repita o desenho</small><div data-confirm-pattern></div></div></div><label class="mlg-ack"><input type="checkbox" name="recoveryAck" required> Autorizo o MLG a guardar uma chave protegida para sincronizar meus dados entre dispositivos e recuperá-los após validar meu acesso.</label></fieldset><button class="mlg-primary" type="submit">Continuar →</button><button type="button" data-back>Já tenho conta</button>';
        if (adminClaim) {
          form.elements.email.value = "mylifegraphs@gmail.com";
        }
        photo = MLGProfile.photoPicker(body.querySelector("[data-photo]"), "");
        pattern = MLGPattern(body.querySelector("[data-pattern]"));
        confirmPattern = MLGPattern(
          body.querySelector("[data-confirm-pattern]"),
        );
        strength(form.elements.password, body.querySelector("[data-strength]"));
        body.querySelector("[data-suggest]").onclick = () => {
          form.elements.password.value = form.elements.confirm.value =
            adminClaim ? MLGCredentials.suggest(36) : MLGCredentials.suggest();
          form.elements.password.dispatchEvent(new Event("input"));
        };
        function setStep(n) {
          step = n;
          ["one", "two", "three"].forEach((name, i) => {
            const field = body.querySelector("[data-step-" + name + "]");
            field.hidden = i + 1 !== step;
            field.disabled = i + 1 !== step;
          });
          body.querySelector("[data-step]").textContent =
            step +
            " de 3 · " +
            ["Identidade", "Senha da conta", "Acesso aos apps"][step - 1];
          body.querySelector("[type=submit]").textContent =
            step === 3 ? "Criar minha conta" : "Continuar →";
          body.querySelector("[data-back]").textContent =
            step === 1 ? "Já tenho conta" : "← Voltar";
        }
        body.querySelector("[data-back]").onclick = () => {
          if (step > 1) setStep(step - 1);
          else {
            mode = "login";
            render();
          }
        };
        setStep(1);
        form.onsubmit = async (e) => {
          e.preventDefault();
          const f = form.elements,
            b = body.querySelector("[type=submit]");
          error.textContent = "";
          b.disabled = true;
          try {
            if (step === 1) {
              setStep(2);
              return;
            }
            const policy = MLGCredentials.inspect(f.password.value);
            if (!policy.valid) throw Error(policy.message);
            if (f.password.value !== f.confirm.value)
              throw Error("As senhas não coincidem.");
            if (step === 2) {
              setStep(3);
              return;
            }
            if (
              !/^\d{4}$/.test(f.pin.value) ||
              f.pin.value !== f.pinConfirm.value
            )
              throw Error("Escolha e confirme um PIN de 4 dígitos.");
            if (pattern().length < 4 || pattern() !== confirmPattern())
              throw Error(
                "Escolha e repita o desenho com pelo menos 4 pontos.",
              );
            if (!f.recoveryAck.checked)
              throw Error("Confirme a recuperação assistida.");
            const id = crypto.randomUUID(),
              keys = legacyServer ? await V.create(id) : await V.generatePair(),
              pinSalt = salt(),
              patternSalt = salt(),
              p = {
                id,
                cloud: true,
                email: f.email.value,
                name: f.name.value.trim(),
                photo: photo(),
                presence: "online",
                salt: salt(),
                pinSalt,
                pinHash: await pinHash(f.pin.value, pinSalt),
                patternSalt,
                patternHash: await pinHash(pattern(), patternSalt),
                pinMode: "both",
                idleMinutes: 15,
                createdAt: new Date().toISOString(),
              };
            delete p.passwordHash;
            const result = await api("auth/register", {
              adminClaim,
              id,
              email: p.email,
              name: p.name,
              password: f.password.value,
              publicKey: keys.publicKey,
              // During a rolling deploy, the previous server expects the old
              // registration fields. Never expose credentials as downloads.
              ...(legacyServer
                ? {
                    wrappedKey: keys.wrapped,
                    recoveryProof: keys.recoveryProof,
                  }
                : {
                    initialEnvelope: await V.encrypt(
                      keys.publicKey,
                      { profile: p, storage: {} },
                      id,
                    ),
                  }),
              assistedKey: await V.exportPrivate(keys.privateKey),
              assistedConsent: true,
            });
            user = result.user;
            if (adminClaim) {
              history.replaceState(null, "", location.pathname);
              adminClaim = "";
            }
            privateKey = keys.privateKey;
            await deviceKey(id, privateKey);
            await hydrate({ profile: p, storage: {} });
            body.replaceChildren();
            const text = document.createElement("p");
            text.textContent =
              "Conta criada. Entre com e-mail e senha em qualquer dispositivo. Confirme seu e-mail para poder redefinir a senha.";
            const done = document.createElement("button");
            done.type = "button";
            done.className = "mlg-primary";
            done.textContent =
              user.role === "admin" ? "Ativar Authenticator" : "Entrar no MLG";
            done.onclick = () => {
              if (user.role === "admin") {
                d.close();
                mfaSetup();
              } else location.reload();
            };
            const verify = document.createElement("button");
            verify.type = "button";
            verify.textContent = "Enviar confirmação de e-mail";
            verify.onclick = async () => {
              try {
                await api("auth/email-send", {});
                text.textContent = "Confira sua caixa de entrada e spam.";
              } catch (e) {
                error.textContent = e.message;
              }
            };
            if (!user.recovery?.mailConfigured) {
              verify.hidden = true;
              text.textContent =
                "Conta criada. Entre com e-mail e senha em qualquer dispositivo. A redefinição de senha por e-mail ainda não está disponível.";
            }
            body.append(text, verify, done);
            form.onsubmit = (e) => e.preventDefault();
          } catch (e) {
            error.textContent = e.message;
          } finally {
            b.disabled = false;
          }
        };
      } else {
        body.innerHTML =
          '<h3>Entre no seu espaço</h3><label>E-mail<input name="email" type="email" required autocomplete="username"></label><label>Senha<input name="password" type="password" required autocomplete="current-password" maxlength="128"></label><label data-mfa hidden>Authenticator<input name="mfa" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="mlg-primary" type="submit">Entrar</button><div class="mlg-two"><button type="button" data-register>Criar conta</button><button type="button" data-qr>Entrar com QR</button></div><button type="button" data-recover>Esqueci minha senha</button>';
        body.querySelector("[data-register]").onclick = () => {
          mode = "register";
          render();
        };
        body.querySelector("[data-recover]").onclick = () => {
          d.close();
          emailRecovery();
        };
        body.querySelector("[data-qr]").onclick = () =>
          qrLogin(d, body, error).catch((e) => (error.textContent = e.message));
        form.onsubmit = async (e) => {
          e.preventDefault();
          const b = body.querySelector("[type=submit]");
          b.disabled = true;
          error.textContent = "";
          try {
            const result = pendingMfa
              ? await api("auth/mfa/login", {
                  challenge: pendingMfa,
                  code: form.elements.mfa.value,
                })
              : await api("auth/login", {
                  email: form.elements.email.value,
                  password: form.elements.password.value,
                });
            if (result.mfaRequired) {
              pendingMfa = result.challenge;
              body.querySelector("[data-mfa]").hidden = false;
              form.elements.mfa.focus();
              return;
            }
            pendingMfa = null;
            form.reset();
            const opened = await openAccount(result.user);
            d.close();
            if (opened) location.reload();
            else {
              accountPanel();
              window.dispatchEvent(new Event("mlg-account-waiting"));
            }
          } catch (e) {
            error.textContent = e.message;
          } finally {
            b.disabled = false;
          }
        };
      }
      eyes(body);
    }
    render();
    return d;
  }
  async function qrLogin(parent, body, error) {
    const pair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveBits"],
      ),
      result = await api("qr/start", {
        publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey),
      });
    body.replaceChildren();
    const img = document.createElement("img");
    img.src = result.qr;
    img.alt = "QR para autorizar este aparelho";
    const p = document.createElement("p");
    p.textContent =
      "Leia com a câmera de um aparelho onde o MLG já está aberto. Confira o código " +
      result.code +
      ". Expira em 2 minutos.";
    const back = document.createElement("button");
    back.type = "button";
    back.textContent = "Voltar";
    back.onclick = () => {
      parent.close();
      login();
    };
    body.append(img, p, back);
    let busy = false;
    const interval = setInterval(async () => {
      if (busy || !parent.isConnected) return;
      busy = true;
      try {
        const answer = await api("qr/poll", { token: result.poll });
        if (answer.pending) return;
        clearInterval(interval);
        const packet = await V.decrypt(
          pair.privateKey,
          answer.envelope,
          "device-transfer",
        );
        user = answer.user;
        privateKey = await V.importPrivate(packet.privateKey);
        await deviceKey(user.id, privateKey);
        await openAccount(user);
        location.reload();
      } catch (e) {
        clearInterval(interval);
        error.textContent = e.message;
      } finally {
        busy = false;
      }
    }, 2000);
    parent.addEventListener("close", () => clearInterval(interval), {
      once: true,
    });
    setTimeout(() => clearInterval(interval), 120000);
  }
  async function approveDevice() {
    const token = new URLSearchParams(location.hash.slice(1)).get(
      "approve-device",
    );
    if (!token) return;
    if (!user || !privateKey) {
      login();
      return;
    }
    history.replaceState(null, "", location.pathname);
    const info = await api("qr/info", { token }),
      d = modal("Autorizar outro aparelho"),
      body = d.querySelector("[data-body]");
    body.innerHTML =
      '<p>Autorize apenas um aparelho seu. O código precisa ser igual ao que aparece na tela do aparelho novo.</p><label>Digite o código exibido no outro aparelho<input name="confirmCode" inputmode="numeric" maxlength="6" required></label><label data-mfa>Authenticator<input name="code" inputmode="numeric" maxlength="6"></label><button class="mlg-primary">Autorizar aparelho</button>';
    body.querySelector("[data-mfa]").hidden = !user.mfa;
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const f = d.querySelector("form").elements;
        if (f.confirmCode.value !== info.code)
          throw Error("Os códigos não coincidem.");
        const envelope = await V.encrypt(
          info.publicKey,
          { privateKey: await V.exportPrivate(privateKey) },
          "device-transfer",
        );
        await api("qr/approve", {
          token,
          confirmCode: f.confirmCode.value,
          code: f.code.value,
          envelope,
        });
        d.close();
      } catch (e) {
        d.querySelector("[data-error]").textContent = e.message;
      }
    };
  }
  async function mfaSetup() {
    const d = modal("Proteja sua conta"),
      body = d.querySelector("[data-body]");
    body.innerHTML =
      '<h3>Conecte seu Authenticator</h3><p>Abra o aplicativo Google Authenticator ou Microsoft Authenticator no celular. Na próxima etapa, você adicionará a conta MLG dentro dele.</p><label>Senha da conta MLG<input name="password" type="password" required autocomplete="current-password"></label><label data-current-mfa>Código do Authenticator já conectado<input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="mlg-primary">Continuar · mostrar QR</button>';
    body.querySelector("[data-current-mfa]").hidden = !user?.mfa;
    body.querySelector("[name=code]").required = !!user?.mfa;
    eyes(body);
    let pending = false,
      busy = false;
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const submit = body.querySelector(".mlg-primary");
      submit.disabled = true;
      d.querySelector("[data-error]").textContent = "";
      try {
        const f = d.querySelector("form").elements;
        if (!pending) {
          const result = await api("auth/mfa/setup", {
            password: f.password.value,
            code: f.code.value,
          });
          body.replaceChildren();
          const img = document.createElement("img");
          img.src = result.qr;
          img.alt = "Código QR do Authenticator";
          img.className = "mlg-authenticator-qr";
          const instructions = document.createElement("div");
          instructions.className = "mlg-authenticator-steps";
          instructions.innerHTML =
            "<h3>Leia dentro do Authenticator</h3><ol><li>Abra <strong>Google Authenticator</strong> → <strong>+</strong> → <strong>Ler um código QR</strong>.</li><li>Aponte o leitor do aplicativo para este QR.</li><li>Digite abaixo os 6 números que aparecerem na conta <strong>MLG</strong>.</li></ol><p>Se abrir uma pesquisa no Google, você usou a câmera ou o Lens. Volte e use o leitor dentro do Authenticator.</p>";
          const manual = document.createElement("details");
          manual.className = "mlg-authenticator-manual";
          const summary = document.createElement("summary");
          summary.textContent =
            "Estou no mesmo celular / inserir chave manualmente";
          const help = document.createElement("p");
          help.textContent =
            "No Google Authenticator, toque em + → Inserir chave de configuração. Nome: MLG (" +
            user.email +
            "). Tipo: Baseada no tempo. Cole a chave abaixo. Não cole no Google nem envie a ninguém.";
          const code = document.createElement("code");
          code.textContent = result.secret;
          const copy = document.createElement("button");
          copy.type = "button";
          copy.textContent = "Copiar chave de configuração";
          copy.onclick = async () => {
            try {
              await navigator.clipboard.writeText(result.secret);
              copy.textContent = "Chave copiada · cole no Authenticator";
            } catch {
              copy.textContent = "Selecione a chave acima e copie manualmente";
            }
          };
          manual.append(summary, help, code, copy);
          manual.addEventListener("toggle", () => {
            img.hidden = manual.open;
          });
          const label = document.createElement("label");
          label.textContent = "Código de 6 dígitos exibido no Authenticator";
          const input = document.createElement("input");
          input.name = "code";
          input.inputMode = "numeric";
          input.maxLength = 6;
          input.minLength = 6;
          input.pattern = "[0-9]{6}";
          input.required = true;
          input.autocomplete = "one-time-code";
          label.append(input);
          const hint = document.createElement("small");
          hint.textContent =
            "O código muda a cada 30 segundos. Se for recusado, aguarde o próximo e confira o horário automático do celular.";
          const b = document.createElement("button");
          b.className = "mlg-primary";
          b.textContent = "Confirmar e ativar";
          d.classList.add("mlg-mfa-scan");
          d.querySelector("aside").replaceChildren(instructions);
          body.append(img, manual, label, hint, b);
          pending = true;
        } else {
          await api("auth/mfa/confirm", { code: f.code.value });
          user.mfa = true;
          d.close();
          if (user.role === "admin") location.href = "/admin/";
        }
      } catch (e) {
        d.querySelector("[data-error]").textContent = e.message;
      } finally {
        busy = false;
        if (submit.isConnected) submit.disabled = false;
      }
    };
  }
  function emailRecovery() {
    const token = new URLSearchParams(location.hash.slice(1)).get(
        "reset-password",
      ),
      d = modal(token ? "Escolha uma nova senha" : "Recuperar acesso"),
      body = d.querySelector("[data-body]"),
      f = d.querySelector("form"),
      error = d.querySelector("[data-error]");
    body.innerHTML = token
      ? '<label>Nova senha<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></label><label>Repita a senha<input name="confirm" type="password" required></label><div data-strength></div><label>Código do Authenticator, se ativado<input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label><button class="mlg-primary">Salvar nova senha</button>'
      : '<p>Enviaremos um link de uso único, válido por 15 minutos, ao seu e-mail confirmado.</p><label>E-mail<input name="email" type="email" autocomplete="email" required></label><button class="mlg-primary">Enviar link de recuperação</button>';
    if (token) {
      eyes(body);
      strength(f.elements.password, body.querySelector("[data-strength]"));
    }
    let busy = false;
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      const b = body.querySelector(".mlg-primary");
      b.disabled = true;
      try {
        if (token) {
          if (f.elements.password.value !== f.elements.confirm.value)
            throw Error("As senhas não coincidem.");
          await api("auth/reset-confirm", {
            token,
            password: f.elements.password.value,
            code: f.elements.code.value,
          });
          history.replaceState(null, "", location.pathname);
          body.textContent =
            "Senha alterada. Entre novamente com a nova senha.";
          const next = document.createElement("button");
          next.type = "button";
          next.textContent = "Entrar";
          next.onclick = () => {
            d.close();
            login();
          };
          body.append(next);
        } else {
          const result = await api("auth/reset-request", {
            email: f.elements.email.value,
          });
          error.textContent = result.message;
        }
      } catch (e) {
        error.textContent = e.message;
      } finally {
        busy = false;
        b.disabled = false;
      }
    };
  }
  function recoverySettings() {
    const d = modal("Recuperação da conta"),
      body = d.querySelector("[data-body]"),
      f = d.querySelector("form"),
      error = d.querySelector("[data-error]");
    body.innerHTML =
      '<p data-info></p><label>Senha atual<input name="password" type="password" autocomplete="current-password" required></label><label>Authenticator, se ativado<input name="code" inputmode="numeric" maxlength="6"></label><label class="mlg-ack"><input name="consent" type="checkbox" required> Autorizar o servidor a guardar uma chave protegida para recuperar meus dados.</label><button class="mlg-primary">Ativar recuperação assistida</button><button type="button" data-verify>Enviar confirmação de e-mail</button>';
    eyes(body);
    api("auth/recovery-status")
      .then((r) => {
        if (r.assisted) {
          for (const child of body.children)
            if (!child.matches("[data-info],[data-verify]"))
              child.hidden = true;
        }
        body.querySelector("[data-verify]").hidden =
          r.verified || !r.assisted || !r.mailConfigured;
        body.querySelector("[data-info]").textContent = !r.mailConfigured
          ? "O administrador ainda precisa configurar o Gmail."
          : r.verified
            ? "E-mail confirmado. Recuperação disponível."
            : r.assisted
              ? "Chave protegida salva. Confirme seu e-mail."
              : "Ative a recuperação neste aparelho já autorizado. Nenhum dado será apagado.";
      })
      .catch((e) => (error.textContent = e.message));
    body.querySelector("[data-verify]").onclick = async () => {
      try {
        await api("auth/email-send", {});
        error.textContent =
          "Enviamos o link. Confira sua caixa de entrada e spam.";
      } catch (e) {
        error.textContent = e.message;
      }
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = body.querySelector(".mlg-primary");
      b.disabled = true;
      try {
        if (!privateKey) throw Error("Autorize este aparelho primeiro.");
        await api("auth/recovery-enroll", {
          privateKey: await V.exportPrivate(privateKey),
          consent: f.elements.consent.checked,
          password: f.elements.password.value,
          code: f.elements.code.value,
        });
        d.close();
        recoverySettings();
      } catch (e) {
        error.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
  }
  const ready = (async () => {
    try {
      const config = await fetch("/api/config", {
        signal: AbortSignal.timeout(5000),
      }).then((r) => r.json());
      legacyServer = config.apiVersion === "2.1.4";
      enabled = config.accountsEnabled === true;
      if (!enabled) return;
      const result = await api("auth/session");
      if (result.user && !(await openAccount(result.user))) accountPanel();
    } catch (e) {
      emit(
        "error",
        "Não foi possível carregar a conta. Confira a conexão e tente novamente.",
      );
    }
  })();
  function deleteAccount() {
    const d = modal("Excluir sua conta"),
      body = d.querySelector("[data-body]");
    body.innerHTML =
      '<p>Esta ação apaga a conta, os dados no servidor e seus apps publicados. Para levar os dados a outra conta, baixe antes um backup cifrado no perfil. O arquivo não recupera permissões administrativas nem publicações.</p><label>Senha<input name="password" type="password" required></label><label>Authenticator, se ativado<input name="code" inputmode="numeric" maxlength="6"></label><label>Digite EXCLUIR CONTA<input name="confirm" required></label><button class="mlg-primary">Excluir definitivamente</button>';
    eyes(body);
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const f = d.querySelector("form").elements;
        await api("auth/delete", {
          password: f.password.value,
          code: f.code.value,
          confirm: f.confirm.value,
        });
        const id = user.id;
        MLGStorage.removeProfileData(id);
        const r = registry();
        r.profiles = r.profiles.filter((p) => p.id !== id);
        localStorage.setItem(REG, JSON.stringify(r));
        await Promise.all(
          [id, "pending:" + id, "recovered:" + id].map((k) =>
            deviceKey(k, null),
          ),
        );
        sessionStorage.clear();
        location.href = "/";
      } catch (e) {
        d.querySelector("[data-error]").textContent = e.message;
      }
    };
  }
  window.MLGCloud = {
    ready,
    api,
    get enabled() {
      return enabled;
    },
    get user() {
      return user;
    },
    get waiting() {
      return waiting;
    },
    get hasKey() {
      return !!privateKey;
    },
    login,
    save,
    flush,
    resolveConflict,
    backupDialog,
    schedule,
    eyes,
    recoverySettings,
    emailRecovery,
    strength,
    mfaSetup,
    download,
    deleteAccount,
    async logout() {
      await flush();
      await api("auth/logout", {});
      clearTimeout(retryTimer);
      waiting = false;
      user = privateKey = null;
      sessionStorage.clear();
      location.href = "/";
    },
    async changePassword(currentPassword, password, code) {
      const result = await api("auth/password", {
        currentPassword,
        password,
        code,
      });
      user = result.user;
    },
    async approveDevice() {
      await ready;
      return approveDevice();
    },
  };
  window.addEventListener("mlg-storage-change", schedule);
  window.addEventListener("mlg-profile-change", schedule);
  window.addEventListener("beforeunload", (e) => {
    if (user && (saving || dirty || unsaved)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  document.addEventListener(
    "click",
    async (e) => {
      if (!user || !privateKey || (!dirty && !saving && !unsaved)) return;
      const anchor = e.target.closest("a[href]"),
        finance = e.target.closest("[data-app-id=financeiro] .app-icon");
      if (!anchor && !finance) return;
      const target = new URL(
        finance ? "/financeiro/" : anchor.href,
        location.href,
      );
      if (
        target.origin !== location.origin ||
        target.pathname === location.pathname
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      try {
        await flush();
        location.href = target.href;
      } catch (e) {
        emit("error", e.message);
      }
    },
    true,
  );
  document.addEventListener("DOMContentLoaded", () =>
    ready.then(() => {
      if (enabled && location.hash.startsWith("#approve-device="))
        approveDevice().catch((e) => emit("error", e.message));
      if (enabled && location.hash.startsWith("#reset-password="))
        emailRecovery();
      if (enabled && location.hash.startsWith("#verify-email=")) {
        const token = new URLSearchParams(location.hash.slice(1)).get(
          "verify-email",
        );
        const d = modal("Confirmar e-mail"),
          b = document.createElement("button");
        b.type = "button";
        b.textContent = "Confirmar meu e-mail";
        b.onclick = async () => {
          try {
            await api("auth/email-confirm", { token });
            history.replaceState(null, "", location.pathname);
            d.querySelector("[data-body]").textContent =
              "E-mail confirmado. A recuperação está pronta.";
          } catch (e) {
            d.querySelector("[data-error]").textContent = e.message;
          }
        };
        d.querySelector("[data-body]").append(b);
      }
      if (enabled && location.hash.startsWith("#admin-claim="))
        login("register");
    }),
  );
})();
