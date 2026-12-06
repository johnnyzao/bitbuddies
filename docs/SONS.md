# Sons do BitBuddies

## Inventário antes da renovação

O escritório tinha sete efeitos de síntese Web Audio, distribuídos por quatro categorias em **Definições → Sons**. Não havia ficheiros de áudio gravado nem música de fundo no cliente.

| Categoria | Som | Quando se ouvia | Timbre anterior |
| --- | --- | --- | --- |
| Alertas | `chime` | Um aviso pede a atenção do utilizador. É o único som elegível com o separador em segundo plano. | Senóides em lá (880 Hz) e mi (1318,5 Hz) em simultâneo, com ré (1174,7 Hz) 140 ms depois. Cauda de cerca de 1,1 s. |
| Alertas | `pop` | Aviso de sucesso, ativação do som ou teste de volume. | Uma onda triangular descia de 740 para 330 Hz em 80 ms. |
| Teclado | `keys` | Agentes sentados a escrever nas salas visíveis. A simulação pede grupos de duas a seis teclas. | Uma amostra de 60 ms de ruído, filtrada entre 1900 e 3400 Hz, repetia-se com variações de velocidade e intensidade. |
| Elevador | `elevator` | A porta começa a abrir. A posição do elevador determina o panorama e o volume. | Campainha de três parciais (784, 1568 e 2164 Hz), com uma cauda de cerca de 1,5 s. |
| Convívio | `pingpong` | A bola encontra a raquete durante uma troca visível. | Uma senóide de 60 ms, de 1250 para 880 Hz. |
| Convívio | `table` | A bola ressalta na mesa entre duas pancadas de raquete. | Uma senóide de 45 ms, de 760 para 520 Hz. |
| Convívio | `arcade` | Há uma partida em curso na máquina da zona de convívio visível. | Três notas em onda quadrada, espaçadas 55 ms e escolhidas ao acaso entre dó, mi, sol, lá e o dó superior, com filtro passa-baixo a 2600 Hz. |

Estes valores foram confirmados em 6 de dezembro de 2026 no bundle da imagem Docker `bitbuddies:live-a89dd757c887`, de 1 de dezembro. Era a única cópia da síntese original, porque o git e as releases só contêm a versão nova. A reconstrução está em `.runtime/office-audio-tactile/previous.ts`. A preview local Antes/Depois em `.runtime/previews/sons-escritorio/index.html` permite comparar as versões.

O som começa desligado. O volume inicial é de 60%. A mistura respeita o panorama da sala, o volume geral e as quatro preferências de categoria. O agendador limita as repetições em períodos de grande atividade.

Na galeria de identidade existem também dois estudos sonoros autónomos. A [animação dos Tostões](../identity/tostoes/motion.js) tem um toque ascendente de três notas e o [estudo de controlos R04](../identity/componentes/rounds/r04/preview.js) usa um deslize tonal para testar o volume. O áudio gravado durante o ditado é entrada do microfone.

Os eventos do escritório estão em [sound-cues.ts](../bitbuddies-frontend/src/world/sound-cues.ts) e [notify.ts](../bitbuddies-frontend/src/ui/notify.ts). As preferências e os limites de reprodução estão em [scheduler.ts](../bitbuddies-frontend/src/audio/scheduler.ts).

## Conjunto novo

> [!WARNING]
> O utilizador ouviu e rejeitou este conjunto. Foi substituído no código-fonte pela segunda proposta (**chiptune suave**).

A direção escolhida foi «escritório tátil com apontamentos de videojogo nos alertas e no arcade». O desenho sonoro foi criado de raiz em [synth.ts](../bitbuddies-frontend/src/audio/synth.ts) com osciladores, ruído determinístico e filtros Web Audio. O Astra participou na escolha dos timbres a partir dos sete eventos inventariados. Todos os sons são gerados localmente pelo navegador.

| Som | O que se ouve |
| --- | --- |
| Pedido de atenção | Duas lâminas afinadas em ré e lá. Há 150 ms entre as pancadas e a nota mais alta fica a soar. |
| Conclusão | Um botão de baquelite encaixa. Um clique abre o som e uma nota descendente acompanha o corpo do botão. |
| Teclado | Cada tecla tem uma pressão, uma pancada abafada e um ruído de retorno. O toque, a afinação e o intervalo variam ao escrever. |
| Elevador | Primeiro solta-se o trinco. Ouvem-se o atrito da porta e as roldanas a abrandar antes de tocar no batente. |
| Raquete | Estalo agudo e seco, com duas ressonâncias curtas. |
| Mesa | Pancada mais grave e oca. A madeira continua a vibrar um pouco depois do impacto. |
| Arcade | Três pequenas frases de três notas, com timbre de pulso e a segunda nota mais longa. |

Para ouvir os efeitos isolados, executar `node tools/render-office-sounds.mjs` com as dependências do projeto e o Google Chrome instalados. O comando renderiza as sete vozes do cliente em WAV mono a 48 kHz, à mesma escala de volume, em `.runtime/office-sounds/`. O ficheiro `bitbuddies.wav` contém os sete exemplos pela ordem desta tabela.

## Segunda proposta · chiptune suave (aprovada e implementada)

Em 6 de dezembro de 2026, o utilizador explicou porque rejeitou o conjunto anterior: soava sintético e barato, era seco e curto demais e não combinava com o pixel art. Escolheu a direção **chiptune suave**, sem o Astra, e aprovou a proposta depois de a ouvir na preview local de comparação em `.runtime/previews/sons-escritorio/index.html`. O conjunto foi integrado em [synth.ts](../bitbuddies-frontend/src/audio/synth.ts), com libertação dos nós de áudio no fim de cada nota, e ligado a um barramento de eco curto partilhado (`createEcho`) em [board.ts](../bitbuddies-frontend/src/audio/board.ts) (sem eco partilhado, como no render offline, cada som continua a criar o seu). A referência original da proposta mantém-se em `.runtime/office-audio-chiptune/proposal.ts`.

| Som | O que se ouve |
| --- | --- |
| Pedido de atenção | Sol e ré, como um chamamento. A segunda nota tem vibrato, sobre um triângulo uma oitava abaixo. |
| Conclusão | Arpejo rápido e ascendente em lá maior, mais baixo do que o pedido de atenção. |
| Teclado | Toque curto de ruído de consola com um pequeno «tic» tonal em cada tecla. |
| Elevador | Ding-dong de chegada em mi e dó, seguido da porta a abrir num sopro suave. |
| Raquete | Blip de pulso que desce rapidamente, com um estalido metálico. |
| Mesa | «Bonk» grave de triângulo, abaixo da raquete. |
| Arcade | Frases de quatro notas numa região mais grave, com baixo de triângulo e vibrato na última nota. |
