/* Shared password policy. Existing passwords continue to work at sign-in. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object") module.exports = api;
  else root.MLGCredentials = api;
})(globalThis, () => {
  function suggest(length = 18) {
    const chars =
      "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?";
    let s;
    do {
      s = Array.from(
        crypto.getRandomValues(
          new Uint32Array(Math.max(18, Math.min(128, Number(length) || 18))),
        ),
        (n) => chars[n % chars.length],
      ).join("");
    } while (!inspect(s).strong);
    return s;
  }
  function inspect(value) {
    const s = String(value);
    const missing = [];
    if (s.length < 8) missing.push("pelo menos 8 caracteres");
    if (!/[a-z]/.test(s)) missing.push("letras minúsculas");
    if (!/[A-Z]/.test(s)) missing.push("letras maiúsculas");
    if (!/\d/.test(s)) missing.push("números");
    if (!/[^A-Za-z0-9\s]/.test(s)) missing.push("símbolos");
    const sequence =
      /(?:012|123|234|345|456|567|678|789|987|876|765|654|543|432|321|210)/.test(
        s,
      );
    const valid = !missing.length && s.length <= 128 && !sequence,
      strong = valid && s.length >= 12;
    return {
      strong,
      valid,
      score: strong ? 3 : valid ? 2 : 1,
      label: strong ? "Forte" : valid ? "Média" : "Fraca",
      message: strong
        ? "Senha forte. Guarde-a em um gerenciador."
        : valid
          ? "Senha média aceita. Use 12 ou mais caracteres para torná-la forte."
          : missing.length
            ? "Adicione " + missing.join(", ") + "."
            : sequence
              ? "Evite sequências de 3 números como 123 ou 654."
              : "Use no máximo 128 caracteres.",
    };
  }
  return { inspect, suggest };
});
