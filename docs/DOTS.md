# Dots na receção do BitBuddies

**Estado.** A delegação pelo conector está em uso no JohnnyPC. O Salazar tem um posto fixo na entrada do escritório local. Despacha os pedidos do conector na Receção e aparece afixado no topo do Circuito de bits. A conversa centrada continua em mock.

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

**Verificação com o Salazar real (10 de dezembro de 2026).** O plugin privado BitBuddies foi criado e ligado no ChatGPT. No Chrome, o Salazar chamou o conector, o Codex abriu em `Projects\bitbuddies` e devolveu `SALAZAR-CHROME-OK` ao Salazar. A sessão `01a261df-1cba-7530-8826-4e80816e60b9` apareceu no painel «Agora» e no Histórico da live (5847) com «Pedido pelo teu Dot · Salazar».

No segundo pedido, o Salazar voltou a delegar pelo plugin. A sessão `01a261e0-245f-7591-88bc-034625856a8a` alterou só o estado de `V2-TESTE-DOT-ROADMAP`, de «Por fazer» para «Validado pelo Salazar». O SHA-256 do ficheiro coincidiu com o da substituição esperada. O ensaio não fez commit, push ou publicação.

**Primeiro ensaio pelo telemóvel.** Ao pedido «Consegues dar-me o roadmap do BitBuddies?», o Salazar respondeu com uma ligação para o roadmap da `main` no GitHub. Não entrou nenhum pedido no conector, por isso o escritório não abriu nem mostrou uma sessão. A causa foi a opção do Salazar pela consulta no GitHub, não uma falha a desenhar o agente. O registo prova o uso do conector ligado ao Salazar e da sessão correspondente, não permite por si só distinguir uma chamada feita pelo Dot de uma chamada ao mesmo conector noutra conversa da mesma conta.

Para pedidos naturais sobre este repositório, o utilizador confirmou no Salazar uma instrução própria: delegar primeiro pelo plugin BitBuddies, tratar consultas como só leitura, devolver o resultado com `get_delegation` e avisar se não conseguir usar essa via. A instrução preserva pedidos explícitos noutra via e não dá permissões adicionais. Uma consulta subsequente à documentação do conector, sem nomear o plugin, abriu a sessão `01a261f0-28e2-77a2-8aad-1944699493b1`. [Instruções do Dot](https://learn.chatgpt.com/docs/dots/controls#set-custom-instructions)

O âmbito da instrução foi depois alargado aos projetos oferecidos pelo conector do BitBuddies no JohnnyPC. Quando o pedido explícito diz respeito a uma pasta, ficheiro ou aplicação fora desse catálogo, o Salazar pode usar a ligação nativa ao computador e indica que a tarefa não passou pelo escritório. O conector público não ganha acesso a caminhos arbitrários. As aprovações do ChatGPT e do computador continuam a aplicar-se aos dois percursos. [Ligação nativa do Dot ao computador](https://learn.chatgpt.com/docs/dots/computers-and-apps#connect-your-computers)

Uma consulta ao README do Quinas no Chrome, sem pedir o plugin, abriu a sessão `01a261f7-474f-7410-b833-47380d303e05` no projeto `quinas` e devolveu o resultado ao Salazar. Assim, o comportamento foi exercitado num segundo projeto além do BitBuddies.

**Prova de acesso fora do escritório.** O Salazar verificou um ficheiro de sistema do Windows no JohnnyPC em só leitura. O tamanho e o SHA-256 devolveram os mesmos valores medidos localmente. Não entrou nenhum pedido no conector do BitBuddies, como esperado.

## Mock aprovado e próxima revisão

O mock no cliente do BitBuddies confirmou a direção da personagem R03 e da interação no escritório. O Salazar recebe o pedido, passa o documento ao Codex e recebe o resultado. Mantêm-se o passe animado e os ícones de estado aprovados. O pedido e a resposta do mock são simulados. [Mock no escritório](http://127.0.0.1:5931/?mock=1)

Na revisão R2 do mock:

- **Identificador do Salazar.** Um anel de píxeis com um bit no centro substitui a letra da conta na etiqueta da personagem. Os restantes agentes mantêm os seus identificadores.
- **Conversa centrada.** Clicar no Salazar abre a conversa com avatar, histórico e compositor. Enviar fecha a conversa para mostrar o passe animado. Ao reabrir, o pedido e a resposta mantêm-se. Há um botão acessível para abrir a conversa sem selecionar a personagem no mapa.

A conversa é a do BitBuddies com o Salazar. O mock não importa o histórico pessoal do ChatGPT e não fica ligado ao Dot real nesta revisão.

## Personagem residente no escritório local

O Salazar mantém a aparência R03 do mock, na grelha de 24 × 34 px com a mesma âncora nos pés, o ícone de 16 × 16 px da revisão R2 e o passe de papel. Fica no mesmo posto junto à entrada enquanto está ligado, sem se apresentar como sessão Codex, ocupar uma secretária ou entrar no Histórico como agente de trabalho.

Quando chega um pedido pelo conector, o Salazar sinaliza a receção e segura o documento. Cada pedido abre uma sessão nova do Codex, que o escritório identifica pelo vínculo registado. Depois de o novo agente sair do elevador, aproxima-se do Salazar e recebe o documento na Receção. Só a personagem faz a paragem. A sessão real pode começar logo e não espera pela animação. Se não existir confirmação do vínculo ou acesso ao posto, o agente prossegue sem encenar a entrega. Pedidos antigos, sessões já instaladas e trabalho nativo no JohnnyPC não disparam um passe. Desligar o Dot retira a personagem.

No Circuito de bits, o Dot fica afixado no topo com um retrato gerado a partir da personagem R03, no mesmo enquadramento dos avatares dos agentes. Selecioná-lo abre a vista da Receção. A composição aprovada usa um só cartão, com os agentes vinculados um nível abaixo do Dot e os subagentes um nível dentro do respetivo agente. Os traços ligam os retratos, de 36 px para o Dot, 28 px para os agentes e 22 px para os subagentes. O nome do projeto acompanha cada agente principal. Estas entradas não se repetem nas salas do Circuito. As sessões restantes conservam o agrupamento por projeto. Esta versão não publica conversas pessoais nem liga o compositor do mock à conta do ChatGPT.

**Verificação na live (5847).** O pedido de leitura `dot_0574c840bdedb9f003f42df8` abriu a sessão `01a2623c-a6d5-7a23-a1b8-0375624e669e` do Codex no BitBuddies. No Chrome, o Salazar sinalizou o pedido sem sair do posto, o Codex recebeu o documento junto ao elevador e só depois a personagem seguiu para o projeto. O passe ocorreu cerca de 14 segundos após o registo do pedido. A sessão apareceu só no ramo afixado do Salazar e devolveu o resultado ao Dot. Os testes cobrem também a fila de duas chegadas, a conclusão antes de o elevador abrir e a hierarquia dos subagentes.

## Acesso, ligação e personalização do Dot

**Direção recomendada.** Na barra superior, junto aos atalhos atuais, um acesso «Dot» é fácil de encontrar antes e depois de ligar. Nas Definições, cabem os detalhes de ligação, revogação e aparência, mas é mais difícil descobrir lá o primeiro passo. Na Receção, a personagem encaixa na narrativa do escritório depois de associada, mas ainda não existe como ponto de entrada quando o Dot está por ligar. A primeira versão pode combinar o atalho na barra com a configuração em Definições. A Receção fica para a personagem e a retoma de pedidos, caso o uso confirme essa necessidade. Em ecrãs estreitos, o mesmo atalho pode entrar no menu «Mais ferramentas».

O Salazar mantém-se como opção de personagem. Para a alternativa personalizável, reaproveitar o render de corpo inteiro, as zonas de edição e o catálogo de vestuário do Camarim. O `WardrobeModal` atual grava o perfil do jogador do Circuito, por isso o editor do Dot precisa de armazenamento próprio. Mudar corpo ou roupa não muda o vínculo nem revoga o conector. Trocar ou desligar o conector não apaga a aparência nem reatribui pedidos antigos. O editor e o atalho ainda não foram aplicados ao cliente live.

## Distribuição em duas fases

O percurso guiado e as instruções de operação estão em [Ligar um Dot a uma instalação do BitBuddies](DOT-ONBOARDING.md). A validação local não publica o plugin no catálogo do ChatGPT.

1. **Ligação pessoal estável.** Usar um túnel Cloudflare com nome e um hostname num domínio controlado pelo utilizador, mantendo o acesso público limitado ao endpoint MCP. Guardar a associação e o URL no ChatGPT uma vez. O reinício do túnel não deve mudar o endereço nem revogar o token. A rotação continua a ser explícita. O quick tunnel fica para ensaios. Falta escolher o hostname e configurar o túnel permanente. [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/concepts/)
2. **Distribuição a outras pessoas.** Só quando a instalação manual for um obstáculo, publicar o plugin BitBuddies e emparelhar a conta com a instância a partir do escritório. Usar código curto de uso único, confirmação no escritório, revogação e um vínculo por utilizador. A app e o serviço de emparelhamento não foram publicados. [Guia de plugins](https://developers.openai.com/plugins/quickstart)

## Coautoria de pedidos do Dot

Quando um commit **autorizado** resulta efetivamente de um pedido do Dot, obter o trailer pela sessão Codex que executou o trabalho:

```powershell
npm run --silent dot:link -- --coauthor
# Fora da sessão, indica o ID devolvido pelo conector:
npm run --silent dot:link -- --coauthor --session "ID_DA_SESSAO"
```

O comando usa `CODEX_THREAD_ID` por defeito e verifica a correspondência exata no registo do BitBuddies. Sem correspondência inequívoca, não devolve trailer. O endereço `dot-…@bitbuddies.invalid` é sintético e estável para o nome do Dot. Conta como crédito na mensagem Git e não representa uma conta GitHub. Acrescentar o trailer ao commit autorizado, sem duplicar trailers nem substituir o autor Git ou a coautoria do Codex ou de outras IAs.

Escolheu-se a consulta explícita em vez de um hook global. A mesma sessão pode ser retomada para trabalho não relacionado, e um hook não consegue saber a que pedido pertence o commit. Foi verificado que a sessão real do Salazar devolve o trailer que o Git reconhece e que uma sessão normal não devolve nenhum. Não foi criado um commit de ensaio.
