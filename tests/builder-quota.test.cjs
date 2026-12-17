"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { openStore } = require("../server/identity-store.cjs");
const { createBuilderQuota } = require("../server/builder-quota.cjs");
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlg-quota-")),
    store = openStore(dir);
  t.after(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const now = Date.now(),
    iso = new Date(now).toISOString();
  store.db
    .prepare(
      "INSERT INTO users(id,email,name,password_hash,public_key,wrapped_key,recovery_hash,created_at) VALUES('one','a@example.test','Test','x','x','x','x',?)",
    )
    .run(now);
  const dayKey = "builder-day:one:" + iso.slice(0, 10),
    monthKey = "builder-month:one:" + iso.slice(0, 7);
  return { store, dayKey, monthKey, now };
}
test("one-time quota correction retains prior successes and never modifies other counters", (t) => {
  const { store, dayKey, monthKey, now } = fixture(t);
  const insert = store.db.prepare("INSERT INTO throttle VALUES(?,?,?)");
  for (const [key, n] of [
    [dayKey, 5],
    [monthKey, 10],
    ["builder-check:one", 4],
  ])
    insert.run(key, n, now + 86400000);
  store.event("one", "app.generated");
  const usage = createBuilderQuota(store).usage("one");
  assert.equal(usage.day.remaining, 4);
  assert.equal(usage.month.remaining, 19);
  assert.equal(
    store.db
      .prepare("SELECT count FROM throttle WHERE key='builder-check:one'")
      .get().count,
    4,
  );
  store.db.prepare("UPDATE throttle SET count=2 WHERE key=?").run(dayKey);
  assert.equal(createBuilderQuota(store).usage("one").day.remaining, 3);
});
test("with an incomplete audit history, migration keeps the original counters", (t) => {
  const { store, dayKey, now } = fixture(t);
  store.db
    .prepare("INSERT INTO throttle VALUES(?,?,?)")
    .run(dayKey, 5, now + 86400000);
  store.db
    .prepare(
      "INSERT INTO events(id,event,created_at) VALUES(4,'app.generated',?)",
    )
    .run(now);
  assert.equal(createBuilderQuota(store).usage("one").day.remaining, 0);
});
test("concurrent requests reserve atomically and a denial returns exactly its own slot", async (t) => {
  const { store } = fixture(t),
    quota = createBuilderQuota(store),
    finish = [];
  const send = quota.forAccount(
    "one",
    () => new Promise((r) => finish.push(r)),
  );
  const pending = Array.from({ length: 5 }, () => send());
  await assert.rejects(send(), /diário/);
  assert.equal(finish.length, 5);
  assert.equal(quota.usage("one").month.remaining, 15);
  finish.forEach((resolve, i) => resolve({ status: i === 2 ? 401 : 200 }));
  await Promise.all(pending);
  assert.equal(quota.usage("one").day.remaining, 1);
  assert.equal(quota.usage("one").month.remaining, 16);
});
test("monthly denial leaves the daily counter intact and dates roll over in UTC", async (t) => {
  const { store, monthKey, now } = fixture(t),
    quota = createBuilderQuota(store);
  store.db
    .prepare("INSERT INTO throttle VALUES(?,?,?)")
    .run(monthKey, 20, now + 86400000);
  await assert.rejects(
    quota.forAccount("one", () => assert.fail())(),
    /mensal/,
  );
  const current = quota.usage("one");
  assert.equal(current.day.remaining, 5);
  assert.equal(quota.usage("one", current.month.reset).month.remaining, 20);
  assert.equal(new Date(current.day.reset).getUTCHours(), 0);
});
