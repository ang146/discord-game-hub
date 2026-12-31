# AI development policy

Discord Game Hub is a personal, AI-assisted software project. This document describes how AI is used in its development, and how changes are checked before release.

## Development workflow

AI coding assistants help with planning, implementation, testing, code review, debugging and documentation. The current workflow primarily uses OpenAI's Codex and Dot, with local models for suitable bounded tasks. The workflow is not tied to one model or provider.

The maintainer defines the product requirements, game rules, UX and release decisions. AI-generated code is treated as a proposed implementation, not automatically as correct code. The maintainer can refine requirements, inspect behaviour and reject changes that do not meet the intended design.

## Quality and verification

- Clarify requirements and material trade-offs before implementing a significant feature.
- Keep changes focused, review diffs, and preserve the server-authoritative architecture and hidden-information boundaries.
- Add automated tests for rules, bugs, security-sensitive behaviour and regressions. Run relevant tests, type checking, linting and builds.
- Exercise UI changes in real browser fixtures at different viewport sizes; use the separate Discord DEV Activity for authenticated multiplayer acceptance.
- Record known limitations and distinguish implemented, tested, accepted and released features. Do not treat generated code or a passing test alone as proof of correctness.

## Security, privacy and third-party material

Never commit secrets or include confidential data in AI prompts without authorization. Review dependency changes and avoid bypassing existing privacy and server-authority controls. Use third-party code, model weights, artwork and audio only on an appropriate licensing basis, record provenance, and preserve licence notices. See [Third-party notices](THIRD-PARTY-NOTICES.md) and the published [Privacy Policy](https://ang146.github.io/discord-game-hub/privacy/).

## AI in the running game

The game platform does not require a general-purpose cloud AI coding assistant during normal play. Big Two and Mahjong use bundled game-specific bot logic/models running on the server. Blackjack uses a deterministic dealer following the game rules. AI-assisted development is distinct from those runtime features.

The maintainer remains responsible for the software and release decisions. AI assistance is a development tool, not a substitute for verification or accountability.
