# Roteiro da experiência Axial Studio/SAMS para o BitBuddies

A sequência de robôs da referência pertence à landing SAMS. A versão recuperada no BitBuddies Legacy regista 15 momentos. O Estúdio experimental também ensaiou uma passagem inicial de contexto e uma demonstração Windows, que alargam o percurso a 17 momentos. O roteiro abaixo adapta a interação ao estúdio, ao elenco e à identidade do BitBuddies. [Landing SAMS](https://samsai.co/) · [Percurso recuperado](../../../../bitbuddies-legacy/docs/LANDING.md) · [Matriz do Estúdio](../../../../bitbuddies-legacy/docs/LANDING-STUDIO-PARITY.md)

## Como a experiência funciona

- **O scroll conduz a câmara.** Aproxima a bancada, muda a altura e revela os planos de profundidade. Ao subir a página, a câmara percorre o trajeto inverso.
- **Cada cena tem tempo próprio.** Quando a câmara chega, a personagem continua a atuar e o conteúdo do painel muda. Em «O trabalho», o BitBuddies já encena leitura, edição, testes e confirmação numa atuação local de 7,6 segundos. «Rever» repete esta atuação no mesmo enquadramento. O resumo fica disponível para leitura.
- **As interações mudam o estado local.** Abrir um detalhe devolve o foco ao cartão. Uma aprovação provoca uma reação com consequência visível. Um seletor escolhe a peça ou a personagem em cena.
- **A mesma história precisa de uma vista estática.** Sem WebGL, cada capítulo mantém o conteúdo principal, o detalhe e as ligações essenciais.

## Percurso, capítulo a capítulo

| Momento | Mecanismo da referência | Aplicação no BitBuddies |
| --- | --- | --- |
| Chegada | Uma entrada autónoma apresenta a equipa e prepara o primeiro movimento de câmara. | O BitBuddies aproxima-se no estúdio. A chamada para entrar fica à vista desde o início. |
| O contexto | No Estúdio experimental, uma nota passa da mão da personagem para uma leitura em HTML. | Uma nota com o pedido para rever a passagem liga a chegada à bancada da Latina. |
| O trabalho | O posto ganha cartões de comandos, ficheiros e resultados. É possível abrir um registo. | O terminal passa de leitura a edição e testes. O plano e o histórico têm profundidade, e a confirmação fica disponível para consulta. |
| As ferramentas | Uma composição de ferramentas acompanha a passagem. | Os cartões MCP existentes podem abrir exemplos ilustrativos das chamadas. |
| O plano | Uma agente conduz uma tarefa por etapas, preparando o pedido de decisão. | A sequência de notas de versão dá a perceber o que já aconteceu e o que depende do visitante. |
| A referência | A análise visual decompõe um estudo em componentes e apresenta variantes. | Uma referência própria do BitBuddies abre em enquadramento maior e permite comparar versões, com reprodução e pausa. |
| A pesquisa | Fontes lado a lado sustentam uma conclusão. | Abrir duas fontes ilustrativas ligadas à mesma tarefa e mostrar como a Latina chega à conclusão. |
| A tua decisão | Uma personagem pede autorização, a escolha provoca uma reação e a equipa retoma o trabalho. | Uma decisão autónoma com duas respostas e duas reações visíveis. O plano mostra a preparação, e esta cena mostra a consequência. |
| A equipa | A equipa reúne-se e a personagem escolhida responde com um gesto. | Apresentar os agentes BitBuddies e acionar saudações depois de chegarem à posição. |
| À tua maneira | Um seletor modifica a cor, os olhos e o acabamento. | Pré-visualizar combinações de aspeto e guardar a escolha no navegador. |
| O teu espaço | A sala representa o espaço de trabalho pessoal. | Mostrar o escritório BitBuddies e ligar a privacidade e o funcionamento local à versão Windows. |
| O mapa | A câmara sobe e torna visíveis os postos e as relações da equipa. | Usar a planta do BitBuddies, selecionar um posto e encenar uma entrega entre agentes. |
| O quadro | A escrita e o desenho progridem na superfície do cenário. | Passar do pedido ao esquema e à revisão, com pausa e avanço por etapa. |
| O estúdio | A equipa passa do brief a uma seleção de peças. | Abrir o brief e inspecionar resultados de demonstração com arte própria. |
| O browser | A demonstração coreografa escrita, cliques e passagem de controlo. | Uma sequência ilustrativa que permita avançar, pausar, rever e experimentar a entrega do controlo. |
| Windows | O percurso recuperado BitBuddies inclui uma demonstração Windows a seguir ao browser da referência. | Ligar a atuação à apresentação do produto em Windows e decidir se o percurso ganha com duas cenas ou com uma só. |
| Entrar no BitBuddies | A visita termina numa entrada para o produto. | Usar uma captura de demonstração do workspace e o destino real já ligado ao botão de entrada. |

## Ordem de implementação

1. **Consolidar a chegada ao posto.** Validar a atuação autónoma de «O trabalho» com quem vê a landing, ligar a nota de contexto e apertar a transição para «As ferramentas».
2. **Fechar o percurso de uma tarefa.** Dar interação às ferramentas, encenar «O plano» com um relógio local e criar «A referência» e «A pesquisa». A ligação de «A referência» passa da prancha existente para a cena interna quando esta estiver pronta.
3. **Encenar as decisões e a equipa.** Ligar a decisão a duas reações próprias. Depois montar equipa, personalização, apresentação local e mapa.
4. **Construir as demonstrações finais.** Usar a mesma estrutura de atuação e replay para quadro, estúdio e browser. Fechar com Windows e a entrada no workspace.

Cada lote fica demonstrável antes de começar o seguinte. Em cada cena, a verificação cobre parar sem scroll, rever sem mover a câmara, avançar antes do fim, regressar pelo scroll, usar teclado ou toque e abrir a vista estática. Os enquadramentos são conferidos em desktop e telemóvel, com atenção a colisões, oclusão do rosto e leitura dos painéis.

Os 17 momentos e as 18 verificações registadas dizem respeito ao Estúdio experimental anterior. A comparação direta arquivada observou oito estados por fonte e há gravações completas da versão recuperada. A afinação do ritmo e das geometrias desta landing é validada capítulo a capítulo. [Comparação direta](../../../../bitbuddies-legacy/docs/LANDING-DIRECTION.md) · [Relatório do Estúdio](../../../../bitbuddies-legacy/docs/evidence/landing-studio-polish/report.json) · [Percurso contínuo recuperado](../../../../bitbuddies-legacy/docs/evidence/landing-recovered/continuous/desktop/report.json)
