"use strict";
const { execFileSync } = require("node:child_process"),
  path = require("node:path");
const cwd = path.join(__dirname, "..");
let cache = null,
  expires = 0;
function history() {
  if (cache && expires > Date.now()) return cache;
  const output = execFileSync(
    "git",
    [
      "log",
      "--max-count=500",
      "--date=iso-strict",
      "--format=%H%x1f%aI%x1f%s%x1f%b%x1e",
    ],
    { cwd, encoding: "utf8", maxBuffer: 2e6, timeout: 5000, windowsHide: true },
  );
  cache = {
    version: require("../package.json").version,
    commits: output
      .split("\x1e")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((line) => {
        const [id, date, title, ...description] = line.split("\x1f");
        return { id, date, title, description: description.join(" ").trim() };
      }),
  };
  expires = Date.now() + 300000;
  return cache;
}
function detail(id) {
  if (!/^[a-f0-9]{40}$/.test(id))
    throw Object.assign(Error("Versão inválida."), { status: 400 });
  return execFileSync(
    "git",
    ["show", "--format=fuller", "--stat", "--no-renames", id],
    {
      cwd,
      encoding: "utf8",
      maxBuffer: 200000,
      timeout: 5000,
      windowsHide: true,
    },
  );
}
module.exports = { history, detail };
