# Experiência compartilhada

theme.js é a fonte única do tema: sistema por padrão, preferência por conta, sincronização entre páginas. experience.css contém superfícies e controles compartilhados. motion.js oferece transições Genie para navegação e apps, respeitando reduced-motion.

Tema/preferências passam pelo MLGStorage e SQLite; BroadcastChannel só sinaliza mudanças de tema entre abas da mesma conta.

Consulte [MAP.md](MAP.md).

O MediaQueryList do dispositivo define a preferência inicial. O botão no cabeçalho grava theme na conta. A mensagem entre abas só atualiza a apresentação. Não repita a gravação do envelope no receptor. A transição entre páginas usa View Transitions quando disponível. O retorno à aba do navegador anima o documento visível. A interface externa do navegador está fora do controle do site.

Valide as duas paletas em tela estreita e desktop. Confira o contraste sobre fotos, a busca inferior da gaveta, a rolagem interna da grade e a posição da barra de IA. Não altere a divisão da Mesa de trabalho ao ajustar os cabeçalhos.
