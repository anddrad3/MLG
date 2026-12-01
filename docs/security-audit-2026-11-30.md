> Histórico da arquitetura local anterior à versão 2.0. Veja a [auditoria atual](security-platform-2.0.md).

# Revisão de segurança — 30/11/2026

Escopo: código do portal, Financeiro, armazenamento local e proxy Gemini;
testes locais de HTTP e DOM. Esta revisão não é uma certificação nem um pentest
da infraestrutura do Google, alwaysdata, navegador ou extensões do usuário.
Não foram enviados dados financeiros reais nem feitas chamadas reais ao Gemini
durante estes testes.

## Arquitetura e limites de confiança

Os perfis e as finanças estão no navegador. Senha e PIN/desenho têm derivados
PBKDF2-SHA256, 310.000 iterações e sais aleatórios separados; as finanças **não
são criptografadas**. Quem controla esse navegador pode ler ou alterar os dados,
o estado de desbloqueio e os contadores de tentativas. Isso não é isolamento de
segurança entre pessoas que compartilham o mesmo perfil do navegador.

O backend não tem usuários, administrador da aplicação, banco de finanças,
produtos, pedidos, cupons, checkout ou pagamentos. A sessão pública da IA é
anônima; cadastro local é uma exigência da interface, não uma verificação de
identidade no servidor. Um cliente próprio pode obter uma sessão anônima e
consumir a cota pública. Origin/SameSite mitigam solicitações de outros sites,
mas não impedem clientes não navegador de declarar a origem autorizada.

**MFA e RLS não foram implementados.** PIN/desenho não é MFA. RLS depende de um
banco e de identidade autenticada no servidor. Introduzir contas remotas exige
definir inscrição, recuperação, revogação e isolamento de identidade; não foi
feita uma migração silenciosa das contas locais. MFA das contas de hospedagem,
GitHub e Google não foi verificado nem modificado nesta revisão.

## Achados corrigidos e retestes

| Achado | Correção | Evidência |
|---|---|---|
| Fotos em atributos HTML permitiam injetar marcação a partir de dados manipulados | Escape dos atributos e validação do formato de foto no perfil | Teste de foto e nome contendo `onerror`; nenhum atributo executável é criado |
| Verificação assíncrona de PIN podia concluir com credencial antiga | Revalidação do perfil, derivado atual e época da sessão | Troca do derivado durante a verificação é rejeitada |
| Lote de IA podia mover o mesmo lançamento duas vezes e duplicá-lo | Rejeição de alvos repetidos antes de mutações | Lote rejeitado preserva o estado original |
| Resposta do modelo podia conter ação não reconhecida ou campos adicionais | Contrato compartilhado com lista de ações/campos permitidos | `admin`, atribuição de proprietário, valores inválidos e lotes acima de 20 são rejeitados ou descartados |
| JSON nulo/array e crescimento de mapas em memória | Exigência de objeto, tamanho limitado, tetos de sessões e chaves de rate limit | Requisições inválidas retornam erro sem chamar o provedor |
| Fluxos de visitante podiam acessar os métodos de gravação do chat | Bloqueio na interface e nos métodos de notas/lotes/lançamentos | Visitante não grava finanças no armazenamento persistente |

As proteções existentes também foram retestadas: cookies HttpOnly/SameSite,
origem, acesso a arquivos privados, imagens inválidas, cotas persistentes,
cancelamento do microfone e preservação/isolamento funcional dos perfis.

## Itens solicitados e OWASP Top 10:2025

| Área | Resultado e limite |
|---|---|
| Admin, IDOR/BOLA e escalação de privilégios — A01 | Não existem rotas de administração ou objetos financeiros remotos. Rotas inexistentes e arquivos privados são negados. Dados locais não devem ser tratados como autorização no backend. |
| Configuração, `.env`, chaves e banco — A02/A04 | Servidor entrega somente caminhos públicos permitidos e verifica o caminho real; chave Gemini fica no ambiente e no cabeçalho enviado ao Google. Não há banco. Busca por padrões comuns de credenciais nos arquivos rastreados não encontrou segredos; não é varredura exaustiva de todo o histórico Git. |
| Dependências — A03 | `npm audit` em 30/11/2026: zero vulnerabilidades relatadas. Isso cobre o grafo npm, não certifica bibliotecas vendorizadas ou CDNs. Algumas dependências externas e handlers inline ainda impedem CSP estrita; risco residual de cadeia de fornecimento permanece. |
| XSS, SQL Injection e Prompt Injection — A05 | Campos revisados usam escape/textContent; dados do modelo passam por validação e confirmação. Não há SQL. Modelo não recebe ferramentas de shell, banco ou administração. A interpretação pode continuar errada ou ser influenciada por texto/imagens; revisão humana é obrigatória antes de gravar. |
| Preços, pedidos fraudulentos, pagamentos falsos e cupons — A06/A08 | Não há comércio ou cobrança no MLG. Marcar “pago” apenas altera um registro local; não é confirmação bancária. Valores/parcelas e lotes têm validação, revisão e desfazer. Não se deve usar esses registros como prova de pagamento. |
| Falhas de autenticação — A07 | Política de senha no cadastro/troca, PIN/desenho separado, pausa local após cinco erros e bloqueio por inatividade. Sessão pública da IA não autentica uma conta. Requisitos de MFA/RLS continuam fora da arquitetura local atual. |
| Uploads — A05/A08 | Chat aceita JPG/PNG/WebP, reduz e recodifica no cliente; servidor valida tipo, assinatura e até 500 KB. Áudio tem tipos, tamanho e duração limitados. Mídia não é salva no servidor. Validação de assinatura não equivale a antivírus ou validação completa do decodificador. |
| Logs e alertas — A09 | Rejeições de API geram evento, status e horário, com limitação de frequência e sem texto, IP, chave, cookie ou finanças. Alertas externos e análise operacional contínua não foram configurados. |
| Erros e abuso de recursos — A10 | JSON e saída do modelo validados; timeout do provedor, limites de cabeçalhos/requisição, sessões e frequência; mensagens externas sem stack/segredos. Falha de reserva de cota bloqueia chamadas. Reinício pode reiniciar limites curtos em memória, mas não zera a cota persistente. |

## Custo da IA

Mantidos os tetos máximos globais de **30 chamadas/dia e 200/mês** no modo
público, inclusive reservas de chamadas que falham. A resposta tem até 4.096
tokens e até 20 operações. Essas cotas são de quantidade, **não garantem R$ 25**.
Não foi verificado se o mecanismo de R$ 25 informado pelo proprietário é um
bloqueio efetivo ou apenas alerta, nem se cobre outros aplicativos da mesma
chave. Nenhuma configuração financeira do provedor foi alterada.

## Validação

- 76 testes passaram, incluindo a planilha privada atual e reimportação sem
  duplicação. A planilha foi usada somente localmente; não está no repositório.
- `npm run check`, compilação do CSS e `git diff --check` executados.
- Testes HTTP do proxy usaram provedor simulado, inclusive múltiplos meses,
  recorrência em dia útil e alteração de lançamento. Não comprovam a qualidade
  linguística do modelo real em todas as frases.
- Navegador: exploração de visitante, modal de acesso sem seleção do título e
  layout móvel de 390 × 844 com espaço para o chat e navegação conferidos.
- Criação/verificação de senha, PIN e desenho testadas em DOM automatizado;
  não foi criada uma credencial real na sessão de navegador do proprietário.

## Referências

O [OWASP Top 10:2025](https://owasp.org/Top10/2025/) orientou a classificação dos
riscos; não é uma certificação do aplicativo. Consulte também o
[Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

O repositório comunitário
[Anthropic-Cybersecurity-Skills](https://github.com/mukul975/Anthropic-Cybersecurity-Skills)
foi consultado como referência de cobertura. Não foram instalados nem executados
scripts de terceiros, e não se declara execução de todas as skills do catálogo.
O contrato JSON segue a documentação oficial de
[saídas estruturadas do Gemini](https://ai.google.dev/gemini-api/docs/structured-output),
com validação adicional da aplicação.
