# Estudos de entrada do BitBuddies

Depois desta ronda, o utilizador pediu uma aproximação à abertura Axial Studio/SAMS e escolheu a [Chegada em 3D](axial/README.md) como a entrada a desenvolver.

Três protótipos do primeiro ecrã com direção criativa do GPT‑6.2 Astra. A referência de movimento é a [entrada do BitBuddies Legacy](../../../bitbuddies-legacy/docs/LANDING.md), em particular o uso de personagens, luz e ações curtas para apresentar o produto.

| Estudo | Ação |
| --- | --- |
| [Acender a oficina](index.html?cena=oficina) | Luz sequencial na receção, nos postos e na bancada. O agente ocre sobe à soleira e o botão alterna as luzes. |
| [Olho no olho](index.html?cena=mascote) | Um retrato do agente ocre, que inclina a cabeça ao cumprimentar. |
| [Passa a peça](index.html?cena=equipa) | A peça avança de BitBuddies para Latina e Arco. O botão repete a ação. |

O cabeçalho usa a [marca BitBuddies](../docs/design/IDENTIDADE-VISUAL.md#identidade-bitbuddies-aprovada), com as fontes Pixelify Sans e Jersey 15. O [elenco](../docs/design/ELENCO-AGENTES.md) anima imagens e formas CSS em camadas. As ações são demonstrativas e operam dentro de cada cena.

## Abrir localmente

A partir da raiz de `bitbuddies`, abrir `identity/landing/index.html` num navegador ou servir o projeto em `127.0.0.1` e abrir `/identity/landing/`. O seletor no cabeçalho permite mudar de estudo. Quando servida pelo navegador, cada proposta tem um URL direto.

## Arte da oficina

[oficina.png](oficina.png) foi gerada com o ImageGen integrado a partir do [tilemap próprio do BitBuddies](../assets/workspace/concept/escritorio-bitbuddies-tilemap.png) como referência do espaço e do mobiliário. O palco é um estudo de iluminação e perspetiva. Os três agentes são sobrepostos pelo HTML a partir dos PNGs aprovados.

Prompt usado no ImageGen

```text
Generate ONE wide landscape cinematic pixel art background for the BitBuddies website hero, original 16-bit style hand placed hard pixel clusters. The input is BitBuddies's own workspace tilemap: use it as inspiration for the recognizable modern cozy multi-room computer office, furnishings and mint/ochre color accents; do not copy its overhead plan or green grass. Show an oblique elevated view into a beautiful roofless three-room split-level workshop diorama at blue hour, with architecture dominating the RIGHT 61% of frame and empty almost uniform very dark navy ink negative space on entire LEFT 39% for HTML title (DO NOT render any text). The office is isolated and fades into a deep ink navy floor and backdrop, no rectangular image border, no exterior countryside, no landscape horizon, very dark edges. Perspective orthographic isometric-like 3/4, camera high enough to see floor, closer like a hand-built architectural model. Glass front entry and a broad stair down at front near x60% y82%, two readable workstations with small PC screens, a connected review room with desk, beautiful small shelving details, grid of wood parquet and stained cool grey tiles, a few geometric green plants. An ink blue structural shell with rich small amber tungsten detail in the reception and teal pools of screen light, dusky dark lavender shadows. Let received lighting reveal real architectural volumes, not glow filter, a sophisticated restrained studio look. Square stepped pixel clusters, no modern gradients inside the illustration, no antialiased geometric lines, no shiny 3D plastic, NO characters, NO lettering anywhere, NO glyphs, no website UI, no border. Allow room above the diorama in the top 11% and below in the bottom 6%. Keep the silhouette memorable, make it look like a careful cinematic pixel game background, compact single perspective with stairs at center-right and room wings stepping to the back-right. Source image is reference for fictional office only. Ink background target #0c111e. The goal is a deliverable background art asset, not a website screenshot.
```
