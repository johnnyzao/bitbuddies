# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

> [!IMPORTANT]
> **Em destaque · Avaliar os Dots no BitBuddies.** A OpenAI anunciou a chegada dos Dots à UE a 2 de dezembro de 2026. O primeiro ensaio é pedir uma revisão do Quinas pelo telemóvel e verificar se, ao regressar ao escritório, conseguimos identificar a sessão e encontrar o resultado. [Especificação e critérios de decisão](docs/DOTS.md)

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-SONS-ESCRITORIO | Renovar os sete sons do escritório | Primeira proposta rejeitada · preview por criar | Comparar a versão anterior e a versão gerada numa página HTML. A próxima versão só passa para o escritório depois de aprovação explícita. [Inventário e pedido da preview](#sons-do-escritório) |
| V2-DOTS | Avaliar um Dot na receção do escritório | Por experimentar | Confirmar a origem da sessão delegada ao Codex e avaliar a utilidade de um resumo na receção. [Especificação do ensaio](docs/DOTS.md) |
| V2-BITBUDDIES-WORLD | Desenhar o mundo partilhado BitBuddies Circuit | R09 aprovada · prova local de duas instâncias validada | **BitBuddies Circuit** é o nome aprovado, também na interface em português. As [R01](http://127.0.0.1:5896/) a [R05](http://127.0.0.1:5901/?view=rui) estabeleceram a Rua-oficina frontal, o motor de cidade, a ligação ao Rui, a vista geral, o minimapa e o percurso a pé. A [R06](http://127.0.0.1:5902/?view=map) aprovou dez blocos e 38 moradas. A [R07](http://127.0.0.1:5903/?view=map) acrescentou fachadas por lote, jardins e um [passeio ribeirinho](http://127.0.0.1:5903/?view=rio) com corrente, gaivotas e candeeiros sincronizados com Dia/Noite. A [R08](http://127.0.0.1:5904/?view=map) aplica o acabamento da Rua-oficina às fachadas dos dez blocos, partilha o mesmo desenho em todos os níveis de zoom e unifica o [pavimento na ligação ao Rui](http://127.0.0.1:5904/?view=ligacao). A [R09](http://127.0.0.1:5905/?view=crescimento) simula dois novos encaixes, com revelação do piso e das fachadas, sem mover a câmara nem interromper a caminhada. Fontes em `.runtime/previews/circuit-r09/`. O [estudo de crescimento](http://127.0.0.1:5901/CRESCIMENTO.md) antecede o catálogo de troços de três e quatro lotes. A [variante sem etiquetas](http://127.0.0.1:5906/?view=crescimento) mantém as moradas e a interação nas portas. A prévia original continua simulada. O [primeiro Circuit partilhado](#primeiro-circuit-partilhado) já sincroniza moradas, presença e movimento num ensaio separado. O ensaio não altera o cliente live nem reutiliza o estudo do Vela. |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-CLAUDE-CODE-ANTHROPIC | Validar o Claude Code com uma conta Anthropic | Futuro | O utilizador não tem conta Anthropic e usa o Claude Code com um MCP que dá acesso a modelos open source gratuitos. O mod de quota bitbuddies@bitbuddies já está ativo no perfil local do Windows. Este setup não fornece ao mod a quota de subscrição da Anthropic. Quando houver uma conta Anthropic com quota de 5 horas e semanal, validar manualmente num perfil e porta de teste se o cartão do BitBuddies recebe ambas as janelas e os horários de renovação após uma resposta real. Confirmar também permissões, entrega de mensagens, encerramento e retoma com o serviço Anthropic. |
| V2-CENTRAL-TODOS-AGENTES | Abrir sessões de todos os motores na Central de Projetos | Por planear | Alargar a Central de Projetos para permitir iniciar novas sessões de Codex, Claude Code e Antigravity CLI a partir da pasta escolhida, sem restringir o arranque apenas ao Codex/Antigravity. |

## Sons do escritório

O escritório tinha sete efeitos sintetizados no navegador, distribuídos por quatro categorias em **Definições → Sons**. A primeira renovação seguiu a direção «escritório tátil com apontamentos de videojogo nos alertas e no arcade». Foi gerada em Web Audio, exportada em WAV e chegou à instância local. O utilizador ouviu a proposta e rejeitou-a.

| Categoria | Som e evento | Antes | Depois · primeira proposta rejeitada |
| --- | --- | --- | --- |
| Alertas | `chime` · pedido de atenção | Campainha de duas notas em dó e sol, com um harmónico agudo | Duas lâminas afinadas em ré e lá, com a segunda nota mais longa |
| Alertas | `pop` · conclusão ou teste de volume | Deslize descendente em onda triangular | Clique e nota descendente a imitar um botão de baquelite |
| Teclado | `keys` · escrita dos agentes | Ruído filtrado em grupos de teclas, com velocidade e intensidade variáveis | Pressão, pancada abafada e retorno de cada tecla |
| Elevador | `elevator` · início da abertura da porta | Campainha de três parciais | Trinco, porta a deslizar, roldanas a abrandar e batente |
| Convívio | `pingpong` · pancada na raquete | Duas frequências agudas, com queda rápida de afinação | Estalo seco com duas ressonâncias agudas |
| Convívio | `table` · ressalto na mesa | Onda triangular curta, de 480 para 355 Hz | Toque mais grave e oco, com ressonância de madeira |
| Convívio | `arcade` · máquina em jogo | Três frases de três notas triangulares | Três frases de três notas com timbre de pulso |

O [inventário detalhado](docs/SONS.md) descreve os acionadores, as preferências e os estudos de som da galeria. A síntese original foi guardada localmente em `.runtime/office-audio-tactile/previous.ts`. Os WAV da primeira proposta estão em `.runtime/office-sounds/`.

**Próximo passo.** Criar uma preview responsiva e autónoma em `.runtime/previews/sons-escritorio/index.html`. Cada um dos sete sons deve ter dois controlos, **Antes** e **Depois**, alimentados pela síntese original e pelos WAV da primeira proposta. A indicação de proposta rejeitada deve ficar visível. Usar um volume comum, começar em silêncio e parar o som em curso quando se escolhe outro. Abrir a página no Chrome e entregar o link para o utilizador ouvir e indicar o que aprova ou quer rever. A escolha de sons para uma nova publicação fica pendente de aprovação explícita.

## Primeiro Circuit partilhado

Prova local implementada e validada com dois processos Rust independentes e duas páginas Chrome. A e B partilham a geometria das 38 moradas iniciais.

- **Em execução nesta máquina.** [Instância A](http://127.0.0.1:5911/circuit/) e [instância B](http://127.0.0.1:5912/circuit/) ligadas ao serviço local na porta 5910. Foram confirmados movimento e paragem, correção de posição, expiração da presença e conservação das moradas após reiniciar o serviço. O [guia do ensaio](circuit/README.md) descreve como reproduzir o teste e preparar a ligação LAN.
- **Contas Circuit.** Na primeira entrada, código de e-mail e nome de jogador. O serviço associa a morada à conta, não à instalação. As duas instâncias deste ensaio usam uma caixa de e-mail de teste local. O remetente real e o alojamento continuam por configurar. O escritório continua acessível sem conta.
- **Teste reservado para a instalação da 1.0.0.** Repetir a prova com B instalado noutro computador da rede. As verificações intermédias continuam com A e B no mesmo PC. O protocolo definitivo continua em aberto.

- **O que já existe.** O Circuit sincroniza moradas, movimento e presença por um serviço próprio. As visitas recebem uma projeção de leitura sem conversas, credenciais ou saídas de comandos.
- **Fronteira do ensaio.** Dois processos BitBuddies reais, em portas e diretórios de dados diferentes, ligam-se ao mesmo serviço Circuit local e explícito. Cada conta recebe um ID e uma morada estáveis num mapa fixo da R09. O serviço valida o movimento contra a geometria desse mapa e publica a presença e a posição dos dois avatares. Nesta fase sai só o mínimo para a rua. O conteúdo do escritório fica local.
- **Como se dá por concluída.** A e B veem os mesmos dois lotes, veem-se reciprocamente e veem o outro andar e parar. Um destino fora do pavimento é recusado ou corrigido. Quando A perde a ligação, B deixa de ver o avatar, mas mantém a sua morada. Ao religar, A recebe um snapshot sem avatares duplicados. Depois de reiniciar o serviço, ambos conservam as suas moradas.
- **Primeira visita só de leitura.** Ao entrar na rua, o membro fica visitável sem configurar permissões de visita. O serviço confirma a conta e a chegada à porta. A visita mostra os nomes reais das salas e projetos e o estado dos agentes, sem código, conversas ou terminal. Sem ligação do dono, a última lista de salas continua disponível e a atividade em direto desaparece.
- **Vista integrada e entrada própria.** O R09 abre na página normal do BitBuddies a partir de **Entrar no Circuit**. A porta da conta mostra o escritório que já estava aberto, mantendo a sessão, o canvas e as permissões locais. O avatar sai da rua e pode andar na receção e nas salas com as setas ou WASD. O movimento no interior fica local. Atravessar a porta da receção ou escolher **Voltar ao Circuit** devolve o avatar à mesma porta na rua, guardada em memória no serviço. As visitas continuam separadas.
- **Identidade na vista integrada.** O BitBuddies habitual pode usar a mesma autoridade de contas e moradas que o ensaio, através da ligação local protegida por HTTPS. O nome de jogador identifica o prédio no mapa, sem uma lista de moradas. A primeira entrada na rua em cada instalação informa quais os dados que passam a ficar visíveis na visita.
- **Pulso 01.** O utilizador aprovou a variante 03 de «Entre portas». Na vista integrada, a varredura de blocos cobre o ecrã antes de trocar a cena e inverte o sentido entre entrar e sair. O efeito de 620 ms usa a grelha de 320 × 180 px da prévia e mantém a mesma morada no regresso. [Implementação](bitbuddies-frontend/src/ui/circuit-transition.ts)
- **Crescimento partilhado.** O Circuit arranca com 18 das 38 moradas. A primeira atribuição em cada novo troço confirma a expansão no serviço. Quem está na rua vê o encaixe, o pavimento e as fachadas a aparecer. Ao voltar a ligar, os troços já abertos não repetem o efeito. Disponibilizar uma máquina de execução remota continua a ser opcional e independente do alojamento da rua.

Um servidor compatível com o protocolo legado reduziria as mudanças iniciais de transporte, mas herdaria as regras de conta, a geometria e contratos que o Circuit não precisa nesta prova. A proposta é manter uma fronteira Circuit separada, aproveitar os padrões de projeção e reconexão do legado e começar com o menor contrato para rua e presença.
