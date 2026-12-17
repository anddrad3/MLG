"use strict";

class BuilderLimitError extends Error {
  constructor(message) {
    super(message);
    this.status = 429;
  }
}

// BYOK only. This module never touches the Financial assistant's budget.
function periods(user, now) {
  const date = new Date(now),
    iso = date.toISOString();
  return [
    {
      key: "builder-day:" + user + ":" + iso.slice(0, 10),
      limit: 5,
      reset: Date.parse(iso.slice(0, 10) + "T00:00:00Z") + 86400000,
    },
    {
      key: "builder-month:" + user + ":" + iso.slice(0, 7),
      limit: 20,
      reset: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
    },
  ];
}

function createBuilderQuota(store) {
  const { db, transaction } = store;
  const read = db.prepare("SELECT count FROM throttle WHERE key=?");
  const write = db.prepare(
    "INSERT INTO throttle(key,count,until) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,until=excluded.until",
  );
  const used = (period) => read.get(period.key)?.count || 0;

  // Prior versions counted even locally rejected requests. Reconcile once,
  // only where the complete successful generation/search history is available.
  transaction(() => {
    const marker = "builder-quota-v2";
    if (db.prepare("SELECT 1 FROM settings WHERE key=?").get(marker)) return;
    const history = db
      .prepare("SELECT count(*) AS n,max(id) AS last FROM events")
      .get();
    const now = Date.now();
    if (history.n > 0 && history.last === history.n) {
      const success = db.prepare(
        "SELECT count(*) AS n FROM events WHERE event='app.generated' AND actor_id=? AND created_at>=?",
      );
      const day = Date.parse(
        new Date(now).toISOString().slice(0, 10) + "T00:00:00Z",
      );
      const month = Date.parse(
        new Date(now).toISOString().slice(0, 7) + "-01T00:00:00Z",
      );
      for (const { id } of db.prepare("SELECT id FROM users").all()) {
        periods(id, now).forEach((p, i) => {
          const before = used(p);
          if (!before) return;
          const confirmed = success.get(id, i === 0 ? day : month).n;
          if (confirmed < before) write.run(p.key, confirmed, p.reset);
        });
      }
    }
    db.prepare("INSERT INTO settings(key,value) VALUES(?,?)").run(
      marker,
      String(now),
    );
  });

  function usage(id, now = Date.now()) {
    const [day, month] = periods(id, now).map((p) => ({
      remaining: Math.max(0, p.limit - used(p)),
      limit: p.limit,
      reset: p.reset,
    }));
    return { day, month };
  }
  function forAccount(id, upstream = fetch) {
    return async (url, options) => {
      // Called only after validation. Reserve both slots atomically before I/O.
      const slots = periods(id, Date.now());
      transaction(() => {
        for (const period of [...slots].reverse()) {
          if (used(period) >= period.limit) {
            const name = period === slots[0] ? "diário" : "mensal";
            const reset = new Date(period.reset).toLocaleString("pt-BR", {
              timeZone: "America/Sao_Paulo",
              dateStyle: "short",
              timeStyle: "short",
            });
            throw new BuilderLimitError(
              "Limite " +
                name +
                " do MLG atingido. Disponível em " +
                reset +
                " (Brasília).",
            );
          }
        }
        for (const period of slots)
          write.run(period.key, used(period) + 1, period.reset);
      });
      const response = await upstream(url, options);
      // Do not retry. Timeouts and incomplete output may have consumed credits.
      if (
        [400, 401, 402, 403, 404, 409, 413, 422, 429].includes(response.status)
      ) {
        transaction(() => {
          const refund = db.prepare(
            "UPDATE throttle SET count=count-1 WHERE key=? AND count>0",
          );
          for (const period of slots) refund.run(period.key);
        });
      }
      return response;
    };
  }
  return { usage, forAccount };
}
module.exports = { createBuilderQuota, BuilderLimitError };
