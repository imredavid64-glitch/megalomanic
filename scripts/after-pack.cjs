/**
 * electron-builder afterPack hook: copy the bundled Node runtime (build/node/<target>) into the app's
 * resources/node. This is done here instead of via `extraResources` because electron-builder silently
 * drops every `node_modules` directory from extraResources, which would strip npm's own node_modules
 * and leave the bundled npm unable to start.
 */
const fs = require('node:fs');
const path = require('node:path');

const ARCH = { 1: 'x64', 3: 'arm64' }; // electron-builder Arch enum

exports.default = async function afterPack(context) {
  const platform = { win32: 'win', darwin: 'mac', linux: 'linux' }[context.electronPlatformName];
  const arch = ARCH[context.arch];
  if (!platform || !arch) throw new Error(`afterPack: unsupported target ${context.electronPlatformName}/${context.arch}`);

  const src = path.join(context.packager.projectDir, 'build', 'node', `${platform}-${arch}`);
  if (!fs.existsSync(path.join(src, '.node-version'))) throw new Error(`afterPack: ${src} is missing. Run scripts/fetch-node.mjs first.`);

  const resources =
    platform === 'mac'
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
      : path.join(context.appOutDir, 'resources');
  const dest = path.join(resources, 'node');
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true, verbatimSymlinks: true });

  // Fail the build rather than ship an installer whose npm can't start.
  const npmCli = path.join(dest, platform === 'win' ? 'node_modules' : path.join('lib', 'node_modules'), 'npm', 'bin', 'npm-cli.js');
  if (!fs.existsSync(npmCli)) throw new Error(`afterPack: bundled npm is incomplete (${npmCli} missing)`);
  console.log(`  • bundled Node runtime copied  target=${platform}-${arch}`);
};
