# Histórico de versões

## 2.1.6 · 19/12/2026

- [Login em outro dispositivo](AUTH.md#primeiro-acesso-e-troca-de-dispositivo) com validação da chave da sessão e abertura automática quando a sincronização termina. Removidos os avisos duplicados que pediam atualização manual.
- Perfis criados sem acesso rápido solicitam PIN e desenho uma única vez após a autenticação. Ambos ficam no cofre cifrado da conta.
- Testes de acesso em navegador limpo, preservação da revisão, sessão revogada e isolamento entre contas.

## 2.1.5 · 17/12/2026

- [Acesso entre dispositivos](AUTH.md#dispositivos) com senha e MFA quando ativado. Cadastro e login deixam de oferecer kits. A conta anterior sincroniza a chave ao abrir no navegador original.
- [Backup portátil](AUTH.md#backup-portátil) opcional no perfil com restauração em outra conta. Arquivos não redefinem senha ou Authenticator.
- Cadastro com primeiro envelope na mesma transação. Proteção adicional contra gravações de abas com outra conta ativa.

## 2.1.4 · 17/12/2026

- [Início e Financeiro](UI.md) recuperam o balde, separam o retorno da calculadora e preservam o papel de parede no escuro. O seletor de emoji carrega em lotes.
- [Contas](AUTH.md) passam a ignorar confirmações duplicadas e guardar a última cópia local divergente sem bloquear a abertura. Retirados os atalhos de migração de perfis locais.
- [Criar](APPS.md) oferece seleção direta entre quatro provedores e conexões independentes. Os backups legíveis do perfil omitem o campo de credenciais de IA e integrações.

## 2.1.3 · 16/12/2026

- O [criador](APPS.md) mostra a cota restante e a renovação em horário local. Recusas de autenticação, modelo e limites externos devolvem a reserva do MLG. Os contadores antigos são reconciliados uma vez com o histórico completo.
- Minha IA permite testar o acesso ao modelo Gemini sem gerar conteúdo nem usar pedidos de criação.

## 2.1.2 · 16/12/2026

- [Minha IA](APPS.md) identifica formatos comuns de chaves mascaradas, credenciais de sessão e chaves de outro provedor antes de salvar ou enviar. O painel inclui acesso direto às chaves da OpenAI Platform.
- Quando o provedor identifica a causa, o diagnóstico HTTP 401 distingue chave recusada, IP sem autorização e ausência de vínculo com a organização.

## 2.1.1 · 16/12/2026

- [Criador de apps](APPS.md) identifica recusas de autenticação, modelo, permissão, cota e frequência sem exibir conteúdo bruto do provedor.
- A consulta de acesso ao modelo OpenAI tem limite próprio. O usuário pode abrir Minha IA a partir do editor e corrigir a configuração sem perder o rascunho.

## 2.1.0 · 16/12/2026

- [Contas](AUTH.md) passam a aceitar recuperação assistida por e-mail, com confirmação de endereço, senha média, traçado por cliques ou arraste e controles de visibilidade. O kit é opcional.
- [Apps](APPS.md) ganham gaveta ascendente, páginas individuais, ícones e atalhos privados. Gemini e Grok entram no criador e na pesquisa.
- [Interface](UI.md) integra tema da conta, transições, edição por toque longo e cartões legíveis no Admin.
- [Mapa técnico](MAP.md) centraliza contratos, fontes de verdade e testes. Consulte a [publicação](alwaysdata.md) para configuração do Gmail.

## 2.0.1 · ae98cdf

Ajustes da senha média, migração de dados locais e orientação do Authenticator.

## 2.0.0 · 759efad

Contas em SQLite, espaço cifrado por usuário, criador de apps, integrações, catálogo e administração. O histórico completo está na área **Versões** do Admin.
