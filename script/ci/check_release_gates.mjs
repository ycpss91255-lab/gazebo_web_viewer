import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const rollupGates = [
  'commit-attribution', 'call-docker-build', 'chromium-e2e', 'runtime-boot',
  'mock-browser', 'example-boot', 'arm64-runtime', 'verify-tag-on-main', 'release-gates',
];
const publishGates = ['ci-rollup', 'call-release', 'runtime-boot', 'verify-tag-on-main', 'chromium-e2e'];
const tag = "github.ref_type == 'tag'";
const push = "github.event_name == 'push'";
const dispatch = "github.event_name == 'workflow_dispatch'";
const publishEvent = `((${push} && needs.call-release.result == 'success') || ${dispatch})`;
const pictureGate = 'chromium-e2e';
const publishPermissions = ['contents', 'packages', 'deployments', 'pages', 'id-token', 'attestations'];
const publishAction = /docker\/login-action|release-worker|action-gh-release|ncipollo\/release-action|pypa\/gh-action-pypi-publish/;
const reusableWorkflow = /^(?:\.\/\.github\/workflows\/[^/@]+\.ya?ml|[^/@]+\/[^/@]+\/\.github\/workflows\/[^/@]+\.ya?ml@[^\s@]+)$/;
const publishCommands = [
  /\b(?:docker|podman|buildah|nerdctl)\s+(?:(?:image|compose|manifest)\s+)?push\b/i,
  /\bdocker\s+(?:buildx\s+)?(?:build|bake)\b[^\n]*\s--push\b/i,
  /\bctr\s+(?:images?|i)\s+push\b/i,
  /\bgh\s+release\s+(?:create|upload|edit)\b/i,
  /\b(?:npm|pnpm|yarn|cargo)\s+publish\b/i,
  /\btwine\s+upload\b/i,
  /\b(?:oras|crane|skopeo)\s+(?:push|copy)\b/i,
  /\bregctl\s+(?:artifact|image|index|manifest|tag)\s+(?:copy|import|put|create|mod|delete)\b/i,
  /\bregctl\s+registry\s+login\b/i,
  /\bhelm\s+push\b/i,
  /\bcurl\b[^\n]*(?:\s-T\s|--upload-file)/,
];
const releaseWorker = 'ycpss91255-lab/base/.github/workflows/release-worker.yaml@v0.43.0-rc9';
const buildWorker = {
  uses: 'ycpss91255-lab/base/.github/workflows/build-worker.yaml@v0.43.0-rc9',
  with: { image_name: 'gazebo_web_viewer', merge_group_same_repo: 'true', build_runtime: true },
};
const gateWork = {
  'commit-attribution': {
    env: {
      EVENT_NAME: '${{ github.event_name }}',
      BASE_SHA: '${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}',
      HEAD_SHA: '${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha }}',
    },
    run: 'bash ./.base/script/ci/check_commit_attribution.sh',
  },
  'mock-browser': { run: 'docker build --target e2e-test .' },
  'example-boot': { run: 'bash script/ci/example_boot.sh' },
  'arm64-runtime': { run: 'docker build --platform linux/arm64 --target runtime-test .' },
};
const manualGuard = {
  if: dispatch,
  env: { GH_TOKEN: '${{ github.token }}' },
  run: 'bash script/ci/check_republish.sh "$GITHUB_REF_NAME" "$GITHUB_SHA"',
};
const version = 'bash script/ci/release_version.sh';
const ancestry = `if ! git merge-base --is-ancestor "$GITHUB_SHA" refs/remotes/origin/main; then
  echo "::error::Tagged commit is not reachable from origin/main"
  exit 1
fi`;
const deriveVersion = `version="$(${version})"
echo "tag=$version" >> "$GITHUB_OUTPUT"`;
const picture = 'bash script/ci/e2e.sh --require-live-picture 2>&1 | tee "$RUNNER_TEMP/viewer-e2e.log"';
const checker = 'node script/ci/check_release_gates.mjs';
const tests = 'shopt -s failglob\nnode --test test/ci/*.test.mjs';
const checkout = {
  uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
  with: { 'persist-credentials': false },
};

function mapping(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function needs(job) {
  return typeof job.needs === 'string' ? [job.needs] : Array.isArray(job.needs) ? job.needs : [];
}

function condition(value) {
  return typeof value === 'string'
    ? value.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1').trim()
    : value;
}

function requires(value, terms) {
  const expression = condition(value);
  if (typeof expression !== 'string') return false;
  const actual = expression.split('&&').map((term) => term.trim());
  return isDeepStrictEqual(actual.sort(), [...terms].sort());
}

const shellSeparator = /^[\r\n;&|()<>]$/;
const writeMethod = /^(?:POST|PUT|PATCH|DELETE)$/i;

function writesGitHubReleaseWithCurl(words, start) {
  const releaseUrl = /^https:\/\/(?:api|uploads)\.github\.com\/repos\/[^/]+\/[^/]+\/releases(?:[/?#]|$)/i;
  let method;
  let hasPayload = false;
  let hasReleaseUrl = false;
  let readOnly = false;
  for (let i = start; i < words.length && !shellSeparator.test(words[i]); i++) {
    const argument = shellWord(words[i]);
    if (releaseUrl.test(argument)) hasReleaseUrl = true;
    if (['-G', '--get', '-I', '--head'].includes(argument)) readOnly = true;

    const flag = /^(--[^=]+|-[XdFHbueo])(?:=?(.*))$/.exec(argument);
    if (!flag) continue;

    const [, name, attached] = flag;
    const payloadFlag = /^(?:-d|-F|--data(?:-.+)?|--json|--form(?:-string)?)$/.test(name);
    if (!payloadFlag && !['-X', '--request', '--url', '-H', '--header', '-b', '--cookie',
      '-u', '--user', '-e', '--referer', '-o', '--output'].includes(name)) continue;

    const value = attached || (argument.endsWith('=') ? '' : shellWord(words[++i] ?? ''));
    if (name === '-X' || name === '--request') method = value;
    if (name === '--url' && releaseUrl.test(value)) hasReleaseUrl = true;
    hasPayload ||= payloadFlag;
  }
  return hasReleaseUrl && (method === undefined ? hasPayload && !readOnly : writeMethod.test(method));
}

function publishesCommand(command) {
  if (publishCommands.some((pattern) => pattern.test(command))) return true;

  const words = command.match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\$\([^()]*\)|\\[^\r\n]|[^\s"';&|()<>\\])+|[\r\n;&|()<>]/g) ?? [];
  const aliases = new Map();
  for (let i = 0; i < words.length - 1; i++) {
    const executable = shellWord(words[i]).split('/').at(-1);
    const argument = shellWord(words[i + 1]);
    if (executable === 'alias') {
      const binding = /^(\w+)=(?:[^\s]*\/)?(gh|curl)$/.exec(argument);
      if (binding) aliases.set(binding[1], binding[2]);
    }
    if (executable === 'eval' || (/^(?:bash|sh|dash|ksh|zsh)$/.test(executable) && /^-[a-z]*c[a-z]*$/i.test(argument))) {
      const start = executable === 'eval' ? i + 1 : i + 2;
      let end = start;
      while (end < words.length && !shellSeparator.test(words[end])) {
        end++;
        if (executable !== 'eval') break;
      }
      const script = words.slice(start, end).map(shellWord).join(' ');
      if (script && publishesCommand(script)) return true;
    }
    const binary = aliases.get(executable) ?? executable;
    if (binary === 'curl' && writesGitHubReleaseWithCurl(words, i + 1)) return true;
    if (!/^(?:gh|\$\w+|\$\{\w+\})$/.test(binary) || argument !== 'api') continue;

    let method;
    let hasPayload = false;
    for (let j = i + 2; j < words.length; j++) {
      if (shellSeparator.test(words[j])) break;
      const argument = shellWord(words[j]);
      if (argument === '--') break;

      const flag = /^(--[^=]+|-[XFfHq])(?:=?(.*))$/.exec(argument);
      if (flag) {
        const [, name, attached] = flag;
        if (['-X', '--method'].includes(name)) {
          method = attached || shellWord(words[++j] ?? '');
        } else if (['-f', '-F', '--field', '--raw-field', '--input'].includes(name)) {
          hasPayload = true;
          if (!attached && !argument.endsWith('=')) j++;
        } else if (['-H', '-q', '--header', '--jq', '--template', '--hostname', '--cache'].includes(name)
            && !attached && !argument.endsWith('=')) {
          j++;
        }
      } else if (!words[j].startsWith("'") && argument.includes('$(')) {
        return true;
      }
    }
    if (method === undefined ? hasPayload : writeMethod.test(method) || method.includes('$')) {
      return true;
    }
  }
  return false;
}

function shellWord(word) {
  return word.replace(/"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/g,
    (_, doubleQuoted, singleQuoted, escaped) => doubleQuoted ?? singleQuoted ?? escaped);
}

function writesGitHubScript(step) {
  if (!/^actions\/github-script@/.test(step?.uses ?? '')) return false;

  const script = step?.with?.script ?? '';
  const releaseCall = /(?:\.\s*|\[\s*['"])(?:createRelease|updateRelease|deleteRelease|uploadReleaseAsset|updateReleaseAsset|deleteReleaseAsset)(?:['"]\s*\])?\s*\(/;
  const releaseRequest = /\bgithub\s*\.\s*request\s*\(\s*(['"\x60])(?:POST|PUT|PATCH|DELETE)\s+\/repos\/[^/'"\x60]+\/[^/'"\x60]+\/releases(?:[/?#]|\1)/i;
  return releaseCall.test(script) || releaseRequest.test(script);
}

function publishes(job, workflowPermissions) {
  const permissions = job?.permissions ?? workflowPermissions;
  if (permissions === 'write-all' || publishPermissions.some((scope) => permissions?.[scope] === 'write')) {
    return true;
  }
  if (reusableWorkflow.test(job?.uses ?? '') &&
      (job.secrets === 'inherit' || (mapping(job.secrets) && Object.keys(job.secrets).length > 0))) return true;
  const commandMatches = (value) => {
    if (typeof value !== 'string') return false;
    const command = value.replace(/(?:\\|`)\r?\n/g, '');
    return publishesCommand(command);
  };
  const envPublishes = (env) => mapping(env) && Object.values(env).some(commandMatches);
  const steps = Array.isArray(job?.steps) ? job.steps : [];
  return publishAction.test(job?.uses ?? '') || envPublishes(job?.env) || steps.some((step) => {
    const pushInput = step?.with?.push;
    return publishAction.test(step?.uses ?? '') || writesGitHubScript(step) ||
      (pushInput != null && !['', 'false', '0', 'no', 'off'].includes(String(pushInput).trim().toLowerCase())) ||
      commandMatches(step?.run) || envPublishes(step?.env);
  });
}

function stepMatches(step, expected) {
  if (!mapping(step)) return false;
  const { name, ...body } = step;
  return isDeepStrictEqual(body, expected);
}

function rollupAsserts(job) {
  if (job.steps?.length !== 1) return false;
  const [step] = job.steps;
  if (!mapping(step?.env)) return false;
  const variables = Object.keys(step.env);
  const bindings = Object.values(step.env).map((value) =>
    /^\$\{\{\s*needs\.([\w-]+)\.result\s*\}\}$/.exec(value)?.[1]);
  if (!variables.every((name) => /^[A-Z][A-Z0-9_]*$/.test(name)) ||
      !isDeepStrictEqual(bindings.sort(), [...needs(job)].sort())) return false;
  const run = `for check in ${variables.join(' ')}; do
  printf '%s=%s\\n' "$check" "\${!check}"
  test "\${!check}" = success || exit 1
done`;
  return stepMatches(step, { env: step.env, run: `${run}\n` });
}

function checkWorkflow(workflow, report) {
  const { jobs } = workflow;
  const tags = workflow.on?.push?.tags;
  if (!Array.isArray(tags) || !['v[0-9]+.[0-9]+.[0-9]+', 'v[0-9]+.[0-9]+.[0-9]+-*'].every((tagPattern) => tags.includes(tagPattern)) ||
      tags.some((pattern) => typeof pattern !== 'string' || pattern.startsWith('!'))) {
    report('tag-trigger', 'the workflow must run on pushes of release tags');
  }
  if (['paths', 'paths-ignore'].some((key) => Object.hasOwn(workflow.on?.push ?? {}, key))) {
    report('tag-trigger-has-no-path-filter', 'the push trigger must not declare a path filter');
  }
  if (!Object.hasOwn(workflow.on ?? {}, 'merge_group')) {
    report('merge-group-trigger', 'the workflow must run on merge groups');
  }
  if (Object.hasOwn(workflow.on ?? {}, 'schedule')) {
    report('schedule-trigger', 'the workflow must not declare a schedule trigger');
  }
  const rollup = jobs['ci-rollup'] ?? {};
  const release = jobs['call-release'] ?? {};
  const publish = jobs['publish-image'] ?? {};
  const required = [...rollupGates];
  if (Object.hasOwn(jobs, 'local-identifiers')) required.push('local-identifiers');

  for (const id of required) {
    if (!needs(rollup).includes(id)) report('rollup-needs', `ci-rollup must need ${id}`);
  }
  if (condition(rollup.if) !== 'always()') report('rollup-always', 'ci-rollup must use if: always()');
  const assertsResults = rollupAsserts(rollup);
  if (!assertsResults) report('rollup-results', 'ci-rollup must assert success for every dependency');

  if (!needs(release).includes('ci-rollup')) report('call-release-needs', 'call-release must need ci-rollup');
  if (!requires(release.if, [tag, push])) report('call-release-condition', 'call-release must run only on tag pushes');
  if (release.uses !== releaseWorker) report('call-release-worker', `call-release must use ${releaseWorker}`);
  for (const id of publishGates) {
    if (!needs(publish).includes(id)) report('publish-needs', `publish-image must need ${id}`);
  }
  const publishTerms = [
    '!cancelled()', "startsWith(github.ref, 'refs/tags/')",
    ...publishGates.filter((id) => id !== 'call-release').map((id) => `needs.${id}.result == 'success'`),
  ];
  const publishExpression = typeof publish.if === 'string'
    ? condition(publish.if).replace(/\n[ 	]*\|\|/g, ' ||')
    : publish.if;
  const eventSuffix = `&& ${publishEvent}`;
  const publishCondition = typeof publishExpression === 'string' && publishExpression.endsWith(eventSuffix) &&
    requires(publishExpression.slice(0, -eventSuffix.length), publishTerms);
  if (!publishCondition) {
    report('publish-condition', 'publish-image must require every publication gate and a successful release on tag pushes');
  }
  for (const [id, job] of Object.entries(jobs)) {
    const known = id === 'call-release' || id === 'publish-image';
    const publishing = publishes(job, workflow.permissions);
    if (publishing !== known) {
      report('publishing-jobs-are-identifiable', known
        ? `${id} must carry evidence of publication`
        : `${id} can publish outside the declared release jobs`);
    }
    if (!publishing) continue;
    const behindPictureGate = id === 'call-release'
      ? needs(release).includes('ci-rollup') && needs(rollup).includes(pictureGate) && assertsResults
      : needs(job).includes(pictureGate) && (id === 'publish-image'
        ? publishCondition
        : requires(job.if, [...publishTerms, push, "needs.call-release.result == 'success'"]));
    if (!behindPictureGate) {
      report('publishing-job-is-behind-the-picture-gate', `${id} can publish without a successful ${pictureGate}`);
    }
  }

  if (!stepMatches(publish.steps?.[1], manualGuard)) {
    report('manual-republish-guard', 'publish-image must verify the tag and existing release on manual dispatch before pushing');
  }

  const checkerSteps = [checkout, { run: 'npm ci --ignore-scripts' }, { run: checker }, { shell: 'bash', run: tests }];
  const gate = jobs['release-gates'] ?? {};
  if (!Array.isArray(gate.steps) || gate.steps.length !== checkerSteps.length ||
      !checkerSteps.every((expected, index) => stepMatches(gate.steps[index], expected))) {
    report('checker-job', 'release-gates must check out the workflow, install dependencies, and run the checker and tests');
  }

  const pictureSteps = jobs['chromium-e2e']?.steps;
  if (!stepMatches(pictureSteps?.[0], checkout) ||
      !stepMatches(pictureSteps?.[1], { run: picture, shell: 'bash' })) {
    report('live-picture', 'chromium-e2e must run e2e.sh with --require-live-picture and Bash pipefail');
  }

  const attribution = jobs['commit-attribution']?.steps;
  const verify = jobs['verify-tag-on-main']?.steps;
  const fullCheckout = { ...checkout, with: { ...checkout.with, 'fetch-depth': 0 } };
  if (!stepMatches(attribution?.[0], fullCheckout) ||
      !stepMatches(attribution?.[1], { if: tag, run: version }) ||
      !stepMatches(verify?.[0], fullCheckout) ||
      !stepMatches(verify?.[1], { if: tag, run: `${version}\n${ancestry}\n` }) ||
      !stepMatches(publish.steps?.[0], checkout) ||
      !stepMatches(publish.steps?.[2], { id: 'version', run: `${deriveVersion}\n` })) {
    report('tag-shape', 'tag validation must follow checkout in commit-attribution, verify-tag-on-main and publish-image');
  }
  const runtimeSteps = jobs['runtime-boot']?.steps;
  if (!Array.isArray(runtimeSteps) || runtimeSteps.length !== 2 ||
      !stepMatches(runtimeSteps[0], checkout) ||
      !stepMatches(runtimeSteps[1], { run: 'bash script/ci/runtime_boot_smoke.sh' })) {
    report('runtime-boot', 'runtime-boot must check out the repository and run only the runtime smoke check');
  }
  const dockerBuild = jobs['call-docker-build'];
  if (dockerBuild?.uses !== buildWorker.uses || !isDeepStrictEqual(dockerBuild.with, buildWorker.with) ||
      Object.hasOwn(dockerBuild, 'steps')) {
    report('docker-build-worker', 'call-docker-build must call the pinned build worker with the Gazebo runtime inputs');
  }

  for (const [id, work] of Object.entries(gateWork)) {
    const job = jobs[id];
    const checkoutStep = id === 'commit-attribution' ? fullCheckout : checkout;
    const workIndex = id === 'commit-attribution' ? 2 : 1;
    if (!stepMatches(job?.steps?.[0], checkoutStep) || !stepMatches(job?.steps?.[workIndex], work) ||
        (id === 'arm64-runtime' && job['runs-on'] !== 'ubuntu-24.04-arm')) {
      report('gate-job-work-step-is-unconditional', `${id} must run its required CI work unconditionally`);
    }
  }

  if (workflow.defaults?.run !== undefined || workflow.env !== undefined) {
    report('gate-execution', 'workflow-wide run defaults and environment overrides can change gate execution');
  }
  const releasePath = new Set([...required, ...publishGates, 'publish-image']);
  for (const id of releasePath) {
    const job = jobs[id];
    if (!mapping(job)) {
      report('gate-job', `missing or invalid release-path job ${id}`);
      continue;
    }
    for (const dependency of needs(job)) releasePath.add(dependency);
    if (Object.hasOwn(job, 'continue-on-error') ||
        (Array.isArray(job.strategy?.matrix?.include) &&
         job.strategy.matrix.include.some((entry) => mapping(entry) && Object.hasOwn(entry, 'continue-on-error')))) {
      report('continue-on-error', `${id} must fail on errors`);
    }
    if (!['call-release', 'publish-image', 'ci-rollup'].includes(id) && Object.hasOwn(job, 'if')) {
      report('gate-job-condition', `${id} must run without a job condition`);
    }
    if (job.defaults?.run !== undefined || job.env !== undefined) {
      report('gate-execution', `${id} must use the default run settings and job environment`);
    }
    const steps = Array.isArray(job.steps) ? job.steps : [];
    if (steps.length === 0 && typeof job.uses !== 'string') {
      report('gate-job', `${id} must have steps or call a reusable workflow`);
    }
    for (const [index, step] of steps.entries()) {
      const label = `${id} step ${index + 1}`;
      if (!mapping(step)) {
        report('gate-job', `${label} must be a step mapping`);
        continue;
      }
      if (Object.hasOwn(step, 'continue-on-error')) report('continue-on-error', `${label} must fail on errors`);
      const tagValidation = ['commit-attribution', 'verify-tag-on-main'].includes(id) && index === 1 && step.if === tag;
      const failureArtifact = id === 'chromium-e2e' && step.if === 'failure()' &&
        typeof step.uses === 'string' && step.uses.startsWith('actions/upload-artifact@') && !Object.hasOwn(step, 'run');
      const dispatchGuard = id === 'publish-image' && index === 1 && stepMatches(step, manualGuard);
      if (Object.hasOwn(step, 'if') && !tagValidation && !failureArtifact && !dispatchGuard) {
        report('gate-step-condition', `${label} can skip required work`);
      }
    }
  }
}

async function main(path) {
  const { parse } = await import('yaml').catch((error) => {
    throw new Error(`[yaml-dependency] Cannot load yaml. Run npm ci. ${error.message}`);
  });
  let source;
  try {
    source = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`[workflow-read] ${error.message}`);
  }
  let workflow;
  try {
    workflow = parse(source, { maxAliasCount: 0 });
  } catch (error) {
    throw new Error(`[workflow-yaml] ${path}: ${error.message}`);
  }
  if (!mapping(workflow?.jobs) || Object.keys(workflow.jobs).length === 0) {
    throw new Error(`[workflow-jobs] ${path} must contain a nonempty jobs mapping`);
  }

  let violations = 0;
  checkWorkflow(workflow, (id, message) => {
    violations += 1;
    console.error(`[${id}] ${message}`);
  });
  if (violations) {
    console.error(`check_release_gates: ${violations} violation(s) in ${path}`);
    return 1;
  }
  console.log(`check_release_gates: ${path} holds the release invariant`);
  return 0;
}

try {
  process.exitCode = await main(process.argv[2] ?? '.github/workflows/main.yaml');
} catch (error) {
  console.error(`check_release_gates: could not verify: ${error.message}`);
  process.exitCode = 2;
}
