"""Run one shard of FAC's server tests, with the shards balanced by measured time.

Frappe's run-parallel-tests balances by the number of `def test_` per file. The
chart-of-accounts import tests run 15-20 s each, so a count-based split puts them all
on one shard, which then takes as long as the rest together. This runs Frappe's own
runner on a file list balanced with test_weights.json: the seconds a file's slow tests
took on version-15, measured from a CI log, on top of an even cost per test.

Usage, from the bench's sites directory:
    ../env/bin/python run_test_shard.py <site> <app> <shard> <total>
"""

import json
import os
import sys

from frappe.parallel_test_runner import ParallelTestRunner, get_all_tests

SECONDS_PER_TEST = 0.4
SLOW_SECONDS = json.load(open(os.path.join(os.path.dirname(__file__), "test_weights.json")))


def cost(test):
    with open(os.path.join(*test)) as f:
        count = f.read().count("def test_")
    return count * SECONDS_PER_TEST + SLOW_SECONDS.get(test[-1], 0)


def plan(app, total):
    """Each file, heaviest first, goes to the shard with the least work so far."""
    tests = get_all_tests(app)
    shards = [[] for _ in range(total)]
    load = [0.0] * total
    for test in sorted(tests, key=lambda t: (-cost(t), t[-1])):
        lightest = load.index(min(load))
        shards[lightest].append(test)
        load[lightest] += cost(test)

    assigned = sorted("/".join(t) for shard in shards for t in shard)
    if assigned != sorted("/".join(t) for t in tests):
        sys.exit("shard plan lost or repeated a test file")

    # Within a shard, keep Frappe's walk order, as a single run would have it.
    order = {"/".join(t): i for i, t in enumerate(tests)}
    return [sorted(shard, key=lambda t: order["/".join(t)]) for shard in shards], load


class TimedShardRunner(ParallelTestRunner):
    def get_test_file_list(self):
        shards, load = plan(self.app, self.total_builds)
        for i, seconds in enumerate(load, 1):
            print(f"shard {i}/{self.total_builds}: {len(shards[i - 1])} files, ~{seconds / 60:.0f} min")
        return shards[self.build_number - 1]


if __name__ == "__main__":
    site, app, shard, total = sys.argv[1:5]
    runner = TimedShardRunner(app, site=site, build_number=int(shard), total_builds=int(total))
    # version-15 runs from its constructor; version-16 waits for setup_and_run().
    if hasattr(runner, "setup_and_run"):
        runner.setup_and_run()
