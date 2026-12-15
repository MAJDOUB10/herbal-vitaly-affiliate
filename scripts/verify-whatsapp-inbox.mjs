#!/usr/bin/env node
/**
 * Optional, isolated React behavior suite. No network or live account is used.
 * Install react, react-test-renderer and esbuild separately; React and renderer
 * must use the same version. Set HV_WHATSAPP_TEST_NODE_MODULES if those packages
 * are outside this repository. This script never installs packages itself.
 */
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const modulesDir = process.env.HV_WHATSAPP_TEST_NODE_MODULES;
const resolutionRoots = modulesDir ? [dirname(resolve(modulesDir)), projectRoot] : [projectRoot];
const resolveDependency = name => require.resolve(name, { paths: resolutionRoots });

let reactVersion;
let rendererVersion;
let esbuild;
try {
  reactVersion = require(resolveDependency('react/package.json')).version;
  rendererVersion = require(resolveDependency('react-test-renderer/package.json')).version;
  esbuild = require(resolveDependency('esbuild'));
} catch (error) {
  throw new Error('Optional UI tests require react, a matching react-test-renderer, esbuild and lucide-react. Install them in a test workspace and set HV_WHATSAPP_TEST_NODE_MODULES to its node_modules directory.', { cause: error });
}
if (reactVersion !== rendererVersion) {
  throw new Error(`React (${reactVersion}) and react-test-renderer (${rendererVersion}) must match.`);
}

const buildDir = await mkdtemp(join(tmpdir(), 'hv-whatsapp-react-'));
try {
  const bundle = join(buildDir, 'whatsapp-components.cjs');
  await esbuild.build({
    absWorkingDir: projectRoot,
    stdin: {
      contents: [
        "export * as React from 'react';",
        "export { create, act } from 'react-test-renderer';",
        "export { default as WhatsAppInbox } from './src/components/whatsapp/WhatsAppInbox.tsx';",
        "export { default as WhatsAppDraftGenerator } from './src/components/whatsapp/WhatsAppDraftGenerator.tsx';",
      ].join('\n'),
      resolveDir: projectRoot,
      sourcefile: 'whatsapp-test-entry.ts',
      loader: 'ts',
    },
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    jsx: 'automatic',
    sourcemap: false,
    alias: { '@': join(projectRoot, 'src') },
    nodePaths: modulesDir ? [resolve(modulesDir)] : [],
    plugins: [{
      name: 'shared-test-react',
      setup(build) {
        // The component and renderer must share one React instance.
        build.onResolve({ filter: /^(?:react(?:\/.*)?|react-test-renderer(?:\/.*)?|lucide-react)$/ }, args => ({
          path: resolveDependency(args.path), external: true,
        }));
      },
    }],
  });
  const result = spawnSync(process.execPath, ['--test', 'tests/whatsapp/hv-whatsapp-inbox.test.mjs'], {
    cwd: projectRoot,
    env: { ...process.env, HV_WHATSAPP_COMPONENT_TEST_BUNDLE: bundle },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(buildDir, { recursive: true, force: true });
}
