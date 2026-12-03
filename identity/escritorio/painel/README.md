# Painel do escritório

A **Doca** foi aprovada pelo utilizador como referência para o painel do escritório do BitBuddies. Mantém a árvore de projetos à esquerda do mapa, com os subagentes sob a sessão principal e o progresso no cabeçalho de cada projeto. [Prévia aprovada](./?vista=doca)

A [Mesa](./?vista=mesa) e o [Quadro](./?vista=quadro) continuam disponíveis para comparação. As três propostas têm temas Dia e Noite e partilham os dados de demonstração.

Selecionar um projeto abre as suas tarefas e os respetivos responsáveis. A barra verde conta tarefas concluídas e a parte ocre conta tarefas em curso. Os filtros afetam as sessões apresentadas e conservam os totais do projeto. Uma correspondência num subagente mantém a ligação ao principal. A pesquisa aceita termos sem acentos e abre pela tecla `/`. A tecla Escape fecha a ficha ou limpa a pesquisa.

A barra lateral abre Projetos, Agentes, Atividade ou Terminal. Selecionar um retrato ou uma personagem presente abre a sessão e centra a área disponível do mapa. O terminal apresenta um registo de demonstração. A lista permite reordenar projetos e sessões principais por arrasto ou pelos botões da ficha. A ordem e os nomes dos projetos são guardados apenas no navegador. Os cenários incluem uma conta, escritório em atividade e escritório vazio.

## Arte e referências

- Direção e implementação das três propostas por GPT‑6.2 Astra em 28 de novembro de 2026. A comparação fornecida pelo utilizador orientou a densidade das linhas, a posição do estado, os papéis dos subagentes e a visibilidade do progresso.
- Cada imagem de 48 × 48 em `retratos/` é um recorte da cabeça e do tronco da respetiva [ilustração aprovada do elenco BitBuddies](../../assets/agents/concept/elenco-bitbuddies/), reduzido por vizinho mais próximo. As figuras no mapa reutilizam os [sprites próprios do escritório](../../assets/agents/concept/sprites-escritorio/robots.js) na pose de repouso. [Fontes e autoria do elenco](../../docs/design/ELENCO-AGENTES.md).
- A cena usa o [mapa BitBuddies](../../assets/workspace/concept/escritorio-bitbuddies-tilemap.png), a assinatura [Crista](../../docs/design/CRISTA.md), Pixelify Sans e Jersey 15, a paleta [Farol atlântico](../../paleta/README.md) e as matrizes de [ícones aprovadas](../../icones/README.md).
- A Doca indexa os cartões de demonstração por projeto e sessão principal e pesquisa os seus rótulos localmente. [Implementação da Doca](demo.mjs)

Os nomes dos projetos, tarefas, sessões, contas, tempos e registos pertencem à demonstração.
