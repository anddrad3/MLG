"use strict";
const https = require("node:https"),
  dns = require("node:dns/promises"),
  net = require("node:net");
function isPublicIP(ip) {
  if (net.isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && [0, 168].includes(b)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19, 51].includes(b)) ||
      (a === 203 && b === 0)
    );
  }
  if (net.isIP(ip) === 6) {
    const s = ip.toLowerCase();
    return (
      /^[23][0-9a-f]{3}:/.test(s) &&
      !s.startsWith("2001:db8:") &&
      !s.startsWith("2001:0:") &&
      !s.startsWith("2002:")
    );
  }
  return false;
}
function destination(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw Error("URL inválida.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port && url.port !== "443") ||
    net.isIP(url.hostname.replace(/[\[\]]/g, "")) ||
    url.hostname === "localhost" ||
    !url.hostname.includes(".")
  )
    throw Error(
      "Use uma API HTTPS pública, sem credenciais na URL ou portas alternativas.",
    );
  return url;
}
async function requestJSON(raw, options = {}, lookup = dns.lookup) {
  const url = destination(raw);
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((a) => !isPublicIP(a.address)))
    throw Error("Destino privado, reservado ou local bloqueado.");
  const address = addresses[0];
  return new Promise((resolve, reject) => {
    const payload =
      options.body === undefined ? null : JSON.stringify(options.body);
    const req = https.request(
      url,
      {
        method: options.method || "GET",
        headers: {
          Accept: "application/json",
          ...(payload
            ? {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload),
              }
            : {}),
          ...(options.authorization
            ? { Authorization: options.authorization }
            : {}),
        },
        lookup: (host, settings, cb) =>
          settings.all
            ? cb(null, [address])
            : cb(null, address.address, address.family),
        timeout: 12000,
        agent: false,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400) {
          res.resume();
          reject(Error("Redirecionamentos de API são bloqueados."));
          return;
        }
        if (
          !/^application\/(?:[\w.+-]*\+)?json(?:;|$)/i.test(
            res.headers["content-type"] || "",
          )
        ) {
          res.resume();
          reject(Error("A integração precisa retornar JSON."));
          return;
        }
        let size = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > 512000) {
            res.destroy();
            reject(Error("Resposta excedeu 500 KB."));
          } else chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks));
            if (res.statusCode < 200 || res.statusCode >= 300) {
              reject(Error("A API recusou a solicitação."));
              return;
            }
            resolve(data);
          } catch {
            reject(Error("JSON inválido."));
          }
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(Error("A API demorou demais.")));
    req.on("error", reject);
    req.end(payload);
  });
}
module.exports = { requestJSON, isPublicIP, destination };
