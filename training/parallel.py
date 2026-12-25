"""Concurrent independent Node tables, one batched inference owner."""
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from contextlib import ExitStack
from dataclasses import dataclass

from rounds import Bridge


@dataclass
class Results:
    rows: list
    outcomes: list
    learner_steps: int = 0
    external_steps: int = 0
    calls: int = 0


class Tables:
    def __init__(self, workers, slots, reward):
        if not 1 <= slots <= 64 or workers < 1:
            raise ValueError("Invalid worker or table count")
        self.workers, self.slots, self.reward = workers, slots, reward
        self.stack = ExitStack()

    def __enter__(self):
        with ExitStack() as stack:
            self.nodes = [stack.enter_context(Bridge(self.reward, 2)) for _ in range(self.workers)]
            self.pool = stack.enter_context(ThreadPoolExecutor(max_workers=self.workers))
            self.stack = stack.pop_all()
        return self

    def __exit__(self, *args):
        self.stack.close()

    def play(self, agent, deals, lineups, *, greedy=False):
        if not deals or len(deals) != len(lineups):
            raise ValueError("Expected a lineup per deal")
        outcomes = [None] * len(deals)
        histories = [[] for _ in deals]
        results = Results([], outcomes)
        pending = {}
        starts = iter(range(0, len(deals), self.slots))

        def send(node, start, **msg):
            pending[self.pool.submit(node.request, **msg)] = (node, start)

        def launch(node):
            start = next(starts, None)
            if start is not None:
                end = start + self.slots
                send(node, start, seeds=deals[start:end], lineups=lineups[start:end])

        for node in self.nodes:
            launch(node)
        while pending:
            # Do not wait for slower Hard searches in unrelated tables.
            done, _ = wait(pending, return_when=FIRST_COMPLETED)
            requests, active = [], []
            for future in done:
                node, start = pending.pop(future)
                replies = future.result()
                choices = [None] * len(replies)
                for j, reply in enumerate(replies):
                    if reply is None:
                        continue
                    i = start + j
                    results.external_steps += reply["external"]
                    obs = reply["next"]
                    if obs is None:
                        outcomes[i] = dict(reply["outcome"], rewards=reply["rewards"])
                        for row in histories[i]:
                            row.payoff = float(reply["rewards"][row.observation["seat"]])
                    else:
                        if lineups[i][obs["seat"]] is not None:
                            raise RuntimeError("Unexpected external observation")
                        active.append((i, obs, choices, j))
                if any(r and r["next"] is not None for r in replies):
                    requests.append((node, start, choices))
                else:
                    launch(node)
            if active:
                results.calls += 1
                results.learner_steps += len(active)
                decisions = agent.choose([item[1] for item in active], greedy=greedy)
                for (i, _, choices, j), decision in zip(active, decisions, strict=True):
                    choices[j] = decision if greedy else decision.action
                    if not greedy:
                        histories[i].append(decision)
                for node, start, choices in requests:
                    send(node, start, choices=choices)
        if any(o is None for o in outcomes):
            raise RuntimeError("Incomplete rollout")
        results.rows = [row for game in histories for row in game]
        return results
