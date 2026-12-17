/* Local checks only. The provider is the authority on key validity. */
(function (root) {
  function issue(provider, key) {
    if (typeof key !== "string" || !key) return "Informe sua chave de API.";
    if (/\*{2}|…|\.{3}|•{2}/.test(key))
      return "A chave parece estar mascarada. Use a chave completa que você recebeu ao criá-la.";
    if (/^(?:bearer\s|authorization:|[\w-]+\s*=|["'`])|["'`]$/i.test(key))
      return "Cole somente a chave, sem aspas, nome da variável ou prefixo Bearer.";
    if (
      /^(?:sk-admin-|sk-sess-|sess-|eyJ[\w-]+\.|gh[pousr]_|github_pat_)/.test(
        key,
      )
    )
      return "Use uma chave de API do projeto. Não use credenciais de sessão, de administração ou do GitHub.";
    const other = [
      [
        "gemini",
        /^(?:AIza|AQ\.)/,
        "uma chave do Google. Confira a origem e selecione Gemini se ela veio do Google AI Studio",
      ],
      ["grok", /^xai-/, "uma chave da xAI. Confira a origem e selecione Grok"],
      [
        "anthropic",
        /^sk-ant-/,
        "uma chave da Anthropic. Confira a origem e selecione Anthropic",
      ],
      [
        "openai",
        /^sk-(?:proj|svcacct)-/,
        "uma chave da OpenAI. Confira a origem e selecione OpenAI",
      ],
      [
        "other",
        /^(?:sk-or-|sk-live-|sk_live_|sk_test_|gsk_|hf_)/,
        "uma chave de outro serviço. Use a chave emitida pelo provedor selecionado",
      ],
    ].find(([id, format]) => provider !== id && format.test(key));
    if (other) return "Parece " + other[2] + ".";
    if (key.length < 20 || key.length > 300 || !/^[!-~]+$/.test(key))
      return "Confira se a chave foi copiada por inteiro, sem espaços ou quebras de linha.";
    return "";
  }
  if (typeof module === "object" && module.exports) module.exports = issue;
  else root.MLGProviderKeyIssue = issue;
})(globalThis);
