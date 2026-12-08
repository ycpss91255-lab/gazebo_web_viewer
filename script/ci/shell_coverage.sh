#!/usr/bin/env bash
set -euo pipefail

kcov --include-pattern=/src/script/entrypoint.sh,/src/script/ci/ \
  --bash-parse-files-in-dirs=/src/script,/src/script/ci \
  /tmp/viewer-coverage /opt/bats/bin/bats \
  test/bats/entrypoint.bats test/bats/smoke/shared test/bats/smoke/devel-test

python3 - /tmp/viewer-coverage <<'PY'
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

report = next(Path(sys.argv[1]).glob('*/cobertura.xml'))
coverage = ET.parse(report).getroot()
for group, minimum in [('entrypoint.sh', 85), ('ci/', 15)]:
    lines = [line for source in coverage.findall('.//class') if group in source.attrib['filename']
             for line in source.findall('./lines/line')]
    percentage = 100 * sum(int(line.attrib['hits']) > 0 for line in lines) / max(1, len(lines))
    print(f'{group}: {percentage:.1f}% shell line coverage (minimum {minimum}%)')
    if percentage < minimum:
        sys.exit(1)
PY
