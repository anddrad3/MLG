(() => {
  const el = (tag, text) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const btn = (text, action) => {
    const b = el("button", text);
    b.type = "button";
    b.onclick = action;
    return b;
  };
  function mailSettings() {
    const d = el("dialog");
    d.className = "mlg-dialog mlg-platform-panel";
    const f = el("form"),
      body = el("section");
    body.className = "mlg-platform-body";
    const title = el("h2", "E-mail de recuperação"),
      info = el(
        "p",
        "Use uma senha de app do Gmail. Ela fica cifrada no servidor e nunca aparece no código público. Limite do MLG: 50 mensagens por dia.",
      ),
      sender = el("input"),
      password = el("input"),
      status = el("p");
    sender.value = "";
    sender.readOnly = true;
    sender.setAttribute("aria-label", "Gmail remetente");
    password.type = "password";
    password.required = true;
    password.autocomplete = "new-password";
    password.setAttribute("aria-label", "Senha de app do Gmail");
    const help = el("a", "Abrir senhas de app do Google");
    help.href = "https://myaccount.google.com/apppasswords";
    help.target = "_blank";
    help.rel = "noopener noreferrer";
    const save = btn("Salvar configuração", () => {});
    save.type = "submit";
    const close = btn("Fechar", () => d.close());
    body.append(title, info, help, sender, password, save, status, close);
    f.append(body);
    d.append(f);
    d.addEventListener("close", () => d.remove(), { once: true });
    document.body.append(d);
    d.showModal();
    MLGCloud.eyes(body);
    api("admin/mail")
      .then((r) => {
        sender.value = r.sender;
        status.textContent = r.configured
          ? "Gmail configurado. Para substituir, informe uma nova senha de app."
          : "Envio ainda não configurado.";
      })
      .catch((e) => (status.textContent = e.message));
    f.onsubmit = async (e) => {
      e.preventDefault();
      save.disabled = true;
      try {
        await api("admin/mail", {
          user: sender.value,
          password: password.value,
        });
        password.value = "";
        status.textContent =
          "Configuração salva. No seu perfil, abra Recuperação por e-mail e envie a confirmação para testar.";
      } catch (e) {
        status.textContent = e.message;
      } finally {
        save.disabled = false;
      }
    };
  }
  let data = null,
    tab = "overview";
  const api = (...args) => MLGCloud.api(...args);
  const status = (text) =>
    (document.getElementById("admin-status").textContent = text);
  async function run(fn) {
    try {
      await fn();
    } catch (e) {
      status(
        e.status === 403
          ? "Entre com a conta administrativa e confirme o Authenticator. A sessão de administração dura 30 minutos."
          : e.message,
      );
    }
  }
  async function load() {
    data = await api("admin/overview");
    const intro = document.querySelector(".admin-intro");
    if (!intro.querySelector("[data-mail-options]")) {
      const options = el("div");
      options.dataset.mailOptions = "";
      options.append(
        btn("Configurar e-mail", mailSettings),
        btn("Recuperação da minha conta", () => MLGCloud.recoverySettings()),
      );
      intro.append(options);
    }
    status("");
    const summary = document.getElementById("admin-summary");
    summary.replaceChildren();
    for (const [label, value] of [
      ["Versão", data.version],
      ["Contas", data.usage.accounts + " / " + data.usage.maxAccounts],
      ["Dados cifrados", (data.usage.vaultBytes / 1048576).toFixed(2) + " MiB"],
      ["Catálogo", data.apps.length + " apps"],
    ]) {
      const card = el("article");
      card.append(el("small", label), el("strong", value));
      summary.append(card);
    }
    await render();
  }
  async function changeUser(user, action) {
    const d = el("dialog");
    d.className = "mlg-dialog mlg-platform-panel";
    const f = el("form");
    f.append(
      el("h2", action === "delete" ? "Excluir conta" : "Gerenciar conta"),
      el("p", user.email),
    );
    let input;
    if (action === "delete") {
      const label = el(
        "label",
        "Digite EXCLUIR CONTA. Os dados e apps publicados serão apagados.",
      );
      input = el("input");
      input.autocomplete = "off";
      label.append(input);
      f.append(label);
    } else
      f.append(
        el(
          "p",
          {
            disable: "Desativar esta conta e encerrar suas sessões?",
            enable: "Reativar esta conta?",
            revoke: "Encerrar todas as sessões desta conta?",
          }[action],
        ),
      );
    const message = el("p");
    f.append(
      message,
      btn("Cancelar", () => d.close()),
    );
    const submit = el("button", "Confirmar");
    submit.type = "submit";
    f.append(submit);
    f.onsubmit = async (e) => {
      e.preventDefault();
      submit.disabled = true;
      try {
        await api("admin/user", { id: user.id, action, confirm: input?.value });
        d.close();
        await load();
      } catch (e) {
        message.textContent = e.message;
      } finally {
        submit.disabled = false;
      }
    };
    d.append(f);
    document.body.append(d);
    d.onclose = () => d.remove();
    d.showModal();
  }
  async function render() {
    const content = document.getElementById("admin-content");
    content.replaceChildren();
    document
      .querySelectorAll("[data-tab]")
      .forEach((b) =>
        b.setAttribute("aria-current", String(b.dataset.tab === tab)),
      );
    if (!data) return;
    if (tab === "overview") {
      const search = el("input");
      search.placeholder = "Buscar conta por nome ou e-mail";
      search.setAttribute("aria-label", "Buscar contas");
      const list = el("div");
      list.className = "admin-list";
      function listUsers() {
        list.replaceChildren();
        for (const u of data.users.filter((u) =>
          (u.name + " " + u.email)
            .toLowerCase()
            .includes(search.value.toLowerCase()),
        )) {
          const row = el("article"),
            info = el("div");
          info.append(
            el("strong", u.name),
            el("small", u.email),
            el(
              "small",
              (u.role === "admin" ? "Administrador" : "Usuário") +
                " · " +
                (u.disabled ? "Desativado" : "Ativo") +
                " · MFA " +
                (u.mfa ? "ativado" : "pendente"),
            ),
          );
          row.append(info);
          if (u.id !== MLGCloud.user?.id) {
            const actions = el("div");
            actions.className = "admin-actions";
            actions.append(
              btn(u.disabled ? "Reativar" : "Desativar", () =>
                run(() => changeUser(u, u.disabled ? "enable" : "disable")),
              ),
              btn("Encerrar sessões", () => run(() => changeUser(u, "revoke"))),
              btn("Excluir", () => run(() => changeUser(u, "delete"))),
            );
            row.append(actions);
          }
          list.append(row);
        }
      }
      search.oninput = listUsers;
      content.append(search, list);
      listUsers();
    }
    if (tab === "apps") {
      for (const app of data.apps) {
        const row = el("article");
        row.append(
          el("h3", app.name),
          el("p", app.description),
          el("small", "Status: " + app.status),
        );
        const code = el("pre");
        code.hidden = true;
        row.append(
          btn("Ver código para revisão", () =>
            run(async () => {
              const result = await api("admin/app-code", { id: app.id });
              code.textContent = result.app.code;
              code.hidden = false;
            }),
          ),
          btn("Testar isolado", () =>
            run(async () => {
              const result = await api("admin/app-code", { id: app.id });
              MLGPlatform.runApp(result.app, true);
            }),
          ),
          btn("Aprovar publicação", () =>
            run(async () => {
              if (!code.textContent) {
                status("Abra e revise o código antes de aprovar.");
                return;
              }
              await api("admin/app", { id: app.id, status: "public" });
              await load();
            }),
          ),
          btn("Retirar / rejeitar", () =>
            run(async () => {
              await api("admin/app", { id: app.id, status: "rejected" });
              await load();
            }),
          ),
          code,
        );
        content.append(row);
      }
      if (!data.apps.length)
        content.append(el("p", "Nenhum app enviado para revisão."));
    }
    if (tab === "history") {
      const history = await api("admin/history");
      content.append(
        el("h2", "Histórico completo · " + history.version),
        el(
          "p",
          "Cada registro corresponde a uma versão salva no GitHub. Abra os detalhes para ver a descrição, arquivos alterados e a dimensão da mudança.",
        ),
      );
      const timeline = el("ol");
      timeline.className = "admin-timeline";
      for (const commit of history.commits) {
        const li = el("li"),
          details = el("details"),
          summary = el("summary");
        summary.append(
          el("time", new Date(commit.date).toLocaleString("pt-BR")),
          el("strong", commit.title),
          el("code", commit.id.slice(0, 8)),
        );
        details.append(
          summary,
          el("p", commit.description || "Alteração registrada no repositório."),
        );
        const pre = el("pre");
        details.append(pre);
        details.addEventListener("toggle", () => {
          if (details.open && !pre.textContent)
            run(
              async () =>
                (pre.textContent = (
                  await api("admin/version", { id: commit.id })
                ).detail),
            );
        });
        li.append(details);
        timeline.append(li);
      }
      content.append(timeline);
    }
    if (tab === "events") {
      content.append(
        el("h2", "Eventos de segurança"),
        el(
          "p",
          "São guardados os 2.000 eventos mais recentes; esta tela mostra os últimos 100. Senhas, chaves e conteúdo privado não entram nos registros.",
        ),
      );
      for (const event of data.events) {
        const row = el("article");
        row.append(
          el("time", new Date(event.created_at).toLocaleString("pt-BR")),
          el("strong", event.event),
          el(
            "small",
            "Conta: " +
              (data.users.find((u) => u.id === event.actor_id)?.email ||
                event.actor_id ||
                "sistema"),
          ),
        );
        content.append(row);
      }
    }
  }
  document.addEventListener("DOMContentLoaded", async () => {
    await MLGAccount.ready;
    document.getElementById("admin-access").onclick = () => MLGCloud.login();
    document.getElementById("admin-mfa").onclick = () => MLGCloud.mfaSetup();
    document.querySelectorAll("[data-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          tab = b.dataset.tab;
          run(async () => {
            await render();
            window.MLGMotion?.enter(document.getElementById("admin-content"));
          });
        }),
    );
    await run(load);
  });
})();
