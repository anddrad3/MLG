# Aplicativos

home.js mantém catálogo nativo e layout; platform.js mantém apps privados em mlg.customApps no MLGStorage. O runtime é uma página própria com iframe sandbox allow-scripts, origem opaca e CSP sem rede. A ponte usa source+canal e permissões por integração. Ícones devem vir do catálogo gratuito validado, nunca HTML fornecido pelo usuário. Provedores têm endpoints fixos e limites de saída; chaves só saem para o provedor selecionado.

Consulte [MAP.md](MAP.md) para arquivos e testes.

## Ciclo de vida

- Em [platform.js](../assets/js/platform.js), drawer monta a gaveta sem diálogo. builder cria a definição privada. saveApp atualiza mlg.customApps e renderPinned refaz os atalhos. A cor específica fica em mlg.appColors. Retirar do início conserva código e dados.
- A [página dedicada](../apps/index.html) localiza o ID na conta ativa após sincronizar. Só a prévia do editor abre em diálogo. Alterar código exige testar o isolamento da ponte e as permissões por integração.
- [builder.cjs](../server/builder.cjs) aceita OpenAI, Anthropic, Google Gemini e xAI Grok. A chave escolhida pelo usuário passa pelo backend para o provedor após confirmação. Um modelo opcional substitui o padrão. Trocar de provedor limpa os campos. Use respostas simuladas nos testes.
- O catálogo reúne 1.392 nomes de ícones sólidos do [Font Awesome Free 6.5.2](https://github.com/FortAwesome/Font-Awesome/tree/6.5.2), Fonticons, Inc. Consulte a [licença](https://fontawesome.com/license/free). O navegador carrega os estilos via CDN. A grade nativa usa Lucide.
