# Mapa do MLG

Parta da tarefa e abra o contrato da área. Use os links da linha correspondente para chegar à implementação e aos testes. [Histórico](CHANGELOG.md) · [Operação](alwaysdata.md) · [Visão geral](../README.md)

| Tarefa | Fontes | Verificação |
|---|---|---|
| [Senha, PIN e desenho](AUTH.md) | [Política compartilhada](../assets/js/credentials.js), [traçado](../assets/js/pattern.js), [desbloqueio](../assets/js/quick-access.js) | [Desenho](../tests/pattern.test.cjs), [acesso](../tests/access.test.cjs) |
| [Login, MFA, primeiro acesso e troca de dispositivo](AUTH.md#primeiro-acesso-e-troca-de-dispositivo) | [Interface](../assets/js/cloud.js), [sessão](../server/identity.cjs), [Gmail e desafios](../server/recovery.cjs), [perfil](../assets/js/profile.js) | [Servidor](../tests/identity.test.cjs), [navegador](../tests/cloud.test.cjs) |
| [SQLite, preferências e backup portátil](AUTH.md) | [Storage](../assets/js/storage.js), [contas](../assets/js/account.js), [criptografia](../assets/js/vault-crypto.js), [banco](../server/identity-store.cjs) | [Isolamento](../tests/account-isolation.test.cjs) |
| [Tema e transições](UI.md) | [Tema](../assets/js/theme.js), [Genie](../assets/js/motion.js), [estilo compartilhado](../assets/css/experience.css) | [Carga](../tests/loading.test.cjs) |
| [Início, gaveta e ícones](APPS.md) | [Início](../index.html), [emoji](../assets/js/profile.js), [grade](../assets/js/home.js), [gaveta e criação](../assets/js/platform.js), [catálogo gerado](../assets/js/icons.js) | [Conta](../tests/account.test.cjs), [seletor de IA e emojis](../tests/platform-ui.test.cjs), [permissões](../assets/js/guest.js) |
| [Apps privados, integrações e IA](APPS.md) | [Página](../apps/index.html), [ponte](../assets/js/platform.js), [chaves](../assets/js/provider-key.js), [provedores](../server/builder.cjs) | [Provedores e acesso](../tests/identity.test.cjs) |
| [Cota do criador](APPS.md) | [Reservas e migração](../server/builder-quota.cjs), [rotas](../server/identity.cjs) | [Contagem](../tests/builder-quota.test.cjs), [API](../tests/identity.test.cjs) |
| Financeiro e caixinhas | [Entrada](../financeiro/index.html), [lançamentos](../assets/js/finance.js), [domínio](../assets/js/domain.js), [saldos](../assets/js/vault.js) | [Financeiro](../tests/finance.test.cjs), [caixinhas](../tests/vault.test.cjs) |
| [Mesa, ano e mobile](UI.md) | [Mesa](../assets/js/workspace.js), [ano](../assets/js/finance-design.js), [mobile](../assets/js/mobile.js) | [Telas](../tests/mobile.test.cjs) |
| Planilhas | [Andrade](../assets/js/andrade-export.js), [layout](../assets/js/andrade-layout.js), [modelo](../assets/js/model-workbook.js) | [Exportação](../tests/andrade.test.cjs), [modelo](../tests/model-workbook.test.cjs) |
| IA financeira e voz | [Chat](../assets/js/assistant.js), [áudio](../assets/js/voice.js), [API](../server/index.cjs), [cotas](../server/budget.cjs) | [Servidor](../tests/server.test.cjs), [áudio](../tests/voice.test.cjs) |
| [Admin e versões](CHANGELOG.md) | [Página](../admin/index.html), [ações](../assets/js/admin.js), [histórico Git](../server/history.cjs) | [Identidade](../tests/identity.test.cjs) |
| [Produção](alwaysdata.md) | [Rotas e CSP](../server/index.cjs), [scripts](../package.json), [checagem](../scripts/check.cjs) | [Segurança](../tests/security-audit.test.cjs) |

## Rotina de manutenção

1. Localize o símbolo ou a ação na área escolhida. Leia apenas o trecho necessário, especialmente em finance.js. Evite carregar catálogos gerados.
2. Atualize o contrato do módulo e o histórico quando o comportamento mudar.
3. Rode npm run check e os testes da área. Antes de publicar, rode npm test e confira o remoto indicado em [AGENTS.md](../AGENTS.md).
