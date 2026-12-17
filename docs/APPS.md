# Aplicativos

home.js mantém catálogo nativo e layout; platform.js mantém apps privados em mlg.customApps no MLGStorage. O runtime é uma página própria com iframe sandbox allow-scripts, origem opaca e CSP sem rede. A ponte usa source+canal e permissões por integração. Ícones devem vir do catálogo gratuito validado, nunca HTML fornecido pelo usuário. Provedores têm endpoints fixos e limites de saída; chaves só saem para o provedor selecionado.

Consulte [MAP.md](MAP.md) para arquivos e testes.

## Ciclo de vida

- Em [platform.js](../assets/js/platform.js), drawer monta a gaveta sem diálogo. builder cria a definição privada. saveApp atualiza mlg.customApps e renderPinned refaz os atalhos. A cor específica fica em mlg.appColors. Retirar do início conserva código e dados.
- A [página dedicada](../apps/index.html) localiza o ID na conta ativa após sincronizar. Só a prévia do editor abre em diálogo. Alterar código exige testar o isolamento da ponte e as permissões por integração.
- [builder.cjs](../server/builder.cjs) aceita OpenAI, Anthropic, Google Gemini e xAI Grok. A chave escolhida pelo usuário passa pelo backend para o provedor após confirmação. Um modelo opcional substitui o padrão. Trocar de provedor limpa os campos. Use respostas simuladas nos testes.
- O catálogo reúne 1.392 nomes de ícones sólidos do [Font Awesome Free 6.5.2](https://github.com/FortAwesome/Font-Awesome/tree/6.5.2), Fonticons, Inc. Consulte a [licença](https://fontawesome.com/license/free). O navegador carrega os estilos via CDN. A grade nativa usa Lucide.

## Diagnóstico do criador

Em **Criar → Minha IA**, selecione OpenAI e use **Testar acesso ao modelo**. O teste chama a [consulta de metadados](https://developers.openai.com/api/reference/resources/models/methods/retrieve/) com a chave digitada. O modelo padrão é gpt-5-mini. Confira o faturamento da API separadamente. Uma consulta bem-sucedida não garante saldo nem acesso à geração. Uma chave restrita a gerar respostas pode recusar a leitura de modelos.

- O POST autenticado em /api/builder/check exige consentimento e permite seis consultas em dez minutos por conta. O servidor envia um único GET ao host fixo da OpenAI. Sem prompt, geração, gravação de chave ou uso da cota de criação.
- O POST /api/builder mantém os limites por conta de cinco tentativas ao dia e vinte ao mês. A busca e a geração compartilham esses limites. Uma nova tentativa de geração exige confirmação explícita e pode consumir créditos.
- Em [builder.cjs](../server/builder.cjs), providerFailure traduz apenas códigos conhecidos e o status HTTP recebido. Nunca encaminhe aos usuários ou logs a mensagem original do provedor, que pode incluir segredos. O status HTTP exibido se refere ao provedor. A resposta do MLG a uma recusa externa usa HTTP 502.
- Use [identity.test.cjs](../tests/identity.test.cjs) com respostas simuladas para testar falhas, autenticação, limites e sigilo.

### Chave recusada pela OpenAI

O [validador compartilhado](../assets/js/provider-key.js) verifica padrões conhecidos antes de salvar, testar, buscar ou gerar, com nova validação no backend antes da chamada externa. Uma chave sem alerta ainda pode ser inválida. Não selecione outro provedor automaticamente, não faça tentativas com terceiros e não registre o texto de erros externos.

Em caso de HTTP 401, confirme a origem em [Chaves da OpenAI Platform](https://platform.openai.com/api-keys). O campo espera apenas a chave completa. Se o provedor informar restrição de rede ou organização, confira as permissões do projeto. O resultado da consulta usa os campos atuais. Escolha Salvar conexão para que a busca e o criador passem a usar os novos dados. Um erro de autenticação não comprova falta de crédito.
