import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import torch

from policy import Learner, batch
from rounds import Bridge, collect, matchup, seeds


class TrainingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        torch.set_num_threads(1)

    def test_disjoint_reproducible_streams(self):
        streams = [seeds(33, i, 0, 16) for i in range(4)]
        self.assertEqual(len(set(sum(streams, []))), 64)
        self.assertEqual(streams[1][8:], seeds(33, 1, 8, 8))

    def test_mask_and_no_cross_actor_context(self):
        for version in (1, 2):
            with self.subTest(version=version):
                self.check_mask(version)

    def check_mask(self, version):
        learner = Learner("cpu", 17, version)
        with Bridge(version=version) as env:
            obs = env.request(seeds=[1, 2])
        obs[0]["candidates"] = obs[0]["candidates"][:1]
        obs[1]["candidates"] *= 2
        logits, values = learner.model(*batch(obs, "cpu"))
        self.assertTrue((logits.softmax(-1)[0, 1:] == 0).all())
        self.assertEqual(learner.choose(obs)[0].action, 0)
        single, value = learner.model(*batch(obs[:1], "cpu"))
        torch.testing.assert_close(single[0], logits[0, :1])
        torch.testing.assert_close(values[:1], value)

    def test_frozen_seat_excluded_from_ppo(self):
        learner = Learner("cpu", 17)
        learner.games = 5
        with Bridge() as env:
            rows, _, opponent_steps = collect(env, learner, [29], opponents=["easy", "normal"])
        self.assertGreater(opponent_steps, 0)
        self.assertEqual({r.observation["seat"] for r in rows}, {0, 2, 3})

    def test_rank_returns_and_evaluation_follow_winner(self):
        class EasyPlayer:
            def choose(self, observations, greedy):
                return ["easy"] * len(observations)

        with Bridge("rank") as env:
            rows, _, _ = collect(env, Learner("cpu", 17), [9])
            payoffs = [next(r.payoff for r in rows if r.observation["seat"] == i) for i in range(4)]
            self.assertEqual(max(payoffs), 5)
            self.assertEqual(sum(payoffs), 5)
            ranked = matchup(env, EasyPlayer(), [9, 10], "easy")
        with Bridge() as env:
            standard = matchup(env, EasyPlayer(), [9, 10], "easy")
        # Identical Easy agents play the same deal four times, one win per rotation set.
        self.assertEqual(ranked[0], [1, 1])
        self.assertEqual(standard[0], ranked[0])
        self.assertEqual(standard[4], ranked[4])
        for result in ranked[4]:
            self.assertEqual(result["remaining"].index(0), result["winner"])

    def test_complete_returns_updates_and_resume(self):
        for version in (1, 2):
            with self.subTest(version=version):
                self.check_resume(version)

    def check_resume(self, version):
        learner = Learner("cpu", 17, version)
        with Bridge(version=version) as env, TemporaryDirectory() as tmp:
            def weights(model):
                return torch.nn.utils.parameters_to_vector(model.parameters()).detach().clone()

            before = weights(learner.model)
            demos, hard, _ = collect(env, learner, [8], imitate=True)
            self.assertGreater(hard, 0)
            self.assertLess(hard, len(demos))
            learner.update(demos, imitate=True)
            warm = weights(learner.model)
            self.assertFalse(torch.equal(before, warm))

            rows, _, _ = collect(env, learner, [9])
            payoffs = [{r.payoff for r in rows if r.observation["seat"] == i} for i in range(4)]
            self.assertCountEqual(payoffs, [{3}, {-1}, {-1}, {-1}])
            old_value = weights(learner.model.value)
            old_actor = weights(learner.model.action)
            metrics = learner.update(rows)
            self.assertTrue(all(math.isfinite(x) for x in metrics.values()))
            self.assertFalse(torch.equal(old_actor, weights(learner.model.action)))
            self.assertFalse(torch.equal(old_value, weights(learner.model.value)))
            learner.games = learner.updates = 1
            path = Path(tmp) / "test.pt"
            learner.save(path)

            def advance(run):
                games = seeds(run.seed, 1, run.games, 2)
                data, _, _ = collect(env, run, games)
                run.update(data)
                return [r.action for r in data], weights(run.model)

            actions, expected = advance(learner)
            resumed = Learner.load(path, "cpu")
            self.assertEqual(resumed.version, version)
            self.assertEqual((resumed.seed, resumed.games, resumed.updates), (17, 1, 1))
            actual, trained = advance(resumed)
            self.assertEqual(actions, actual)
            self.assertTrue(torch.equal(expected, trained))


if __name__ == "__main__":
    unittest.main()
