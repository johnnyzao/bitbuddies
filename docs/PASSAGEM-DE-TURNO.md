# Passar trabalho e acompanhar verificações

O antigo painel Passagem de Turno foi removido. Para os resumos diários, usa o [Caderno da Receção](../README.md#caderno-da-receção). Para responder a um pedido pendente, usa o Boletim ou **Precisa de uma resposta** no Caderno.

## Regressar ao escritório

No Boletim e no contador, **P** e **Alt+J** percorrem primeiro os cartões que expiram no próximo minuto, por ordem de prazo. Nos restantes, têm prioridade os que têm mais pedidos atrás. A antiguidade desempata. Sem cartões disponíveis, o atalho percorre as sessões à espera. O botão **Precisa de uma resposta** do Caderno conserva a espera mais antiga.

Em **Escritório agora**, no dia de hoje, o Caderno separa pedidos, esperas pela sessão e comandos. Cinco minutos sem eventos numa sessão assinalada como ativa dão origem a um aviso de progresso desconhecido. Um comando a correr tem indicação própria. Escolhe uma linha para abrir o cartão ou a ficha.

Se o separador ficar em segundo plano durante pelo menos 30 segundos, o escritório compara os estados antes e depois da pausa. Abre o aviso de regresso para ver as alterações nas sessões ainda visíveis. Uma sessão que desapareceu não conta como trabalho concluído. A comparação só existe neste separador, perde-se ao recarregar ou perder a ligação e fica fora da cópia do relatório diário. Eventos intermédios podem escapar à comparação.

## Passar o trabalho a uma sessão nova

Esta ação vive no escritório, num sinal por cima do próprio agente, sem atalhos nem avisos na Receção. O limite inicial é 5 milhões de tokens acumulados de entrada e saída, com a leitura de cache contabilizada quando o motor a distingue. Em **Definições → Passar trabalho**, podes alterar o limite neste navegador. O limite é do BitBuddies e não depende da subscrição nem da janela de contexto do modelo.

O sinal **Estou cansado…** é uma folha azul que dá o mesmo salto curto dos avisos do escritório e fica a pulsar. Se houver também um pedido de aprovação, os dois sinais aparecem separados. Carrega na folha para abrir o chat e rever o texto. O rascunho usa o último pedido, a última resposta disponível e os ficheiros registados como alterados. Podes substituir tudo. Só **Passar trabalho** envia o texto revisto para uma sessão nova do mesmo motor no mesmo projeto, usando a configuração de lançamento do escritório. A animação começa depois de o escritório identificar a sessão de destino e não bloqueia o trabalho. A sessão de origem continua disponível. **Continuar nesta sessão** retira o sinal daquele agente neste navegador e não lança outra sessão.

No Codex e no Claude Code, o BitBuddies usa os totais já lidos por sessão. No Antigravity (`agy`), soma os registos de resposta do modelo no transcript nativo, tanto para sessões externas como para sessões ACP. Sem contagem disponível, o BitBuddies não estima os tokens. Uma revisão não envia mensagens nem altera permissões. Se a confirmação se perder, volta ao chat de origem e usa **Verificar destino** no mesmo separador. A consulta usa o identificador do lançamento e não envia o pedido novamente. Depois de confirmado, escolhe **Abrir chat de destino**. O recibo do separador guarda apenas identificadores técnicos, sem o rascunho. Se não existir recibo ou houver vários destinos possíveis, consulta a lista de conversas antes de tentares novamente.

Se o trabalho já terminou, usa **Dispensar** ao lado de **Passar trabalho** e confirma. O agente sai do escritório sem encaminhar o rascunho nem abrir outra sessão. Podes reabrir a conversa no histórico.

## Cruzar trabalho entre agentes

Na ficha de um agente do projeto, escolhe **Registar objetivo** e indica a revisão e as verificações que faltam. Podes associar a entrega com a recomendação. Em cada verificação, **Registar resultado** pede a entrega do projeto que contém o resultado, a revisão efetivamente testada e se passou ou falhou. A ficha mostra o progresso e abre as entregas originais. Os objetivos são guardados no navegador do escritório local e não são partilhados com as visitas.

Um resultado de outra revisão fica visível mas não conta no progresso. O BitBuddies não compara texto das conversas para inferir resultados nem interpreta uma entrega concluída como prova de um teste. A associação às entregas é confirmada por quem regista o resultado.

Em **Verificar entregas associadas**, o escritório procura cada referência nas entregas recentes do mesmo projeto e da mesma conta. Um resultado ausente ou ambíguo deixa de contar nessa consulta. A ausência na lista recente não prova que o teste falhou. Quando há uma correspondência única, escolhe **Abrir conversa de origem** ou consulta a entrega. A lista coloca primeiro os testes falhados e os de outra revisão. Mudar de entrega ao editar um resultado obriga a indicar de novo a revisão e o resultado.

O caso inicial é uma revisão do Quinas no Codex que recomenda dois testes. Uma sessão posterior do Claude Code pode verificar um teste. A ficha do agente mostra qual foi verificado, liga à recomendação e ao resultado, e deixa o segundo por confirmar.

O cruzamento precisa de um identificador comum ou de uma associação confirmada ao mesmo projeto, teste e versão. A semelhança de nomes, o horário e a conclusão de uma sessão não bastam. Quando as fontes divergem ou falta evidência, indicar a incerteza e abrir as duas sessões. O primeiro ensaio deve usar resultados explícitos de duas sessões e testar também uma versão diferente, um resultado que falhou e um teste sem correspondência. Não é necessário lançar agentes nem enviar-lhes instruções para apresentar essa evidência.
