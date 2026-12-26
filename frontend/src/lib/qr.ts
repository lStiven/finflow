/**
 * A short text as a QR code: rows of modules, true where it is dark.
 *
 * Written here and not asked of a service, because what it carries is a live
 * credential. It does only what a link needs: bytes, the lowest correction
 * level (a screen is not a crumpled label) and versions 1 to 6, which is 134
 * characters. Past that the standard asks for more, and this answers null.
 */

/** Per version at level L: data bytes per block, correction bytes, blocks. */
const VERSIONS = [
  { data: 19, correction: 7, blocks: 1 },
  { data: 34, correction: 10, blocks: 1 },
  { data: 55, correction: 15, blocks: 1 },
  { data: 80, correction: 20, blocks: 1 },
  { data: 108, correction: 26, blocks: 1 },
  { data: 68, correction: 18, blocks: 2 },
] as const;

/**
 * Level L with mask 0, already protected and masked as the standard says.
 *
 * Any mask reads back, since the code names its own. Choosing the best one is
 * for long runs of equal bytes, which a random token does not have.
 */
const FORMAT = 0b111011111000100;

export function qrCode(text: string): boolean[][] | null {
  const bytes = [...new TextEncoder().encode(text)];
  // Two bytes go to saying what this is and how long.
  const index = VERSIONS.findIndex((v) => bytes.length + 2 <= v.data * v.blocks);
  const version = VERSIONS[index];
  if (!version) return null;

  const { modules, reserved } = frame(index + 1);
  place(modules, reserved, codewords(bytes, version));
  return modules.map((row) => row.map(Boolean));
}

/** The data, its padding and its correction, in the order they are drawn. */
function codewords(
  bytes: readonly number[],
  { data, correction, blocks }: (typeof VERSIONS)[number],
): number[] {
  // Four bits of mode (0100, bytes) and eight of length push everything half a
  // byte along; the last half is the terminator.
  const half = [4, bytes.length >> 4, bytes.length & 15];
  for (const byte of bytes) half.push(byte >> 4, byte & 15);
  half.push(0);

  const all: number[] = [];
  for (let i = 0; i < half.length; i += 2) {
    all.push(((half[i] ?? 0) << 4) | (half[i + 1] ?? 0));
  }
  for (let pad = 0xec; all.length < data * blocks; pad ^= 0xec ^ 0x11) all.push(pad);

  const parts = Array.from({ length: blocks }, (_, block) =>
    all.slice(block * data, (block + 1) * data),
  );
  return [
    ...interleave(parts),
    ...interleave(parts.map((part) => correctionOf(part, correction))),
  ];
}

function interleave(blocks: readonly (readonly number[])[]): number[] {
  const [first = []] = blocks;
  return first.flatMap((_, i) => blocks.map((block) => block[i] ?? 0));
}

/** Product in the field the standard uses: bytes, modulo x⁸+x⁴+x³+x²+1. */
function times(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >> 7) * 0x11d);
    product ^= ((b >> bit) & 1) * a;
  }
  return product;
}

/** Reed–Solomon: what is left of dividing the data by the generator. */
function correctionOf(data: readonly number[], count: number): number[] {
  let generator = [1];
  let root = 1;
  for (let i = 0; i < count; i += 1) {
    const next = [...generator, 0];
    generator.forEach((value, at) => {
      next[at + 1] = (next[at + 1] ?? 0) ^ times(value, root);
    });
    generator = next;
    root = times(root, 2);
  }

  const rest: number[] = new Array(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ (rest.shift() ?? 0);
    rest.push(0);
    for (let i = 0; i < count; i += 1) {
      rest[i] = (rest[i] ?? 0) ^ times(generator[i + 1] ?? 0, factor);
    }
  }
  return rest;
}

/** Everything a reader finds its way by, and which modules that takes. */
function frame(version: number) {
  const size = 17 + 4 * version;
  const grid = () =>
    Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const modules = grid();
  const reserved = grid();

  const set = (row: number, column: number, dark: boolean) => {
    const line = modules[row];
    const taken = reserved[row];
    if (!line || !taken || column < 0 || column >= size) return;
    line[column] = dark ? 1 : 0;
    taken[column] = 1;
  };

  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  // The three corners, each with its light border.
  for (const [row, column] of [
    [3, 3],
    [3, size - 4],
    [size - 4, 3],
  ] as const) {
    square(4, (dy, dx, ring) => set(row + dy, column + dx, ring !== 2 && ring !== 4));
  }
  if (version > 1) {
    square(2, (dy, dx, ring) => set(size - 7 + dy, size - 7 + dx, ring !== 1));
  }

  // What says how to read the rest, twice.
  for (let i = 0; i < 15; i += 1) {
    const dark = ((FORMAT >> i) & 1) === 1;
    set(i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, 8, dark);
    set(8, i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i, dark);
  }
  set(size - 8, 8, true);

  return { modules, reserved };
}

function square(reach: number, draw: (dy: number, dx: number, ring: number) => void) {
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      draw(dy, dx, Math.max(Math.abs(dy), Math.abs(dx)));
    }
  }
}

/** Two columns at a time from the right, up and then down, masked. */
function place(modules: number[][], reserved: number[][], words: readonly number[]) {
  const size = modules.length;
  let at = 0;
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = up ? size - 1 - step : step;
      const line = modules[row];
      for (const column of [right, right - 1]) {
        if (!line || reserved[row]?.[column]) continue;
        const bit = ((words[at >> 3] ?? 0) >> (7 - (at & 7))) & 1;
        line[column] = (row + column) % 2 === 0 ? bit ^ 1 : bit;
        at += 1;
      }
    }
    up = !up;
  }
}
