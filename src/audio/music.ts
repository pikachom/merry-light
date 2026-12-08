// Public-domain carols as note data, and the beat clock shared with the carol-rhythm card.
// Notes: "E4:1" = E in octave 4 for one beat; "-:1" = one beat of rest. Bars are separated by "|" (ignored).
// Chords give the bass one root per bar.

export interface Tune {
  bpm: number;
  beatsPerBar: number;
  melody: string;
  chords: string;
}

export const TUNES: Tune[] = [
  {
    // Jingle Bells (James Lord Pierpont, 1857): verse, then chorus.
    bpm: 132,
    beatsPerBar: 4,
    melody: `
      G3:1 E4:1 D4:1 C4:1 | G3:3 G3:.5 G3:.5 | G3:1 E4:1 D4:1 C4:1 | A3:4 |
      A3:1 F4:1 E4:1 D4:1 | B3:4 | G4:1 G4:1 F4:1 D4:1 | E4:4 |
      G3:1 E4:1 D4:1 C4:1 | G3:4 | G3:1 E4:1 D4:1 C4:1 | A3:3 A3:1 |
      A3:1 F4:1 E4:1 D4:1 | G4:1 G4:1 G4:1 G4:1 | A4:1 G4:1 F4:1 D4:1 | C4:2 G4:2 |
      E4:1 E4:1 E4:2 | E4:1 E4:1 E4:2 | E4:1 G4:1 C4:1.5 D4:.5 | E4:4 |
      F4:1 F4:1 F4:1.5 F4:.5 | F4:1 E4:1 E4:1 E4:.5 E4:.5 | E4:1 D4:1 D4:1 E4:1 | D4:2 G4:2 |
      E4:1 E4:1 E4:2 | E4:1 E4:1 E4:2 | E4:1 G4:1 C4:1.5 D4:.5 | E4:4 |
      F4:1 F4:1 F4:1.5 F4:.5 | F4:1 E4:1 E4:1 E4:.5 E4:.5 | G4:1 G4:1 F4:1 D4:1 | C4:4`,
    chords: 'C C C F F G G C C C C F F G G C C C C C F C G G C C C C F C G C',
  },
  {
    // Deck the Halls (traditional Welsh melody).
    bpm: 120,
    beatsPerBar: 4,
    melody: `
      G4:1.5 F4:.5 E4:1 D4:1 | C4:1 D4:1 E4:1 C4:1 | D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5 | C4:1 B3:1 C4:2 |
      G4:1.5 F4:.5 E4:1 D4:1 | C4:1 D4:1 E4:1 C4:1 | D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5 | C4:1 B3:1 C4:2 |
      D4:1.5 E4:.5 F4:1 D4:1 | E4:1.5 F4:.5 G4:1 D4:1 | E4:.5 F#4:.5 G4:1 A4:.5 B4:.5 C5:1 | B4:1 A4:1 G4:2 |
      G4:1.5 F4:.5 E4:1 D4:1 | C4:1 D4:1 E4:1 C4:1 | A4:.5 A4:.5 A4:.5 A4:.5 G4:1.5 F4:.5 | E4:1 D4:1 C4:2`,
    chords: 'C C G C C C G C G C D G C C F C',
  },
  {
    // We Wish You a Merry Christmas (traditional English).
    bpm: 144,
    beatsPerBar: 3,
    melody: `
      -:2 D4:1 | G4:1 G4:.5 A4:.5 G4:.5 F#4:.5 | E4:1 E4:1 E4:1 | A4:1 A4:.5 B4:.5 A4:.5 G4:.5 | F#4:1 D4:1 D4:1 |
      B4:1 B4:.5 C5:.5 B4:.5 A4:.5 | G4:1 E4:1 D4:.5 D4:.5 | E4:1 A4:1 F#4:1 | G4:2 D4:1 |
      G4:1 G4:1 G4:1 | F#4:2 F#4:1 | G4:1 F#4:1 E4:1 | D4:2 A4:1 |
      B4:1 A4:1 G4:1 | D5:1 D4:1 D4:.5 D4:.5 | E4:1 A4:1 F#4:1 | G4:3`,
    chords: 'G G C A D B E A G G D D D G G A G',
  },
];

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Frequency of a note name like "F#4". */
export function noteFreq(name: string): number {
  const m = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!m) return 0;
  const semi = NOTE_INDEX[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return 440 * Math.pow(2, (semi - 69) / 12);
}

export interface Note {
  /** Start, in beats from the tune's start. */
  at: number;
  beats: number;
  freq: number;
}

export function parseMelody(src: string): { notes: Note[]; length: number } {
  const notes: Note[] = [];
  let at = 0;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    const [name, len] = tok.split(':');
    const beats = Number(len);
    if (name !== '-') notes.push({ at, beats, freq: noteFreq(name + (/\d$/.test(name) ? '' : '4')) });
    at += beats;
  }
  return { notes, length: at };
}

/** Bass root (octave 2) for each bar. */
export function parseChords(src: string): number[] {
  return src.split(/\s+/).filter(Boolean).map((c) => noteFreq(`${c}2`));
}

/**
 * The game's beat: fixed tempo, counted from a start time in seconds. The music plays on these beats,
 * and the carol-rhythm card judges taps against them even when the music is muted.
 */
export class BeatClock {
  constructor(
    public bpm = 120,
    public start = 0,
  ) {}

  get period() {
    return 60 / this.bpm;
  }

  /** Seconds from `t` to the nearest beat (negative = the beat was just before). */
  offset(t: number): number {
    const p = this.period;
    const x = (((t - this.start) % p) + p) % p;
    return x <= p / 2 ? -x : p - x;
  }

  /** 0 right on a beat, rising to 1 just before the next. */
  phase(t: number): number {
    const p = this.period;
    return ((((t - this.start) % p) + p) % p) / p;
  }

  onBeat(t: number, windowSec: number): boolean {
    return Math.abs(this.offset(t)) <= windowSec;
  }
}
