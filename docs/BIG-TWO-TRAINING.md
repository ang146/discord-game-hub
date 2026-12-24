# Big Two offline training

This experiment runs locally with synthetic players. Professional stays unavailable in the Activity. There is no server endpoint, real player data, model loader in the game or change to dealing.

## Setup on the training PC

Run from the repository root with the npm workspace dependencies installed. The tested Windows environment uses Python 3.14 and PyTorch 2.14.1 with CUDA 13.0. The CUDA wheel is about 2 GB. Use the project environment only.

```powershell
py -3.14 -m venv training/.venv
$py = "training/.venv/Scripts/python.exe"
& $py -m pip install --only-binary=:all: --index-url https://download.pytorch.org/whl/cu130 torch==2.14.1+cu130
& $py -m pip install --only-binary=:all: -r training/requirements.txt
& $py -m unittest discover -s training -v
npm test -- tests/training.test.ts
```

## Short run

Choose a fresh path. Training refuses to overwrite a checkpoint without `--resume`. The CLI emits JSON lines. Keep logs, copies and checkpoints in the ignored `training/runs/` directory.

```powershell
$py = "training/.venv/Scripts/python.exe"
$path = "training/runs/trial.pt"
& $py training/train.py train --device cuda --path $path --seed 1307 --demos 8 --batch 16 --updates 2 --deals 2
& $py training/train.py train --device cuda --path $path --resume --batch 16 --updates 1 --deals 2
& $py training/train.py eval --device cuda --path $path --levels hard --deals 2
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

## Evaluation

The only empty hand at round end identifies the winner in either mode. Evaluation also reports mean cards left (including zero on wins) and mean rank for the model seat. Terminal results stay outside the observations used by both policy and value heads.

The seed generator separates imitation, PPO, validation and final test by the low two bits. Greedy evaluation rotates the model through all seats against three frozen opponents of one level on the same deals. Initial, warm and trained results reuse validation deals. Compare checkpoints on validation only. Timings cover full stages and model decision batches, including tensor preparation and return to CPU. GPU memory reports peak Torch tensor allocation only.

After choosing and freezing a model, the intended acceptance run uses `eval --final --levels hard --deals 500` with its checkpoint. This reserves 2,000 games on 500 fresh deals. The ambition is at least 35% wins against three Hard players, compared with the 25% equal-strength reference. Check completion, legality, latency and uncertainty alongside wins. The approximate 95% interval uses the standard error of per-deal win fractions across rotations and is omitted below 30 deals. Small runs only test execution.

A later Pi experiment could export the policy tensor operations to ONNX with a dynamic candidate axis. Compare masked logits and selected actions against the checkpoint on CPU, then measure Pi latency before considering any runtime integration. No export or deployment is part of this pipeline.
