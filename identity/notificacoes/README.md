# Boletim de notificações

O utilizador escolheu o Boletim para os avisos do BitBuddies. Cada cartão usa o retrato do agente, um ícone aprovado de 16 × 16 px e uma linha de estado sobre a mensagem. A cor no rodapé representa a fração de tempo que resta e recua da direita para a esquerda. O Boletim aparece no canto inferior direito do escritório. [Prévia em Noite](./) · [Prévia em Dia](./?tema=dia)

| Tipo | Exemplo | Duração |
| --- | --- | --- |
| Informação | BitBuddies atualizou o mapa | 5 s |
| Sucesso | Lume terminou os testes | 6 s |
| Aviso | Arco perdeu a ligação ao terminal | 9 s |
| Pedido de intervenção | Latina aguarda autorização | Até o pedido ser resolvido, substituído ou o aviso ser fechado |

O rato sobre um cartão pausa a sua contagem. Ao sair, o aviso conserva o tempo que tinha, com um mínimo de 1,5 s. Um aviso idêntico ainda visível dentro de 20 s soma uma ocorrência e repõe a duração. Um novo pedido do mesmo agente substitui o anterior. A pilha tem quatro avisos ativos. Quando fica cheia, o aviso temporário mais antigo cede lugar primeiro. A saída dura 280 ms.

A prévia começa em pausa. «Reproduzir», «Repetir», a velocidade e a linha do tempo permitem observar a mesma sequência sobre o mapa. «Simular aviso» permite repetir um aviso ativo, trocar o pedido da Latina ou criar um quinto aviso. «Resolver pedido» simula o fim da espera. Os eventos e mensagens pertencem à demonstração.
