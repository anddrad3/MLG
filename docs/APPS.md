# Aplicativos

home.js mantém catálogo nativo e layout; platform.js mantém apps privados em mlg.customApps no MLGStorage. O runtime é uma página própria com iframe sandbox allow-scripts, origem opaca e CSP sem rede. A ponte usa source+canal e permissões por integração. Ícones devem vir do catálogo gratuito validado, nunca HTML fornecido pelo usuário. Provedores têm endpoints fixos e limites de saída; chaves só saem para o provedor selecionado.

Consulte [MAP.md](MAP.md) para arquivos e testes.

## Ciclo de vida

- Em [platform.js](../assets/js/platform.js), drawer monta a gaveta sem diálogo. builder cria a definição privada. saveApp atualiza mlg.customApps e renderPinned refaz os atalhos. A cor específica fica em mlg.appColors. Retirar do início conserva código e dados.
- A [página dedicada](../apps/index.html) localiza o ID na conta ativa após sincronizar. Só a prévia do editor abre em diálogo. Alterar código exige testar o isolamento da ponte e as permissões por integração.
- [builder.cjs](../server/builder.cjs) aceita OpenAI, Anthropic, Google Gemini e xAI Grok. A chave escolhida pelo usuário passa pelo backend para o provedor após confirmação. Um modelo opcional substitui o padrão. Trocar de provedor carrega apenas a conexão correspondente. Use respostas simuladas nos testes.
- O catálogo reúne 1.392 nomes de ícones sólidos do [Font Awesome Free 6.5.2](https://github.com/FortAwesome/Font-Awesome/tree/6.5.2), Fonticons, Inc. Consulte a [licença](https://fontawesome.com/license/free). O navegador carrega os estilos via CDN. A grade nativa usa Lucide.

## Conexões por provedor

Em [platform.js](../assets/js/platform.js), builder permite escolher OpenAI, Claude, Gemini ou Grok para cada pedido. connections lê a chave única anterior e preserva os tokens das integrações. Ao salvar, mlg.aiKeys.connections passa a conter chave e modelo por provedor no espaço cifrado da conta. O último provedor salvo inicia a busca e o criador. Selecionar outro no editor só afeta aquela escolha. Remover uma conexão preserva as demais.

A chave do Financeiro não é oferecida ao criador. A geração exige confirmação e usa a cota de criação da conta, compartilhada pelos quatro provedores. Veja [testes da interface](../tests/platform-ui.test.cjs).

## Diagnóstico do criador

Em **Criar → IA para criar este app**, selecione OpenAI ou Gemini, abra **Conectar** ou **Editar conexão** e use **Testar acesso ao modelo**. O teste chama a [consulta de metadados](https://developers.openai.com/api/reference/resources/models/methods/retrieve/) com a chave digitada. O modelo padrão da OpenAI é gpt-5-mini. Para o Gemini, a [consulta do Google](https://ai.google.dev/api/models) verifica também o suporte a generateContent. Confira o faturamento da API separadamente. Uma consulta bem-sucedida não garante saldo nem acesso à geração. Uma chave restrita a gerar respostas pode recusar a leitura de modelos.

- O POST autenticado em /api/builder/check exige consentimento e permite seis consultas em dez minutos por conta. O servidor envia um único GET ao host fixo do provedor selecionado. Sem prompt, geração, gravação de chave ou uso da cota de criação.
- O POST /api/builder mantém os limites por conta de cinco pedidos ao dia e vinte ao mês. A busca e a geração compartilham esses limites. Uma nova tentativa de geração exige confirmação explícita e pode consumir créditos.
- Em [builder.cjs](../server/builder.cjs), providerFailure traduz apenas códigos conhecidos e o status HTTP recebido. Nunca encaminhe aos usuários ou logs a mensagem original do provedor, que pode incluir segredos. O status HTTP exibido se refere ao provedor. A resposta do MLG a uma recusa externa usa HTTP 502.
- Use [identity.test.cjs](../tests/identity.test.cjs) com respostas simuladas para testar falhas, autenticação, limites e sigilo.

### Chave recusada pela OpenAI

O [validador compartilhado](../assets/js/provider-key.js) verifica padrões conhecidos antes de salvar, testar, buscar ou gerar, com nova validação no backend antes da chamada externa. Uma chave sem alerta ainda pode ser inválida. Não selecione outro provedor automaticamente, não faça tentativas com terceiros e não registre o texto de erros externos.

Em caso de HTTP 401, confirme a origem em [Chaves da OpenAI Platform](https://platform.openai.com/api-keys). O campo espera apenas a chave completa. Se o provedor informar restrição de rede ou organização, confira as permissões do projeto. O resultado da consulta usa os campos atuais. Escolha Salvar conexão para que a busca e o criador passem a usar os novos dados. Um erro de autenticação não comprova falta de crédito.

## Cota pessoal de criação e busca

- [builder-quota.cjs](../server/builder-quota.cjs) consulta o uso da própria conta em GET /api/builder/usage. Os períodos viram à meia-noite UTC e no primeiro dia do mês UTC. A interface exibe a data local. Os provedores compartilham os limites do MLG. A cota do Financeiro é independente.
- O servidor valida a entrada antes de reservar os dois períodos na mesma transação SQLite. Recusas HTTP 400, 401, 402, 403, 404, 409, 413, 422 e 429 liberam a reserva original. Em timeout, falha de rede, 5xx ou resposta truncada a reserva é mantida porque pode ter havido processamento. Não há repetição automática. Há proteção de 12 tentativas por minuto por conta.
- Na primeira inicialização de 2.1.3, a marca builder-quota-v2 em settings evita repetir o ajuste. Se o registro de eventos estiver íntegro desde o início, o servidor desconta do uso anterior os pedidos sem evento app.generated no período ativo. Isso corrige a contagem local e não altera a fatura, o saldo ou as cotas do provedor. Sem histórico completo, o contador anterior permanece.
