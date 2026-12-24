"""Batched local environments. Only the actor's current observation goes to choose()."""
import json
import os
from pathlib import Path
import subprocess
from time import perf_counter

from policy import Decision

ROOT = Path(__file__).resolve().parents[1]


class Bridge:
    def __init__(self, reward="winner", version=1):
        self.reward = reward
        self.version = version

    def __enter__(self):
        self.node = subprocess.Popen(
            ["node", "-r", "ts-node/register/transpile-only", "training/bridge.ts"],
            cwd=ROOT, env={**os.environ, "TS_NODE_PROJECT": "tsconfig.test.json"},
            text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        return self

    def request(self, **message):
        if "seeds" in message:
            message["reward"] = self.reward
            message["version"] = self.version
        print(json.dumps(message), file=self.node.stdin, flush=True)
        reply = self.node.stdout.readline()
        if not reply:
            raise RuntimeError("Node environment stopped before replying")
        return json.loads(reply)

    def __exit__(self, *_):
        self.node.stdin.close()
        try:
            self.node.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.node.kill()
            self.node.wait()
        finally:
            self.node.stdout.close()


def seeds(seed, stream, offset, count):
    # Low two bits separate demonstrations, self-play, validation and final testing.
    if offset < 0 or offset + count > 2**30:
        raise ValueError("Seed stream exhausted")
    return [((seed + i) * 4 + stream) % 2**32 for i in range(offset, offset + count)]


def collect(env, learner, deals, *, imitate=False, opponents=()):
    observations = env.request(seeds=deals)
    trajectories = [[[] for _ in range(4)] for _ in deals]
    rows, steps, hard, opportunities, opponent_steps = [], 0, 0, 0, 0
    while any(observations):
        active = [i for i, obs in enumerate(observations) if obs]
        choices = [None] * len(deals)
        if imitate:
            for i in active:
                # Limit expensive 96-world demonstrations to selected real choices.
                if len(observations[i]["candidates"]) > 1:
                    opportunities += 1
                    if opportunities % 12 == 1:
                        choices[i] = "hard"
                        hard += 1
                        continue
                choices[i] = "normal"
        else:
            # Optional fixed opponent in one rotating seat. Only on-policy
            # learner trajectories contribute likelihoods or value targets.
            controlled = []
            for i in active:
                game = learner.games + i
                if opponents and observations[i]["seat"] == game % 4:
                    choices[i] = opponents[(game // 4) % len(opponents)]
                    opponent_steps += 1
                else:
                    controlled.append(i)
            decisions = learner.choose([observations[i] for i in controlled]) if controlled else []
            for i, decision in zip(controlled, decisions):
                choices[i] = decision.action
                trajectories[i][observations[i]["seat"]].append(decision)
        results = env.request(choices=choices)
        steps += len(active)
        for i in active:
            result = results[i]
            if imitate:
                rows.append(Decision(observations[i], result["action"]))
            elif result["next"] is None:
                for history, reward in zip(trajectories[i], result["rewards"]):
                    for decision in history:
                        decision.payoff = float(reward)
                    rows.extend(history)
            observations[i] = result["next"]
    if len(rows) + opponent_steps != steps:
        raise RuntimeError("Incomplete trajectories")
    return rows, hard, opponent_steps


def matchup(env, learner, deals, level):
    # Four copies of each deal. Only the model seat changes.
    observations = env.request(seeds=[d for d in deals for _ in range(4)])
    wins = [0] * len(deals)
    outcomes = [None] * len(observations)
    latency = []
    steps = decisions = 0
    while any(observations):
        choices = [level if obs else None for obs in observations]
        actors = [i for i, obs in enumerate(observations) if obs and obs["seat"] == i % 4]
        if actors:
            start = perf_counter()
            actions = learner.choose([observations[i] for i in actors], greedy=True)
            latency.append(1000 * (perf_counter() - start))
            decisions += len(actions)
            for i, action in zip(actors, actions):
                choices[i] = action
        for i, result in enumerate(env.request(choices=choices)):
            if result:
                steps += 1
                observations[i] = result["next"]
                if result["next"] is None:
                    outcomes[i] = result["outcome"]
                    if outcomes[i]["winner"] == i % 4:
                        wins[i // 4] += 1
    return wins, steps, latency, decisions, outcomes
