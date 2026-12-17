# MLG · my life graphs

[Mapa técnico](docs/MAP.md) · [Alterações](docs/CHANGELOG.md)

Versão **2.1.5**. Portal pessoal com Financeiro, contas no SQLite, dados privados
cifrados no navegador, recuperação assistida por e-mail e aplicativos pessoais isolados.

A página inicial pode ser explorada sem conta. **Entrar** e **Criar conta**
ficam no mesmo modal. O registro aceita senha média ou forte, PIN e desenho; ao abrir
Financeiro, o usuário escolhe um dos dois acessos rápidos. A senha remota e o
Authenticator são separados do PIN local.

## Executar

Requer **Node.js 24+** e instalação das dependências:

```sh
npm ci
node --env-file=.env server/index.cjs
```

Copie `.env.example` para `.env` e mantenha `MLG_ACCOUNTS_ENABLED=true`.
Não publique segredos. Sem chave Gemini, contas e finanças funcionam; apenas
os comandos externos da IA ficam indisponíveis.

```sh
npm run build:css
npm run check
npm test
npm audit
```

Veja [publicação e backup](docs/alwaysdata.md) e a
[auditoria da versão 2](docs/security-platform-2.0.md).

## Contas e sincronização

Finanças, notas, preferências, aplicativos privados e conexões ficam em um
espaço cifrado por conta no SQLite. ECDH P-256, HKDF-SHA256 e AES-256-GCM
protegem esse conteúdo antes do envio. A recuperação assistida guarda no servidor uma cópia
protegida da chave da conta. Isso permite recuperar o conteúdo após autenticação.
O servidor pode decifrar os dados com a chave de proteção. E-mail, nome inicial,
permissões, sessões e catálogo público são metadados do servidor.

Entre em qualquer dispositivo com e-mail, senha e Authenticator, se ativado.
O QR é opcional. Em contas criadas antes da proteção da chave no servidor,
abra uma vez a conta no navegador onde os dados ainda abrem. Aguarde a indicação
**Sincronização ativa** no perfil antes de limpar os dados desse navegador.

Em **Meu perfil → Recuperação por e-mail**, confirme seu endereço assim que o
administrador habilitar o [Gmail](docs/AUTH.md). **Esqueci minha senha** usa
um link de uso único de 15 minutos e mantém o Authenticator.

Para guardar dados mesmo após a exclusão da conta, escolha **Meu perfil → Baixar
backup cifrado** antes de excluir. Na conta nova, escolha **Restaurar backup** e
informe a senha do arquivo. O arquivo não dá acesso à conta nem redefine o MFA.
Leia o [contrato do backup](docs/AUTH.md#backup-portátil) antes de restaurar.

A [sincronização](docs/AUTH.md) é automática. Na abertura, uma cópia local
desatualizada não bloqueia a conta. A última cópia divergente fica disponível
em **Meu perfil → Sincronização e backup** no aparelho em que foi criada.
Guarde o arquivo e sua senha em locais seguros separados.

O login e o cadastro usam contas do servidor. Limpar o navegador remove as
chaves e cópias daquele aparelho e mantém a conta remota.

Senhas novas exigem 8 a 128 caracteres, maiúsculas, minúsculas, números e
símbolos. O sistema recusa sequências numéricas de três dígitos em ordem crescente ou decrescente. A barra amarela já permite continuar. O admin
aceita a mesma política e exige Authenticator. O PIN/desenho é uma trava de interface,
não um segundo fator nem proteção contra quem controla o aparelho desbloqueado.
A inatividade bloqueia o app; voltar ao MLG não exige PIN.

O perfil oferece foto com arrastar/soltar, zoom pelo mouse, recorte ajustável,
emojis com busca/categorias, mensagem de status, nome e troca de senha.

## Aplicativos e personalização

A gaveta reúne aplicativos, busca por nome/intenção, App Store e integrações.
Planos de fundo de computador/celular e cores dos apps são salvos por conta.
É possível criar HTML próprio ou gerar um app com uma **chave de API OpenAI, Anthropic, Gemini ou Grok**. Tokens de sessão do Codex/Claude Code não são chaves de API.
Em **Criar → IA para criar este app**, escolha uma [conexão](docs/APPS.md) ou configure uma nova. Cada geração/busca por IA pede confirmação e usa os créditos do próprio usuário.

Apps privados abrem na página dedicada /apps/ e podem ser fixados no início com ícone e cor próprios. Executam em iframe sem acesso ao DOM, cookies, rede ou dados de
outros apps. A ponte `MLGApp.load/save/request` só libera dados do app aberto.
Integrações aceitam APIs HTTPS públicas que retornem JSON; cada solicitação
precisa de autorização. Serviços sem API não podem ser integrados automaticamente.

Publicações na App Store exigem consentimento e moderação administrativa.
Apenas código e descrição aprovados ficam públicos; dados de uso não são enviados.
O painel `/admin/` gerencia contas, sessões, publicações, eventos e histórico
visual dos commits. Não permite ler os espaços financeiros cifrados.

## Financeiro

A página não rola. Listas e editores extensos têm rolagem interna sem barras
visíveis. A **Mesa de trabalho** reúne contas, notas e calculadora; entradas e
despesas alternam na mesma coluna. No celular, a barra inferior alterna as
ferramentas, permite reordenar os atalhos e expande Mais na própria navegação.
A IA flutua acima dela com espaço reservado. O Financeiro sempre abre em
Visão geral; Ano completo resume os 12 meses sem rolagem da página.

Todos os controles de entradas, despesas, parcelas, recorrências, calendário,
calculadora, gráficos, notas, caixinhas e importação/exportação são preservados.
A simulação usa uma cópia temporária, descartada ao encerrar ou recarregar.
Ctrl+Z desfaz operações financeiras; dentro de campos mantém a edição nativa.
Caixinhas carregam o saldo do mês anterior e recalculam os meses posteriores
quando um movimento passado é alterado. Depósitos não inventam receitas.

**Configurações → Baixar planilha modelo** gera dois anos fictícios no modelo
Andrade. **Apagar todos os dados financeiros** exige digitar `APAGAR FINANCEIRO`
e oferece backup; a ação não apaga a conta nem as notas da página inicial.

## Planilhas

O importador aceita `.xlsx`, `.xls` e `.csv`, além do layout Andrade existente.
Linhas totalmente vazias e totais não viram lançamentos. Linhas preenchidas sem
status ficam `On hold`. O status nunca é inferido pelo ano da planilha.

| Planilha | MLG |
|---|---|
| vazio / On hold | em espera |
| Simulação | cenário temporário, carregado ao iniciar o sandbox |
| Não pago | pendente |
| Pago | quitado |
| Ainda não | ampulheta |

A exportação reproduz cores, proporções, mesclagens e fórmulas do modelo
Andrade de referência, com três colunas por mês e áreas de notas. Se houver
mais lançamentos que o modelo comporta, as linhas crescem sem cortar dados.
As abas técnicas ocultas preservam IDs, datas, parcelas e anotações por
categoria. A reimportação lê os valores e status das abas visíveis e atualiza
registros conhecidos, sem duplicá-los. Alterações estruturais na planilha
podem mudar a identificação da origem; revise a prévia antes de importar.
Linhas nomeadas sem valor são informadas na prévia, sem inventar quantias.

As abas de lançamentos não são um backup completo de perfil, fotos, cofre e
regras de recorrência. O perfil oferece um **backup cifrado** opcional com os dados da conta.

## IA financeira

Comandos sem mês usam o mês aberto no Financeiro. A IA aceita expressões como
“gastei 30 no mercado”, “recebi 100” e “entrou 50 a mais”; datas explícitas têm
prioridade. Pedidos com até 20 operações podem incluir lançamentos em meses
diferentes e alterações por descrição exata ou seleção atual. Descrições
ambíguas são rejeitadas. Uma mensagem é confirmada e desfeita como conjunto.
“Todo 5º dia útil recebo meu salário de 3000” cria uma regra mensal contínua.
Dias úteis consideram segunda a sexta, sem calendário de feriados.
A interpretação é exibida para revisão antes de criar lançamentos.


A chave Gemini fica no backend. Com contas habilitadas, todas as chamadas
exigem sessão remota válida, mesmo com `AI_PUBLIC_ENABLED=true`; não existe
mais senha extra da IA nem sessão anônima para novos usuários.

O teto compartilhado do site é **30 chamadas/dia e 200/mês**, persistido em
`data/ai-usage.json`. Falhas contam e reinícios não zeram o contador. Esses são
limites de chamadas, não garantia de um valor em reais. Créditos e cobranças
do Google são separados da hospedagem e de outras aplicações na mesma conta.

Texto, imagem ou áudio enviados à IA passam pelo backend e pelo Google em
texto aberto para interpretação; não fazem parte da promessa de ponta a ponta.
Somente o conteúdo escolhido no comando é enviado, não o espaço cifrado inteiro.
Imagens são reduzidas e recodificadas; áudio tem até 30 segundos/500 KB.
A proposta de alteração exige revisão e confirmação do usuário.

## Limites gratuitos e segurança

Há limites de 50 contas, 5 MiB cifrados por conta, 20 apps privados por conta,
200 publicações no catálogo e banco de até 256 MiB. Não há contratação,
upgrade de plano ou cobrança automática implementada no MLG. Verifique também
uso e condições do provedor; o software não controla a política comercial dele.

SQLite não oferece RLS nativa. O backend aplica filtros de propriedade derivados
da sessão em todas as consultas privadas, com testes entre contas diferentes.
Não há checkout, preços, cupons ou pagamentos: essas categorias não se aplicam.
A auditoria documenta controles e limitações; não é certificação ou garantia
contra toda vulnerabilidade. Veja [Segurança](docs/security-platform-2.0.md).

Módulos demonstrativos do portal original continuam demonstrativos. Bibliotecas
JS de interface são servidas localmente; fontes e estilos de ícones ainda usam
CDNs. jsPDF 4.2.1 e AutoTable 5.0.9 substituem as versões antigas de PDF.

Licença MIT para o projeto. Licenças de terceiros em `assets/vendor`.
Ícone de calculadora: [Font Awesome Free](https://fontawesome.com/),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
