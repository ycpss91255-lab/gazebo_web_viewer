import os
import re
import subprocess
import sys
from pathlib import Path


HOME_NAMES = {"alice", "bob", "runner", "user"}
IMAGE_NAMESPACES = {
    "docker.io": {"library", "local", "osrf", "ros", "ycpss91255-lab", "jrottenberg", "my"},
    "ghcr.io": {"ycpss91255-lab"},
    "mcr.microsoft.com": {"playwright"},
}
SCRATCH_PATH = re.compile(r"/tmp/" r"claude")
HOME_PATH = re.compile(r"/home/([\w.-]+)/")
BUILD_COMMAND = re.compile(r"\bdocker\s+(?:(?:buildx|image)\s+)?build\b")
DOCKER_TAG = re.compile(r"\bdocker\s+(?:image\s+)?tag\s+(\S+(?:\s+\S+)?)")
IMAGE_CONTEXT = re.compile(
    r"\b(?:naming|unpacking) to\s+|\bload metadata for\s+"
    r"|^\s*(?:#\d+\s+\[[^\]]+\]\s+)?(?i:FROM)\s+(?:--platform=\S+\s+)?"
    r"|^\s*Image\s+|\bimage / tag\s*:\s*"
    r"|^\s*image:\s*|\b(?:[A-Z0-9_]*_)?IMAGE=\s*"
)
BUILD_TAG = re.compile(r"(?<!\S)(?:-t|--tag)(?:\s+|=)")
INLINE_TAGS = re.compile(r"^\s*tags:\s*")
TAGS_BLOCK = re.compile(r"^(\s*)tags:\s*(?:[|>][-+]?\s*)?$")
COMPONENT = r"[a-z0-9]+(?:[._-]+[a-z0-9]+)*"
IMAGE_REFERENCE = re.compile(
    rf"(?<![\w./$:@-])(?P<path>(?:{COMPONENT}(?::[0-9]+)?/)+{COMPONENT})"
    r"(?=[:@\s,`'\x22\])}]|$)"
)


def image_namespace_allowed(path):
    first, *parts = path.split("/")
    if "." in first or ":" in first or first == "localhost":
        registry, namespace = first, parts[0]
        if len(parts) == 1 and registry == "docker.io":
            namespace = "library"
    else:
        registry, namespace = "docker.io", first
    return namespace in IMAGE_NAMESPACES.get(registry, ())


def violations(content):
    continuing_build = False
    tags_indent = None
    for number, line in enumerate(content.splitlines(), 1):
        if SCRATCH_PATH.search(line):
            yield number, "local scratch path"
        if any(name not in HOME_NAMES for name in HOME_PATH.findall(line)):
            yield number, "home directory outside the allowlist"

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
        if any(
            not image_namespace_allowed(ref["path"])
            for candidate in candidates
            for ref in IMAGE_REFERENCE.finditer(candidate)
        ):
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
    failed = False
    for entry in filter(None, tracked.split(b"\0")):
        path = Path(os.fsdecode(entry))
        if path.is_symlink() or path.is_dir():
            continue
        content = path.read_bytes()
        if b"\0" in content:
            continue
        for number, reason in violations(content.decode("utf-8", errors="replace")):
            print(f"{path}:{number}: {reason}", file=sys.stderr)
            failed = True
    if not failed:
        print("Tracked files passed the local identifier check.")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
