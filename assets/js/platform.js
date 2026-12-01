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
      value = (mobile ? data.mobile : data.desktop) || data.desktop;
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
  function openApp(app) {
    if (app.builtin) {
      MLGHome.open(app.id);
      return;
    }
    runApp(app);
  }
  function drawer() {
    const p = panel("Seus aplicativos", true),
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
          icon = el("span", app.builtin ? "◈" : "▦");
        icon.style.backgroundColor = /^#[0-9a-f]{6}$/i.test(app.color || "")
          ? app.color
          : "#168aff";
        b.append(
          icon,
          el("strong", app.name),
          el("small", app.builtin ? "MLG" : "Seu app"),
        );
        grid.append(b);
      }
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
    p.body.append(search, toolbar, grid);
    const ai = button("Buscar com IA", async () => {
      try {
        if (!requireAccount()) return;
        const keys = read("mlg.aiKeys", {});
        if (!keys.provider || !keys.key) {
          aiSettings();
          throw Error("Conecte sua chave para usar a busca com IA.");
        }
        if (
          !(await ask(
            "Busca com IA",
            "Enviarei a busca e os nomes dos apps ao provedor escolhido, usando sua cota de API.",
          ))
        )
          return;
        const result = await MLGCloud.api("builder", {
          mode: "search",
          provider: keys.provider,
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
  }
  function aiSettings() {
    if (!requireAccount()) return;
    const p = panel("Conectar minha IA"),
      saved = read("mlg.aiKeys", {}),
      select = el("select");
    for (const [value, name] of [
      ["openai", "OpenAI API"],
      ["anthropic", "Anthropic API"],
    ]) {
      const o = el("option", name);
      o.value = value;
      select.append(o);
    }
    select.value = saved.provider || "openai";
    const key = label("Chave de API", "password", saved.key || "");
    key.input.autocomplete = "off";
    p.body.append(
      el(
        "p",
        "Use uma chave de API do provedor. Tokens de sessão do Codex ou Claude Code não são chaves de API. As chamadas usam sua conta e podem consumir créditos. A IA financeira do MLG continua com sua cota separada.",
      ),
      select,
      key.l,
      button("Salvar conexão", () => {
        if (!key.input.value.trim()) {
          p.status.textContent = "Informe sua chave de API.";
          return;
        }
        write("mlg.aiKeys", {
          ...saved,
          provider: select.value,
          key: key.input.value.trim(),
        });
        p.status.textContent = MLGCloud.user
          ? "Conexão guardada no espaço cifrado da conta."
          : "Chave disponível somente nesta sessão. Migre para uma conta para sincronizar com criptografia.";
      }),
      button("Remover chave", () => {
        write("mlg.aiKeys", { ...saved, provider: "", key: "" });
        key.input.value = "";
        p.status.textContent = "Chave removida.";
      }),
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
  }
  function builder(existing) {
    if (!requireAccount()) return;
    const p = panel(existing ? "Editar app" : "Criar seu app", true),
      name = label("Nome do app", "text", existing?.name || ""),
      description = el("textarea"),
      code = el("textarea"),
      actions = el("div", undefined, "mlg-platform-actions");
    name.input.maxLength = 60;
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
    const current = () => ({
      ...(existing || {}),
      id: existing?.id || crypto.randomUUID(),
      name: name.input.value.trim().slice(0, 60),
      description: description.value.slice(0, 500),
      code: code.value,
      grants: [...grant.querySelectorAll("input:checked")].map((i) => i.value),
      color: "#168aff",
      data: existing?.data || null,
    });
    actions.append(
      button("Gerar com minha IA", async () => {
        try {
          const keys = read("mlg.aiKeys", {});
          if (!keys.key) {
            aiSettings();
            return;
          }
          if (
            !(await ask(
              "Gerar app com IA",
              "Usarei sua chave de API para este pedido. O provedor pode consumir créditos. O app fica privado até você decidir publicá-lo.",
            ))
          )
            return;
          p.status.textContent = "Criando seu app…";
          const result = await MLGCloud.api("builder", {
            provider: keys.provider,
            apiKey: keys.key,
            prompt: description.value,
            consent: true,
          });
          code.value = result.code;
          p.status.textContent =
            "App gerado. Confira a prévia antes de salvar.";
        } catch (e) {
          p.status.textContent = e.message;
        }
      }),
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
        () => {
          try {
            const app = current();
            if (!app.name || !app.code) throw Error("Informe nome e código.");
            saveApp(app);
            p.d.close();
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
    p.body.append(name.l, description, actions, grant, code);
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
    const p = panel(app.name || "Prévia", true),
      bar = el("div", undefined, "mlg-platform-actions"),
      frame = el("iframe"),
      channel = crypto.randomUUID();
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
        button("Editar", () => builder(app)),
        button("Remover da gaveta", () => {
          saveApp({ ...app, deleted: true });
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
    if (!document.getElementById("home-screen")) return;
    const dock = el("nav", undefined, "mlg-platform-dock");
    dock.setAttribute("aria-label", "Aplicativos e personalização");
    dock.append(
      button("⌕ Buscar apps", drawer),
      button("▦ Gaveta", drawer),
      button("＋ Criar", () => builder()),
      button("◐ Aparência", appearance),
      button("Meus apps", manageApps),
    );
    if (MLGCloud.user?.role === "admin") {
      const a = el("a", "Admin");
      a.href = "/admin/";
      dock.append(a);
    }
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
  };
  document.addEventListener("DOMContentLoaded", init);
})();
