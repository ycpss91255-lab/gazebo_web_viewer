import os
import re
import subprocess
import sys
from pathlib import Path


HOME_NAMES = {"alice", "bob", "runner", "user"}
LOGIN_NAMES = HOME_NAMES | {"root", "nobody"}
CONTAINER_PREFIXES = LOGIN_NAMES | {"gazebo", "mujoco"}
IMAGE_NAMESPACES = {
    "docker.io": {"library", "local", "osrf", "ros", "ycpss91255-lab", "jrottenberg"},
    "ghcr.io": {"ycpss91255-lab"},
    "mcr.microsoft.com": {"playwright"},
}
SCRATCH_PATH = re.compile(r"/tmp/" r"claude", re.IGNORECASE)
NAME = r"[a-zA-Z_][\w.-]*"
HOME_PATH = re.compile(rf"/(?:home|Users)/({NAME})")
TILDE_HOME = re.compile(rf"(?<![\w/])~({NAME})(?=[/\s`'\x22),;\]}}]|$)")
LOGIN_PREFIXES = (
    r"\b(?:USER|USER_NAME|USER_GROUP)\s*=\s*",
    r"\$\{(?:USER_NAME|USER_GROUP)\}\s*=\s*",
    r"\buser\s*:\s*",
    r"\b(?:uid|gid)=\d+\(",
    r"(?:--chown=|\bchown\s+(?=[\x22\x27]?[\w.-]+:))",
)
LOGIN = re.compile(
    rf"(?:{'|'.join(LOGIN_PREFIXES)})['\x22]?(?P<user>{NAME})(?::(?P<group>{NAME}))?"
)
PROCESS_USER = re.compile(
    rf"^\s*(?:({NAME})\s+\d+\s+(?:\d+\.\d+\s+\d+\.\d+|\d+\s+\d+)"
    rf"|\d+\s+({NAME})\s+\d+\s+-?\d+)\s"
)
CONTAINER = re.compile(
    r"(?i)(?:(?:--name[= ]|\bcontainer\s+)[`'\x22]?|`)"
    r"([\w.-]+?)[-_](?:gazebo|mujoco)[-_][\w.-]+"
)
BUILD_COMMAND = re.compile(r"\bdocker\s+(?:(?:buildx|image)\s+)?build\b")
DOCKER_TAG = re.compile(r"\bdocker\s+(?:image\s+)?tag\s+(\S+(?:\s+\S+)?)")
IMAGE_CONTEXT = re.compile(
    r"\b(?:naming|unpacking) to\s+|\bload metadata for\s+"
    r"|^\s*(?:#\d+\s+\[[^\]]+\]\s+)?(?i:FROM)\s+(?:--platform=\S+\s+)?"
    r"|\b(?:docker|podman)\s+(?:(?:image\s+)?(?:pull|push)|run)\s+(?:-\S*\s+)*"
    r"|^\s*Image\s+|\bimage / tag\s*:\s*"
    r"|^\s*image:\s*|\b(?:[A-Z0-9_]*_)?IMAGE=\s*"
)
BUILD_TAG = re.compile(r"(?<!\S)(?:-t|--tag)(?:\s+|=)")
INLINE_TAGS = re.compile(r"^\s*tags:\s*")
TAGS_BLOCK = re.compile(r"^(\s*)tags:\s*(?:[|>][-+]?\s*)?$")
COMPONENT = r"[a-z0-9]+(?:[._-]+[a-z0-9]+)*"
IMAGE_PATH = rf"(?<![\w./$:@-])(?P<path>(?:{COMPONENT}(?::[0-9]+)?/)+{COMPONENT})"
IMAGE_REFERENCE = re.compile(IMAGE_PATH + r"(?=[:@\s,`'\x22\])}]|$)")
TAGGED_IMAGE = re.compile(
    IMAGE_PATH + r":[\w][\w.-]{0,127}(?![\w./:-])",
    re.ASCII,
)
IMAGE_DIGEST = re.compile(
    IMAGE_PATH + r"(?::[\w][\w.-]{0,127})?@sha256:[a-fA-F0-9]{64}(?![\w/-])",
    re.ASCII | re.IGNORECASE,
)
SOURCE_LOCATION = re.compile(r"\.(?:[cm]?js|json|md|py|run|sh|ts|ya?ml)(?:\.example)?:\d+(?:-\d+)?\.?$")

RESTART_POLICY_CHOICES = "no/always/unless-stopped/on-failure/on-failure" ":N"
HISTORICAL_RECORD = Path("doc/verification/reverify_r4_parity_claude.md")
HISTORICAL_STUB = re.compile(r"(?<![\w./$:@-])my/viewer" r":local(?![\w/:@-]|\.[\w.-])")


def prose_image_paths(line):
    yield from (match["path"] for match in IMAGE_DIGEST.finditer(line))
    for match in TAGGED_IMAGE.finditer(line):
        if match[0] == RESTART_POLICY_CHOICES or SOURCE_LOCATION.search(match[0]):
            continue
        yield match["path"]


def image_namespace_allowed(path):
    first, *parts = path.split("/")
    if "." in first or ":" in first or first == "localhost":
        registry, namespace = first, parts[0]
        if len(parts) == 1 and registry == "docker.io":
            namespace = "library"
    else:
        registry, namespace = "docker.io", first
    return namespace in IMAGE_NAMESPACES.get(registry, ())


def violations(content, historical_record=False):
    continuing_build = False
    tags_indent = None
    for number, line in enumerate(content.splitlines(), 1):
        if SCRATCH_PATH.search(line):
            yield number, "local scratch path"
        homes = HOME_PATH.findall(line) + TILDE_HOME.findall(line)
        if any(name not in HOME_NAMES for name in homes):
            yield number, "home directory outside the allowlist"

        accounts = [name for match in LOGIN.finditer(line) for name in match.groups()]
        process = PROCESS_USER.match(line)
        if process:
            accounts.extend(process.groups())
        if any(name and name not in LOGIN_NAMES for name in accounts):
            yield number, "login or group outside the allowlist"
        if any(name not in CONTAINER_PREFIXES for name in CONTAINER.findall(line)):
            yield number, "container name has a non-neutral prefix"

        if historical_record:
            line = HISTORICAL_STUB.sub("local/viewer:local", line)
        build = continuing_build or BUILD_COMMAND.search(line) is not None
        continuing_build = build and line.rstrip().endswith("\\")
        if tags_indent is not None and line.strip():
            if len(line) - len(line.lstrip()) <= tags_indent:
                tags_indent = None
        candidates = [match[1] for match in DOCKER_TAG.finditer(line)]
        contexts = list(IMAGE_CONTEXT.finditer(line))
        if build:
            contexts.extend(BUILD_TAG.finditer(line))
        for context in contexts:
            candidates.extend(line[context.end():].split(maxsplit=1)[:1])
        inline_tags = INLINE_TAGS.match(line)
        if inline_tags:
            candidates.append(line[inline_tags.end():])
        if tags_indent is not None:
            candidates.append(line)
        paths = list(prose_image_paths(line))
        paths.extend(ref["path"] for candidate in candidates for ref in IMAGE_REFERENCE.finditer(candidate))
        if any(not image_namespace_allowed(path) for path in paths):
            yield number, "Docker image namespace outside the allowlist"
        block = TAGS_BLOCK.match(line)
        if block:
            tags_indent = len(block[1])


def main():
    root = subprocess.check_output(["git", "rev-parse", "--show-toplevel"])
    os.chdir(os.fsdecode(root.rstrip(b"\n")))
    tracked = subprocess.check_output(
        ["git", "ls-files", "-z", "--", ".", ":(top,exclude).base"]
    )
    if not tracked:
        print("No tracked files to check for local identifiers.", file=sys.stderr)
        return 1
    failed = False
    for entry in filter(None, tracked.split(b"\0")):
        path = Path(os.fsdecode(entry))
        if path.is_symlink() or path.is_dir():
            continue
        content = path.read_bytes()
        if b"\0" in content:
            continue
        for number, reason in violations(
            content.decode("utf-8", errors="replace"), path == HISTORICAL_RECORD
        ):
            print(f"{path}:{number}: {reason}", file=sys.stderr)
            failed = True
    if not failed:
        print("Tracked files passed the local identifier check.")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
