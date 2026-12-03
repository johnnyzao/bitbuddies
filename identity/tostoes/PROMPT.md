# T01 — refinamento pedido pelo utilizador

Ferramenta: ImageGen integrado; edição com cinco referências; `transparent_background: true`. Arte aprovada em 23/10/2026, copiada sem edição para `tostao.png`. A T01 original está preservada em `references/t01-original.png`. Os quatro recortes do utilizador estão preservados em `references/`, pela ordem original. Origem do resultado: `exec-89a27f1c-17b1-4c4a-b06d-2c0c4dd1ba91.png`. Cópia usada pelo cliente em `apps/client/public/identity/tostoes/tostao.png`, relativa à raiz do projeto.

## Prompt efetivamente usado

Use case: precise-object-edit. Edit the supplied T01 coin, do not redesign it.
Inputs in order:
Image 1 is the EDIT TARGET: the complete original T01 Azulejo coin.
Image 2 is a supporting REFERENCE for the existing warm cream face color; preserve that exact color/material.
Image 3 is a supporting REFERENCE for the fine decorative background pattern of T02, not for its blue background color.
Image 4 is a LOCATION REFERENCE showing the small pale diamond/lozenge at the very center of T01.
Image 5 is a SHAPE REFERENCE for the slab-serif capital T letter from T02, not for the surrounding coin.

Make ONLY these two requested refinements:
1. Keep the existing ivory/warm cream face of T01 unchanged in color, but enrich the exposed cream spaces between the big floral motif and the rim with the decorative pattern seen behind the T in image 3. Use similar small geometric azulejo lozenges, crosses and angular connecting ornamental lines, adapted into restrained low-contrast pale blue-grey and warm ivory engraved linework ON THE CREAM FIELD. The background must unmistakably remain light warm cream, not become blue. The added ornament should be visible yet subordinate to the bold original flower; avoid crowding the original four small diagonal accent crosses, do not cover or replace the big petals or original outlines.
2. Add ONE very tiny capital T INSIDE the existing small warm-cream diamond at the exact center of the original flower (the location shown in image 4). The T must use the recognizable slab-serif silhouette of the T from image 5, shrunk drastically, occupying at most about half the width and half the height of this little cream diamond. Keep generous visible cream margin around the T. Use ivory fill with a very fine dark-navy outline and a tiny navy offset for legibility on the cream field. The central T should read as a discreet maker's mark on close inspection, never dominate the coin. Do NOT enlarge the central diamond or the T.

Hard invariants: preserve the original T01 coin composition, near-frontal orientation, position, scale, circular silhouette, thick ivory rim with blue double rings, exact four main blue petals and their cream interiors, dark outlines, small diagonal accents, stepped pixel-art edges, shading/highlights and lower-right thickness. Retain all original cream areas and navy/cobalt palette. No extra border, no new medallion, no larger central badge. Preserve original transparency outside the coin. No background, text labels, numbers, extra letters, hands or props.
Output: the complete refined T01 coin as a single isolated transparent PNG, same composition as image 1.
