import unittest

import torch

from parallel import Tables
from policy import Learner, batch
from rounds import Bridge


class ParallelTests(unittest.TestCase):
    def test_sequential_parity(self):
        torch.set_num_threads(1)
        model = Learner("cpu", 71, version=2)
        deals = [7621, 9902, 8773, 5356, 2134]
        lineups = [[None, "normal", "hard", None], ["hard", None, None, "normal"],
                   ["normal", "normal", "normal", None], [None, "hard", "normal", "normal"],
                   ["normal", None, "normal", "normal"]]
        # Record each legal observation and action through the single-step bridge.
        traces = []
        expected = []
        with Bridge("rank", 2) as env:
            for seed, lineup in zip(deals, lineups):
                obs, = env.request(seeds=[seed])
                trace = []
                while obs:
                    action = lineup[obs["seat"]]
                    if action is None:
                        action = model.choose([obs], greedy=True)[0]
                        trace.append((obs, action))
                    turn, = env.request(choices=[action])
                    obs = turn["next"]
                traces.append(trace)
                expected.append(dict(turn["outcome"], rewards=turn["rewards"]))
        class Replay:
            def choose(self, observations, greedy):
                return [actions.pop(key(obs)) for obs in observations]

        def key(obs):
            return obs["seat"], tuple(obs["state"]), tuple(map(tuple, obs["candidates"]))

        actions = {key(obs): action for trace in traces for obs, action in trace}
        with Tables(2, 2, "rank") as tables:
            result = tables.play(Replay(), deals, lineups, greedy=True)
        self.assertFalse(actions)
        self.assertEqual(result.outcomes, expected)
        self.assertEqual(result.learner_steps, sum(map(len, traces)))

    def test_batch_matches_original_tensor_conversion(self):
        with Bridge("winner", 2) as env:
            observations = env.request(seeds=[12, 34, 56, 78])
        states, candidates, mask = batch(observations, "cpu")
        for i, obs in enumerate(observations):
            self.assertTrue(torch.equal(states[i], torch.tensor(obs["state"])))
            self.assertTrue(torch.equal(candidates[i, mask[i]], torch.tensor(obs["candidates"])))
            self.assertEqual(candidates[i, ~mask[i]].count_nonzero().item(), 0)
