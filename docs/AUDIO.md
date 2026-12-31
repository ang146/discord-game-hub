# Activity audio

The looping background track is **Puzzle & Casual Game Music** by **SounovaMusic** (1:29). The user supplied the original MP3, copied unchanged to `client/public/audio/puzzle-casual.mp3` for use in this Activity.

- [Pixabay track page](https://pixabay.com/music/happy-childrens-tunes-puzzle-amp-casual-game-music-460543/)
- [Pixabay Content License and terms](https://pixabay.com/service/terms/)

The short WAV effects are original Sound generations trimmed and mixed to mono for the Activity. Pass reuses the play tap at lower gain and pitch.

Music starts at 12% and effects at 45%. The Lobby audio panel and Room More menu share the same controls. Both volumes and mute switches are local to the Discord user on this device. The first interaction unlocks audio. A blocked attempt can retry on another interaction. No microphone or extra Discord permissions are required.


## Blackjack table effects

Blackjack uses non-musical mono PCM WAV foley. Card movements use **Kenney Vleugels, Casino Audio 1.1**, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Original [asset page](https://kenney.nl/assets/casino-audio); obtained from the [HydeCo redistribution](https://hydecogames.com/art/packs/kenney-casino-audio/) with Kenney's included license preserved in `client/public/audio/blackjack-kenney-LICENSE.txt`. Trimmed silence, normalized peaks and applied 5ms boundary fades: deal = card-slide-6 (0.10–0.31s), collect = card-shove-1 (0.06–0.55s), flip = card-place-2 (0–0.26s). Shuffle, chips and warning tick are original procedural effects generated reproducibly by `python scripts/generate-blackjack-foley.py`. The existing shared quiet turn prompt is reused. Sounds follow accepted public card arrival, hole-card reveal, collection, actual shoe replacement, changes to point stakes, and the current user's new decision. Only an outstanding own action/insurance decision gets a single quiet warning tick on each of its last three seconds. Snapshot replay, reconnect, and preselection are not new actions. The same effects volume and mute control apply; no additional background music was added. The local UI lab exposes individual SFX samples and isolated volume/mute controls; its music is always off.
