document.addEventListener("DOMContentLoaded", async () => {
  await MLGAccount.ready;
  const login = document.querySelector("[data-open-login]");
  login.hidden = !MLGAccount.isGuest;
  login.onclick = () => MLGAccount.login();
});
