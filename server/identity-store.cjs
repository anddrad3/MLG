"use strict";
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
function openStore(directory) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const keyfile = path.join(directory, "identity.key");
  if (!fs.existsSync(keyfile))
    fs.writeFileSync(keyfile, crypto.randomBytes(32), {
      mode: 0o600,
      flag: "wx",
    });
  const key = fs.readFileSync(keyfile);
  if (key.length !== 32) throw Error("Invalid identity key");
  const filename = path.join(directory, "identity.sqlite");
  const db = new DatabaseSync(filename);
  fs.chmodSync(filename, 0o600);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; PRAGMA max_page_count=65536; PRAGMA journal_size_limit=16777216;
 CREATE TABLE IF NOT EXISTS users(
 id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),disabled INTEGER NOT NULL DEFAULT 0,
 public_key TEXT NOT NULL,wrapped_key TEXT NOT NULL,recovery_hash TEXT NOT NULL,
 totp_secret TEXT,totp_pending TEXT,totp_step INTEGER NOT NULL DEFAULT -1,created_at INTEGER NOT NULL,
 version INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL,mfa_at INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS session_owner ON sessions(user_id);
 CREATE TABLE IF NOT EXISTS vaults(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,content TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS challenges(token_hash TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,kind TEXT NOT NULL,payload TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS apps(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,description TEXT NOT NULL,code TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','public','rejected')),version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS installs(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,PRIMARY KEY(user_id,app_id));
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,actor_id TEXT,event TEXT NOT NULL,target_id TEXT,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY,count INTEGER NOT NULL,until INTEGER NOT NULL);`);
  for (const suffix of ["-wal", "-shm"])
    if (fs.existsSync(filename + suffix))
      fs.chmodSync(filename + suffix, 0o600);
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      db.exec("COMMIT");
      return value;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function rate(key, limit, windowMs) {
    const now = Date.now();
    return transaction(() => {
      db.prepare("DELETE FROM throttle WHERE until<?").run(now);
      const row = db
        .prepare("SELECT count,until FROM throttle WHERE key=?")
        .get(key);
      if (row?.count >= limit) return false;
      if (row)
        db.prepare("UPDATE throttle SET count=count+1 WHERE key=?").run(key);
      else {
        if (db.prepare("SELECT count(*) AS n FROM throttle").get().n >= 5000)
          return false;
        db.prepare("INSERT INTO throttle VALUES(?,1,?)").run(
          key,
          now + windowMs,
        );
      }
      return true;
    });
  }
  function event(actor, action, target = null) {
    db.prepare(
      "INSERT INTO events(actor_id,event,target_id,created_at) VALUES(?,?,?,?)",
    ).run(actor, action, target, Date.now());
    db.prepare(
      "DELETE FROM events WHERE id NOT IN (SELECT id FROM events ORDER BY id DESC LIMIT 2000)",
    ).run();
  }
  function clean() {
    db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
    db.prepare("DELETE FROM challenges WHERE expires<?").run(Date.now());
  }
  return {
    db,
    key,
    filename,
    transaction,
    rate,
    event,
    clean,
    close: () => db.close(),
  };
}
module.exports = { openStore };
