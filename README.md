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
  Acompanha as tuas sessões de Codex e Claude Code num escritório em pixel art.
</p>

<p align="center">
  <sub>Em desenvolvimento · Instalação local · <a href="ROADMAP.md">Roadmap</a></sub>
</p>

<p align="center">
  <a href="#em-ação">Ver em ação</a> ·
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

## Usar o escritório

| Onde olhar | O que encontras |
| --- | --- |
| **Circuito de bits** | Os agentes agrupados por projeto e o estado de cada sessão. |
| **Fita de bits** | Os acontecimentos à medida que chegam, sem sair do mapa. |
| **Boletim** | Os pedidos que precisam da tua atenção, com acesso direto ao agente no mapa. |
| **Painel do agente** | A tarefa, a ação atual e a conversa da sessão selecionada. |
| **Diário de bordo** | O histórico registado pelo servidor e o replay das sessões disponíveis. |
| **O meu dia** | Tempos de espera, atividade e consumo, quando há dados. |

Usa <kbd>/</kbd> para procurar um agente ou projeto, <kbd>O</kbd> para voltar à vista geral, <kbd>M</kbd> para abrir **O meu dia** e <kbd>?</kbd> para consultar os atalhos.

### Central de Projetos

1. Abre a **Central de Projetos** e escolhe a pasta onde queres trabalhar.
2. Escolhe o motor no botão ao lado de **Enviar** (**Codex**, **Claude Code** ou **Antigravity**) e envia o primeiro pedido. O BitBuddies inicia a sessão nessa pasta e abre-a no terminal do escritório.
3. Alterna entre os separadores para acompanhar conversas independentes. O histórico permite consultar sessões anteriores, e o replay percorre a atividade gravada pelo servidor.

Ao escolher **Codex**, o botão **Esforço** mostra os níveis que o modelo do projeto suporta. A escolha aplica-se apenas à conversa iniciada pela Central. Sem escolha explícita, mantém-se a predefinição do Codex.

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

Com Node.js, Rust e o Docker em execução, usa `npm run docker:up` na raiz do repositório para preparar as montagens dos perfis e iniciar o contentor. Abre o endereço indicado pelo comando. No Windows, depois da primeira configuração, podes usar [`start-bitbuddies.cmd`](start-bitbuddies.cmd). [Portas, volumes e ponte local](docs/RUST-PORT.md#integrações-opcionais)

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
    agents["Codex · Claude Code"] -->|"Sessões locais"| server["Servidor Rust"]
    server -->|"Estados e atividade"| office["Escritório BitBuddies"]
    classDef source fill:#25333d,stroke:#687eaa,color:#f2fbff
    classDef backend fill:#4b6071,stroke:#a8b8ce,color:#f2fbff
    classDef browser fill:#a9e9e9,stroke:#57929c,color:#151c1f
    class agents source
    class server backend
    class office browser
```

O servidor agrupa a atividade por projeto e envia atualizações ao navegador. Na Central, o primeiro pedido segue para o servidor, que inicia uma sessão de Codex na pasta selecionada.

| Onde | O que encontras |
| --- | --- |
| [`bitbuddies-frontend/`](bitbuddies-frontend/) | TypeScript e Vite, mapa em Canvas e Central de Projetos |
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
