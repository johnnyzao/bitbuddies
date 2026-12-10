# Passagem de Turno

No escritório local, abre a Passagem de Turno no balcão da Receção ou em Mais ferramentas. O período é contado desde a última consulta bem-sucedida naquele navegador e com o mesmo filtro de contas. Na primeira abertura são usadas as últimas 24 horas dos registos disponíveis. O BitBuddies não deteta se estás no computador, não pausa os agentes e não inicia sessões.

- **Precisa de ti.** Mostra os pedidos e sessões que ainda esperam uma resposta, mesmo que já estivessem pendentes na consulta anterior. Os atalhos abrem o cartão existente ou a sessão. A Passagem de Turno não aprova nem envia respostas.
- **Resumo por projeto.** Mostra a última atividade disponível por sessão e as entregas registadas no período. Quando existe uma ligação, podes abrir a sessão no escritório ou ler a entrega original. A síntese é feita a partir dos registos já disponíveis no escritório e não é um arquivo completo.
- **Validação.** Um turno concluído ou uma entrega não provam que o resultado foi validado. A primeira versão não classifica testes como feitos nem como em falta sem uma fonte específica para o confirmar.

O modo de demonstração usa eventos simulados e não atualiza a última consulta do escritório real. Os pedidos continuam sujeitos às permissões e à validade do fluxo original.

## Passar o trabalho a uma sessão nova

Esta ação vive no escritório, num sinal por cima do próprio agente, sem atalhos nem avisos na Receção. O limite inicial é 400 000 tokens acumulados de entrada e saída, com a leitura de cache contabilizada quando o motor a distingue. Em **Definições → Passar trabalho**, podes alterar o limite neste navegador. O limite é do BitBuddies e não depende da subscrição nem da janela de contexto do modelo.

O sinal **Estou cansado…** é uma folha azul que dá o mesmo salto curto dos avisos do escritório e fica a pulsar. Se houver também um pedido de aprovação, os dois sinais aparecem separados. Carrega na folha para abrir o chat e rever o texto. O rascunho usa o último pedido, a última resposta disponível e os ficheiros registados como alterados. Podes substituir tudo. Só **Passar trabalho** envia o texto revisto para uma sessão nova do mesmo motor no mesmo projeto, usando a configuração de lançamento do escritório. A animação começa depois de o escritório identificar a sessão de destino e não bloqueia o trabalho. A sessão de origem continua disponível. **Continuar nesta sessão** retira o sinal daquele agente neste navegador e não lança outra sessão.

No Codex e no Claude Code, o BitBuddies usa os totais já lidos por sessão. No Antigravity (`agy`), soma os registos de resposta do modelo no transcript nativo, tanto para sessões externas como para sessões ACP. Sem contagem disponível, o BitBuddies não estima os tokens. Uma revisão não envia mensagens nem altera permissões. Se a nova sessão não puder ser confirmada, consulta a lista de conversas. O BitBuddies não relança automaticamente um pedido incerto.

Se o trabalho já terminou, usa **Dispensar** ao lado de **Passar trabalho** e confirma. O agente sai do escritório sem encaminhar o rascunho nem abrir outra sessão. Podes reabrir a conversa no histórico.

## Cruzar trabalho entre agentes

Na ficha de um agente do projeto, escolhe **Registar objetivo** e indica a revisão e as verificações que faltam. Podes associar a entrega com a recomendação. Em cada verificação, **Registar resultado** pede a entrega do projeto que contém o resultado, a revisão efetivamente testada e se passou ou falhou. A Passagem de Turno mostra o mesmo objetivo e abre as entregas originais. Os objetivos são guardados no navegador do escritório local e não são partilhados com as visitas.

Um resultado de outra revisão fica visível mas não conta no progresso. O BitBuddies não compara texto das conversas para inferir resultados nem interpreta uma entrega concluída como prova de um teste. A associação às entregas é confirmada por quem regista o resultado.

O caso inicial é uma revisão do Quinas no Codex que recomenda dois testes. Uma sessão posterior do Claude Code pode verificar um teste. A Passagem de Turno deve mostrar qual foi verificado, ligar à recomendação e ao resultado, e deixar o segundo por confirmar.

O cruzamento precisa de um identificador comum ou de uma associação confirmada ao mesmo projeto, teste e versão. A semelhança de nomes, o horário e a conclusão de uma sessão não bastam. Quando as fontes divergem ou falta evidência, indicar a incerteza e abrir as duas sessões. O primeiro ensaio deve usar resultados explícitos de duas sessões e testar também uma versão diferente, um resultado que falhou e um teste sem correspondência. Não é necessário lançar agentes nem enviar-lhes instruções para apresentar essa evidência.
