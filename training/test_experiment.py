import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import torch

import experiment
from experiment import lineups, restore
from parallel import Tables
from policy import Learner
from rounds import seeds


class ExperimentTests(unittest.TestCase):
    def test_exact_balanced_schedule(self):
        rows = lineups(142512, 0, 100_000)
        self.assertEqual(len(rows), 100_000)
        for level in (None, "hard", "normal"):
            expected = 50_000 if level is None else 25_000
            self.assertEqual([seat.count(level) for seat in zip(*rows)], [expected] * 4)
        self.assertEqual(rows[17:217], lineups(142512, 17, 200))
        self.assertEqual(len(set(map(tuple, rows[:12]))), 12)
        self.assertTrue(all(s.count(None) == 2 and s.count("hard") == s.count("normal") == 1 for s in rows))

    def test_both_learners_receive_individual_returns(self):
        torch.set_num_threads(1)
        learner = Learner("cpu", 15, 2)
        with Tables(2, 2, "cards") as tables:
            for i in range(4):
                lineup = lineups(15, i, 1)[0]
                result = tables.play(learner, seeds(15, 1, i, 1), [lineup])
                end, = result.outcomes
                self.assertEqual(sum(end["rewards"]), 0)
                self.assertEqual({r.observation["seat"] for r in result.rows},
                                 {j for j in range(4) if lineup[j] is None})
                for row in result.rows:
                    seat = row.observation["seat"]
                    count = end["remaining"][seat]
                    self.assertEqual(row.payoff, -count if count else sum(end["remaining"]))
                    self.assertEqual(set(row.observation), {"seat", "state", "candidates"})

    def test_stop_resume_tail_and_checkpoint_integrity(self):
        torch.set_num_threads(1)
        with TemporaryDirectory() as tmp, patch.object(experiment, "MILESTONES", (2, 5)):
            folder = Path(tmp) / "trial"
            warm = Path(tmp) / "warm.pt"
            Learner("cpu", 15, 2).save(warm)
            args = folder, warm, 2, 2, 2, "cpu"
            original = experiment.fit

            def stop_after_one(*values):
                metrics = original(*values)
                (folder / "STOP").touch()
                return metrics

            with patch.object(experiment, "validate", return_value=dict(means=[], seconds=0)):
                with patch.object(experiment, "fit", side_effect=stop_after_one):
                    experiment.run(*args, resume=False)
                self.assertEqual(restore(folder, "ppo", "cpu").games, 2)
                self.assertFalse((folder / "dmc.json").exists())
                (folder / "STOP").unlink()
                experiment.run(*args, resume=True)
            for name in ("ppo", "dmc"):
                learner = restore(folder, name, "cpu")
                self.assertEqual((learner.games, learner.updates), (5, 3))
                file = json.loads((folder / f"{name}.json").read_text())["file"]
                (folder / file).write_bytes(b"damaged fixture")
                with self.assertRaises(ValueError):
                    restore(folder, name, "cpu")
