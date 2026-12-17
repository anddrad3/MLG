const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  { JSDOM } = require("jsdom");
function fixture(t) {
  const { window: w } = new JSDOM("<body></body>", {
    runScripts: "outside-only",
    url: "https://mlg.test",
  });
  t.after(() => w.close());
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.MLGAccount = { ready: new Promise(() => {}), isGuest: false };
  const data = new Map(),
    requests = [];
  w.MLGStorage = {
    getItem: (key) => data.get(key),
    setItem: (key, value) => data.set(key, value),
  };
  w.MLGCloud = {
    user: {},
    eyes: () => {},
    api: async (path, body) => {
      if (path === "builder/usage")
        return { day: { remaining: 3 }, month: { remaining: 20 } };
      requests.push({ path, body });
      return { code: "<p>ok</p>" };
    },
  };
  for (const module of ["provider-key", "platform", "profile"])
    w.eval(fs.readFileSync("assets/js/" + module + ".js", "utf8"));
  return { w, data, requests };
}
test("creator keeps independent keys, upgrades the original connection and sends only the confirmed choice", async (t) => {
  const { w, data, requests } = fixture(t),
    d = w.document;
  const old = "original-openai-test-" + "a".repeat(20),
    other = "google-test-" + "b".repeat(20);
  data.set(
    "mlg.aiKeys",
    JSON.stringify({
      provider: "openai",
      key: old,
      model: "custom",
      integrationTokens: { id: "token" },
    }),
  );
  w.MLGPlatform.builder();
  const button = (text) =>
    [...d.querySelectorAll("button")].find((b) =>
      b.textContent.startsWith(text),
    );
  const choose = d.querySelector("select");
  assert.deepEqual(
    [...choose.options].map((o) => o.value),
    ["openai", "anthropic", "gemini", "grok"],
  );
  choose.value = "gemini";
  choose.onchange();
  button("Gerar com Gemini").click();
  const setup = d.querySelector("dialog:last-child"),
    key = setup.querySelector("input[type=password]");
  assert.equal(key.value, "");
  key.value = other;
  button("Salvar conexão").click();
  const saved = JSON.parse(data.get("mlg.aiKeys"));
  assert.equal(saved.connections.openai.key, old);
  assert.equal(saved.integrationTokens.id, "token");
  assert.equal(saved.connections.gemini.key, other);
  assert.equal(saved.key, undefined);
  setup.close();
  d.querySelector("textarea").value = "Create a list";
  const pending = button("Gerar com Gemini").onclick();
  assert.equal(requests.length, 0);
  button("Autorizar esta vez").click();
  await pending;
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.apiKey, other);
  assert.equal(requests[0].body.provider, "gemini");
  assert.equal(requests[0].body.model, "");
  choose.value = "openai";
  choose.onchange();
  button("Editar conexão").click();
  assert.equal(d.querySelector("input[type=password]").value, old);
  button("Remover chave").click();
  assert.equal(
    JSON.parse(data.get("mlg.aiKeys")).connections.gemini.key,
    other,
  );
});
test("emoji picker renders immediately before catalog and filters the entire set in batches", async (t) => {
  const { w } = fixture(t),
    d = w.document;
  let chosen;
  const pending = w.MLGProfile.emojiPicker((v) => (chosen = v));
  const grid = d.querySelector(".mlg-emoji-grid");
  assert.ok(grid.children.length > 0);
  w.eval(fs.readFileSync("assets/js/emojis.js", "utf8"));
  d.querySelector("script").onload();
  await pending;
  assert.equal(grid.children.length, 70);
  const input = d.querySelector(".mlg-emoji-popover input");
  input.value = w.MLGEmojis.at(-1)[0];
  input.oninput();
  grid.querySelector("button").click();
  assert.equal(chosen, input.value);
});
