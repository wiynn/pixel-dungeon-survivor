/**
 * sprites.js - all artwork, made in code.
 *
 * Characters and icons are pixel maps: one letter per pixel, looked up in PALETTE.
 * Dungeon tiles and the boss are painted by small functions.
 * buildAtlas() packs everything into one canvas, which becomes a single texture.
 */

const PALETTE = {
  k: '#15111f', w: '#f6f1e4', e: '#b8b0a8',               // outline, bone light / shade
  b: '#3b5dc9', B: '#28408f', c: '#5b86f0',               // hero cloak
  s: '#f2b888', y: '#ffcf4a', d: '#5a3a2a', t: '#9a6a3c', // skin, gold, leather, wood
  g: '#4fbf57', G: '#a4f08a', h: '#2f8047',               // slime
  p: '#7d46bf', r: '#ff4f5e', R: '#a82440',               // bat, red, dark red
  C: '#d8fbff', n: '#46c8e8', N: '#2277a8',               // crystal
  o: '#ff9a3c', l: '#fff3a8',                             // fire
};

/** Classic 5x7 LCD font, ASCII 32-95. Five bytes per glyph, one per column, bit 0 on top. */
export const FONT = (
  '0000000000 00005F0000 0007000700 147F147F14 242A7F2A12 2313086462 3649562050 0008070300 ' +
  '001C224100 0041221C00 2A1C7F1C2A 08083E0808 0080703000 0808080808 0000606000 2010080402 ' +
  '3E5149453E 00427F4000 7249494946 2141494D33 1814127F10 2745454539 3C4A494931 4121110907 ' +
  '3649494936 464949291E 0000140000 0040340000 0008142241 1414141414 0041221408 0201590906 ' +
  '3E415D594E 7C1211127C 7F49494936 3E41414122 7F4141413E 7F49494941 7F09090901 3E41415173 ' +
  '7F0808087F 00417F4100 2040413F01 7F08142241 7F40404040 7F021C027F 7F0408107F 3E4141413E ' +
  '7F09090906 3E4151215E 7F09192946 2649494932 03017F0103 3F4040403F 1F2040201F 3F4038403F ' +
  '6314081463 0304780403 6159494D43 007F414141 0204081020 004141417F 0402010204 4040404040'
).split(' ').map((hex) => hex.match(/../g).map((byte) => parseInt(byte, 16)));

/** Calls plot(x, y) for each lit pixel of a character. */
export function eachGlyphPixel(char, plot) {
  const columns = FONT[char.toUpperCase().charCodeAt(0) - 32] || FONT[0];
  columns.forEach((bits, x) => {
    for (let y = 0; y < 8; y++) if ((bits >> y) & 1) plot(x, y);
  });
}

// ---------- pixel maps ----------

const mirror = (rows) => rows.map((row) => [...row].reverse().join(''));
/** Palette swap: replaces some letters of a map. */
const recolor = (rows, map) => rows.map((row) => [...row].map((ch) => map[ch] || ch).join(''));

const HERO = [
  '....kkkk....',
  '..kkccbbkk..',
  '.kcbbbbbbbk.',
  '.kbBBBBBBbk.',
  'kbBBssssBBbk',
  'kbBskssksBbk',
  'kbBskssksBbk',
  '.kbssssssbk.',
  '.kkbyyyybkk.',
  'kcbbbyybbbck',
  'ksbbbbbbbbsk',
  '.kkBBBBBBkk.',
];
const HERO_STEP = [...HERO, '..kddk.kkk..', '..kkk.......'];

const SKELETON = [
  '...kkkkkk...',
  '..kwwwwwwk..',
  '.kwwwwwwwek.',
  '.kwkkwwkkek.',
  '.kwkrwwrkek.',
  '.kwwwkkwwek.',
  '..kwkwkwek..',
  '...kkkkkk...',
  '.kkwwwwwekk.',
  'kwkkwkkwkkek',
  'kwk.kwek.kek',
  '.k.kwkkek.k.',
];

const MAPS = {
  hero0: [...HERO, '..kddkkddk..', '..kkk..kkk..'],
  hero1: HERO_STEP,
  hero2: mirror(HERO_STEP),
  slime0: [
    '....kkkkkk....',
    '..kkGGggggkk..',
    '.kGGggggggggk.',
    '.kGgggggggggk.',
    'kggwkggggwkggk',
    'kggkkggggkkggk',
    'kggggkkkkggggk',
    'kghgggggggghgk',
    'kkhhhhhhhhhhkk',
    '.kkkkkkkkkkkk.',
  ],
  slime1: [
    '..............',
    '..............',
    '...kkkkkkkk...',
    '.kkGGggggggkk.',
    'kGGggggggggggk',
    'kggwkggggwkggk',
    'kggkkggggkkggk',
    'kghggkkkkgghgk',
    'kkhhhhhhhhhhkk',
    '.kkkkkkkkkkkk.',
  ],
  bat0: [
    'kk............kk',
    'kpk..k....k..kpk',
    'kppk.kkkkkk.kppk',
    'kpppkkppppkkpppk',
    '.kppppppppppppk.',
    '..kpprkppkrppk..',
    '...kkppppppkk...',
    '....kpwppwpk....',
    '.....kkppkk.....',
    '.......kk.......',
  ],
  bat1: [
    '................',
    '.....k....k.....',
    '.....kkkkkk.....',
    '...kkkppppkkk...',
    '.kkppppppppppkk.',
    'kpppprkppkrppppk',
    'kppkkppppppkkppk',
    'kpk.kpwppwpk.kpk',
    'kk...kkppkk...kk',
    '.......kk.......',
  ],
  skeleton0: [...SKELETON, '..kwekkwek..', '..kkk..kkk..'],
  skeleton1: [...SKELETON, '..kwek.kkk..', '..kkk.......'],
  skeleton2: [...SKELETON, '..kkk.kwek..', '.......kkk..'],
  staff: [
    '.........kk.',
    'kkkkkkkkkCnk',
    'kttttttttnnk',
    'kkkkkkkkknNk',
    '.........kk.',
  ],
  gem: ['...k...', '..kCk..', '.kCnnk.', 'kCnnnNk', '.knnNk.', '..kNk..', '...k...'],
  heart: [
    '.kk...kk.',
    'krrk.krrk',
    'krwrkrrrk',
    'krrrrrrRk',
    '.krrrrRk.',
    '..krrRk..',
    '...kRk...',
    '....k....',
  ],
  bolt: ['..nnn...', '.nCCCnn.', 'nCwwwwCn', 'nCwwwwCn', '.nCCCnn.', '..nnn...'],
  crosshair: [
    '....w....', '....w....', '....k....', '.........', 'wwk.r.kww',
    '.........', '....k....', '....w....', '....w....',
  ],
  torch0: ['..o..', '.oo..', '.olo.', 'oolo.', 'olllo', '.olo.', 'ktttk', '.ktk.', '.ktk.', '..k..'],
  torch1: ['...o.', '..oo.', '.olo.', '.oloo', 'olllo', '.olo.', 'ktttk', '.ktk.', '.ktk.', '..k..'],
  iconFireRate: [
    '.....yyy.', '....yyy..', '...yyy...', '..yyyyyy.', '....yyy..',
    '...yyy...', '..yyy....', '..yy.....', '.y.......',
  ],
  iconSpeed: [
    '...tttt..', '...tddt..', '...tttt..', 'cc.tttt..', '...ttttt.',
    'cc.tttttt', '...tttttt', '...dddddd', '.........',
  ],
  iconMulti: [
    '......nC.', '....nnCw.', '..n...nC.', '........n', 'nnnnnnCww',
    '........n', '..n...nC.', '....nnCw.', '......nC.',
  ],
  iconDamage: [
    '.......ww', '......wwe', '.....wwe.', '....wwe..', 't..wwe...',
    'ttwwe....', '.tte.....', 't.tt.....', 'y..tt....',
  ],
};
MAPS.gemBig = recolor(MAPS.gem, { C: 'l', n: 'y', N: 'o' });
MAPS.enemyBolt = recolor(MAPS.bolt, { n: 'R', C: 'r', w: 'l' });

// ---------- painted sprites ----------

/** Small seeded random generator, so the dungeon looks the same every time. */
export function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed >>> 8) / 0x1000000;
  };
}

const dot = (ctx, color, x, y, w = 1, h = 1) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };

function paintMap(ctx, rows) {
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') dot(ctx, PALETTE[ch], x, y); }));
}

/** Stone slab. kind: 0 and 1 plain, 2 split, 3 cracked, 4 mossy. */
function paintFloor(ctx, kind) {
  const random = seeded(kind * 999 + 5);
  const at = () => 1 + Math.floor(random() * 13);
  dot(ctx, '#383149', 0, 0, 16, 16);
  dot(ctx, '#665d7d', 0, 0, 15, 15);
  dot(ctx, ['#544c68', '#4f4863', '#58506d', '#514a66', '#4f4a62'][kind], 1, 1, 14, 14);
  for (let i = 0; i < 9; i++) dot(ctx, i % 2 ? '#473f5a' : '#5f5676', at(), at(), i % 3 ? 1 : 2);
  if (kind === 2) dot(ctx, '#383149', 0, 7, 16);
  if (kind === 3) for (let y = 1, x = 5; y < 13; y++, x += Math.round(random() * 2 - 0.8)) dot(ctx, '#2d273c', x, y);
  if (kind === 4) for (let i = 0; i < 26; i++) dot(ctx, i % 3 ? '#3f6b4a' : '#548a55', at() * random() | 0, 15 - (at() * random() | 0));
}

function paintBricks(ctx) {
  dot(ctx, '#241e33', 0, 0, 16, 16);
  for (let row = 0; row < 4; row++) {
    for (let x = row % 2 ? 0 : -4; x < 16; x += 8) {
      dot(ctx, '#6d5670', x, row * 4, 7, 3);
      dot(ctx, '#8a6f88', x, row * 4, 7);
    }
  }
}

function paintPillar(ctx) {
  dot(ctx, '#15111f', 1, 4, 14, 20);
  ['#6b6180', '#8f85a8', '#a79dbf', '#8f85a8', '#786e90', '#6b6180', '#5a5170', '#463e5a']
    .forEach((color, i) => dot(ctx, color, 2 + i * 1.5 | 0, 4, 2, 20));
  for (const y of [10, 16]) dot(ctx, '#3a334c', 2, y, 12);
  for (const y of [0, 21]) {
    dot(ctx, '#15111f', 0, y, 16, 6);
    dot(ctx, '#8f85a8', 1, y + 1, 14, 3);
    dot(ctx, '#b9b0cf', 1, y + 1, 10);
    dot(ctx, '#5a5170', 1, y + 4, 14);
  }
}

/** King Slime: a shaded dome with a face and a crown. `squash` lowers the dome. */
function paintKing(ctx, squash) {
  const top = 7 + squash;
  const inside = (x, y) => y >= top && y < 30 &&
    ((x - 16.5) / (15 + squash * 0.6)) ** 2 + Math.min(0, (y - 21) / (21 - top)) ** 2 <= 1;
  for (let y = 0; y < 30; y++) {
    for (let x = 0; x < 34; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      const lit = (x - 10) ** 2 + (y - top - 5) ** 2 < 14;
      dot(ctx, edge ? '#15111f' : lit ? '#ffb0b8' : y > 25 ? '#8e2445' : '#e0506a', x, y);
    }
  }
  for (const x of [9, 20]) {                                        // eyes
    dot(ctx, '#15111f', x, top + 8, 5, 5);
    dot(ctx, '#ffffff', x + 1, top + 8, 2, 2);
  }
  for (const [x, y] of [[8, 6], [11, 7], [23, 6], [20, 7]]) dot(ctx, '#15111f', x, top + y, 3); // brows
  dot(ctx, '#15111f', 12, top + 15, 10, 2);                         // mouth
  dot(ctx, '#15111f', 10, top - 6, 14, 8);                          // crown
  dot(ctx, '#ffcf4a', 11, top - 3, 12, 4);
  for (const x of [11, 16, 21]) dot(ctx, '#ffcf4a', x, top - 5, 2, 3);
  dot(ctx, '#ff4f5e', 16, top - 2, 2, 2);
}

const PAINTED = {
  bricks: [16, 16, paintBricks],
  wallTop: [16, 16, (ctx) => { dot(ctx, '#241e36', 0, 0, 16, 16); dot(ctx, '#2b2440', 0, 0, 15, 15); }],
  pillar: [16, 27, paintPillar],
  king0: [34, 30, (ctx) => paintKing(ctx, 0)],
  king1: [34, 30, (ctx) => paintKing(ctx, 3)],
  shadow: [12, 4, (ctx) => { dot(ctx, '#000000', 2, 0, 8, 4); dot(ctx, '#000000', 0, 1, 12, 2); }],
  pixel: [1, 1, (ctx) => dot(ctx, '#ffffff', 0, 0)],
};
for (let i = 0; i < 5; i++) PAINTED['floor' + i] = [16, 16, (ctx) => paintFloor(ctx, i)];
for (const digit of '0123456789+') {                                // for damage numbers
  PAINTED['glyph' + digit] = [5, 8, (ctx) => eachGlyphPixel(digit, (x, y) => dot(ctx, '#ffffff', x, y))];
}

// ---------- atlas ----------

/** Packs all sprites in rows, tallest first, with a 1 px gap. Returns { canvas, sprites }. */
export function buildAtlas() {
  const jobs = Object.entries(PAINTED).map(([name, [w, h, paint]]) => ({ name, w, h, paint }));
  for (const [name, rows] of Object.entries(MAPS)) {
    jobs.push({ name, w: rows[0].length, h: rows.length, paint: (ctx) => paintMap(ctx, rows) });
  }
  jobs.sort((a, b) => b.h - a.h);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const sprites = {};
  let x = 1, y = 1, rowHeight = 0;
  for (const { name, w, h, paint } of jobs) {
    if (x + w + 1 > canvas.width) { x = 1; y += rowHeight + 1; rowHeight = 0; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    paint(ctx);
    ctx.restore();
    sprites[name] = { x, y, w, h };
    x += w + 1;
    rowHeight = Math.max(rowHeight, h);
  }
  return { canvas, sprites };
}

/** One pixel map as an enlarged canvas, for the HTML menus and the mouse cursor. */
export function spriteCanvas(name, scale = 1) {
  const rows = MAPS[name];
  const canvas = document.createElement('canvas');
  canvas.width = rows[0].length * scale;
  canvas.height = rows.length * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  paintMap(ctx, rows);
  return canvas;
}
