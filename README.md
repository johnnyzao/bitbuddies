<p align="center">
  <a href="https://johnnyzao.github.io/bitbuddies/#turno-do-dia">
    <picture>
      <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/turno-da-noite.gif" />
      <img src="docs/images/turno-da-noite.png" width="100%" alt="Ver a apresentação do BitBuddies. Os Bits 0 e 1 testam um circuito numa oficina em pixel art." />
    </picture>
  </a>
</p>

<h1 align="center">BitBuddies</h1>

<p align="center">
  <strong>Dois bits, um beat.</strong><br />
  Uma sala por projeto. Uma personagem por agente.<br />
  Trabalha com Codex, Claude Code e Antigravity num escritório em pixel art.
</p>

<p align="center">
  <a href="https://johnnyzao.github.io/bitbuddies/#turno-do-dia">▶ Ver apresentação</a> ·
  <a href="https://johnnyzao.github.io/bitbuddies/demo/?mock=1&amp;sessions=5&amp;seed=9&amp;via=site&amp;lang=pt">🎮 Experimentar no navegador</a> ·
  <a href="#arranque-local">🛠️ Instalar</a> ·
  <a href="ROADMAP.md">🗺️ Roadmap</a>
</p>

<p align="center">
  <sub>Em desenvolvimento · Instalação local · <a href="https://johnnyzao.github.io/bitbuddies/">Visita guiada no website</a></sub>
</p>

---

[Ensaio de lançamento e continuidade entre dispositivos](docs/LANCAMENTO.md)

### Escolhe o que queres ver

| Quero… | Onde ir |
| --- | --- |
| Ver quem está a trabalhar ou à espera de mim | [O escritório em ação](#em-ação) |
| Rever o que mudou num repositório antes de enviar | [Alterações do projeto](#alterações-do-projeto) |
| Falar com agentes, rever pedidos ou abrir uma página ao lado da conversa | [Centro de chats](#centro-de-chats) |
| Planear, rever entregas ou coordenar vários agentes | [Salas de trabalho](#salas-de-trabalho) |
| Copiar o resumo do dia ou passar contexto a outra sessão | [Caderno da Receção](#caderno-da-receção) · [Passar trabalho](#passar-trabalho) |
| Passear na rua partilhada | [BitBuddies Circuit](#bitbuddies-circuit) |

## Em ação

### O escritório, de relance

Cada sessão aparece como uma personagem na sala do projeto. Abre a ficha de um agente para veres o que está a fazer e acompanha os acontecimentos recentes na **Fita de bits**.

[![Vista geral do escritório em modo claro, com um atalho por motor na barra superior. No Circuito de bits, a Íris do Antigravity CLI está no projeto app-mobile.](docs/images/readme/escritorio.png)](docs/images/readme/escritorio.png)

As capturas desta visita usam o modo claro e dados de demonstração. Clica numa imagem para a ver em tamanho original.

<details>
<summary>🚦 Um agente à espera de ti</summary>

Quando a integração permite, responde na ficha do agente sem procurar o terminal onde apareceu o pedido.

[![Ficha de um agente com um pedido de aprovação simulado e um atalho por motor na barra superior.](docs/images/readme/sessao.png)](docs/images/readme/sessao.png)

</details>

<details>
<summary>📊 O meu dia e o escritório no telemóvel</summary>

Em **O meu dia**, vê quando houve agentes à tua espera e consulta a atividade por projeto ou por hora. O painel distingue o tempo em que pelo menos um agente esteve à espera da soma das esperas de todos.

[![Painel O meu dia com tempo de espera, atividade por estado e distribuição por hora.](docs/images/readme/diario.png)](docs/images/readme/diario.png)

Num ecrã pequeno, abre o **Circuito de bits** para escolher um projeto ou um agente. A partir de outro dispositivo, consulta a [configuração de acesso remoto por HTTPS](docs/RUST-PORT.md#integrações-opcionais).

<p><a href="docs/images/readme/movel.png"><img src="docs/images/readme/movel.png" width="372" alt="Escritório num ecrã estreito, com mapa, projetos e agentes adaptados ao telemóvel." /></a></p>

</details>

### Alterações do projeto

Na placa de uma sala com repositório Git próprio, clica no distintivo das **folhas sobrepostas** para abrir as alterações sem sair do escritório. O número conta ficheiros diferentes, mesmo que o mesmo ficheiro tenha alterações preparadas e por preparar. O painel lê o Git na máquina do projeto, incluindo edições feitas fora do BitBuddies, e funciona com o agente inativo. Filtra o índice lateral por nome ou caminho e mantém o ficheiro selecionado ao alternar entre as duas versões, quando há alterações em ambas.

**Por preparar** compara os ficheiros de trabalho com o índice Git. **No próximo commit** compara o índice com o último commit. **Por enviar** lista os commits à frente da referência remota local, sem fazer fetch. O painel não prepara, grava nem envia alterações.

## Centro de chats

Abre uma conversa existente ou começa um **Novo chat** por projeto e motor. O Centro de chats reúne os pedidos de aprovação, o histórico e o painel **Sessão**, onde aparecem dados como o contexto, os conectores e as alterações confirmadas, quando o motor os fornece.

[![Centro de chats em simulação, com projetos à esquerda, um diálogo com Claude Code e o painel Sessão à direita.](docs/images/readme/centro-de-chats.webp)](docs/images/readme/centro-de-chats.webp)

Quando um agente disponibiliza uma **Pré-visualização web**, abre a página ao lado da conversa pelo cartão ou usa **Abrir URL de pré-visualização** para colar um endereço já registado nessa conversa. Se o Vite comunicar um erro de compilação, o painel mostra o diagnóstico sem esconder a página. Usa **Pedir alterações** para apontar o que queres mudar, **Ajustar** para experimentar mudanças reversíveis e **Comparar revisões** para comparar duas capturas escolhidas por ti. Podes guardar as capturas manualmente neste navegador e voltar a escolhê-las ao reabrir a mesma pré-visualização na mesma conversa. A experiência não edita o código nem envia capturas automaticamente.

[Ver uma conversa em vídeo no website](https://johnnyzao.github.io/bitbuddies/#sec-central)

## Salas de trabalho

Do plano à entrega, três salas para preparar tarefas, rever resultados e coordenar agentes. [Ver as salas em ação no website](https://johnnyzao.github.io/bitbuddies/#sec-p4-rooms)

### 🗂️ Sala de Planeamento

Clica no quadro, cria notas de várias cores e organiza-as por secções. Podes arrastá-las pela pega. A secção **Geral** está sempre disponível e as notas guardam-se no navegador.

[![Quadro da Sala de Planeamento com cinco notas adesivas de várias cores e duas secções.](docs/images/readme/planeamento-quadro.png)](docs/images/readme/planeamento-quadro.png)

O computador em cima da mesa abre o **Centro de chats**, tal como o atalho no menu do perfil. [Ver a sala no mapa](docs/images/readme/planeamento.png) · [Ver a abertura do quadro](https://johnnyzao.github.io/bitbuddies/#p4-room-planning)

### 📺 Sala de Revisão

Liga a TV da sala para abrir uma entrega. Podes experimentar uma página HTML dentro do ecrã ou num separador novo, comparar capturas e marcar a entrega como revista.

[![Duas versões de uma imagem sobrepostas na TV da Sala de Revisão, separadas por um divisor ajustável.](website/assets/shots/revisao.webp)](website/assets/shots/revisao.webp)

As imagens podem ser comparadas lado a lado. Com as mesmas dimensões, também podes sobrepô-las ou destacar apenas os píxeis que mudaram. [Ver os píxeis alterados](docs/images/readme/revisao-ecra.png) · [Ver a TV a abrir](https://johnnyzao.github.io/bitbuddies/#p4-room-review)

### 🛰️ Sala de Inteligência

Clica no cubo de vidro sobre a mesa para abrir a **Central de Inteligência**. Escolhe os participantes e um coordenador, envia um pedido e acompanha respostas, entregas e aprovações no mesmo sítio.

[![Central de Inteligência em Revisão cruzada, com participantes selecionados, uma aprovação pendente e o coordenador escolhido.](docs/images/readme/inteligencia.png)](docs/images/readme/inteligencia.png)

| Modo | Como é usado |
| --- | --- |
| **Dividir tarefas** | Cada agente trata da parte do seu projeto. O coordenador alinha as dependências. |
| **Conselho** | Cada agente dá a sua perspetiva. O coordenador resume os compromissos e as decisões em aberto. |
| **Revisão cruzada** | Cada agente revê o trabalho a partir do seu projeto. O coordenador reúne os achados e o que ficou por verificar. |

Cada agente mantém a sua própria sessão. O BitBuddies distribui o pedido e, quando pedes uma síntese, envia ao coordenador as respostas recolhidas. Não há conversa direta automática entre agentes.

[Ver o cubo na sala](docs/images/readme/inteligencia-cubo.png) · [Ir ao destaque no website](https://johnnyzao.github.io/bitbuddies/#p4-room-intelligence)

### Passar trabalho

Quando uma sessão de **Codex**, **Claude Code** ou **Antigravity** atinge o limite de tokens, aparece o sinal azul **Estou cansado…** por cima do agente. Revê o contexto e escolhe **Continuar nesta sessão**, **Dispensar** se o trabalho já terminou, ou **Passar trabalho** a uma sessão nova do mesmo motor e projeto. O limite começa nos **5 milhões de tokens acumulados** e pode ser alterado nas Definições.

[![Painel Passar trabalho com o contexto preparado para uma nova sessão.](docs/images/readme/passar-trabalho.png)](docs/images/readme/passar-trabalho.png)

[Ver o sinal no escritório](docs/images/readme/passar-trabalho-sinal.png) · [Ver no website](https://johnnyzao.github.io/bitbuddies/#work-transfer)

### Caderno da Receção

Carrega no caderno sobre o balcão. Um bilhete leva as notas para o centro sem mudar a escala do escritório. Nas conversas enviadas pelo BitBuddies, o próprio agente pode deixar um resultado concreto na mesma resposta, mesmo sem fechar a sessão. O caderno não faz outro pedido de IA e não recolhe respostas escritas diretamente no terminal.

O painel **Pronto a copiar** mostra os pontos por área. Escolhe o dia e carrega em **Rever** junto a um ponto para o editar, excluir ou passar para amanhã. **Copiar resumo do dia** junta os pontos por área num parágrafo em português, pronto a colar. O `!` só aparece quando há uma decisão à tua espera. No caderno, **Precisa de uma resposta** abre diretamente o pedido ou a ficha da sessão.

[![Caderno da Receção aberto no interior Pronto a copiar, com notas de exemplo e a ação Rever junto ao resultado.](website/assets/shots/caderno-rececao.webp)](website/assets/shots/caderno-rececao.webp)

[Ver no website](https://johnnyzao.github.io/bitbuddies/#sec-reception)

## Vida no escritório

<table>
  <tr>
    <td width="44%"><a href="docs/images/readme/convivio.png"><img src="docs/images/readme/convivio.png" alt="Sala Comum com dois agentes sentados no sofá a jogar consola, a mesa de pingue-pongue e o Rybo, um cão branco e castanho, a passear no corredor." /></a></td>
    <td>
      <b>Pausas a sério.</b> Os agentes livres vão à copa, sentam-se no sofá, jogam consola, arcade, pingue-pongue e pedra-papel-tesoura, e apostam <b>tostões</b> ganhos com trabalho. Cada um tem a sua personalidade e as suas falas.<br /><br />
      <b>A Maya e o Rybo</b> são os cães do escritório. Passeiam por todas as salas, sentam-se e deitam-se em pontos livres. Quando encontram um agente em pausa, podem receber comida, pedir festas ou ladrar.
    </td>
  </tr>
</table>

<details>
<summary>👔 Vestuário e Camarim: a tua personagem ao espelho</summary>

<p><a href="docs/images/readme/vestuario.png"><img src="docs/images/readme/vestuario.png" width="100%" alt="Vestuário com a personagem ao espelho num camarim, separadores Rosto, Cabeça, Parte de cima e Parte de baixo, uma grelha de penteados e acessórios e os botões de pose." /></a></p>

Clica nas zonas do corpo ao espelho para mudar rosto, cabelo, roupa e acessórios. Experimenta as poses, vê a personagem à escala real do mapa e guarda até **8 conjuntos**. Com sessão no Circuit, os conjuntos ficam na conta e o visual aparece logo no escritório e na rua partilhada.

</details>

**Dia, noite e estações.** O céu e a iluminação acompanham a hora local, ou ficam fixos em Dia ou Noite. Em outubro e de 1 de novembro a 26 de dezembro, o escritório veste a decoração da época. Em **Definições**, escolhe **Nenhum** para manter o escritório de todos os dias.

**Sons.** Os sete sons em chiptune suave (teclas, elevador, raquete, mesa, arcade, pedido de atenção e conclusão) estão desligados por defeito. Liga-os e ajusta cada categoria em **Definições → Sons**.

## Usar o escritório

| Onde olhar | O que encontras |
| --- | --- |
| **Circuito de bits** | Os agentes agrupados por projeto e o estado de cada sessão. Se tiveres um Dot ligado, fica afixado no topo com os agentes que chamou e os respetivos subagentes. |
| **Fita de bits** | Os acontecimentos à medida que chegam, sem sair do mapa. |
| **Boletim** | Os pedidos que precisam da tua atenção, com acesso direto ao agente no mapa. Usa **Próximo pedido** (<kbd>P</kbd> ou <kbd>Alt</kbd>+<kbd>J</kbd>) para passar ao seguinte. |
| **Painel do agente** | A tarefa, a ação atual, **O que falta**, os comandos em curso e a conversa da sessão selecionada. |
| **Centro de chats** | Abre pelo menu do perfil ou pelo computador da Sala de Planeamento. As conversas abrem num separador próprio ligado ao escritório. Podes começar um chat, consultar o histórico, responder a pedidos de permissão e ver os detalhes da sessão e das subscrições. O painel **Sessão** lista os ficheiros da pasta de trabalho cuja alteração foi confirmada pelo Codex, pelo Claude Code ou pelo Antigravity em ACP. |
| **Caderno da Receção** | As notas de trabalho que podes rever e copiar como resumo do dia. |
| **Diário de bordo** | O histórico registado pelo servidor e o replay das sessões disponíveis. |
| **O meu dia** | Tempos de espera, atividade e consumo, quando há dados. |
| **Reproduzir o dia** | O dia gravado em timelapse, no próprio mapa. |

Em **Definições → Centro de chats**, podes ligar **Mostrar sugestões de resposta**. O piloto considera algumas respostas finais do Codex em português ou inglês e não envia a conversa a outro serviço. Quando aparece uma frase no campo vazio, carrega em Tab para a passar a rascunho. Clicar na frase só foca o campo. Podes começar a escrever para a ignorar e só o envio normal publica uma mensagem.

Usa <kbd>/</kbd> para procurar um agente ou projeto, <kbd>O</kbd> para voltar à vista geral, <kbd>M</kbd> para abrir **O meu dia**, <kbd>L</kbd> para reproduzir o dia e <kbd>?</kbd> para consultar os atalhos.

### Iniciar uma sessão

1. Abre o **Centro de chats**, carrega em **Novo chat** e escolhe a pasta onde queres trabalhar.
2. Escolhe o motor (**Codex**, **Claude Code** ou **Antigravity**) e envia o primeiro pedido. O BitBuddies inicia a sessão nessa pasta e abre a conversa.
3. Alterna entre os separadores para acompanhar conversas independentes. O histórico permite consultar sessões anteriores, e o replay percorre a atividade gravada pelo servidor.

O seletor **Modelo e esforço**, junto à escrita, usa as opções anunciadas pelo motor. Quando o modelo dispõe de níveis de esforço, podes escolhê-los na régua animada. Sem uma escolha explícita, mantém-se a predefinição do motor ou da sessão.

Numa conversa do **Centro de Chats** que aceite mensagens, escreve `$` no **Codex** ou `/` no início da mensagem no **Claude Code** e no **Antigravity**. O seletor mostra as skills que essa conversa pode usar. Percorre a lista com as setas, escolhe com Enter ou Tab, acrescenta os argumentos e envia. No Claude Code, usa o plugin `bitbuddies-messages` 1.0.4 ou mais recente para incluir sessões em segundo plano sem terminal aberto. No Antigravity, a sessão precisa de ter sido iniciada pelo BitBuddies.

Para abrir e rever páginas sem sair da conversa, vê o [Centro de chats](#centro-de-chats).

## Regras do escritório

### Projetos, salas e sessões

- **A sala agrupa o trabalho por projeto.** Duas sessões abertas no mesmo projeto aparecem na mesma sala, mas cada uma conserva a sua conversa e o seu estado. Os subagentes identificados na sessão aparecem associados ao agente que os chamou.
- **A sala nem sempre é a pasta de arranque.** Se abrires o Codex na raiz `Projects` e as alterações a ficheiros apontarem para um só projeto, o BitBuddies pode mostrar a sessão nessa sala. Se as alterações abrangerem vários projetos, a sessão fica na sala da raiz e indica os projetos detetados. A pasta de trabalho do Codex não muda.
- **Escolher um projeto não inicia nenhum motor.** No Centro de chats, o motor escolhido só arranca quando envias o primeiro pedido. O Codex, o Claude Code e o Antigravity correm em segundo plano na pasta do projeto. Em Docker, a ponte local inicia-os no computador onde estão as tuas pastas.

### Estados e pedidos de intervenção

| Se vires… | O que significa |
| --- | --- |
| **A trabalhar** | A sessão está a executar uma tarefa. A ficha mostra a atividade atual quando a integração a consegue identificar. |
| **Precisa de uma resposta** | A sessão aguarda uma permissão, uma resposta ou uma escolha. Procura o pedido no Boletim ou na ficha do agente. |
| **À espera do comando** | A sessão aguarda o resultado de um comando em execução. É uma espera pelo processo, não um pedido de aprovação. Um comando em segundo plano também pode aparecer na ficha enquanto o agente continua a trabalhar. |
| **Inativo** | A sessão está livre e pode receber a próxima instrução. |
| **Concluído ou a sair** | Terminar uma tarefa e sair do escritório são estados diferentes. Uma tarefa concluída não significa, por si só, que a sessão fechou. |

Quando a integração permite responder no escritório, só podes decidir enquanto o pedido estiver em aberto. Se já respondeste no terminal, se o prazo do cartão terminou ou se a sessão fechou, o BitBuddies não aceita uma nova decisão. Quando disponível, **Responder no terminal** encaminha-te para a sessão original.

### Histórico, replay e números do dia

- **A Fita de bits é para acompanhar o momento.** O Diário de bordo guarda até **500 eventos** no servidor. O replay percorre os eventos ainda disponíveis para a sessão escolhida e respeita a visibilidade dos projetos. Não é uma gravação do ecrã nem substitui o histórico da conversa.
- **O tempo de espera pode ser contado de duas formas.** Se dois agentes passarem os mesmos dez minutos à tua espera, o relógio do escritório conta **10 min** com alguém à espera, enquanto a soma das esperas dos agentes é **20 min**. A espera pelo resultado de um comando é contabilizada à parte.
- **Tokens, custo e quota não são a mesma coisa.** O Codex pode mostrar tokens sem apresentar custo. O custo só aparece quando há um valor registado. Uma quota em falta não equivale a 0% e um dia do passado não mostra a quota atual como se fosse uma leitura desse dia.

[Detalhes sobre a associação de projetos e o replay](docs/RUST-PORT.md#integrações-opcionais)

## Demonstração

[Abrir o simulador no navegador](https://johnnyzao.github.io/bitbuddies/demo/?mock=1), sem instalar nem criar conta. Se preferires correr a demonstração localmente, segue os passos abaixo.

Na raiz do repositório, usa **Node.js 22.12 ou posterior** e npm.

```sh
npm ci
npm run dev
```

Abre [http://127.0.0.1:5173/?mock=1](http://127.0.0.1:5173/?mock=1). Podes selecionar salas, seguir agentes e ver os eventos chegarem à Fita de bits. O simulador corre no navegador, sem servidor Rust ou contas. Se o Vite escolher outra porta, acrescenta `?mock=1` ao endereço que indicar.

Para experimentar uma decisão, escolhe **Abrir pedido simulado** no Boletim. Confirma o projeto e a ação. Recusa com um motivo e procura o recibo na ficha do agente. Podes repetir com **Aprovação** ou **Pergunta**. Usa **P** ou **Alt+J** para percorrer cartões disponíveis. Sem cartões, o atalho leva-te a uma sessão à espera de resposta. Um comando a correr no terminal tem o seu próprio contador.

Se já tens o BitBuddies a correr, podes abrir o mesmo simulador com **Ver demonstração** no ecrã do escritório vazio. **Voltar ao escritório** regressa à origem sem misturar as sessões fictícias com as tuas.

## Arranque local

Para usar as sessões da tua máquina, instala também a toolchain estável de **Rust e Cargo**. Executa estes comandos na raiz do repositório.

```sh
npm ci
npm run build:client
cargo run --locked
```

Abre o endereço indicado pelo servidor, por omissão [http://127.0.0.1:4747/](http://127.0.0.1:4747/). O servidor serve o cliente compilado e acompanha os perfis locais do Codex e do Claude Code.

- **Pastas.** A Central usa `Projects` na pasta pessoal, quando disponível. Define `BITBUDDIES_PROJECTS_DIR` para escolher outra pasta.
- **Conversas.** Para iniciar sessões na Central, disponibiliza `codex`, `claude` ou `agy` no `PATH`, ou configura `BITBUDDIES_CODEX_BIN`, `BITBUDDIES_CLAUDE_BIN` e `BITBUDDIES_ANTIGRAVITY_BIN`.
- **Integrações.** O [guia do servidor Rust](docs/RUST-PORT.md) reúne os passos para Docker, perfis adicionais, hooks e terminais.

### Com Docker

Com Node.js, Rust e o Docker em execução, usa `npm run docker:up` na raiz do repositório para preparar as montagens dos perfis e iniciar o contentor. Abre o endereço indicado pelo comando. [Portas, volumes e ponte local](docs/RUST-PORT.md#integrações-opcionais)

### Confirmar a primeira sessão

1. Com o escritório ligado, escolhe **Novo chat**, uma pasta de projeto e um motor instalado e autenticado. Envia um pedido simples, por exemplo «Diz-me o nome deste projeto sem alterar ficheiros». O motor pode comunicar com o respetivo fornecedor.
2. Confirma que a sessão aparece na sala do projeto e que a resposta chega ao chat. Se só conseguires observar, verifica o perfil do motor, as permissões e, em Docker, a ponte com o computador.
3. Para receber cartões, verifica a integração do motor. Sem um pedido compatível, a possibilidade de responder fica por verificar. Um recibo de decisão confirma a receção pelo escritório. O BitBuddies só indica que o turno do Codex terminou quando identifica a conclusão desse mesmo turno após a decisão. Confere o resultado no chat antes de repetir uma ação.

### Ligar o teu Dot sem catálogo

O BitBuddies já inclui o conector do Dot e a configuração do túnel no Docker Compose. O túnel só arranca quando pedes a ligação. Cada pessoa adiciona o conector na sua própria conta ChatGPT, que precisa de ter um Dot e de permitir servidores MCP personalizados.

1. Com o escritório em Docker a funcionar, corre `npm run dot:link -- --dot "Nome do teu Dot"` na raiz do repositório. O comando inicia o túnel e mostra o URL HTTPS do teu conector.
2. No ChatGPT, abre **Plugins → + → Add custom MCP server**, cola o URL completo e escolhe **Create as a plugin**. Ativa esse plugin para o teu Dot. O URL contém a credencial da ligação. Não o partilhes. [Guia do ChatGPT](https://developers.openai.com/plugins/deploy/connect-chatgpt#add-the-mcp-server)
3. Na conversa com o teu Dot, pede «Usa o plugin BitBuddies para abrir uma sessão Codex no projeto X e diz-me o que faz o README, sem alterar ficheiros.» Confirma que o agente aparece no projeto certo no escritório e que o Dot te devolve a resposta.

Não precisas de alojar um servidor HTTPS nem de abrir portas. Se o túnel temporário reiniciar e o URL mudar, volta a correr o comando e atualiza o conector no ChatGPT. Para desligar e revogar a ligação, usa `npm run dot:link -- --revoke`. [Ensaio com o Salazar e funcionamento do conector](docs/DOTS.md#dot--escritório-na-live)

Este é o percurso manual disponível hoje. A ligação guiada por código, sem terminal, depende de um serviço central que ainda não está disponível para novas instalações. [Guia de ligação guiada](docs/DOT-ONBOARDING.md)

## Integrações

| Agente | O que podes fazer | Como ligar |
| --- | --- | --- |
| **Codex** | Acompanhar sessões existentes e iniciar conversas no Centro de chats. | A leitura dos registos não precisa de hooks. Para pedidos de permissão no escritório, configura os hooks com `npm run codex:install`. |
| **Claude Code** | Acompanhar sessões e, com a integração instalada, responder a pedidos e consultar as quotas disponíveis. | [Instalação e configuração dos plugins](docs/CLAUDE-CODE-PLUGINS.md). |
| **Antigravity CLI** | Acompanhar sessões interativas e quotas, e iniciar conversas em segundo plano no Centro de chats (`agy acp`), com transcrição no terminal e pedidos no Boletim. | [Configuração da barra de estado e do motor ACP](docs/RUST-PORT.md#antigravity-cli). |

## BitBuddies Circuit

[Explorar a rua no diorama do website](https://johnnyzao.github.io/bitbuddies/#sec-circuit)

[![Rua do Circuit em pixel art, com avatares, fachadas de escritórios ocupados e um minimapa.](docs/images/readme/circuit.png)](docs/images/readme/circuit.png)

O Circuit é a rua partilhada do BitBuddies. Usa uma conta separada para teres uma morada, veres outros jogadores e visitares escritórios que aceitam visitas. A captura mostra a rua com personagens e moradas de exemplo.

- **A morada pertence à conta.** Manténs a mesma morada ao mudar de computador com a mesma conta. Abrir a rua a partir do escritório, com sessão ativa, não altera a partilha do teu escritório.
- **A tua porta e a porta de uma visita abrem vistas diferentes.** Na tua porta, regressas ao escritório local com as permissões e os dados da tua instância. Numa porta aberta a visitantes, entras numa vista só de leitura.
- **Estar offline não apaga a morada nem as salas partilhadas.** Numa visita autorizada, podem continuar visíveis as salas e os nomes dos projetos da última lista publicada. Os nomes e estados dos agentes deixam de aparecer pouco depois de o escritório perder a ligação ao serviço. Conversas, código, terminais e credenciais não são partilhados.

[Guia do Circuit e ensaio local](circuit/README.md)

## Dúvidas frequentes

**Preciso de conta para usar o escritório?** Não precisas de uma conta BitBuddies para abrir o escritório local. A demonstração também dispensa instalações do Codex ou do Claude Code. O Circuit tem conta e serviço próprios.

**Os meus agentes não aparecem. O que vejo primeiro?** Confirma que não estás em `?mock=1`, abre uma sessão no agente e verifica se o servidor consegue ler o perfil que essa sessão usa. Se a atividade aparece mas os pedidos de autorização não chegam, confirma a configuração dos hooks e a porta do servidor. No Codex, `npm run codex:status` ajuda a identificar o destino dos hooks. [Configuração e diagnóstico](docs/RUST-PORT.md#arranque)

**Posso abrir o BitBuddies noutro dispositivo?** O endereço predefinido só funciona na máquina onde corre o servidor. Para outro dispositivo, configura o acesso HTTPS autenticado e escolhe as permissões a disponibilizar. [Acesso remoto](docs/RUST-PORT.md#integrações-opcionais)

## Identidade

O **0 gelo** e o **1 INKEDJAPAN++** são as duas personagens da marca. Tocam os punhos, trocam de posição e voltam ao `01`. A Pixelify Sans dá forma à assinatura e a Jersey 15 é a fonte secundária. No escritório, o gelo marca as ações tanto em Dia como em Noite.

[Ver a assinatura oficial](identity/assets/brand/bitbuddies/share.png) · [Ver a animação `01 → 10 → 01`](identity/assets/brand/bitbuddies/animated.png) · [Explorar a galeria de identidade](identity/README.md)

A capa «Turno da noite» mostra a dupla de bits a testar um circuito. [Ficha da ilustração](docs/images/turno-da-noite.md)

<details>
<summary>Servir a galeria de identidade</summary>

Executa `npm run build:gallery`. O resultado fica em `dist/gallery/`. Serve a pasta `identity/` desse resultado em `/identity/` no mesmo domínio do escritório. Em Docker, a variante `docker build --target with-gallery -t bitbuddies:with-gallery .` serve os dois na mesma instância. A galeria conserva os avisos dos recursos de terceiros que inclui. [Proveniência da galeria](docs/proveniencia-galeria.md)

</details>

## Como funciona

```mermaid
flowchart TD
    agents["Codex · Claude Code · Antigravity"] -->|"Sessões locais"| server["Servidor Rust"]
    server -->|"Estados e atividade"| office["Escritório BitBuddies"]
    office -->|"Pedidos da Central"| server
    classDef source fill:#25333d,stroke:#687eaa,color:#f2fbff
    classDef backend fill:#4b6071,stroke:#a8b8ce,color:#f2fbff
    classDef browser fill:#a9e9e9,stroke:#57929c,color:#151c1f
    class agents source
    class server backend
    class office browser
```

O servidor agrupa a atividade por projeto e envia atualizações ao navegador. No Centro de chats, o primeiro pedido segue para o servidor, que inicia o motor escolhido (Codex, Claude Code ou Antigravity) na pasta selecionada. A Central de Inteligência mantém o envio para várias sessões abertas.

| Onde | O que encontras |
| --- | --- |
| [`bitbuddies-frontend/`](bitbuddies-frontend/) | TypeScript e Vite, mapa em Canvas, salas comuns, Centro de chats e Central de Inteligência |
| [`bitbuddies-backend/`](bitbuddies-backend/) | Rust e Axum, sessões, histórico e integrações locais |
| [`shared/`](shared/) | Contratos, traduções e simulador |
| [`identity/`](identity/README.md) | Marca, paleta, mobiliário e elenco |

Para desenvolver, mantém o servidor Rust numa consola e executa `npm run dev` noutra. O Vite encaminha `/api` para o backend. Usa `npm run typecheck` e `npm test` para verificar o cliente e o código partilhado, e `cargo test --locked` para testar o servidor.

O [arquivo de fontes](docs/SOURCE-ARCHIVE.md) descreve o que está incluído no pacote.

## Créditos

**Inspiração.** O [Habblaud](https://github.com/marmottajr/habblaud) foi uma inspiração para o BitBuddies.

**Licença.** O código do BitBuddies é distribuído sob a [licença MIT](LICENSE). O [relatório de proveniência](docs/PROVENIENCIA.md) descreve os avisos por componente.

**Criação e manutenção.** Um projeto de [johnnyzao](https://github.com/johnnyzao).

**Arte e animação.** Obrigado aos artistas do [Universal LPC](https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator), cujos ciclos de animação serviram de referência para os movimentos do elenco.
