import subprocess
import tempfile
import unittest
from pathlib import Path


CHECKER = Path(__file__).resolve().parents[2] / "script/ci/check_local_identifiers.py"
SCRATCH = "/tmp/" + "claude-jdoe/session"
HOME = "/home/" + "jdoe/work"
IMAGE = "jdoe" + "/viewer:runtime"


class LocalIdentifiersTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.git("init", "--quiet")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.root, check=True)

    def write(self, filename, body, tracked=True):
        path = self.root / filename
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body, encoding="utf-8")
        if tracked:
            self.git("add", "--", filename)

    def run_checker(self):
        return subprocess.run(
            ["python3", str(CHECKER)], cwd=self.root, capture_output=True, text=True
        )

    def test_rejects_tracked_private_identifiers(self):
        cases = {
            "notes.md": f"`{SCRATCH}`\n",
            "paths.json": f'{{"workdir":"{HOME}"}}\n',
            "results.csv": f"1,{HOME}/scene\n",
            "build.sh": f'docker buildx build \\\n  --tag="docker.io/{IMAGE}" .\n',
            "tag.txt": f"docker image tag {IMAGE} local/viewer:runtime\n",
            "runtime.log": f"#30 naming to docker.io/{IMAGE} done\n",
            "push.yaml": f"    tags: |\n      docker.io/{IMAGE}\n",
            "Dockerfile": f"FROM ghcr.io/{IMAGE}\n",
        }
        for filename, body in cases.items():
            self.write(filename, body)

        result = self.run_checker()
        self.assertEqual(result.returncode, 1, "checker must reject tracked private identifiers")
        for filename, body in cases.items():
            with self.subTest(filename=filename):
                self.assertIn(f"{filename}:{len(body.splitlines())}:", result.stderr)
        self.assertNotIn("jdoe", result.stderr)

    def test_allows_neutral_references_and_ignores_untracked_and_vendor_files(self):
        self.write(".base/fixture.log", f"{SCRATCH} {HOME}\n")
        self.write("untracked.log", f"{SCRATCH} {HOME}\n", tracked=False)
        self.write(
            "allowed.txt",
            "/tmp/scratch/session /home/user/work /home/alice/work /home/bob/work\n"
            "/home/runner/work /home/${USER_NAME}/work\n"
            "docker tag osrf/ros:jazzy local/viewer:runtime\n"
            "#30 naming to docker.io/library/viewer:runtime done\n"
            "FROM mcr.microsoft.com/playwright:v1.52.0-noble\n"
            "docker build -t ghcr.io/ycpss91255-lab/viewer:runtime ./subdir\n"
            "docs/example.md:12\n",
        )

        result = self.run_checker()
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
