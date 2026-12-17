# Contas e recuperação

Cloud é a interface de autenticação; identity.cjs é a autoridade. Sessões HttpOnly, CSRF por Origin, MFA obrigatório no admin. PIN/desenho são travas de interface. Chaves de recuperação assistida só são liberadas a sessão autenticada após MFA quando habilitado. E-mail de recuperação deve ser validado antes de habilitar reset. Nunca registrar tokens, chaves ou senhas em logs. Migrações SQLite são aditivas e idempotentes.

Consulte [MAP.md](MAP.md) para arquivos e testes.

## Habilitar o envio

1. Entre no Google com a conta remetente do MLG e ative a [verificação em duas etapas](https://myaccount.google.com/signinoptions/two-step-verification).
2. Gere uma [senha de app](https://myaccount.google.com/apppasswords) exclusiva para o MLG. Se a opção não aparecer, confira as [restrições do Google](https://support.google.com/accounts/answer/185833?hl=pt-BR).
3. Entre no [Admin](https://matityahu.alwaysdata.net/admin/) com Authenticator recente e escolha **Configurar e-mail**. Digite a senha de app ali. Nunca a envie por chat nem a coloque no repositório. O servidor valida a conexão TLS com smtp.gmail.com na porta 465 antes de salvar a credencial cifrada.
4. Em **Meu perfil → Recuperação por e-mail**, envie a confirmação e abra o link em até 30 minutos. Teste **Esqueci minha senha** com uma conta de teste já confirmada. Se revogar a senha de app, substitua-a no painel.

## Contrato da recuperação

- O cadastro solicita consentimento para proteger uma cópia da chave privada no servidor. Contas antigas aderem com senha, MFA se ativo e chave de um aparelho autorizado. A chave precisa corresponder à pública da conta. O conteúdo do envelope não muda.
- A proteção usa a chave de instalação fora do Git. O servidor pode recuperar os dados de quem aderiu. Quem obtiver banco e chave de instalação também pode fazê-lo. Proteja ambos e restrinja backups.
- O login autenticado em outro aparelho obtém a chave por auth/device-key. O e-mail confirmado permite redefinir a senha com auth/reset-request e auth/reset-confirm. O fragmento do link traz uma credencial aleatória de uso único. O banco guarda o resumo do token. A troca mantém MFA e revoga sessões e desafios. A senha nunca vai no e-mail.
- O pedido tem resposta genérica, limite por IP e endereço, validade de 15 minutos e teto de 50 mensagens diárias no servidor. O kit antigo ainda pode redefinir MFA. O download é opcional.
- O [cliente](../assets/js/credentials.js) e o servidor aceitam senha média a partir de oito caracteres, com maiúscula, minúscula, número e símbolo. Trincas crescentes ou decrescentes de dígitos invalidam a senha. Senhas existentes continuam funcionando.

## Sincronização de contas

[cloud.js](../assets/js/cloud.js) abre apenas login e cadastro de conta no serviço. A recuperação por e-mail, QR e kit opcional continua disponível. A retirada dos atalhos de migração não apaga dados existentes.

- Em hydrate, a revisão do SQLite orienta a sincronização. Um envio interrompido pode ser repetido se a revisão ainda coincidir. Uma confirmação perdida de conteúdo idêntico limpa a pendência. Gravações sem mudança são ignoradas.
- Se a revisão avançou e os dados divergem na abertura, a conta prevalece. O IndexedDB guarda a última cópia divergente cifrada por conta neste aparelho, substituída na próxima divergência. Em **Meu perfil → Sincronização e backup**, o titular pode baixá-la em JSON legível. O campo mlg.aiKeys é omitido. A cópia não acompanha outros dispositivos.
- Em edições simultâneas com a página aberta, a conferência de revisão continua ativa e o usuário escolhe a versão. A exclusão da conta neste dispositivo remove também a chave e as cópias locais.

Rode [cloud.test.cjs](../tests/cloud.test.cjs) com SQLite temporário, incluindo falha de rede, confirmação perdida e edição após recuperação.
