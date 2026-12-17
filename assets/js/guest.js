/* Guest browsing never grants access to mutation controls or the AI proxy. */
(() => {
  const guest = () => window.MLGAccount?.isGuest;
  const exempt = (el) =>
    el.closest(
      ".mlg-auth-gate,.mlg-pin-dialog,.mlg-forgot-dialog,.mlg-photo-editor,.mlg-app-drawer input[type=search]",
    );
  function ask(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    MLGAccount.login();
  }
  document.addEventListener(
    "click",
    (e) => {
      if (!guest() || exempt(e.target)) return;
      const b = e.target.closest(
        "button,input,textarea,[contenteditable=true],[role=button]",
      );
      if (!b) return;
      const safe =
        b.closest(
          ".mlg-app-drawer>header,.mlg-drawer-app,.mlg-view-switch,#mlg-mobile-nav,#mlg-desk-tabs,.mlg-ledger-tabs,.mlg-annual-year,#date-picker-modal",
        ) ||
        b.matches(
          "[data-drawer-open],[data-theme-toggle],#theme-toggle-button,[data-view],[data-mobile-screen],[data-desk-panel],[data-ledger],[data-prev],[data-next],.mlg-month-open,.app-icon,.mlg-login-entry,[aria-label=Voltar],[data-close],[data-chat-close],[data-chat-toggle]",
        ) ||
        /^(mlg-box-manage|settings-button|analytics-button|calculator-button|prev-month-button|next-month-button|date-display|open-calendar-grid-btn|close-|cancel-)/.test(
          b.id,
        ) ||
        b.classList.contains("help-button");
      if (!safe) ask(e);
    },
    true,
  );
  document.addEventListener(
    "beforeinput",
    (e) => {
      if (guest() && !exempt(e.target)) ask(e);
    },
    true,
  );
  document.addEventListener(
    "submit",
    (e) => {
      if (guest() && !exempt(e.target)) ask(e);
    },
    true,
  );
})();
