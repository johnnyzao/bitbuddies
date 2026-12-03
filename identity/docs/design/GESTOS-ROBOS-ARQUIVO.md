# Gestos dos robôs na planta modular

**Decisão posterior.** A planta ativa é a do escritório principal. Os ensaios do Prédio antigo e do Mundo de demonstração documentam o estado anterior à sua retirada.

Registo do [elenco histórico](ELENCO-AGENTES.md) para V2-BITBUDDIES-POSES-ROBOS. Os seis modelos testados são BitBuddies, Latina, Lume, BitBuddies Austral, Dobra Solar e Arco. O Canvas de cada pose mede 26 × 28 px. A âncora fica em (13, 25), sobre o ponto de contacto dos pés com o chão ou com o assento. As matrizes dos objetos acompanham a mão nas quatro direções.

## Matriz de ações

As direções abaixo são as usadas pela planta no ensaio. N, E, S e O correspondem a norte, este, sul e oeste. Cada pose também foi desenhada em cada uma das quatro direções para os seis robôs. O escritório mantém os ciclos ativos quando o sistema pede movimento reduzido, de acordo com o comportamento da aplicação.

| Ação | Pose e objeto | Mobiliário e direção no ensaio | Interrupção |
| --- | --- | --- | --- |
| Esperar pelo comando | `wait`, pipocas na espera inicial e mãos livres quando se prolonga | Cadeira do posto N | O estado de trabalho retoma a escrita no mesmo posto |
| Pedir intervenção | `raise_hand`, mãos livres | Posto N no modular e posição de trabalho no Prédio antigo | Volta a escrever quando a sessão passa a trabalhar |
| Dormir | `sleep`, mãos livres | Sofá N | Acordar para trabalhar liberta o lugar temporário |
| Conversar | `talk` e `laugh`, mãos livres ou com café ou água | Cadeiras da copa N/S e posições em pé E/O | Os restantes podem continuar a conversar. Os lugares são devolvidos no fecho |
| Ler | `read`, livro, telemóvel ou papéis | Estante N, pufe S e quadro N | Liberta a posição temporária e regressa ao posto |
| Alongar | `stretch`, mãos livres | Em frente ao posto N | Regressa à cadeira do próprio posto |
| Ver TV | `sit`, `cheer` e `sulk`, mãos livres | Sofá perante a TV N e poltronas para o grupo | A roda continua após a saída de um participante. Os lugares ficam livres quando termina |
| Jogar consola | `game`, comando nas mãos | Sofá N perante a TV, com lugares para os dois jogadores e espectadores | A saída de um jogador fecha a partida por desistência e devolve os lugares |
| Jogar pingue-pongue | `play`, raquete | Mesa E/O e lugar de espectador S | A saída de um jogador fecha a partida por desistência e devolve os lugares |
| Jogar nas arcades | `use`, depois `cheer` ou `sulk`, mãos livres | Uma máquina ou um par N | Devolve as máquinas no fim da ação ou após a desistência |
| Jogar Pedra, Papel e Tesoura | `rps`, punho durante a contagem e gesto no resultado | Lugares de conversa E/O | Fecha a roda e devolve os lugares |
| Usar o espelho | `groom`, pente ou batom | Lavatório N; rodas simultâneas ocupam lugares distintos | A saída liberta a reserva do agente |
| Entregar trabalho | `walk` e `talk` com papéis | Lado do posto principal O | Conclui a entrega e sai pelo elevador N |
| Preparar e beber | `use` e `drink`, mãos livres ao preparar e chávena ou copo ao beber | Cafeteira N no modular e O no Prédio antigo. Dispensador N no modular | Devolve o equipamento e regressa ao posto |

Portátil e caixa foram confirmados na mão com o renderizador, sem pressupor que o ensaio autónomo os atribui. Os três gestos de Pedra, Papel e Tesoura e os dois objetos do espelho foram ensaiados também como variantes explícitas. No Prédio antigo, `shell` apresenta `wait` de mãos livres quando o agente está sentado no posto. O pedido de intervenção, o banco e o café usam os pontos existentes. A secção «Atividades sociais no Prédio antigo» regista o ensaio dos novos lugares de grupo.

## Reprodução

1. Servir um build do BitBuddies numa porta local separada, com `BITBUDDIES_DATA_DIR`, perfis de teste e `BITBUDDIES_PROJECTS_DIR` isolados. Abrir `/mundo/?edificio=teu&planta=modular` no Chrome.
2. Com sessões de ensaio a trabalhar, mudar uma para `waiting`, para `shell` e para `idle`. Confirmar o estado, a direção, os objetos e o encaixe com o assento. Nas ações autónomas, controlar o relógio e a semente para reproduzir cada destino. As rodas podem ser pedidas ao simulador com os tipos `tv`, `videogame`, `arcade`, `pingpong`, `kitchen`, `talk`, `rps` e `mirror`.
3. Deixar a ação completar. Numa segunda execução, mudar o agente para `working` durante a ação. Numa roda, retirar um participante e depois os restantes. Confirmar a libertação dos donos de cada posição reservada e o regresso ao posto. Repetir com elenco humano, robôs e misto, com e sem `prefers-reduced-motion: reduce`.
4. Abrir `/mundo/?edificio=teu` para o Prédio antigo. Alternar `working`, `shell` e `waiting` com o agente no posto. Usar «Sentar no banco» e interromper a ação com uma seta. Acionar «Preparar café» e interromper durante o uso. Confirmar que um segundo utilizador pode usar o ponto quando a reserva é libertada.
5. Na galeria de ensaio, alternar a pose, o objeto e «Sentado» e usar «Avançar fotograma». Comparar as quatro direções, os temas Dia e Noite e as escalas 1×, 2× e 4×.

## Evidência

Em Chrome e Rust na porta isolada 5694, passaram os 11 passeios individuais e as oito rodas em três composições de elenco e duas preferências de movimento, num total de 114 combinações. O renderer verificou 312 combinações distintas de pose, modelo e direção, além de 360 combinações de objeto, modelo e direção. Conservou a âncora e os píxeis de repouso, marcha, corrida, escrita e assento em comparação com a imagem anterior. Os ensaios autónomos e os ensaios direcionais de arte são complementares. A arte também foi verificada em marcha, em repouso, em pé e sentada. A correção da pega da chávena do Arco elimina um corte nas margens quando é transportada.

No Prédio antigo, passaram quatro combinações de elenco e movimento. O Chrome confirmou a espera sentada de mãos livres, o pedido de intervenção, a preparação e a bebida de café, o bloqueio durante o uso e a reutilização da máquina. A tecla e a seta tátil libertaram o banco. Na planta modular, interromper uma de duas ações de espelho libertou apenas o seu lavatório. Interromper a segunda deixou ambos livres.

Passaram o typecheck e o build, com 995 testes TypeScript na worktree e 1000 na composição da entrega. As duas expectativas de teletransporte no teste de movimento da base 44d444b falham também nessa base. Os cinco casos do teste atualizado em ed42da7 passam com a mesma versão de `motion.js` usada na imagem candidata. O Chrome confirmou o regresso a pé e a libertação das reservas através da interface.

A imagem `c9fd6bec897b6` foi publicada na porta 5847. A verificação confirmou os hashes dos 18 recursos publicados, o binário Rust, o volume, o ambiente e as duas bridges. Chrome abriu a página inicial e as duas plantas. A associação do workflow `johnnyzao/bitbuddies`, `ci.yml`, devolveu `ok` no live. O ensaio inicial de estados da CI usou dados isolados e a reexecução real posterior consta do fecho abaixo. A evidência local está em `.runtime/poses-robos-live/`.

## Origem da arte

Direção e desenho das novas poses por GPT-6.2 Astra, com autorização do utilizador. A instrução foi articular as peças dos seis modelos aprovados, manter silhueta, cores e apoios na grelha de 26 × 28 px e dar a cada ação um gesto próprio e objetos legíveis na mão. O assentamento e a elevação do braço foram estudados em `sit.png` e `spellcast.png` do catálogo local Universal LPC. Os píxeis das novas matrizes usam a paleta e os componentes do elenco. [Elenco aprovado](ELENCO-AGENTES.md) · [Matrizes e temporização](../../assets/agents/concept/sprites-escritorio/robots.js)

## Atividades sociais no Prédio antigo

Os lugares da copa usam os bancos existentes. A TV, o sofá, as arcades e a mesa de pingue-pongue reutilizam a coleção BitBuddies. Os dois lados da mesa de jogos e os lugares de conversa têm aproximações na mesma grelha que o servidor usa para validar os percursos. Visitas a edifícios de demonstração mantêm a geometria própria. [Coleção de mobiliário](../../assets/workspace/concept/catalogo/mobiliario/DESIGN.md)

| Ação | Local e direção | Pose e objeto |
| --- | --- | --- |
| Conversar | Dois lugares da copa E/O | `talk`, `sit` e `laugh`, mãos livres |
| Ver televisão | Sofá N, três lugares | `sit` e `cheer`, mãos livres. TV com programa |
| Jogar consola | Sofá N, jogadores e terceiro lugar de espectador | `game` com comando. TV com jogo e reações no fim |
| Jogar pingue-pongue | Dois lados E/O | `play` com raquete e bola visível |
| Jogar nas arcades | Duas máquinas N | `use`, mãos livres. Ecrãs com jogo |
| Jogar Pedra, Papel e Tesoura | Posições E/O na receção | `rps` com os três gestos, seguido da reação |

As seis ações começaram e terminaram no Chrome com elencos humano, robô e misto e com ambas as preferências de movimento. Os ciclos continuam ativos com movimento reduzido. Ao selecionar um agente para voltar ao trabalho no ensaio do motor, a reserva desse lugar terminou na aproximação. Se o grupo ficou abaixo do mínimo, os outros regressaram aos postos. O visitante pode usar um lugar livre, sair com teclado ou toque e experimentar os gestos de jogo por conta própria.

Para repetir, abrir `/mundo/?edificio=teu` com o Prédio antigo selecionado. Acionar cada um dos seis marcadores e usar uma seta durante a ação. Com quatro sessões de ensaio em repouso, deixar passar o primeiro passeio e observar a rotação de atividades. Mudar os agentes para `working` durante uma aproximação e durante uma atividade. O ensaio na porta 5696 confirmou 56 rotas com o Rust nos quatro estados das salas. Os códigos 422 confirmaram as obstruções do sofá, da mesa e das arcades. O relatório inclui a direção, o assento, a ocupação e a libertação. [Testes de movimento](../../../tools/test-world-motion.mjs)

O GitHub reexecutou o workflow real de `main` e terminou com sucesso na segunda tentativa. O diário do BitBuddies registou execução, nova tentativa e sucesso para a mesma execução. [Execução do GitHub Actions](https://github.com/johnnyzao/bitbuddies/actions/runs/46326663670)

A imagem `afbc960f3cb9` foi publicada na porta 5847. O servidor devolveu a mesma geometria da candidata e a verificação confirmou seis recursos novos, o binário e as ligações locais. Passaram 9 testes de movimento, 3 testes Rust de geometria, 1002 testes TypeScript, cargo check, typecheck e build. A evidência local está em `.runtime/predio-antigo-social-live/`.
