/**
 * @file Players' faces: the parts they can be built from, the ready-made ones, and checking them.
 *
 * This file only says which faces exist. They are drawn in `src/client/art/avatars.tsx`, and the server
 * uses `faceSchema` to check every face it is sent.
 */

import { z } from 'zod'
import type { RandomInt } from './cards.ts'

/**
 * Every part a face can have: a name that is saved with profiles, and a label for people.
 * Saved names must keep working, so add to these lists but don't rename or remove anything.
 */
export const FACE_PARTS = {
  skin: [
    ['#f6d7bd', 'Porcelain'], ['#f2cda8', 'Cream'], ['#f0c8a4', 'Peach'], ['#f3b59a', 'Rosy'],
    ['#e0b088', 'Sand'], ['#dba678', 'Honey'], ['#c98f62', 'Caramel'], ['#a8704a', 'Chestnut'],
    ['#8d5a3a', 'Walnut'], ['#6b4029', 'Cocoa'], ['#5c3622', 'Espresso'], ['#40261a', 'Ebony'],
  ],
  eyes: [
    ['dots', 'Plain'], ['wide', 'Wide open'], ['happy', 'Happy'], ['sleepy', 'Sleepy'], ['wink', 'Wink'],
    ['lashes', 'Long lashes'], ['raised', 'Raised eyebrows'], ['stern', 'Stern'],
    ['round', 'Round glasses'], ['square', 'Square glasses'], ['cateye', 'Cat-eye glasses'],
    ['sunglasses', 'Sunglasses'], ['patch', 'Eye patch'], ['monocle', 'Monocle'],
  ],
  hair: [
    ['short', 'Short'], ['parted', 'Parted'], ['flat', 'Flat top'], ['spiky', 'Spiky'], ['mohawk', 'Mohawk'],
    ['curly', 'Curly'], ['afro', 'Afro'], ['waves', 'Waves'], ['long', 'Long'], ['bob', 'Bob'], ['bun', 'Bun'],
    ['pigtails', 'Pigtails'], ['braids', 'Braids'], ['wrap', 'Head wrap'], ['sides', 'Thin on top'], ['bald', 'Bald'],
  ],
  hairColor: [
    ['#17110f', 'Black'], ['#1a1210', 'Soft black'], ['#2b2b33', 'Blue black'], ['#241813', 'Darkest brown'],
    ['#3a251a', 'Dark brown'], ['#5a3420', 'Brown'], ['#7a4a22', 'Light brown'], ['#a9713a', 'Dark blonde'],
    ['#e3b452', 'Blonde'], ['#f3dd9b', 'Platinum'], ['#c9552b', 'Ginger'], ['#8c2a1c', 'Auburn'],
    ['#9a9a9a', 'Gray'], ['#d8d8dc', 'White'], ['#d4202a', 'Red'], ['#f06aa8', 'Pink'],
    ['#6a2c70', 'Purple'], ['#2f66d0', 'Blue'], ['#1f9c8f', 'Teal'], ['#57b82e', 'Green'],
  ],
  mouth: [
    ['normal', 'Smile'], ['small', 'Small smile'], ['open', 'Grin'], ['smirk', 'Smirk'], ['flat', 'Straight'],
    ['frown', 'Frown'], ['surprised', 'Surprised'], ['whistle', 'Whistle'], ['tongue', 'Tongue out'],
    ['lips', 'Red lips'], ['gap', 'Gap tooth'], ['gritted', 'Gritted teeth'],
  ],
  beard: [
    ['none', 'None'], ['stubble', 'Stubble'], ['moustache', 'Moustache'], ['handlebar', 'Handlebar moustache'],
    ['soul', 'Soul patch'], ['goatee', 'Goatee'], ['sideburns', 'Sideburns'], ['full', 'Full beard'], ['long', 'Long beard'],
  ],
} as const

/** Faces that are not built from parts. Bots always use the robot. */
export const CHARACTERS = [['dog', 'Dog'], ['cat', 'Cat'], ['bear', 'Bear'], ['robot', 'Robot']] as const

/** The name of one part of a face, such as 'hair'. */
export type PartKey = keyof typeof FACE_PARTS
/** The saved names a part can have. */
export type PartValue<K extends PartKey> = (typeof FACE_PARTS)[K][number][0]
export type CharacterId = (typeof CHARACTERS)[number][0]
/** A face built from parts, with one choice for each. */
export type PersonFace = { kind: 'person' } & { [K in PartKey]: PartValue<K> }
/** Any face a player can have: a person built from parts, or a ready-made character. */
export type Face = PersonFace | { kind: 'character'; id: CharacterId }

/** A schema that accepts only the saved names from a list of choices. */
const oneOf = <T extends string>(options: readonly (readonly [T, string])[]) =>
  z.enum(options.map(([id]) => id) as [T, ...T[]])

/** Checks a face from a browser or the database. Unknown parts and extra fields are refused. */
export const faceSchema: z.ZodType<Face> = z.union([
  z.strictObject({
    kind: z.literal('person'),
    skin: oneOf(FACE_PARTS.skin),
    eyes: oneOf(FACE_PARTS.eyes),
    hair: oneOf(FACE_PARTS.hair),
    hairColor: oneOf(FACE_PARTS.hairColor),
    mouth: oneOf(FACE_PARTS.mouth),
    beard: oneOf(FACE_PARTS.beard),
  }),
  z.strictObject({ kind: z.literal('character'), id: oneOf(CHARACTERS) }),
])

/** The ready-made people. Profiles from before custom faces refer to them by position. */
export const PRESETS = [
  { kind: 'person', skin: '#f0c8a4', hairColor: '#5a3420', hair: 'short', eyes: 'dots', mouth: 'normal', beard: 'none' },
  { kind: 'person', skin: '#8d5a3a', hairColor: '#241813', hair: 'curly', eyes: 'dots', mouth: 'open', beard: 'none' },
  { kind: 'person', skin: '#dba678', hairColor: '#2b2b33', hair: 'long', eyes: 'round', mouth: 'normal', beard: 'none' },
  { kind: 'person', skin: '#f6d7bd', hairColor: '#c9552b', hair: 'spiky', eyes: 'dots', mouth: 'normal', beard: 'full' },
  { kind: 'person', skin: '#6b4029', hairColor: '#17110f', hair: 'flat', eyes: 'dots', mouth: 'normal', beard: 'goatee' },
  { kind: 'person', skin: '#f2cda8', hairColor: '#e3b452', hair: 'bob', eyes: 'dots', mouth: 'open', beard: 'none' },
  { kind: 'person', skin: '#c98f62', hairColor: '#9a9a9a', hair: 'sides', eyes: 'square', mouth: 'normal', beard: 'moustache' },
  { kind: 'person', skin: '#a8704a', hairColor: '#6a2c70', hair: 'wrap', eyes: 'dots', mouth: 'small', beard: 'none' },
  { kind: 'person', skin: '#f0c8a4', hairColor: '#d8d8dc', hair: 'bun', eyes: 'round', mouth: 'normal', beard: 'none' },
  { kind: 'person', skin: '#e0b088', hairColor: '#3a251a', hair: 'waves', eyes: 'dots', mouth: 'small', beard: 'none' },
  { kind: 'person', skin: '#5c3622', hairColor: '#1a1210', hair: 'braids', eyes: 'dots', mouth: 'open', beard: 'none' },
  { kind: 'person', skin: '#f6d7bd', hairColor: '#7a4a22', hair: 'parted', eyes: 'dots', mouth: 'normal', beard: 'moustache' },
] as const satisfies readonly PersonFace[]

/** Builds a person by choosing every part at random. */
export function randomFace(random: RandomInt): PersonFace {
  /** Chooses one part at random and returns its saved name. */
  const pick = <T>(options: readonly (readonly [T, string])[]) => options[random(options.length)]![0]
  return {
    kind: 'person',
    skin: pick(FACE_PARTS.skin),
    eyes: pick(FACE_PARTS.eyes),
    hair: pick(FACE_PARTS.hair),
    hairColor: pick(FACE_PARTS.hairColor),
    mouth: pick(FACE_PARTS.mouth),
    beard: pick(FACE_PARTS.beard),
  }
}

/** Whether two faces look the same, whatever order their fields are in. */
export function sameFace(a: Face, b: Face): boolean {
  if (a.kind === 'character' || b.kind === 'character') return a.kind === b.kind && (a as { id: string }).id === (b as { id: string }).id
  return (Object.keys(FACE_PARTS) as PartKey[]).every(part => a[part] === b[part])
}
