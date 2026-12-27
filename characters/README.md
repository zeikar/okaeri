# Characters

A character is one folder here. Settings lists them and picks the one the app
uses, `stella` by default. The installed app has only the folders it was built
with, so to edit one or add your own, run from source (`pnpm dev`). The
folder's name is her id: it must be lowercase letters, digits, `-` and `_`,
and what she remembers is kept under it. Rename the folder and she starts
over; edit it in place and she keeps her memory. The app reads her once, so an
edit to `character.json` shows after a restart; a model file edited in place
shows on the next load.

```
characters/
  stella/          Stella, who speaks English (the default)
    character.json
    model.iki
    room.webp      her room, drawn behind her
  okaeri/          Kaeri, who speaks Korean
    character.json
    model.iki
```

## character.json

```json
{
  "name": "Kaeri",
  "language": "ko",
  "description": "이 앱에 살면서, 말을 걸어 오는 사람을 기억하는 친구다",
  "personality": "카에리는 느긋하고 다정하고, 살짝 장난기가 있다. ...",
  "voice": { "name": "F1", "volume": 0.8 },
  "model": "model.iki"
}
```

| Field                 | Required | What it is                                                                                                                                                                 |
| --------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                | yes      | Her name, at most 64 characters. The app's screens call her by it.                                                                                                                                |
| `language` | no | The language she speaks by default, as a tag (`en`, `ko`). `en` when unset. Her voice reads in it, and what the app tells the model (what she remembers, the time, when to speak first) is in Korean for `ko` and in English for the rest (`src/conversation/wording.ts`). The tag itself isn't sent to the model: say the language in `personality`. |
| `description`         | no       | Who she is, in a line.                                                                                                                                                     |
| `personality` | no | How she talks and behaves, including the language she speaks by default. Write it in that language: told in English, she talks like a translation. `description` and `personality` together are at most 5000 characters. |
| `voice.name` | no | Which of [Supertonic 3](https://huggingface.co/supertone-oss-archive/supertonic-3)'s voices is hers: `F1` to `F5`, `M1` to `M5`. `F1` when unset. |
| `voice.volume`        | no       | 0 to 1.                                                                                                                                                                    |
| `voice.rate`, `pitch` | no | For the Web Speech voice, which speaks for her until her own is downloaded. |
| `model`               | yes      | The file in this folder that is her model: an [Iki](https://github.com/zeikar/iki) model (`.iki`). If it declares a `Listening` loop she plays it while you write to her, and a `Thinking` loop while her reply is on its way; without them she stays in her idle. The expressions and motions it declares are her faces and gestures, picked for each line by their descriptions. Her eyes are held on you except while she thinks, so only the `Thinking` loop's eye curves show. |
| `background.image`    | no       | Her room, drawn behind her: a `webp`, `png`, `avif` or `jpg` file in this folder. Make the window panes transparent and the page draws the sky at the local hour through them, and tints the room by the same hour, so draw it in plain daylight. It covers the page and is cropped from the middle, so a narrow window shows its middle only. Without one she stands against the sky. |
| `background.lamp`     | no       | `{ "x", "y" }`, each 0 to 1 from the image's top-left: the lamp that glows at night. |

An unknown field is an error, so a typo doesn't go unnoticed: Settings leaves
her out of its list, and if she was the one saved there the app uses Stella
and logs that it did.

## okaeri, stella

Kaeri is a placeholder until she is designed. Her model is Twin, the Iki web
demo's twin-tails bust, drawn and rigged with Iki, from
[ikiru](https://github.com/zeikar/ikiru)'s `public/iki`, which holds
Charivo's `examples/web` model. Stella is Iki's
sample character, drawn as one finished picture and rigged by Iki's
auto-rigger, from [Iki](https://github.com/zeikar/iki)'s
`examples/playground/public/stella.iki`. Both models are under Iki's MIT
license. Stella's room was made for okaeri with an image model and ships
under this repository's license.
