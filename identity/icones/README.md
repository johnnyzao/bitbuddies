# Ícones do BitBuddies

## Alterações Git

O utilizador escolheu **Folhas sobrepostas** (opção 3) e o **Índice lateral** (proposta A). A [matriz de 16 × 16](project-diff.json) conserva as duas versões: a folha de trás tem uma linha e a da frente tem duas. Na placa, o desenho fica a 1× em gelo sobre tinta, antes do contador. No cabeçalho, fica a 2× em tinta sobre gelo, ou a 1× no cabeçalho compacto. O estudo foi desenvolvido com GPT-6.2 Astra a partir da grelha dos controlos do BitBuddies.

## Controlos do inventário

O conjunto inicial do [inventário de controlos](controlos.json) tinha 34 matrizes transparentes de 16 × 16 px e 13 sequências. O GPT‑6.2 Astra trabalhou a partir da identidade Farol atlântico com `pixel-character-art` e `pixel-sprite-animation`. O pedido foi comunicar as funções dos controlos do escritório, começando pelos pares Aproximar/Afastar, Maximizar/Restaurar e Expandir/Recolher. As matrizes BitBuddies foram desenhadas de raiz. [Paleta](../paleta/README.md) · [Elenco de referência](../docs/design/ELENCO-AGENTES.md)

Na aprovação final, Seguir retomou a primeira versão com a seta a acompanhar a passada da Crista. Escritório mostra o prédio visto do exterior. O Aviso usa a primeira silhueta com preenchimento vermelho. O cliente toca as sequências dos controlos ao ativá-los e anima a ampulheta enquanto indica espera. [Renderizador do cliente](../../bitbuddies-frontend/src/ui/icons.ts)

O controlo «Entrar no Circuit», à direita do menu do escritório, mostra os arcos de pedra da Rua-oficina e as duas margens do passeio. Ao ativá-lo, a seta avança três píxeis pelo passeio em direção ao arco maior e a ponta acende. O GPT‑6.2 Astra desenhou de raiz os quatro fotogramas de 16 × 16 px para o pedido de representar a entrada na rua do Circuit. [Arcadas da Rua-oficina na R09](../circuit/r09-proposta-ui/map-art.js) · [Matrizes de entrada e regresso](controlos.json)

O controlo «Voltar ao Circuit» usa a Porta, escolhida no estudo de cinco glifos revisto com GPT‑6.2 Astra. A ombreira de 16 × 16 px fica fixa e a seta recua um píxel na sequência de quatro fotogramas, antes do regresso.

Os controlos «Recarregar» (`reload`) e «Abrir no browser» (`external`) foram desenhados pelo Claude Opus 5.5 para o painel de pré-visualização web, com `pixel-character-art` e a partir dos controlos de navegação deste inventário. Em 9 de dezembro de 2026, o utilizador escolheu o cartão B da preview `previews-painel`, onde os dois aparecem. São estáticos: o movimento da recarga fica na faixa do painel.

## Perfil do Circuit

O utilizador escolheu o **Retrato de bolso** do estudo `perfil-circuit`. O GPT‑6.2 Astra desenhou o perfil humano com franja e gola inspiradas em Crisóstomo a partir do elenco humano aprovado e da paleta BitBuddies. O pedido era criar cinco ícones distinguíveis a 1× para um botão de perfil redondo. Os [quatro fotogramas aprovados](office-profile.json) mantêm a base do busto enquanto o olhar se desvia e pestaneja. O [cliente](../../bitbuddies-frontend/src/ui/circuit-profile.ts) apresenta a matriz transparente de 16 × 16 px a 2×, com paletas Dia e Noite. A linha da conta no menu usa a pose de repouso.

## Conjunto inicial

O conjunto de 12 ícones e as respetivas animações foram aprovados pelo utilizador em 28 de novembro de 2026. Cada ícone é desenhado numa matriz transparente de 16 × 16 px. A [prancha](index.html) apresenta a escala de utilização e uma ampliação de 3× sem suavização.

- **Controlos.** Silhuetas com degraus, aberturas de pelo menos um píxel e traços de um ou dois píxeis. A cor acompanha o texto do controlo. A cabeça assimétrica de «Agentes» vem da [Crista](../docs/design/CRISTA.md).
- **Estados.** Objetos compactos com silhueta própria, contorno grafite e luz no topo esquerdo. A lâmpada, a ampulheta, o balão de revisão, o selo, o aviso e a chávena são acompanhados por um rótulo na prévia.

Os doze desenhos são matrizes originais, desenhadas em [pixeis.js](pixels.js) e renderizadas em Canvas. Os fundos Dia e Noite da prancha servem para verificar a leitura. A cena reutiliza o [estudo do escritório](../docs/design/ESCRITORIO.md) e mostra Crisóstomo, do [elenco humano da galeria](../assets/agents/human-previews/README.md). O robô ocre pertence ao arquivo histórico.

## Turno concluído no Circuito

Em 6 de dezembro de 2026, o utilizador aprovou a variante B a 1× da [preview `turno-concluido`](../../.runtime/previews/turno-concluido/index.html). Quando um agente termina o turno, o selo «concluído» de 16 × 16 px carimba a linha de atividade do Circuito de bits. O selo cai 5 px, achata 1 px no contacto e ressalta. Ao mesmo tempo, seis faíscas de 1 px nas cores da reação Brilho saem da borda. Depois, o reflexo aprovado passa uma vez e o selo fica em repouso. A linha acende a 30 % no verde «em execução» e fica a 8 %, com o texto a negrito nesse verde. O Claude Opus 5.5 compôs a animação a partir dos desenhos aprovados, sem os alterar. [Cliente](../../bitbuddies-frontend/src/ui/done-seal.ts) · [Inventário dos ícones de estado do Circuito](estados-circuito.html)

## Ícones de estado do Circuito

Em 7 de dezembro de 2026, o utilizador aprovou o conjunto agora guardado na [prancha animada do Circuito](circuito/index.html), que partiu do [inventário](estados-circuito.html). O Claude Opus 5.5 redesenhou com `pixel-character-art` e `pixel-sprite-animation` os 22 sinais da linha de atividade, os seis estados e os seis pontos de presença. Cada ícone conserva o motivo do anterior, com contorno grafite, luz no topo esquerdo, sombra em baixo à direita e um píxel entre as peças. As cores vêm da paleta BitBuddies, e os tons de luz são misturas com `#f2fbff`.

Os ícones de atividade e os estados usam uma grelha de 16 × 16 px, e a presença usa 12 × 12 px. O fotograma 0 é a pose de repouso e cada fase dura 380 ms. Houve três desvios aprovados: o foguetão está na vertical, o bloqueado é um triângulo de aviso e a «revisão» conserva o «?» dentro do balão. O cliente escolhe o ícone pelo emoji gravado pelo backend e pelo tipo da atividade. A shell e o concluído deixaram de partilhar a cor no ponto de presença, tal como o inativo e o a sair. [Desenhos](../../bitbuddies-frontend/src/ui/circuit-icon-art.ts) · [Sprites e correspondência](../../bitbuddies-frontend/src/ui/circuit-icons.ts) · [Selo do turno](../../bitbuddies-frontend/src/ui/done-seal.ts)

A prancha inclui a revisão de GPT‑6.2 Astra para «A aguardar instruções», aprovada pelo utilizador. As reticências estáticas substituem o quadrado de 2 × 2 px no cliente e não simulam trabalho em curso. [Desenho da prancha](circuito/icons.js)

## Ícones aprovados dos motores

Em 10 de dezembro de 2026, o utilizador aprovou a reutilização dos três ícones do Centro de chats no escritório. O Clawd laranja identifica Claude Code, a nuvem lilás e azul identifica Codex e o arco multicolor identifica Antigravity. São marcas de motor, não iniciais de conta nem indicadores de estado. O nome da conta continua a distinguir perfis do mesmo motor quando aparece ao lado do ícone.

Usar estas marcas no Circuito de bits, nos painéis e nas etiquetas da planta, sem acrescentar `C`, `X`, `G` ou um selo `CODEX` ao lado. As linhas compactas usam 16 px e a planta usa a pose de repouso a 14 px, sem suavização. As matrizes de Claude Code e Codex têm 24 × 24 px e o PNG do Antigravity tem 12 × 12 px. A prancha mostra a pose de repouso dos três. [Prancha](index.html#motores) · [Arte do cliente](../../bitbuddies-frontend/src/art/engine-mark.ts) · [Origem e avisos das marcas](motores/NOTICE.txt)

As amostras da prancha são geradas a partir dos recursos do cliente com `npx tsx tools/sync-engine-icon-reference.mjs`. A opção `--check` verifica se as amostras e os avisos continuam sincronizados.

## Ferramentas no chat

Em 8 de dezembro de 2026, o utilizador aprovou a [preview `chat-tool-icons`](../../.runtime/previews/chat-tool-icons/index.html). Nas linhas de ferramenta da transcrição, o 0 da marca dá lugar ao ícone de atividade de 16 × 16 px da família da ferramenta. O 0 continua a marcar as respostas. O chat reutiliza sete ícones de atividade do Circuito: ler, editar, procurar, comando, delegar, pergunta e outra. O Claude Opus 5.5 desenhou seis ícones novos com o mesmo `Painter`, as mesmas rampas e o mesmo contorno grafite:

| Família | Motivo | Ciclo | Ferramentas |
|---|---|---|---|
| Web | globo | os meridianos rodam (5 fases) | WebFetch, WebSearch, web_search, google_web_search |
| Navegador | janela com três luzes | as linhas da página carregam | MCP de navegador (Claude Browser, claude-in-chrome, chrome-devtools) |
| Plano e tarefas | prancheta com lista | os vistos enchem-se | TodoWrite, TaskCreate/Update, update_plan, modo de plano |
| Ferramenta MCP | ficha | o LED pisca e salta uma faísca | qualquer outro `mcp__…` |
| Skill | pergaminho | uma faísca cresce e apaga-se | Skill |
| Mensagem entre agentes | envelope | salta e deixa linhas de velocidade | SendMessage |

O estado lê-se no próprio ícone. Enquanto a ferramenta corre, o ciclo anima. Quando termina, o ícone fica no fotograma 0. Em caso de erro, cada píxel mantém o degrau de luz e passa para a rampa «bloqueado» (`#f9c9c9`, `#f19595`, `#c6595b`), e o contorno não muda. [Desenhos](../../bitbuddies-frontend/src/ui/circuit-icon-art.ts) · [Correspondência das ferramentas](../../bitbuddies-frontend/src/ui/tool-icons.ts) · [Linhas da transcrição](../../bitbuddies-frontend/src/ui/terminal-rows.ts)

## Reações

O [catálogo de reações](reacoes.json) inclui a etiqueta de Dúvida e as luvas de lona de Pedra, Papel e Tesoura escolhidas na primeira galeria. A Dúvida distingue uma pergunta de um pedido de autorização, e as luvas aparecem na revelação dos gestos.

As doze reações seguintes usam as matrizes e os ciclos da mesma galeria: Sono, Coração, Música, Ideia, Gota de suor, Estrela, Relâmpago, Conversa, Caixa, Aceno, Brilho e Troféu. O GPT‑6.2 Astra desenhou as reações a partir da identidade Farol atlântico. Cada sprite tem quatro fotogramas de 16 × 16 px, com 380 ms por fase. A pose de repouso corresponde ao primeiro fotograma.

O Alerta de autorização usa o ponto de exclamação vermelho de contorno arredondado aprovado na prévia. O mesmo desenho aparece no escritório e nas duas plantas.

## Movimento

Os quatro indicadores de processos e os nove contadores de 2 a 9 e 9+ foram desenhados em grelha de 16 × 16 pelo GPT‑6.2 Astra. O desenho partiu da paleta Farol atlântico e das referências do elenco do BitBuddies. As poses de repouso foram feitas com `pixel-character-art` e serviram de base aos quatro fotogramas de cada instrumento em `pixel-sprite-animation`. Os contadores de esmalte azul ficam estáticos. [Matrizes usadas no jogo](processos.json)

No escritório, o temporizador e o comutador alternam a cada 1,2 s durante a espera, a ficha desligada aparece em esperas prolongadas e a sirene acompanha a falha.

Os [fotogramas](animation.js) foram desenhados na grelha de repouso. Cada ciclo tem cinco fases e dura 2,6 s na prancha. A reprodução mantém a mesma fase a 16 px, a 48 px e, no caso do estado selecionado, junto do agente. É possível pausar, avançar uma fase ou regressar ao repouso. A reprodução começa ao abrir a prévia.

O Escritório mostra um posto de trabalho com um ecrã que acende sobre a secretária. Em Centrar vista, duas setas convergem para um ponto de alinhamento. Definições usa três cursores verticais com pega recortada e anima o cursor central. A Crista pestaneja.

Atividade apresenta o registo do escritório como uma linha temporal aberta. O marcador do evento mais recente acende à medida que a entrada se escreve. Terminal mostra o papel de um teletipo com o símbolo da linha de comandos. O cursor avança e a linha sobe sobre a dobra fixa. Os dois desenhos partem de propostas do GPT‑6.2 Astra para serem reconhecíveis a 16 px e distinguirem-se na mesma barra. A barra de ferramentas da cena mostra a pose de repouso.

Nos estados, a lâmpada acende, a areia cai dentro da ampulheta, o balão de revisão recebe um brilho, o selo reflete a luz, o aviso ganha intensidade e o vapor sobe da chávena.

Os controlos usam matrizes pequenas e símbolos monocromáticos. Os objetos junto dos agentes usam cor. As matrizes e as animações dos ícones foram desenhadas para o BitBuddies.
