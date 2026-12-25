/**
 * Her line as Supertonic 3 reads it: cleaned of what it can't say, and cut
 * into the pieces it is given one at a time. The cleaning and the languages
 * are those of Supertonic's own example (licenses/supertonic.txt).
 */
/** Samples a second in her voice's audio, by the pinned model's `tts.json`. */
export const SAMPLE_RATE = 44_100;

/** The voices she can have (`voice.name` in character.json), by the SHA-256 of each one's file. */
export const VOICES: Record<string, string> = {
  F1: "bbdec6ee00231c2c742ad05483df5334cab3b52fda3ba38e6a07059c4563dbc2",
  F2: "7c722c6a72707b1a77f035d67f0d1351ba187738e06f7683e8c72b1df3477fc6",
  F3: "12f6ef2573baa2defa1128069cb59f203e3ab67c92af77b42df8a0e3a2f7c6ab",
  F4: "c2fa764c1225a76dfc3e2c73e8aa4f70d9ee48793860eb34c295fff01c2e032b",
  F5: "45966e73316415626cf41a7d1c6f3b4c70dbc1ba2bee5c1978ef0ce33244fc8d",
  M1: "e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b",
  M2: "b76cbf62bac707c710cf0ae5aba5e31eea1a6339a9734bfae33ab98499534a50",
  M3: "ea1ac35ccb91b0d7ecad533a2fbd0eec10c91513d8951e3b25fbba99954e159b",
  M4: "ca8eefad4fcd989c9379032ff3e50738adc547eeb5e221b82593a6d7b3bac303",
  M5: "dd22b92740314321f8ae11c5e87f8dd60d060f15dd3a632b5adf77f471f77af2",
};

const LANGUAGES = new Set(
  "en ko ja ar bg cs da de el es et fi fr hi hr hu id it lt lv nl pl pt ro ru sk sl sv tr uk vi".split(
    " ",
  ),
);

/** The model's name for a language tag, `na` for one it wasn't taught. */
export function voiceLanguage(tag: string): string {
  const language = tag.split("-")[0].toLowerCase();
  return LANGUAGES.has(language) ? language : "na";
}

/**
 * A piece is heard only once all of it is made, and her page gives up on a
 * voice silent for ten seconds, so a piece is about six seconds of speech: a
 * busy Mac makes them barely faster than they are spoken.
 */
const MAX_CHARS = 90;
/** Languages whose characters are a syllable or more each. */
const MAX_CHARS_SYLLABIC = 40;

/**
 * The sentences of a line, joined up to the most a piece holds. One longer
 * than that sounds best whole, so it is cut only at twice as much, which
 * still leaves a busy Mac time.
 */
export function speechPieces(text: string, language: string): string[] {
  const max = ["ko", "ja"].includes(language) ? MAX_CHARS_SYLLABIC : MAX_CHARS;
  const sentences = new Intl.Segmenter(language === "na" ? "en" : language, {
    granularity: "sentence",
  }).segment(text);
  const pieces: string[] = [];
  for (const sentence of [...sentences].flatMap(({ segment }) =>
    cut(segment, 2 * max).map(clean),
  )) {
    // Nothing to say in "..." or an emoji, which the model would make a
    // noise of.
    if (!/[\p{L}\p{N}]/u.test(sentence)) continue;
    const last = pieces.at(-1);
    if (last !== undefined && last.length + 1 + sentence.length <= max) {
      pieces[pieces.length - 1] = `${last} ${sentence}`;
    } else {
      pieces.push(sentence);
    }
  }
  return pieces;
}

/** `text` in parts of at most `max`, cut after a comma or a word if it can. */
function cut(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const start = text.slice(0, max);
  const comma = start.search(/[,、，](?!\d)(?!.*[,、，](?!\d))/s) + 1;
  const at = comma > max / 2 ? comma : start.lastIndexOf(" ") + 1 || max;
  return [text.slice(0, at), ...cut(text.slice(at), max)];
}

function clean(text: string): string {
  const cleaned = text
    // Digits are pictographs too, by Unicode's plain Emoji property.
    .replace(
      /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f]/gu,
      "",
    )
    .replace(/[–‑—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’´`]/g, "'")
    .replace(/[*_[\]|/#→←\\]/g, " ")
    .replace(/@/g, " at ")
    .replace(/\s+/g, " ")
    .replace(/ ([,.!?;:])/g, "$1")
    .trim();
  return /[.!?;:,'")\]}…。」』】〉》›»]$/.test(cleaned)
    ? cleaned
    : `${cleaned}.`;
}

/**
 * The model's ids for a piece, by `indexer`: an id for each UTF-16 unit of the
 * decomposed text, -1 for one it doesn't know, which is left out.
 */
export function textIds(
  piece: string,
  language: string,
  indexer: number[],
): number[] {
  const text = `<${language}>${piece.normalize("NFKD")}</${language}>`;
  return Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))
    .map((unit) => indexer[unit] ?? -1)
    .filter((id) => id >= 0);
}
