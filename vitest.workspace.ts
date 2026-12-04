// @ts-ignore
import {defineWorkspace} from 'vitest/config';
import {readFileSync} from 'fs';

const {version} = JSON.parse(readFileSync('./package.json', 'utf8'));

/**
 * Two projects:
 *
 *   browser — everything under test/ except test/ssr: headless Chrome, as
 *             before (vitest.config.ts). One file at a time: every spec file's
 *             iframe shares the test origin's localStorage and sessionStorage,
 *             so files running side by side read each other's visitor ids,
 *             session marks and page counts.
 *   ssr     — test/ssr in plain Node, where `window` does not exist. This is
 *             what a server-side render (Angular SSR, Next.js) does with the
 *             package, and the browser project cannot imitate it: `window` and
 *             `document` cannot be deleted inside a browser.
 */
export default defineWorkspace([
	{
		extends: './vitest.config.ts',
		test: {
			name: 'browser',
			fileParallelism: false,
			include: ['test/**/*.spec.ts'],
			exclude: ['test/ssr/**', '**/node_modules/**'],
		},
	},
	{
		define: {__BLOOMSIGHT_VERSION__: JSON.stringify(version)},
		test: {
			name: 'ssr',
			include: ['test/ssr/**/*.spec.ts'],
			environment: 'node',
		},
	},
]);
