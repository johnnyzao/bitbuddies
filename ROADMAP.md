# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

## Central de Inteligência no Centro de chats

Decisão de 12 de dezembro de 2026 · **Implementado na 5847. Validação com motores reais em aberto.** Integrar a Central de Inteligência no Centro de chats e retirar a interface separada. A Sala de Inteligência mantém a disposição atual. A conversa com o orquestrador continua no mesmo chat, mesmo quando muda o agente que assume esse papel.

| ID | Entrega | Critério de aceitação |
| --- | --- | --- |
| INT-01 | Unificar os acessos | Na barra lateral do Centro de chats, a **Central de Inteligência** fica imediatamente acima da **Central de Projetos**. Os atalhos da sala, do escritório e da Central de Projetos abrem esta mesma entrada. |
| INT-02 | Formar a equipa no painel central | Ao abrir a Central para formar uma equipa, aparecem os rolos da máquina de slots. O botão dourado «Sortear» sorteia cinco personagens livres de cada vez. O utilizador escolhe o projeto, os participantes, o orquestrador e o motor, modelo e esforço de cada sessão. |
| INT-03 | Conversar com o orquestrador | Ao enviar o primeiro pedido, o painel central passa a mostrar a conversa normal com o orquestrador. No cabeçalho, no lugar das etiquetas «Agente principal» e «Subagente», aparece **«Orquestrador»** numa etiqueta amarela de categoria lendária. As mensagens internas da equipa continuam acessíveis em separado. |
| INT-04 | Garantir todas as funcionalidades do chat | Reutilizar o mesmo chat e os mesmos controlos das restantes conversas. Validar todas as funcionalidades disponíveis, incluindo histórico, anexos, fila de mensagens, aprovações, terminal e pré-visualizações. As melhorias futuras do chat também chegam à Central. |
| INT-05 | Passar o trabalho automaticamente por sessão | Quando a soma dos tokens de entrada e saída de uma sessão atinge o limite configurado em **Passar trabalho** (5 milhões por predefinição), o agente levanta-se e cede o lugar a outro. O sucessor assume a mesma função numa nova sessão e retoma o trabalho sem pedir confirmação da troca. A regra aplica-se a cada participante, incluindo o orquestrador. |

**Verificação de 12 de dezembro de 2026**

- **INT-02 · Direção aprovada a 12 de dezembro de 2026.** A referência é a [proposta 03 · Suspense](.runtime/previews/sorteio-equipa-752a/index.html#suspense). As cinco janelas partilham a vista noturna do escritório. Os rolos travam das pontas para o centro, com a última paragem aos 2,48 s. Clicar numa personagem fixa-a para o próximo sorteio, com o motor, modelo, esforço e papel escolhidos. O botão dourado tem uma estrela em rotação. O cenário e a estrela são desenhados por código e o elenco usa as poses humanas do escritório.
- **INT-01 a INT-03.** A sala, o menu do escritório e a Central de Projetos abrem a [mesma entrada no Centro de chats](http://127.0.0.1:5847/?view=chat&intelligence=1). O Chrome confirmou o regresso ao separador existente. Em 390 e 1440 px, o ensaio com sessões simuladas cobriu o sorteio, a escolha de orquestrador, a primeira mensagem, a consulta das mensagens internas e a continuação da conversa. A lista real de projetos, os cinco candidatos e os controlos de modelo e esforço foram verificados sem lançar sessões.
- **INT-04.** A conversa usa o painel, o compositor e os controlos de sessão do chat. O histórico público e o rascunho pertencem à equipa. No cliente live com respostas simuladas, uma troca de orquestrador preservou a autoria, o rascunho e uma imagem. O seguimento entrou uma vez na fila. O servidor aceita até oito pedidos em espera. Com sessões Codex reais num escritório isolado, o participante leu o ficheiro no terminal e o pedido em fila com imagem foi entregue uma vez. Uma pré-visualização de teste continuou aberta, com o rascunho e o anexo por enviar, depois de mudarem o agente e o orquestrador. O servidor registou a recusa de um pedido de autorização injetado no ensaio. A pergunta nativa `request_user_input_async` não apareceu no chat. Falta validar o percurso nativo completo das perguntas e aprovações.
- **INT-05.** A equipa lê o limite de **Passar trabalho** quando é formada. O servidor verifica a soma de entrada e saída entre fases e no fim de cada turno. Só entrega o lugar depois de o sucessor confirmar a receção do objetivo e do resumo. Uma aprovação pendente adia a troca. O ensaio Rust cobriu o bloqueio por aprovação e a fila. Com o limite de teste de 30 mil tokens, primeiro mudou o participante e depois o orquestrador. A resposta manteve o valor e a cor lidos no ficheiro. O Circuito de Bits e o chat apresentam o orquestrador seguido dos agentes e atualizam os nomes e os retratos quando há uma troca. Contagens que cheguem mais tarde são revistas na fase seguinte. A mesa continua em memória até ser libertada ou o servidor reiniciar.

**Teste de continuidade com motores reais.** Com uma tarefa em curso, atingir o limite primeiro num participante e depois no orquestrador. Em cada troca, verificar que só muda o agente em causa, que o sucessor recebe o objetivo, as decisões, os resultados e o trabalho pendente e que nenhuma tarefa se repete. O utilizador continua a escrever no mesmo chat, com o histórico intacto. A troca é automática e mantém as aprovações pendentes das ações da equipa.

## Central de Projetos

Direção aprovada a 11 de dezembro de 2026. A Central combina a organização por grupos e a densidade de informação do GitLab com a identidade BitBuddies em Dia e Noite. A árvore mantém-se à esquerda e a área principal alterna entre galeria, lista, árvore e detalhe. A Central associa pastas aos repositórios pela origem Git. O quadro pessoal é local ao navegador e a delegação abre um rascunho no Centro de chats para revisão. [Integração e limites](docs/RUST-PORT.md#central-de-projetos).

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-CHAT-AVISO-CONCLUSAO | Ver na vista do chat quais os agentes que acabaram de trabalhar e estão à espera de resposta | Implementado e verificado | O sino começa desligado. Lista respostas concluídas por ler e abre cada conversa. O aviso sonoro é opcional e respeita as definições de som do escritório. Em telemóvel, o botão Sessões pisca quando a barra lateral está fechada. |
| V2-CHAT-ULTIMA-LINHA | Corrigir o corte da última linha de mensagens longas na caixa de novo chat | Implementado e verificado | O campo mantém a última linha acima dos controlos. O ensaio em Chrome a 390 e 1200 px cobriu colagem, escrita, deslocamento até ao fim e abertura de uma conversa pelo sino. |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-SERVIDOR-REMOTO | Circuit · Aceder ao escritório de outra máquina e alojá-lo num servidor | Fase 1 implementada · Fases 2 e 3 verificadas em laboratório | O acesso de dono usa a conta Circuit ligada localmente, sem palavra-passe separada. Próximo ensaio no segundo PC com agentes reais. Piloto pessoal só com Codex. [Validações e próximos passos](#v2-servidor-remoto--escritório-remoto-e-alojado) |

## V2-SERVIDOR-REMOTO · Escritório remoto e alojado

- **Fase 1 · acesso remoto.** Acesso de dono com HTTPS ou túnel, previews estáticas e de servidor por proxy, links ligados ao navegador autenticado e ações de host adaptadas. O segundo Windows já confirmou ligação e login na LAN. Falta o dono repetir o fluxo completo de outra máquina por HTTPS e SSH, com agentes reais, terminal, ficheiros, Circuit e previews com atualização. A live 5847 mantém-se local.
- **Fase 2 · executores.** Piloto Codex com perfil próprio por executor, seleção de máquina, encaminhamento de chat, terminal, entregas e preview, e revogação por executor. O laboratório confirmou isolamento e falha sem redirecionamento. Falta a aceitação com dois executores reais e confirmação do consumo na conta correta. Claude Code e Antigravity continuam desligados no modo pessoal até a credencial do executor estar garantida em todos os caminhos.
- **Fase 3 · alojamento.** Contentores e estado separados, SSO com identidades de teste, Circuit privado e cópia/importação do estado e dos históricos Codex verificados em laboratório. Falta escolher servidor e fornecedor SSO, verificar com contas reais, migrar uma cópia real de ida e volta e medir duas builds representativas em paralelo.

[Guião do segundo computador](docs/RUST-PORT.md#ensaio-a-partir-de-outro-computador) · [Piloto alojado e limites](docs/ESCRITORIO-ALOJADO.md) · [Histórico, decisões e ensaios](docs/HISTORICO-PREVIEWS-E-ESCRITORIO-REMOTO.md#v2-servidor-remoto--escritório-remoto-e-alojado)
