/** What a surface is made of. `auto` reads the mesh and material names and falls back to wood. */
export type FireFuel = 'auto' | 'wood' | 'fabric' | 'leaves' | 'oil' | 'stone' | 'metal';

export interface FuelTraits {
  /** How dark the surface gets. */
  char: number;
  /** How much smoke a flame on it gives off. */
  soot: number;
  /** How strongly the char follows the long axis of the piece, as wood fibre does. */
  fibre: number;
  /** Loudness of the crackle. */
  crackle: number;
  /** Share of a wood fire's flame that this surface can feed. */
  yield: number;
  /** How readily a flame runs over it. Wood is 1. */
  pace: number;
}

export const FUEL_TRAITS: Record<Exclude<FireFuel, 'auto'>, FuelTraits> = {
  wood: { char: 1, soot: 1, fibre: 1, crackle: 1, yield: 1, pace: 1 },
  fabric: { char: 0.92, soot: 0.87, fibre: 0.18, crackle: 0.38, yield: 1, pace: 1.3 },
  leaves: { char: 0.86, soot: 1.28, fibre: 0.36, crackle: 1.32, yield: 1, pace: 1.4 },
  oil: { char: 0.66, soot: 1.8, fibre: 0, crackle: 0.4, yield: 1, pace: 1.5 },
  stone: { char: 0.48, soot: 0.53, fibre: 0, crackle: 0.18, yield: 0.78, pace: 0.85 },
  metal: { char: 0.22, soot: 0.24, fibre: 0, crackle: 0.08, yield: 0.68, pace: 0.8 },
};

type Known = Exclude<FireFuel, 'auto'>;

// Whole words only: "Environment" holds "iron" and "Soil" holds "oil". A star takes longer words
// with that ending (*wood: plywood) or start (timber*: timbers). The first row that matches wins,
// so "Oak_Leaves" is foliage.
const WORDS: [Known, string[]][] = [
  ['leaves', ['*leaf', '*leaves', 'leafy', 'needle', 'needles', 'bush*', 'hedge', 'hedges', 'ivy', 'shrub*', '*grass', 'foliage*', 'hay', 'straw', '잎', '잔디', '풀', '짚']],
  ['wood', ['*wood', 'woods', 'wooden', 'woodwork', 'timber*', 'plank*', 'log', 'logs', 'oak', 'oaken', '*bark', 'trunk', 'trunks', 'twig*', 'branch', 'branches', 'board', 'boards', 'crate*', '장작', '나무', '목재']],
  ['oil', ['oil', 'oily', 'pitch', 'tar', '기름']],
  ['fabric', ['*cloth', 'cloths', 'clothes', 'clothing', 'fabric*', '*paper', 'sail', 'sails', 'canvas', '천막', '종이']],
  ['stone', ['*stone', 'stones', 'brick*', 'rock', 'rocks', 'rocky', 'concrete', '석재', '벽돌']],
  ['metal', ['*metal', 'metals', 'metallic', 'iron', 'ironwork', '*steel', 'brass', '금속', '철제']],
];

const isHangul = (s: string): boolean => s.charCodeAt(0) > 0x2e7f;

/** Read a fuel from a label such as a material name. Returns null when no word matches. */
export function fuelFromName(label: string): Known | null {
  // OakTable, URPWood and Wood나무 each hold two words.
  const words = label
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/([\u2e80-\uffff])([^\u2e80-\uffff])/g, '$1 $2')
    .replace(/([^\u2e80-\uffff])([\u2e80-\uffff])/g, '$1 $2')
    .split(/[^a-zA-Z\u2e80-\uffff]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
  for (const [fuel, keys] of WORDS) {
    for (const word of words) {
      for (const key of keys) {
        const hit = isHangul(key)
          ? word.includes(key)
          : key.startsWith('*')
            ? word.endsWith(key.slice(1))
            : key.endsWith('*')
              ? word.startsWith(key.slice(0, -1))
              : word === key;
        if (hit) return fuel;
      }
    }
  }
  return null;
}

/** The material name wins over the object name, and a clearly metallic material is metal. */
export function detectFuel(materialName: string, metalness: number, objectName: string): Known {
  return (
    fuelFromName(materialName) ??
    (metalness > 0.65 ? 'metal' : null) ??
    fuelFromName(objectName) ??
    'wood'
  );
}
