# Mahjong Champion runtime

Vendored from [Eugene Cheung's mahjong-bot](https://github.com/eugene-cheung/mahjong-bot/tree/26eb49f35b748e5cc2aa3cd6e496b947120a9239), revision 26eb49f35b748e5cc2aa3cd6e496b947120a9239.

Copyright (c) 2026 Eugene Cheung. See LICENSE (MIT). The 25 runtime JavaScript files are the unchanged compiled dependency closure of the champion, neural features/MLP, context and EV scorer (upstream dist, here named runtime). The policy-value.v1.json weights are the unchanged upstream asset (SHA-256 40151ffc1f2efcc2cb82bfffd1e16746a47666f60c0651af9f054853be90be33). No training data, training pipeline, or third-party game UI is included. No external runtime packages are required. Node 22.12+ supports loading these ESM modules from the CommonJS server.

The original source and model history are available at the pinned upstream revision. Preserve this notice and LICENSE in the build. Explicit upstream confirmation about weight licence scope remains pending; the owner approved local repo integration on 2026-12-29. Release and deployment require separate approval.
