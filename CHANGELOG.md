# Novidades

Alterações em preparação para o BitBuddies e histórico de versões do BitBuddies.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/), e os números seguem o
[versionamento semântico](https://semver.org/lang/pt-BR/): correção sobe o último número (0.2.**1**), novidade sobe o
do meio (0.**3**.0).

## [Por lançar]

### Adicionado

- No Centro de chats, clica numa subscrição para filtrar as sessões por conta. A linha selecionada fica preenchida a Gelo e mantém a percentagem visível. Clica de novo ou em **Todas** para retirar o filtro sem sair da conversa.
- No Circuito de Bits e nos chats, a equipa da Central aparece com o orquestrador no topo e os agentes por baixo. Os nomes e retratos acompanham as trocas de turno. As pré-visualizações do orquestrador anterior continuam disponíveis na conversa da equipa.
- A **Central de Inteligência** abre no Centro de chats. Podes sortear cinco personagens de cada vez, escolher a equipa e o orquestrador e acompanhar as mensagens internas em separado.
- No sorteio da Central, os rolos param das pontas para o centro. Clica numa personagem para a fixar com as opções escolhidas e usa o botão dourado **Sortear** para trocar as restantes.
- A equipa usa o limite de **Passar trabalho** para substituir cada participante entre fases, depois de concluído o pedido em curso. A conversa e a fila acompanham a mudança de orquestrador.
- No Centro de chats, o sino opcional mostra as respostas concluídas que ainda não leste. Podes abrir cada conversa e ativar um aviso sonoro.

### Corrigido

- Em turnos longos do Codex, a Central pode reconhecer a resposta pelo identificador do turno observado no início, mesmo depois de o pedido sair do histórico visível.
- A última linha e o cursor do **Novo chat** ficam visíveis ao escrever ou colar mensagens longas.

- No **Centro de chats**, cada mensagem mantém o seu recibo. Podes recuperar o texto de um envio por confirmar sem substituir um rascunho novo. O **Novo chat** acompanha arranques tardios e permite dispensar uma tentativa falhada.
- As atualizações locais do BitBuddies verificam as sessões e os pedidos em curso antes de substituir o escritório. O Codex volta a comunicar a conversa à ponte, mostra perguntas e aprovações no chat e permite pedir a interrupção de um único turno.
- O Antigravity valida o tamanho em bytes e rejeita mensagens pendentes quando perde a ligação. O piloto de imagens do Claude deixou de encerrar tarefas aos 90 segundos e o **Centro de Inteligência** continua a acompanhar pedidos ativos além dos 15 minutos.

- O BitBuddies deixou de interromper pedidos do Codex aos 270 segundos. A ponte acompanha cada pedido até ao fim, mesmo durante operações silenciosas.
- Se a ligação ao escritório falhar quando o Codex termina, a ponte volta a entregar a resposta assim que a ligação recuperar, sem repetir a tarefa.
- Uma falha numa conversa do Codex já iniciada deixa de bloquear **Novo chat** no mesmo projeto quando o agente sai do escritório.

## [2.0.0] - 2026-12-12

- A **Central de Projetos** abre no menu do escritório e no Centro de chats. Junta pastas locais e repositórios GitHub em galeria, lista e árvore. Podes criar grupos, personalizar capas, acompanhar o CI e preparar a delegação de uma tarefa ou issue a um agente. A organização e o quadro ficam neste navegador. O acesso ao GitHub é de leitura e o pedido só é enviado quando o confirmares no chat.

- Em Docker, podes desativar a publicação das portas das previews com `BITBUDDIES_DOCKER_PUBLISH_PREVIEWS=0` no `.env`.

- Podes copiar a ligação privada do escritório quando o acesso remoto estiver ativo e associado à tua conta. A ligação deixa de aparecer quando desativas o acesso.
- A demo do site abre cinco sessões simuladas. Depois de uma decisão, o recibo leva-te ao guia de instalação. Os convites para o piloto permitem preparar uma resposta sem reserva, cobrança ou envio automático.

- O Boletim, o contador, o chat e os atalhos dão prioridade aos cartões com prazo curto e aos que têm mais pedidos em fila. O Caderno da Receção separa as decisões dos comandos em curso e das sessões sem atividade recente.
- Depois de 30 segundos noutro separador, o Caderno mostra as alterações observadas nas sessões ainda visíveis. A comparação fica na memória do separador.
- Em **O que falta**, podes verificar as entregas associadas, comparar a revisão testada com a pedida e abrir a conversa de origem quando há uma correspondência única. Depois de passar trabalho, podes consultar o destino no chat original sem repetir o lançamento.

- O acesso remoto automático já aceita uma conta Google autorizada pelo operador. A conta do escritório fica separada da sessão das ruas do Circuit. O serviço continua opcional.
- O contador distingue sessões à espera de cartões a que podes responder. Quando já não há cartões, **P** e **Alt+J** levam-te à sessão que precisa de ti.
- A ficha e o chat distinguem a receção de uma decisão da conclusão confirmada do mesmo turno Codex. As respostas em «Outro» respeitam o limite de 1 000 caracteres, sem cortar o rascunho. Repetir o registo de um pedido ACP mantém o cartão original.
- O escritório vazio mostra como chegar ao primeiro chat e a demonstração permite experimentar uma decisão guiada sem executar comandos reais.

- O portal Circuit abre o mesmo vestuário do BitBuddies e carrega o visual local recebido. As páginas Sobre, Privacidade e Termos usam a rua animada e os temas do login.

- A caixa de correio mostra uma animação quando está vazia, e a carta adapta os retratos e os balões aos temas Dia e Noite.

- O estafeta deixa no Correio da Receção a carta com as novidades de uma versão publicada. A carta pode ser lida na caixa ou pelo atalho da barra do escritório.

- O painel de contadores junto ao logótipo usa o mesmo fundo translúcido dos painéis do escritório.

- As Definições do anfitrião podem ativar o acesso privado de dono. Ao desativá-lo, todas as sessões remotas e respetivas previews são encerradas.
- Nas distribuições ligadas ao serviço do BitBuddies, as Definições pedem automaticamente um endereço remoto próprio para cada instalação depois de associar a conta Circuit.
- A entrada pelo endereço HTTPS do escritório deixa de sugerir a instalação de um certificado local. O túnel automático encaminha as previews pelo próprio BitBuddies para evitar expor outras aplicações nas portas locais.

- O bairro Circuit abre no browser com Google. Os escritórios ligados acendem quando há agentes a trabalhar e só recebem visitas se o dono permitir. A vista de visita não contém nomes reais de projetos, conversas ou terminais.

- Nas ruas abertas por convite, o movimento deixa de fazer pequenas pausas entre respostas do servidor. A posição dos outros bonecos acompanha o intervalo real das atualizações.
- Os bonecos das ruas por convite deixam de desaparecer e reaparecer quando falha uma atualização isolada.
- O Circuit simplifica a entrada por convite e o alojamento local. O login e a rua deixam de ter formulários de ligação manual. O arranque Docker instala o alojador deste PC e usa o portal público do Circuit por defeito.
- Quem entra pelo BitBuddies pode levar o boneco e os conjuntos locais para uma conta Circuit sem visual guardado. O perfil permite guardar hobbies e frases.
- Em **Conta e servidor**, a rua e a conta aparecem no mesmo formato do login. **Voltar à rua** mantém o convite atual, e os controlos de alojamento só aparecem ao anfitrião.

- A **Central de Inteligência** sorteia cinco personagens livres de cada vez. O líder e o motor, modelo e esforço de cada sessão são escolhidos antes da delegação. A mesa redonda do escritório reserva até dez lugares, incluindo o líder. A Central separa o chat com o líder das mensagens internas da equipa.

- O acesso privado de dono aceita um gateway HTTPS em 443 para o escritório e as previews, com Codex num perfil próprio. Terminar sessão corta também os canais de preview já abertos.

- A página de login do Circuit oferece **Alojar servidor**. Com o componente local configurado, abre uma rua nesse computador e partilha um convite de browser. A conta Google liga-se a um perfil Circuit que leva o boneco e o guarda-roupa de rua em rua, sem acesso ao escritório privado.

- As placas das salas com Git mostram o ícone de folhas sobrepostas e o número de ficheiros alterados, mesmo quando o agente está inativo. A janela maior tem um índice lateral por pasta, pesquisa por caminho e diffs com números de linha. Quando um ficheiro tem alterações nos dois estados, podes alternar entre o que está por preparar e o que entra no próximo commit sem perder a seleção.

## [1.1.0] - 2026-12-11

- **A minha equipa**, nas Definições, guarda funções, modelos e esforço por motor para novas sessões. O editor reutiliza a régua de esforço do Centro de chats e os subagentes continuam a aparecer no Circuito de bits.

- **O meu Dot** permite emparelhar uma instalação através de um código quando o serviço de ligação está configurado. O visual fica no perfil do Dot e pode ser neutro, Salazar, personalizado no Camarim ou importado de uma captura PNG. Só a versão em pixel art é guardada.

- As atualizações do escritório esperam pelos pedidos do Dot e pelas respetivas respostas guardadas. Se o escritório reiniciar a meio de um pedido, o Dot recebe a indicação de interrupção e o pedido não volta a correr por si só.

- O sinal **Passar trabalho** aparece por defeito aos 5 milhões de tokens acumulados. Os limites já guardados no navegador mantêm-se.

- O Centro de chats substitui a Central de Projetos no perfil. O computador da Sala de Planeamento abre o mesmo separador com uma transição de monitor CRT. O seletor junto à escrita reutiliza os efeitos da régua de esforço e só mostra as opções que o motor anuncia para o modelo.

- No Centro de chats, é possível colar o URL de uma pré-visualização já registada na conversa. O painel distingue um diagnóstico de compilação do Vite de um servidor indisponível. As capturas de comparação podem ser guardadas manualmente neste navegador por projeto, conversa e pré-visualização.

- O Circuit usa a mesma página e a mesma conta para a rua e para o acesso remoto. O escritório local continua a funcionar sem conta. Depois de ligares a tua conta localmente, podes abrir o escritório noutro dispositivo sem uma palavra-passe separada nem desligar a sessão no computador anfitrião.

- Os ícones pixel art do Claude Code, Codex e Antigravity substituem as letras nos filtros, nas linhas de agente e de projeto e nas etiquetas da planta. O perfil do agente, o histórico e os restantes painéis usam os mesmos ícones, sem repetir o antigo selo Codex.

- O Dot associado tem um posto fixo junto à entrada do escritório local. O Salazar sinaliza o pedido ao recebê-lo e entrega o documento animado ao novo agente Codex na Receção, antes de ele seguir para o projeto. No Circuito de bits, o Dot está afixado no topo e reúne os agentes que chamou e os respetivos subagentes.

- No Circuito de bits, o Salazar, os agentes que chamou e os subagentes ficam no mesmo cartão. Os traços ligam os retratos, com os agentes num nível e os subagentes no seguinte.

- No Caderno da Receção, um bilhete com três traços de tinta abre o resumo ao centro sem zoom. O painel mais largo agrupa as notas por área e recolhe as ações de cada nota em **Rever**.

- O antigo painel Passagem de Turno foi removido. O Caderno da Receção mantém os resumos diários e o atalho **Precisa de uma resposta** abre diretamente o pedido ou a sessão. **Passar trabalho** mantém-se na ficha do agente.

- O piloto de escritórios pessoais permite escolher um executor no Centro de chats, mostra a máquina da conversa e recusa um acesso a outro escritório. As previews têm nome próprio e exigem o mesmo login que as abriu. O modo pessoal não usa a conta de IA nem a ponte do dono.

- A planta do escritório pessoal mostra os agentes dos executores ligados à mesma conta BitBuddies. Ao escolher um agente de outra máquina, o chat, o terminal, as entregas e a pré-visualização abrem nessa máquina. Se ela ficar offline, o escritório principal continua operacional.

- O operador pode acrescentar ou revogar executores sem reiniciar o gateway. Revogar corta as ligações em curso para essa máquina. A migração de escritórios pode importar os históricos Codex para um perfil distinto e atualizar os caminhos dos projetos sem copiar credenciais.

- No painel **Passar trabalho**, podes **Dispensar** a sessão do escritório quando o trabalho já estiver feito, sem abrir outra conversa nem perder o histórico.

- `npm run --silent dot:link -- --coauthor` devolve a linha de coautoria do Dot apenas para uma sessão Codex com vínculo registado pelo BitBuddies. O comando não altera o Git nem cria commits.

- O Caderno da Receção recolhe resultados concretos das conversas enviadas pelo BitBuddies, sem um pedido extra ao agente. Podes rever cada nota, passá-la para amanhã e copiar o resumo do dia. Os terminais externos mantêm o fluxo manual.

- A Sala de Revisão compila automaticamente os estilos Sass ligados a entregas estáticas. Para apps com um script de build, `preview open --build` executa-o e publica a cópia estática sem manter um servidor de desenvolvimento.

- Na abertura do website, a animação do Turno da Noite serve de capa 16:9 ao vídeo «BitBuddies — Turno do Dia». Ao carregar em «Ver apresentação», a faísca entre os Bits aciona um zoom para o início do vídeo, na mesma moldura e com o áudio original.

- A secção Salas do website passa a destacar a Sala de Inteligência, com uma captura da Central em Revisão cruzada e uma explicação breve de como coordenar vários agentes. No diorama, o cubo junto ao Planeamento leva diretamente a esse destaque, com a etiqueta perto da mesa.

- No website, a identificação dos pisos fica no diorama e a legenda por baixo do vídeo do Centro de chats deixa de aparecer.

- As **sessões Codex geridas pelo BitBuddies** mostram o estado observado dos conectores e, quando o Codex os fornece, o número e o nome das ferramentas. Nas sessões sem uma leitura do motor, continua a aparecer só a configuração.

- O Centro de chats tem um piloto de sugestões de resposta em sessões Codex. A opção começa desligada nas Definições. Quando há uma sugestão no campo, Tab insere-a como rascunho sem a enviar.

- A **Sala de Revisão** abre entregas HTML de projetos conhecidos com os estilos, imagens e fontes referenciados, mesmo quando estão noutra pasta do mesmo projeto. O seletor da TV também mostra os servidores de desenvolvimento registados no escritório, com atualização a quente e indicação quando deixam de responder.

- **Estou cansado…** é uma folha azul que salta e fica a pulsar por cima do agente de Codex, Claude Code ou Antigravity aos 400 000 tokens por sessão (ajustáveis nas Definições). O sinal é independente dos pedidos de aprovação e abre a revisão do contexto no chat. Continuar na sessão atual não lança outra. Depois de confirmar o destino, o escritório mostra os dois agentes a trocar umas palavras. O Boletim e **Próximo pedido** mantêm-se.

- Na **Pré-visualização web**, **Ajustar** permite experimentar texto, tamanho e tipo de letra, cor, espaçamento entre letras e opacidade em elementos compatíveis, desfazer a experiência e juntar ao pedido os valores antes/depois. **Comparar revisões** põe duas capturas lado a lado, sobrepõe-nas ou assinala os píxeis que mudaram. Os pontos do pedido podem ser marcados como revistos no mesmo separador.

- No painel **Sessão** do Centro de chats, **Alterações** lista os ficheiros que o Codex, o Claude Code ou o Antigravity (ACP) confirmaram ter alterado. As tentativas pendentes, falhadas ou recusadas não entram na lista.

- O website mostra o quadro de Planeamento, a TV de Revisão e o Centro de chats em gravações curtas do BitBuddies. A rua do Circuit fica no diorama, e o elevador desce agora à Cave, onde estão o arranque rápido e as perguntas frequentes.

- **Contexto** passa a mostrar a última leitura de `/context` do Claude Code, com as categorias estimadas, a reserva, a janela de compactação e a hora da leitura. O total medido continua separado e não é preciso enviar o comando pelo BitBuddies.

- No painel de **Pré-visualização web**, **Pedir alterações** deixa marcar um elemento, uma área (incluindo canvas) ou a vista inteira. Revê os comentários e o contexto de cada marcação e junta-os à mensagem da mesma sessão. Podes anexar e retirar uma captura no compositor quando a sessão aceitar imagens. Se não puderes enviar por ali, o resumo pode ser copiado.

- As sessões iniciadas fora do BitBuddies passam a conversar com paridade no **Centro de chats** em todos os motores. No **Antigravity**, a porta ativa é escrita em `~/.bitbuddies/antigravity-hook.json`, e sessões externas paradas no prompt (ou com imagens/troca de modelo) são retomadas por `agy acp` (`session/resume`) preservando o histórico local do `brain`, enquanto turnos ativos no terminal continuam a receber texto pelo hook. No **Codex**, sessões externas em projetos conhecidos passam a aceitar imagens e escolha de modelo/esforço via `thread/resume` quando paradas. No **Claude Code**, sessões externas ligadas pelo plugin `bitbuddies-messages` aplicam `/model` e `/effort` antes de enviar a mensagem e recebem imagens gravadas em pasta privada no host para leitura com `Read`.

- O **Antigravity** passa a permitir escolher **modelo e esforço** ao iniciar sessões na **Central de Projetos** e em **Novo chat**, e também durante conversas ACP abertas no **Centro de chats** (tanto fora como dentro do Docker, através da ponte do host). Modelos sem esforço, como os Orchestrator, escondem o seletor de esforço; sessões externas abertas no terminal continuam em modo de leitura para o modelo.

- No **Centro de chats**, um anel pixel art junto ao compositor mostra quanto do **contexto** a sessão ocupa, em verde, âmbar ou vermelho consoante o uso. Clicar no anel abre o painel da sessão nas novas secções **Contexto** e **Conectores**, na janela própria e no escritório. O Contexto mostra o total, o limite do modelo e a última compactação. Quando um motor só dá o total ou não regista o contexto, o painel di-lo. Os Conectores listam os servidores MCP configurados para a sessão, com a origem e o estado. Chaves, tokens, cabeçalhos e variáveis de ambiente nunca chegam ao navegador. No Claude Code, o limite da janela chega pela status line do BitBuddies. Com outra status line, o painel mostra só a ocupação e explica porquê.

- O **acesso remoto** ganha o nível `full` (`bitbuddies-backend remote setup --allow full`). No portátil ou noutro PC, o dono do escritório pode abrir terminais, conversar com Codex, Claude e Antigravity, lançar e parar agentes e entrar no Circuit, tal como no host. As rotas do host e dos agentes locais continuam fechadas, e cada alteração feita à distância fica registada em `remote-audit.jsonl`.

- No **acesso remoto**, o Claude Code arranca em segundo plano sem abrir a aplicação no computador do escritório. Os links para `localhost` nas respostas abrem a pré-visualização registada, quando existe, e não o serviço local de quem lê. O Circuit não salta para um endereço do host e as entregas em ficheiro podem ser descarregadas diretamente do visualizador.

- As **pré-visualizações estáticas** em `.runtime/previews/` podem ser publicadas com `bitbuddies-backend preview open --dir DIRETÓRIO`, sem deixar um servidor a correr. Republicar o mesmo diretório atualiza a página aberta no Centro de chats. No acesso remoto, o link de uso único só abre na sessão autenticada que o pediu, e terminar sessão fecha o acesso à página nos pedidos seguintes.

- Quando um agente mostra um servidor de desenvolvimento, o **Centro de chats** apresenta o cartão **Pré-visualização web** no turno em que a página apareceu, com uma miniatura ao vivo e o estado do servidor. **Abrir** mostra a página ao lado da conversa, num painel redimensionável com recuar, avançar, recarregar, endereço, ecrã inteiro e **Abrir no browser**. Fechar o painel conserva a página e o que lá estava escrito. Se o servidor parar, o painel avisa e volta a abrir a página quando ele regressar. Em ecrãs estreitos, alterna-se entre **Conversa** e **Página**. No Claude Code, `preview open` associa a página à sessão que correu o comando.

- No **Windows**, os hooks do **Codex** voltam a correr. O Codex não conseguia lançar o comando instalado, que começava por aspas, e por isso nem os pedidos de permissão chegavam ao escritório. Corre `npm run codex:install` e aprova os comandos novos em `/hooks`.

- O **Claude Code**, o **Codex** e o **Antigravity** passam a mostrar sozinhos as páginas que servem. Ao abrir uma sessão com o escritório ligado, o BitBuddies ensina ao agente o comando de pré-visualização e o cartão aparece no **Centro de chats** sem ser preciso pedir. Para ativar, corre `npm run mod:install` (plugin de permissões do Claude Code) e `npm run codex:install`, e aprova o comando novo em `/hooks` no Codex. O Antigravity atualiza-se com a ponte do host. Aplica-se às sessões abertas a partir daí.

- Os agentes podem mostrar um **servidor de desenvolvimento** no escritório com `bitbuddies-backend preview open --port PORTA`. A página abre numa porta própria do escritório, também a partir de outra máquina, com a atualização a quente a funcionar. Só os servidores registados ficam acessíveis, e cada abertura usa um link de uso único. No Docker, a ponte do host leva a ligação até ao servidor. Corre `npm run docker:up` para publicar as portas das previews.

- O **Antigravity CLI** passa a conversar com o BitBuddies também nas sessões abertas no terminal. As mensagens enviadas no Centro de chats entram no turno em curso ou no seguinte, e as perguntas `ask_question` aparecem como cartão respondível no chat e no escritório, também nas sessões da Central de Projetos. Reinicia o Antigravity CLI depois de atualizar para carregar o hook do BitBuddies.

- No **Centro de chats** e no terminal do agente, cada chamada de ferramenta deixa de mostrar o 0 verde e passa a mostrar o ícone pixel art de 16 × 16 px da sua família: ler, editar, procurar, comando, web, navegador, delegar, mensagem entre agentes, pergunta, plano, skill, ferramenta MCP ou outra. O ícone anima enquanto a ferramenta corre, fica em repouso quando termina e passa a vermelho se falhar. Os nomes do Claude, do Codex e do Antigravity partilham as mesmas famílias.

- As sessões **Antigravity** abertas pela Central de Projetos arrancam no modo `auto`: edições e comandos seguros avançam sem pedir aprovação e só as ações irreversíveis chegam ao Boletim. Quando o Antigravity o oferece, o Boletim mostra **Aprovar e não voltar a perguntar**, guardado pelo próprio Antigravity. Se recusares um pedido ou o prazo de 90 segundos expirar, o chat explica porque é que o turno pode terminar sem resposta. O [guia do servidor Rust](docs/RUST-PORT.md#antigravity-cli) recomenda `agentMode` para as sessões abertas fora do BitBuddies.

- No **Centro de chats**, na janela própria e no terminal do agente, o rodapé deixa de usar o asterisco do Claude e o braille do Codex e do Antigravity enquanto o agente trabalha. Passa a mostrar os Bits do **A pensar**, iguais em todos os motores e em fase com a linha da transcrição. Os Bits continuam animados com movimento reduzido.

- No **Centro de chats**, as mensagens da pessoa e do agente passam a usar Pixelify Sans, a fonte principal da identidade BitBuddies, a 15 px. Os blocos de código mantêm a letra monoespaçada.

- No **Centro de chats**, **Novo chat** abre um compositor no próprio separador, com escolha do projeto, do motor e das opções de modelo e esforço disponíveis. Uma permissão pendente pode ser respondida na conversa. O indicador **A pensar** usa os Bits animados na transcrição. Se a ligação ao escritório cair, o chat conserva a conversa e o rascunho e disponibiliza **Tentar agora**.

- A janela do **Centro de chats** segue a preview aprovada. A conversa e o compositor ocupam a largura disponível e o painel **Sessão** abre por defeito em ecrãs largos. O painel reúne o ambiente da sessão, as quotas, a equipa, as alterações registadas e um atalho para a TV da Sala de Revisão. O chat acompanha a definição de luz do escritório em Automático, Dia e Noite. O compositor reúne **Modelo e esforço** num controlo nas conversas Codex geridas pelo BitBuddies e no piloto local Claude Code.

- Na **Sala de Inteligência**, clica no cubo de vidro em cima da mesa para abrir a Central. O cérebro de bits sobe dentro do cubo e a janela desdobra-se a partir dele. Ao fechar, a janela recolhe para o cubo. Em ecrãs largos ocupa 1440 × 810 px, tal como a TV da Sala de Revisão. O ícone de cérebro, os controlos partilhados e a tipografia seguem a identidade BitBuddies. Na coluna de aprovações, o tempo de resposta tem uma linha própria. A Central, o quadro de Planeamento e a TV passam a abrir em 1,36 s e a fechar em 1,10 s.

- Depois de um push acompanhado pelo GitHub Actions, a sala mostra sirenes azul-gelo com um feixe no chão e uma fita «CI a correr» com um foguetão junto ao texto. Se o CI passar, a sala faz uma festa curta. Se falhar, acende o alarme vermelho. Os pushes feitos pelo Codex em PowerShell aparecem na sala do projeto onde o comando correu, incluindo quando o chat foi aberto sem projeto.

- No Centro de chats, **Abrir numa janela** leva a conversa atual para um separador próprio ligado ao escritório. O botão **Centro de chats**, na barra do escritório e no menu do perfil, abre o separador diretamente. A barra lateral agrupa as conversas por projeto e dá acesso a **Novo chat**, **Pesquisar** e **Histórico**. Os pedidos aparecem à direita e as respostas à esquerda, com autor e hora. Os comandos, resultados e pensamentos ficam em blocos recolhidos que podes abrir com um clique ou através da pesquisa. **Mostrar no escritório** volta ao agente na sala.

- Uma falha do GitHub Actions depois de um push deixa a sala do projeto vermelha e fica registada no Diário de bordo, com a ligação para a execução. O BitBuddies acompanha sozinho as execuções do commit enviado, sem o agente ter de consultar os checks. Um sucesso posterior repõe as luzes. Execuções canceladas ou substituídas por um push mais recente não disparam o alarme. O alarme e o veredicto mantêm-se quando o BitBuddies reinicia. Os comandos corridos no PowerShell pelo Claude Code também contam para os alertas de push, PR e CI. As cópias dos pedidos que as versões recentes do Claude Code guardam no histórico deixam de esconder as atividades reais do agente, incluindo os pushes.

- Na Central de Projetos, a entrada **Projects · raiz** fica fixada no topo da lista e abre uma sessão na própria pasta Projects, com Codex, Claude Code ou Antigravity. Serve para começar um projeto que ainda não tem pasta.

- A ligação da galeria de identidade para o catálogo de crescimento do Circuit abre a simulação de 11 a 100 moradas, mesmo quando a galeria é aberta a partir de ficheiros locais.

- O **Claude Code** aceita imagens com miniatura na Central de Projetos e nas conversas em segundo plano do Centro de Chats. O Claude Code oficial recebe cada imagem como anexo na própria conversa, sem separar o histórico, as ferramentas ou as permissões do projeto.

- No Circuito de bits, os emoji da linha de atividade dão lugar a ícones em pixel art da identidade, de 16 × 16 px e animados: balão, lápis, livro, lupa, engrenagem, cadeados, foguetão, pirilampo e os restantes. As atividades já gravadas também os mostram. O ponto de presença passa a uma lâmpada de 12 px com forma ou cor própria para cada estado: a shell é uma mini ampulheta, o concluído tem um visto e o «a sair» fica pequeno e esbatido. O selo do turno concluído foi redesenhado.

- «A aguardar instruções» passa a mostrar três pontos estáticos em pixel art. A [prancha animada dos ícones do Circuito](identity/icones/circuito/index.html) fica guardada na galeria da identidade com a comparação antes e depois.

- No Circuito de bits, um agente inativo deixa de mostrar a última ferramenta como se ainda estivesse a trabalhar. O cartão mostra «A aguardar instruções» e mantém o histórico, os pedidos pendentes e os sinais de conclusão.

- Em ecrãs largos, a ficha do agente surge do fundo com uma altura reduzida e mostra o perfil até «Enviar mensagem». A vida social e o resto da ficha ficam acessíveis com scroll. As posições guardadas da ficha flutuante são repostas uma vez para aplicar a nova altura.

- O seletor `/` do Claude Code também recebe as skills das sessões em segundo plano sem terminal aberto, com o plugin `bitbuddies-messages` 1.0.4.

- No Centro de chats, o botão de anexar usa o clipe da identidade e o de enviar mostra uma seta em pixel art, legível mesmo sem uma mensagem para enviar.

- No Centro de chats, o negrito e os títulos das mensagens usam a cor de texto do tema e permanecem legíveis em Dia e Noite.

- Os objetos interativos do escritório ficam atrás dos menus e só podem ser ativados quando não estão tapados, mesmo parcialmente.

- No Centro de chats, «Entregue» ganha um verde com contraste em Dia e Noite. No topo, os rótulos do agente principal e do subagente ficam em azul-ardósia e azul-gelo, respetivamente.

- No Centro de chats, podes selecionar, colar ou arrastar imagens para as sessões Codex da Central de Projetos e para as sessões Antigravity ligadas por uma ponte que suporte imagens. As miniaturas ficam no rascunho até enviares. Nas sessões cuja ponte só aceita texto, o chat indica que o anexo se faz no terminal da própria sessão.

- No Centro de Chats, `$` no Codex e `/` no Claude Code e no Antigravity abrem o seletor de skills da conversa. As setas percorrem a lista, Enter ou Tab insere a skill e Enviar invoca-a no motor ativo.

- Quando uma sessão do Claude Code em segundo plano fica à espera de uma resposta, as perguntas e as opções aparecem num cartão destacado no fim da conversa no Centro de chats e na ficha do agente, em vez de só «À espera de resposta». O cartão indica que a resposta se dá no Claude Code. O motivo da espera passa a aparecer traduzido no rodapé e na ficha. No Docker, o botão «Responder no terminal» abre a sessão com `claude attach` num terminal da BitBuddies, através da ponte do computador, sem a parar. O contentor passa a ler a pasta `jobs` da conta Claude, só para leitura.

- O Centro de chats distingue uma sessão do Claude que ainda não se ligou ao BitBuddies de uma instalação em falta e indica como reconectar sessões em segundo plano.

- No chat e no terminal do agente, as bolinhas das linhas de ferramenta e de resposta dão lugar ao `0` da marca `01`, com 6 × 8 px e as mesmas cores. Enquanto uma ferramenta espera pelo resultado, o `0` pulsa.

- No Circuito de bits, o fim de um turno mostra o selo «concluído» da identidade em vez de um ponto de interrogação. Quando o turno acaba, o selo carimba a linha com faíscas pequenas e um reflexo, a linha acende em verde e o texto fica a negrito. Os turnos já concluídos aparecem com o selo em repouso.

- Na ficha do agente, as perguntas do Claude mostram o prazo ao lado do título e a nota a toda a largura. O enunciado e as descrições usam a fonte de leitura, com os nomes das opções em Jersey 15 maior.

- O Dot pode delegar trabalho ao Codex através de um conector do BitBuddies (`npm run dot:link`). A sessão abre pela Central de Projetos na pasta do projeto escolhido e aparece na sala certa. O painel do agente e o Histórico de sessões indicam «Pedido pelo teu Dot» só quando o BitBuddies registou o vínculo entre o pedido, o Dot, o projeto e a sessão. Pelo túnel público só responde o endereço do conector com o token.

- As perguntas do Claude Code aparecem no Centro de chats com opções e descrições em vez de JSON. Com a ponte de permissões ativa, é possível selecionar opções ou escrever outra resposta e enviá-la na própria conversa.

- Quando uma janela de utilização do Claude Code ou do Codex (como a sessão de 5 h) já reiniciou após a última leitura, o cartão mantém essa referência e indica a hora em que o limite renovou, em vez de mostrar «sem dados».

- Ao enviar um pedido novo pela Central de Projetos, o Codex abre o Centro de chats assim que o pedido é aceite e mostra o arranque na própria conversa. O agente também aparece mais depressa no mapa quando o ficheiro da conversa é criado depois de a sessão arrancar.
- A Central de Projetos abre a conversa de fundo confirmada do Claude Code no Centro de chats, sem reenviar o pedido para a aplicação de desktop. Se a pasta ainda não estiver aprovada no Claude Code, mantém o rascunho e indica como autorizar o projeto.
- Depois de confirmar a dispensa, a ficha do agente mantém o botão a cinzento e desativado, com o rótulo «Dispensado».
- As conversas do Antigravity CLI abertas fora do BitBuddies já podem ser lidas no Centro de chats, diretamente pela ficha do agente ou pelo Histórico de sessões enquanto estão ativas, sem tomar controlo do terminal externo. O chat mostra o pedido do utilizador sem as etiquetas e metadados internos da CLI.
- A ficha do agente inclui agora o botão **Dispensar** (junto de «Seguir» e «Centrar») com ícone 16 × 16 px de porta de saída em vermelho, contorno de aviso e confirmação inline em dois cliques. Encerra/dispensa a sessão do escritório (`POST /api/agents/{id}/dismiss`) em Antigravity, Codex e Claude Code, mantendo-a no histórico e voltando a entrar apenas se for retomada com nova atividade.
- Adicionada a **Sala de Inteligência** ao escritório (a nascente da Sala de Planeamento, em posição reservada que nunca sobrepõe salas de projeto) e a **Central de Inteligência**, acessível a partir da sala, da barra do escritório e do botão «Enviar a todos» na Central de Projetos. Envia pedidos reais a todos os agentes selecionados nos modos Dividir tarefas, Conselho e Revisão cruzada, acompanha entregas, respostas e pedidos de aprovação reais, e permite pedir uma síntese ao coordenador.
- O Centro de chats do escritório passa a ter uma vista ampla que respeita os painéis à volta, com os retratos e os separadores numa só faixa, e outra compacta, com seletores de motor. Conserva o histórico e o monitor de atividade, equipa e utilização. A troca de sessão mantém a barra e os filtros no lugar.
- O Centro de chats mostra os ícones dos motores, reutiliza o medidor de quotas do escritório e anima o fecho de «Atividade e equipa». O indicador Bits anima apenas o pensamento em direto e o Compacto fica centrado com a altura do Amplo.

- Os cartões de conta da barra do escritório ganham o mesmo relevo dos controlos da câmara, com sombra exterior e um realce no bordo superior.

- Na Central de Projetos, o seletor **Esforço** mostra os níveis suportados pelo modelo do Codex e aplica a escolha à nova conversa. Cada nível tem o seu efeito, de Fast neutro aos Bits de Ultra, sem estimativas fictícias de tempo ou consumo.
- A ficha do agente e a Passagem de Turno mostram **O que falta**, com objetivo por projeto, revisão a verificar e resultados ligados às entregas. Um resultado de outra revisão não conta como verificado.
- O Boletim mantém **Próximo pedido** (`P` ou `Alt+J`). O **Mini-Boletim** e a sua janela flutuante foram removidos.
- O ecrã da **Sala de Revisão** passa a sobrepor capturas com o mesmo tamanho e a assinalar os píxeis alterados. Imagens de tamanhos diferentes continuam disponíveis lado a lado.
- O protocolo v1 do BitBuddies Circuit passa a validar a versão e o catálogo antes de ligar. As visitas aceitam respostas até 256 KiB, com folga verificada para 100 moradas ocupadas. As credenciais fixas são apenas para o ensaio local. O ensaio com a instância B noutro computador foi aprovado. [Protocolo e verificação](docs/CIRCUIT-PROTOCOL.md)
- As opções dos questionários dos agentes, incluindo «Outro», voltam a ter contraste legível em Dia e Noite. A opção com foco de teclado fica assinalada.
- Removido o atalho «Novo agente» do menu do escritório. As novas sessões são iniciadas na Central de Projetos.
- O BitBuddies Circuit passa a arrancar mais compacto (**Núcleo + 2 blocos = 11 moradas**) e expande automaticamente até **100 moradas** através de um catálogo modular de troços de 3 e 4 lotes (**27 blocos** na grelha `9 × 3`), com animação de revelação nas quatro direções (incluindo norte) e uma simulação interativa arquivada em `identity/circuit/catalogo-crescimento/`.
- A receção e o menu do escritório passam a abrir a **Passagem de Turno**, com atividade por projeto desde a última consulta, entregas e atalhos para pedidos que ainda precisam de resposta. Não é necessário indicar quando sais ou voltas.
- As visitas a outros escritórios no Circuit usam a mesma barra, câmara, dock Bit Circuit, feed Bit Tape e fichas de sala e agente do escritório próprio. O feed regista só mudanças de atividade observadas durante a visita. A presença interior continua em direto, com saída pela receção ou pelo perfil. Código, terminais, conversas e contas privadas não são partilhados.
- Os menus das subscrições passam a suportar **banked resets**: no **Codex**, cada crédito disponível aparece numa lista individual com validade e botão «Usar» (com confirmação inline, aviso quando a janela de 5 h ainda está baixa e atualização imediata das barras após aplicar), funcionando localmente e via ponte do host em Docker; no **Claude Code**, o cartão inclui uma nota discreta com atalho para `/limit-reset` e `claude.ai/settings/usage`.
- Quando o Antigravity CLI (`agy`) está instalado no host, o BitBuddies configura e mantém automaticamente o comando `statusLine` em `~/.gemini/antigravity-cli/settings.json` ao arrancar localmente, na ponte do host ou em `docker up`/`docker start` (preservando comandos personalizados de terceiros e reativando o comando do próprio BitBuddies caso tenha ficado desativado).
- A Maya e o Rybo passam a viver nos escritórios jogáveis. Passeiam, sentam-se e deitam-se em pontos livres. Quando encontram um agente em pausa, podem receber comida, pedir festas mostrando a barriga ou ladrar. As visitas do Circuit não mudam.
- A Maya e o Rybo ficam 20% mais pequenos em relação à primeira instalação, à escala aprovada junto aos agentes humanos.
- As patas da Maya e do Rybo assentam no chão com uma sombra de contacto que acompanha cada pose. A marcha acompanha a distância percorrida, para os cães não parecerem deslizar.
- A Maya e o Rybo têm etiquetas com os seus nomes por baixo das patas, no mesmo estilo das etiquetas dos agentes.
- A Maya e o Rybo percorrem todas as salas do escritório, incluindo as salas de projeto quando estão abertas.
- O livro em cima da mesa da Sala de Planeamento abre a Central de Projetos com a mesma aproximação do quadro. Ao fechar, a câmara regressa à vista anterior.
- O botão «Visitas» na rua do Circuit permite abrir o próprio escritório em modo só de leitura. Fechar as visitas devolve os visitantes à rua e retira os dados partilhados.
- A rua do Circuit tem um botão «Servidor» para copiar o convite público, mudar de servidor ou desligar a ligação, sem voltar ao escritório.
- As etiquetas de nome dos agentes mantêm-se centradas por baixo dos pés quando há vizinhos próximos, descendo uma linha em vez de fugir para o lado e ignorando em repouso a margem invisível reservada aos bits `01`.
- Os balões de atividade e fala dos agentes passam a usar a fonte **Jersey 15** (`15 px`) com alinhamento a píxel inteiro e contraste reforçado em Dia e Noite, mantendo o tamanho compacto com letras mais nítidas.
- O cartão de quotas do Antigravity passa a mostrar também o grupo **Claude & GPT** (janelas de 5 h e semanal) junto à quota Gemini e identifica a origem da leitura em *Detalhes*.
- O visual aplicado no Vestuário aparece de imediato no próprio boneco na rua do Circuit, sem recarregar a página. Escolher um conjunto guardado veste-o logo e sincroniza-o com a conta. Antes, só mudava a pré-visualização.
- O boneco configurado no Vestuário antes de entrar no Circuit passa a aparecer nos ecrãs de configuração da conta, é guardado automaticamente ao criar uma conta nova e permite escolher entre o boneco local e o da conta quando já existe outro visual guardado.
- O botão «Voltar ao Circuit» passou para o fundo do menu de perfil, por baixo de «Ajuda», e o retrato animado do perfil passou a mostrar a personagem real do Vestuário com a mesma animação e atualização imediata ao aplicar o visual.
- O BitBuddies Circuit passa a suportar alojamento direto em Docker (`bitbuddies-circuit` com perfil `circuit`, `restart: unless-stopped` e HTTPS nativo) e publicação pela internet via Cloudflare Tunnel (`npm run circuit:host:public`). Qualquer utilizador pode colar o endereço HTTPS de um amigo diretamente na interface (**Entrar no Circuit → Ligar a um Circuit**) sem terminal nem ficheiros de configuração.
- Removido o script `start-bitbuddies.cmd` e as respetivas referências na documentação e no site.
- A Central de Projetos passa a ter um só arranque para todos os motores. Ao lado de «Enviar», um botão dividido com o dropdown R01 escolhe Codex, Claude Code ou Antigravity e guarda a escolha por projeto. O Claude Code arranca em segundo plano (`claude --bg`) e o Antigravity arranca pelo motor ACP (`agy acp`), ambos também em Docker através da ponte do host; a conversa continua no terminal do escritório com envio de mensagens seguintes, e os pedidos de permissão vão para o Boletim. No Antigravity ACP, o processo fecha após 30 minutos de inatividade e reabre com `session/load` na mensagem seguinte.
- Os sete sons do escritório passam a usar o conjunto **chiptune suave** (vozes de consola 16-bit com pulso, triângulo em degraus, ruído LFSR, vibrato nas notas longas e um barramento de eco curto partilhado no `SoundBoard`), mantendo as quatro categorias e preferências em **Definições → Sons**.

## [1.0.0]

- As distribuições novas verificam a licença própria do BitBuddies e conservam os avisos de bibliotecas, fontes e recursos de terceiros. O verificador das imagens Docker inspeciona todas as camadas, incluindo as que não são visíveis no contentor final.

- Os avisos de release, recuperação do CI e convívio usam texto próprio do escritório BitBuddies.
- Os contadores do escritório mostram quantos pedidos podem ser respondidos no painel e indicam como chegar às sessões que ainda esperam pelo terminal.
- Os avisos de utilização distinguem a última leitura da quota atual. O histórico, a reprodução e o terminal indicam onde continuar quando uma ação só está disponível em direto.
- Os avisos de permissões distinguem o tempo para responder no escritório da passagem ao terminal. O envio de mensagens identifica quando a sessão confirmou a entrega e a demonstração tem novos exemplos de trabalho.
- O guia do escritório explica os controlos, a atividade GitHub, as contas e a ligação ao Codex de acordo com o funcionamento atual do BitBuddies.
- O título das salas de projeto mantém-se sempre na pílula do topo em qualquer nível de zoom, fixa-se no topo visível quando a sala sobe para lá da margem superior e remove o letreiro da parede inferior.
- Os agentes têm novas falas para as pausas, os jogos e o regresso ao trabalho. As descrições de personalidade passam a explicar o que fazem no escritório BitBuddies, sem mudar os traços atribuídos.
- A personagem personalizada acompanha a sessão ao reabrir. Um comando GitHub que continua em segundo plano no Codex só publica o resultado depois de terminar. O histórico recupera tarefas Claude quando os recibos anteriores ainda estão na janela de leitura.
- As contas sem cor configurada usam a paleta BitBuddies. As cores escolhidas explicitamente e as guardadas em gravações anteriores continuam intactas.
- «O meu dia» abre no Diário do escritório. Os gráficos ligam estados, horas e projetos, e as sessões, pedidos, tokens e quotas disponíveis ficam à vista por conta.
- As salas comuns e os jardins usam acabamentos BitBuddies e as contas de demonstração têm nomes próprios. O histórico mantém a primeira linha completa quando a janela de leitura começa exatamente nessa linha. Os sinais GitHub na sala distinguem um resultado confirmado de uma operação ainda pendente.
- O tamanho de cada anexo aparece por baixo do nome, deixando mais espaço para nomes compridos. Durante o ditado, o ícone de parar assinala a gravação.
- Limpar os filtros devolve o foco à pesquisa. Ao abrir uma secção específica da Ajuda, o foco vai para o título e o realce não obriga a recalcular a disposição do painel.
- Ao adiar o recarregamento depois de uma atualização, a faixa mantém apenas a ação de recarregar disponível. Um aviso repetido destaca o contador sem interromper o realce dos pedidos de aprovação.
- As linhas do escritório entram e saem sem deslocamento lateral. Ao renomear uma sala junto a um limite do ecrã, o campo abre do lado com espaço.
- O acesso remoto mantém os inícios de sessão existentes e emite novos cookies com uma chave própria do BitBuddies.
- Os botões ocupados mostram um anel animado e conservam o estado de espera para leitores de ecrã.
- A ficha deixa de mostrar a instrução de instalação depois de receber o primeiro evento de um perfil Codex. A confirmação é mantida entre reinícios e as instruções continuam na Ajuda.
- A Central de Projetos abre sessões Antigravity num terminal integrado através da ponte local do Docker. A ficha de agente reabre o terminal quando a sessão foi iniciada no BitBuddies.

- Os controlos de detalhe e a atividade atual da ficha usam a tipografia BitBuddies. A ajuda do Codex indica em que pasta correr o instalador de hooks.
- Os avisos dos agentes apresentam primeiro um ícone que salta sobre a cabeça e depois uma frase curta ligada ao contorno do ícone. O nome fica aos pés. Clicar num pedido abre o detalhe do agente sem enviar uma decisão.
- A ficha de agente volta a usar só a deslocação para navegar entre secções. As instruções do Codex no fim da ficha mantêm os comandos legíveis em Dia e Noite.

- A cópia do terminal conserva o texto completo também na alternativa à área de transferência, incluindo em diálogos, e devolve o foco ao controlo de origem.
- A retoma do Claude no terminal integrado valida e prepara o terminal antes de encerrar o processo de origem. O ditado deixa de esperar por uma resposta de transcrição bloqueada quando se esgota o prazo, sem voltar a enviar o áudio.
- Se o terminal Claude já tiver registado a resposta, o escritório fecha o pedido de aprovação mesmo quando a chamada e o resultado chegam na mesma leitura do histórico.
- Na demonstração, os nomes e os retratos vêm do mesmo elenco BitBuddies. A semente que orienta os movimentos dos agentes não muda.
- Quando a ilustração do escritório vazio não carrega, o painel mostra o mobiliário do próprio escritório. A reprodução conserva a idade dos estados e dos comandos ao saltar na gravação.

### Adicionado

- O Vestuário e Camarim (Estúdio 01 · Ao Espelho) permite personalizar o visual do jogador clicando diretamente nas zonas do corpo ao espelho, escolher poses, cenários de camarim em Dia e Noite, guardar até 8 conjuntos na conta do Circuit (com cache local) e mostrar o avatar personalizado ao vivo no escritório e aos outros membros na rua do Circuit.

- A ficha rápida mantém as secções e as ações da sessão no escritório. Em Estatísticas, o anel de estados reage à seleção das barras horárias de atividade observada e os totais exatos continuam disponíveis.

- Na vista integrada, o Pulso 01 cobre a passagem entre o escritório e o Circuit com uma varredura de blocos em pixel art. Fecha antes da troca de vista e inverte o sentido no regresso à rua.

- Sem sessão no Circuit, «Entrar no Circuit» tem um botão próprio à direita dos três pontos. Uma seta percorre as arcadas da Rua-oficina ao entrar. Com sessão ativa, o canto direito mostra o Retrato de bolso animado. O menu do retrato reúne o nome de jogador, as ferramentas do escritório, «Voltar ao Circuit» e «Terminar sessão».
- Terminar sessão no Circuit regressa ao escritório local sem pedir um novo login. As páginas de acesso oferecem «Voltar ao escritório».
- Nas páginas de acesso do Circuit, «Voltar ao escritório» passa a botão secundário. A personagem da faixa em pixel art caminha até à entrada com o selo 01 ao passar o rato ou focar o botão.
- As páginas de conta do BitBuddies Circuit (`/circuit/login/`, `/circuit/register/` e `/circuit/google/`) apresentam agora o palco vivo da Rua-oficina em pixel art com alternância Dia/Noite, identidade BitBuddies e verificação por código de 6 dígitos com animação contínua de cartas (`fila → leque → baralho → visto`) em paralelo com a confirmação do servidor.

- A extremidade poente da Rua-oficina termina num pilar de cantaria. O lancil contorna um canteiro na ligação ao jardim.

- Na vista geral do Circuit, o rio, a vegetação e o terreno prolongam-se até às extremidades do ecrã, sem ampliar a área caminhável.

- O Circuit começa com 18 das 38 moradas. Ao ocupar a primeira morada de cada novo troço, o pavimento e as fachadas revelam-se em sequência, sem mudar as moradas já atribuídas.

- Na rua do Circuit, cada escritório ocupado tem o nome de jogador numa placa centrada sobre a porta. Os focos da placa acendem à noite. Clicar na placa ou na fachada inicia o percurso até à entrada.

- O Circuit pode enviar códigos reais pela Resend e disponibiliza «Continuar com Google» no registo e no login quando o cliente OAuth está configurado.
- A biblioteca de componentes partilhados da identidade inclui agora a referência interativa da R03 (janelas `.bb-popup`, Reprodução do dia não-modal e caixa flutuante «Renomear sala» com campo R02), bem como as prévias aplicadas dos cartões de quota e do ecrã de arranque Toque 01.
- O menu do escritório inclui «Entrar no Circuit». Na primeira visita sem sessão, abre o registo. Nas seguintes, abre o login. Com sessão ativa, abre diretamente a rua.
- O ensaio do BitBuddies Circuit permite entrar com um código de e-mail e escolher um nome de jogador. A mesma conta mantém a morada ao trocar de computador. O escritório local continua sem conta.
- Ensaio local do BitBuddies Circuit com duas instâncias reais, moradas persistentes e presença e movimento partilhados no mapa R09. O cliente live não é alterado por este ensaio.
- No Circuit, entrar na rua torna o escritório visitável em modo só de leitura. As salas e os nomes dos projetos ficam disponíveis sem o dono estar ligado. A atividade dos agentes só aparece enquanto há ligação. Código, terminais e conversas não são partilhados.
- A porta própria do ensaio Circuit abre o escritório local e permite voltar à mesma porta. As visitas continuam separadas.
- O mapa R09 abre como vista do BitBuddies. A entrada própria usa o escritório já aberto e o regresso à rua não muda de página.
- Ao entrar pela sua porta no Circuit, o jogador aparece na receção com o mesmo avatar da rua e pode andar com as setas ou WASD. O avatar sai do escritório ao voltar ao Circuit.
- A porta da receção liga ao Circuit. Ao atravessá-la para sair, o avatar regressa à mesma porta na rua, sem passar pelo exterior do escritório.
- O regresso ao Circuit dispara no instante em que os pés atravessam a soleira da receção. A rua mostra logo o avatar na posição onde ficou.

- O escritório local acompanha sessões interativas do Google Antigravity CLI e mostra as janelas de quota Gemini disponíveis, sem ler as conversas.
- O cartão Antigravity usa o «A» pixelizado do ecrã inicial do Antigravity CLI e tem contraste próprio em Dia e Noite.

### Removido

- A vista integrada do Circuit recebe o modo Dia/Noite do escritório que a abriu. Deixou de carregar uma segunda cópia do cliente para ler essa preferência.

- O escritório e a demonstração deixaram de carregar o modo de visita World e os antigos desenhadores de mobiliário, superfícies, ícones e ecrãs.

- Retirados a geometria e o envio de movimento da integração descontinuada, bem como as ligações e páginas obsoletas da galeria. A aplicação e o Circuit conservam o comportamento atual.

- Retirada a integração desligada com o Habblaud World. O escritório, o editor local de personagens e o BitBuddies Circuit mantêm-se.
- A aplicação deixa de publicar a prévia autónoma de arte herdada. O escritório e a galeria de identidade mantêm as suas vistas próprias.
- Removida a página antiga «Consola de oficina» (`identity/componentes/index.html`) e o respetivo botão «Estudos anteriores» da biblioteca de componentes partilhados.
- O estudo do bairro português do Vela deixa de aparecer na galeria de identidade do BitBuddies. O mundo partilhado do BitBuddies será definido de raiz.
- A galeria de identidade deixa de servir a prévia interativa dos três mapas e a respetiva prancha de animação. Os sprites aprovados e a prévia de anéis de seleção mantêm-se.
- A aplicação usa apenas os nomes BitBuddies para configuração, hooks e preferências.
- A documentação de entrada fica num único `README.md`. As traduções da aplicação mantêm-se.

### Alterado

- O escritório tem sete sons novos. O pedido de atenção sobe em duas notas, a conclusão soa a botão, e a porta do elevador tem trinco, roldanas e batente. A escrita alterna pressão e solta de tecla. No convívio distinguem-se a raquete, o ressalto na madeira e a máquina de arcade.
- A Central de Projetos usa a identidade Dia e Noite na lista de pastas e na área do primeiro pedido ao Codex. Mostra o ícone e o caminho do projeto selecionado. No telemóvel, «Voltar aos projetos» devolve o foco à pasta escolhida.
- Os estados de shell e os alertas de sala usam componentes próprios. O regresso a um separador pausado mantém o destino, o lugar e as interações pendentes de cada agente.
- O editor de personagens usa o elenco humano aprovado e conserva as peças guardadas. As reações de sala no escritório partilham a mesma leitura de cena para o chão, as luzes e os confetes.

- A prévia R09 guardada usa navegação, câmara e iluminação próprias e o elenco humano da galeria. A Rua-oficina e os dois novos troços funcionam sem o cliente nem o backend do Circuit.

- O Circuit usa o mesmo avatar aprovado na rua e no escritório. A câmara, os controlos, os percursos e o ciclo Dia/Noite da rua deixaram de depender do cliente herdado.

- As transições entre o escritório e o Circuit foram otimizadas: o minimapa usa agora uma camada dedicada leve em vez de gerar o mapa completo no primeiro frame, o escritório pausa a atualização da interface e dos snapshots enquanto o Circuit está aberto, o módulo do Circuit é pré-carregado em pausa, as placas dos telhados deixam de forçar layout a cada frame e a entrada pela porta própria envia o pedido de imediato.

- No Circuit, a entrada é sugerida junto à porta quando o avatar se aproxima. As portas rodam para dentro, os estores sobem e o indicador **E** substitui o botão de entrada flutuante. As visitas continuam a exigir autorização.

- «Voltar ao Circuit» aparece à direita do menu de ferramentas, com o mesmo contorno e tamanho. As subscrições ficam a meio do espaço entre a câmara e a posição habitual do menu. Quando aparece o regresso, só o menu se desloca.
- «Voltar ao Circuit» usa o ícone de porta com seta, que recua um píxel antes de regressar à rua.

- Os seletores de contexto de «O Meu Dia», «Timelapse», «Sala de revisão» (entrega e anexo) e «Replay de sessão» passaram a usar o dropdown R01 (`ChoiceMenu`) com opções dinâmicas, abertura para cima junto ao rodapé e fecho isolado com `Escape`. Os toggles `.ui-switch` e os botões `.ui-btn` / `.ui-btn--primary` receberam a afinação final da R01 (fundo desligado `--bitbuddies-color-background` e relevo inferior).
- Aplicada a identidade R01 (barra de scroll `attachScrollbar`, toggles `.ui-switch` em Gelo/INKEDJAPAN++ e feedback de pressão nos botões), R02 (`styleNativeSelect` nos selects da Sala de revisão, Replay de sessão e World; `.bb-field` no teleporte) e R03 (`PopupShell` `.bb-popup` em Entregas, Visualizador de anexos, Replay de sessão e janelas do World; moldura R03 nos popovers `.ui-popover`) a todo o escritório.
- Aplicada a identidade R02/R03 à caixa flutuante «Renomear sala» e a todos os campos de texto da interface (pesquisas, formulários, editor de personagem, permissões, pedidos e compositores), com superfície, contorno, foco animado e estado de erro coerentes em Dia e Noite.

- As quotas passam para ícones compactos junto ao menu no topo, com detalhes ao clicar. O Codex usa a nuvem com cursor animado e o Claude Code usa o Clawd a piscar os olhos.
- Os cartões de quota usam a paleta BitBuddies e revelam o consumo de 5 h e semanal com o Circuito 01. O impacto fica no ponto exato da barra preenchida e o X usa o ícone centrado da interface.

- Aplicados os controlos da R07. Os seletores segmentados partilham a placa de seleção, os cursores nativos usam a mesma pega e as tarefas distinguem progresso confirmado de trabalho em curso.
- A galeria de identidade deixa de apresentar o Arquivo histórico e os exemplos alternativos de componentes.

- O ecrã de arranque passa a usar o Toque 01. Os dois bits batem os punhos e «Bit» e «Buddies» marcam dois tempos assim que chega o primeiro estado, sem bloquear a entrada no escritório.

- O meu dia, o Histórico de sessões, a Central de Projetos, as Definições e a Ajuda abrem em janelas centradas da R03. A reprodução do dia usa a mesma moldura, ligeiramente mais acima, e mantém o mapa acessível.

- O estudo permanente do selo `01` e os exemplos atuais de ícones, componentes e mobiliário usam o elenco humano da galeria. Os estudos com robôs ficam identificados no arquivo histórico.

- O terminal e o histórico passam a carregar, filtrar e pesquisar conversas com uma implementação própria. O crachá dos subagentes ganha uma silhueta e marcas próprias, mantendo o cordão de contraste.

- O escritório tem novas rotinas de iluminação, avisos dos agentes e transições de elevador e portas. As entregas mantêm a consulta de anexos com a permissão de terminal e deixam de abrir ligações diretas quando essa permissão não está disponível.
- O calendário da demonstração volta a permitir escolher os dias anteriores. A reprodução do escritório mantém o formato das gravações existentes.
- Os testes e avisos dos três novos pacotes Claude foram atualizados. As permissões e a receção de mensagens mantêm a ativação opcional.

- No escritório, o `0` aparece na etiqueta do agente sob o rato e o `01` completo fica na etiqueta selecionada. Os distintivos das contas mantêm-se. Em português, a Doca, o Diário de bordo e o Boletim passam a chamar-se Circuito de bits, Fita de bits e Bit de chamada. A galeria conserva as prévias dos dois estados e do Tostão `01`.

- A galeria usa um catálogo próprio para as 46 peças de mobiliário e os 137 PNGs. A pesquisa da Doca funciona com dados de demonstração locais e o material herdado do Habblaud deixa de ser distribuído pela galeria.

- O letreiro do Jardim do Farol passa a ter dez letras brancas independentes numa encosta, com três focos noturnos. Ao anoitecer, o 01 à esquerda também se ilumina, com luz turquesa no 0 e azul fria no 1.

- A Doca e a Fita de bits partilham o rodapé com controlos independentes. A câmara fica centrada no topo e os cartões de utilização ficam centrados no rodapé, numa segunda linha quando a Fita precisa de mais espaço.
- O botão da Doca usa o mesmo fundo do Diário. Os contadores do escritório aparecem em sequência, sem desfocar a faixa do mapa entre os controlos da barra superior.

- A Doca usa a barra de scroll e os toggles BitBuddies. A Central de Projetos usa o dropdown da R01, pesquisa com ação de limpar e carregamento que mantém a lista anterior nas atualizações. Os selects de dia mantêm os controlos nativos com o acabamento da R02.

- O botão «Reproduzir o dia» usa o ícone de seta de recuo e reprodução a 16 px.

- O terminal atualiza só as linhas afetadas nos filtros «Tudo» e «Sem ferramentas». As prévias longas mantêm os caracteres completos, e as descrições de atividade mantêm agrupamentos e redirecionamentos no comando certo.

- A instalação Docker no Windows liga a ponte local automaticamente ao arrancar o contentor, inclusive pelo Docker Desktop, através de um assistente nativo sem consola.

- No Windows, `start-bitbuddies.cmd` permite iniciar o contentor existente e a ponte local com um duplo clique e abre o escritório no navegador.

- O instalador dos plugins do Claude Code aceita um catálogo Git. Numa instalação nova por Git, permissões e mensagens são opcionais. A migração e as atualizações mantêm os plugins que o utilizador desligou.

- O contentor volta a arrancar com o Docker se não tiver sido parado manualmente. Os comandos de arranque do BitBuddies iniciam também a ponte local em segundo plano, sem consola no Windows. A ponte termina quando o contentor para e não precisa de uma tarefa de início de sessão.

- A galeria de identidade mostra a paleta da interface em Dia e Noite, os seus papéis e um exemplo fictício da Doca, mantendo os recursos da marca e os estudos anteriores.

- O README principal abre com «Turno da noite», uma capa em pixel art animada com o 0 e o 1 a testar um circuito. A pose inicial funciona também como versão estática.

- O escritório e os testes do BitBuddies usam o motor local. Foi retirado o bundle do protótipo que recorria ao código do Habblaud.
- Os identificadores dos plugins de mensagens e permissões e as opções do instalador usam nomes ingleses. O instalador migra os dois IDs anteriores.

- O código usa inglês como idioma de origem. As preferências de idioma continuam disponíveis e o histórico de atividade reconhece os rótulos antigos.

- A Central Codex acompanha os arranques por projeto, carrega apenas a conversa selecionada quando há alterações e guarda as decisões de intervenção no Diário, no feed e no timelapse.
- O escritório acompanha sessões Codex com mais de 12 horas, reduz as leituras repetidas do histórico e reconhece o último fotograma de gravações grandes. As mensagens do Claude permanecem em fila até a sessão confirmar a entrega.
- A barra de controlos adapta-se à altura das linhas em telemóveis. A galeria de identidade passa a ter uma distribuição própria com as ligações ao inventário e às licenças corrigidas.

- As salas de projeto usam quatro famílias próprias do BitBuddies: Sala das Marés, Oficina da Cal, Arquivo de Cortiça e Estufa do Pátio. A combinação de planta, mobiliário, orientação e acabamento mantém-se associada ao projeto.

- Os manifestos dos três plugins do Claude Code identificam `johnnyzao` e apontam para o repositório `johnnyzao/bitbuddies`.

- As capturas saíram dos READMEs. O comando de captura do World guarda as imagens em `.runtime/screenshots/world`.

- Os espaços livres revelam cinco pátios sorteados por localização. As portas do corredor deixam os agentes sair nas pausas para observar as carpas, explorar a olaria, descansar na ramada, observar pelo telescópio ou jogar xadrez. Os acessos usam o mesmo lioz do passeio, que continua aberto quando uma sala ocupa o espaço.

- O escritório passa a chamar-se BitBuddies. O 0 gelo e o 1 INKEDJAPAN++ formam o logótipo, que roda de `01` para `10` e volta. A aplicação, a instalação e a página de entrada usam a nova marca e as assinaturas «Dois bits, um beat.» e «From bits to buddies.»

- A leitura dos registos reconhece perguntas estruturadas do Codex e comandos locais e recusas em blocos de texto do Claude Code.

- A galeria de identidade deixou de mostrar os seis robôs, as ligações às pranchas do elenco e o estudo do escritório. Os sprites continuam no arquivo de identidade.

- O ecrã do escritório vazio mostra uma ilustração própria do BitBuddies, com uma secretária de pinho, azulejos azuis e vista para o farol.

- O BitBuddies inicia com as animações ativas, incluindo na página de entrada e na galeria de identidade. Os controlos de pausa continuam disponíveis nas cenas que os oferecem.

- A paleta Farol atlântico, a luz do escritório e o céu das janelas acompanham a transição de Dia e Noite em 1,2 s.

- O Citroën Saxo branco de 1998, o Peugeot 206 GTI e o Toyota Supra Mk4 passam na Rua do Farol. As rodas acompanham o movimento dos seis carros.

- A televisão da Sala de Revisão tem moldura fina e vidro preto. O painel cresce a partir do televisor na parede com o mesmo gesto do quadro de notas e abre até 1440 × 810 px. A imagem ou a prévia HTML ocupa o ecrã, com os controlos de revisão nas margens. O clarão, a estática e a linha de fecho passam dentro do vidro, e o contorno claro aparece no fim da abertura.

- A televisão carrega automaticamente a prévia HTML da entrega. Duas capturas podem ser vistas em conjunto ou individualmente. Quando os anexos identificam o antes e o depois, a comparação mostra o antes em primeiro lugar.

- A Crista integrada em azul-petróleo passa a ser o símbolo do BitBuddies. O pestanejo acompanha a marca na barra superior, na Central de Projetos, no quadro da sala, na entrada, na galeria e no letreiro do escritório. Os ícones do navegador e da aplicação instalada usam a mesma Crista em repouso.

### Corrigido

- O diário Bit Tape mantém o ponto de leitura quando o rato sai da lista. O botão de novas entradas volta a seguir a atividade mais recente.

- O login e o registo do Circuit deixam de ficar à espera da leitura dos históricos do escritório quando a ponte do Codex consulta as aprovações.
- O X do Circuito de bits fica centrado em desktop e telemóvel. A Fita de bits, os agentes em espera e «Detalhes» das quotas passam a realçar o controlo sob o rato ou com foco de teclado. Na Central de projetos, o foco de «Voltar ao escritório» fica visível sobre a barra escura em Dia e Noite.
- Os marcadores da reprodução do dia continuam clicáveis com o Dock aberto, mesmo em ecrãs estreitos.
- Em «Novo agente», a lista de projetos não substitui a pasta que está a ser escrita. A lista aceita as setas do teclado.
- O terminal de consulta quebra linhas compridas sem scroll horizontal e mantém a distinção entre adições, remoções e erros.

- O avatar aparece na receção ao entrar no próprio escritório pela página autónoma do Circuit.

- No Circuito de bits, a borda direita da pesquisa fica alinhada com os cartões dos projetos, respeitando o espaço da barra de scroll.
- O campo de pesquisa do Dock mantém o ícone e o texto alinhados em janelas estreitas. Nomes de projeto longos deixam espaço para os indicadores das contas.
- As tabelas de «O meu dia» identificam cada hora e projeto com cabeçalhos de linha. O seletor e os filtros mantêm o foco ao mudar de vista.

- Na rua do Circuit, os avatares usam a sombra discreta do escritório em vez da base retangular.

- O escritório vazio abre com o Circuito de bits e a Fita de bits recolhidos, sem alterar as preferências. Em inglês, os painéis passam a chamar-se «Bit Circuit» e «Bit Tape».
- «Ver demonstração» abre o simulador interativo no navegador, sem adicionar agentes fictícios à instância do escritório. O regresso mantém a ligação de volta ao Circuit quando aplicável.
- Quando o Circuit já funciona no próprio escritório, o menu usa essa ligação em vez de abrir uma instância de ensaio noutra porta.
- O menu do escritório volta a abrir o Circuit na porta configurada quando os dois serviços correm separadamente.
- Fechar a caixa de ditado enquanto o navegador pede acesso ao microfone cancela a gravação. Um pedido que termine mais tarde já não inicia nem envia áudio.

- Um erro ao abrir uma sessão numa sala deixa de aparecer na ficha da sala seguinte.

- Ao alternar entre terminais interativos, as teclas que ainda aguardam envio ficam associadas à sessão onde foram escritas.

- Mudar o nome de uma sala não envia pedidos duplicados nem deixa uma resposta antiga substituir a edição atual.

- O aviso de atualização volta a reconhecer a versão aberta quando o navegador carrega a aplicação em módulos separados.

- A câmara já não recentra num agente depois de um gesto manual ou de uma mudança de seleção. As ligações diretas para agentes e entregas preservam os outros parâmetros da página.

- O Diário de bordo apresenta os nomes das ações no idioma escolhido, sem alterar os comandos ou os seus detalhes.

- As prévias HTML de projetos do BitBuddies podem ser abertas dentro da Sala de Revisão, com os estilos, imagens e controlos interativos da prévia. Também é possível abri-las num novo separador.

- Ao passar o rato sobre um agente, o BitBuddies mostra um anel pixelizado em azul-petróleo com dois degraus da Crista. O anel acompanha a paleta de Dia e Noite.


- A aplicação e o Circuit conservam os avisos que correspondem aos componentes adaptados ainda distribuídos.

- O resumo do escritório acompanha comandos do Codex e dos subagentes Claude Code, incluindo os que passam para segundo plano. A contagem acompanha o término e a expiração, mesmo quando o início já saiu da janela de leitura do registo.

- O Diário de bordo mostra as autorizações e recusas que o Codex confirma na Central de Projetos, incluindo as que continuam no arquivo local.
- O texto, o código e os botões de decisão dos cartões de aprovação têm mais contraste no tema Dia.
- As salas de Revisão e Planeamento usam o mesmo soalho da Sala Comum.

- Os passos e o progresso dos planos do Codex aparecem no painel da sala e do agente quando são registados nos formatos de sessão mais recentes.
- O indicador acompanha a moldura do quadro da Sala de Planeamento ao passar o rato ou focar com o teclado. A superfície mantém o mesmo tom quente durante a aproximação e com o quadro aberto.

- O símbolo BitBuddies na barra superior fica sem fundo e o botão da Doca usa o contorno dos restantes controlos. A Doca aberta destaca o ícone e o contorno.
- Os endereços web nas respostas dos agentes abrem num novo separador, mesmo quando aparecem sem um rótulo Markdown. Na Central de Projetos, as ligações do Codex abrem também ficheiros de código, citações com número de linha e prévias HTML com recursos da mesma pasta.

### Adicionado

- Dois agentes podem sentar-se na Sala de Revisão, ligar a televisão e conversar sobre o que veem. A cada sessão o ecrã sorteia entre a dança e o aceno do casal do Conta a Dois.

- O Diário de bordo reproduz os eventos de uma sessão, com seleção da gravação, pausa, navegação por evento e destaque das intervenções confirmadas.

- A consulta de versões estáveis do BitBuddies pode usar um canal GitHub privado com uma credencial de leitura guardada no servidor.

- Na Central de Projetos, cada projeto pode ter uma imagem própria. O Diário de bordo mostra o mesmo ícone junto ao nome do projeto, incluindo nos eventos anteriores. É possível repor a pasta genérica na Central.

- Uma entrega visual por rever pode juntar dois agentes na Sala de Revisão. Um apresenta no ecrã e o outro alterna entre assistir no banco e aproximar-se para ver um detalhe. O painel abre na entrega que está a ser apresentada.

- Na Sala de Planeamento, os agentes disponíveis fazem mini-reuniões à mesa ou trocam ideias de pé junto ao quadro. As conversas aparecem em balões no escritório.

- A demonstração interativa abre nas Definições e mantém até 12 sessões por omissão. Os botões na barra superior abrem uma aprovação ou uma pergunta simulada para experimentar a resposta no cartão do agente.
- A Sala de Planeamento fica a sul do corredor, com a entrada ao centro, luminárias e o quadro à direita. Ao clicar no quadro, a câmara aproxima-se e abre a superfície de notas adesivas, com a secção fixa Geral e outras secções guardadas no navegador.
- A Sala de Revisão fica a nascente da copa, com dois bancos, luminárias e um ecrã interativo para comparar capturas e abrir prévias das entregas. Uma luz âmbar junto à entrada indica entregas visuais por rever.

- A Doca mostra «Sem ação pendente» quando o agente está inativo e o fim da resposta do último turno concluído foi visto. A indicação desaparece quando começa outro turno ou há um pedido que requer intervenção.
- Escrever `$` numa conversa Codex da Central de Projetos abre um seletor com as skills ativas do projeto, incluindo as dos plugins. As setas percorrem a lista, Enter ou Tab insere a menção e o pedido envia a skill selecionada ao Codex.

### Removido

- A Central de Projetos deixou de limitar a oito os separadores Codex abertos em simultâneo.
- O BitBuddies serve um único escritório em `/`. O bairro português de demonstração fica disponível como referência em PNG na galeria de identidade.

### Alterado

- Os cartões de quota na barra superior mostram os sprites animados aprovados do Claude Code e do Codex, com as paletas próprias de cada produto em Dia e Noite.

- Os títulos, subtítulos e rótulos usam as fontes de marca do BitBuddies em todos os ecrãs, incluindo a Central de Projetos e o mapa.
- Na Central de Projetos, Enter envia a mensagem e Shift+Enter insere uma nova linha. O botão mostra «Enviar» desde a primeira mensagem.

- Os seletores da Central de Projetos usam a paleta Farol atlântico em Dia e Noite, com seta pixelizada, foco visível e realce da opção escolhida. Escape fecha o menu e devolve o foco ao seletor.

- As tabelas Markdown nas respostas dos agentes apresentam cabeçalhos, colunas alinhadas e separadores entre linhas. O texto ajusta-se à largura das células e mantém a formatação de código, links e ênfase.

- O projeto e o contentor aparecem como `bitbuddies` no Docker Desktop. O arranque mostra o endereço do BitBuddies com a porta publicada.

- Os agentes do escritório usam avatares humanos. A coleção de robôs, os prémios de descoberta e a estação de recarga saíram do escritório.

- O escritório e o Mundo abrem sempre com as animações ativas. A órbita de seleção, as transições e os ciclos dos sprites usam movimento completo.

- Os 34 controlos do inventário usam a iconografia pixel art Farol atlântico, com poses a 16 × 16 px, cores de Dia e Noite e feedback animado em ações como aproximar, seguir e restaurar.

- Os temas de Natal e Halloween usam seis decorações animadas da oficina atlântica, com paletas próprias de Dia e Noite.

- A espera, a mudança, a inatividade e a falha dos processos usam instrumentos da oficina do BitBuddies. Os contadores de 2 a 9 e 9+ aparecem nas chapas aprovadas, com algarismos maiores.

- A Dúvida e os gestos de Pedra, Papel e Tesoura usam a primeira arte pixelizada do BitBuddies. A Dúvida aparece quando um agente espera resposta a uma pergunta.

- Sono, Coração, Música, Ideia, Gota de suor, Estrela, Relâmpago, Conversa, Caixa, Aceno, Brilho e Troféu usam as figurinhas animadas da galeria do BitBuddies.

- Os agentes e subagentes do escritório usam o elenco humano do BitBuddies, com novos ciclos. Os subagentes usam um cartão com cordão amarelo lanterna ou azul atlântico, escolhido para contrastar com a roupa.
- O elenco humano usa os 40 nomes portugueses aprovados, também apresentados na prévia. As personagens com nome guardado no editor continuam a usar a sua personalização.
- Foram ajustados os tons de pele e três penteados nas aparências predefinidas do elenco humano.

- O BitBuddies segue o idioma do navegador ao abrir. Em Definições › Idioma, entre Sons e Dados, podes guardar uma escolha própria ou voltar à seleção automática.

- A primeira versão do BitBuddies é a `v1.0.0`. A consulta de atualizações requer um repositório de distribuição configurado.

- A pasta do projeto passa de `bitbuddies-rust` para `bitbuddies`.

- Os comandos de instalação, a preparação do Docker Compose, a configuração HTTPS e o plugin de permissões do Claude Code usam o binário Rust. Para comparar o comportamento entre versões, use o checkout Habblaud 1.0.3.

- O BitBuddies está dividida em `bitbuddies-backend/` e `bitbuddies-frontend/`. O arranque predefinido usa o servidor Rust para a API e para servir o cliente compilado.
- A identidade BitBuddies está aplicada ao escritório e ao acesso remoto, com a Crista, os temas Farol atlântico, o elenco, a Doca, o Diário de bordo, o Boletim e os Tostões. A galeria de identidade acompanha o cliente em `/identity/`.
- O saldo, os ganhos, o extrato, a ajuda e as animações usam o tostão Farol com Crista diretamente sobre a interface. As falas e o feed identificam os montantes em tostões.
- Ao ganhar tostões, um envelope pixel art comprime-se, solta o selo e revela a moeda e o valor acima do agente.
- A barra superior, a Doca, os detalhes de agentes, o Diário de bordo e os menus flutuantes deixam ver o mapa através de uma superfície baça em Dia e Noite.
- Os contadores de salas, agentes, shells e pedidos voltaram à barra superior, com os ícones do BitBuddies.
- O escritório usa as 46 peças do catálogo BitBuddies. O exterior usa a relva, as plantações, a calçada e a rua do Jardim do Farol, com a LaFerrari, o Porsche GT3 RS e o Lamborghini SVJ de perfil.
- A estrada, os passeios, os postes e o jardim prolongam-se até às margens da vista ao afastar ou arrastar a câmara.
- O caminho da passadeira contorna o edifício e liga às duas portas da receção na fachada norte. As portas abrem à passagem dos visitantes.
- O Jardim do Farol tem um letreiro BITBUDDIES junto à curva da receção, com a Crista e letras em relevo. Há mais três bancos ao longo do caminho.
- Os bancos junto à receção ficam paralelos ao caminho. Os focos do letreiro acendem ao anoitecer e têm falhas ocasionais, com intervalos aleatórios de 20 a 45 segundos.

### Adicionado

- O editor de personagens sorteia nomes portugueses comuns, tradicionais e raros, incluindo alcunhas. O nome sugerido fica em edição até ser guardado.

- O BitBuddies associa sessões Codex abertas em `Projects` aos projetos em que foram alterados ficheiros. As sessões com alterações em vários projetos continuam na sala geral e mostram os projetos detetados.
- A Central de Projetos abre na barra do escritório e lista as pastas diretamente dentro de `Projects`, incluindo as que ainda não têm sessões. As sessões de subpastas aparecem no projeto principal. A Central mostra o agente, o pedido em curso e o estado de cada sessão.
- A Central abre numa janela com projetos recentes, conversa e rascunhos por sessão. O primeiro pedido chama o agente ao escritório e a conversa pode ser retomada pelo mapa ou pela Doca. A caixa aceita ditado, imagens coladas e ficheiros nas conversas Codex iniciadas no BitBuddies. Os pedidos enviados enquanto o agente trabalha ficam na fila da sessão.
- Uma sessão Codex aberta na raiz de Projects passa para a sala do projeto quando o primeiro pedido o identifica de forma inequívoca. A sessão conserva o diretório de trabalho de origem.

- O Prédio antigo pode ser aberto a partir do escritório local. A sua Doca inclui a Central de Projetos e o Diário de bordo com arquivo persistente. As salas libertam o pavimento ao fechar e a copa e a receção têm pontos interativos de café e assento.

- A bridge Docker do host passou para Rust e pode ser executada a partir do binário, incluindo a entrega de mensagens, o arranque de agentes, o ditado e a leitura de ficheiros de entregas.
- O anúncio de endereços `.local` no macOS e no Linux pode correr no binário Rust, incluindo quando é instalado como serviço.
- Os hooks de comando do Codex e do Claude Code e a captura de quotas do statusline podem correr no binário Rust. Os instaladores aceitam `BITBUDDIES_INTEGRATION_BIN` para migrar os perfis existentes.

- Arranque experimental com servidor Rust para o cliente do Habblaud 1.0.3. Consulte o estado da migração no [guia do servidor Rust](docs/RUST-PORT.md).
- A demonstração do servidor Rust inclui pedidos interativos, conversa fictícia no terminal e histórico no painel Meu dia.
- A demonstração Rust inclui delegação, entradas e saídas, espera por shells, alterações de quota e eventos GitHub com festas e alarmes.
- O servidor Rust encerra e retoma sessões externas do Claude Code no Windows e em Linux após conferir a identidade do processo.

### Corrigido

- Na Central de Projetos, os botões passam para baixo do cabeçalho da sessão quando falta espaço ao lado, mantendo o nome e o caminho legíveis.

- Os nomes do elenco de personagens preservam os acentos e as cedilhas.
- As barras de deslocamento da Central de Projetos usam a paleta Farol Atlântico em Dia e Noite.
- Em Docker, o BitBuddies confirma as sessões do Claude Code através da bridge para retirar do escritório agentes que ficaram no registo após um corte de energia.
- A órbita das duas velas pode ser animada nas configurações do escritório. Os alertas de espera deixam de pulsar e o agente selecionado fica com a órbita das velas.
- O histórico Rust lista até 150 sessões, abre sessões antigas pelo endereço direto e mostra até 200 atividades no detalhe de cada agente.
- O terminal de consulta Rust mostra diffs de edição, assinala resultados cortados e acrescenta as novas mensagens quando a janela de 500 entradas avança.
- As Entregas Rust distinguem respostas provisórias de turnos concluídos, incluem as respostas entregues pelo Codex em code mode e seguem a formatação da referência.
- A consulta de atualizações Rust respeita o prazo da cache ao reiniciar e preserva a release quando o GitHub devolve HTTP 304.
- O servidor Rust lê as quotas locais do Claude Code e do Codex, acompanha Bash e Monitor e reconhece eventos GitHub de scripts compostos, MCP e resultados em segundo plano.
- O replay Rust grava alterações compatíveis com o Node e aplica as regras de compressão, tamanho e retenção. O painel Meu dia inclui tarefas concluídas, tokens e custo, e o editor preserva a personalização após reiniciar.
- No Windows, o servidor Rust repõe os modos da consola externa ao encerrar ou retomar uma sessão do Claude Code.
- No Linux, o servidor Rust recusa encerrar ou retomar uma sessão externa do Claude Code quando o instante exato de criação do processo difere do registo.
- O servidor Rust deteta sessões que aparecem depois do arranque num perfil existente indicado explicitamente.
- O arranque Rust em Docker inclui os recursos da identidade BitBuddies, aceita certificados HTTPS configurados no ambiente e preserva as sugestões de pastas Windows. O acesso remoto usa a capacidade `permissions` por omissão, como no servidor Node.
- As Entregas no Docker Desktop apresentam os ficheiros do projeto no Windows e abrem-nos através da bridge do host.
- No servidor Rust, responder a um pedido do Claude Code no terminal retira o pedido do escritório e impede uma segunda decisão pelo navegador.
- No servidor Rust, pedidos do Codex seguem o thread do subagente quando ele está no escritório e usam a conta para desempatar sessões com o mesmo ID.
