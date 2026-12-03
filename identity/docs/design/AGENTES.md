# Agentes — estudo inicial

Direção de arte do GPT‑6.2 Astra, a partir da equipa de cinco robôs indicada pelo utilizador. Artes geradas com ImageGen integrado. O desenho usa um corpo bípede comum e diferencia os cinco agentes pela cor, expressão e distribuição do peso. As cores seguem a ordem da imagem de referência.

## Construção

- Cabeça baixa assimétrica, com um perfil hexagonal suavizado e uma pequena quilha junto à têmpora.
- Dois olhos de cerâmica inseridos diretamente na carapaça. Pupilas e pálpebras legíveis em poucos píxeis.
- Esmalte mate, tronco trapezoidal curto, articulações de grafite e botas de biqueira larga.
- Triângulo pequeno no peito e luz de cima à esquerda. Contorno seletivo azul-tinta.

| Posição | Esmalte de referência | Expressão |
| --- | --- | --- |
| 1 | Ocre `#D99A38` | Olhar firme, pés bem assentes |
| 2 | Prata `#C3CCD2` | Cabeça inclinada e olhar curioso |
| 3 | Carvão `#465268` | Pálpebras baixas, postura calma |
| 4 | Azul `#348ECC` | Sobrancelha levantada, peso num lado |
| 5 | Vermelhão `#D35445` | Sorriso curto e cotovelos abertos |

## Pranchas

- [Elenco](../../assets/agents/concept/agentes-elenco.png) com cinco figuras alinhadas para avaliar silhueta, expressão e paleta.
- [Vistas do modelo ocre](../../assets/agents/concept/agente-ocre-vistas.png) de frente, perfil e costas para comparar a carapaça, a quilha e as articulações.
- [Cinco alternativas de cabeça](../../assets/agents/concept/agente-ocre-cabecas.png), da esquerda para a direita: cúpula, hexágono, cápsula vertical, módulos laterais e trapézio. Todas usam a pose frontal e a paleta do modelo ocre para facilitar a comparação.

São pranchas estáticas de conceito com transparência. A direção propõe 32–48 px de altura por personagem em produção. A grelha nativa, as âncoras, as folhas individuais e os ciclos ficam para depois da escolha do chassis.

## Prompts ImageGen

### Alternativas de cabeça

A edição tomou a vista frontal de `agente-ocre-vistas.png` como referência.

```text
Edit as original BitBuddies v2 pixel-art visual-development sheet. Source has three views of ONE ochre robot. Use ONLY its leftmost, straight front view as the template for five differently shaped heads shown on identical copies of its same front-facing body. Produce ONE landscape comparison PNG with exactly five full-body robots in one horizontal row, equally spaced; each upside upright, front view only, same body size, same eye level, same baseline. Preserve reference body below the jaw as literally as possible on all five: short graphite neck, matte ochre trapezoid chest, small off-white downward triangle on chest, graphite elbow and knee hinges, mittens, same ochre boots, legs, placement, outline, colors, shading, straight relaxed neutral stance, similar head-to-body ratio. Use same independent round cream ceramic sockets, same dark pupils and same small neutral mouth on each character for a fair comparison. All five heads are bilaterally symmetrical. Shape alternatives IN THIS ORDER from left to right: (1) DOME: broad pillowy semicircular helmet dome, curved rising arc, short flat chin edge, flush shell. (2) FACETED: decisive wide low hexagonal pebble, straight level horizontal top and bottom, diagonal bevel corners, planar highlights. (3) VERTICAL CAPSULE: visibly taller and narrower than the others, uninterrupted pill curve, rounded top and chin. (4) SIDE PODS: compact round core head with a pair of distinct low-profile short circular mechanical ear-pods bolted symmetrically at eye level, one on each side; the pods visibly project sideways, no tall poles. (5) TRAPEZOID: flat narrow roof, both cheeks widen toward the jaw, wide straight lower edge with softly stepped corners, compact sturdy design. The five silhouettes should be easy to tell apart as black outlines; especially avoid making 1 or 5 look like 2. No pointed beak, raised side ridge, fin, visor, ears shaped like animal ears, crown, horn, headwear or hair. Use sharp low-resolution pixel clusters in the same matte ochre and navy/graphite palette as reference, opaque interior, three to four tones and clear cut edges, no smooth strokes, floor shadow, decoration, names, labels or typography. Each figure must fit with at least 28 pixels' outer margin and transparent separation so there is no overlap. Fully transparent background with genuine alpha. This is a clean game-avatar comparison of only the five heads via identical copy bodies.
```

### Elenco

```text
Use case: stylized-concept. Asset: a clearly legible lineup of five original BitBuddies v2 game-avatar robot props, an initial pixel-art design study on genuinely transparent background. Draw five full-body small friendly anthropomorphic bipeds made of matte enamel, one recognizable common chassis, five distinguishable moods and colors. From left to right warm ochre gold #D99A38, light silver-blue enamel #C3CCD2, slate charcoal #465268 with a clear cool edge so it reads on dark UI, ocean blue #348ECC, vermilion #D35445. These are colleagues of the same species at one consistent size. Design: a wide low flattened hexagonal pebble head, asymmetric upward ridge toward one temple and narrower chamfered chin; two independent round warm-ivory ceramic eye mounts set directly into the painted shell with dark pupils, pixel eyelids and directional glances; a tiny triangular enamel keel projecting just behind one temple and a small raised triangle on the chest; an exposed dark single-segment neck and graphite elbow joints; a short tapered trapezoid chest and tidy narrow hips; simple mitten-like one-thumb hands; two stance-ready legs and wide rounded toe boots. Tiny mouth slot beneath and between the oculars if useful, shallow cheek seam. Group relationship: no interactions between them, gold steady forward gaze and both feet planted, silver bright curious slight head tilt, charcoal lids relaxed and calm, blue playful alert eyebrow and weight on one leg, red short friendly smile with elbows gently out. Comfortable subtle neutral poses for game avatars; similar stance and exact same backbone/chassis tooling on all five. Front-facing within a softly raised 3/4 screen view, all feet on exactly the same visual base line, same character heights, 5 equally spaced figures with ample gaps, transparent negative space surrounding each figure, all parts visible, no shadows shared between them. Composition only those five full figures in one horizontal row, broad horizontal 3:1 framing. Clear true apparent 32–48px game resolution per character, integer-scaled pixel art with sturdy square clusters, near one-logical-pixel selectively dark blue-ink #20283B contour, obvious single grid, 3 or 4 coherent shades per enamel, light from top left, crisp no smooth gradient. Reference medium: carefully handcrafted 1990s tactical RPG sprites, no vector rendering. Highly expressive at avatar size through face and silhouette. Do not render external game assets, no square helmet or black visor covering both eyes, no metallic chrome or bright bloom, no tools, no hand props, no weapon, no writing, no labels, no badges, no scenery, no surface, no frame, no cards, no watermark. Transparent background in alpha.
```

### Vistas

A edição usou a prancha de elenco como entrada e tomou a primeira figura como referência.

```text
Use case: identity-preserve. Asset: a front/profile/rear model sheet in sharp pixel art, for the original ochre biped robot in the attached BitBuddies v2 lineup. The attachment is a construction reference. Use only the first robot (far left, matte ochre enamel), and preserve the art language and identity: the asymmetric flattened low head with stepped rising ridge and small secondary keel projection just behind the robot's left temple, two independent cream round eye sockets with black pupils, short one-pixel mouth, graphite articulated neck, short trapezoid torso with cream down-pointing triangle on the chest, graphite exposed elbow and knee segments, thumb-mitten hands and wide rounded boots. Draw three views of this one robot in the very same neutral upright symmetrical feet-apart stance, same exactly horizontal ground line and height, exactly front facing in the left image, orthographic strict profile facing to screen left in the middle (show one eye socket, its depth, and boots in profile), exactly rear facing in the right image (no face, show clearly where the tiny keel protrudes and how the rear armor plates wrap). The temple keel belongs to ONE fixed physical side of the head and the rear view must reverse its screen position relative to the front view. Avoid adding new parts such as backpacks, antennas, weapons, rounded square helmets or black visors. Very clean concept turnaround only these three full-body separate views, wide 3:1 crop, good negative space, all limbs within margins, no scenery, text, annotation, guidelines or shared shadows. Matte ochre with uniform 3–4 step color ramps, deliberately low apparent resolution around 40 pixels of figure height scaled up nearest-neighbor, crisp square pixels, no smooth gradients or bloom. Genuinely transparent background with alpha.
```
