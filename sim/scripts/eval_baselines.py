"""Evalue les baselines (et optionnellement un PPO de test) sur des scenarios graines, monde synthetique.

    cd sim && .venv/bin/python scripts/eval_baselines.py [--n 60] [--ppo-steps 8000 --ppo-seeds 3]
"""
import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from firesim import baselines as B  # noqa: E402
from firesim.env import FireDispatchEnv  # noqa: E402


def rollout(env, policy, seed):
    obs, _ = env.reset(seed=seed)
    done, ret = False, 0.0
    while not done:
        obs, r, te, tr, info = env.step(policy(env, obs))
        ret += r
        done = te or tr
    return info["burned_ha"], ret, info["units"]


def evaluate(env, policy, seeds):
    out = np.array([rollout(env, policy, s) for s in seeds])
    return out[:, 0], out[:, 1], out[:, 2]


def report(name, burned, ret, units):
    print(f"{name:22s} ha brules {burned.mean():8.1f} +- {burned.std():7.1f} | "
          f"recompense {ret.mean():8.1f} | moyens {units.mean():4.1f}", flush=True)


def train_ppo(steps, seed):
    from sb3_contrib import MaskablePPO
    from sb3_contrib.common.wrappers import ActionMasker
    env = ActionMasker(FireDispatchEnv(), lambda e: e.unwrapped.action_masks())
    model = MaskablePPO("MlpPolicy", env, seed=seed, n_steps=512, batch_size=128, verbose=0,
                        policy_kwargs=dict(net_arch=[64, 64]))
    model.learn(steps)
    return model


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=60)
    ap.add_argument("--ppo-steps", type=int, default=0)
    ap.add_argument("--ppo-seeds", type=int, default=3)
    a = ap.parse_args()
    seeds = range(1000, 1000 + a.n)
    env = FireDispatchEnv()
    print(f"{a.n} scenarios, monde synthetique, horizon {env.horizon:.0f} min")
    for name, pol in B.BASELINES.items():
        report(name, *evaluate(env, pol or B.make_random(0), seeds))
    if a.ppo_steps:
        for s in range(a.ppo_seeds):
            model = train_ppo(a.ppo_steps, s)

            def pol(e, obs, model=model):
                act, _ = model.predict(obs, action_masks=e.action_masks(), deterministic=True)
                return act
            report(f"PPO {a.ppo_steps} pas (graine {s})", *evaluate(env, pol, seeds))


if __name__ == "__main__":
    main()
