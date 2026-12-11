const empty = "........................";

// GPT-6.2 Astra pixel study of the local .codex/assets/codex-logo.png.
// The stepped lilac, periwinkle and ultramarine bands follow the source gradient.
// The stepped outer lobes and the transparent chevron are fixed. Only the cursor fills in.
const cloud = [
  empty,
  empty,
  ".........rrrr...........",
  ".......rrllllr.rr.......",
  "......rlllllllrllrr.....",
  "......rllllllllllllr....",
  "....rrlllllllllllllr....",
  "...rlllllllllbbbbbbbr...",
  "..rbbbbbbbbbbbbbbbbbr...",
  "..rbbb..bbbbbbbbbbbr....",
  "..rbbbb..bbbbbbbbbbbr...",
  "..rbbbbb..bbbbbbbbbbbr..",
  "..rbbbbb..bbbbbbbbbbbr..",
  "..rbbbb..bbbbbuuuuuuur..",
  "...ruuu..uuucccccuuuur..",
  "...vuu..uuuucccccuuuv...",
  "...vuuuuuuuuuuuuuuuuv...",
  "....vuuuuuuuuuuvvvvv....",
  "....vvvvvvvvvvvvvv......",
  ".....vvvvvvvvvvvvv......",
  ".......vvv.vvvvvv.......",
  "...........vvvv.........",
  empty,
  empty,
];

// Clawd, as pictured in https://github.com/anthropics/claude-code/issues/8536
// and in the Claude Code startup banner. Clay orange, burnt sienna and espresso
// keep its broad rectangular face and paired feet readable on both portrait tiles.
const clawd = [
  empty,
  empty,
  empty,
  empty,
  empty,
  "....ssssssssssssssss....",
  "....soooooooooooooos....",
  "....soooooooooooooos....",
  "....sooaooooooooaoos....",
  "....soobooooooooboos....",
  "....sooekooooookeoos....",
  ".soooooooooooooooooooos.",
  ".soooooooooooooooooooos.",
  ".sssoooooooooooooooosss.",
  "....soooooooooooooos....",
  "....soooooooooooooos....",
  "....ssssssssssssssss....",
  ".....oo.oo....oo.oo.....",
  ".....oo.oo....oo.oo.....",
  ".....ss.ss....ss.ss.....",
  empty,
  empty,
  empty,
  empty,
];

// The tall, one-pixel eyes close to a two-pixel horizontal line on the lower row.
const eyelids = ["eeo", "oeo", "ooe", "ooe", "oeo", "eeo"];
const cursor = [".", "f", "u", "u", "f", "."];

type UsagePortraitArt = { palette: Readonly<Record<string, string>>; frames: readonly (readonly string[])[] };

export const usagePortraitArt: Readonly<Record<'codex' | 'claude', UsagePortraitArt>> = {
  codex: {
    palette: { r: "#6269CD", l: "#ABA4FF", b: "#859BFF", u: "#657BFA", v: "#4954DA", f: "rgba(101,123,250,0.5)" },
    frames: cursor.map(fill => cloud.map(row => row.replaceAll("c", fill))),
  },
  claude: {
    palette: { s: "#AF6648", o: "#DC906A", e: "#382720" },
    frames: eyelids.map(([top, middle, lash]) => clawd.map(row =>
      row.replaceAll("a", top).replaceAll("b", middle).replaceAll("k", lash))),
  },
};
