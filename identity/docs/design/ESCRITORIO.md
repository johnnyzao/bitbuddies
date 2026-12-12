# Escritório BitBuddies

## Estudo do Vela · arquivo

O estudo do Vela comparou Quarteirão, Bairro costeiro e Campus com moradas de demonstração. Os ficheiros históricos estão arquivados em `identity/escritorio/mundo/`. O bairro português desse estudo não é a direção do mundo partilhado do BitBuddies, a definir de raiz na tarefa `V2-BITBUDDIES-WORLD`.

## Escritório local do BitBuddies

### Maya e Rybo · companheiros do escritório

Em 4 de dezembro de 2026, o utilizador aprovou a **Maya da variante 3** e o **Rybo da variante 5**. Em 6 de dezembro, aprovou as animações da ronda 3 com **V5 · Olhos fechados** na barriga para o ar. A aplicação conserva os píxeis exatos desses fotogramas e espelha a orientação quando é preciso mudar de direção. [Pranchas, fontes e atlas finais](../../assets/agents/concept/maya-rybo/README.md).

Há um exemplar de cada cão em todos os escritórios jogáveis, mesmo quando não há agentes. Circulam pelo chão livre, sem ocupar lugares dos agentes, e alternam entre repouso, sentar e dormir deitados em pontos diferentes. Junto de agentes em pausa, podem receber comida, pedir festas mostrando a barriga ou ladrar. Retomar o trabalho termina a interação visual sem alterar a sessão nem a agenda do agente. A rotina é local à simulação do escritório. Não há comandos manuais, recompensas ou mudanças nas visitas do Circuit ou no replay.

A Maya começa na receção e o Rybo na sala de convívio. Cada cão alterna as paragens pelas zonas comuns e pelas salas de projeto abertas, dando prioridade às salas que ainda não visitou ou que visitou há mais tempo. Salas em construção, a fechar ou em mudança de endereço não são destinos.

Na comparação na sala de convívio, foi aprovada a redução de 20% face à primeira instalação. Cada píxel do atlas corresponde a meio píxel do mundo, cerca de 18 px de altura em pé, sem alterar a escala dos agentes. A sombra acompanha os pontos de contacto de cada fotograma e a passada avança com a distância real percorrida.

### Interior dos escritórios pessoais

O utilizador escolheu o **prédio antigo adaptado** como direção artística do interior. As duas propostas de GPT-6.2 Astra usam a mesma planta de 672 × 384 px nativos, com entrada pela receção, corredor, duas salas de projeto, copa comum e seis robôs BitBuddies. As portas, os percursos, os obstáculos e as poses iniciais são comuns. O escritório principal do BitBuddies aplica o tema escolhido.

- **Prédio antigo adaptado.** Soalho de pinho, frisos de azulejo, balcão de porta reaproveitada e mesas com cavaletes.
- **Escritório atual.** Lioz, vidro, bétula e cortiça, com mobiliário de linhas retas e cerâmica verde na copa.

As plantas, as peças e os materiais das duas propostas foram desenhados para o BitBuddies. A prévia desenha os perfis e materiais locais. [Código do interior](../../assets/workspace/concept/interior-escritorio.js)

O catálogo do prédio antigo reúne 25 fichas e 33 PNGs de objetos, revestimentos e elementos arquitetónicos. O utilizador aprovou as primeiras seis peças desenhadas diretamente pelo GPT-6.2 Astra e pediu que o mesmo desenho nativo fosse aplicado às restantes 19 fichas. O catálogo e o cenário usam a arte do Astra para todos estes elementos. [Catálogo navegável](../../assets/workspace/concept/catalogo/) · [Design e autoria](../../assets/workspace/concept/catalogo/DESIGN.md)

A coleção de mobiliário amplia esse trabalho com 46 peças desenhadas pelo GPT-6.2 Astra e 137 versões. O catálogo do BitBuddies declara as variantes, os estados e os pormenores dos modelos próprios. Cada ficha mostra a peça junto de um robô, sobre os materiais do prédio antigo, e disponibiliza o PNG transparente. [Coleção](../../assets/workspace/concept/catalogo/mobiliario/) · [Design da coleção](../../assets/workspace/concept/catalogo/mobiliario/DESIGN.md)

### Caderno da Receção

O sprite do Caderno da Receção tem cinco fotogramas de 16 × 13 px. A capa verde-petróleo e a fita dourada foram desenhadas na grelha do cenário para a prévia aprovada. A pose aberta conserva as páginas creme do [livro do balcão original](../../assets/workspace/concept/catalogo/mobiliario-astra-comum.js). A sequência abre ao carregar no caderno e é invertida ao fechar as notas. O ponto de exclamação indica apenas uma decisão pendente. [Atlas do caderno](../../../bitbuddies-frontend/src/ui/assets/reception-notebook.png)

### Correio da Receção

Na proposta aprovada, o estafeta chega num Citroën Saxo da frota do jogo. Trava depois da passadeira, alinha o perfil com o lancil e abre a porta na direção do passeio. A marcha e o gesto de entrega usam as poses humanas do escritório. A caixa de 28 × 34 px fica fora da largura transitável. O seu aviso usa uma linha vermelha pelos píxeis exteriores da silhueta e o triângulo do catálogo de ícones. O Gelo e o INKEDJAPAN++ apresentam a carta com os recortes do primeiro fotograma do atlas da marca, de acordo com a direção revista com Astra.

A caixa recebe a versão publicada indicada pelo servidor. O lembrete volta a entregar a mesma carta, com um intervalo de pelo menos 24 horas. Ler ou guardar para mais tarde desliga o aviso da publicação atual. O atalho da barra abre a carta quando a caixa está fora da câmara. [Movimento](../../../bitbuddies-frontend/src/world/release-mail-motion.ts) · [Sprite da caixa](../../../bitbuddies-frontend/src/art/release-mailbox.svg)

### Jardim do Farol

O utilizador aprovou a variante Com rua para a planta Estúdio do seu escritório. O jardim prolonga-se por trás da barra superior e da Doca translúcidas. O caminho de lioz liga o passeio ao corredor pela porta poente. LaFerrari, Porsche 911 GT3 RS e Lamborghini Aventador SVJ circulam em duas faixas, com os sprites de perfil aprovados e desenhados pelo GPT-6.2 Astra. [Prévia do Jardim](../../escritorio/exterior/) · [Prancha dos carros](../../escritorio/exterior/carros.html)

Os espaços vazios dão lugar a cinco pátios, sorteados em grupos de cinco e fixos por localização. Qualquer um pode aparecer a norte ou a sul. Todos têm uma porta para o corredor. Do outro lado, ligam-se à volta exterior a norte ou ao passeio a sul. As soleiras e os caminhos prolongam as juntas do mesmo lioz, mantendo a onda decorativa do passeio e os materiais próprios de cada pátio. A ribeira é um lago alongado de margens fechadas, com uma travessia de pedras e uma volta em piso seco.

Nas pausas, os agentes podem sair para descansar na ramada, observar as carpas, explorar a olaria, estudar ou jogar no tabuleiro e espreitar pelo telescópio. Retomam o caminho para a secretária quando há trabalho. Um pátio com personagens não é fechado debaixo delas. A sala que precisa desse espaço pode surgir noutro lote e ocupar a posição prevista depois de a saída ficar livre.

Os cinco cenários adaptam os estudos de pixel art do GPT-6.2 Astra à grelha nativa do escritório. Cada cenário tem seis fotogramas de 256 × 160 px. O Largo do Xadrez tem uma sequência adicional para as partidas a dois. Com movimento reduzido, os cenários ficam em repouso e no tabuleiro aparecem apenas as posições finais de cada jogada. [Gerador dos atlas e origem da arte](../../../bitbuddies-frontend/src/world/render/patio-assets/draw.py)

Na planta modular do escritório, o percurso da passadeira contorna o edifício até às portas norte da receção. Junto à curva, o letreiro ocupa 168 × 48 px nativos. A referência aprovada é a silhueta de Hollywood: dez maiúsculas brancas com apoios próprios, ligeiramente escalonadas numa encosta baixa e sem painel nem travessa contínua. O 01 estático assenta num pedestal de lioz à esquerda. O placar interior da receção não muda.

O GPT-6.2 Astra desenhou as máscaras das letras em pixel art, com 18 px de altura à escala nativa. O cenário usa os verdes do jardim, a face das letras usa o branco frio da marca e a composição reaproveita o fotograma de repouso do [01](../../assets/brand/bitbuddies/design.json). [Desenho procedural](../../../bitbuddies-frontend/src/world/render/props.ts)

Os bancos ficam paralelos à calçada, com o assento voltado para o caminho. Os três focos acendem em sequência ao anoitecer. O 0 ilumina-se em turquesa e o contorno do 1 em azul frio, em sintonia com o foco da esquerda. À noite, o cliente sorteia um intervalo de 20 a 45 segundos entre falhas, seguindo o relógio do mapa. A falha tem dois cortes de luz no centro e uma quebra na direita. [Comportamento dos focos](../../../bitbuddies-frontend/src/world/render/sign-light.ts)

A transição Dia e Noite da prévia foi aprovada a 1 de dezembro. Nas Definições, a troca entre Sempre de dia e Sempre de noite percorre o entardecer em 1,2 s nos dois sentidos. O mapa, o céu das janelas e a paleta Farol atlântico acompanham a mesma luz. As salas ganham brilho em momentos distintos. [Ciclo de luz](../../../bitbuddies-frontend/src/world/render/daylight.ts)

### Ilustração do escritório vazio

O utilizador aprovou a ilustração a 1 de dezembro de 2026. A cena mostra um posto de trabalho no prédio antigo adaptado, com soalho de pinho, azulejos azuis e o farol visto da janela. A cadeira vazia e o monitor apagado são o foco no cartão que aparece quando não há agentes nem salas. [Paleta Farol atlântico](../../paleta/README.md) · [Ilustração da aplicação](../../../bitbuddies-frontend/public/assets/illustrations/empty-office.png)

A imagem foi gerada com o ImageGen integrado. O perfil `scene` de `scripts/assets/postprocess.py` reduziu a imagem a 480 × 270 px com uma paleta de até 32 cores. A exportação aprovada usa essa grelha e uma ampliação inteira de 2× por vizinho mais próximo. [Arte nativa e exportação](../../../scripts/assets/README.md#ilustração-do-escritório-vazio-da-bitbuddies)

<details>
<summary>Prompt usado no ImageGen</summary>

```text
Use case: illustration-story. Create the BitBuddies virtual office empty-state illustration, an original 16:9 horizontal full-bleed pixel-art scene for a 480×270 UI card. An intimate single workstation in a converted older Portuguese coastal building, in calm late-afternoon light. Slightly elevated frontal three-quarter view with a straight horizontal back wall and vertical window frames, like a handcrafted game interior. Midground focal point: one sturdy pine trestle desk with a single switched-off slate monitor, paired with an unmistakably empty dark petrol-blue chair pulled a little away and a small lit amber task lamp. Back wall with a restrained blue-and-off-white Portuguese azulejo wainscot, large deep blue timber casement window showing a quiet Atlantic horizon and a single tiny white lighthouse on a distant rocky headland. A single subtle potted fern off to one side. Pine floorboards with large readable boards. Restrained Farol atlântico palette: navy #142330, petrol #21506C, cool blues #39586A/#91B3C1, mist #D1E0E7, warm pine browns, lantern #FFD16D. Hand-placed, crisp uniform square pixel clusters, flat color blocks and solid stepped shadows, restrained texture and realistic tabletop perspective, anchored furniture and a clean silhouette at 280px display width. Some quiet floor and side margins, keep the full desk and chair within the middle 75% for small viewport cropping. Open room fills the frame edge to edge. No people, creatures, text, letters, logos, watermark, UI, white border, excessive props, lens bloom, blurry gradients, dithering, or faux 3D rendering. Prioritize a restful empty workspace and a clear visual focal point.
```

</details>

### Central de Projetos (referência histórica)

A Central de Projetos reúne numa lista os projetos encontrados na pasta `Projects`. O utilizador escolhe quais podem aparecer no escritório. A lista permite gerir essa escolha mesmo quando a sala de um projeto está ausente do mapa. Ocultar um projeto retira a sala do mapa, mesmo com sessões abertas, e conserva as sessões, a configuração e os ficheiros do projeto.

Os menus da Central usam a cor de campo e realçam a opção selecionada em amarelo de lanterna. Os seletores nativos mostram uma seta pixelizada sobre a cor de estrutura, e o contorno de foco acompanha o tema. Escape fecha o menu e devolve o foco ao seletor, mantendo a Central aberta. [Paleta Farol atlântico](../../paleta/README.md)

### Centro de chats em janela própria

Aprovado a 7 de dezembro de 2026 para usar num segundo monitor. **Abrir numa janela** destaca a conversa atual do Centro de chats para um separador que acompanha as mesmas sessões e os mesmos estados do escritório. **Abrir o escritório** volta ao mapa e **Mostrar no escritório** foca a sala do agente. A revisão de entregas mantém o seu lugar no escritório. O IDE externo fica em pausa até haver experiência com a janela.

O separador segue a [preview aprovada](../../../.runtime/previews/centro-de-chats-janela/index.html). A conversa e o compositor usam a largura disponível entre as barras laterais. O painel **Sessão** abre por defeito em ecrãs largos e reúne o ambiente, o motor, as quotas, a equipa, as alterações registadas e o atalho para a TV da Sala de Revisão. Em ecrãs estreitos, o painel abre a pedido para dar espaço à conversa. A paleta acompanha a preferência do escritório em Automático, Dia e Noite.

O atalho **Centro de chats** ocupa a antiga posição da Central de Projetos no perfil. Não há um segundo botão ao lado do perfil. O separador abre mesmo sem um agente selecionado. Os comandos e resultados aparecem em blocos recolhidos e os pedidos de intervenção continuam visíveis no fluxo da conversa. O seletor junto à escrita reúne o modelo e o esforço que o motor anuncia. A régua reutiliza os efeitos da Central de Projetos, incluindo a pega redonda que se dissolve no efeito e o selo 01 com rastos em Ultra.

A 12 de dezembro de 2026 foi aprovado o **Preenchimento** para as subscrições no rodapé da barra lateral. A conta selecionada usa fundo Gelo e texto INKEDJAPAN++ nos temas Dia e Noite. O ícone, o nome e a percentagem mantêm a posição. A seleção filtra os projetos e a lista **Precisa de ti** em conjunto com a pesquisa. A conversa e o rascunho mantêm-se. Clicar de novo ou escolher **Todas** retira o filtro de conta.

**Novo chat** abre no próprio separador, com o projeto e o motor à escolha e as quotas no painel **Subscrições**. As permissões aparecem num cartão âmbar na conversa, com as opções autorizadas pelo motor. Os Bits animados indicam que o agente está a pensar. Durante uma quebra de ligação, o aviso mantém a conversa legível, disponibiliza **Tentar agora** e pausa o envio até a ligação voltar.

Os pedidos aparecem à direita e as respostas começam à esquerda, com autor e hora. O compositor ocupa a mesma largura da conversa e reúne a caixa de escrita, os controlos e o estado atual.

A barra lateral agrupa as conversas por projeto, destaca pedidos de atenção e reúne **Novo chat**, **Pesquisar**, **Abrir o escritório** e **Histórico**. O histórico abre numa janela própria com pesquisa e acesso às sessões anteriores. As sessões terminadas abrem em modo de leitura. As subscrições mostram o motor e a utilização da conta. A vista conserva a conversa e o compositor partilhados com o escritório, assim como os campos, botões, barras de deslocamento e molduras da identidade. [Implementação da janela](../../../bitbuddies-frontend/src/ui/chat-window.ts)

### Salas de Revisão e Planeamento

A Sala de Revisão fica a nascente da copa, com ecrã de projeção centrado, dois bancos virados para o ecrã e luminárias de chão. O painel deixa comparar as capturas incluídas nas entregas dos agentes, abrir prévias e consultar a entrega completa. A luz âmbar junto à entrada indica entregas visuais por rever. O estado da revisão fica guardado no navegador. [Estúdio do SAMS](https://samsai.co/)

Uma entrega visual por rever pode reunir dois agentes disponíveis. Um apresenta ao lado do ecrã e o outro assiste no banco, aproxima-se para ver um detalhe e volta a sentar-se. Se houver duas capturas ou prévias, o ecrã alterna entre as duas. Selecionar o ecrã durante a apresentação abre essa entrega. Os diálogos são encenados e a marca de revisão é uma ação do utilizador.

Dois agentes disponíveis também podem sentar-se nos bancos para ver televisão quando a sala está livre e nenhuma entrega aguarda apresentação. Um liga a TV e sorteia a dança ou o aceno do casal do Conta a Dois. Os agentes comentam o programa até desligarem o ecrã ou regressarem ao trabalho. [Sprites e origem da animação](../../assets/workspace/review-tv/README.md)

A televisão usa a moldura fina e o vidro preto do protótipo aprovado. O painel cresce a partir do televisor na parede com a curva do quadro de notas e recolhe para o mesmo ponto ao fechar. A sala mantém o enquadramento. Dentro do vidro, o ecrã passa por um clarão e estática ao abrir e contrai a imagem numa linha luminosa ao fechar. [Referência de televisão CRT](https://www.youtube.com/watch?v=V-nbvAnq65I)

A Sala de Planeamento fica do outro lado do corredor. A entrada central liga à mesa de quatro lugares e às duas luminárias. O quadro marfim fica à direita da porta e abre a superfície pontilhada de notas do BitBuddies Legacy. A barra lateral inclui a secção fixa Geral e permite criar ou apagar outras secções. As secções, as notas, as cores e as posições guardam-se no navegador.

O computador em cima da mesa substitui o livro. O monitor projeta uma conversa e partilha com o teclado e o rato o alvo que abre o mesmo separador do Centro de chats, sem perder o rascunho. O monitor acende em 420 ms no escritório antes da troca. No separador do chat, uma linha de luz revela a conversa na vertical em 620 ms, também quando o separador já estava aberto. O atalho no perfil abre sem este efeito. O quadro de notas mantém o seu atalho e a aproximação próprios. [Ver a sala no mapa](../../../docs/images/readme/planeamento.png)

Na Sala de Inteligência, o cubo de vidro aprovado (variante D do estudo «O que abre a Central?») substitui o monitor sobre a mesa. O cubo apoia-se na mesma linha do tampo e conserva as três faces translúcidas em Dia e em Noite. O cérebro de bits do menu sobe dois píxeis dentro do vidro durante a aproximação. O contorno de interação e a abertura e fecho da janela seguem o cubo. [Desenho na grelha nativa](../../../bitbuddies-frontend/src/art/intelligence-cube.ts)

A mesa redonda em pinho é a variante aprovada no estudo de Astra 6.2 da preview da Central. O pedido foi pôr os agentes à volta de uma mesa circular grande com o cubo no meio e fazer cada personagem levar e pousar o seu portátil. A versão nativa refaz as fiadas de madeira para dez posições, com uma âncora de cadeira e outra de portátil por lugar. Os portáteis não fazem parte do sprite da personagem enquanto esta trabalha à mesa. [Arte nativa](../../../bitbuddies-frontend/src/art/intelligence-table.ts) · [Âncoras](../../../bitbuddies-frontend/src/art/intelligence-table-spec.ts)

### Cartões de quota

As quotas aparecem a meio do espaço entre a câmara centrada e o controlo no canto direito. Um clique num ícone de quota abre o cartão da conta. Em ecrãs estreitos os ícones passam para a segunda fila, à direita da câmara. O Circuito de bits e a Fita de bits ficam sozinhos no rodapé.

Sem sessão no Circuit, o controlo do canto direito é o menu dos três pontos. Com sessão ativa, substitui-o um único botão redondo com o **Retrato de bolso**, escolhido pelo utilizador entre cinco propostas. O menu mantém as ferramentas do escritório, mostra o nome de jogador e inclui «Voltar ao Circuit» e, por último, «Terminar sessão». O retrato é o padrão do perfil, independente do avatar que anda na rua. A personalização fica para uma iteração posterior. [Matrizes e proveniência](../../icones/README.md#perfil-do-circuit)

O utilizador aprovou o **Circuito 01** com o **Gelo lapidado** de GPT‑6.2 Astra. Os fundos dos botões e do cartão usam os papéis Campo e Superfície da paleta BitBuddies. As barras de 5 h e semanal enchem em dez segmentos e a percentagem acompanha o preenchimento. A faísca e o par 01 têm a mesma âncora no último segmento preenchido, incluindo paragens a meio de segmento. O par usa 17 × 8 píxeis a 2×, com desenho próprio em Dia e Noite. Leituras desconhecidas ou renovadas não são apresentadas como 0%. Os metadados e a origem ficam em «Detalhes». [Desenho e movimento](../../../bitbuddies-frontend/src/ui/usage-circuit.ts)

O utilizador aprovou as adaptações de GPT‑6.2 Astra para Codex e Claude Code. A nuvem do Codex preserva o `>_` do ícone do seu perfil no Windows Terminal e pisca só o cursor. O [Clawd do ecrã de arranque do Claude Code](https://github.com/anthropics/claude-code/issues/8536) pisca os olhos sem mover os quatro pés. As animações mantêm a silhueta e usam seis fotogramas de 24 × 24, ativados pelo ponteiro ou pelo foco de teclado. As marcas substituem o robô e a raposa dos cartões anteriores. [Sprites aprovados](../../../bitbuddies-frontend/src/ui/usage-portrait-art.ts)

O Antigravity continua a usar o «A» estático do ecrã de arranque do Antigravity CLI para identificar a quota Gemini. O símbolo conserva as cores e a grelha de 12 × 10 células do terminal, com fundo transparente numa tela de 12 × 12.

### Ciclo de vida das salas de projeto

As salas de projeto usam as quatro famílias aprovadas na prévia: Sala das Marés, Oficina da Cal, Arquivo de Cortiça e Estufa do Pátio. A direção mantém o prédio antigo adaptado, com trabalhos em madeira, cal, azulejo e pedra. Cada família tem três plantas, dois sentidos, quatro acabamentos e duas zonas de mobiliário com cinco opções cada. As 2 400 combinações por lado do corredor mantêm seis postos de trabalho. O identificador do projeto determina a combinação. A posição no edifício determina onde fica a entrada.

O desenho usa Canvas na grelha nativa de 16 px por tile. GPT‑6.2 Astra desenhou a composição dos módulos de colaboração e arrumação. A integração acrescenta os assentos de apoio e liga os monitores, os quadros e os interruptores à simulação. [Plantas e composição](../../../bitbuddies-frontend/src/world/layout/project-rooms/room-configurations.ts) · [Arte das salas](../../../bitbuddies-frontend/src/world/layout/project-rooms/pixel-art.ts)

A regra fica planeada para quando o escritório tiver salas dinâmicas e conseguir detetar a pasta e a presença das sessões reais.

- A primeira sessão detetada numa pasta de projeto elegível monta uma sala com o nome do projeto. As restantes sessões da mesma pasta partilham essa sala.
- A sala mantém-se enquanto houver uma sessão aberta, incluindo quando o agente está inativo, à espera ou terminou um turno.
- Quando o fecho da última sessão é detetado, a sala permanece por 20 segundos. Se for detetada outra sessão da mesma pasta durante esse período, o fecho é cancelado.
- Findo o período sem sessões, a sala sai da vista do escritório. No mapa, a desmontagem por etapas começa quando a sala fica vazia e com a luz apagada. Os ficheiros e as preferências do projeto ficam disponíveis para a próxima sessão.

## Estudos de mapas e sprites dos robôs

O utilizador rejeitou o mapa inicial e pediu que os robôs fossem adaptados à escala do cenário. O GPT-6.2 Astra propôs três plantas numa grelha de 36 × 20 tiles de 16 px. A prévia interativa dos mapas foi retirada. A prévia dos anéis de seleção ainda usa recortes dos cenários.

- **Redação das Marés.** Uma galeria fecha a volta à mesa de paginação. O linóleo ardósia, o papel e a margem de água distinguem a redação.
- **Arquivo de Fitas.** Duas filas de estantes criam três corredores e deixam um atalho pelo lado leste. O betão lilás, o aço ameixa e as etiquetas de cobre separam as galerias.
- **Central do Relógio.** A praça de mosaico cruza as quatro alas de receção, controlo, instrumentos e recarga. O calcário e o latão contrastam com os pátios verdes.

### Sprites e passada

Os seis agentes foram redesenhados por camadas a partir do [elenco aprovado](ELENCO-AGENTES.md). Crista assimétrica, painéis em dobra, chassis vazado, núcleo luminoso e gomos continuam visíveis nas vistas em que fazem parte da silhueta. Cada pose fica numa célula transparente de 26 × 28 px, com âncora dos pés em (13, 25). O atlas guarda quatro direções por agente. Cada linha tem oito poses de caminhada a 96 ms por fase e três poses de repouso a 540 ms por fase, uma das quais inclui o pestanejo quando os olhos estão visíveis. [Desenho e atlas](../../assets/agents/concept/sprites-escritorio/robots.js)

A ferramenta local LPC gerou uma passada de referência do preset `farmer` nas quatro direções, com o catálogo em `86a3719ee`. Oito fases alternam o apoio, a passagem e o balanço dos membros. Os desenhos dos robôs e as poses são originais do BitBuddies. · [Catálogo LPC](https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator)

### Seleção de agentes

A [prévia de anéis](../../escritorio/aneis-selecao/) testa a forma que percorre a órbita. O bico parte do contorno em degraus da [Crista aprovada](CRISTA.md). As matrizes de perfil ocupam 10 × 8 px para o bico e 12 × 10 px para a barbatana. Ambos têm poses de perfil, três quartos e de quina, com reflexos e sombras desenhados na grelha. A base permanece na órbita e cada forma passa inteira à frente ou atrás do agente. A esteira bifurca na água, o rasto dourado deixa duas réplicas da ponta e as duas órbitas cruzadas rodam em sentidos contrários. Os cinco ciclos duram 2,4 segundos, com fases de 50 ms. [Matrizes e movimento](../../escritorio/aneis-selecao/silhouettes.js)

A comparação reutiliza os sprites de repouso e recortes dos três mapas à escala nativa. Os [arcos anteriores](../../escritorio/aneis-selecao/?formas=arcos) usam tons do elenco e da Redação das Marés. Após revisão de GPT-6.2 Astra, foram estudados o gesto `spellcast` e a exposição da lâmina nos quatro lados de `slash_128` do Universal LPC (`86a3719ee`). A variação entre poses estreitas e abertas orientou o ritmo e as mudanças de perfil das matrizes originais do BitBuddies.

Em Motivos portugueses, **Duas barbatanas** foi a escolha provisória e serve de comparação sincronizada. A revisão de GPT-6.2 Astra orientou o pano em três poses, a separação dos planos da esfera, a marcação dos rumos e a calçada de tesselas fixas. A referência LPC para as velas foi a variação da orla entre os quadros de `walk` em `cape/solid/{fg,bg}`, com arte final desenhada em matrizes próprias do BitBuddies. [Motivos portugueses](../../escritorio/aneis-selecao/?formas=portuguesas) · [Movimento dos quatro motivos](../../escritorio/aneis-selecao/portuguese.js)

A variante refinada de **Duas velas latinas** acrescenta costuras, dobras e reflexos nas amarras e na verga. A esteira segue a elipse e abre numa segunda linha, que se desfaz em espuma. A primeira versão aparece ao lado com a mesma fase, escala e cenário para comparação direta.

O utilizador aprovou **Duas velas latinas**, na versão refinada, como efeito de seleção do BitBuddies em 28 de novembro de 2026. A órbita aparece no escritório ao selecionar um agente. A referência reúne as três poses das velas, a órbita de 2,4 segundos e a esteira em duas linhas. [Prévia aprovada](../../escritorio/aneis-selecao/?formas=portuguesas#ambar) · [Implementação da prévia](../../escritorio/aneis-selecao/portuguese.js)

O utilizador aprovou o **anel de foco** para a passagem do rato. A elipse de 25 × 9 px usa o azul-petróleo da paleta Farol atlântico e dois segmentos claros. Os dois degraus da Crista surgem aos 60 e 120 ms e ficam imóveis. Ao clicar, a órbita Duas velas latinas assume o realce. O ícone e o balão continuam a indicar os pedidos de intervenção. [Código do anel](../../../bitbuddies-frontend/src/world/render/hover-ring.ts)

As referências visuais foram a bitbuddies triangular da caravela latina, a esfera armilar da bandeira portuguesa, a cartografia atribuída a Fernão Vaz Dourado e o padrão Mar Largo da calçada do Rossio. [Museu de Marinha](https://cultura.marinha.pt/pt/museumarinha_web/colecoes_web/pecasemdestaque_web/Paginas/caravela-latina.aspx) · [Presidência da República](https://www.presidencia.pt/presidente-da-republica/a-presidencia/simbolos-nacionais/bandeira-nacional/) · [Atlas de Fernão Vaz Dourado](https://www.loc.gov/resource/gdcwdl.wdl_14159/?st=gallery) · [Câmara Municipal de Lisboa](https://recrutamento.cm-lisboa.pt/cmlisboa-wirerecruit/uploads/writer_file/document/611/manual_a_calcada_passo_a_passo.pdf)

## Referência estudada

- A câmara está elevada e mantém as paredes horizontais e verticais. Vê-se sobretudo chão. A face das paredes do fundo é curta e as paredes da frente deixam as divisões legíveis.
- O canvas desliga a suavização ao ampliar. As dimensões de salas e corredores seguem as plantas do BitBuddies.
- Secretárias, cadeiras e plantas são pequenos elementos repetíveis. Os pisos diferenciam as divisões e mantêm espaço livre para circulação e leitura das personagens.

## Estudo com escala de mapa de jogo

[Artwork do escritório](../../assets/workspace/concept/escritorio-bitbuddies-tilemap.png) em PNG RGB de 1586 × 992 px. Direção artística de GPT-6.2 Astra e geração com o ImageGen integrado.

O corredor liga cinco divisões. A sala de operações deixa espaço entre os postos de trabalho, a oficina ocupa a ala a nordeste e a entrada da receção abre para um passeio pedonal. A norte predominam o cinzento e o azul claro. A sul, madeira, azulejo e betão diferenciam a receção, a revisão e a recarga. O pátio nascente abre a partir do corredor. A imagem serve de referência visual para um futuro tilemap com grelha e colisões próprias.

### Prompt da geração com a captura oficial

```text
Create an entirely new pixel art game map for BitBuddies. Attached screenshot is a camera, tile density and sprite SCALE reference. Look only at the little six-room building in the grass in the right half of the screenshot. Take its extremely zoomed-out overhead viewpoint and miniature sprite scale very literally. Fill the output with a NEW full-bleed game world. Landscape 16:10. No interface anywhere.

Make an environment that could be drawn by a 2D tile engine on a map of about 76 by 46 square tiles, each tile 16x16 native pixels. At output size there should be 70–80 terrain tiles across the FRAME. Each office chair, including backrest, occupies only ONE of those tiles. A keyboard is about 5 pixels wide at native scale. A workstation desk occupies two tiles. Any individual room spans 16–22 tiles, at least FIFTEEN chair widths. Communicate this wide zoom by showing the whole site: the roofless one-story building, lawn around it, small service patio and public sidewalk. Strict top-down planimetric view, screen-aligned horizontal and vertical walls. Furniture almost entirely seen from above, with just a thin front edge. Back walls have a SHORT 1–2 tile face for shelves. Other walls are dark one-third-tile cutaway strips. Thin 1px charcoal outlines, hand placed sparse highlight pixels, clean crisp nearest-neighbor sprites. Grass is a flat green tile field with a few scattered small trees; purely flat terrain, no scenic horizon, no perspective, no bevelled dollhouse base, no black void.

An original asymmetrical studio: an L-shaped footprint built around a small east-side outdoor staff patio. A continuous five-tile-wide pale-blue-grey tiled hall runs horizontally between rooms, opening to a path in the WEST wall. The north wing has a generous operations room with four tiny individual monitors arranged around two double workbenches and a separate supervisor desk; alongside it a small electronics workshop with tiny tools, cabinets and a bench in the back. South of the hall are the reception with small desk, waiting chairs and an exterior south entrance; a compact review room with a table and four seats; and a small service room with three empty floor charging pads. Leave a two-tile-wide floor-level opening in each room wall facing the hall. Readable square tiles on every floor establishing scale; keep 60–70% of each room as open floor. Pale ash timber, slate and muted sea green mats, cool pale concrete, warm-grey partitions, subtle pale-blue glass, occasional muted mustard. Distinct floor materials. Most objects are tiny, carefully placed along walls or in work clusters, deliberate everyday detail at sprite scale, low contrast floor tiles. No large trees overlapping building, dramatic shadows, detailed render, perspective drawing or cinematic lighting. It must look like a screenshot of an actual classic tiled office simulator with its UI switched off. Empty scene, no humans, mascots, robots, readable words, labels, logos, HUD, frame or watermarks. Do not copy the supplied building's furniture placements, festive decorations, signage or identical room grid.
```

### Prompt da revisão do exterior

```text
Finish this existing flat, zoomed-out tiled BitBuddies office simulator map with a focused exterior art pass. The supplied office map is the edit target. Preserve the current whole-site camera, scale of every chair and desk, all five rooms, open doorways, main corridor, workstations, meeting table and three empty charge pads. Preserve the flat graphic video game tile rendering; keep the furniture as tiny readable pixel sprites and the pale materials. Do not zoom in or add perspective.

Give THIS office an original small municipal courtyard setting. At the bottom, REPLACE the entire dark automobile road and little turquoise car with a quiet light sandy gravel pedestrian promenade, an offset section of small rectangular planting beds with grasses and lavender, and a couple of wooden benches facing the plants. No asphalt, lane markings, traffic, cars or people. At upper left, cluster three flat-topped coastal pine trees and tuck in a modest square patch of groundcover instead of the rigid repeated round trees. Keep mature trees small in this zoom. Keep the outdoor east patio. Replace repetitive ornamental corridor runners with a plainer, navigable warm grey-blue tiled floor and a discreet slim teal tile border. At the south lobby threshold put the glass door leaves partially open to either side, with plain pavers visibly leading between them. No signage, lettering, figures, UI or overlays. Original everyday game-world detail at very small sprite scale; no heavy shadows, smoothing, painterly texture or vignette.
```

## Primeiro estudo

[Artwork do mapa](../../assets/workspace/concept/escritorio-bitbuddies.png) em PNG RGB de 1672 × 941 px. Direção artística de GPT-6.2 Astra e geração com o ImageGen integrado.

A entrada a sul liga a receção ao corredor central. As operações ficam a noroeste, com uma secretária do responsável e quatro postos. A oficina ocupa o lado nordeste. A sala de revisão e a área de recarga ficam a sul do corredor. O cenário fica vazio para receber os sprites dos agentes.

A mesa de revisão deixa uma passagem mais estreita junto à porta. Alguns pavimentos conservam grão fino.

### Prompt da revisão

```text
Use case: style-transfer. Redraw this BitBuddies game map in TRUE chunky low-resolution pixel art, art directed by a professional SNES/GBA background artist. Keep the existing excellent architectural arrangement, exactly four individual computer desks plus lead desk, neat electronics workshop, south entrance and waiting bench, review table and three empty charging pads. Produce a finished wide 16:9 video game screenshot of JUST the empty environment. The preceding image is the composition guide.

Most important change: use a visibly chunky native 384x216 logical pixel grid, enlarged by nearest neighbor. Every tiny logical pixel must become a visible approximately four-pixel square block in the finished image. Obvious stair-stepping on diagonals and curves, chairs and plants built from deliberate simple colored square clusters, blocky old-school outlines, flat tileable floor materials and chunky shadows. Maximum 32 harmonious colors, warm honey and cream, rich deep petrol, muted robin's egg teal midtones. Remove painterly grain and tiny ornamental surface micro-details, noisy texture, fine penwork and smooth gradients. Design each plant using bold grouped leaves with three tonal steps, use discretely stepped patches for light across the floor, chunky wood and enamel highlights. Preserve the calm, beautiful daytime atmosphere. The space should be instantly legible in an actual 384-pixel-wide game viewport with little pixel-art agents walking around.

One navigation correction: in the lower half, the three rooms must each have a clear WALKABLE doorway completely cut through the full depth and height of their north wall onto the hall. Remove the wall, baseboard, pipes and props all the way to the floor at the opening. In the charge room route cables below the workstation along the floor edges, away from its doorway; leave floor between pads and door. In the review room shift the display to the side of the opening. Each doorway should be two character widths, with clear flat accessible interior floor directly beyond the threshold. Also keep the upper doorways open. Enough floor for characters. No people, robots, lettering, UI or overlays. This should be handcrafted pixel art, fully orthographic with horizontal and vertical walls.
```
