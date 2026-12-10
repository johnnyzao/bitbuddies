<p align="center">
  <a href="docs/images/turno-da-noite.png">
    <picture>
      <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/turno-da-noite.gif" />
      <img src="docs/images/turno-da-noite.png" width="100%" alt="O 0 gelo e o 1 escuro testam um circuito numa oficina em pixel art. Pela janela vêem-se telhados e uma lua crescente." />
    </picture>
  </a>
</p>

<h1 align="center">BitBuddies</h1>

<p align="center">
  <strong>Dois bits, um beat.</strong><br />
  Uma sala por projeto. Uma personagem por agente.<br />
  Acompanha as tuas sessões de Codex, Claude Code e Antigravity num escritório em pixel art.
</p>

<p align="center">
  <sub>Em desenvolvimento · Instalação local · <a href="ROADMAP.md">Roadmap</a></sub>
</p>

<p align="center">
  <a href="#em-ação">Ver em ação</a> ·
  <a href="#salas-de-trabalho">Salas de trabalho</a> ·
  <a href="#vida-no-escritório">Vida no escritório</a> ·
  <a href="#demonstração">Experimentar</a> ·
  <a href="#arranque-local">Ligar as tuas sessões</a> ·
  <a href="#regras-do-escritório">Regras do escritório</a> ·
  <a href="#integrações">Integrações</a> ·
  <a href="#bitbuddies-circuit">Circuit</a> ·
  <a href="#dúvidas-frequentes">Dúvidas frequentes</a>
</p>

---

## Em ação

### O escritório, de relance

[![Mapa do escritório em pixel art, com uma sala por projeto, a lista de agentes à esquerda e a Fita de bits em baixo.](docs/images/readme/escritorio.png)](docs/images/readme/escritorio.png)

Vê o trabalho de vários projetos no mesmo mapa. As personagens mostram o estado das sessões e a Fita de bits reúne os acontecimentos mais recentes.

### Um agente à espera de ti

[![Escritório no modo Noite com a ficha de um agente e os controlos de um pedido de aprovação simulado.](docs/images/readme/sessao.png)](docs/images/readme/sessao.png)

Abre a ficha do agente para ver o que está a fazer e o que precisa de ti. Com a integração configurada, podes responder ao pedido sem ir à procura do terminal onde apareceu.

### O dia em números

[![Painel O meu dia com o tempo de espera, um gráfico de atividade por estado e uma distribuição por hora.](docs/images/readme/diario.png)](docs/images/readme/diario.png)

Em **O meu dia**, vê quando houve agentes à tua espera e consulta a atividade por projeto ou por hora. O painel distingue o tempo em que pelo menos um agente esteve à espera da soma das esperas de todos.

<details>
<summary>Ver o escritório no telemóvel</summary>

<p><a href="docs/images/readme/movel.png"><img src="docs/images/readme/movel.png" width="372" alt="Escritório num ecrã estreito, com o mapa e a lista de projetos e agentes adaptados ao telemóvel." /></a></p>

Num ecrã pequeno, abre o **Circuito de bits** para escolher um projeto ou um agente. Para aceder a partir de outro dispositivo, consulta a [configuração de acesso remoto por HTTPS](docs/RUST-PORT.md#integrações-opcionais).

</details>

As capturas do escritório foram feitas no modo de demonstração, com projetos, agentes e contas fictícias. Clica numa imagem para a abrir no tamanho original.

## Salas de trabalho

O escritório não serve só para ver quem está ocupado. Além da receção, da copa e das salas de cada projeto, tem três salas comuns para o trabalho que acontece entre sessões: **planear**, **rever** e **coordenar** vários agentes ao mesmo tempo.

| Sala | Para que serve |
| --- | --- |
| 🗂️ **Planeamento** | Notas adesivas por secção e acesso à Central de Projetos. Os agentes livres reúnem-se à mesa. |
| 📺 **Revisão** | Comparar capturas antes e depois, abrir prévias HTML e marcar entregas como revistas. |
| 🛰️ **Inteligência** | Enviar o mesmo pedido a vários agentes e pedir uma síntese a um coordenador. |

### 🗂️ Sala de Planeamento

<table>
  <tr>
    <td width="44%"><a href="docs/images/readme/planeamento.png"><img src="docs/images/readme/planeamento.png" alt="Sala de Planeamento em pixel art: quatro agentes reunidos à volta da mesa de carvalho, com o quadro de notas na parede." /></a></td>
    <td width="56%"><a href="docs/images/readme/planeamento-quadro.png"><img src="docs/images/readme/planeamento-quadro.png" alt="Quadro da Sala de Planeamento aberto, com cinco notas adesivas coloridas na secção Geral e uma secção loja-virtual." /></a></td>
  </tr>
  <tr>
    <td><b>Reuniões à mesa.</b> Quando há agentes disponíveis, fazem mini-reuniões à mesa ou trocam ideias de pé junto ao quadro. As conversas aparecem em balões no escritório.</td>
    <td><b>O quadro de notas.</b> Clica no quadro e a câmara aproxima-se até abrir a superfície de notas. Cria notas em quatro cores, arrasta-as pela pega e organiza-as em secções. A secção <b>Geral</b> está sempre lá. As notas ficam guardadas no navegador.</td>
  </tr>
</table>

O livro em cima da mesa abre a **Central de Projetos** com a mesma aproximação. Ao fechar, a câmara volta à vista anterior.

### 📺 Sala de Revisão

<table>
  <tr>
    <td width="44%"><a href="docs/images/readme/revisao.png"><img src="docs/images/readme/revisao.png" alt="Sala de Revisão: dois agentes sentados num banco diante da televisão na parede, com um balão que diz «Olha, estão a dançar.»" /></a></td>
    <td width="56%"><a href="docs/images/readme/revisao-ecra.png"><img src="docs/images/readme/revisao-ecra.png" alt="Ecrã da Sala de Revisão no modo Píxeis alterados: as zonas que mudaram entre duas capturas aparecem destacadas a amarelo, com a indicação «336 de 17 112 píxeis alterados»." /></a></td>
  </tr>
  <tr>
    <td><b>Uma televisão para as entregas.</b> Uma luz âmbar junto à entrada avisa quando há entregas visuais por rever. Um agente pode apresentar a entrega no ecrã enquanto outro assiste do banco ou se aproxima para ver um detalhe. Nos tempos livres, a televisão também serve para conversar sobre o que está a dar.</td>
    <td><b>Antes e depois, ao píxel.</b> Clica na televisão para abrir o ecrã. Escolhe a entrega e o anexo e compara as imagens <b>lado a lado</b>, em <b>sobreposição</b> ou só com os <b>píxeis alterados</b>. As prévias HTML abrem dentro do ecrã, com os estilos e os controlos interativos, ou num separador novo. No fim, <b>Marcar como revista</b>.</td>
  </tr>
</table>

A sobreposição e os píxeis alterados precisam de imagens com o mesmo tamanho. Se os tamanhos forem diferentes, as imagens continuam disponíveis lado a lado.

### 🛰️ Sala de Inteligência

[![Cubo de vidro pixel art com um cérebro de bits em cima da mesa da Sala de Inteligência.](docs/images/readme/inteligencia-cubo.png)](docs/images/readme/inteligencia-cubo.png)

[![Central de Inteligência em modo Revisão cruzada, com participantes selecionados, um pedido preparado, a escolha do coordenador e um cartão de aprovação na coluna direita.](docs/images/readme/inteligencia.png)](docs/images/readme/inteligencia.png)

Para abrir a **Central de Inteligência** na sala, clica no cubo de vidro com o cérebro de bits em cima da mesa. O cérebro sobe dentro do cubo enquanto a câmara se aproxima. A Central abre a partir do cubo e volta a recolher para ele ao fechar. A Central continua acessível pela barra do escritório e pelo botão **Enviar a todos** na Central de Projetos. Em ecrãs largos, ocupa **1440 × 810 px**, tal como a TV da Sala de Revisão.

Escolhe os participantes, define um coordenador e envia o mesmo pedido a todas as sessões selecionadas num destes modos.

| Modo | O que cada agente faz |
| --- | --- |
| **Dividir tarefas** | Fica com a parte do seu projeto. O coordenador alinha dependências e sintetiza. |
| **Conselho** | Partilha uma posição a partir do seu projeto. O coordenador consolida compromissos e decisões em aberto. |
| **Revisão cruzada** | Revê o trabalho a partir do seu projeto. O coordenador reúne achados e o que ficou por verificar. |

As respostas, as entregas e os pedidos de aprovação que chegam são reais e aparecem na central. Quando quiseres, **Pedir síntese ao coordenador** envia-lhe as respostas recolhidas. Cada agente continua na sua sessão e no seu projeto. Nesta versão, os agentes ainda não conversam diretamente uns com os outros: as mensagens passam sempre pelo BitBuddies.

### 🧾 Passagem de Turno e Boletim

<table>
  <tr>
    <td width="52%"><a href="docs/images/readme/passagem-turno.png"><img src="docs/images/readme/passagem-turno.png" alt="Janela Passagem de Turno com um pedido de permissão por responder e o resumo da atividade agrupado por projeto." /></a></td>
    <td>
      <b>Voltaste ao computador?</b> A receção abre a <b>Passagem de Turno</b>: o que precisa de uma resposta, a atividade de cada projeto desde a última consulta e as entregas, com atalhos para cada sessão. Não precisas de dizer quando sais ou voltas.<br /><br />
      O <b>Boletim</b> junta os pedidos que esperam por ti. <b>Próximo pedido</b> (<kbd>P</kbd> ou <kbd>Alt</kbd>+<kbd>J</kbd>) salta para o seguinte, e o <b>Mini-Boletim</b> mostra a mesma fila num canto do escritório. Nos navegadores que o suportam, podes destacá-lo para uma janela própria.
    </td>
  </tr>
</table>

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
| **Circuito de bits** | Os agentes agrupados por projeto e o estado de cada sessão. |
| **Fita de bits** | Os acontecimentos à medida que chegam, sem sair do mapa. |
| **Boletim** | Os pedidos que precisam da tua atenção, com acesso direto ao agente no mapa. |
| **Mini-Boletim** | A fila de pedidos num canto do mapa, com **Próximo pedido**. |
| **Painel do agente** | A tarefa, a ação atual, **O que falta**, os comandos em curso e a conversa da sessão selecionada. |
| **Centro de chats** | Abre pela barra ou pelo menu do perfil e acompanha as conversas num separador próprio ligado ao escritório. Podes começar um chat, consultar o histórico, responder a pedidos de permissão e ver os detalhes da sessão e das subscrições. O painel **Sessão** lista os ficheiros da pasta de trabalho cuja alteração foi confirmada pelo Codex, pelo Claude Code ou pelo Antigravity em ACP. |
| **Passagem de Turno** | O resumo do que aconteceu desde a última consulta. |
| **Diário de bordo** | O histórico registado pelo servidor e o replay das sessões disponíveis. |
| **O meu dia** | Tempos de espera, atividade e consumo, quando há dados. |
| **Reproduzir o dia** | O dia gravado em timelapse, no próprio mapa. |

Em **Definições → Centro de chats**, podes ligar **Mostrar sugestões de resposta**. O piloto considera algumas respostas finais do Codex em português ou inglês e não envia a conversa a outro serviço. Quando aparece uma frase no campo vazio, carrega em Tab para a passar a rascunho. Clicar na frase só foca o campo. Podes começar a escrever para a ignorar e só o envio normal publica uma mensagem.

Usa <kbd>/</kbd> para procurar um agente ou projeto, <kbd>O</kbd> para voltar à vista geral, <kbd>M</kbd> para abrir **O meu dia**, <kbd>L</kbd> para reproduzir o dia e <kbd>?</kbd> para consultar os atalhos.

### Central de Projetos

1. Abre a **Central de Projetos** e escolhe a pasta onde queres trabalhar.
2. Escolhe o motor no botão ao lado de **Enviar** (**Codex**, **Claude Code** ou **Antigravity**) e envia o primeiro pedido. O BitBuddies inicia a sessão nessa pasta e abre-a no terminal do escritório.
3. Alterna entre os separadores para acompanhar conversas independentes. O histórico permite consultar sessões anteriores, e o replay percorre a atividade gravada pelo servidor.

Ao escolher **Codex**, o botão **Esforço** mostra os níveis que o modelo do projeto suporta. A escolha aplica-se apenas à conversa iniciada pela Central. Sem escolha explícita, mantém-se a predefinição do Codex.

Numa conversa do **Centro de Chats** que aceite mensagens, escreve `$` no **Codex** ou `/` no início da mensagem no **Claude Code** e no **Antigravity**. O seletor mostra as skills que essa conversa pode usar. Percorre a lista com as setas, escolhe com Enter ou Tab, acrescenta os argumentos e envia. No Claude Code, usa o plugin `bitbuddies-messages` 1.0.4 ou mais recente para incluir sessões em segundo plano sem terminal aberto. No Antigravity, a sessão precisa de ter sido iniciada pelo BitBuddies.

Se a conversa tiver uma **Pré-visualização web**, abre-a ao lado do chat. Usa **Pedir alterações** para marcar o que queres mudar e **Ajustar** para experimentar mudanças reversíveis num elemento. **Comparar revisões** usa duas capturas que escolhas e permite assinalar os pontos revistos. A experiência não edita o código nem envia capturas automaticamente.

## Regras do escritório

### Projetos, salas e sessões

- **A sala agrupa o trabalho por projeto.** Duas sessões abertas no mesmo projeto aparecem na mesma sala, mas cada uma conserva a sua conversa e o seu estado. Os subagentes identificados na sessão aparecem associados ao agente que os chamou.
- **A sala nem sempre é a pasta de arranque.** Se abrires o Codex na raiz `Projects` e as alterações a ficheiros apontarem para um só projeto, o BitBuddies pode mostrar a sessão nessa sala. Se as alterações abrangerem vários projetos, a sessão fica na sala da raiz e indica os projetos detetados. A pasta de trabalho do Codex não muda.
- **Escolher um projeto não inicia nenhum motor.** Na Central de Projetos, o motor escolhido só arranca quando envias o primeiro pedido. O Codex, o Claude Code e o Antigravity correm em segundo plano na pasta do projeto, e a conversa continua no terminal do escritório. Em Docker, a ponte local inicia-os no computador onde estão as tuas pastas.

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

Na raiz do repositório, usa **Node.js 22.12 ou posterior** e npm.

```sh
npm ci
npm run dev
```

Abre [http://127.0.0.1:5173/?mock=1](http://127.0.0.1:5173/?mock=1). Podes selecionar salas, seguir agentes e ver os eventos chegarem à Fita de bits. O simulador corre no navegador, sem servidor Rust ou contas. Se o Vite escolher outra porta, acrescenta `?mock=1` ao endereço que indicar.

Experimenta os botões **Aprovação** e **Pergunta** para ver como um pedido chega à ficha do agente. Se já tens o BitBuddies a correr, podes abrir o mesmo simulador com **Ver demonstração** no ecrã do escritório vazio. **Voltar ao escritório** regressa à origem sem misturar as sessões fictícias com as tuas.

## Arranque local

Para usar as sessões da tua máquina, instala também a toolchain estável de **Rust e Cargo**. Executa estes comandos na raiz do repositório.

```sh
npm ci
npm run build:client
cargo run --locked
```

Abre [http://127.0.0.1:4747/](http://127.0.0.1:4747/). O servidor serve o cliente compilado e acompanha os perfis locais do Codex e do Claude Code.

- **Pastas.** A Central usa `Projects` na pasta pessoal, quando disponível. Define `BITBUDDIES_PROJECTS_DIR` para escolher outra pasta.
- **Conversas.** Para iniciar sessões na Central, disponibiliza `codex`, `claude` ou `agy` no `PATH`, ou configura `BITBUDDIES_CODEX_BIN`, `BITBUDDIES_CLAUDE_BIN` e `BITBUDDIES_ANTIGRAVITY_BIN`.
- **Integrações.** O [guia do servidor Rust](docs/RUST-PORT.md) reúne os passos para Docker, perfis adicionais, hooks e terminais.

### Com Docker

Com Node.js, Rust e o Docker em execução, usa `npm run docker:up` na raiz do repositório para preparar as montagens dos perfis e iniciar o contentor. Abre o endereço indicado pelo comando. [Portas, volumes e ponte local](docs/RUST-PORT.md#integrações-opcionais)

## Integrações

| Agente | O que podes fazer | Como ligar |
| --- | --- | --- |
| **Codex** | Acompanhar sessões existentes e iniciar conversas na Central de Projetos. | A leitura dos registos não precisa de hooks. Para pedidos de permissão no escritório, configura os hooks com `npm run codex:install`. |
| **Claude Code** | Acompanhar sessões e, com a integração instalada, responder a pedidos e consultar as quotas disponíveis. | [Instalação e configuração dos plugins](docs/CLAUDE-CODE-PLUGINS.md). |
| **Antigravity CLI** | Acompanhar sessões interativas e quotas, e iniciar conversas em segundo plano na Central de Projetos (`agy acp`), com transcrição no terminal e pedidos no Boletim. | [Configuração da barra de estado e do motor ACP](docs/RUST-PORT.md#antigravity-cli). |

## BitBuddies Circuit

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

O servidor agrupa a atividade por projeto e envia atualizações ao navegador. Na Central de Projetos, o primeiro pedido segue para o servidor, que inicia o motor escolhido (Codex, Claude Code ou Antigravity) na pasta selecionada. A Central de Inteligência usa o mesmo caminho para enviar um pedido a várias sessões abertas.

| Onde | O que encontras |
| --- | --- |
| [`bitbuddies-frontend/`](bitbuddies-frontend/) | TypeScript e Vite, mapa em Canvas, salas comuns, Central de Projetos e Central de Inteligência |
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
