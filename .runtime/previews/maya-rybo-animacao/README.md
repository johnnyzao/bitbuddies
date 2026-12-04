# Maya and Rybo motion study

- Visual basis: the user's approved Maya variant 3 and Rybo variant 5, generated with ImageGen from the digital portraits. The full sheets are `maya-source.png` and `rybo-source.png`.
- Animation: GPT-6.2 Astra adapted the approved poses using local articulated meshes and added pixel-drawn low poses, legs, mouths and supporting details. Existing movement reference: the user's Rybo walking and playing sequences in `Downloads/Rybo/Retrato Digital/revisao_astra/`. The Universal LPC installation referenced by the skill was not present.
- Atlas: 640 × 448 pixels, eight 80 × 64 cells per row. Rows are idle, walk, food, roll, bark, sit, sleep. `timeline.js` records frame durations. Maya faces right; Rybo faces left. This study covers one view per animal; it does not establish four-direction coverage.
- `build.ps1` and `build.cjs` reproduce the atlas. The RGBA files used while rebuilding are removed by the build script. Source selection assumes the original comparison preview is still present in `../maya-rybo/`.
- The office scene and human offering food are illustrative. This is a review preview, not a game integration.
