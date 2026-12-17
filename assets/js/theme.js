/* Shared theme: account storage is authoritative; messages contain no private data. */
(() => {
  const root = document.documentElement,
    media = matchMedia("(prefers-color-scheme: dark)");
  let preference = "system",
    active = "",
    channel;
  const resolved = () =>
    preference === "system" ? (media.matches ? "dark" : "light") : preference;
  function apply() {
    const value = resolved();
    root.classList.toggle("dark", value === "dark");
    root.classList.toggle("light", value === "light");
    root.dataset.theme = value;
    root.style.colorScheme = value;
    document.querySelectorAll("[data-theme-toggle]").forEach((b) => {
      b.innerHTML =
        '<i class="fa-solid fa-' +
        (value === "dark" ? "sun" : "moon") +
        '" aria-hidden="true"></i>';
      b.setAttribute(
        "aria-label",
        value === "dark" ? "Usar tema claro" : "Usar tema escuro",
      );
    });
    window.dispatchEvent(
      new CustomEvent("mlg-theme-change", { detail: value }),
    );
  }
  function read() {
    active = window.MLGStorage?.activeId || "";
    try {
      const value = window.MLGStorage?.getItem("theme");
      preference = ["dark", "light"].includes(value) ? value : "system";
    } catch {
      preference = "system";
    }
    apply();
  }
  function set(value, broadcast = true) {
    if (!["dark", "light", "system"].includes(value)) return;
    preference = value;
    try {
      MLGStorage.setItem("theme", value);
    } catch {}
    apply();
    if (broadcast)
      channel?.postMessage({ account: MLGStorage.activeId, value });
  }
  function button() {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "mlg-theme-toggle";
    b.dataset.themeToggle = "";
    b.onclick = () => set(resolved() === "dark" ? "light" : "dark");
    return b;
  }
  apply();
  media.addEventListener("change", () => {
    if (preference === "system") apply();
  });
  document.addEventListener("DOMContentLoaded", async () => {
    await window.MLGAccount?.ready;
    read();
    active = window.MLGStorage?.activeId || "";
    try {
      channel = new BroadcastChannel("mlg-theme");
      channel.onmessage = (e) => {
        if (
          e.data?.account === active &&
          ["dark", "light", "system"].includes(e.data.value)
        ) {
          preference = e.data.value;
          apply();
        }
      };
    } catch {}
    window.addEventListener("mlg-profile-change", read);
    const mount = () => {
      const target = document.querySelector(
        ".profile-header,.admin-header,[data-app-page-header]",
      );
      if (target && !target.querySelector("[data-theme-toggle]")) {
        target.append(button());
        apply();
      }
    };
    mount();
    window.addEventListener("mlg-home-ready", () => queueMicrotask(mount));
    window.addEventListener("mlg-profile-change", () => queueMicrotask(mount));
  });
  window.MLGTheme = {
    set,
    refresh: read,
    button,
    get value() {
      return resolved();
    },
  };
})();
