# Sons do BitBuddies

## Inventário antes da renovação

O escritório tinha sete efeitos de síntese Web Audio, distribuídos por quatro categorias em **Definições → Sons**. Não havia ficheiros de áudio gravado nem música de fundo no cliente.

| Categoria | Som | Quando se ouvia | Timbre anterior |
| --- | --- | --- | --- |
| Alertas | `chime` | Um aviso pede a atenção do utilizador. É o único som elegível com o separador em segundo plano. | Dó e sol em senóides, com um harmónico agudo. |
| Alertas | `pop` | Aviso de sucesso, ativação do som ou teste de volume. | Uma onda triangular descia de 740 para 414 Hz. |
| Teclado | `keys` | Agentes sentados a escrever nas salas visíveis. A simulação pede grupos de duas a seis teclas. | Uma amostra de ruído filtrado repetia-se com variações de velocidade e intensidade. |
| Elevador | `elevator` | A porta começa a abrir. A posição do elevador determina o panorama e o volume. | Campainha de três parciais, com uma cauda de cerca de 0,9 s. |
| Convívio | `pingpong` | A bola encontra a raquete durante uma troca visível. | Duas senóides agudas, com uma queda rápida de afinação. |
| Convívio | `table` | A bola ressalta na mesa entre duas pancadas de raquete. | Uma onda triangular curta, de 480 para 355 Hz. |
| Convívio | `arcade` | Há uma partida em curso na máquina da zona de convívio visível. | Três notas triangulares, escolhidas entre três frases. |

O som começa desligado. O volume inicial é de 60%. A mistura respeita o panorama da sala, o volume geral e as quatro preferências de categoria. O agendador limita as repetições em períodos de grande atividade.

Na galeria de identidade existem também dois estudos sonoros autónomos. A [animação dos Tostões](../identity/tostoes/motion.js) tem um toque ascendente de três notas e o [estudo de controlos R04](../identity/componentes/rounds/r04/preview.js) usa um deslize tonal para testar o volume. O áudio gravado durante o ditado é entrada do microfone.

Os eventos do escritório estão em [sound-cues.ts](../bitbuddies-frontend/src/world/sound-cues.ts) e [notify.ts](../bitbuddies-frontend/src/ui/notify.ts). As preferências e os limites de reprodução estão em [scheduler.ts](../bitbuddies-frontend/src/audio/scheduler.ts).

## Conjunto novo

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
