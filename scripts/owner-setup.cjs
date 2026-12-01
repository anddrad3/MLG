/* Run only via the hosting owner's shell. The link is a short-lived one-time credential. */
"use strict";
const path = require("node:path"),
  fs = require("node:fs"),
  { openStore } = require("../server/identity-store.cjs"),
  { token, digest } = require("../server/identity-crypto.cjs");
const email = process.argv[2]?.trim().toLowerCase(),
  origin = process.env.PUBLIC_ORIGIN,
  output = process.argv[3];
if (
  !email ||
  !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
  !origin?.startsWith("https://") ||
  !output
)
  throw Error(
    "Usage: PUBLIC_ORIGIN=https://site node scripts/owner-setup.cjs owner@email /private/path/setup-link.txt",
  );
const store = openStore(
  process.env.MLG_DATA_DIR || path.join(__dirname, "../data"),
);
try {
  if (store.db.prepare("SELECT id FROM users WHERE email=?").get(email))
    throw Error(
      "Account already exists. Verify ownership out of band before assigning administrator; no automatic promotion.",
    );
  const claim = token();
  store.transaction(() => {
    store.db
      .prepare(
        "INSERT INTO settings VALUES('owner-email',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(email);
    store.db
      .prepare(
        "INSERT INTO settings VALUES('owner-claim',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(
        JSON.stringify({ hash: digest(claim), expires: Date.now() + 86400000 }),
      );
  });
  fs.writeFileSync(
    output,
    origin + "/#admin-claim=" + encodeURIComponent(claim),
    { mode: 0o600 },
  );
  console.log(
    "Owner reserved. Private setup link written to the requested file (24 hours).",
  );
} finally {
  store.close();
}
