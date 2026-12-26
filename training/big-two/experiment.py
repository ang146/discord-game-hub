"""Paired card-payoff runs. See docs/BIG-TWO-TRAINING.md."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
from random import Random
import statistics
from time import perf_counter

import torch

from dmc import DMC
from parallel import Tables
from policy import Learner
from rounds import seeds

MILESTONES = (10_000, 50_000, 100_000)
VALIDATION = 128
SCALE = 10.0
ALGORITHMS = {"ppo": Learner, "dmc": DMC}


def lineups(seed, offset, count, self_play=False):
    if self_play:
        return [[None] * 4 for _ in range(count)]
    # Each shuffled block of 12 uses all ordered pairs of external seats.
    # Each four-game prefix within a block covers each seat once per bot.
    result = []
    for block in range(offset // 12, (offset + count + 11) // 12):
        rng = Random(f"cards:{seed}:{block}")
        seats = rng.sample(range(4), 4)
        for distance in rng.sample([1, 2, 3], 3):
            for i in rng.sample(range(4), 4):
                row = [None] * 4
                row[seats[i]] = "normal"
                row[seats[(i + distance) % 4]] = "hard"
                result.append(row)
    return result[offset % 12:offset % 12 + count]


def fit(tables, agent, size, self_play=False):
    start = perf_counter()
    deals = seeds(agent.seed, 1, agent.games, size)
    seats = lineups(agent.seed, agent.games, size, self_play)
    result = tables.play(agent, deals, seats)
    if self_play and result.external_steps:
        raise RuntimeError("Unexpected external action during self-play")
    if result.learner_steps != len(result.rows):
        raise RuntimeError("Incomplete decision records")
    for row in result.rows:
        row.payoff /= SCALE
    rollout = perf_counter() - start
    losses = agent.update(result.rows)
    agent.games += size
    agent.updates += 1
    return dict(games=agent.games, update=agent.updates, batch=size,
                decisions=result.learner_steps, external=result.external_steps,
                forced=sum(len(r.observation["candidates"]) == 1 for r in result.rows),
                calls=result.calls, rollout=rollout, seconds=perf_counter()-start, **losses)


def validate(tables, agent, count=VALIDATION):
    start = perf_counter()
    deals = seeds(agent.seed, 2, 30_000, count)
    opponents = [[None if i == seat else "hard" for i in range(4)]
                 for _ in deals for seat in range(4)]
    result = tables.play(agent, [d for d in deals for _ in range(4)], opponents, greedy=True)
    records = []
    for i, end in enumerate(result.outcomes):
        seat = i % 4
        records.append([int(end["winner"] == seat), end["rewards"][seat],
                        end["remaining"][seat], end["ranks"][seat]])
    return dict(deals=deals, records=records, seconds=perf_counter()-start,
                decisions=result.learner_steps, external=result.external_steps,
                means=list(map(statistics.mean, zip(*records))))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, allow_nan=False))
    tmp.replace(path)


def checkpoint(folder, name, agent):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    path = folder / f"{name}-{agent.games:06d}-{stamp}.pt"
    agent.save(path)
    data = dict(file=path.name, sha=digest(path), games=agent.games, updates=agent.updates,
                seed=agent.seed, algorithm=name)
    write_json(folder / f"{name}.json", data)
    return data


def restore(folder, name, device):
    data = json.loads((folder / f"{name}.json").read_text())
    path = folder / data["file"]
    if data["algorithm"] != name or digest(path) != data["sha"]:
        raise ValueError("Checkpoint identity or digest mismatch")
    agent = ALGORITHMS[name].load(path, device)
    if (agent.games, agent.updates, agent.seed) != (data["games"], data["updates"], data["seed"]):
        raise ValueError("Checkpoint counters differ from manifest")
    return agent


def run(folder, warm, workers, slots, batch_size, device, resume, self_play=False):
    config = dict(schema=1, warm_sha=digest(warm), workers=workers, slots=slots,
                  batch=batch_size, device=device, milestones=list(MILESTONES),
                  validation=VALIDATION, reward="cards", scale=SCALE)
    if self_play:
        config["self_play"] = True
    if resume:
        if json.loads((folder / "config.json").read_text()) != config:
            raise ValueError("Run configuration changed")
    else:
        folder.mkdir(parents=True, exist_ok=False)
        write_json(folder / "config.json", config)
    session = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    log_path = folder / f"events-{session}.jsonl"
    start = perf_counter()

    def log(event, **values):
        data = dict(utc=datetime.now(timezone.utc).isoformat(), elapsed=perf_counter()-start,
                    event=event, **values)
        with log_path.open("a") as fp:
            print(json.dumps(data, allow_nan=False), file=fp)

    def evaluate_once(tables, label, agent):
        path = folder / f"validation-{label}.json"
        if not path.exists():
            result = validate(tables, agent)
            write_json(path, result)
            log("validation", label=label, means=result["means"], seconds=result["seconds"])

    log("start", resume=resume, **config)
    log("process", pid=os.getpid(), gpu=torch.cuda.get_device_name() if device == "cuda" else None)
    with Tables(workers, slots, "cards") as tables:
        log("workers", pids=[node.node.pid for node in tables.nodes])
        guide = Learner.load(warm, device)
        if guide.version != 2 or guide.games or guide.updates:
            raise ValueError("Expected v2 imitation checkpoint")
        evaluate_once(tables, "warm", guide)
        del guide
        for name in ALGORITHMS:
            manifest = folder / f"{name}.json"
            if manifest.exists():
                agent = restore(folder, name, device)
                log("restored", algorithm=name, games=agent.games, update=agent.updates)
            else:
                if any(folder.glob(f"{name}-*.pt")):
                    raise RuntimeError("Missing checkpoint for previously started run")
                agent = Learner.load(warm, device) if name == "ppo" else DMC.from_warm(warm, device)
                log("checkpoint", **checkpoint(folder, name, agent))
            saved = agent.games
            for goal in MILESTONES:
                if agent.games > goal:
                    continue
                while agent.games < goal:
                    if (folder / "STOP").exists():
                        if agent.games != saved:
                            log("checkpoint", **checkpoint(folder, name, agent))
                        log("stopped", algorithm=name, games=agent.games)
                        return
                    metrics = fit(tables, agent, min(batch_size, goal - agent.games), self_play)
                    log("batch", algorithm=name, **metrics)
                    if agent.games == goal or agent.games - saved >= 2048:
                        log("checkpoint", **checkpoint(folder, name, agent))
                        saved = agent.games
                evaluate_once(tables, f"{name}-{goal}", agent)
            log("complete", algorithm=name, games=agent.games)
            del agent
    log("done", peak_mib=torch.cuda.max_memory_allocated()/2**20 if device == "cuda" else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder", type=Path, required=True)
    parser.add_argument("--warm", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=12)
    parser.add_argument("--slots", type=int, default=8)
    parser.add_argument("--batch", type=int, default=192)
    parser.add_argument("--device", choices=("cuda", "cpu"), default="cuda")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--self-play", action="store_true",
                        help="all four training seats share one learner, validation stays against Hard")
    args = parser.parse_args()
    if not 1 <= args.batch <= 512 or not 1 <= args.workers <= 32:
        parser.error("Invalid batch or worker count")
    torch.set_num_threads(1)
    run(args.folder, args.warm, args.workers, args.slots, args.batch, args.device, args.resume, args.self_play)
