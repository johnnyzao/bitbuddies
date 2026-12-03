import type { HairStyle } from '../api';
import type { View } from './office-human-motion';
import type { PixelBuf, Palette } from '../core/pixbuf';

// 14 grating columns, with ears and eyes aligned by fittings of accessories.
// The L/s/S/D planes draw the forehead, nose and face in shadow.
const mask = (rows: readonly string[]) => ({ x: 0, y: 4, rows });
export const FACES = {
  down: mask([
    '....LLLLss....',
    '..LLLLLLssss..',
    '.LLLLLsssssSS.',
    '.LLLLssssssSS.',
    '.LLsssssssSSS.',
    '.sLLsssssssSS.',
    'LsLWeLsLWeSSSr',
    'rSLsELsLsESSrS',
    '.SbbssnNsbSSS.',
    '..sLssmmssSS..',
    '...ssssSSSD...',
  ]),
  up: mask([
    '....LLLLss....',
    '..LLLLLsssss..',
    '.LLLLssssssSS.',
    '.LLLLssssssSS.',
    '.LLLssssssSSS.',
    '.LLsssssssSSS.',
    'LsLsssssssSSSr',
    'rSLsssssssSSrS',
    '.SLssssssSSSS.',
    '..ssssssSSSS..',
    '...ssSSSSSD...',
  ]),
  side: mask([
    '....LLLsss....',
    '..LLLLLsssss..',
    '.LLLLLsssssSS.',
    '.LLLLssssssSS.',
    '.LLLssssssSSS.',
    '.sLLssssssSSS.',
    '.LWeLsSsLrSSS.',
    'LLsELsssrrSSS.',
    '.NbbsLsssSSS..',
    '.smsssssSSS...',
    '..sssssSSD....',
  ]),
} satisfies Record<View, ReturnType<typeof mask>>;

type Crown = readonly [x: number, y: number, ...rows: string[]];

// The caps start at different heights, the clippings on the lower edge are mechas,
// drawn on the same grid of the ear to keep the glasses and beard aligned.
const CROWNS: Record<HairStyle, Crown> = {
  short: [0,2, '....hhhhhooo','..hHHHHhhooood','.hHHhhhooooodd','hhhooooooddddd','hooooooddd...d','ooddd..d.....d','dd...........d'],
  buzz: [1,3,'...hhzzzz...','.hhhzzzzzzzz','hzzzzzzzzzzd','zzzzzzzzdddD','zzd.....dddD','zz.........d'],
  spiky: [-1,0,'.....h....o....','...h.hho.oo....','.h.hHHhoooood.o','.hhHHHhooooodod','hhHHhhoooddoodd','hhhoooooooddddd','.oododd..dd..dd','.dd..d.......dd'],
  side_part: [-1,2,'.......hhhho...','....hhHHHhhood.','..hHHHHhhoooddd','.hHHHhhooooddod','hhhhoooodd.hood','hhoooodd....odd','.oodd........dd','.dd..........dd'],
  curly: [-1,2,'...hh...hh.....','.hhHHhhHHhh.oo.','hhHHhooohhoooood','hhoooohhhhoooodd','.hhoohooooddodd','oooodooooddoddd','.oddd..dd..ddd.','.dd..........d.'],
  afro: [-2,0,'.....hhh..ooo.....','...hhHHHhhooooo...','.hhhHHhhoohhhoood.','hhHHhhhhoohhoooodd','hhooohhhoooooooddd','ohhhoooooooddooood','hoooooddoooooooddd','.ooddoodddooddddd.','.ooddd.....ddoodd.','..ddd........ddd..'],
  bob: [-1,2,'....hhhhhooo...','..hhHHHhhoooood','.hHHhhhoooooodd','hHHhhoooooddddd','hhhoooooooddodd','hhhoodd......od','hood.........od','hod..........dd','od...........dd','od...........dd','.d...........d.'],
  long: [-1,2,'.....hhhooo....','...hHHHhhoooo..','.hhHHhhhoooodd.','.hHHhhooooodddd','hhhhooood..oodd','hhooodd.....odd','hood........odd','hod.........odd','hod.........odd','od..........odd','od..........odd','d...........odd','............od.'],
  ponytail: [0,2,'....hhhoooo...','..hhHHhhoooo..','.hHHhhhooooodd','hhhhoooooodddd','hhooooodd..odd','hoodddd.....dd','dd..........dd'],
  bun: [0,0,'......hhho....','.....hHHhoo...','....hhhhhodd..','..hhHHHhhoood.','.hHHhhhooooodd','hhhhoooooddddd','hhooddd....odd','oodd........dd'],
  pigtails: [0,2,'...hhh..ooo...','.hhHHHhhooooo.','hhHHhhhooddood','hHHhhooooddood','hhhoodd.oddodd','hoodd....ddood','odd........odd'],
  mohawk: [0,0,'......hh......','.....hHho.....','.....Hhhoo....','....hHhhod....','..zzhhhoodzz..','.zzzhhhoddzzd.','.zzzhhoddzzzd.','.zz..odd..zdd.'],
  bald: [3,5,'.kkk','kkk'],
  wavy: [-1,1,'.......hhho....','....hhHHHhhoo..','..hhHHHhhoooood','.hHHhhhoooooodd','hHhhoooohhooodd','hhooooddohhoodd','hooood....oddod','.ood......oddod','.dd........odd.','............dd.'],
};

// The stripe and profile snails converge above the ear; the forehead is free.
const SIDE: Partial<Record<HairStyle, Crown>> = {
  short: [0,2,'....hhhhhho...','..hhHHHhhoood.','.hHHhhhooooood','hhhhoooooooddd','hooooddooodddd','oodd....oodddd','dd......ooddd.','.........ddd..'],
  side_part: [-1,2,'.......hhooo...','...hhhHHhhoood.','.hhHHHhhhoooood','hhHHhhhoooooodd','hHhhooooooddddd','hoooodd....oodd','.ddd.......oodd'],
  spiky: [-1,0,'......h...o....','..h...hh.oo..o.','..hh.hHhooodoo.','.hhHHHhhoooodd.','hhHHhhhoooooodd','Hhhhooooooodddd','hooodd...oooddd','.dd......ooddd.'],
  mohawk: [-1,0,'......hhho....','....hhHhhhoo..','...hhHHhhoood.','..hHHhhhoooood','.hHHhhoodddood','..hhoddzzzzoood','...dzzzzzzzzodd','.....zzz.zzz.dd'],
};

export function drawCrown(b: PixelBuf, style: HairStyle, view: View, x: number, y: number, palette: Palette): void {
  const pattern = view === 'side' ? SIDE[style] ?? CROWNS[style] : CROWNS[style];
  const [cx, cy, ...rows] = pattern;
  b.stamp(rows, x + cx, y + cy, palette);
}

