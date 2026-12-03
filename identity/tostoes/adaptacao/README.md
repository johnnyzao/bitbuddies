# Adaptação dos Tostões à BitBuddies

O [Tostão BitBuddies](bitbuddies-64.png) usa o selo `01` ao centro da moeda de 64 px. O [exportador da identidade](../../assets/brand/bitbuddies/export.py) grava o selo em INKEDJAPAN++ sobre o campo creme do Farol com Crista.

[Comparação interativa](index.html) com a [T01 original](../tostao.png) e dois estudos. A prancha usa a paleta Farol atlântico em Dia e Noite, com a moeda ampliada e nos tamanhos de preço (15 px), carteira (32 px) e recompensa (96 px). As três versões podem ser vistas nas animações de recompensa.

- **Farol com T.** Azul atlântico nas pétalas e no filete do aro. Um reflexo amarelo curto no alto à esquerda. [PNG](farol-t.png)
- **Farol com Crista.** A mesma direção de cor, com a silhueta ascendente e os dois olhos da Crista em miniatura dentro do losango creme. [PNG](farol-crista.png)

O critério para o selo é reconhecer a Crista na recompensa e manter a flor legível no preço e na carteira. O estudo usa a T01 como referência da área principal, rebordo, posição e silhueta. A T01 continua a ser a moeda que abre por defeito na galeria.

## Origem

Direção artística revista com GPT-6.2 Astra a pedido do utilizador. Imagens editadas pelo ImageGen integrado a partir da [T01 oficial](../tostao.png) e do [símbolo da Crista](../../assets/brand/crista/crista-fixa.svg#simbolo). A segunda edição usou o primeiro resultado e a face da Crista rasterizada a partir do SVG.

| Variante | Fonte gerada |
| --- | --- |
| Farol com T | `exec-7554a920-10b9-4c29-a278-883b4be4650f.png` |
| Farol com Crista | `exec-b923f03e-3b2c-495e-846d-4eb3c6e8a40e.png` |

## Prompts usados

### Farol com T

Use case: precise-object-edit. Input image 1 is the exact EDIT TARGET, the original T01 Portuguese azulejo coin. Create an extremely close edited version for the BitBuddies game's currency preview. Please keep the source image geometry, position, pixel steps, dimensions, front-on view, thickness down and right, transparent alpha, ivory and cream field, four diagonal ornamental groups, navy main outline, relative placements, small T in the central diamond, and the exact 4-petal silhouette and negative spaces. Change only color locally: dial the bright primary cobalt fills in the four petals and narrow inner blue rim to a restrained Farol Atlantic medium blue near #21506C with somewhat lighter adjoining blue planes around #34779A where the source already has highlights. Keep the original dark navy separation. Add only one discreet short warm yellow #FFD16D reflected glint to the existing upper-left inner rim highlight, with the same stepped pixel forms, like a few pixels, no new feature or secondary yellow segments. Keep the engraved background and cream surfaces faithful. Preserve the existing pixel artwork and legibility at 15, 32 and 96px. No redraw or redesign, no other motifs, no text besides its original tiny T, no props, no extra objects, no shadow outside the coin. Output one complete isolated coin on genuine transparency, centered on the same square canvas with narrow clear margin, never cropped.

### Farol com Crista

Use case: precise-object-edit with a supporting logo reference. Input image 1 is EDIT TARGET: the exact coin just created, T01 in BitBuddies's Atlantic blue with the very small yellow glint. Input image 2 is a SHAPE REFERENCE ONLY: the BitBuddies Crista pixel-art mascot face. Make a tiny surgical replacement of just the small letter T inside the existing clear central cream diamond. In exactly its place draw a tiny stepped Crista maker's stamp in the same dark navy, using the distinctive one-sided upward crest rising stair-step to the right and two small open eye openings. Keep the angular outline recognizable but simplify interior to 1 or 2 pixel marks. Keep generous cream border in the existing diamond. Keep the tiny stamp about 1.2 times the width of the previous T at most, never resize or reimagine the diamond. The orientation is the original reference face, wide-low left and higher right. Do not use the second image as a whole coin or paste a gray rectangle; translate its face to a two-tone engraved maker's mark in navy and ivory. All other pixels of the first image should be retained, including four blue petals, yellow glint at top left, existing engraved texture, cream tones, edges, original pose and alignment, transparent alpha, and visual thickness. No other text or decorations. Output just this one complete centered isolated square coin.
