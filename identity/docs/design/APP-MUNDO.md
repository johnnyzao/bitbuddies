# Mundo e escritório do BitBuddies

Registo histórico do protótipo local. A Chegada, o bairro e as visitas de demonstração documentados aqui pertencem ao estudo do Vela e não são a base do mundo partilhado do BitBuddies. A aplicação atual abre o escritório em `/`.

[Escritório e elenco](ESCRITORIO.md)

A landing Chegada e os dois escritórios correm no mesmo serviço Rust. O botão «Entrar no BitBuddies» abre o escritório modular. Na barra do escritório local, «Abrir o Prédio antigo» abre a planta aprovada com a Central de Projetos e o arquivo do Diário de bordo. A saída leva ao bairro local de demonstração. As outras três moradas têm dados de demonstração e cada saída regressa à soleira correspondente. O URL permite regressar a uma vista ao atualizar a página ou usar o histórico do navegador.

O browser usa a grelha servida pelo Rust para responder continuamente ao teclado e aos controlos táteis. As setas e WASD andam em oito direções e Shift aumenta a velocidade. Um clique no chão pede um percurso ao servidor. Roda, pinça e arrasto navegam na câmara. E usa a porta próxima. Ao atravessar uma porta, o avatar anda até à soleira, o mapa escurece e o interior aparece. Os botões de piso usam a mesma passagem. O botão «Animações» permite ajustar a preferência do BitBuddies face à definição do sistema.

Na planta Estúdio do teu escritório, o Jardim do Farol acompanha a câmara por trás da interface. O percurso jogável liga o passeio à porta poente e daí ao corredor. Os seis carros da Rua do Farol circulam ao abrir o escritório, com rodas animadas pela distância percorrida.

A geometria de 672 × 384 deriva das fontes dos estudos aprovados. Depois de mudar a geometria, executar `node tools/sync-world-geometry.mjs`. O argumento `--check` confirma se a geometria servida acompanha a arte. `node --test tools/test-world-motion.mjs` verifica colisões, percursos e continuidade dos agentes.

## Presença e atividade

- Codex usa os locks de sessões abertas e os rollouts JSONL, incluindo subagentes associados ao respetivo thread principal. Versões sem diretório de locks usam atividade recente. A atividade visível indica o tipo de evento e a hora.
- Claude Code usa os registos do diretório `sessions` e verifica o processo correspondente. O estado vem do registo da sessão. A atividade é projetada dos JSONL em `projects`, incluindo operações de ficheiros, ferramentas, Git/GitHub, tarefas e perguntas quando o fornecedor regista os respetivos eventos.
- Cada pasta elegível recebe uma sala enquanto tem sessões. A sala fica em fecho por 20 segundos após a última sessão. Uma nova sessão cancela o fecho. O escritório usa até duas salas de projeto por piso com a planta aprovada. Após a saída dos agentes, as divisórias e o mobiliário da sala cedem espaço ao pavimento livre. A Central de Projetos permite ocultar uma pasta e guarda a opção entre arranques. O jogador pode sentar-se no banco da receção e preparar café na copa.
- Equipa permite selecionar um agente e centrar o mapa. Em Atividade, o Diário de bordo apresenta até 50 eventos dos rollouts observados, com hora, agente, projeto e ação. Recolhido mostra a última ação visível. Recuar no registo ou passar o rato sobre a lista pausa a atualização. A contagem e o resumo respeitam os filtros. Ao selecionar uma linha, o mapa assinala o agente ou a sala enquanto estiver montada. O Boletim usa as transições de estado para avisar quando uma sessão termina um turno ou aguarda intervenção.
- O Diário usa registos dos dois fornecedores. Distingue ocorrências pela posição e pelo bloco no JSONL. A primeira leitura consulta a cauda dos 48 ficheiros mais recentes de cada perfil. O arquivo local conserva até 500 eventos e as suas sequências em `activity-journal.json`, dentro de `bitbuddies-office` na pasta de dados Rust ou, quando definido, em `BITBUDDIES_STATE_DIR`. O separador Histórico permite consultar páginas desse arquivo. Na reconexão, a lista recebe os eventos que ainda estão no arquivo e têm sequência posterior à última recebida.
- Os perfis adicionais são definidos em `BITBUDDIES_CODEX_HOMES` e `BITBUDDIES_CLAUDE_HOMES`, com uma lista de diretórios separada pelo delimitador do sistema (`;` em Windows). O perfil principal mantém o nome anterior. Os seguintes aparecem numerados, pela ordem configurada. Conservar essa ordem ao acrescentar perfis. Cada instância local deve usar um diretório de estado próprio.

### Eventos de autorização

O Diário distingue recusas quando ficam registadas no resultado da ferramenta. Para observar o pedido no momento em que aparece, pode associar-se `tools/bitbuddies-activity-hook.py` aos hooks do fornecedor. O script lê a entrada do hook e escreve apenas identificador da sessão, tipo e hora em `activity-signals`, no mesmo diretório de estado da instância BitBuddies. O BitBuddies associa o sinal a uma sessão conhecida e consome-o após guardar o arquivo.

- No Codex, associar o script ao hook `PermissionRequest` com o argumento `codex`. No Claude Code, usar `PermissionRequest` e `PermissionDenied` com o argumento `claude`. O segundo hook do Claude Code sinaliza recusas do modo automático.
- Configurar o comando como `python "CAMINHO/bitbuddies-activity-hook.py" codex --state-dir "ESTADO-DA-BITBUDDIES"`, ou trocar `codex` por `claude`. Para um perfil adicional, acrescentar `--profile N` com o número da conta. As configurações e a aprovação dos hooks são geridas pelo fornecedor. O script termina sem devolver uma decisão ao agente.
- Aprovações manuais sem decisão explícita na fonte e eventos da cidade partilhada aguardam os respetivos produtores. [Hooks do Codex](https://developers.openai.com/codex/hooks) · [Hooks do Claude Code](https://code.claude.com/docs/en/hooks)

- Os agentes usam a mesma grelha do avatar. Os que estão a trabalhar regressam ao posto e têm uma pose de trabalho. Em repouso, percorrem a receção, a copa e outros pontos livres e voltam ao lugar. Quando uma sessão termina, o robô dirige-se à saída. A luz da sala em fecho baixa quando a divisão fica vazia. As figuras na rua e nos interiores das outras moradas são de demonstração.

## Resumo do escritório

A Crista abre o resumo no teu escritório. Os contadores seguem a presença das salas visíveis, incluindo o intervalo de fecho. Agentes a sair deixam de contar. Subagentes concluídos contam como presentes enquanto a sessão estiver aberta. Um novo turno volta a contá-los como ativos. O resumo localiza a sala no respetivo piso e abre a Doca ou o Diário de bordo dentro do escritório.

O aviso prioriza autorizações e perguntas identificadas. O botão e o atalho `P` percorrem esses pedidos do mais antigo ao mais recente. Quando a fonte só comunica «Em espera», o botão leva à sessão que espera há mais tempo. Os hooks opcionais fornecem sinais de autorização. As chamadas e respostas estruturadas do Codex permitem acompanhar o estado de uma pergunta. A confirmação das respostas pelo fornecedor está prevista em `V2-OPERACOES-SESSOES`.

Cada comando identificado conta separadamente. Ao fim de dez segundos em primeiro plano, o comando entra em «Shells detetadas» e o agente sai de «Em curso». Um comando em segundo plano conta mesmo durante outro turno. Se a sessão principal estiver à espera sem comandos próprios, pode localizar a espera pelos comandos dos seus subagentes. Cada comando conta uma vez. O estado `shell` comunicado pelo fornecedor sem detalhe conta uma espera.

A Central recebe sinais de terminal em tempo real do Codex. Nos registos dos fornecedores, o BitBuddies acompanha o início e o fim de forma incremental, incluindo os ficheiros dos subagentes Claude Code. Quando o Claude comunica o identificador de uma tarefa no cabeçalho do resultado, o BitBuddies usa-o para associar a notificação de conclusão. A contagem e a navegação usam identificadores internos, horas e tipos. O texto dos comandos e as saídas ficam nos registos dos fornecedores.

A ligação é indicada pelo fluxo local e a versão vem da compilação do servidor. O aviso de atualização depende da primeira release no canal privado do BitBuddies. [Configuração do canal](../../../docs/RUST-PORT.md#integrações-opcionais) · [Proposta aprovada](../../escritorio/entrada/)

## Recursos e âmbito local

As passadas reutilizam os oito fotogramas do elenco aprovado, com âncora nativa nos pés. A pose de trabalho articula os braços dos mesmos sprites em quatro fases. A cadência e a sequência de poses foram revistas com GPT-6.2 Astra, e os ciclos do catálogo Universal LPC. [Sprites BitBuddies](../../assets/agents/concept/sprites-escritorio/robots.js)

No teu escritório, o painel **Doca** apresenta os projetos visíveis, a árvore de sessões e os subagentes, com os mesmos retratos do elenco atribuídos no mapa. A pesquisa aceita vários termos sem distinguir acentos. Os filtros distinguem Codex de Claude Code quando ambos têm sessões abertas. A ficha de uma sessão apresenta os eventos recentes e seleciona a personagem no mapa. O Diário de bordo e a Central de Projetos continuam acessíveis através da régua lateral. Cada projeto mostra «Progresso indisponível» até existir uma fonte de tarefas por projeto. [Referência aprovada](../../escritorio/painel/README.md)

O núcleo A* preserva a deslocação em quatro direções e prefere trajetos com menos curvas. O aviso MIT acompanha os componentes adaptados na aplicação.

O Prédio antigo e a sua API exigem uma ligação de loopback. Os pedidos de escrita exigem `Origin` local correspondente. O fluxo de presença publica nomes curtos dos projetos, identificadores de sessão, estados e tipos de atividade. Prompts, saídas de comandos, credenciais e caminhos absolutos ficam nos ficheiros dos fornecedores. As visitas de demonstração têm dados próprios. A cidade partilhada entre máquinas requer um serviço central do BitBuddies.
