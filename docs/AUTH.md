# Contas e recuperação

Cloud é a interface de autenticação; identity.cjs é a autoridade. Sessões HttpOnly, CSRF por Origin, MFA obrigatório no admin. PIN/desenho são travas de interface. Chaves de recuperação assistida só são liberadas a sessão autenticada após MFA quando habilitado. E-mail de recuperação deve ser validado antes de habilitar reset. Nunca registrar tokens, chaves ou senhas em logs. Migrações SQLite são aditivas e idempotentes.

Consulte [MAP.md](MAP.md) para arquivos e testes.

## Habilitar o envio

1. Entre no Google com a conta remetente do MLG e ative a [verificação em duas etapas](https://myaccount.google.com/signinoptions/two-step-verification).
2. Gere uma [senha de app](https://myaccount.google.com/apppasswords) exclusiva para o MLG. Se a opção não aparecer, confira as [restrições do Google](https://support.google.com/accounts/answer/185833?hl=pt-BR).
3. Entre no [Admin](https://matityahu.alwaysdata.net/admin/) com Authenticator recente e escolha **Configurar e-mail**. Digite a senha de app ali. Nunca a envie por chat nem a coloque no repositório. O servidor valida a conexão TLS com smtp.gmail.com na porta 465 antes de salvar a credencial cifrada.
4. Em **Meu perfil → Recuperação por e-mail**, envie a confirmação e abra o link em até 30 minutos. Teste **Esqueci minha senha** com uma conta de teste já confirmada. Se revogar a senha de app, substitua-a no painel.

## Contrato da recuperação

- O cadastro solicita consentimento para proteger uma cópia da chave privada no servidor. Contas anteriores à sincronização da chave precisam de uma abertura no navegador original com sessão válida, MFA se ativo e posse da chave privada. A chave precisa corresponder à pública da conta. O conteúdo do envelope não muda.
- A proteção usa a chave de instalação fora do Git. O servidor pode recuperar os dados de quem aderiu. Quem obtiver banco e chave de instalação também pode fazê-lo. Proteja ambos e restrinja backups.
- O login autenticado em outro aparelho obtém a chave por auth/device-key. O e-mail confirmado permite redefinir a senha com auth/reset-request e auth/reset-confirm. O fragmento do link traz uma credencial aleatória de uso único. O banco guarda o resumo do token. A troca mantém MFA e revoga sessões e desafios. A senha nunca vai no e-mail.
- O pedido tem resposta genérica, limite por IP e endereço, validade de 15 minutos e teto de 50 mensagens diárias no servidor. A rota antiga auth/recover responde 410. Arquivos não redefinem a senha nem o MFA.
- O [cliente](../assets/js/credentials.js) e o servidor aceitam senha média a partir de oito caracteres, com maiúscula, minúscula, número e símbolo. Trincas crescentes ou decrescentes de dígitos invalidam a senha. Senhas existentes continuam funcionando.

## Sincronização de contas

[cloud.js](../assets/js/cloud.js) abre apenas login e cadastro de conta no serviço. O login usa senha ou QR. A recuperação da senha ocorre por e-mail. A retirada dos atalhos de migração não apaga dados existentes.

- Em hydrate, a revisão do SQLite orienta a sincronização. Um envio interrompido pode ser repetido se a revisão ainda coincidir. Uma confirmação perdida de conteúdo idêntico limpa a pendência. Gravações sem mudança são ignoradas.
- Se a revisão avançou e os dados divergem na abertura, a conta prevalece. O IndexedDB guarda a última cópia divergente cifrada por conta neste aparelho, substituída na próxima divergência. Em **Meu perfil → Sincronização e backup**, o titular pode gerar um backup cifrado dessa cópia. O campo mlg.aiKeys é omitido. A cópia não acompanha outros dispositivos.
- Em edições simultâneas com a página aberta, a conferência de revisão continua ativa e o usuário escolhe a versão. A exclusão da conta neste dispositivo remove também a chave e as cópias locais.

Rode [cloud.test.cjs](../tests/cloud.test.cjs) com SQLite temporário, incluindo falha de rede, confirmação perdida e edição após recuperação.

## Dispositivos

- [Cadastro](../server/identity.cjs) exige consentimento e chave válida. O cliente envia initialEnvelope e o servidor salva conta, chave protegida e envelope inicial na mesma transação. As colunas antigas wrapped_key e recovery_hash permanecem apenas por compatibilidade de esquema.
- [openAccount](../assets/js/cloud.js) usa a chave do aparelho ou solicita a chave da conta autenticada. Na primeira abertura de uma conta sem chave protegida no servidor, o navegador original decifra o envelope e chama POST auth/sync-device por HTTPS. [recovery.cjs](../server/recovery.cjs) confere sessão, MFA se ativo e ponto público derivado da chave privada. A migração é idempotente e não substitui a chave já cadastrada.
- Antes de apagar os dados do navegador original, confirme **Sincronização ativa** em Meu perfil → Sincronização e backup e teste um login em outro dispositivo. Sem a chave anterior, senha e banco sozinhos não permitem decifrar um cadastro ainda não atualizado. Não reinicialize o envelope.
- Valide com [testes do cliente](../tests/cloud.test.cjs) e [testes do servidor](../tests/identity.test.cjs). Use duas instâncias de IndexedDB e sessões separadas.

### Primeiro acesso e troca de dispositivo

- O [fluxo de primeiro acesso](../assets/js/cloud.js) lê o campo cifrado profile.needsQuickAccess. Quando verdadeiro, solicita PIN e desenho com [quick-access.js](../assets/js/quick-access.js) após a senha e o MFA, antes de disponibilizar o perfil. A gravação dos dois métodos e a remoção do campo usam uma única revisão. Não existe PIN padrão. O cadastro pelo site já salva os dois métodos.
- Em outro aparelho o cliente verifica a chave local contra a pública da sessão. Se faltar ou não corresponder, pede GET /api/auth/device-key e valida a resposta antes de guardar a chave. O accountId do envelope e das gravações identifica mudanças de conta entre abas.
- O código 409 KEY_PENDING só se aplica a contas anteriores sem chave protegida. A sessão continua ativa com gravações bloqueadas. O painel **Minha conta** consulta a sessão com intervalos progressivos enquanto a página está visível e retoma na reconexão. Quando a chave fica disponível o perfil abre automaticamente. Sessões revogadas ou de outra conta interrompem a espera. Nunca inicialize um perfil vazio para contornar uma chave ausente.
- Alterar a senha preserva o Authenticator. Não inclua credenciais, dados da conta ou arquivos de manutenção privados no Git.

## Backup portátil

O arquivo opcional MLG-DATA-1 é gerado no perfil por [backupDialog](../assets/js/cloud.js). A [criptografia](../assets/js/vault-crypto.js) usa AES-256-GCM e PBKDF2-SHA256 com 600 mil iterações, sal e IV aleatórios. A senha do arquivo não é enviada ao servidor e não pode ser recuperada. O backup não é uma credencial.

- Antes de excluir, baixe o backup. Após criar outra conta, use Restaurar backup no perfil, selecione o arquivo, informe sua senha e digite RESTAURAR. Use apenas arquivos próprios. Cópias antigas de credenciais e JSON sem criptografia são incompatíveis.
- A restauração substitui dados financeiros, notas, apps privados, nome de exibição e preferências de conteúdo. Preserva o e-mail, senha, PIN, desenho, tempo de bloqueio, MFA, papel e conexões de IA da conta de destino. Publicações e credenciais não são transferidas. Reautorize integrações dos apps.
- O navegador valida e decifra o arquivo, guarda a última versão anterior na cópia local de segurança e cifra os dados para a conta atual. O POST vault confere identidade e revisão. O backup local é substituído na próxima divergência.
