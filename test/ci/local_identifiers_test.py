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

    def test_rejects_tags_in_prose_commands_and_tables(self):
        lines = [
            f"Run the image {IMAGE} locally.",
            f"Use `{IMAGE}` image.",
            f"docker run --rm {IMAGE}",
            f"docker pull {IMAGE}",
            f"docker push {IMAGE}",
            f"| runtime | {IMAGE} |",
            f"Images `docker.io/{IMAGE}` and `local/viewer:runtime`.",
            f"image {IMAGE}",
            SCRATCH,
        ]
        self.write("examples.md", "\n".join(lines))
        result = self.run_checker()
        self.assertEqual(result.returncode, 1)
        missing = [
            number for number in range(1, len(lines) + 1)
            if f"examples.md:{number}:" not in result.stderr
        ]
        self.assertEqual(missing, [])

    def test_rejects_home_login_and_container_identifiers(self):
        name = "jdoe"
        lines = [
            f"/home/{name}",
            f"/Users/{name}/workspace",
            f"USER={name}",
            f"id output uid=1000({name}) gid=1000({name})",
            f"--chown={name}:{name}",
            f'chown "{name}:{name}" /app',
            f"user : {name} (uid=1000)",
            f"${{USER_NAME}} = {name}",
            f"{name} 1234 0.0 0.1 4000 2000 ? S 12:00 0:00 gazebo",
            f"1234 {name} 20 0 1000 200 100 S 0.0 0.1 0:00.01 gazebo",
            f"docker run --name {name}-gazebo-runtime local/viewer:runtime",
            f"Container `{name}-gazebo-runtime`",
            f"Started `{name}-mujoco-runtime`",
        ]
        self.write("logs.txt", "\n".join(lines))
        result = self.run_checker()
        missing = [
            number for number in range(1, len(lines) + 1)
            if f"logs.txt:{number}:" not in result.stderr
        ]
        self.assertEqual(missing, [])

    def test_rejects_additional_local_identifier_forms(self):
        nested = "jdoe" + "/sub/viewer:runtime"
        digest = f'{"jdoe"}/viewer@sha256:{"a" * 64}'
        placeholder = "my" + "/viewer:runtime"
        cases = [
            (f"Use `{digest}`.", "Docker image namespace outside the allowlist"),
            (f"docker pull docker.io/{digest}", "Docker image namespace outside the allowlist"),
            (f"docker pull {nested}", "Docker image namespace outside the allowlist"),
            (f"FROM {nested}", "Docker image namespace outside the allowlist"),
            (f"image: {nested}", "Docker image namespace outside the allowlist"),
            (f"Use ~{'jdoe'}/work.", "home directory outside the allowlist"),
            ("/tmp/" + "Claude-1/work", "local scratch path"),
            ("/TMP/" + "claude-1/work", "local scratch path"),
            (f"Use `{placeholder}`.", "Docker image namespace outside the allowlist"),
        ]
        self.write("forms.txt", "\n".join(line for line, _ in cases))
        result = self.run_checker()
        self.assertEqual(
            result.stderr.splitlines(),
            [f"forms.txt:{number}: {reason}" for number, (_, reason) in enumerate(cases, 1)],
        )
        self.assertEqual(result.returncode, 1)

    def test_rejects_previously_missed_identifier_forms(self):
        nested = "jdoe" + "/sub/viewer:runtime"
        bare_nested = nested.split(":")[0]
        digest = f'{"JDOE"}/viewer@sha256:{"A" * 64}'
        cases = {
            "scratch.log": [
                "/tmp/" + "claude" + suffix + "/work"
                for suffix in ("_x", ".1000", "1000", ":")
            ],
            "commands.txt": [
                f"docker pull -q {nested}",
                f"docker run {nested}",
                f"podman pull {nested}",
                f"Use {nested}",
                f"docker pull -q {bare_nested}",
                f"docker run {bare_nested}",
                f"podman pull {bare_nested}",
                f"Use {digest}",
                f"Use docker.io/{digest}",
                "cd ~" + "jdoe",
            ],
        }
        for filename, lines in cases.items():
            self.write(filename, "\n".join(lines))

        result = self.run_checker()
        for filename, lines in cases.items():
            for number, line in enumerate(lines, 1):
                with self.subTest(line=line):
                    self.assertIn(f"{filename}:{number}:", result.stderr)
        self.assertEqual(result.returncode, 1)

    def test_preserves_historical_stub_reference(self):
        record = "doc/verification/reverify_r4_parity_claude.md"
        stub = "my" + "/viewer:local"
        other = "my" + "/viewer:runtime"
        self.write(record, f"Could not pull {stub}.\nUse `{other}`.\n")
        self.write("other.md", f"Use `{stub}`.\n")
        result = self.run_checker()
        self.assertEqual(
            result.stderr.splitlines(),
            [
                f"{record}:2: Docker image namespace outside the allowlist",
                "other.md:1: Docker image namespace outside the allowlist",
            ],
        )
        self.assertEqual(result.returncode, 1)

    def test_rejects_empty_checkout(self):
        result = self.run_checker()
        self.assertEqual(result.returncode, 1)
        self.assertIn("No tracked files", result.stderr)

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
            "docs/verification/example.md:12 script/local/run/justfile.run:6\n"
            "restart must be one of no/always/unless-stopped/on-failure/on-failure" ":N\n"
            "~/work ~alice/work ~bob/work ~user/work ~runner/work ~alice\n"
            "https://example.org/~jdoe/work\n"
            f"docker pull docker.io/library/viewer@sha256:{'a' * 64}\n",
        )

        result = self.run_checker()
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
