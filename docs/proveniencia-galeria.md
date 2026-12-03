# Proveniência da galeria do BitBuddies

## Alterações na distribuição

- **Mobiliário.** O catálogo de 46 tipos foi descrito a partir dos modelos BitBuddies (`mobiliario-astra-escritorio.js` e `mobiliario-astra-comum.js`) e das 137 edições do manifesto próprio. `mobiliario/catalog-data.js` reúne famílias, títulos, encaixes, variantes, estados e pormenores. A galeria não lê o inventário Habblaud. Os ficheiros PNG e os seus hashes, a caixa da arte, a margem, as âncoras de parede e chão e os parâmetros das ligações mantêm-se.
- **Interiores.** O perfil do móvel em `identity/assets/workspace/concept/catalogo/pieces.js` era desenhado por rotinas adaptadas de `client/src/art/furniture/kit.ts` do Habblaud. O perfil é agora pintado em faixas locais a partir das dimensões e materiais do BitBuddies. Os desenhos mantêm-se.
- **Doca.** `identity/escritorio/painel/demo.mjs` indexa as próprias sessões fictícias por projeto e sessão principal e pesquisa os seus cartões localmente. Continua a ignorar acentos, a aplicar filtros de conta, a abrir fichas e a mostrar o principal se um subagente corresponder. As tarefas continuam a somar o projeto completo. O mesmo ficheiro fornece as sessões da prévia Entrada.
- **Referências distribuídas.** Saíram o inventário visual em `identity/inspo/habblaud/`, a antiga lista de fontes do bundle em `identity/assets/workspace/habblaud/`, as quatro cópias do aviso MIT ligadas a essa matéria e a cópia que `build:gallery` escrevia fora de `identity/`. Saiu da prévia dos anéis a comparação com a pulsação azul do Habblaud. Os anéis próprios continuam disponíveis.
- **Estudo do selo 01.** O atlas anterior, exportado de `art/character/human-render.ts`, continua excluído. A página usa desenhos humanos próprios da galeria em `identity/assets/agents/human-previews/`, gerados por `tools/generate-identity-preview-humans.py` sem carregar o renderizador da aplicação ou arte externa. O mesmo elenco serve de escala nos catálogos e nos exemplos de ícones e componentes. Os robôs originais mantêm-se apenas no arquivo histórico.

## Passagem à aplicação

Os créditos sobre a renderização dos subagentes e o crachá ao pescoço dizem respeito ao cliente. As prévias atuais da galeria usam figuras humanas próprias. Os cenários históricos podem conservar `identity/assets/agents/concept/sprites-escritorio/robots.js`. Nenhum destes caminhos importa os renderizadores TypeScript do cliente.

O estado atual dos consumidores da aplicação, do Circuit e dos avisos é acompanhado no [relatório de proveniência da distribuição](PROVENIENCIA.md).

## Inspiração e avisos

As ligações externas à implementação de referência e a página de comparação antiga foram retiradas. O Universal LPC continua creditado como referência de movimento.

A galeria conserva os avisos OFL de Pixelify Sans, Jersey 15, Tiny5 e Bytesized, os avisos MIT de Three.js e CC0 de Simple Icons na landing Axial. Não depende do aviso MIT da aplicação.

## Verificações

- `npm run build:gallery` e `node --test tools/test-identity-gallery.mjs` passaram. O teste compara as 137 especificações e todos os PNGs publicados com o manifesto, cobre a pesquisa e confirma as ausências e os avisos de terceiros. O perfil do catálogo de interiores produziu o mesmo resultado de píxeis em 148 combinações de peça, tema e modo face à versão anterior.
- Foram seguidos os recursos de todas as páginas HTML publicadas, incluindo imports, pedidos dinâmicos, folhas de estilo, imagens, fontes e ligações locais. A comparação do build com os 589 ficheiros de Habblaud v1.0.3 (`faa1a012b5fbf632c66dc6801c5383e53a542406`) não encontrou ficheiros idênticos nem blocos contínuos de cinco linhas de código idênticas com pelo menos 100 carateres após normalização. Esta comparação complementa a revisão manual dos casos declarados nos créditos e no código.
- O Google Chrome 158 abriu 36 rotas e verificou 75 ligações internas no candidato e na [instância live](http://127.0.0.1:5847/identity/). Foram exercitados acabamento, pormenor, estado, família, navegação pelo histórico, descarga PNG e hash, pesquisa sem acentos, filtros de conta, ficha do subagente, Entrada, anéis e a seleção, passagem do rato, caminhada e recompensa do selo 01. Os endereços retirados, incluindo o do atlas humano, devolveram 404. Os recursos pedidos pelas páginas verificadas ficaram todos sob `/identity/`, sem erros de consola ou HTTP.
- A publicação final de 2 de dezembro de 2026 partiu da imagem ativa e preservou a entrega concorrente do selo 01. Manteve `.runtime/live-5847.lock` até ao fim das verificações. Os 495 ficheiros da galeria live corresponderam aos hashes do candidato. A impressão digital dos ficheiros estáticos fora da galeria e o aviso da aplicação ficaram iguais aos anteriores. O comando `bitbuddies-backend docker start` restabeleceu a ponte do host. Foram confirmados o Codex, a ponte Claude e o acesso a um anexo existente.
