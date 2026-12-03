# BitBuddies · Ao teu comando · R04

Referência autónoma da R04 aplicada no escritório. Este HTML não lê nem grava as definições, o replay ou as tarefas reais. O único som é uma amostra local a pedido, sem reprodução automática. Abrir o [HTML](index.html) ou voltar à [biblioteca](../index.html).

- **Segmentos.** Dia/Noite e velocidade usam a mesma gramática. Escolhe com o rato ou com setas, Home e End. Mudar de velocidade atualiza o replay sem alterar a posição.
- **Sliders.** Volume em percentagem e posição em minutos e segundos usam a mesma calha. O controlo é nativo. A posição e o valor seguem o gesto imediatamente.
- **Progresso.** Conclui a quarta e a quinta tarefa e compara com «Sem tarefas». A barra distingue vazio, progresso e conclusão, sem avançar sozinha.

| Componente | Movimento |
| --- | --- |
| Segmentado | Estado imediato e placa em 150 ms. |
| Slider | Resposta direta durante o gesto. Só o número assenta em 105 ms a seguir. |
| Progresso real | Contagem imediata após confirmação e barra em 230 ms. |

A mesa permite reproduzir, pausar, recuar e rever a 1×, 0,5× ou 0,25×. O movimento mantém-se independentemente da preferência do Windows. Os recursos vêm da identidade BitBuddies, com as licenças de fonte incluídas.

Testes, a partir da raiz do projeto: `node --test identity/componentes/rounds/r04/model.test.cjs`.
