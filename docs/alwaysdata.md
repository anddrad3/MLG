# Publicar MLG 2 no alwaysdata Free

Destino autorizado: **anddrad3/MLG**, conta alwaysdata **matityahu**.
Nunca usar outro GitHub ou modificar outros sites da conta.

## Preparação

1. Node.js **24+** no site e no SSH. Diretório `/home/matityahu/mlg`.
2. Atualize pelo commit validado e execute `npm ci --omit=dev`.
3. Preserve o diretório privado `data/`, fora da allowlist HTTP.
4. Antes de liberar novos cadastros, reserve o administrador via SSH:

```sh
PUBLIC_ORIGIN=https://matityahu.alwaysdata.net node scripts/owner-setup.cjs "$EMAIL_DO_TITULAR" /home/matityahu/mlg/data/owner-setup-link.txt
```

O arquivo contém uma credencial privada de uso único, válida por 24 horas.
Não publique o link. O titular deve abrir a tela, definir senha média ou forte (mínimo 8 caracteres), PIN e desenho, confirmar o e-mail quando disponível e ativar Authenticator. O script recusa
promover automaticamente uma conta existente.

## Configuração do site

Comando: `node server/index.cjs`. Mantenha IP/PORT atribuídos pelo alwaysdata.
Ambiente, sem revelar valores secretos em logs:

- `PUBLIC_ORIGIN=https://matityahu.alwaysdata.net`
- `MLG_ACCOUNTS_ENABLED=true`
- `MLG_MAX_ACCOUNTS=50`
- `GEMINI_API_KEY`: segredo existente, apenas backend.
- `GEMINI_MODEL=gemini-3.8-flash`, disponível nesta conta na validação.
- `AI_PUBLIC_ENABLED=true`
- `AI_DAILY_REQUEST_LIMIT=30`
- `AI_MONTHLY_REQUEST_LIMIT=200`

Com contas habilitadas, `AI_PUBLIC_ENABLED` não autoriza visitantes anônimos:
`/api/command` e `/api/session` exigem sessão autenticada no SQLite. A chave
extra `AI_ACCESS_TOKEN` não é pedida na interface.

Reinicie somente o site MLG. Verifique `/api/config` (versão 2.1.6 e
accountsEnabled=true), home/financeiro/admin e negativa de acesso anônimo ao
vault/admin. `.env`, `.git`, `data/identity.sqlite` e backend devem retornar 404.

## Backup e recuperação operacional

O banco é `data/identity.sqlite`, com WAL. Use a API `backup` de `node:sqlite`
ou `VACUUM INTO` para obter um snapshot consistente; não copie apenas o `.sqlite`
enquanto o processo escreve. Guarde o snapshot junto de `data/identity.key`
(protege TOTP, recuperação assistida e credencial SMTP) e `data/ai-usage.json` (cotas persistentes).
Arquivos privados devem ter permissão 600; diretório 700. Restrinja o acesso ao backup. A posse do banco e da chave permite abrir os dados das contas que optaram pela recuperação assistida. Contas antigas sem essa opção continuam dependendo da chave do usuário.

Não apague contadores de IA ao atualizar. Não restaure uma cópia antiga deles
para contornar limites. Em rollback, preserve banco/chave/cotas e não publique
uma versão que volte a permitir IA anônima sem avaliar o impacto.

## Recursos e custos

Plano verificado antes da publicação: Free, 1 GB de disco, 256 MB RAM, 0,25 CPU.
Na verificação de 30/11/2026 havia saldo €0, nenhuma transação, nenhum meio de
pagamento cadastrado e débito automático desativado. Nenhum plano pago foi
contratado. Esses são fatos da conta naquele momento, não garantia sobre futuras
mudanças comerciais do provedor.

O MLG limita banco a 256 MiB, 50 contas, 5 MiB cifrados por conta e 200 apps no
catálogo. Se a capacidade se esgotar, recusa novas gravações/cadastros; não compra
espaço. Monitore uso do painel, logs e backups, que também ocupam disco.

A IA usa créditos do Google, separadamente da hospedagem. 30 chamadas/dia e
200/mês limitam quantidade, não um valor exato em reais nem o uso de outros apps.
Não afirme que um orçamento Google é um bloqueio financeiro sem verificar sua
configuração efetiva. Apps BYOK usam a conta e créditos do próprio usuário.

Referências: [Node.js no alwaysdata](https://help.alwaysdata.com/en/docs/web-hosting/languages/nodejs/configuration/),
[servidores HTTP](https://help.alwaysdata.com/en/docs/web-hosting/sites/http-servers/user-program/).

## Recuperação assistida no 2.1

A inicialização cria a tabela recovery_keys se necessário. A primeira abertura no navegador original sincroniza a chave protegida de cada conta anterior. Siga [Contas e recuperação](AUTH.md) para configurar o remetente e verificar a entrega. Uma atualização do código preserva a configuração no SQLite. Sem a credencial, a aplicação mantém login, MFA, sincronização e backup cifrado disponíveis.

Para testar a [troca de dispositivo](AUTH.md#primeiro-acesso-e-troca-de-dispositivo), use uma conta de teste em dois navegadores. Confira o mesmo perfil após a autenticação e valide que o segundo aparelho não pede novo cadastro de PIN e desenho.
