"""Small legal-candidate policy and a value head sharing the same public inputs."""
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.distributions import Categorical


class Policy(nn.Module):
    def __init__(self):
        super().__init__()
        self.state = nn.Sequential(nn.Linear(371, 64), nn.Tanh(), nn.Linear(64, 64), nn.Tanh())
        self.action = nn.Sequential(nn.Linear(63, 64), nn.Tanh())
        self.value = nn.Linear(64, 1)

    def forward(self, states, candidates, legal):
        context = self.state(states)
        scores = (self.action(candidates) * context.unsqueeze(1)).sum(-1)
        return scores.masked_fill(~legal, -torch.inf), self.value(context).squeeze(-1)


class StrategyPolicy(nn.Module):
    def __init__(self):
        super().__init__()
        self.state = nn.Sequential(nn.Linear(444, 512), nn.SiLU(), nn.Linear(512, 512), nn.SiLU())
        self.context = nn.Linear(512, 256)
        self.action = nn.Linear(89, 256, bias=False)
        self.score = nn.Sequential(nn.SiLU(), nn.Linear(256, 1))
        self.value = nn.Linear(512, 1)

    def forward(self, states, candidates, legal):
        state = self.state(states)
        # Equivalent to a joint linear layer on [state, action], without
        # repeating the large state projection for each legal candidate.
        joint = self.context(state).unsqueeze(1) + self.action(candidates)
        scores = self.score(joint).squeeze(-1)
        return scores.masked_fill(~legal, -torch.inf), self.value(state).squeeze(-1)


def batch(observations, device):
    width = max(len(o["candidates"]) for o in observations)
    states = np.asarray([o["state"] for o in observations], dtype=np.float32)
    if any(not o["candidates"] for o in observations):
        raise ValueError("No legal candidates")
    candidates = np.zeros((len(observations), width, len(observations[0]["candidates"][0])), dtype=np.float32)
    legal = np.zeros((len(observations), width), dtype=bool)
    for i, obs in enumerate(observations):
        n = len(obs["candidates"])
        candidates[i, :n] = obs["candidates"]
        legal[i, :n] = True
    return tuple(torch.from_numpy(a).to(device) for a in (states, candidates, legal))


@dataclass
class Decision:
    observation: dict
    action: int
    logp: float = 0.
    value: float = 0.
    payoff: float = 0.


class Learner:
    def __init__(self, device, seed, version=1):
        if version not in (1, 2):
            raise ValueError("Unknown training checkpoint version")
        self.version = version
        self.device = device
        self.seed = seed
        self.games = self.updates = 0
        torch.manual_seed(seed)
        self.model = (Policy() if version == 1 else StrategyPolicy()).to(device)
        self.optimizer = torch.optim.Adam(self.model.parameters(), lr=0.0005)

    @torch.no_grad()
    def choose(self, observations, greedy=False):
        scores, values = self.model(*batch(observations, self.device))
        if greedy:
            return scores.argmax(-1).tolist()
        policy = Categorical(logits=scores)
        actions = policy.sample()
        return [Decision(*row) for row in zip(observations, actions.tolist(),
                                               policy.log_prob(actions).tolist(), values.tolist())]

    def update(self, rows, *, imitate=False, epochs=3):
        # Complete games, gamma = lambda = 1. Every decision gets the terminal
        # return for its own seat. Freeze behavior probabilities across epochs.
        old_logp = torch.tensor([r.logp for r in rows], device=self.device)
        targets = torch.tensor([r.payoff for r in rows], device=self.device, dtype=torch.float32)
        advantages = targets - torch.tensor([r.value for r in rows], device=self.device)
        advantages = (advantages - advantages.mean()) / (advantages.std(unbiased=False) + 1e-8)
        totals = torch.zeros(3, device=self.device)
        for _ in range(epochs):
            for indices in torch.randperm(len(rows)).split(128):
                subset = [rows[i] for i in indices.tolist()]
                inputs = batch([r.observation for r in subset], self.device)
                logits, values = self.model(*inputs)
                actions = torch.tensor([r.action for r in subset], device=self.device)
                dist = Categorical(logits=logits)
                logp = dist.log_prob(actions)
                entropy = dist.entropy().mean()
                if imitate:
                    actor = -logp.mean()
                    critic = values.new_zeros(())
                    loss = actor
                else:
                    idx = indices.to(self.device)
                    ratio = (logp - old_logp[idx]).exp()
                    adv = advantages[idx]
                    actor = -torch.minimum(ratio * adv, ratio.clamp(.8, 1.2) * adv).mean()
                    critic = (values - targets[idx]).square().mean()
                    loss = actor + .5 * critic - .01 * entropy
                self.optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(self.model.parameters(), .5, error_if_nonfinite=True)
                self.optimizer.step()
                totals += torch.stack((actor, critic, entropy)).detach() * len(subset)
        metrics = totals / (epochs * len(rows))
        if not metrics.isfinite().all():
            raise ArithmeticError("Non-finite training metrics")
        return dict(zip(("actor_loss", "value_mse", "entropy"), metrics.tolist()))

    def save(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(path.name + ".tmp")
        torch.save(dict(version=self.version, model=self.model.state_dict(), optimizer=self.optimizer.state_dict(),
                        seed=self.seed, games=self.games, updates=self.updates, cpu=torch.get_rng_state(),
                        cuda=torch.cuda.get_rng_state() if self.device == "cuda" else None), temp)
        temp.replace(path)

    @classmethod
    def load(cls, path, device):
        data = torch.load(path, map_location="cpu", weights_only=True)
        learner = cls(device, data["seed"], data["version"])
        learner.model.load_state_dict(data["model"])
        learner.optimizer.load_state_dict(data["optimizer"])
        learner.games, learner.updates = data["games"], data["updates"]
        torch.set_rng_state(data["cpu"])
        if device == "cuda" and data["cuda"] is not None:
            torch.cuda.set_rng_state(data["cuda"])
        return learner
