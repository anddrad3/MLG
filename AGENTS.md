# MLG — mapa de trabalho

Leia [docs/MAP.md](docs/MAP.md) antes de procurar código. Abra apenas os módulos da tarefa.

- Git autorizado: `anddrad3/MLG`, branch `main`. Nunca publicar em outra conta.
- Produção: `https://matityahu.alwaysdata.net`; Node 24, SQLite em `data/`.
- Não versionar `.private/`, `.env`, bancos, chaves, dados pessoais ou planilhas reais.
- UI sem scroll da página; rolagem interna permitida, barras ocultas. Preservar Mesa de trabalho.
- Preferências e apps passam por MLGStorage → vault cifrado → SQLite. Não criar outra fonte de verdade.
- Mudanças de autenticação exigem testes de isolamento, expiração e revogação.
- Não consumir APIs pagas para testar sem necessidade. Usar upstream falso nos testes.
- Ao alterar contratos, atualizar o Markdown do módulo e docs/CHANGELOG.md.
- Verificação: `npm run check`, testes afetados; antes de publicar, `npm test`.
- Deploy por SSH já autorizado; conferir remoto, push, pull --ff-only, verificar versão online.
