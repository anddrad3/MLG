# Experiência compartilhada

theme.js é a fonte única do tema: sistema por padrão, preferência por conta, sincronização entre páginas. experience.css contém superfícies e controles compartilhados. motion.js oferece transições Genie para navegação e apps, respeitando reduced-motion.

Tema/preferências passam pelo MLGStorage e SQLite; BroadcastChannel só sinaliza mudanças de tema entre abas da mesma conta.

Consulte [MAP.md](MAP.md).

O MediaQueryList do dispositivo define a preferência inicial. O botão no cabeçalho grava theme na conta. A mensagem entre abas só atualiza a apresentação. Não repita a gravação do envelope no receptor. A transição entre páginas usa View Transitions quando disponível. O retorno à aba do navegador anima o documento visível. A interface externa do navegador está fora do controle do site.

Valide as duas paletas em tela estreita e desktop. Confira o contraste sobre fotos, a busca inferior da gaveta, a rolagem interna da grade e a posição da barra de IA. Não altere a divisão da Mesa de trabalho ao ajustar os cabeçalhos.

## Início, perfil e retorno

- [Início](../index.html) usa o balde ao lado de Mlg. [applyWallpaper](../assets/js/platform.js) prioriza a imagem do dispositivo e aceita a outra como alternativa. [Estilos compartilhados](../assets/css/experience.css) aplicam contraste e cobertura da tela sem mosaico.
- [Perfil](../assets/js/profile.js) inicia o carregamento do catálogo ao abrir. emojiPicker mostra opções iniciais durante a transferência e renderiza lotes de 70 ao rolar ou avançar pelo teclado. Busca e filtros consultam o catálogo inteiro.
- [Financeiro](../financeiro/index.html) usa a calculadora como identificação estática. [finance-design.js](../assets/js/finance-design.js) coloca o atalho do balde na linha superior móvel. No desktop, ele ocupa a primeira posição dos controles da esquerda.
