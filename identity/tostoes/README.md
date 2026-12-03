# Tostões

Os Tostões são a moeda de referência do BitBuddies. Usa-se **1 tostão** no singular e **tostões** no plural. A [prévia interativa](index.html) mostra a carteira de demonstração no escritório do BitBuddies.

A [comparação de variantes](adaptacao/index.html) põe a T01 lado a lado com **Farol com T** e **Farol com Crista** em Dia e Noite. [Direção e prompts do estudo](adaptacao/README.md)

## Arte da moeda

A [T01 refinada](tostao.png) é a arte aprovada no Quinas em 23/10/2026. O PNG transparente mantém a flor e o rebordo azuis, o fundo creme e o pequeno T no losango central. A cópia no BitBuddies é idêntica à original, com SHA-256 `bae8194a384401eca8b0e519fbada410e2b89b7c9fc7399508595cc63fd3e60e`. O [prompt e as referências da edição](PROMPT.md) acompanham o recurso.

O **Farol com Crista** é o tostão aprovado para o BitBuddies. A carteira usa uma redução do PNG aprovado e a galeria abre nesta variante. A T01 permanece disponível na comparação. A prancha mostra a redução a 15, 24 e 32 px com `image-rendering: auto`, conforme a decisão validada no Quinas. A imagem da moeda conserva a filtragem mesmo dentro de uma cena em pixel art.

## Animações

O **Envelope — O ordenado chegou** abre por defeito. É a proposta 03 aprovada no Quinas em 26/10/2026. **Salto — Pop de recompensa** e **Voo — Tostões para a carteira** são as propostas 01 e 02 da galeria original. O **Aviso Sinal** recupera a entrada do aviso usado no cliente do Quinas, com sinal vertical, abertura do painel e chegada escalonada da moeda e do valor.

| Efeito | Sequência da referência |
| --- | --- |
| Envelope | Preparação até 600 ms. Selo e aba entre 560 e 920 ms. Revelação e valor entre 760 e 1 440 ms. Sete moedas seguem para a carteira entre 2 000 e 4 110 ms. Saída entre 4 570 e 5 070 ms. O ciclo de inspeção dura 5,20 s. |
| Salto | A moeda baixa, comprime, estica na saída e assenta até 1 300 ms. Quatro moedas seguem em sequência a partir de 2 000 ms. |
| Voo | Nove moedas abrem em leque a partir de 1 150 ms e convergem no ícone da carteira. |
| Aviso Sinal | Entrada de 820 ms, com sinal, painel, moeda, título, valor e texto. A barra mostra os dez segundos de leitura da referência. |

Os três estudos usam [rewards.js](rewards.js). O aviso conserva os seus [keyframes](signal.js). A prévia usa os recursos do BitBuddies para a Crista, o escritório, a tipografia e a paleta Dia/Noite. O destino do voo é o centro do ícone da carteira, recalculado quando a cena muda de tamanho.

É possível pausar, repetir, mudar a velocidade e recuar na linha do tempo. Os estudos permitem alternar antecipação, partículas e voo. A opção «Movimento reduzido» mostra de imediato o valor e o saldo na galeria. O toque sintetizado da galeria é opcional e começa desligado.

## Proveniência e âmbito

Origem no repositório Quinas, revisão `e8038022a2e7`.

- Arte e decisão da moeda em `docs/Identity/TOSTOES.md` e `docs/Identity/tostoes/`.
- Galeria, aprovação, timing e verificação de origem em `docs/Identity/MOTION.md` e `docs/Identity/motion/recompensas-03/`.
- Aviso no cliente em `apps/client/src/components/purse/EarningsRewardView.tsx` e `apps/client/src/components/notification-center/NoticeArrival.ts`.

## Envelope no escritório

Os +50 e +2 000 da galeria são valores de demonstração. No escritório, o [envelope junto ao agente](../../bitbuddies-frontend/src/art/coin-reward.ts) usa o montante confirmado pela carteira para tarefas, pedidos, entregas e apostas pagas.

A versão pixel art criada pelo GPT-6.2 Astra foi aprovada a partir da prévia «Envelope de Tostões» com +5. O ritmo usa como referência os ciclos `jump` e `emote` do catálogo Universal LPC. O desenho do envelope é do BitBuddies.

O envelope comprime-se, o selo solta-se a partir de 380 ms e a moeda Farol com Crista emerge por trás da dobra a partir de 540 ms. O valor entra aos 740 ms e o efeito termina aos 1 900 ms. A grelha nativa é ampliada em passos inteiros com o zoom. A carteira fornece o valor de cada ganho, que é desenhado com os mesmos dígitos pixel art.
