import { families } from './rooms';

type Theme = (typeof families)[number]['theme'];
type Surface = 'original' | 'boards' | 'basket' | 'tiles' | 'stone' | 'rosettes';
export type Finish = {
  name: string;
  materials: readonly string[];
  surface: Surface;
  theme: Theme;
};

type Alternative = Omit<Finish, 'theme'> & { theme: Partial<Theme> };
const alternatives: readonly [Alternative, Alternative, Alternative][] = [
  [
    {
      name: 'Whitewashed pine', materials: ['Whitewashed pine', 'Cobalt tiles', 'Light wood'], surface: 'boards',
      theme: { floor: ['#dbbe95', '#e3c9a1', '#d2b88e', '#b69b76'], wall: '#f0e2c6', trim: '#e5ece5', dark: '#304d6c',
        accent: '#44759c', textile: '#6f8da5', wood: ['#e7c7a1', '#ba9269', '#87674e'] },
    },
    {
      name: 'Petrol blue floorboards', materials: ['Painted floorboards', 'Cream tiles', 'Waxed pine'], surface: 'boards',
      theme: { floor: ['#66898b', '#729395', '#638184', '#496a72'], wall: '#e0dbc2', trim: '#e2e4d6', dark: '#264950',
        accent: '#679b9c', textile: '#9a6b55', wood: ['#e1ba86', '#b3865e', '#6b5144'] },
    },
    {
      name: 'Coastal parquet', materials: ['Checkerboard parquet', 'Sea-green tiles', 'Blue wool felt'], surface: 'basket',
      theme: { floor: ['#bd9c7d', '#c8a88a', '#b39679', '#9c7a60'], wall: '#e6d9c8', trim: '#a7c6bb', dark: '#3a5960',
        accent: '#3b796f', textile: '#536e86', wood: ['#c5a178', '#966f50', '#644839'] },
    },
  ],
  [
    {
      name: 'Clay tiles', materials: ['Fired clay', 'Warm limewash', 'Dark iron'], surface: 'tiles',
      theme: { floor: ['#b77860', '#c28369', '#ac735f', '#895e50'], wall: '#eadcc6', trim: '#c9ac85', dark: '#5d4235',
        accent: '#b4804c', textile: '#77794e', wood: ['#d3a174', '#a16e51', '#694a3d'] },
    },
    {
      name: 'Limestone and iron', materials: ['Limestone', 'White limewash', 'Painted iron'], surface: 'stone',
      theme: { floor: ['#b9b1a1', '#c5bca9', '#b0a896', '#918a7f'], wall: '#e9e5d7', trim: '#bac0b5', dark: '#4b5351',
        accent: '#a5694a', textile: '#9a6d4d', wood: ['#cfb08b', '#9a8162', '#624f42'] },
    },
    {
      name: 'Workshop mosaic', materials: ['Encaustic cement tiles', 'Ochre limewash', 'Dark wood'], surface: 'rosettes',
      theme: { floor: ['#ae9270', '#b9a17c', '#9f886c', '#866e55'], wall: '#e5d4b8', trim: '#bdb08e', dark: '#4e4c40',
        accent: '#6c795f', textile: '#6d6e58', wood: ['#b9966d', '#876448', '#544138'] },
    },
  ],
  [
    {
      name: 'Checkerboard oak', materials: ['Oak', 'Paper-white limewash', 'Brass fittings'], surface: 'basket',
      theme: { floor: ['#b99168', '#c9a475', '#b08b60', '#8e6e52'], wall: '#e9ddc3', trim: '#c2a277', dark: '#4f4432',
        accent: '#a28951', textile: '#817749', wood: ['#d0ad7b', '#966c49', '#644c3c'] },
    },
    {
      name: 'Waxed cork', materials: ['Pressed cork', 'Chestnut wood', 'Green wool felt'], surface: 'tiles',
      theme: { floor: ['#a78e69', '#b39b74', '#98835e', '#837052'], wall: '#e4d7b9', trim: '#aa986b', dark: '#454938',
        accent: '#788b60', textile: '#5d7659', wood: ['#c5a881', '#8d7854', '#56493a'] },
    },
    {
      name: 'Walnut and wool felt', materials: ['Walnut boards', 'Burgundy wool felt', 'Brass fittings'], surface: 'boards',
      theme: { floor: ['#95765d', '#a58367', '#8b7058', '#715844'], wall: '#dfcfb4', trim: '#ae8d70', dark: '#4d3d37',
        accent: '#986a54', textile: '#805e5a', wood: ['#ad8b69', '#815d48', '#514139'] },
    },
  ],
  [
    {
      name: 'Lioz limestone and terracotta', materials: ['Lioz', 'Terracotta', 'Green window frames'], surface: 'stone',
      theme: { floor: ['#c4b8a0', '#d0c3aa', '#b8af97', '#a99d87'], wall: '#e9e3ca', trim: '#b3c2a5', dark: '#4b5c47',
        accent: '#7b906e', textile: '#a47764', wood: ['#d8bd8d', '#a88c62', '#685947'] },
    },
    {
      name: 'Glazed ceramic tiles', materials: ['Glazed ceramic tiles', 'Light Lioz limestone', 'Fluted glass'], surface: 'tiles',
      theme: { floor: ['#759c94', '#83a99e', '#6b918a', '#557c77'], wall: '#dfe2ce', trim: '#b6d2c3', dark: '#355653',
        accent: '#64998a', textile: '#90a281', wood: ['#d6b98d', '#9f8869', '#625947'] },
    },
    {
      name: 'Garden mosaic', materials: ['Sage green mosaic', 'White limewash', 'Stone edging'], surface: 'rosettes',
      theme: { floor: ['#a2ad8d', '#aeb69a', '#8f9e83', '#7f8e71'], wall: '#eae8d5', trim: '#cbd2b5', dark: '#435b46',
        accent: '#6c8363', textile: '#977354', wood: ['#d3c09d', '#a39671', '#665a43'] },
    },
  ],
];

const originalNames = ['Pine and tile', 'Terracotta tiles', 'Herringbone parquet', 'Green ceramic tiles'];

export function roomFinishes(family: number): readonly [Finish, Finish, Finish, Finish] {
  const { theme, materials } = families[family];
  const [first, second, third] = alternatives[family];
  const combine = (finish: Alternative): Finish => ({ ...finish, theme: { ...theme, ...finish.theme } });
  return [
    { name: originalNames[family], materials, surface: 'original', theme },
    combine(first), combine(second), combine(third),
  ];
}
