# Mahjong Bot and testing workflow

Gameplay and Bot integration both belong on `dev` after the accepted Mahjong milestone. Start each independent feature branch there, commit and merge it back after verification. Fast-forward `testing-dev` from `dev` for live Discord testing; do not develop directly on the testing branch.

## Real Discord Activity DEV

The dedicated top-level `testing-dev` worktree uses an ignored local `.env` with the existing Discord application credentials, `ENABLE_MAHJONG=1`, and an absolute `MAHJONG_MODEL_ROOT` pointing to the existing local model checkout. With the usual DEV server and Vite ports 3001/5173 free, run `npm run dev` from this worktree and open the Activity through Discord. Do not run two DEV servers on those ports. Genuine Discord OAuth and server-issued socket sessions remain required.

Without a model, Mahjong can only start with four humans. With a model, vacancies at start use the champion; there is no mid-match substitution. Reconnect within 60 seconds. A seated departure or reservation expiry ends this fixture. Results remain visible for six seconds.

For isolated local-only simulated identities, `npm run mahjong:local` with the local model root in the environment; never expose that simulated identity fixture through a tunnel.

## Model scope and validation

Use Node 22.12+ and the trusted, already compiled local checkout of [Eugene Cheung's mahjong-bot](https://github.com/eugene-cheung/mahjong-bot/tree/26eb49f35b748e5cc2aa3cd6e496b947120a9239). Source copyright (c) 2026 Eugene Cheung, [MIT licence](https://github.com/eugene-cheung/mahjong-bot/blob/26eb49f35b748e5cc2aa3cd6e496b947120a9239/LICENSE). Keep its licence with the external checkout. The weights are committed in the MIT-labelled repository with no separate restriction found. The owner accepted that basis for integration on 2026-12-28; explicit upstream confirmation is still pending. Production activation remains a deployment task. No upstream code or weights are bundled. The server executes modules from the configured directory and checks the model SHA-256. Use only the trusted pinned build.

The adapter maps the server's offered actions to the upstream champion's aggressive EV plus 0.55 times neural logits. When a room requires a positive minimum fan, it increases the fan-potential weight according to the minimum and adds an exact rules-based qualifying-wait adjustment. The latter compares live unseen tiles that can meet the minimum on discard or self draw, and discourages shape-ready waits that cannot legally win. Chicken-wins use unchanged model scores and weights. Immediate wins follow its priority. Replacement uses the draw representation and added kong uses open kong. The upstream estimator does not model all house variants, exact bigint totals or a separate robbery phase. It receives only the acting hand, redacted public melds and discards, flowers, winds, wall length and legal choices. The server remains responsible for legality, timeouts and settlement. Loading errors stop startup and inference errors stop the fixture without a heuristic fallback.

The pinned local Champion completed one seeded circle with a scripted human and three bots. All 358 chosen moves matched upstream on the same projected inputs. The 353 measured EV and neural evaluations took 1.03 ms median, 5.26 ms p95 and 12.21 ms maximum on the desktop. This timing excludes projection and is not a Raspberry Pi measurement. Separate browser clients exercise the two-human mixed table and reconnect. Retain the upstream copyright and licence and record any author clarification.

## Minimum-fan paired-seed simulation (2026-12-28)

All four seats used the same strategy in each independent hand, with identical initial shuffled wall seeds for the baseline and tuned runs. This is a table win-versus-draw rate, not an individual's head-to-head win rate. Flowers enabled, cap 8. The selected tuning is fan weight multiplier 1 + 0.55 × minimum and exact wait adjustment scale 1.

| Minimum | Paired hands | Baseline completed wins | Tuned completed wins |
|---|---:|---:|---:|
| 0 | 10 | 10 | 10 (same outcomes and decision counts) |
| 1 | 40 | 40 | 40 |
| 3 | 60 | 27 | 42 |
| 5 | 60 | 4 | 17 |

A stronger 5-fan-only weighting won 18/60, insufficient evidence to justify the extra tuning complexity. P95 total decision time on the development desktop was approximately 6.4 ms for 3/5 fan with chosen tuning. This remains a local simulation, not a production Pi performance result. The upstream model weights are unchanged.
