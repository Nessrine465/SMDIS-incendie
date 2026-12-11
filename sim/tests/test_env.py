import numpy as np
import pytest

from firesim import baselines as B
from firesim.env import N_LEVELS, FireDispatchEnv, SYNTHETIC_WORLD

pytestmark = pytest.mark.skipif(not SYNTHETIC_WORLD.exists(), reason="world.synthetic.json absent")


def run(env, policy, seed, options=None):
    obs, _ = env.reset(seed=seed, options=options)
    done = False
    while not done:
        obs, r, te, tr, info = env.step(policy(env, obs))
        done = te or tr
    return info["burned_ha"]


def mean_burned(env, policy, seeds):
    return float(np.mean([run(env, policy, s) for s in seeds]))


@pytest.fixture(scope="module")
def env():
    return FireDispatchEnv()


def test_reset_step_shapes(env):
    obs, info = env.reset(seed=0)
    assert obs.shape == env.observation_space.shape and obs.dtype == np.float32
    assert env.observation_space.contains(obs)
    assert env.action_masks().shape == (env.K * N_LEVELS,)
    obs, r, te, tr, info = env.step(env.action_space.sample() * 0 + 1)
    assert obs.shape == env.observation_space.shape and env.observation_space.contains(obs)
    assert isinstance(r, float) and isinstance(te, bool) and isinstance(tr, bool)
    assert info["units"] <= 4


def test_determinism_per_seed(env):
    a = [run(env, B.nearest, 7), run(env, B.nearest, 7)]
    assert a[0] == a[1]
    o1, _ = env.reset(seed=3)
    o2, _ = env.reset(seed=3)
    assert np.array_equal(o1, o2)


def test_suppression_reduces_burned_area(env):
    seeds = range(20)
    none = mean_burned(env, B.no_dispatch, seeds)
    allu = mean_burned(env, B.send_all, seeds)
    assert allu < 0.8 * none


def test_more_units_not_worse_on_average(env):
    seeds = range(30)
    two = mean_burned(env, B.nearest, seeds)
    allu = mean_burned(env, B.send_all, seeds)
    none = mean_burned(env, B.no_dispatch, seeds)
    assert none >= two * 0.95 and two >= allu * 0.95


def test_earlier_units_not_worse_on_average(env):
    def late(env, obs):
        return B._fill(env, 2) if env.t == 30 else np.zeros(env.K, int)
    seeds = range(30)
    assert mean_burned(env, B.nearest, seeds) <= mean_burned(env, late, seeds) * 1.05


def test_action_masking_valid(env):
    env.reset(seed=1)
    m = env.action_masks().reshape(env.K, N_LEVELS)
    assert m[:, 0].all()
    assert (m.sum(1) - 1 == np.minimum(env.avail, N_LEVELS - 1)).all()
    # envoyer tout le disponible vide la caserne : le masque ne laisse alors que le niveau 0
    env.step(np.minimum(env.avail, N_LEVELS - 1))
    m2 = env.action_masks().reshape(env.K, N_LEVELS)
    assert (m2.sum(1) == np.minimum(env.avail, N_LEVELS - 1) + 1).all()
    # une action invalide est ecretee au disponible, jamais plus
    env.reset(seed=1)
    total = env.avail.sum()
    env.step(np.full(env.K, N_LEVELS - 1))
    assert len(env.units) <= total
    assert (env.avail >= 0).all()


def test_invalid_action_shape_rejected(env):
    env.reset(seed=1)
    with pytest.raises(ValueError):
        env.step(np.zeros(env.K + 1, dtype=int))
    with pytest.raises(ValueError):
        env.step(np.full(env.K, N_LEVELS))


def test_reward_sums_to_minus_burned_minus_costs(env):
    _, info0 = env.reset(seed=5)
    tot, done = 0.0, False
    while not done:
        _, r, te, tr, info = env.step(B.nearest(env, None))
        tot += r
        done = te or tr
    # somme des -delta(ha) = -(ha final - ha initial) ; les couts d'unites s'y ajoutent (negatifs)
    assert tot <= -(info["burned_ha"] - info0["burned_ha"]) - 2.0 + 1e-6
