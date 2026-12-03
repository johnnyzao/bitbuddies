# Auditoria da prévia R09

## Decisão

A R09 guardada deixou de distribuir material identificado como herdado do Habblaud. Saiu apenas a cópia do aviso MIT desta pasta. Mantêm-se os avisos OFL e o crédito histórico pela referência de funcionamento das portas e visitas. A decisão não se estende aos estudos anteriores, ao Circuit live, à aplicação ou às respetivas distribuições. A exclusão da R09 da galeria publicada mantém-se.

## Inventário e origem

| Ficheiros | Origem verificada |
| --- | --- |
| `map-art.js`, `layout.js`, `extension-art.js` | Rua-oficina original da R01, planta própria e extensão do Rui da R03–R05. As versões atualmente entregues coincidem com as da R08 e da cópia R09 anterior. |
| `blocks-art.js`, `blocks-layout.js`, `blocks-world.js`, `landscape-art.js`, `street-art.js` | Catálogo de blocos da R06, margem e paisagem da R07, acabamento e pavimento contínuo da R08. Coincidem com a cópia R09 anterior. Os desenhos são feitos no Canvas a partir de volumes, máscaras, padrões e paletas da prévia. |
| `ambience.js`, `environment-layout.js`, `growth.js` | Corrente, gaivotas e iluminação do passeio da R07. Sinal, pavimento e revelação de fachadas da R09. Coincidem com a cópia R09 anterior. |
| `index.html`, `preview.css`, `preview.js` | Interface do estudo, evoluída desde a R01. O HTML e o CSS coincidem com a variante R09 guardada antes da substituição. O JavaScript mantém o mapa e os interiores fictícios. Entrar e sair muda o estado local e reposiciona o avatar na soleira. A referência histórica do Habblaud World usava uma sessão de visita, instantâneos de um edifício remoto e comandos de rede. |
| `motion.js`, `actors.js` e respetivas fontes | Geração local a partir de `motion-source.ts`, `navigation.ts`, `controls.ts`, `viewport.ts` e `actors-source.ts`. O movimento trabalha em coordenadas da planta e verifica segmentos no passeio, sem `LocalPlayer`, A* do cliente ou amostras de rede. O renderer recorta o atlas local. O build confirma as entradas e não emite imports nem auxiliares de dependências. |
| `assets/cast.png` | Igual, byte a byte, ao atlas da galeria e à regeneração isolada com `tools/generate-identity-preview-humans.py`. SHA-256 `e65df8dfb6099c92447d890fd4d60823fd9e9cfb4b4688831310f7b21870ff41`. |
| `assets/icon-32.png` | Igual, byte a byte, ao símbolo aprovado em `identity/assets/brand/bitbuddies/`. SHA-256 `c2341384c4c74dc12b57118d1bf6ef0b764d54531875ca906dd6656a028e4eec`. |
| `assets/pixelifysans.ttf`, `assets/jersey15.ttf` e respetivos avisos | As duas fontes e os dois avisos coincidem, byte a byte, com `identity/assets/brand/fonts/`. Os avisos OFL permanecem com as fontes. |
| `build.mjs`, `*.test.mjs` e documentação | Ferramenta de geração, testes da planta, ambiente, crescimento e movimento, e histórico da própria prévia. Não são carregados pela página. |

## Evidência e repetição

- O comparador do repositório analisou os 35 ficheiros da pasta antes da retirada do aviso contra os 589 ficheiros da [revisão Habblaud v1.0.3](https://github.com/marmottajr/habblaud/commit/faa1a012b5fbf632c66dc6801c5383e53a542406). A única correspondência integral foi o aviso MIT, com fins de linha normalizados. Não houve correspondências de imagens em RGBA nem blocos de quatro linhas significativas de código. Para repetir, disponibiliza a revisão num clone local e corre `python tools/audit-upstream-provenance.py --upstream CAMINHO_DO_CLONE --compare-pixels`. Filtra o resultado pelo prefixo `identity/circuit/r09-proposta-ui/`.
- Uma segunda comparação, por sequências a partir de 18 tokens sem comentários nem espaços, sinalizou operações elementares. A inspeção dos casos confirmou fórmulas de distância, limites de densidade de ecrã, `fillStyle` seguido de `fillRect`, ordenação por profundidade, flexbox, inicialização de argumentos e vizinhança de grelha em testes. Não mostrou uma rotina específica, tabela de arte ou recurso partilhado. A decisão combina esta triagem com a origem positiva de cada grupo da tabela. A ausência de correspondências exatas, por si só, não prova independência.
- `node identity/circuit/r09-proposta-ui/build.mjs --check` confirma os dois bundles distribuídos. No Chrome, servido apenas o diretório da prévia, a página carregou a folha de estilos, 14 scripts e quatro recursos gráficos e tipográficos locais. Não houve pedidos ao backend ou a outras origens. As duas licenças de fonte são distribuídas junto aos recursos, mas o navegador não precisa de as pedir para desenhar o mapa.
