import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

// DSH resolves plugin metadata through the exported package.json. The icon
// path is relative to the manifest directory and must stay inside the package.
assert.equal(pkg.icon, './assets/icon.svg');
assert.equal(pkg.exports['./icon'], './assets/icon.svg');
assert.equal(pkg.exports['./package.json'], './package.json');
assert.equal(pkg.dsh?.bundle?.patch, './config/cordis.patch.yml');
assert.ok(pkg.files.includes('config/cordis.patch.yml'), 'the bundle patch must be packaged');
assert.ok(pkg.files.includes('assets/icon.svg'), 'plugin icon must be packaged');
assert.ok(pkg.files.includes('LICENSE'), 'LICENSE must be packaged');
assert.ok(pkg.files.includes('dist/client.*.js'), 'format loader chunks must be packaged');
assert.ok(pkg.files.includes('THIRD_PARTY_NOTICES.md'), 'third-party notices must be packaged');
// The Host route reads the HDRIs from the installed package, so they must ship.
assert.ok(pkg.files.includes('assets/hdri'), 'HDRI files must be packaged for the host route');
// The Host route reads the Draco decoder from the installed package too.
assert.ok(
  pkg.files.includes('assets/decoders'),
  'glTF decoder files must be packaged for the host route',
);
assert.ok(
  pkg.files.includes('config/plugin-options.js'),
  'Host Config options must be packaged',
);
// Source, build tooling, and generated data are build-time inputs only.
assert.ok(!pkg.files.includes('src'), 'source is not needed at runtime');
assert.ok(!pkg.files.includes('scripts'), 'build scripts are not needed at runtime');
// DSH reads engines.dsh and blocks installation/activation below the range.
assert.equal(pkg.engines?.dsh, '^0.4.0-rc.1', 'DSH Desktop compatibility must be declared');
assert.equal(
  pkg.dependencies?.['@deepseek-ai/schemastery'],
  '~3.21.0',
  'the Host Config schema requires the DSH Schemastery runtime',
);
assert.ok(
  pkg.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-settings'),
  'the settings page depends on the Client settings service',
);
for (const keyword of ['fbx', 'obj', 'gltf', 'glb', 'draco', 'meshopt', 'dae', 'stl', 'png', 'jpeg', 'webp', 'bmp', 'tga', 'dds', 'exr', 'hdr', 'tif', 'tiff']) {
  assert.ok(pkg.keywords.includes(keyword), `keyword "${keyword}" must describe a supported format`);
}

const license = await readFile(resolve(root, 'LICENSE'), 'utf8');
assert.match(license, /^MIT License\r?\n/);
assert.match(license, /Permission is hereby granted, free of charge/);

const notices = await readFile(resolve(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
assert.match(notices, /three\.js authors/);
assert.match(notices, /Poly Haven/);
assert.match(notices, /The MIT License/);
assert.match(notices, /Google Draco/);
assert.match(notices, /meshoptimizer/);

const iconPath = resolve(root, pkg.icon);
const info = await stat(iconPath);
assert.ok(info.isFile(), 'icon must be a regular file');
assert.ok(info.size > 0 && info.size <= 256 * 1024, 'icon should fit the metadata limit');

console.log('Plugin manifest verified:', {
  icon: pkg.icon,
  exportedPackageJson: pkg.exports['./package.json'],
  iconBytes: info.size,
});
