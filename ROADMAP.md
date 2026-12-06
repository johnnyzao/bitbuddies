# BitBuddies · Roadmap

Este roadmap acompanha o BitBuddies na pasta `bitbuddies`.

> [!IMPORTANT]
> **Em destaque · Avaliar os Dots no BitBuddies.** A OpenAI anunciou a chegada dos Dots à UE a 2 de dezembro de 2026. O primeiro ensaio é pedir uma revisão do Quinas pelo telemóvel e verificar se, ao regressar ao escritório, conseguimos identificar a sessão e encontrar o resultado. [Especificação e critérios de decisão](docs/DOTS.md)

> [!NOTE]
> **README em dia.** Quando uma tarefa altera algo que o [README](README.md) descreve ou mostra (texto, tabelas ou capturas), a tarefa só fica concluída depois de o README ser atualizado. Por exemplo, se a aparência da Sala ou da Central de Inteligência mudar, substituir a captura `docs/images/readme/inteligencia.png` e rever a descrição da secção «Sala de Inteligência».

## Tarefas do BitBuddies

| ID | Trabalho | Estado | Notas |
| --- | --- | --- | --- |
| V2-MAYA-RYBO | Adicionar a Maya e o Rybo ao escritório | Concluída · verificada no live local (5847) | Os dois cães estão presentes em todos os escritórios jogáveis, com rotinas próprias e interações espontâneas com agentes em pausa. As visitas do Circuit não mudaram. [Entrega e verificação](#maya-e-rybo-no-escritório) |
| V2-SONS-ESCRITORIO | Renovar os sete sons do escritório | Publicada na live · por confirmar a ouvir no escritório | Segunda proposta (**chiptune suave**) aprovada pelo utilizador, integrada em [`synth.ts`](bitbuddies-frontend/src/audio/synth.ts) com barramento de eco partilhado (`createEcho`) em [`board.ts`](bitbuddies-frontend/src/audio/board.ts) e publicada na instância live (`5847`). Falta ouvir os sons no escritório real. [Inventário e detalhe](#sons-do-escritório) |
| V2-DOTS | Avaliar um Dot na receção do escritório | Por experimentar | Confirmar a origem da sessão delegada ao Codex e avaliar a utilidade de um resumo na receção. [Especificação do ensaio](docs/DOTS.md) |
| V2-CIRCUIT-ROUPA-AVATAR | Mostrar a roupa equipada no próprio avatar no Circuit | Resolvido · verificado na live (5847) | Depois de equipar a roupa, o jogador não a via no seu próprio avatar no Circuit. **Causa:** a rua publicada é um bundle autónomo com a sua própria cópia do estado do jogador ([`vite.config.ts`](bitbuddies-frontend/vite.config.ts)). O Vestuário gravava o visual na cópia do escritório e o evento `storage` não chega ao mesmo separador. Além disso, escolher um conjunto guardado só mudava a pré-visualização, apesar de anunciar «Conjunto vestido». **Correção:** as cópias sincronizam-se pelo evento `bitbuddies:player-appearance` ([`circuit-player.ts`](bitbuddies-frontend/src/art/character/circuit-player.ts)). O utilizador decidiu que escolher um conjunto o veste logo. O teste de regressão simula as duas cópias. |
| V2-CENTRAL-INTELIGENCIA-POLIMENTO | Polir a Central de Inteligência e a entrada na sala | Por fazer | Melhorar a animação de zoom ao entrar na Sala de Inteligência, aumentar a dimensão da Central de Inteligência ao abrir, renovar o ícone e refinar todo o interior (fontes da identidade BitBuddies, componentes partilhados e acabamento visual). No fim, atualizar a captura e a secção «Sala de Inteligência» do [README](README.md#️-sala-de-inteligência). |
| V2-AGENTE-DISPENSAR | Adicionar ação «Dispensar» na ficha do agente | Feito | Botão «Dispensar» (variante C com ícone 16 × 16 px todo vermelho e confirmação inline em 2 cliques) adicionado junto de «Seguir» e «Centrar» na ficha do agente, ligado a `POST /api/agents/{id}/dismiss` (persiste a dispensa para Antigravity, Codex e Claude Code, encerra PTY/processo quando aplicável e só reabre com nova atividade pelo Histórico ou `resume`). |
| V2-CIRCUITO-ICONES-ESTADO | Alinhar os ícones de estado do Circuito de bits com a identidade | À espera da revisão do inventário | O inventário de 6 de dezembro de 2026 reúne os sinais atuais de cada linha: seis pontos de presença em CSS, 21 emoji gravados pelo backend na linha de atividade e cores soltas nos tons e no texto. Só o turno concluído usa um ícone aprovado (o selo «concluído» carimbado). Trabalhar a substituição dos emoji por ícones pixel de 16 × 16 px, desenhados a partir dos estados aprovados, e rever as cores repetidas do ponto de presença. Relacionado com V2-INDICADORES-BOLINHAS. [Inventário](identity/icones/estados-circuito.html) |
| V2-CLAUDE-CODE-MACOS | Suportar sessões externas do Claude Code em macOS | Futuro | Implementar e verificar num Mac o encerramento e a retoma de uma sessão externa de teste. Validar a identidade do processo, a recusa de registos desatualizados e a continuação do mesmo histórico. |
| V2-CLAUDE-CODE-ANTHROPIC | Validar o Claude Code com uma conta Anthropic | Futuro | O utilizador não tem conta Anthropic e usa o Claude Code com um MCP que dá acesso a modelos open source gratuitos. O mod de quota bitbuddies@bitbuddies já está ativo no perfil local do Windows. Este setup não fornece ao mod a quota de subscrição da Anthropic. Quando houver uma conta Anthropic com quota de 5 horas e semanal, validar manualmente num perfil e porta de teste se o cartão do BitBuddies recebe ambas as janelas e os horários de renovação após uma resposta real. Confirmar também permissões, entrega de mensagens, encerramento e retoma com o serviço Anthropic. |

## Maya e Rybo no escritório

**V2-MAYA-RYBO · concluída em 6 de dezembro de 2026.** A Maya 03 e o Rybo 05 usam todas as animações aprovadas da ronda 3, incluindo **V5 · Olhos fechados** para a barriga para o ar. A escala final é 20% inferior à da primeira instalação. A sombra acompanha os pontos de apoio das patas, e a passada é sincronizada com a distância percorrida.

Os dois cães passeiam, sentam-se e deitam-se em pontos livres, mesmo quando não há agentes. Podem receber comida, pedir festas e ladrar junto de agentes em pausa. As interações são espontâneas e não interferem com as sessões. As visitas do Circuit e o replay permanecem inalterados.

A entrega foi verificada no Chrome na instância live local (5847), com os dois cães desenhados a partir dos atlas finais. Os testes cobrem a conservação dos atlas, as rotinas, os apoios e a interrupção das interações quando o agente retoma o trabalho. [Regras do escritório](identity/docs/design/ESCRITORIO.md) · [Pranchas e proveniência](identity/assets/agents/concept/maya-rybo/README.md).

## Sons do escritório

O escritório tinha sete efeitos sintetizados no navegador, distribuídos por quatro categorias em **Definições → Sons**. A primeira renovação seguiu a direção «escritório tátil com apontamentos de videojogo nos alertas e no arcade». Foi gerada em Web Audio, exportada em WAV e chegou à instância local. O utilizador ouviu a proposta e rejeitou-a.

| Categoria | Som e evento | Antes | Depois · primeira proposta rejeitada |
| --- | --- | --- | --- |
| Alertas | `chime` · pedido de atenção | Lá e mi em simultâneo, com ré 140 ms depois, em senóides; cauda de cerca de 1,1 s | Duas lâminas afinadas em ré e lá, com a segunda nota mais longa |
| Alertas | `pop` · conclusão ou teste de volume | Onda triangular que desce de 740 para 330 Hz | Clique e nota descendente a imitar um botão de baquelite |
| Teclado | `keys` · escrita dos agentes | Ruído filtrado entre 1900 e 3400 Hz em grupos de teclas, com velocidade e intensidade variáveis | Pressão, pancada abafada e retorno de cada tecla |
| Elevador | `elevator` · início da abertura da porta | Campainha de três parciais (784, 1568 e 2164 Hz), com cauda de cerca de 1,5 s | Trinco, porta a deslizar, roldanas a abrandar e batente |
| Convívio | `pingpong` · pancada na raquete | Uma senóide curta, de 1250 para 880 Hz | Estalo seco com duas ressonâncias agudas |
| Convívio | `table` · ressalto na mesa | Uma senóide muito curta, de 760 para 520 Hz | Toque mais grave e oco, com ressonância de madeira |
| Convívio | `arcade` · máquina em jogo | Três notas em onda quadrada, escolhidas ao acaso numa escala pentatónica, com filtro passa-baixo | Três frases de três notas com timbre de pulso |

Em 6 de dezembro de 2026, uma revisão de todo o projeto confirmou que são sete sons e que não existem ficheiros de áudio. Corrigiu também a coluna «Antes», que estava errada em cinco dos sete sons. O `synth.ts` anterior, no git e em todas as cópias de release, era a proposta rejeitada. A síntese original só sobrevivia no bundle da imagem Docker `bitbuddies:live-a89dd757c887`, de 1 de dezembro, e foi reconstruída em `.runtime/office-audio-tactile/previous.ts`. O [inventário detalhado](docs/SONS.md) descreve os acionadores, as preferências e os estudos de som da galeria.

**Segunda proposta (aprovada e implementada).** Ao rever a comparação, o utilizador explicou porque rejeitou a primeira proposta. Os sons soavam sintéticos e baratos, eram secos e curtos demais e não combinavam com o pixel art. Escolheu a direção **chiptune suave** e pediu que o Astra não fosse usado. A proposta usa vozes de consola 16-bit: pulso e triângulo em degraus, com os harmónicos limitados e suavizados, e ruído LFSR. Junta um eco curto filtrado e vibrato nas notas longas. A preview de comparação em `.runtime/previews/sons-escritorio/` (`node server.cjs`) permitiu comparar original, proposta rejeitada e nova versão a volume comum. Em 6 de dezembro de 2026, o utilizador aprovou o conjunto **chiptune suave**, que foi integrado em [`bitbuddies-frontend/src/audio/synth.ts`](bitbuddies-frontend/src/audio/synth.ts) com libertação dos nós no fim de cada nota e barramento de eco partilhado (`createEcho`) em [`bitbuddies-frontend/src/audio/board.ts`](bitbuddies-frontend/src/audio/board.ts) (mantendo eco por som quando não é passado um barramento partilhado, como no render offline). **Próximo passo:** ouvir e confirmar os novos sons no escritório real (`http://127.0.0.1:5847/`).
