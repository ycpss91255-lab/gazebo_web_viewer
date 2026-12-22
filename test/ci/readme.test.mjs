import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const files = ['README.md', ...['zh-TW', 'zh-CN', 'ja'].map((lang) => `doc/README.${lang}.md`)];
const headings = [
  ['Prerequisites', '先決條件', '先决条件', '前提条件'],
  ['Released image', '發布映像', '发布镜像', 'リリースイメージ'],
  ['Known limitations', '已知限制', '已知限制', '既知の制限'],
  ['Troubleshooting', '疑難排解', '故障排查', 'トラブルシューティング'],
  ['Smoke Tests', '冒煙測試', '冒烟测试', 'スモークテスト'],
  ['Examples', '範例', '示例', '使用例'],
];
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
// Shell locals and Bash internals are outside the runtime environment contract.
const internalNames = new Set(['app_dir', 'host_config', 'BASH_REMATCH', 'templates', 'template', 'output']);
const entrypointNames = Array.from(
  read('script/entrypoint.sh').matchAll(/\$\{[!#]?([A-Za-z_][A-Za-z0-9_]*)/g),
  ([, name]) => name,
);
const variables = new Set([
  ...Array.from(read('Dockerfile').matchAll(/^ENV ([A-Z_]+)=/gm), ([, name]) => name),
  ...entrypointNames.filter((name) => !internalNames.has(name)),
  'GZ_VIEWER_IMAGE',
]);

test('operator sections and runtime variables appear in every language', () => {
  const count = read(files[0]).match(/^## /gm).length;
  for (const [index, file] of files.entries()) {
    const body = read(file);
    assert.equal(body.match(/^## /gm).length, count, file);
    for (const names of headings) assert.ok(body.includes(`## ${names[index]}\n`), `${file}: ${names[index]}`);
    for (const name of variables) assert.ok(body.includes('| `' + name + '` |'), `${file}: ${name}`);
    assert.match(body, /just docker run -t runtime -d/);
    assert.match(body, /F12/);
    assert.match(body, /ghcr\.io\/ycpss91255-lab\/gazebo_web_viewer:0\.1\.0/);
  }
});

test('demo recording guidance covers load and both failure modes', () => {
  const guide = read('doc/test/TEST.md').split('### Demo recording under load\n')[1]?.split(/^#/m)[0] ?? '';
  assert.match(guide, /machine-wide exclusive lock/);
  assert.match(guide, /one-minute load average before and after each run/);
  assert.match(guide, /\d+ of \d+ .*passed/);
  assert.match(guide, /cadence/i);
  assert.match(guide, /55 distinct.*hashes/);
});
