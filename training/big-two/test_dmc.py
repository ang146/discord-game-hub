from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import torch

from dmc import DMC
from policy import Decision, Learner, batch
from rounds import Bridge, collect, mixed_lineups


class MonteCarloTests(unittest.TestCase):
    def setUp(self):
        torch.set_num_threads(1)
        self.source = Learner("cpu", 142512, version=2)
        self.learner = DMC(self.source.model, self.source.seed, "cpu")

    def test_q_is_independent_of_actor_and_masks_padding(self):
        with Bridge("rank", 2) as env:
            obs = env.request(seeds=[22, 33])
        obs[0]["candidates"] = obs[0]["candidates"][:1]
        obs[1]["candidates"] *= 2
        inputs = batch(obs, "cpu")
        before = self.learner.model(*inputs).detach()
        self.assertTrue(before[0, 1:].isneginf().all())
        with torch.no_grad():
            for p in self.source.model.parameters():
                p.zero_()
        torch.testing.assert_close(before, self.learner.model(*inputs))
        self.assertEqual(self.learner.choose(obs, greedy=True), before.argmax(-1).tolist())
        for _ in range(10):
            self.assertEqual(self.learner.choose(obs)[0].action, 0)

    def test_regression_only_on_observed_action_and_actual_payoff(self):
        with Bridge("rank", 2) as env:
            obs, = env.request(seeds=[1])
        # An unchosen alternative must have no effect on the regression.
        obs["candidates"] = [obs["candidates"][0], [float("nan")] * 89]
        row = Decision(obs, 0, logp=float("nan"), value=float("nan"), payoff=5)
        inputs = batch([obs], "cpu")
        before = self.learner.model(*inputs)[0, 0].item()
        metrics = self.learner.update([row])
        after = self.learner.model(*inputs)[0, 0].item()
        self.assertEqual(metrics["mean_target"], 5)
        self.assertGreater(metrics["q_mse"], 0)
        self.assertLess(abs(after - 5), abs(before - 5))

    def test_complete_mixed_deals_assign_each_seats_terminal_rank(self):
        with Bridge("rank", 2) as env:
            request = env.request
            rewards = {}

            def observe(**message):
                result = request(**message)
                if "choices" in message:
                    for i, turn in enumerate(result):
                        if turn and turn["next"] is None:
                            rewards[i] = turn["rewards"][i]
                return result

            env.request = observe
            rows, _, external = collect(env, self.learner, [11, 12, 13, 14],
                                        lineups=mixed_lineups(self.learner.seed, 0, 4))
        self.assertGreater(external, 0)
        self.assertEqual({r.observation["seat"] for r in rows}, set(range(4)))
        for row in rows:
            self.assertEqual(row.payoff, rewards[row.observation["seat"]])
            self.assertEqual(set(row.observation), {"seat", "state", "candidates"})

    def test_checkpoint_separation_and_repeatable_resume(self):
        with TemporaryDirectory() as tmp, Bridge("rank", 2) as env:
            warm = Path(tmp) / "warm.pt"
            path = Path(tmp) / "dmc.pt"
            self.source.save(warm)
            with self.assertRaises(ValueError):
                DMC.load(warm, "cpu")
            learner = DMC.from_warm(warm, "cpu")
            learner.train_batch(env, 2)
            learner.save(path)
            expected = learner.train_batch(env, 2)
            restored = DMC.load(path, "cpu")
            actual = restored.train_batch(env, 2)
            for key in ("learner_steps", "q_mse", "mean_target", "total_games", "update"):
                self.assertEqual(actual[key], expected[key])
            for a, b in zip(learner.model.parameters(), restored.model.parameters()):
                self.assertTrue(torch.equal(a, b))
            restored.games = 1024
            self.assertEqual(restored.guidance, 0)
            self.assertEqual(Learner.load(warm, "cpu").updates, 0)


if __name__ == "__main__":
    unittest.main()
