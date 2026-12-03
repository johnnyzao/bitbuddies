# Estudos 3D dos agentes

**Elenco 3D aprovado pelo utilizador em 28 de novembro de 2026.** Os seis renders em PNG com transparência passam a integrar a Identidade do BitBuddies.

O GPT‑6.2 Astra definiu a direção de arte a partir do [elenco aprovado em pixel art](ELENCO-AGENTES.md). O ImageGen integrado gerou cada render com o PNG aprovado da respetiva personagem como referência. [Prancha comparativa](../../assets/agents/concept/elenco-3d/index.html)

## Prompt comum

```text
Use case: stylized-concept. Asset type: coordinated character concept art for the BitBuddies agent identity. Use the single supplied approved pixel-art PNG as exact sculpting reference. Produce one studio-quality PBR 3D character render, exactly one full-body articulated tabletop-scale robot in an upright neutral stance, matching the reference character's pose, facing, body proportions, expression, major silhouette and every distinct color block. Translate pixel stairs into continuous contours, broad molded volumes, restrained bevels and physically plausible overlapping thickness. Use satin pigmented shell, dark matte mechanisms, and ceramic insets where present. Camera almost orthographic, nearly frontal with just enough side plane to show depth, at mid-body height, both eyes and both boots visible. Large soft key from upper left with pale neutral fill, only soft ambient occlusion in mechanical joints. Square image, centered with 10–12% transparent margins and no clipping. Genuine transparent background including chassis gaps; no ground plane, ground shadow, plinth, additional characters, backdrop, text, logo, accessories, greeble or glossy chrome. Keep the approved face and do not substitute a common robot face.
```

## Instruções por personagem

### BitBuddies

[Referência aprovada](../../assets/agents/concept/elenco-bitbuddies/bitbuddies.png) · [Render 3D](../../assets/agents/concept/elenco-3d/bitbuddies.png)

```text
BitBuddies: wide squat ochre helmet with integrated sail ridge rising toward the viewer's RIGHT, two independent round cream ceramic eyes with graphite pupils and a very small horizontal mouth. Recessed downward cream triangle on ocre trapezoid chest, graphite collar and knee mechanisms, short limbs, ochre mitten hands and broad ochre boots. Satin ochre pigment, no gilding or birdlike profile.
```

### Latina

[Referência aprovada](../../assets/agents/concept/elenco-bitbuddies/latina.png) · [Render original](../../assets/agents/concept/elenco-3d/latina.png) · [Render 3D com recorte revisto](../../assets/agents/concept/elenco-3d/latina-recorte.png)

```text
Latina: tall slim ivory robot. High domed shoulder at viewer LEFT. Exactly one navy structural spar slopes from upper LEFT to lower RIGHT into a big hip wheel, with terracotta attachment rings. One convex ivory sail panel with a broad structural tension fold. Round ivory face with small dark eyes, terracotta ear caps, long separated legs and narrow boots. Keep the original diagonal and asymmetry.
```

O recorte revisto usa o render original como referência de edição no ImageGen.

```text
Use case: background-extraction. Edit only the alpha/background of the supplied existing Latina 3D render. Keep the character itself pixel-for-pixel if possible: the exact round head and gaze, ivory molded sail, navy diagonal spar, high shoulder at frame left, terracotta joints, long legs, dark gloves, pose, camera, colors, shading, position and scale. The current PNG has a low-alpha chalky illuminated halo around the head and arms and in the spaces between limbs. Remove the halo and all background pixels; retain only the opaque robot silhouette with a tiny correctly antialiased edge. True zero-alpha clear space everywhere outside physical hard surfaces, between the arms and torso, between legs, above the head, and beneath the boots. No glow, bloom, floor, shadow, backing layer, checkerboard or new objects. Preserve the whole figure within a square transparent canvas.
```

### Lume

[Referência aprovada](../../assets/agents/concept/elenco-bitbuddies/lume.png) · [Render 3D](../../assets/agents/concept/elenco-3d/lume.png)

```text
Lume: short, wide, egg-shaped plum body and tiny hooded dark aubergine face with two cream ring eyes. Exactly two thick curved plum chest-shell halves surround a narrow vertical tapered amber aperture with a yellow core and only a short local amber reflection. Rounded shoulders and short separate boots. Preserve warm orange trim on existing wrists and shoulders.
```

### BitBuddies Austral

[Referência aprovada](../../assets/agents/concept/elenco-bitbuddies/austral.png) · [Render 3D](../../assets/agents/concept/elenco-3d/austral.png)

```text
BitBuddies Austral: tall narrow midnight-blue/periwinkle skeletal frame. Small horizontal blue capsule head and two cream eyes. The open trapezoidal chest tapers inward to waist, with exactly four main cream beam-end pins (two at shoulders, two close but separate at hips). Preserve subsidiary elbow, knee and ankle accents as pictured. Solid two-faced struts around absolutely clear air through the chest, with a real alpha hole. Match the reference proportions and pose.
```

### Dobra Solar

[Referência aprovada](../../assets/agents/concept/elenco-bitbuddies/dobra-solar.png) · [Render 3D](../../assets/agents/concept/elenco-3d/dobra-solar.png)

```text
Dobra Solar: wide compact copper and pale pink robot, squat faceted rectangular head, two small recessed magenta eyes and broad boots. Exactly FOUR broad folded triangular chest plates meet at ONE small copper square hinge, alternating in color just as pictured. Show thickness and overlapping lower plates. Dark plum fists, large dark boots with copper toe insets.
```

### Arco

[Referência aprovada](../../assets/agents/concept/elenco-bitbuddies/arco.png) · [Render 3D](../../assets/agents/concept/elenco-3d/arco.png)

```text
Arco: exactly THREE mint/teal inflated shell lobes (crown and two large lateral lobes curving down to elbow bearings), divided by exactly TWO upper seams. Preserve dark teal lower blocks on the lateral lobes, cream smiling face tucked below crown, mint breastplate and very slim exposed mechanical legs. Burnt-orange fingers and toe caps. Preserve two generous open windows of air between arms and waist and the original wrist bearings.
```
