"""Offline only. See docs/BIG-TWO-TRAINING.md for commands and evaluation limits."""
import argparse
import json
import math
from pathlib import Path
import statistics
from time import perf_counter

import torch

from policy import Learner
from rounds import Bridge, collect, composition_counts, matchup, mixed_lineups, seeds

LEVELS = ("easy", "normal", "hard")


def log(stage, **metrics):
    print(json.dumps(dict(stage=stage, **metrics), allow_nan=False), flush=True)


def rate(start, games):
    elapsed = perf_counter() - start
    return dict(games=games, seconds=round(elapsed, 3), games_per_s=round(games / elapsed, 3))


def evaluate(env, learner, args, stage):
    deals = seeds(learner.seed, 3 if args.final else 2, 0, args.deals)
    for level in args.levels:
        start = perf_counter()
        wins, times = [], []
        remaining, ranks = [], []
        steps = decisions = 0
        for i in range(0, len(deals), 8):
            scores, moves, latency, actions, outcomes = matchup(env, learner, deals[i:i+8], level)
            for j, outcome in enumerate(outcomes):
                remaining.append(outcome["remaining"][j % 4])
                ranks.append(outcome["ranks"][j % 4])
            wins.extend(scores)
            times.extend(latency)
            steps += moves
            decisions += actions
        times.sort()
        proportion = sum(wins) / (4 * len(wins))
        # Rotations of one deal are correlated. Treat the deal as the sampling unit.
        interval = None
        if len(wins) >= 30:
            error = 1.96 * statistics.stdev(wins) / (4 * math.sqrt(len(wins)))
            interval = [max(0, proportion - error), min(1, proportion + error)]
        log(stage, vs=level, split="final" if args.final else "validation", deals=len(wins),
            wins=sum(wins), win_rate=proportion, approx_95=interval, legal_steps=steps,
            mean_remaining=statistics.mean(remaining), mean_rank=statistics.mean(ranks),
            model_actions=decisions, batch_ms_p50=round(statistics.median(times), 3),
            batch_ms_p95=round(times[math.ceil(len(times)*.95)-1], 3), **rate(start, len(wins)*4))


def train(env, learner, args):
    if not args.resume:
        evaluate(env, learner, args, "initial")
        start = perf_counter()
        for offset in range(0, args.demos, args.batch):
            size = min(args.batch, args.demos - offset)
            rows, hard, _ = collect(env, learner, seeds(learner.seed, 0, offset, size), imitate=True)
            metrics = learner.update(rows, imitate=True)
            log("imitation", legal_steps=len(rows), hard=hard, normal=len(rows)-hard,
                **metrics, **rate(start, size))
            start = perf_counter()
        learner.save(args.path)
        evaluate(env, learner, args, "warm")
    for _ in range(args.updates):
        start = perf_counter()
        deals = seeds(learner.seed, 1, learner.games, args.batch)
        lineups = mixed_lineups(learner.seed, learner.games, args.batch) if args.mixed_opponents else None
        rows, _, opponent_steps = collect(env, learner, deals, opponents=args.opponents, lineups=lineups)
        metrics = learner.update(rows)
        learner.games += args.batch
        learner.updates += 1
        learner.save(args.path)
        log("ppo", update=learner.updates, total_games=learner.games,
            learner_steps=len(rows), games_by_hard_count=composition_counts(lineups) if lineups else None,
            legal_steps=len(rows) + opponent_steps, opponent_steps=opponent_steps,
            **metrics, **rate(start, args.batch))
    evaluate(env, learner, args, "trained")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["train", "eval"])
    parser.add_argument("--path", type=Path, default=Path("training/runs/smoke.pt"))
    parser.add_argument("--device", choices=["cuda", "cpu"], default="cuda" if torch.cuda.is_available() else "cpu")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--policy-version", type=int, choices=(1, 2),
                        help="fresh training defaults to 1, eval and resume follow the checkpoint")
    parser.add_argument("--reward", choices=("winner", "rank"), default="winner",
                        help="terminal reward mode, also specify when resuming")
    parser.add_argument("--seed", type=int, default=1307)
    parser.add_argument("--batch", type=int, default=16, help="complete games per PPO update (1-64)")
    parser.add_argument("--demos", type=int, default=8)
    parser.add_argument("--updates", type=int, default=2, help="additional PPO updates")
    parser.add_argument("--deals", type=int, default=2, help="unique evaluation deals, four rotations each")
    parser.add_argument("--levels", nargs="+", choices=LEVELS, default=LEVELS)
    opponents = parser.add_mutually_exclusive_group()
    opponents.add_argument("--opponents", nargs="+", choices=LEVELS, default=(),
                           help="optionally rotate one heuristic seat during PPO")
    opponents.add_argument("--mixed-opponents", action="store_true",
                           help="rotate one learner against three independently sampled Normal/Hard seats")
    parser.add_argument("--final", action="store_true", help="eval only, reserved test split")
    args = parser.parse_args()
    if not 1 <= args.batch <= 64 or min(args.deals, args.demos, args.updates) < 1:
        parser.error("Expected positive counts and batch <= 64")
    if args.mode == "train" and args.final:
        parser.error("Do not use the final split during training")
    if args.mode == "train" and not args.resume and args.path.exists():
        parser.error("Choose a new checkpoint path or --resume")
    start = perf_counter()
    torch.set_num_threads(1)
    learner = (Learner.load(args.path, args.device) if args.resume or args.mode == "eval"
               else Learner(args.device, args.seed, args.policy_version or 1))
    if args.policy_version and args.policy_version != learner.version:
        parser.error("Requested policy version differs from checkpoint")
    gpu = args.device == "cuda"
    log("start", device=args.device, version=learner.version, gpu=torch.cuda.get_device_name() if gpu else None,
        torch=torch.__version__, seed=learner.seed, parameters=sum(p.numel() for p in learner.model.parameters()),
        checkpoint=str(args.path), updates=learner.updates, opponents=args.opponents, reward=args.reward,
        mixed_opponents=args.mixed_opponents,
        batch=args.batch, demos=args.demos if not args.resume and args.mode == "train" else 0)
    with Bridge(args.reward, learner.version) as env:
        if args.mode == "eval":
            evaluate(env, learner, args, "evaluation")
        else:
            train(env, learner, args)
    log("done", seconds=round(perf_counter()-start, 3),
        peak_tensor_mib=round(torch.cuda.max_memory_allocated()/2**20, 2) if gpu else None)


if __name__ == "__main__":
    main()
