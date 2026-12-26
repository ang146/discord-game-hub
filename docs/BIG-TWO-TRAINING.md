# Big Two offline training

These experiments run locally with synthetic players. Training checkpoints stay offline. The Activity uses a separately packaged pretrained model for Professional.

## Professional inference

The server uses the [four-player best checkpoint](https://github.com/XavionM/Big_Two/blob/4907fa21f3db0ee6e9b55240ddd446d70e287a80/checkpoints_final/dmc_best_4p.pt) by Xavion Mirchandani, © 2026, under the [MIT license](../server/src/games/big-two/bot/professional/LICENSE). Keep the notice with the weights. The server build copies both into dist. No model download, Python installation or GPU is needed at runtime.

To reproduce the packaged weights, download that exact file and run `python training/big-two/export_professional.py path/to/dmc_best_4p.pt server/src/games/big-two/bot/professional/weights.f32` in the training environment. The exporter checks the pinned SHA-256 before loading with `weights_only=True`, checks the parameters and writes little-endian float32 data in layer order. The server verifies the output digest at startup.

The [v1 features](https://github.com/XavionM/Big_Two/blob/4907fa21f3db0ee6e9b55240ddd446d70e287a80/big_two/rl/features.py) use 225 state values and 63 per action. State contains the acting hand, played cards, one unseen pool, current play and type, relative hand sizes, player count and lead flag. Candidates contain the cards, type, size and Pass flag. The 512/512/256 network scores legal candidates only. Server rules control opening, straights (including 2-3-4-5-6), flush comparisons, re-entry after Pass and immediate wins. The upstream game engine and its scoring rules are not used.

## Setup on the training PC

Run from the repository root with the npm workspace dependencies installed. The tested Windows environment uses Python 3.14 and PyTorch 2.14.1 with CUDA 13.0. The CUDA wheel is about 2 GB. Use the project environment only.

```powershell
py -3.14 -m venv training/.venv
$py = "training/.venv/Scripts/python.exe"
& $py -m pip install --only-binary=:all: --index-url https://download.pytorch.org/whl/cu130 torch==2.14.1+cu130
& $py -m pip install --only-binary=:all: -r training/big-two/requirements.txt
& $py -m unittest discover -s training/big-two -v
npm test -- tests/big-two/training.test.ts
```

## Short run

Choose a fresh path. Training refuses to overwrite a checkpoint without `--resume`. The CLI emits JSON lines. Keep logs, copies and checkpoints in the ignored `training/runs/` directory.

```powershell
$py = "training/.venv/Scripts/python.exe"
$path = "training/runs/trial.pt"
& $py training/big-two/train.py train --device cuda --path $path --seed 1307 --demos 8 --batch 16 --updates 2 --deals 2
& $py training/big-two/train.py train --device cuda --path $path --resume --batch 16 --updates 1 --deals 2
& $py training/big-two/train.py eval --device cuda --path $path --levels hard --deals 2
```

Use `--device cpu` for CPU checks. The checkpoint records model, Adam, seed, completed self-play games and updates, and Torch RNG states. It is saved after imitation and each completed PPO update. Resume skips imitation and uses the saved seed. Keep the batch size, opponent list, device and software versions fixed for replay. GPU arithmetic can vary. The Python regression test checks exact same-machine CPU replay.

## Data and learning

- A local Node process runs up to 64 independent four-seat `BigTwoGame` instances. All seats are externally driven, so calls to `act` need no timer. Each episode starts with the production deal and diamond three and ends at the first winner. It does not simulate intermissions or winner-led rematches.
- The only input per decision is the current actor's snapshot. The 371 state inputs encode the hand, public plays by relative seat, public play order per card, current trick, relative counts, first/free lead and passes. Absolute seat is used for routing and rewards only. The value head sees the same state. Other players' cards, seed and future events are excluded.
- `planHand` and `validatePlay` determine legal combinations. Each 63-input candidate encodes its card mask, size, highest card, combination type and Pass flag. Pass only appears against a previous play. The policy scores each candidate against the state and masks padding before sampling or maximizing. Rejected actions and rounds exceeding the progress bound abort the run.
- Behavioral cloning uses Normal, with Hard on the first of every 12 non-forced choices in each batch. Hard uses the existing search budget of up to 96 sampled worlds. Examples stay in memory for a single update.
- Default PPO uses one policy frozen during collection for all four seats. Optionally pass `--opponents easy normal` to rotate one fixed heuristic seat, changing opponent after each four games. That seat never contributes training rows. Hard is also available and slower. No opponent receives another player's hidden cards.
- Every intermediate action pays zero. The default `--reward winner` gives +3 to the winner and −1 to each loser. The optional `--reward rank` pays +5, +1, 0 and −1 in ascending order of final hand size. Tied seats share the mean rank and payoff of the places they occupy. A tie for second and third gives each seat rank 2.5 and +0.5. Specify the mode again on resume. It is logged separately from the unchanged checkpoint format.
- Each decision's return is its seat's terminal payoff. Advantages subtract the old value and are normalized across the rollout. PPO clips ratios to 0.8–1.2, uses value MSE weighted by 0.5 and entropy regularization weighted by 0.01. Each update runs three epochs with minibatches of up to 128 decisions. There is no per-card reward or penalty for another player winning next.

## Single learner with mixed opponents

Use `--mixed-opponents` for PPO with one learner and three fixed external players. The learner occupies seat `completed game count % 4` (zero-based). Before dealing, a separate Python RNG seeded per game from the experiment seed and absolute game index draws each external seat independently with equal probability of Normal and Hard. Seats keep their assigned levels until the round ends. Only learner turns enter the policy, critic and PPO update. The model never receives the lineup.

This flag is mutually exclusive with `--opponents`. Repeat the flag on resume. To continue from a warm checkpoint, copy it to a fresh path first and use that copy with `train --resume --mixed-opponents --reward rank --batch 32`. Checkpoint formats and evaluation opponents are unchanged. PPO logs include learner decisions, external decisions and a four-element histogram of games with zero, one, two or three Hard opponents, in that order. Compare learner decisions alongside games when changing the number of learning seats.

## Policy and observation versions

Fresh runs default to version 1 (32,129 parameters). Opt into a fresh version 2 experiment with `--policy-version 2`. For example, append `--policy-version 2 --reward rank --opponents normal` to the short training command above and choose a new path. Evaluation and resume infer the architecture and observation schema from the checkpoint version. Repeat the reward and opponent options on resume. The two versions have incompatible weight shapes.

Version 2 has 645,378 parameters. Two 512-unit SiLU layers encode the state. The critic uses this state alone. The actor projects state and candidate separately to 256 dimensions, adds them, applies SiLU and scores each legal move with a shared linear layer. This implements a nonlinear joint scorer while computing the state projection once per decision. Padding is masked before sampling or maximizing.

Version 2 preserves the version 1 prefixes, candidate order and legal actions. Zero-based feature indices follow.

| Vector | Indices | Additional inputs |
|---|---|---|
| State (444) | 371–430 | Three relative opponents starting with the next seat. Each gets Pass and play counts, last action was Pass, most recent play size, its eight-way type and eight cumulative type counts. Only accepted public actions enter these summaries. |
| State | 431–443 | For 2♠ then 2♥, held, played or unseen. Relative trick leader one-hot, open lead, minimum plays for own hand, next seat has one card. Relative hand counts remain at 364–367. |
| Candidate (89) | 63–75 | Residual counts by rank from 3 through 2, divided by four. Pass retains the current hand. |
| Candidate | 76–83 | Cards left, minimum remaining plays, reduction in minimum plays, empty and one-play flags, ranks with one, at least two and at least three cards. |
| Candidate | 84–88 | Remaining singles above all unseen cards, unbeatable single target, estimated next-seat single response probability, target size equals next-seat count, Pass gives back the lead. |

Each decision shares one memoized `planHand` partition across candidates. Its exact minimum counts legal groups under free leads and ignores future interference. Single-card risk uses `beatProbability` on the unseen public pool, assuming uniform holdings without replacement. Multi-card targets get no single-risk estimate (zero). Matching size does not guarantee a valid combination. No inference about hidden holdings follows from a Pass. No Monte Carlo search runs in feature extraction. The experiment changes the feature set and network together.

## Offline Deep Monte Carlo experiment

Use the same project environment from the repository root. The first command starts from a v2 imitation checkpoint and requires a new output path. Subsequent training without `--warm` continues the DMC file in place. Evaluation uses validation deals only.

```powershell
$py = "training/.venv/Scripts/python.exe"
$q = "training/runs/dmc-trial.pt"
& $py training/big-two/dmc.py train --warm training/runs/pilot017-strategy-s142512/warm.pt --path $q --updates 1
& $py training/big-two/dmc.py train --path $q --updates 1
& $py training/big-two/dmc.py eval --path $q --deals 2
```

The DMC network copies the v2 state, context and action projections. A fresh nonlinear 256→128→1 head estimates terminal rank return for a legal candidate. All Q parameters train with a new Adam optimizer. The frozen imitation policy only guides data collection. It never supplies a regression target. Each training decision explores uniformly over legal actions with probability 0.1. Otherwise, the probability of using the imitation recommendation decreases linearly from 1 to 0 over the first 1,024 games, measured at batch boundaries. Remaining decisions and all evaluation use maximum masked Q.

Each game rotates one learner against three independently drawn Normal/Hard seats. Every chosen learner action receives the observed undiscounted terminal rank return, including ties. No opponent action, future observation, bootstrapped value or unchosen alternative enters the loss. Three shuffled epochs of minibatch MSE reuse the current complete batch, then discard it. This limits stale samples as the behavior policy changes. The training target reflects that behavior policy and opponent mixture. It is neither an optimal-play guarantee nor a direct win probability.

The separate `dmc-v1` checkpoint stores the Q network, frozen guide, Adam, game offset and RNG states. Use a dedicated output path. No model is loaded by the Activity.

## Paired card-payoff experiment

`training/big-two/experiment.py` is the separate long-run entry point. It sequentially trains PPO and DMC for exactly 100,000 deals each. Provide a new `--folder` and the v2 imitation checkpoint via `--warm`. Defaults are CUDA, 12 Node workers, 8 slots per worker and up to 192 complete games per update. The last batch at each milestone is shortened. Avoid running two copies in the same folder.

The same seed and absolute game index determine deals and seating for both algorithms. Shuffled blocks of twelve cover every ordered pair of external seats. Each four-game sub-block rotates Normal and Hard through every position. Both other seats use the same frozen-during-collection network. Each learner contributes its own observation, action and return. The game still runs through BigTwoGame. Workers execute external actions locally with the existing bot logic. Python batches ready learner observations across workers. Worker timing can change the order of random draws, so reproducible schedules do not imply bit-identical training.

The terminal score is minus each loser's own remaining card count. The winner gets their sum. Other actions pay zero. Both optimizers receive scores divided by 10 (range −1.3 to +3.9) to keep targets near the previous scale. PPO still standardizes advantages. Evaluation uses raw points. PPO restores the v2 imitation model and optimizer. DMC copies the same feature projections, trains a fresh Q head and retains its previous guided exploration schedule.

Validation uses stream 2 starting at offset 30,000 with four rotations of each deal against three Hard seats. JSON records are ordered by deal and model seat, each containing win indicator, raw score, remaining cards and mean rank. The promotion split stays untouched. Checkpoints at 10k, 50k and 100k and periodic snapshots have distinct names. Each algorithm's JSON manifest identifies the latest completed checkpoint and SHA-256. A STOP file in the run directory requests a checkpoint and exit between batches. After it has exited, remove that marker and repeat the same launch with `--resume`. Never start a fresh run to recover a failed one. Resume checks configuration, source hash, checkpoint digest and counters, and writes a new event log. Disregard uncheckpointed tail events from an interrupted session.

For a four-seat comparison, use `--self-play` with a new folder. Within each training batch all four seats use the same learner, including its usual exploration and DMC guidance schedule. Each action receives only its own seat's return. No heuristic takes a training seat. All four perspectives remain separate. The default two-seat schedule, card payoff, model initialization, update settings and one-against-three-Hard evaluation stay unchanged. Resume requires the original mode. Equal game counts now give different numbers of learner decisions and optimizer steps.

## Evaluation

The only empty hand at round end identifies the winner in either mode. Evaluation also reports mean cards left (including zero on wins) and mean rank for the model seat. Terminal results stay outside the observations used by both policy and value heads.

The seed generator separates imitation, PPO, validation and final test by the low two bits. Greedy evaluation rotates the model through all seats against three frozen opponents of one level on the same deals. Initial, warm and trained results reuse validation deals. Compare checkpoints on validation only. Timings cover full stages and model decision batches, including tensor preparation and return to CPU. GPU memory reports peak Torch tensor allocation only.

After choosing and freezing a model, the intended acceptance run uses `eval --final --levels hard --deals 500` with its checkpoint. This reserves 2,000 games on 500 fresh deals. The ambition is at least 35% wins against three Hard players, compared with the 25% equal-strength reference. Check completion, legality, latency and uncertainty alongside wins. The approximate 95% interval uses the standard error of per-deal win fractions across rotations and is omitted below 30 deals. Small runs only test execution.

A later Pi experiment could export the policy tensor operations to ONNX with a dynamic candidate axis. Compare masked logits and selected actions against the checkpoint on CPU, then measure Pi latency before considering any runtime integration. No export or deployment is part of this pipeline.
