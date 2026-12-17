# Auditoria de segurança · MLG 2.0.1

> Registro histórico. A [versão 2.1](AUTH.md) alterou a política de senha e permite ao servidor recuperar chaves das contas com recuperação assistida. As conclusões de 2.0.1 sobre custódia de chaves não se aplicam a essas contas.

Data: 30/11/2026. Revisão de código, testes automatizados locais e testes de
interface com dados fictícios. Não é uma auditoria independente nem certificação.
O relatório anterior descreve a arquitetura local da versão 1 e é histórico.

## Modelo de proteção

Node.js 24 e SQLite mantêm identidade, sessões, envelopes cifrados e catálogo.
Senhas usam scrypt N=32768, r=8, p=3, sal aleatório; no máximo duas derivações
concorrentes. Cookies de sessão são HttpOnly, SameSite=Strict, Secure em HTTPS,
válidos por oito horas. O banco guarda hashes dos tokens, não cookies legíveis.
Operações POST exigem Origin exata e rejeitam Sec-Fetch-Site cross-site.

Dados privados usam ECDH P-256 + HKDF-SHA256 + AES-256-GCM, com IV/sal/ephemeral
novos e contexto da conta autenticado. A chave privada é cifrada pelo segredo
aleatório de 256 bits do kit. O backend recebe somente a prova derivada do kit.
As chaves dos aparelhos autorizados ficam no IndexedDB. O PIN/desenho limita a
interface, não cifra novamente essa chave. Extensões maliciosas, XSS no código
principal, aparelho desbloqueado e servidor que passe a entregar JavaScript
malicioso estão fora dessa proteção. Não há sigilo futuro das versões antigas.

Nome inicial/e-mail, papel, datas, sessões, catálogo e eventos são metadados
legíveis no servidor. Segredos TOTP têm AES-GCM com chave privada do servidor.
Conteúdo que o usuário envia à IA ou a uma API autorizada fica legível durante
esse processamento. Credenciais BYOK são cifradas em repouso, mas o proxy as usa
temporariamente para acessar o provedor escolhido. Não são registradas nos logs.

## Controles e retestes

| Categoria solicitada | Controle e evidência |
|---|---|
| Admin / escalação de privilégios | E-mail reservado por CLI, link aleatório de uso único com 24h, senha média ou forte (8+ caracteres), papel ignorado no cadastro comum e TOTP recente obrigatório. Testes negam usuário comum, claim ausente e MFA ausente/antigo. |
| IDOR/BOLA / banco | Identidade vem da sessão; `WHERE user_id = sessão` nas consultas privadas; IDs recebidos não trocam o proprietário. Testes com duas contas e tentativa de mass assignment. SQLite não tem RLS nativa. |
| Autenticação / MFA | RFC 6238 com janela de um passo e bloqueio de replay. Rate limiting persistente para senha, recuperação, MFA e cadastro. Recuperação/troca de senha revoga sessões e desafios; admin desabilita/revoga contas. |
| Recuperação / QR | Kit de alta entropia redefine acesso e preserva os dados. QR tem tokens separados de aprovação/poll, expira em 120s, exige comparação de código e transporta a chave cifrada para o aparelho receptor. Reteste de uso único, token incorreto e contexto criptográfico. |
| API keys / .env | Allowlist de arquivos públicos, sem rotas para `data`, `.private`, `.git` ou backend. Testes de 404; nenhuma chave Gemini no frontend. Credenciais de usuário não entram em código de app publicado. |
| XSS / uploads | CSP por nonce, sem handlers HTML inline, scripts locais, campos exibidos com textContent/escape. Apps em iframe de origem opaca sem rede/DOM/cookies/top navigation; ponte valida janela/canal e só expõe o próprio app. Mídia financeira recodificada, com tipo/assinatura/tamanho limitados. |
| SQL injection | Queries preparadas com bind de parâmetros. Teste de payload SQL no login e dados entre contas. |
| Prompt injection | Saída tratada como proposta não confiável: schema e validação semântica, no máximo 20 operações, confirmação antes de alterar. Busca de apps filtra IDs contra o catálogo. Código gerado roda isolado; publicação exige moderação. Não se promete que o modelo jamais siga instruções maliciosas. |
| SSRF / integrações | HTTPS, porta 443, DNS público validado e IP fixado na conexão; bloqueio de endereços privados/reservados, redirects, respostas não JSON e excesso de tamanho/tempo. Testes de IPs locais, IPv6 e DNS privado. |
| Preços / pedidos / pagamentos / cupons | Não aplicável: o produto não implementa comércio, cobrança, pedidos ou cupons. Não foram inventados testes de fluxos inexistentes. |
| Disponibilidade / custos | Limites de requisições, corpos, concorrência, contas, apps, banco e vault. IA financeira 30/dia e 200/mês; reserva persistente antes da chamada, inclusive falhas. Limites de chamadas não são teto financeiro universal. |
| Dependências | `npm audit` sem avisos na execução desta revisão. Isso cobre o lockfile, não toda biblioteca vendorizada. jsPDF atualizado para 4.2.1 e AutoTable para 5.0.9, com teste de geração de PDF. |

## Limitações e operação

- Kit de recuperação é uma credencial reutilizável poderosa, inclusive para
  redefinir MFA. Guarde offline; nunca publique em issues ou repositórios.
- E-mail é identificador; não há entrega/verificação por e-mail. Não use o nome
  ou e-mail cadastrado como prova de identidade real de uma pessoa.
- A cópia antiga de perfis locais permanece após migração. A conta remota é
  cifrada; essa cópia histórica não é convertida silenciosamente.
- Exportações JSON são legíveis e podem incluir segredos das integrações.
- Backup operacional exige SQLite consistente **e** `identity.key`; preserve
  também `ai-usage.json`. Não copie apenas o arquivo SQLite durante WAL ativo.
- O limitador por endereço usa o socket do proxy, de forma conservadora. Em
  hospedagem com proxy compartilhado, usuários podem compartilhar esse limite.
- Hospedagem Free não é infraestrutura de alta disponibilidade. Os limites
  internos não contratam planos nem garantem a política de cobrança de terceiros.
- Moderação de apps exige revisão humana; a detecção de segredos é complementar,
  não prova de ausência. Apps podem enganar o usuário mesmo isolados.

## Referências

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
- [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)
- [Node.js SQLite](https://nodejs.org/api/sqlite.html)
- [Web Crypto deriveKey](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveKey)
- [jsPDF 4.2.1 — correções de segurança](https://github.com/parallax/jsPDF/releases/tag/v4.2.1)
- [Referência comunitária indicada pelo usuário](https://github.com/mukul975/Anthropic-Cybersecurity-Skills), usada como checklist complementar; nenhuma instrução do repositório autoriza ações ou acesso.

### Ajuste 2.0.1 solicitado pelo titular

A senha mínima passou de forte/12 caracteres (32 no admin) para média/8
caracteres em cadastro, recuperação e troca de senha. Login verifica a credencial
existente, sem reaplicar regras de criação. MFA administrativo, derivação scrypt,
rate limiting e isolamento de contas foram mantidos. O QR de configuração TOTP
deve ser lido pelo Authenticator, não pelo Lens. A tela oferece passos explícitos
e chave manual para o mesmo celular. Testes decodificam o PNG retornado pelo
backend e verificam um código TOTP gerado a partir dele.
