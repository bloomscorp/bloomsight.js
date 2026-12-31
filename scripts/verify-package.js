#!/usr/bin/env node
/**
 * Prove the package is loadable by a real Node consumer before it is published.
 *
 * 0.9.1 shipped unloadable from Node — `require` and `import` both failed — and
 * every gate in this repository passed:
 *
 *   - `lint` only typechecks
 *   - the tests run from `src/` under Vitest **browser** mode, where Vite
 *     pre-bundles dependencies with esbuild and tolerates malformed ones
 *   - `build` and `bundle` compile; nothing executes the result
 *   - `verify:exports` is static, and was written that way *because* loading
 *     `dist/` failed. The symptom was routed around instead of being recognised
 *     as a finding
 *
 * The cause was a dependency: bmx-pastebox ≤ 1.0.17 shipped ESM syntax in `.js`
 * files with no `"type": "module"` and extensionless imports. This package
 * does not bundle its dependencies (`skipNodeModulesBundle: true`), so it
 * inherited the fault. Fixed in bmx-pastebox 1.1.0.
 *
 * So this check does what a consumer does, not what the repo does: pack the
 * tarball, install it into a throwaway project — which pulls the real
 * dependency tree from the registry — and load it **by package name** in both
 * module systems. That exercises `files`, `main`/`module`, and every runtime
 * dependency together. Loading `./dist` by path would test none of those.
 *
 * Needs network access, for the dependency install.
 */
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const NAME = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).name;

// The runtime surface. `verify:exports` already proves these match the
// declarations; this proves they survive packing, installing and loading.
const EXPECTED = [
	'EmailEngineTypeEnum', 'configureEmail', 'identify', 'init', 'pageView', 'pageViewObserver',
	'resolveDataEvent', 'resolveSimpleEvent', 'sendEmail', 'setJourneyConsent', 'setTrackingEnabled'
];

// What a server-side render does with the package (0.12.0): every export is
// called, in Node, where there is no `window`. Each must return quietly — and
// must not send anything: Node has a global `fetch`, so it is replaced first
// with one that records the attempt and fails the check.
const SSR_PROBE = `
const sent = [];
globalThis.fetch = async (url) => { sent.push(String(url)); throw new Error('no network in this check'); };
const m = require(${JSON.stringify(NAME)});
const t = '65d72f0b5e990c6028790156';
m.setTrackingEnabled(false); m.setTrackingEnabled(true);
m.init({ propertyToken: t, isDevelopmentMode: false });
m.init({ propertyToken: t, isDevelopmentMode: false, target: 'blooms-ai' });
m.resolveSimpleEvent('65d735b122354c8ba6a489c2');
m.resolveDataEvent('65d735b122354c8ba6a489c2', { a: 1 });
m.identify('customer-1');
m.setJourneyConsent('granted');
m.pageViewObserver(); m.pageView(); m.pageView({ path: '/x', title: 'X' });
m.configureEmail({ target: 'blooms-ai' });
m.sendEmail('GMAIL', 'e', 't', 'o', new FormData(), () => {}, () => {});
setTimeout(() => { if (sent.length) { console.error('sent: ' + sent.join(', ')); process.exit(1); } console.log('ok'); }, 2500);
`;

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bloomsight-verify-'));
let failed = false;

function run(cmd, args, cwd) {
	return execFileSync(cmd, args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
}

try {
	// 1. Pack exactly what `npm publish` would upload. --ignore-scripts because
	//    `prepare` runs husky, and build + bundle have already run.
	// Slice from the first `[`: npm can print other output ahead of the JSON,
	// which is what once corrupted this repo's CI packaging check.
	const packOut = run(npm, ['pack', '--json', '--ignore-scripts', '--pack-destination', work], ROOT);
	const packed = JSON.parse(packOut.slice(packOut.indexOf('[')));
	const tarball = path.join(work, packed[0].filename);
	console.log(`verify-package: packed ${packed[0].filename} (${packed[0].entryCount} files)`);

	// 2. Install it into an empty consumer project, pulling real dependencies.
	const consumer = path.join(work, 'consumer');
	fs.mkdirSync(consumer);
	fs.writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({name: 'consumer', private: true}));
	run(npm, ['install', tarball, '--no-audit', '--no-fund', '--ignore-scripts', '--prefer-online'], consumer);
	console.log('verify-package: installed into a clean consumer project');

	// 3. Load it as a consumer would, in both module systems.
	const probes = [
		['CommonJS require()', ['-e', `console.log(JSON.stringify(Object.keys(require(${JSON.stringify(NAME)}))))`]],
		['ESM import', ['--input-type=module', '-e', `import * as m from ${JSON.stringify(NAME)}; console.log(JSON.stringify(Object.keys(m)))`]]
	];

	for (const [label, args] of probes) {
		try {
			const names = JSON.parse(run(process.execPath, args, consumer).trim());
			const absent = EXPECTED.filter((n) => !names.includes(n));
			if (absent.length) {
				failed = true;
				console.error(`verify-package: ${label} loaded, but is missing: ${absent.join(', ')}`);
			} else {
				console.log(`verify-package: ${label} loads and exports all ${EXPECTED.length} values`);
			}
		} catch (error) {
			failed = true;
			const detail = String(error.stderr || error.message).split('\n').filter(Boolean).slice(0, 3).join('\n    ');
			console.error(`verify-package: ${label} FAILED to load the installed package:\n    ${detail}`);
		}
	}

	try {
		run(process.execPath, ['-e', SSR_PROBE], consumer);
		console.log('verify-package: every export is a quiet no-op on the server (no window), and sends nothing');
	} catch (error) {
		failed = true;
		const detail = String(error.stderr || error.message).split('\n').filter(Boolean).slice(0, 3).join('\n    ');
		console.error(`verify-package: calling the exports on the server FAILED:\n    ${detail}`);
	}
} catch (error) {
	failed = true;
	console.error(`verify-package: could not pack or install — ${String(error.stderr || error.message).split('\n')[0]}`);
} finally {
	fs.rmSync(work, {recursive: true, force: true});
}

if (failed) {
	console.error('verify-package: FAILED — a Node consumer could not use this build. Do not publish it.');
	process.exit(1);
}
console.log('verify-package: a Node consumer can install and load this package');
