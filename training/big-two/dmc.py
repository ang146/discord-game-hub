"""Offline Deep Monte Carlo control with one learning seat. See docs/BIG-TWO-TRAINING.md."""
import argparse
from copy import deepcopy
from pathlib import Path
from time import perf_counter

import torch
from torch import nn

from policy import Decision, Learner, StrategyPolicy, batch
from rounds import Bridge, collect, composition_counts, mixed_lineups, seeds
from train import evaluate, log, rate


class ActionValues(nn.Module):
    """Independent Q network. Only the feature projections transfer from imitation."""

    def __init__(self, teacher):
        super().__init__()
        self.state = deepcopy(teacher.state)
        self.context = deepcopy(teacher.context)
        self.action = deepcopy(teacher.action)
        self.head = nn.Sequential(nn.SiLU(), nn.Linear(256, 128), nn.SiLU(), nn.Linear(128, 1))

    def forward(self, states, candidates, legal):
        joint = self.context(self.state(states)).unsqueeze(1) + self.action(candidates)
        return self.head(joint).squeeze(-1).masked_fill(~legal, -torch.inf)


class DMC:
    def __init__(self, teacher, seed, device):
        torch.manual_seed(seed)
        self.seed, self.device = seed, device
        self.games = self.updates = 0
        self.model = ActionValues(teacher).to(device)
        self.teacher = teacher.to(device).eval().requires_grad_(False)
        self.optimizer = torch.optim.Adam(self.model.parameters(), lr=0.0005)

    @classmethod
    def from_warm(cls, path, device):
        source = Learner.load(path, "cpu")
        if source.version != 2 or source.updates:
            raise ValueError("Expected a version 2 imitation checkpoint before PPO")
        return cls(source.model, source.seed, device)

    @property
    def guidance(self):
        return max(0., 1 - self.games / 1024)

    @torch.no_grad()
    def choose(self, observations, greedy=False):
        inputs = batch(observations, self.device)
        best = self.model(*inputs).argmax(-1)
        if greedy:
            return best.tolist()
        # With probability 0.1 explore uniformly. For exploitation, fade the
        # frozen teacher out as the independent Q head sees completed games.
        if self.guidance:
            logits, _ = self.teacher(*inputs)
            guided = torch.rand(len(best), device=self.device) < self.guidance
            best = torch.where(guided, logits.argmax(-1), best)
        random_action = torch.multinomial(inputs[2].float(), 1).squeeze(1)
        explore = torch.rand(len(best), device=self.device) < 0.1
        actions = torch.where(explore, random_action, best).tolist()
        return [Decision(obs, action) for obs, action in zip(observations, actions)]

    def update(self, rows):
        # Reuse only chosen actions in the current complete rollout. Each
        # target is that seat's observed terminal return, with no bootstrap.
        states = torch.tensor([r.observation["state"] for r in rows], dtype=torch.float32, device=self.device)
        actions = torch.tensor([r.observation["candidates"][r.action] for r in rows],
                               dtype=torch.float32, device=self.device).unsqueeze(1)
        returns = torch.tensor([r.payoff for r in rows], dtype=torch.float32, device=self.device)
        loss_sum = returns.new_zeros(())
        for _ in range(3):
            for idx in torch.randperm(len(rows), device=self.device).split(128):
                legal = torch.ones(len(idx), 1, dtype=torch.bool, device=self.device)
                q = self.model(states[idx], actions[idx], legal).squeeze(1)
                loss = nn.functional.mse_loss(q, returns[idx])
                self.optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(self.model.parameters(), .5, error_if_nonfinite=True)
                self.optimizer.step()
                loss_sum += loss.detach() * len(idx)
        return dict(q_mse=(loss_sum / (3 * len(rows))).item(), mean_target=returns.mean().item())

    def train_batch(self, env, size):
        start = perf_counter()
        lineups = mixed_lineups(self.seed, self.games, size)
        deals = seeds(self.seed, 1, self.games, size)
        rows, _, external = collect(env, self, deals, lineups=lineups)
        metrics = self.update(rows)
        guidance = self.guidance
        self.games += size
        self.updates += 1
        return dict(update=self.updates, total_games=self.games, guidance=guidance,
                    learner_steps=len(rows), forced=sum(len(r.observation["candidates"]) == 1 for r in rows),
                    opponent_steps=external, legal_steps=len(rows)+external,
                    games_by_hard_count=composition_counts(lineups), **metrics, **rate(start, size))

    def save(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(path.name + ".tmp")
        torch.save(dict(format="dmc-v1", seed=self.seed, games=self.games, updates=self.updates,
                        model=self.model.state_dict(), teacher=self.teacher.state_dict(),
                        optimizer=self.optimizer.state_dict(), cpu=torch.get_rng_state(),
                        cuda=torch.cuda.get_rng_state() if self.device == "cuda" else None), temp)
        temp.replace(path)

    @classmethod
    def load(cls, path, device):
        data = torch.load(path, map_location="cpu", weights_only=True)
        if data.get("format") != "dmc-v1":
            raise ValueError("Expected a DMC checkpoint")
        teacher = StrategyPolicy()
        teacher.load_state_dict(data["teacher"])
        learner = cls(teacher, data["seed"], device)
        learner.model.load_state_dict(data["model"])
        learner.optimizer.load_state_dict(data["optimizer"])
        learner.games, learner.updates = data["games"], data["updates"]
        torch.set_rng_state(data["cpu"])
        if device == "cuda" and data["cuda"] is not None:
            torch.cuda.set_rng_state(data["cuda"])
        return learner


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("train", "eval"))
    parser.add_argument("--path", type=Path, required=True, help="DMC checkpoint")
    parser.add_argument("--warm", type=Path, help="v2 imitation checkpoint for a fresh run")
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cuda" if torch.cuda.is_available() else "cpu")
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--updates", type=int, default=1, help="additional batches")
    parser.add_argument("--deals", type=int, default=2)
    args = parser.parse_args()
    if not 1 <= args.batch <= 64 or min(args.deals, args.updates) < 1:
        parser.error("Expected positive counts and batch <= 64")
    if args.warm and (args.mode != "train" or args.path.exists()):
        parser.error("Use --warm only with a new training path")
    torch.set_num_threads(1)
    learner = DMC.from_warm(args.warm, args.device) if args.warm else DMC.load(args.path, args.device)
    log("start", device=args.device, seed=learner.seed, checkpoint=str(args.path), updates=learner.updates)
    args.final, args.levels = False, ["hard"]
    with Bridge("rank", 2) as env:
        if args.mode == "train":
            for _ in range(args.updates):
                metrics = learner.train_batch(env, args.batch)
                learner.save(args.path)
                log("dmc", **metrics)
        evaluate(env, learner, args, "validation")


if __name__ == "__main__":
    main()
