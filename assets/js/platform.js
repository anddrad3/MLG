/* Personal desktop, private app drawer and an opaque-origin app runtime. */
(() => {
  const read = (key, fallback) => {
    try {
      return JSON.parse(MLGStorage.getItem(key) || "null") || fallback;
    } catch {
      return fallback;
    }
  };
  const write = (key, value) => MLGStorage.setItem(key, JSON.stringify(value));
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const button = (text, action, cls) => {
    const b = el("button", text, cls);
    b.type = "button";
    b.onclick = action;
    return b;
  };
  const requireAccount = () => {
    if (MLGAccount.isGuest) {
      MLGAccount.login();
      return false;
    }
    return true;
  };
  function panel(title, wide = false) {
    const d = el(
        "dialog",
        undefined,
        "mlg-dialog mlg-platform-panel" + (wide ? " is-wide" : ""),
      ),
      head = el("header"),
      body = el("section", undefined, "mlg-platform-body"),
      status = el("p", undefined, "mlg-platform-status");
    status.setAttribute("role", "status");
    head.append(
      el("h2", title),
      button("×", () => d.close()),
    );
    d.append(head, body, status);
    d.addEventListener("close", () => d.remove(), { once: true });
    document.body.append(d);
    d.showModal();
    return { d, body, status };
  }
  function sheet(title) {
    document.querySelector(".mlg-app-drawer")?.close();
    const previous = document.activeElement,
      d = el("section", undefined, "mlg-app-drawer"),
      head = el("header"),
      body = el("section", undefined, "mlg-drawer-body"),
      status = el("p", undefined, "mlg-platform-status");
    d.setAttribute("aria-label", title);
    status.setAttribute("role", "status");
    const siblings = [...document.body.children]
      .filter((x) => !["SCRIPT", "STYLE"].includes(x.tagName))
      .map((x) => [x, x.inert]);
    siblings.forEach(([x]) => (x.inert = true));
    const key = (e) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        d.close();
      }
      if (e.key === "Tab") {
        const focus = [...d.querySelectorAll("button,input,a[href]")].filter(
          (x) => !x.disabled && x.getClientRects().length,
        );
        const first = focus[0],
          last = focus.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    let closed = false;
    d.close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", key, true);
      siblings.forEach(([x, inert]) => (x.inert = inert));
      d.remove();
      previous?.focus();
      d.dispatchEvent(new Event("close"));
    };
    head.append(
      el("h2", title),
      button("Fechar ×", () => d.close()),
    );
    d.append(head, body, status);
    document.body.append(d);
    document.addEventListener("keydown", key, true);
    head.querySelector("button").focus();
    return { d, body, status };
  }
  function appIcon(app) {
    const span = el("span", undefined, "mlg-app-glyph"),
      colors = read("mlg.appColors", {}),
      color = colors[app.id] || app.color || "#168aff";
    if (/^#[0-9a-f]{6}$/i.test(color))
      span.style.setProperty("--app-color", color);
    const i = el("i");
    if (app.builtin) {
      i.dataset.lucide = app.icon || "grid-2x2";
    } else {
      i.className =
        "fa-solid fa-" +
        ((window.MLGIcons || []).some((x) => x[0] === app.icon)
          ? app.icon
          : "shapes");
    }
    i.setAttribute("aria-hidden", "true");
    span.append(i);
    return span;
  }
  function editAppearance(app) {
    if (!requireAccount()) return;
    const p = panel("Aparência · " + app.name),
      color = label(
        "Cor do aplicativo",
        "color",
        read("mlg.appColors", {})[app.id] || app.color || "#168aff",
      );
    color.l.className = "mlg-color-choice";
    color.input.oninput = () => {
      write("mlg.appColors", {
        ...read("mlg.appColors", {}),
        [app.id]: color.input.value,
      });
      window.MLGHome?.repaint();
      renderPinned();
    };
    p.body.append(color.l);
    if (
      !app.builtin &&
      read("mlg.customApps", []).some((x) => x.id === app.id)
    ) {
      const search = el("input"),
        grid = el("div", undefined, "mlg-icon-picker"),
        more = button("Mostrar mais", () => {
          limit += 120;
          render();
        });
      search.placeholder = "Buscar ícone (ex.: music, book, heart)";
      search.setAttribute("aria-label", "Buscar ícone");
      let limit = 120;
      function render() {
        grid.replaceChildren();
        const selected = read("mlg.customApps", []).find(
          (x) => x.id === app.id,
        )?.icon;
        const found = (window.MLGIcons || []).filter((x) =>
          (x[0] + " " + x[1])
            .toLowerCase()
            .includes(search.value.toLowerCase()),
        );
        for (const [name, title] of found.slice(0, limit)) {
          const b = button("", () => {
            const current = read("mlg.customApps", []).find(
              (x) => x.id === app.id,
            );
            saveApp({ ...current, icon: name });
            p.status.textContent = "Ícone salvo.";
            render();
          });
          b.setAttribute("aria-label", title);
          b.setAttribute("aria-pressed", String(selected === name));
          const i = el("i");
          i.className = "fa-solid fa-" + name;
          b.append(i);
          grid.append(b);
        }
        more.hidden = found.length <= limit;
      }
      search.oninput = () => {
        limit = 120;
        render();
      };
      p.body.append(search, grid, more);
      render();
    }
  }
  function renderPinned() {
    const target = document.getElementById("mlg-custom-grid");
    if (!target) return;
    target.replaceChildren();
    for (const app of read("mlg.customApps", []).filter(
      (a) => a.pinned && !a.deleted,
    )) {
      const tile = el("div", undefined, "app-icon-container mlg-private-tile"),
        b = button(
          "",
          () => {
            if (
              !tile.classList.contains("is-editing") &&
              !tile.closest(".edit-mode")
            )
              runApp(app);
          },
          "app-icon",
        );
      b.append(appIcon(app), el("span", app.name));
      b.setAttribute("aria-label", "Abrir " + app.name);
      const edit = button(
          "",
          (e) => {
            e.stopPropagation();
            editAppearance(app);
          },
          "edit-app-btn",
        ),
        remove = button(
          "",
          (e) => {
            e.stopPropagation();
            saveApp({ ...app, pinned: false });
          },
          "delete-btn",
        );
      edit.innerHTML = '<i class="fa-solid fa-pen" aria-hidden="true"></i>';
      remove.textContent = "−";
      edit.setAttribute("aria-label", "Editar " + app.name);
      remove.setAttribute(
        "aria-label",
        "Retirar " + app.name + " da tela inicial",
      );
      let timer;
      b.onpointerdown = (e) => {
        if (e.button === 0)
          timer = setTimeout(() => tile.classList.add("is-editing"), 600);
      };
      for (const event of ["pointerup", "pointercancel", "pointerleave"])
        b.addEventListener(event, () => clearTimeout(timer));
      b.oncontextmenu = (e) => {
        e.preventDefault();
        tile.classList.toggle("is-editing");
      };
      tile.append(edit, remove, b);
      target.append(tile);
    }
  }
  function label(text, type = "text", value = "") {
    const l = el("label", text),
      input = el("input");
    input.type = type;
    input.value = value;
    l.append(input);
    return { l, input };
  }
  function ask(title, text) {
    return new Promise((resolve) => {
      const p = panel(title);
      p.body.append(
        el("p", text),
        button("Cancelar", () => {
          resolve(false);
          p.d.close();
        }),
        button(
          "Autorizar esta vez",
          () => {
            resolve(true);
            p.d.close();
          },
          "mlg-primary",
        ),
      );
      p.d.addEventListener("cancel", () => resolve(false));
      p.d.addEventListener("close", () => resolve(false));
    });
  }
  function applyWallpaper() {
    const data = read("mlg.wallpaper", {}),
      mobile = matchMedia("(max-width:700px)").matches,
      value =
        (mobile ? data.mobile : data.desktop) || data.desktop || data.mobile;
    const valid =
      typeof value === "string" &&
      /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value);
    document.body.classList.toggle("mlg-has-wallpaper", valid);
    document.body.style.setProperty(
      "--mlg-wallpaper",
      valid ? 'url("' + value + '")' : "none",
    );
  }
  async function imageData(file) {
    if (
      !file ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 8e6
    )
      throw Error("Escolha JPG, PNG ou WebP de até 8 MB.");
    const bitmap = await createImageBitmap(file),
      ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * ratio);
    canvas.height = Math.round(bitmap.height * ratio);
    canvas
      .getContext("2d")
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const data = canvas.toDataURL("image/webp", 0.75);
    if (data.length > 600000)
      throw Error("Imagem muito detalhada. Use uma imagem menor.");
    return data;
  }
  function appearance() {
    if (!requireAccount()) return;
    const p = panel("Seu MLG, do seu jeito");
    p.body.append(el("p", "Escolha um fundo para cada formato de tela."));
    for (const [key, name] of [
      ["desktop", "Computador"],
      ["mobile", "Celular"],
    ]) {
      const l = label("Plano de fundo · " + name, "file");
      l.l.className = "mlg-wallpaper-choice";
      l.input.accept = "image/jpeg,image/png,image/webp";
      l.input.onchange = async () => {
        try {
          const value = await imageData(l.input.files[0]);
          write("mlg.wallpaper", {
            ...read("mlg.wallpaper", {}),
            [key]: value,
          });
          applyWallpaper();
          p.status.textContent = "Plano de fundo salvo.";
        } catch (e) {
          p.status.textContent = e.message;
        }
      };
      p.body.append(l.l);
    }
    p.body.append(
      button("Restaurar fundo padrão", () => {
        write("mlg.wallpaper", {});
        applyWallpaper();
      }),
      el("h3", "Cores dos aplicativos"),
    );
    const colors = read("mlg.appColors", {});
    for (const app of window.MLGHome?.catalog || []) {
      const l = label(
        app.name,
        "color",
        colors[app.id] || app.color || "#168aff",
      );
      l.l.className = "mlg-color-choice";
      l.input.oninput = () => {
        colors[app.id] = l.input.value;
        write("mlg.appColors", colors);
        MLGHome.repaint();
      };
      p.body.append(l.l);
    }
  }
  function allApps() {
    return [
      ...(window.MLGHome?.apps || []).map((a) => ({ ...a, builtin: true })),
      ...read("mlg.customApps", []).filter((a) => !a.deleted),
    ];
  }
  async function navigateTo(url) {
    try {
      await window.MLGCloud?.flush();
      location.href = url;
    } catch (e) {
      panel("Não foi possível sincronizar").status.textContent = e.message;
    }
  }
  function openApp(app) {
    if (app.builtin) {
      MLGHome.open(app.id);
      return;
    }
    runApp(app);
  }
  function drawer() {
    const p = sheet("Seus aplicativos"),
      search = el("input"),
      grid = el("div", undefined, "mlg-drawer-grid"),
      toolbar = el("div", undefined, "mlg-platform-actions");
    search.type = "search";
    search.placeholder = "Buscar apps ou dizer o que quer fazer…";
    search.setAttribute("aria-label", "Buscar aplicativos");
    const synonyms = {
      dinheiro: "financeiro",
      conta: "financeiro",
      gastos: "financeiro",
      salario: "financeiro",
      anotar: "notas",
      escrever: "notas",
      lembrete: "notas",
      configurar: "settings",
      perfil: "settings",
      apagado: "trash",
    };
    let aiMatches = null;
    function render() {
      grid.replaceChildren();
      const q = search.value
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, ""),
        terms = q.split(/\s+/),
        apps = allApps();
      const results = apps.filter((a) =>
        aiMatches
          ? aiMatches.includes(a.id)
          : !q ||
            terms.some(
              (t) =>
                a.name
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .includes(t) || a.id === synonyms[t],
            ),
      );
      for (const app of results) {
        const b = button(
            "",
            () => {
              p.d.close();
              openApp(app);
            },
            "mlg-drawer-app",
          ),
          icon = appIcon(app);
        b.append(
          icon,
          el("strong", app.name),
          el("small", app.builtin ? "MLG" : "Seu app"),
        );
        grid.append(b);
      }
      window.lucide?.createIcons({ root: grid });
      if (!results.length)
        grid.append(
          el("p", "Nenhum app encontrado. Crie um app ou explore a loja."),
        );
    }
    search.oninput = () => {
      aiMatches = null;
      render();
    };
    toolbar.append(
      button("Criar app", () => builder()),
      button("App Store", () => appStore()),
      button("Integrações", () => integrations()),
      button("Personalizar", appearance),
      button("Minha IA", () => aiSettings()),
    );
    p.body.append(toolbar, grid, search);
    const ai = button("Buscar com IA", async () => {
      try {
        if (!requireAccount()) return;
        const keys = connection();
        if (
          !keys.provider ||
          !keys.key ||
          MLGProviderKeyIssue(keys.provider, keys.key)
        ) {
          aiSettings();
          throw Error("Conecte sua chave para usar a busca com IA.");
        }
        if (
          !(await ask(
            "Busca com IA",
            "Enviarei a busca e os nomes dos apps ao provedor " +
              keys.provider +
              ", usando sua cota de API.",
          ))
        )
          return;
        const result = await MLGCloud.api("builder", {
          mode: "search",
          provider: keys.provider,
          model: keys.model,
          apiKey: keys.key,
          prompt: search.value,
          catalog: allApps().map((a) => ({ id: a.id, name: a.name })),
          consent: true,
        });
        aiMatches = result.ids;
        render();
      } catch (e) {
        p.status.textContent = e.message;
      }
    });
    toolbar.prepend(ai);
    render();
    window.lucide?.createIcons();
  }
  const providers = {
    openai: "OpenAI",
    anthropic: "Claude (Anthropic)",
    gemini: "Gemini (Google)",
    grok: "Grok (xAI)",
  };
  function connections() {
    const saved = read("mlg.aiKeys", {});
    saved.connections ||= {};
    if (saved.key && Object.hasOwn(providers, saved.provider))
      saved.connections[saved.provider] = {
        key: saved.key,
        model: saved.model || "",
      };
    delete saved.key;
    delete saved.model;
    return saved;
  }
  function connection(id) {
    const saved = connections();
    const provider = id || saved.provider || "openai";
    return {
      provider,
      key: saved.connections[provider]?.key || "",
      model: saved.connections[provider]?.model || "",
    };
  }
  function providerPicker(id) {
    const select = el("select");
    for (const [value, name] of Object.entries(providers)) {
      const option = el("option", name);
      option.value = value;
      select.append(option);
    }
    select.value = Object.hasOwn(providers, id) ? id : "openai";
    return select;
  }
  function aiSettings(preferred, onChange) {
    if (!requireAccount()) return;
    const p = panel("Conectar minha IA"),
      select = providerPicker(preferred || connections().provider),
      active = connection(select.value),
      key = label("Chave de API", "password", active.key),
      model = label("Modelo (opcional)", "text", active.model);
    select.setAttribute("aria-label", "Provedor de IA");
    const validateKey = () => {
      const problem = MLGProviderKeyIssue(select.value, key.input.value.trim());
      key.input.setAttribute("aria-invalid", String(Boolean(problem)));
      return problem;
    };
    const details = el("div", undefined, "mlg-provider-check");
    const check = button("Testar acesso ao modelo", async () => {
      const problem = validateKey();
      if (problem) {
        p.status.textContent = problem;
        key.input.focus();
        return;
      }
      if (!["openai", "gemini"].includes(select.value) || check.disabled)
        return;
      const inputs = [check, select, key.input, model.input, save, remove];
      inputs.forEach((control) => (control.disabled = true));
      p.status.textContent = "Consultando o modelo…";
      try {
        const result = await MLGCloud.api("builder/check", {
          provider: select.value,
          apiKey: key.input.value.trim(),
          model: model.input.value.trim(),
          consent: true,
        });
        p.status.textContent =
          (select.value === "gemini" ? "O Google" : "A OpenAI") +
          " confirmou o acesso à consulta de " +
          result.model +
          ". O teste não verifica saldo nem permissão de geração.";
      } catch (e) {
        p.status.textContent = e.message;
      } finally {
        inputs.forEach((control) => (control.disabled = false));
      }
    });
    const billing = el("a", "Conferir faturamento da API ↗");
    billing.href =
      "https://platform.openai.com/settings/organization/billing/overview";
    billing.target = "_blank";
    billing.rel = "noopener noreferrer";
    const manage = el("a", "Chaves da OpenAI ↗");
    manage.href = "https://platform.openai.com/api-keys";
    manage.target = "_blank";
    manage.rel = "noopener noreferrer";
    const help = el("p");
    details.append(help, check, manage, billing);
    function updateProvider() {
      const gemini = select.value === "gemini";
      details.hidden = !gemini && select.value !== "openai";
      billing.hidden = gemini;
      manage.href = gemini
        ? "https://aistudio.google.com/apikey"
        : "https://platform.openai.com/api-keys";
      manage.textContent = gemini
        ? "Chaves do Google AI Studio ↗"
        : "Chaves da OpenAI ↗";
      help.textContent =
        (gemini
          ? "Use uma chave do Google AI Studio."
          : "Use uma chave da OpenAI Platform. A API tem cobrança separada do ChatGPT.") +
        " O teste consulta o modelo sem gerar texto nem gastar uma tentativa de criação.";
      model.input.placeholder =
        select.value === "openai"
          ? "gpt-5-mini (padrão)"
          : gemini
            ? "gemini-3.5-flash-lite (padrão)"
            : "Padrão do provedor";
      p.status.textContent = key.input.value ? validateKey() : "";
    }
    updateProvider();
    key.input.oninput = model.input.oninput = () => {
      p.status.textContent = key.input.value ? validateKey() : "";
    };
    select.onchange = () => {
      const active = connection(select.value);
      if (key.input.type === "text") key.input.nextElementSibling?.click();
      key.input.type = "password";
      key.input.value = active.key;
      model.input.value = active.model;
      updateProvider();
    };
    key.input.autocomplete = "off";
    const save = button(
      "Salvar conexão",
      () => {
        const problem = validateKey();
        if (problem) {
          p.status.textContent = problem;
          key.input.focus();
          return;
        }
        const saved = connections();
        saved.provider = select.value;
        saved.connections[select.value] = {
          key: key.input.value.trim(),
          model: model.input.value.trim(),
        };
        write("mlg.aiKeys", saved);
        onChange?.(select.value);
        p.status.textContent =
          "Conexão salva. Este será o provedor padrão para criação e busca.";
      },
      "mlg-primary",
    );
    const remove = button("Remover chave", () => {
      const saved = connections();
      delete saved.connections[select.value];
      if (saved.provider === select.value)
        saved.provider = Object.keys(saved.connections)[0] || "";
      model.input.value = "";
      write("mlg.aiKeys", saved);
      key.input.value = "";
      onChange?.(select.value);
      p.status.textContent = "Chave removida.";
    });
    p.status.classList.add("mlg-provider-status");
    p.body.append(
      el(
        "p",
        "Use uma chave de API do provedor. Tokens de sessão do Codex ou Claude Code não são chaves de API. A geração e a busca podem consumir seus créditos.",
      ),
      select,
      key.l,
      model.l,
      details,
      p.status,
      save,
      remove,
    );
    MLGCloud.eyes(p.body);
  }
  function saveApp(app) {
    const list = read("mlg.customApps", []),
      i = list.findIndex((a) => a.id === app.id);
    if (i < 0 && list.length >= 20)
      throw Error(
        "Limite de 20 apps por conta. Exclua um app antes de criar outro.",
      );
    if (app.code.length > 150000)
      throw Error("O app deve ter até 150 mil caracteres.");
    if (i < 0) list.push(app);
    else list[i] = app;
    write("mlg.customApps", list);
    renderPinned();
  }
  function builder(existing) {
    if (!requireAccount()) return;
    const p = panel(existing ? "Editar app" : "Criar seu app", true),
      name = label("Nome do app", "text", existing?.name || ""),
      description = el("textarea"),
      code = el("textarea"),
      actions = el("div", undefined, "mlg-platform-actions");
    name.input.maxLength = 60;
    description.value = existing?.description || "";
    description.placeholder = "Descreva o que o app deve fazer…";
    description.maxLength = 5000;
    description.setAttribute("aria-label", "Descrição para a IA");
    code.value = existing?.code || "";
    code.placeholder = "Cole um HTML próprio ou gere com sua IA.";
    code.setAttribute("aria-label", "Código HTML do app");
    code.className = "mlg-code-editor";
    code.maxLength = 150000;
    const grant = el("fieldset");
    grant.append(el("legend", "Integrações permitidas para este app"));
    for (const integration of read("mlg.integrations", [])) {
      const l = label(integration.name, "checkbox");
      l.input.value = integration.id;
      l.input.checked = existing?.grants?.includes(integration.id) || false;
      grant.append(l.l);
    }
    const pin = label("Adicionar à tela inicial", "checkbox");
    pin.input.checked = existing?.pinned ?? true;
    const appId = existing?.id || crypto.randomUUID();
    const current = () => ({
      ...(existing || {}),
      id: appId,
      name: name.input.value.trim().slice(0, 60),
      description: description.value.slice(0, 500),
      code: code.value,
      grants: [...grant.querySelectorAll("input:checked")].map((i) => i.value),
      color: existing?.color || "#168aff",
      icon: existing?.icon || "shapes",
      pinned: pin.input.checked,
      data: existing?.data ?? null,
    });
    const feedback = el("p", undefined, "mlg-provider-status");
    feedback.setAttribute("role", "status");
    const quota = el("small");
    let revision = 0;
    async function refreshQuota() {
      const current = ++revision;
      try {
        const { day, month } = await MLGCloud.api("builder/usage");
        if (current !== revision || !p.d.open) return;
        const next = month.remaining === 0 ? month : day;
        const reset = new Date(next.reset).toLocaleString("pt-BR", {
          dateStyle: "short",
          timeStyle: "short",
        });
        quota.textContent =
          "Cota do MLG para criação e busca · " +
          day.remaining +
          " de " +
          day.limit +
          " disponíveis hoje · " +
          month.remaining +
          " de " +
          month.limit +
          " no mês. " +
          (next === day ? "Renovação diária" : "Renovação mensal") +
          " em " +
          reset +
          " (hora local).";
      } catch {
        if (current === revision)
          quota.textContent = "Não foi possível consultar a cota do MLG.";
      }
    }
    refreshQuota();
    const provider = providerPicker(connections().provider);
    const choice = el("label", "IA para criar este app");
    choice.append(provider);
    provider.setAttribute("aria-label", "IA para criar este app");
    const configure = button("", () =>
      aiSettings(provider.value, updateChoice),
    );
    function updateChoice(id) {
      provider.value = id;
      const name = providers[id].split(" ")[0];
      const ready = !!connection(id).key;
      generate.textContent = "Gerar com " + name;
      configure.textContent =
        (ready ? "Editar conexão" : "Conectar") + " · " + name;
      feedback.textContent = ready
        ? ""
        : "Conecte sua própria chave deste provedor para gerar o app.";
    }
    provider.onchange = () => updateChoice(provider.value);
    const generate = button(
      "",
      async () => {
        if (generate.disabled) return;
        const keys = connection(provider.value);
        if (!keys.key || MLGProviderKeyIssue(keys.provider, keys.key)) {
          configure.click();
          return;
        }
        generate.disabled = configure.disabled = provider.disabled = true;
        try {
          if (!description.value.trim()) {
            feedback.textContent =
              "Descreva o que o app deve fazer antes de gerar.";
            description.focus();
            return;
          }
          if (
            !(await ask(
              "Gerar app com IA",
              "Provedor escolhido · " +
                keys.provider +
                ". Usarei sua chave de API para este pedido. O provedor pode consumir créditos. O app fica privado até você decidir publicá-lo.",
            ))
          )
            return;
          feedback.textContent = "Criando seu app…";
          const result = await MLGCloud.api("builder", {
            provider: keys.provider,
            model: keys.model,
            apiKey: keys.key,
            prompt: description.value,
            consent: true,
          }).finally(() => {
            void refreshQuota();
          });
          code.value = result.code;
          feedback.textContent =
            "App gerado. Confira a prévia antes de salvar.";
        } catch (e) {
          feedback.textContent = e.message;
        } finally {
          generate.disabled = configure.disabled = provider.disabled = false;
        }
      },
      "mlg-primary",
    );
    updateChoice(provider.value);
    actions.append(
      generate,
      configure,
      button("Prévia", () => {
        try {
          const app = current();
          if (!app.code) throw Error("Adicione o código primeiro.");
          runApp(app, true);
        } catch (e) {
          p.status.textContent = e.message;
        }
      }),
      button(
        "Salvar privado",
        async () => {
          try {
            const app = current();
            if (!app.name || !app.code) throw Error("Informe nome e código.");
            saveApp(app);
            if (document.getElementById("app-page")) {
              await MLGCloud.flush();
              location.reload();
              return;
            }
            p.d.close();
            if (!existing) editAppearance(app);
          } catch (e) {
            p.status.textContent = e.message;
          }
        },
        "mlg-primary",
      ),
      button("Enviar para App Store", async () => {
        try {
          const app = current();
          if (!app.name || !app.code) throw Error("Informe nome e código.");
          if (
            !(await ask(
              "Publicar código do app",
              "O código e a descrição ficarão públicos após revisão do administrador. Remova dados pessoais, chaves e segredos. Os dados privados de uso não serão publicados.",
            ))
          )
            return;
          const result = await MLGCloud.api("store/publish", {
            name: app.name,
            description: app.description,
            code: app.code,
            consent: true,
          });
          saveApp({ ...app, submission: result.id });
          p.status.textContent =
            "Enviado para revisão. Seu app continua disponível na sua conta.";
        } catch (e) {
          p.status.textContent = e.message;
        }
      }),
    );
    p.body.append(
      name.l,
      description,
      pin.l,
      choice,
      quota,
      actions,
      feedback,
      grant,
      code,
    );
  }
  async function appStore() {
    const p = panel("App Store", true);
    p.status.textContent = "Carregando catálogo…";
    try {
      const result = await MLGCloud.api("store");
      p.status.textContent = result.apps.length
        ? ""
        : "Os primeiros apps públicos aparecerão aqui após revisão.";
      const grid = el("div", undefined, "mlg-store-grid");
      for (const app of result.apps) {
        const card = el("article");
        card.append(
          el("h3", app.name),
          el("p", app.description),
          button("Adicionar ao meu MLG", async () => {
            if (!requireAccount()) return;
            try {
              const result = await MLGCloud.api("store/install", {
                id: app.id,
              });
              const installed = read("mlg.customApps", []).find(
                (x) => x.storeId === app.id,
              );
              saveApp({
                ...result.app,
                id: installed?.id || crypto.randomUUID(),
                storeId: app.id,
                data: installed?.data || null,
                grants: installed?.grants || [],
                color: "#168aff",
                icon: "shapes",
                pinned: true,
              });
              p.status.textContent = "App adicionado à sua gaveta.";
            } catch (e) {
              p.status.textContent = e.message;
            }
          }),
        );
        grid.append(card);
      }
      p.body.append(grid);
    } catch (e) {
      p.status.textContent = e.message;
    }
  }
  function integrations() {
    if (!requireAccount()) return;
    const p = panel("Conectar outras ferramentas"),
      name = label("Nome do serviço"),
      url = label("URL base da API HTTPS", "url"),
      token = label("Token Bearer, se necessário", "password"),
      list = el("div");
    p.body.append(
      el(
        "p",
        "Cadastre a API oficial de um serviço. Uma página comum sem API não pode ser conectada automaticamente. Cada app precisa receber permissão; cada consulta pede sua confirmação.",
      ),
      name.l,
      url.l,
      token.l,
      button("Adicionar integração", () => {
        try {
          const parsed = new URL(url.input.value);
          if (
            parsed.protocol !== "https:" ||
            parsed.username ||
            parsed.password ||
            parsed.search ||
            parsed.hash
          )
            throw Error(
              "Use uma URL base HTTPS sem senha, consulta ou fragmento.",
            );
          if (!name.input.value.trim())
            throw Error("Informe o nome do serviço.");
          const items = read("mlg.integrations", []);
          if (items.length >= 10) throw Error("Limite de 10 integrações.");
          const id = crypto.randomUUID(),
            keys = read("mlg.aiKeys", {});
          keys.integrationTokens = {
            ...keys.integrationTokens,
            [id]: token.input.value,
          };
          write("mlg.aiKeys", keys);
          items.push({
            id,
            name: name.input.value.trim().slice(0, 60),
            url: parsed.href,
          });
          write("mlg.integrations", items);
          token.input.value = "";
          render();
          p.status.textContent =
            "Integração cadastrada. Vincule-a a um app na edição dele.";
        } catch (e) {
          p.status.textContent = e.message;
        }
      }),
      list,
    );
    MLGCloud.eyes(p.body);
    function render() {
      list.replaceChildren();
      for (const item of read("mlg.integrations", [])) {
        const row = el("article");
        row.append(
          el("strong", item.name),
          el("small", new URL(item.url).hostname),
          button("Remover", () => {
            write(
              "mlg.integrations",
              read("mlg.integrations", []).filter((x) => x.id !== item.id),
            );
            const keys = read("mlg.aiKeys", {});
            delete keys.integrationTokens?.[item.id];
            write("mlg.aiKeys", keys);
            render();
          }),
        );
        list.append(row);
      }
    }
    render();
  }
  function sandboxDocument(code, channel) {
    const nonce = document.querySelector("script[nonce]")?.nonce || "",
      parsed = new DOMParser().parseFromString(code, "text/html");
    parsed
      .querySelectorAll("script")
      .forEach((script) => script.setAttribute("nonce", nonce));
    parsed
      .querySelectorAll("meta[http-equiv],base")
      .forEach((node) => node.remove());
    code = parsed.documentElement.outerHTML;
    const bridge = `(()=>{let n=0;const requests=new Map();function send(action,value){return new Promise((resolve,reject)=>{const id=++n;const timeout=setTimeout(()=>{requests.delete(id);reject(Error('Solicitação expirada.'));},60000);requests.set(id,{resolve,reject,timeout});parent.postMessage({channel:${JSON.stringify(channel)},id,action,value},'*');});}addEventListener('message',e=>{if(e.source!==parent||e.data?.channel!==${JSON.stringify(channel)})return;const item=requests.get(e.data.id);if(!item)return;clearTimeout(item.timeout);requests.delete(e.data.id);e.data.error?item.reject(Error(e.data.error)):item.resolve(e.data.result);});window.MLGApp={load:()=>send('load'),save:value=>send('save',value),request:(integrationId,options)=>send('request',{integrationId,...options})};})();`;
    return (
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-' +
      nonce +
      "'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\"><script nonce=\"" +
      nonce +
      '">' +
      bridge +
      "</script>" +
      code
    );
  }
  function runApp(app, preview = false) {
    if (!requireAccount()) return;
    if (!preview && !document.getElementById("app-page")) {
      navigateTo("/apps/?id=" + encodeURIComponent(app.id));
      return;
    }
    const p = preview
        ? panel(app.name || "Prévia", true)
        : {
            d: document.getElementById("app-page"),
            body: document.getElementById("app-runtime"),
          },
      bar = el("div", undefined, "mlg-platform-actions"),
      frame = el("iframe"),
      channel = crypto.randomUUID();
    if (!preview) {
      document.title = app.name + " · Mlg.";
      document.getElementById("private-app-title").textContent = app.name;
      p.d.close = () => navigateTo("/");
    }
    frame.title = app.name || "App";
    frame.className = "mlg-custom-frame";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute(
      "allow",
      "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'",
    );
    frame.srcdoc = sandboxDocument(app.code, channel);
    if (!preview) {
      bar.append(
        button("Editar", () =>
          builder(
            read("mlg.customApps", []).find((a) => a.id === app.id) || app,
          ),
        ),
        button("Ícone e cor", () => editAppearance(app)),
        button(
          app.pinned ? "Retirar do início" : "Adicionar ao início",
          (e) => {
            const current =
              read("mlg.customApps", []).find((a) => a.id === app.id) || app;
            saveApp({ ...current, pinned: !current.pinned });
            e.currentTarget.textContent = current.pinned
              ? "Adicionar ao início"
              : "Retirar do início";
          },
        ),
        button("Remover da gaveta", () => {
          saveApp({
            ...read("mlg.customApps", []).find((a) => a.id === app.id),
            deleted: true,
          });
          p.d.close();
        }),
      );
    }
    bar.append(
      el(
        "small",
        preview
          ? "Prévia isolada · não salva dados"
          : "App isolado · dados separados",
      ),
    );
    p.body.append(bar, frame);
    let pending = false,
      calls = 0,
      windowAt = Date.now();
    const listener = async (e) => {
      if (
        e.source !== frame.contentWindow ||
        e.data?.channel !== channel ||
        !Number.isSafeInteger(e.data.id)
      )
        return;
      const { id, action, value } = e.data;
      const reply = (result, error) => {
        if (p.d.isConnected)
          frame.contentWindow?.postMessage({ channel, id, result, error }, "*");
      };
      if (
        MLGAccount.isGuest ||
        document.documentElement.classList.contains("mlg-locked")
      ) {
        reply(null, "Conta bloqueada.");
        return;
      }
      if (Date.now() - windowAt > 60000) {
        calls = 0;
        windowAt = Date.now();
      }
      if (++calls > 60) {
        reply(null, "Muitas solicitações do app.");
        return;
      }
      try {
        const current =
          read("mlg.customApps", []).find((a) => a.id === app.id) || app;
        if (action === "load") {
          reply(preview ? null : current.data || null);
          return;
        }
        if (action === "save") {
          if (preview) throw Error("A prévia não salva dados.");
          const text = JSON.stringify(value);
          if (text.length > 100000) throw Error("Dados do app excedem 100 KB.");
          saveApp({ ...current, data: value });
          reply(true);
          return;
        }
        if (action !== "request" || preview) throw Error("Ação não permitida.");
        if (pending) throw Error("Aguarde a solicitação anterior.");
        const integration = read("mlg.integrations", []).find(
          (i) => i.id === value?.integrationId,
        );
        if (!integration || !current.grants?.includes(integration.id))
          throw Error("Este app não recebeu permissão para essa integração.");
        const url = new URL(String(value.path || ""), integration.url),
          base = new URL(integration.url);
        if (url.origin !== base.origin || url.username || url.password)
          throw Error("Destino fora da integração.");
        const method = String(value.method || "GET").toUpperCase();
        if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method))
          throw Error("Método inválido.");
        pending = true;
        try {
          if (
            !(await ask(
              "Solicitação de " + app.name,
              method +
                " " +
                url.href +
                "\n" +
                (value.body
                  ? JSON.stringify(value.body).slice(0, 1000)
                  : "Sem corpo de dados.") +
                "\nAutorizar o envio ao serviço externo?",
            ))
          )
            throw Error("Solicitação cancelada.");
          const token =
              read("mlg.aiKeys", {}).integrationTokens?.[integration.id] || "",
            result = await MLGCloud.api("integrations/request", {
              url: url.href,
              method,
              body: value.body,
              authorization: token ? "Bearer " + token : "",
              consent: true,
            });
          reply(result.result);
        } finally {
          pending = false;
        }
      } catch (err) {
        reply(null, err.message);
      }
    };
    window.addEventListener("message", listener);
    p.d.addEventListener(
      "close",
      () => window.removeEventListener("message", listener),
      { once: true },
    );
  }
  function manageApps() {
    const p = panel("Meus apps e lixeira");
    function render() {
      p.body.replaceChildren();
      for (const app of read("mlg.customApps", [])) {
        const row = el("article");
        row.append(
          el("strong", app.name),
          button(app.deleted ? "Restaurar" : "Abrir", () => {
            if (app.deleted) {
              saveApp({ ...app, deleted: false });
              render();
            } else runApp(app);
          }),
          button("Excluir definitivamente", async () => {
            if (
              await ask(
                "Excluir app",
                "O código privado e os dados deste app serão removidos da sua conta.",
              )
            ) {
              write(
                "mlg.customApps",
                read("mlg.customApps", []).filter((a) => a.id !== app.id),
              );
              renderPinned();
              render();
            }
          }),
        );
        p.body.append(row);
      }
    }
    render();
  }
  async function init() {
    await MLGAccount.ready;
    applyWallpaper();
    matchMedia("(max-width:700px)").addEventListener("change", applyWallpaper);
    if (document.getElementById("app-page")) {
      const id = new URLSearchParams(location.search).get("id"),
        app = read("mlg.customApps", []).find((x) => x.id === id && !x.deleted);
      if (app) runApp(app);
      else {
        document.getElementById("app-runtime").textContent = MLGAccount.isGuest
          ? "Entre na sua conta para abrir este app."
          : "Este app não está na sua conta.";
      }
      return;
    }
    if (!document.getElementById("home-screen")) return;
    const custom = el("div", undefined, "app-grid mlg-custom-grid");
    custom.id = "mlg-custom-grid";
    document.getElementById("app-grid").after(custom);
    renderPinned();
    document.addEventListener("pointerdown", (e) => {
      custom.querySelectorAll(".is-editing").forEach((tile) => {
        if (!tile.contains(e.target)) tile.classList.remove("is-editing");
      });
    });
    const dock = el("nav", undefined, "mlg-platform-dock");
    dock.setAttribute("aria-label", "Aplicativos e personalização");
    dock.append(
      button("Buscar apps", () => {
        drawer();
        document.querySelector(".mlg-app-drawer input[type=search]")?.focus();
      }),
      button("Gaveta", drawer),
      button("Criar", () => builder()),
      button("Aparência", appearance),
      button("Meus apps", manageApps),
    );
    if (MLGCloud.user?.role === "admin") {
      const a = el("a", "Admin");
      a.href = "/admin/";
      dock.append(a);
    }
    [
      "magnifying-glass",
      "grip",
      "plus",
      "palette",
      "layer-group",
      "shield-halved",
    ].forEach((glyph, i) => {
      const b = dock.children[i];
      if (!b) return;
      const icon = el("i");
      icon.className = "fa-solid fa-" + glyph;
      icon.setAttribute("aria-hidden", "true");
      b.prepend(icon);
    });
    for (const b of [...dock.children].slice(0, 2)) b.dataset.drawerOpen = "";
    document.body.append(dock);
  }
  window.MLGPlatform = {
    drawer,
    appearance,
    builder,
    integrations,
    appStore,
    runApp,
    sandboxDocument,
    editAppearance,
    renderPinned,
  };
  document.addEventListener("DOMContentLoaded", init);
})();
