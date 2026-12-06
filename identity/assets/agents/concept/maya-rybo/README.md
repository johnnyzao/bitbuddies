# Maya and Rybo: approved visual references

On 4 December 2026 the user approved Maya variant 3 and Rybo variant 5, counting from the left in the original comparison sheets. These original sheets are visual references only.

- `maya-prancha.png`: generated with the built-in ImageGen tool from `Downloads/Maya/Retrato Digital/maya_01_corpo_inteiro_tres_quartos.png`.
- `rybo-prancha.png`: generated with the built-in ImageGen tool from `Downloads/Rybo/Retrato Digital/rybo_01_corpo_inteiro_tres_quartos.png`.
- Relevant prompt: create five separated full-body standing puppy variants for a three-quarter pixel-art office game, preserving each animal's distinctive coat, floppy ears and markings; vary the level of pixel detail while keeping pose and proportions comparable, with transparent background and no labels.
- The original visual comparison and revised animation study are local previews under `.runtime/previews/maya-rybo/` and `.runtime/previews/maya-rybo-animacao/`. They are not part of the source archive. Their font uses the same [Pixelify Sans licence](../../../brand/fonts/pixelifysans-OFL.txt) kept with the brand fonts.

The Maya and Rybo source portraits remain in the user's Downloads folders. These sheets contain all five original concepts so the approved choices can be compared in context.

## Approved game animation

On 6 December 2026 the user approved the full Round 3 animation set with **V5 · Olhos fechados** for the belly pose. The two game atlases ([Maya](../../../../../bitbuddies-frontend/src/art/pets/maya.png), [Rybo](../../../../../bitbuddies-frontend/src/art/pets/rybo.png)) copy pixels from `.runtime/previews/maya-rybo-animacao-r3/{maya,rybo}.png`, replacing row 3 with `.runtime/previews/maya-rybo-barriga-5/{maya,rybo}-v5.png`. Round 3 came from Claude Code and Codex. The five belly variants were authored by GPT-6.2 Astra against the approved sprites, using the user-provided photo only as an anatomical reference.

The runtime atlases are 640 × 448 RGBA pixels with eight 80 × 64 cells per row, in the order idle, walk, food, belly, bark, sit, sleep. The original ground rows are 56 (Maya) and 57 (Rybo). The [asset regression test](../../../../../bitbuddies-frontend/src/world/sim/office-pets.test.ts) freezes both delivered hashes.
