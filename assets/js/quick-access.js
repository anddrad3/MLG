/* Both methods are enrolled; either one can unlock this device. Server login is separate. */
(() => {
  function setup(profile, derive, save) {
    const d = document.createElement("dialog");
    d.className = "mlg-dialog mlg-pin-dialog";
    d.innerHTML =
      '<form class="mlg-account-form"><h2>PIN e desenho</h2><p>Cadastre os dois. Depois, use o que preferir em cada acesso.</p><div class="mlg-two"><label>PIN de 4 dígitos<input name="pin" type="password" inputmode="numeric" maxlength="4" required></label><label>Repita o PIN<input name="confirm" type="password" inputmode="numeric" maxlength="4" required></label></div><div class="mlg-two"><div><small>Desenho</small><div data-pattern></div></div><div><small>Repita o desenho</small><div data-repeat></div></div></div><p role="status"></p><button class="mlg-primary">Salvar os dois métodos</button><button type="button" data-cancel>Cancelar</button></form>';
    const pattern = MLGPattern(d.querySelector("[data-pattern]")),
      repeat = MLGPattern(d.querySelector("[data-repeat]"));
    window.MLGCloud?.eyes(d);
    document.body.append(d);
    d.showModal();
    d.querySelector("[data-cancel]").onclick = () => d.close();
    d.onclose = () => d.remove();
    d.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const f = d.querySelector("form").elements,
        b = d.querySelector(".mlg-primary");
      b.disabled = true;
      try {
        if (!/^\d{4}$/.test(f.pin.value) || f.pin.value !== f.confirm.value)
          throw Error("Escolha e confirme um PIN de 4 dígitos.");
        if (pattern().length < 4 || pattern() !== repeat())
          throw Error("Escolha e repita um desenho com 4 ou mais pontos.");
        const salt = () =>
            btoa(
              String.fromCharCode(
                ...crypto.getRandomValues(new Uint8Array(16)),
              ),
            ),
          pinSalt = salt(),
          patternSalt = salt();
        await save({
          ...profile,
          pinMode: "both",
          pinSalt,
          pinHash: await derive(f.pin.value, pinSalt),
          patternSalt,
          patternHash: await derive(pattern(), patternSalt),
        });
        d.close();
      } catch (e) {
        d.querySelector("[role=status]").textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    return d;
  }
  function methodPicker(d, profile) {
    const drawing = d.querySelector("[data-pattern]"),
      input = d.querySelector("[data-pin]");
    let mode = profile.pinMode === "pattern" ? "pattern" : "pin";
    if (profile.patternHash && profile.pinHash) {
      const tabs = document.createElement("div");
      tabs.className = "mlg-method-tabs";
      for (const [id, name] of [
        ["pin", "PIN"],
        ["pattern", "Desenho"],
      ]) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = name;
        b.dataset.method = id;
        b.onclick = () => {
          mode = id;
          render();
        };
        tabs.append(b);
      }
      drawing.before(tabs);
    }
    function render() {
      drawing.hidden = mode !== "pattern";
      input.hidden = mode !== "pin";
      d.querySelectorAll("[data-method]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.method === mode)),
      );
    }
    render();
    window.MLGCloud?.eyes(d);
    return () => mode;
  }
  window.MLGQuickAccess = { setup, methodPicker };
})();
