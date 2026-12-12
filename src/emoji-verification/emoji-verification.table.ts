/**
 * The 64 emojis of the emoji verification (habits-server docs/link-less-sharing.md, section 3.8).
 * Index, order, id and emoji are part of the protocol and never change.
 *
 * Selection, emojis and the English and German names are taken from the SAS emoji table of the
 * Matrix specification (matrix-org/matrix-spec, data-definitions/sas-emoji.json), Copyright The
 * Matrix.org Foundation C.I.C. and contributors, Apache License 2.0 (see
 * licenses/matrix-spec-LICENSE). Changed here: converted to TypeScript, ids added, other
 * languages left out.
 */
const ROWS = [
  ['dog', '🐶', 'Dog', 'Hund'],
  ['cat', '🐱', 'Cat', 'Katze'],
  ['lion', '🦁', 'Lion', 'Löwe'],
  ['horse', '🐎', 'Horse', 'Pferd'],
  ['unicorn', '🦄', 'Unicorn', 'Einhorn'],
  ['pig', '🐷', 'Pig', 'Schwein'],
  ['elephant', '🐘', 'Elephant', 'Elefant'],
  ['rabbit', '🐰', 'Rabbit', 'Hase'],
  ['panda', '🐼', 'Panda', 'Panda'],
  ['rooster', '🐓', 'Rooster', 'Hahn'],
  ['penguin', '🐧', 'Penguin', 'Pinguin'],
  ['turtle', '🐢', 'Turtle', 'Schildkröte'],
  ['fish', '🐟', 'Fish', 'Fisch'],
  ['octopus', '🐙', 'Octopus', 'Oktopus'],
  ['butterfly', '🦋', 'Butterfly', 'Schmetterling'],
  ['flower', '🌷', 'Flower', 'Blume'],
  ['tree', '🌳', 'Tree', 'Baum'],
  ['cactus', '🌵', 'Cactus', 'Kaktus'],
  ['mushroom', '🍄', 'Mushroom', 'Pilz'],
  ['globe', '🌏', 'Globe', 'Globus'],
  ['moon', '🌙', 'Moon', 'Mond'],
  ['cloud', '☁️', 'Cloud', 'Wolke'],
  ['fire', '🔥', 'Fire', 'Feuer'],
  ['banana', '🍌', 'Banana', 'Banane'],
  ['apple', '🍎', 'Apple', 'Apfel'],
  ['strawberry', '🍓', 'Strawberry', 'Erdbeere'],
  ['corn', '🌽', 'Corn', 'Mais'],
  ['pizza', '🍕', 'Pizza', 'Pizza'],
  ['cake', '🎂', 'Cake', 'Kuchen'],
  ['heart', '❤️', 'Heart', 'Herz'],
  ['smiley', '😀', 'Smiley', 'Lächeln'],
  ['robot', '🤖', 'Robot', 'Roboter'],
  ['hat', '🎩', 'Hat', 'Hut'],
  ['glasses', '👓', 'Glasses', 'Brille'],
  ['spanner', '🔧', 'Spanner', 'Schraubenschlüssel'],
  ['santa', '🎅', 'Santa', 'Weihnachtsmann'],
  ['thumbs_up', '👍', 'Thumbs Up', 'Daumen Hoch'],
  ['umbrella', '☂️', 'Umbrella', 'Regenschirm'],
  ['hourglass', '⌛', 'Hourglass', 'Sanduhr'],
  ['clock', '⏰', 'Clock', 'Uhr'],
  ['gift', '🎁', 'Gift', 'Geschenk'],
  ['light_bulb', '💡', 'Light Bulb', 'Glühbirne'],
  ['book', '📕', 'Book', 'Buch'],
  ['pencil', '✏️', 'Pencil', 'Bleistift'],
  ['paperclip', '📎', 'Paperclip', 'Büroklammer'],
  ['scissors', '✂️', 'Scissors', 'Schere'],
  ['lock', '🔒', 'Lock', 'Schloss'],
  ['key', '🔑', 'Key', 'Schlüssel'],
  ['hammer', '🔨', 'Hammer', 'Hammer'],
  ['telephone', '☎️', 'Telephone', 'Telefon'],
  ['flag', '🏁', 'Flag', 'Flagge'],
  ['train', '🚂', 'Train', 'Zug'],
  ['bicycle', '🚲', 'Bicycle', 'Fahrrad'],
  ['aeroplane', '✈️', 'Aeroplane', 'Flugzeug'],
  ['rocket', '🚀', 'Rocket', 'Rakete'],
  ['trophy', '🏆', 'Trophy', 'Pokal'],
  ['ball', '⚽', 'Ball', 'Ball'],
  ['guitar', '🎸', 'Guitar', 'Gitarre'],
  ['trumpet', '🎺', 'Trumpet', 'Trompete'],
  ['bell', '🔔', 'Bell', 'Glocke'],
  ['anchor', '⚓', 'Anchor', 'Anker'],
  ['headphones', '🎧', 'Headphones', 'Kopfhörer'],
  ['folder', '📁', 'Folder', 'Ordner'],
  ['pin', '📌', 'Pin', 'Stecknadel'],
] as const;

export type SasEmojiId = (typeof ROWS)[number][0];

export type SasEmojiLanguage = 'en' | 'de';

export type SasEmoji = {
  index: number;
  /** Stable key for translations of your own. */
  id: SasEmojiId;
  emoji: string;
  /** Show the name below each emoji: platforms draw emojis differently. */
  names: Record<SasEmojiLanguage, string>;
};

export const SAS_EMOJIS: readonly SasEmoji[] = ROWS.map(([id, emoji, en, de], index) => ({
  index,
  id,
  emoji,
  names: { en, de },
}));
