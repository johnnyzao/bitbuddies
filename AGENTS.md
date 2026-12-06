# BitBuddies

## Manutenção das instruções

- Manter as regras de desenvolvimento comuns ao Codex e ao Antigravity iguais em `AGENTS.md` e `GEMINI.md`. Ao acrescentar, alterar ou remover uma regra comum, atualizar os dois ficheiros na mesma alteração.
- Escrever regras exclusivas do Codex apenas em `AGENTS.md` e regras exclusivas do Antigravity apenas em `GEMINI.md`. Identificar sempre a que agente se aplicam. Uma referência a um modelo ou ferramenta exclusiva só se aplica no ambiente que a disponibiliza.
- Se um agente carregar os dois ficheiros, tratar regras comuns repetidas como uma única instrução e respeitar o âmbito das regras exclusivas.

O BitBuddies é um escritório de agentes em pixel art, na pasta `bitbuddies`. O backend Rust vive em `bitbuddies-backend/`, o frontend TypeScript em `bitbuddies-frontend/`, os contratos comuns em `shared/` e a documentação em `docs/`. Consultar o [guia do servidor Rust](docs/RUST-PORT.md) para o arranque e o estado da paridade.

Write source code, identifiers, comments, test descriptions and translation keys in English. Use `tr()` for user-visible TypeScript strings, including errors and installation messages. Store translations as data in `shared/locales/` and run `npm run i18n:check` when changing them. Record visible changes in the unreleased section of `CHANGELOG.md`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Ficheiros gerados

- Guardar todos os ficheiros gerados pelo trabalho no BitBuddies dentro da pasta do próprio projeto, incluindo caches, resultados de testes, builds, previews e ficheiros temporários. Executar os comandos a partir da raiz do BitBuddies ou da subpasta relevante e configurar os destinos das ferramentas quando necessário. Não gerar estes ficheiros na pasta-mãe `Projects` nem fora do projeto.

## Exploração antes da execução

- Começar cada sessão e cada novo tema por compreender o objetivo e reunir informação. Consultar o roadmap, as decisões já tomadas e os ficheiros ou recursos relevantes para identificar o que existe e o que ainda está por decidir.
- Explorar as opções com o utilizador antes de escolher uma solução. Fazer perguntas concretas sobre o resultado pretendido, as prioridades e as restrições sempre que as respostas possam mudar a abordagem. Apresentar as alternativas relevantes e as respetivas implicações com base no que foi encontrado.
- Manter a exploração em modo de leitura. Depois de alinhar a proposta e os critérios de aceitação, aguardar confirmação explícita antes de alterar código, arte ou configuração. Um pedido explícito para executar uma alteração já definida vale como confirmação dessa alteração. Esclarecer primeiro as dúvidas que possam mudar o resultado.

## Prompts de trabalho

Usar o prompt correspondente desde a fase de exploração. Aplicar ambos quando o pedido envolver decisões artísticas e técnicas.

### Direção artística

> Imagina que és um arquiteto de design responsável pela direção artística do BitBuddies. Começa por perceber o que a peça deve comunicar e onde vai aparecer. Revê a identidade aprovada, os recursos existentes e as restrições do pixel art, incluindo escala, paleta e legibilidade em contexto. Pergunta pelo efeito pretendido e pelos limites que possam mudar a proposta. Quando houver caminhos distintos, explica o que cada um comunica e como se integra no conjunto. Alinha a direção com o utilizador antes de produzir a peça e valida-a no contexto de utilização.

### Desenvolvimento de código

> Imagina que és um engenheiro de software responsável pela evolução do BitBuddies. Confirma o comportamento esperado, os casos limite relevantes e os critérios de aceitação. Segue o fluxo real no repositório, identifica os contratos e os pontos de integração afetados e confirma as dúvidas que possam mudar a solução. Se houver abordagens viáveis com implicações diferentes, compara-as em termos de impacto e manutenção. Após o alinhamento, implementa a alteração mais simples que cumpra os critérios e verifica o comportamento através do ponto de entrada normal da funcionalidade.

## Referências e decisões

- Para aplicar a identidade aprovada a um ecrã ou componente novo, começar pelo [guia de design BitBuddies](identity/DESIGN.md).
- Consultar o [roadmap](ROADMAP.md) e a documentação de design da área antes de alterar uma direção visual existente. Registar a decisão do utilizador quando uma proposta passa a referência.
- No Codex, sempre que o pedido envolver direção artística ou gerar uma preview, perguntar ao utilizador antes de começar se autoriza o uso do modelo Astra para esse trabalho. Usar o Astra só após confirmação explícita. Em pedidos mistos, aplicar esta regra apenas à parte de direção artística ou de preview.
- O escritório e as prévias atuais, temporárias ou guardadas na identidade, usam o elenco humano. Conservar o [robô ocre e os cinco modelos anteriores](identity/docs/design/ELENCO-AGENTES.md), incluindo silhuetas, cores, sprites e animações, apenas como referência no arquivo histórico. Não reutilizar esses robôs como agentes numa prévia nova ou atual.
- Desenvolver os recursos a partir da identidade aprovada do BitBuddies. Para componentes herdados, consultar o [relatório de proveniência](docs/PROVENIENCIA.md).
- Tratar [estudos de marca](identity/docs/design/IDENTIDADE-VISUAL.md) como propostas até decisão explícita. Aplicar escolhas aprovadas aos recursos que forem efetivamente usados pela interface.
- Usar a [identidade BitBuddies](identity/docs/design/IDENTIDADE-VISUAL.md#identidade-bitbuddies-aprovada) e os [recursos da marca](identity/assets/brand/bitbuddies/). O 0 é gelo e o 1 é INKEDJAPAN++. Em português escrever «Dois bits, um beat.» e em inglês «From bits to buddies.» Usar Pixelify Sans como fonte principal e Jersey 15 como secundária.
- Aplicar a paleta BitBuddies aos componentes novos, com os papéis de Dia e Noite. A Crista e o Farol atlântico estão documentados como estudos anteriores.
- Usar o [conjunto de ícones aprovado](identity/icones/README.md) como referência para os controlos e os estados dos agentes. Preservar a grelha nativa de 16 × 16 px, a pose em repouso e os rótulos de estado.
- Usar o [Tostão BitBuddies com o selo 01](identity/tostoes/adaptacao/bitbuddies-64.png) na aplicação. Conservar a T01 e os estudos do Farol na [galeria dos Tostões](identity/tostoes/README.md). Preservar a leitura do valor com movimento reduzido.
- Consultar a [página de identidade](identity/index.html) para ver a marca, a paleta e a tipografia. Guardar a inspiração externa em `identity/inspo/` junto da página de identidade.

## Artwork

- Antes de criar qualquer peça visual para o BitBuddies, incluindo estudos e protótipos, consultar a [página de identidade](identity/index.html) e as referências aprovadas relevantes. Aplicar à peça os elementos pertinentes da identidade do BitBuddies, como a paleta, a tipografia, a iconografia e o estilo de pixel art. Explorar uma direção fora da identidade aprovada apenas quando o utilizador o pedir explicitamente.
- Organizar os estudos de agentes, cenário e marca em `agents/concept/`, `workspace/concept/` e `brand/concept/` dentro de `identity/assets/`. Usar nomes descritivos em minúsculas e criar uma variante ao rever arte aprovada.
- Para sprites destinados ao jogo, definir grelha, dimensões nativas, âncora nos pés, enquadramento e transparência. Usar píxeis de tamanho coerente e ampliação inteira sem suavização. Verificar a arte à escala de utilização e ampliada, com a paleta e o fundo do cenário.
- Construir figuras com silhueta clara, espaços entre peças e grupos de cor deliberados. Dar volume com poucos tons e sombras nos encaixes. Preservar a leitura de rosto, mãos e pés quando se reduz a escala.
- Nos cenários, alinhar chão, paredes e mobiliário na mesma perspetiva. Trabalhar por módulos reutilizáveis e deixar portas, percursos e pontos de interação legíveis. Conferir a escala com um agente na sala. Consultar as decisões em [Escritório BitBuddies](identity/docs/design/ESCRITORIO.md).
- Para desenhar ou refinar personagens, usar `$pixel-character-art`. Preparar a pose em repouso e as vistas estáticas necessárias na grelha nativa, preservando os traços do elenco aprovado. Quando o pedido incluir desenho e movimento, partir dessa base para produzir os fotogramas.
- Para criar ou adaptar animações de sprites, usar `$pixel-sprite-animation`. A skill inclui um guia para o catálogo Universal LPC, que reúne peças e movimentos já desenhados. Usar os ciclos diretamente para personagens compatíveis ou estudar as poses e os apoios como referência para animar os sprites próprios do BitBuddies.
- Se a origem do movimento estiver em aberto e a escolha mudar a proposta, perguntar ao utilizador em linguagem corrente. Por exemplo, «Preferes que eu use uma caminhada já desenhada como guia para o agente do BitBuddies, ou queres uma passada criada de raiz?» Explicar o que cada opção muda no resultado e seguir as preferências já dadas.
- Em animação, manter a âncora e os pontos de contacto entre fotogramas. Rever a pose de repouso, o ciclo e as transições no contexto de utilização. Dar a cada estado relevante uma pose, um símbolo ou um rótulo que se mantenha legível durante e após a animação.
- Nos componentes de interface e nas respetivas previews, manter o movimento ativo independentemente da preferência de movimento reduzido do Windows ou do navegador. Não acrescentar um seletor para esse modo.
- Documentar a origem dos recursos que entram no projeto. Para geração, guardar ferramenta, prompt relevante e ligação às referências e aos derivados. Para recursos externos, confirmar licença e conservar créditos e avisos aplicáveis ao ficheiro. Usar dados de demonstração em capturas partilháveis.

## Previews do BitBuddies

- Quando for pedida uma preview, entregar uma página autónoma e responsiva em `.runtime/previews/<nome>/index.html`. Incluir nessa pasta os recursos locais, os dados de exemplo e os controlos necessários para experimentar a proposta. A página deve abrir diretamente em Chrome. Usar um servidor estático local quando necessário e entregar tanto o ficheiro como o endereço direto.
- Usar a página HTML autónoma para rever e aprovar propostas de design, interface e arte. Manter a proposta na pasta da preview até o utilizador pedir a aplicação ao jogo.
- Manter o modo de demonstração (`?mock=1`) para demonstrações e testes de integração no cliente real do BitBuddies. Usar os dados, os estados e as sementes do simulador para reproduzir cenários, como agentes a trabalhar, pedidos de aprovação ou muitas sessões abertas.
- Esta regra aplica-se a qualquer preview web do BitBuddies, incluindo HTML estático, protótipos e páginas servidas em `localhost`. Assim que o URL estiver pronto, abrir a preview através de `mcp__chrome_devtools__new_page({ url: URL_DA_PREVIEW, background: true })`. Usar um separador dedicado e deixá-lo em segundo plano para preservar o foco do utilizador.
- Fazer a verificação visual pelo mesmo MCP, usando o `pageId` devolvido para atuar no separador dedicado. Para rever a mesma preview, recarregar esse separador pelo MCP. Não usar o navegador integrado do ChatGPT, ferramentas `cua.*` ou comandos do sistema para abrir previews do BitBuddies.
- Antes de concluir, confirmar que a abertura pelo MCP foi executada e incluir o link direto da preview na resposta. Se o MCP estiver indisponível ou a abertura falhar, entregar o link, indicar o motivo e deixar a abertura automática por fazer.
- Nos pedidos de alteração sem preview, implementar no código-fonte, atualizar a instância live do BitBuddies e confirmar a alteração no endereço live antes de concluir.
- Nas publicações locais para a porta 5847, usar sempre o mesmo ficheiro de bloqueio exclusivo `.runtime/live-5847.lock`. Os scripts que chamam outro script de publicação devem manter o bloqueio até terminar a verificação live.
- Se a entrega live substituir o contentor diretamente via Docker Compose, executar também o comando `docker start` do binário BitBuddies (`npm run docker:start`). Isso religa a ponte do host ao novo contentor. Confirmar que o Codex e os anexos voltam a estar disponíveis antes de concluir.

## Verificação

- Em mudanças de artwork, seguir a secção [Previews do BitBuddies](#previews-da-bitbuddies) e verificar margens, transparência, escala e contraste em contexto. Para marca, verificar símbolo isolado em pequeno, assinatura, fundos claros e escuros.
- Em mudanças Rust, executar `cargo check --locked --workspace`. Alargar a verificação de acordo com o comportamento alterado.

## Ambientes de teste no Docker

- Criar cada ambiente de teste com recursos identificáveis e exclusivos da execução. Usar `docker run --rm` para contentores descartáveis. Com Compose, usar um projeto de teste próprio. Se for preciso construir imagens, usar um builder dedicado para poder remover a cache dessa execução.
- Preparar a limpeza antes de arrancar o ambiente. Executá-la ao terminar os testes, incluindo em caso de falha ou interrupção. Remover os contentores, as redes, os volumes, as imagens de teste, o builder e a cache criados para a execução. Remover também os logs, os ficheiros e as pastas temporárias que o teste gerou no host.
- Antes de concluir, confirmar que não ficaram recursos do teste no Docker nem ficheiros temporários no host. Limitar a limpeza aos recursos da própria execução e preservar a instância live e os ambientes de outros testes ativos.

## Migração do BitBuddies

- Consultar o [roadmap](ROADMAP.md) para o histórico da migração para a base Rust e as próximas fases do BitBuddies.

## Coautoria nos commits e branch principal

- Trabalhar e enviar as alterações diretamente para a branch `main`. Se houver necessidade de criar uma branch paralela (por exemplo, para evitar conflitos), pedir primeiro autorização ao utilizador e apagá-la (local e remotamente) assim que as alterações forem integradas na `main`.
- Manter sempre a identidade Git do utilizador como autor e acrescentar uma linha `Co-authored-by:` para cada IA que contribuiu de forma efetiva para as alterações incluídas no commit (por exemplo, Claude, Gemini CLI ou Codex).
- Quando uma sessão retoma, completa ou testa trabalho iniciado por outra IA, incluir **todas** as IAs que contribuíram para esse commit — nunca omitir a IA anterior nem atribuir os créditos apenas a quem faz o commit.
- Se a sessão apenas executar o commit/push de alterações feitas por outra IA (sem contribuições próprias ao código, testes ou documentação), incluir apenas a IA que produziu essas alterações e **não** acrescentar a própria sessão como coautora.
- Se houver dúvidas sobre que outra IA contribuiu para alterações pendentes na árvore de trabalho, confirmar com o utilizador antes de criar o commit.

## Ficheiros temporários e limpeza de testes

- Usa uma pasta temporária isolada por execução, respeitando a convenção do projeto. Não cries ficheiros temporários volumosos. Usa amostras pequenas e limita logs, capturas, exports e outros resultados ao mínimo necessário para validar a alteração.
- Assim que cada teste terminar, mesmo se falhar ou for interrompido, limpa os temporários dessa execução (por exemplo em `finally` ou no teardown). Depois de implementar e validar a alteração, remove também os scripts e dados descartáveis usados para diagnóstico e confirma que não ficaram temporários desse trabalho.
- Limita a limpeza ao que criaste para a tarefa. Preserva testes de regressão, fixtures reutilizáveis, alterações de terceiros e entregáveis pedidos, incluindo previews ainda em revisão.
