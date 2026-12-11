# Dots na receção do BitBuddies

**Estado — proposta para avaliação.** A 2 de dezembro de 2026, a OpenAI anunciou a chegada dos Dots à União Europeia. A hipótese a testar é simples. Quando alguém pede trabalho pelo telemóvel e regressa ao escritório, consegue perceber onde foi feito, abrir o resultado e ver se há alguma decisão à sua espera? [Anúncio da OpenAI](https://x.com/OpenAI/status/2128136924430991456)

## Experiência proposta

O utilizador pede ao seu Dot «Revê as alterações de hoje no Quinas e diz-me o que preciso de testar.» O Dot delega a revisão ao Codex local. Ao voltar ao BitBuddies, o utilizador encontra o trabalho nos locais que já conhece.

| Onde | O que o utilizador encontra |
| --- | --- |
| Receção | Ao selecionar o Dot, vê um resumo do pedido e pode abrir o resultado da revisão. |
| Sala do Quinas | O agente Codex que executou a revisão aparece na sala. O painel indica «Pedido pelo teu Dot» quando a origem está confirmada. |
| Fita de bits | A atividade da revisão aparece junto dos restantes acontecimentos do projeto. |
| Bit de chamada | Se o trabalho ficar à espera de uma decisão do utilizador, o aviso leva à sessão correspondente. |

## Primeiro ensaio

1. Com o computador ligado, o ChatGPT de desktop aberto e o acesso local autorizado, pedir a revisão do Quinas ao Dot pelo telemóvel. A OpenAI documenta a delegação de tarefas ao Codex local num computador ligado ao Dot. [Guia de ligação ao computador](https://learn.chatgpt.com/docs/dots/getting-started)
2. Abrir o escritório atual e verificar se a sessão aparece na sala do Quinas. Inspecionar os dados disponíveis ao BitBuddies para perceber se identificam o Dot como origem do pedido. A coincidência de hora ou de texto, por si só, deixa a origem por confirmar.
3. Tentar encontrar o resultado a partir do escritório e registar onde foi preciso voltar ao ChatGPT ou procurar manualmente a conversa. Se surgir um pedido de decisão, verificar se é possível chegar à sessão a partir do Bit de chamada.

## Decisão depois do ensaio

Registar o que o escritório já mostrou, o que faltou para retomar o trabalho e se foi possível atribuir a sessão ao Dot. Avançar com a proposta de receção se o resumo e o acesso direto ao resultado resolverem uma dificuldade observada. Se a sala e o painel já forem suficientes, considerar apenas a indicação de origem, caso seja verificável.

## Prova do escritório como ponto de partida

**6 de dezembro de 2026.** Numa conta ChatGPT Pro, um plugin de teste ligado ao Salazar confirmou a ida e volta entre um emissor local isolado e o Dot real. O ChatGPT descobriu `office.test_request.created`, o Salazar subscreveu-o, o callback verificou a subscrição e aceitou um evento fictício com HTTP 200. O Salazar devolveu exatamente o `request_id` recebido através de `acknowledge_office_test`. A confirmação foi medida no servidor local. A subscrição de teste foi cancelada. [MCP Events para Dots](https://developers.openai.com/plugins/build/mcp-events?site_locale=en)

Esta ligação permite testar a presença do Salazar por pedido conhecido do escritório, sem inferir a identidade pela hora, pelo título ou pela origem genérica de uma sessão do Codex. É um canal de tarefas do BitBuddies para o Dot, não acesso à conversa pessoal do ChatGPT. O emissor de teste não faz parte da aplicação live e não tinha acesso ao Quinas. A personagem e a interface do escritório não foram alteradas.

**Delegação local.** Num segundo evento fictício, o Salazar abriu uma nova sessão do Codex no JohnnyPC. O registo local contém a resposta exata com o identificador do ensaio, a ferramenta recebeu a confirmação com o mesmo identificador e o BitBuddies live reconheceu a sessão indicada pelo Salazar. A subscrição ficou sem atividade após o ensaio. A sessão abriu na pasta genérica `Documents/Codex`, mesmo com uma pasta temporária indicada no pedido. A próxima prova deve verificar a seleção real da pasta de trabalho e devolver o ID da sessão do Codex pelo plugin, em vez de ter de o recuperar na conversa do Salazar.

**Sessão na pasta do projeto.** Numa terceira prova, o Salazar recebeu um evento fictício e chamou a ferramenta do plugin com o ID desse pedido. Foi a Central de Projetos do BitBuddies que abriu a sessão do Codex, selecionando `quinas` pelo catálogo do host. A pasta de trabalho registada pelo Codex foi `Projects/quinas`, o agente apareceu na sala do Quinas e o plugin devolveu ao Salazar o ID real da sessão. O ensaio não alterou ficheiros do Quinas. Um ID inválido foi rejeitado antes de qualquer arranque. A subscrição e o servidor temporário foram desligados.

Para integrar o fluxo no escritório, guardar o projeto escolhido no pedido e reutilizar o arranque da Central de Projetos. O Dot confirma qual pedido quer delegar. A pasta é resolvida no host pelo BitBuddies e enviada como diretório de trabalho do Codex. O pedido fica ligado ao projeto, ao Dot e ao ID da sessão, sem aceitar uma pasta escrita pelo Dot no texto. Esta prova não adiciona botões nem personagens ao cliente live.

## Dot → escritório na live

**Causa do ensaio de 6 de dezembro às 21:31.** O Salazar acrescentou `V2-TESTE-DOT-ROADMAP` ao `ROADMAP.md` sem abrir nenhuma sessão do Codex. Entre as 21:25 e as 21:37 não foi criada nenhuma thread no `~/.codex` (sessões, `state_5.sqlite`, histórico de threads e logs). O Salazar terá usado o acesso aos ficheiros do JohnnyPC, como na consulta ao roadmap do Quinas nessa manhã. Sem sessão, o escritório não tinha nada para mostrar. A delegação nativa ao Codex também não serve como prova. Deixa apenas `cloud_threads.create` e `app_tool_create_thread`, que não identificam o Dot, e abre em `Documents\Codex`.

**Como funciona.** O BitBuddies expõe ao Dot um conector MCP com duas ferramentas:

| Ferramenta | O que faz |
| --- | --- |
| `delegate_to_codex(project, task)` | Confirma o projeto no catálogo do host e abre a sessão pela Central de Projetos, na pasta desse projeto. Regista o pedido e devolve `request_id` e o `session_id` real do Codex. |
| `get_delegation(request_id)` | Devolve o estado, o `session_id` e a última resposta do Codex, para o Dot poder relatar o resultado. |

O escritório guarda a resposta final com a delegação, mesmo que o Dot ainda não a tenha pedido. Num reinício inesperado, devolve a resposta guardada ou assinala que o pedido foi interrompido. O Dot deve informar a pessoa e perguntar antes de submeter um novo pedido. O escritório nunca relança automaticamente um pedido interrompido, que pode já ter alterado ficheiros ou serviços.

O registo (`dot.json`, no volume de dados) guarda, para cada pedido, a ligação do Dot que o fez, o projeto, o separador da Central e a thread do Codex. O painel do agente (secção «Agora») e o Histórico de sessões mostram «Pedido pelo teu Dot · Salazar» apenas quando o ID da sessão consta desse registo. A hora, o texto e a origem genérica de uma sessão nunca contam como prova. O conector não lê nem importa conversas do ChatGPT.

**Ligação.** `npm run dot:link` arranca o contentor `bitbuddies-dot-tunnel` (perfil `dot`, quick tunnel da Cloudflare) e emite um URL `https://<túnel>/dot/mcp/<token>`. Esse URL entra como servidor MCP do conector no ChatGPT, e o conector é depois permitido no Salazar. O token só fica guardado como SHA-256. Cada nova ligação revoga a anterior, e `npm run dot:link -- --revoke` desliga o token e o túnel. O endereço do quick tunnel muda quando o contentor reinicia. Nesse caso, é preciso correr `npm run dot:link` outra vez e atualizar o URL no ChatGPT. Pelo túnel só responde o caminho do conector com o token certo. A API, a página e o resto do escritório respondem 403, e um token errado responde 404.

**Verificação (6 de dezembro de 2026, 22:07).** Usou-se uma ligação temporária chamada «Ensaio local», chamada pelo URL público do túnel. A tarefa pedia uma resposta fixa, sem ferramentas nem alterações:

- O conector devolveu a sessão `01a24d65-ad2a-7b03-852c-317386253144`. O Codex registou `Projects\quinas` como pasta de trabalho e o agente apareceu na sala do Quinas.
- `get_delegation` devolveu o estado `completed` e a resposta exata.
- O painel do agente e o Histórico mostraram «Pedido pelo teu Dot · Ensaio local». Depois de o agente sair do escritório, a linha do Histórico continuou marcada e abriu a conversa com o resultado.
- O estado do Git do Quinas ficou igual. Ao emitir a ligação do Salazar, o token de ensaio passou a responder 404.

**Limites.** Um pedido só fica ligado ao Dot se passar pelo conector. Se o Salazar editar ficheiros diretamente, ou se delegar pela via nativa do ChatGPT, a sessão aparece como Codex normal e sem indicação de origem. O pedido ao Dot deve, por isso, dizer para delegar pelo BitBuddies. O token prova que o pedido veio do conector associado ao Salazar. Falta confirmar no ensaio real se o ChatGPT envia algum dado que distinga o Dot de uma conversa normal na mesma conta.

**Ensaio de plugin local (6 de dezembro de 2026, 22:35).** Testou-se se um plugin do Codex instalado no PC dispensaria o túnel e a configuração no ChatGPT. O plugin foi instalado com `codex plugin marketplace add` e `codex plugin add`, e o Codex chamou a ferramenta. Em cada chamada, o plugin recebe o ID da sessão em `x-codex-turn-metadata`. Depois de reiniciada, a app ChatGPT também arrancou o servidor do plugin para as suas sessões do Codex. O Salazar, porém, não viu a ferramenta e só lhe chegavam as apps registadas na conta. O plugin e o marketplace foram removidos.

**Decisão.** O Dot só usa ferramentas registadas na conta do ChatGPT, por isso a ligação continua a ser feita pelo conector. Para outras pessoas o configurarem facilmente, os caminhos são um endereço fixo, para configurar uma só vez, ou uma app BitBuddies publicada com emparelhamento a partir do escritório (ver V2-DOTS-PERSONALIZACAO).

**Falta.** Adicionar o conector ao Salazar e fazer um pedido real pelo telemóvel, por exemplo: «Delega ao Codex pelo BitBuddies, no projeto quinas: revê as alterações de hoje e diz-me o que preciso de testar.»

## Mock aprovado e próxima revisão

O mock no cliente do BitBuddies confirmou a direção da personagem R03 e da interação no escritório. O Salazar recebe o pedido, passa o documento ao Codex e recebe o resultado. Mantêm-se o passe animado e os ícones de estado aprovados. O pedido e a resposta do mock são simulados. [Mock no escritório](http://127.0.0.1:5931/?mock=1)

Na próxima revisão do mock:

- **Identificador do Salazar.** Criar um ícone exclusivo na etiqueta da personagem, com a linguagem pixel art do BitBuddies e legível à escala normal do escritório. O Salazar não usa C, X nem G. Os restantes agentes mantêm os seus identificadores.
- **Conversa centrada.** Remover a janela inferior fixa. Clicar no Salazar abre uma vista centrada inspirada na conversa do ChatGPT, com o avatar e o nome, o histórico de pedidos e respostas e o campo de mensagem em baixo. Fechar a conversa volta ao escritório, onde continua a ser possível acompanhar a delegação.

A conversa é a do BitBuddies com o Salazar. O mock não importa o histórico pessoal do ChatGPT e não fica ligado ao Dot real nesta revisão.

## Acesso, ligação e personalização do Dot

**Por estudar.** Comparar um ícone de Dot na barra superior, junto ao grupo de três atalhos do escritório, com outros locais, como a receção ou as definições. O objetivo é que se perceba onde ligar o próprio Dot quando ainda não está associado e onde voltar para o configurar depois. A posição e o símbolo ficam em aberto até ao estudo.

O Salazar mantém-se como opção de personagem. Quem preferir outra aparência pode personalizar o corpo e o vestuário do seu Dot, com uma personagem de corpo inteiro visível no escritório. Estudar se o editor de personagem e vestuário do BitBuddies pode ser reaproveitado. Mudar a aparência no escritório deve ser independente de ligar ou trocar o Dot associado.
