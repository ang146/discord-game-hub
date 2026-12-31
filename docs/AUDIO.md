# Activity audio

The looping background track is **Puzzle & Casual Game Music** by **SounovaMusic** (1:29). The user supplied the original MP3, copied unchanged to `client/public/audio/puzzle-casual.mp3` for use in this Activity.

- [Pixabay track page](https://pixabay.com/music/happy-childrens-tunes-puzzle-amp-casual-game-music-460543/)
- [Pixabay Content License and terms](https://pixabay.com/service/terms/)

The short WAV effects are original Sound generations trimmed and mixed to mono for the Activity. Pass reuses the play tap at lower gain and pitch.

Music starts at 12% and effects at 45%. The Lobby audio panel and Room More menu share the same controls. Both volumes and mute switches are local to the Discord user on this device. The first interaction unlocks audio. A blocked attempt can retry on another interaction. No microphone or extra Discord permissions are required.

## Reusable dice effects

Real recorded Foley from **Kenney Vleugels, Casino Audio 1.1**, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Original [asset page](https://kenney.nl/assets/casino-audio); obtained from [HydeCo redistribution](https://hydecogames.com/art/packs/kenney-casino-audio/) with Kenney's included license preserved in `client/public/audio/blackjack-kenney-LICENSE.txt`. All clips are mono 44.1 kHz PCM WAV.

| Cue | Variants | Original recordings | Duration |
|---|---:|---|---:|
| dice-shake | 3 | dice-shake-1–3 | 1.45s |
| dice-throw | 3 | dice-throw-1–3 | 0.56s |

The shared audio player chooses uniformly among loaded variants other than the immediately preceding one. The dice bank preloads only for Mahjong. Mahjong plays a shared dice throw on a fresh physical opening; the existing deal sound follows at the start of tile dealing. Reconnection and duplicate snapshots do not replay sounds. The platform effects volume and mute control apply; no additional music was added.
