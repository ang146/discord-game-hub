# Third-party notices

## Hong Kong Mahjong candidate review

The new rules and platform are original. Only the pinned Mahjong Bot runtime and weights below are bundled. Retain each applicable licence and attribution separately from adaptations.

- [eugene-cheung/mahjong-table](https://github.com/eugene-cheung/mahjong-table/tree/895b25b125e835273e9028404b16b3823a0d63ca) · `895b25b125e835273e9028404b16b3823a0d63ca`. README says MIT. No LICENSE, copyright notice or package license field found in the pinned tree. No confirmed notice to preserve. The HK/TW application depends on sibling mahjong-bot and [ws 8.21.0](https://registry.npmjs.org/ws/8.21.0) (MIT). Do not copy it.
- [eugene-cheung/mahjong-bot](https://github.com/eugene-cheung/mahjong-bot/tree/26eb49f35b748e5cc2aa3cd6e496b947120a9239) · `26eb49f35b748e5cc2aa3cd6e496b947120a9239`. [MIT](https://github.com/eugene-cheung/mahjong-bot/blob/26eb49f35b748e5cc2aa3cd6e496b947120a9239/LICENSE), copyright (c) 2026 Eugene Cheung. No declared runtime packages. The table is a local dev dependency. Offline training lists torch and numpy. The hybrid agent uses an EV teacher and a JSON policy/value network. `models/policy-value.v1.json` is tracked (2,393,260 bytes, Git blob `f689d45596eba9c0fa28d72579d7e177c3da597f`), referencing experiment 003 distillation. No distinct model license, explicit weight grant or additional restriction found. The repository is MIT-labelled and ships the self-play weights without a distinct restriction. On 2026-12-28, the owner accepted this basis for integration; the author was asked to confirm the scope explicitly. Preserve the upstream MIT notice and copyright. The pinned runtime and weights are bundled locally under `server/src/games/mahjong/bot/champion` with the complete [MIT licence](../server/src/games/mahjong/bot/champion/LICENSE) and provenance README. The encoder receives a redacted acting-seat view from our adapter. No strength or Pi performance claim.
- [HSKPeter/hk-mahjong-hand-calculation](https://github.com/HSKPeter/hk-mahjong-hand-calculation/tree/b78adf7ea3247655daba1cd91f50a552436ac9b0) · `b78adf7ea3247655daba1cd91f50a552436ac9b0`. [MIT](https://github.com/HSKPeter/hk-mahjong-hand-calculation/blob/b78adf7ea3247655daba1cd91f50a552436ac9b0/LICENSE), copyright © 2021 Peter H. Depends on [grapheme-splitter 1.0.4](https://registry.npmjs.org/grapheme-splitter/1.0.4) (MIT). Scoring library only. Its documented four-meld shape is insufficient to establish our seven-pairs and settlement rules.

## Existing Big Two model

See [Big Two training](BIG-TWO-TRAINING.md) and the [packaged MIT notice](../server/src/games/big-two/bot/professional/LICENSE).

## Game selection artwork and audio

See [game selector photographs and avatar effect credits](../client/src/platform/assets/README.md) for author/source/licence information. Each photo retains its original licence instead of the application's MIT licence. See [Activity audio](AUDIO.md) for music and casino Foley credits. The in-app Credits dialog is available at the bottom of personal settings.
