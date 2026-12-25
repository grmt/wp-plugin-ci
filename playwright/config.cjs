// Shared Playwright setup for the browser tests of the own WordPress plugins.
// A plugin's tests/e2e/playwright.config.cjs:
//
//   const { defineWpConfig } = require('wp-plugin-ci/playwright');
//   module.exports = defineWpConfig({ testDir: __dirname, port: 8892 });
//
// Every test runs logged in (see auth.setup.cjs) at each screen size in
// `sizes`. The default target is the plugin's wp-env site on `port`;
// WP_BASE_URL, WP_USERNAME and WP_PASSWORD point the tests at another site.
const path = require('node:path');
const { defineConfig, devices } = require('@playwright/test');

const { defaultBrowserType: _ipadBrowser, ...ipad } = devices['iPad Pro 11'];

/** Screen sizes a plugin can pick from. */
const SIZES = {
	desktop: { viewport: { width: 1440, height: 900 } },
	// A common Android phone in portrait, with touch.
	mobile: { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.6 },
	tablet: ipad,
};

/**
 * @param {object} options
 * @param {string} options.testDir     The plugin's test folder (usually __dirname).
 * @param {number} [options.port]      wp-env's port for this plugin (its .wp-env.json "port").
 * @param {Array<string|object>} [options.sizes] Names from SIZES (default all three), or
 *                                     objects { name, use, grep, testIgnore, testMatch }: a
 *                                     name from SIZES with changes, or a size of its own.
 * @param {RegExp} [options.layoutTag] When set, only desktop runs every test; the
 *                                     other sizes run the tests whose title matches.
 * @param {'form'|'test-endpoint'} [options.login] How auth.setup.cjs logs in: wp-login.php
 *                                     (default), or the test-only mu-plugin in mu-plugins/
 *                                     for plugins that replace wp-login.php.
 * @param {object} [options.use]       Extra Playwright `use` options for every project.
 * @param {object[]} [options.projects] Extra projects, e.g. tests that run logged out.
 */
function defineWpConfig({ testDir, port = 8888, sizes = Object.keys(SIZES), layoutTag, login = 'form', use = {}, projects = [], ...rest }) {
	if (!testDir) {
		throw new Error('defineWpConfig: pass testDir (the folder with the tests, usually __dirname).');
	}
	const root = process.cwd();
	const authFile = path.join(root, 'test-results', 'auth', 'user.json');
	// E2E_BROWSER_CHANNEL=chrome uses the installed Google Chrome instead of
	// Playwright's own Chromium.
	const channel = process.env.E2E_BROWSER_CHANNEL || undefined;
	const browser = { browserName: 'chromium', channel };

	const sizeProjects = sizes.map((size) => {
		const { name, use: sizeUse = {}, ...filters } = typeof size === 'string' ? { name: size } : size;
		if (!SIZES[name] && typeof size === 'string') {
			throw new Error(`defineWpConfig: unknown size "${name}", use one of ${Object.keys(SIZES).join(', ')}, or an object { name, use }.`);
		}
		return {
			name,
			testDir,
			dependencies: ['setup'],
			...(layoutTag && name !== 'desktop' ? { grep: layoutTag } : {}),
			...filters,
			use: { ...browser, ...(SIZES[name] || {}), ...sizeUse, storageState: authFile },
		};
	});

	return defineConfig({
		testDir,
		outputDir: path.join(root, 'test-results', 'e2e'),
		timeout: 60_000,
		expect: { timeout: 15_000 },
		fullyParallel: false,
		workers: 1,
		retries: process.env.CI ? 1 : 0,
		reporter: process.env.CI
			? [['list'], ['html', { open: 'never', outputFolder: path.join(root, 'playwright-report') }]]
			: [['list']],
		use: {
			baseURL: process.env.WP_BASE_URL || `http://localhost:${port}`,
			headless: process.env.PW_HEADLESS !== 'false',
			screenshot: 'only-on-failure',
			trace: 'retain-on-failure',
			// Video needs Playwright's ffmpeg (npx playwright install ffmpeg); on in CI.
			video: process.env.CI || process.env.E2E_VIDEO ? 'retain-on-failure' : 'off',
			launchOptions: { slowMo: Number(process.env.PW_SLOW_MO || 0) },
			...use,
		},
		projects: [
			{
				name: 'setup',
				testDir: __dirname,
				testMatch: /auth\.setup\.cjs$/,
				metadata: { authFile, login },
				use: browser,
			},
			...sizeProjects,
			...projects,
		],
		...rest,
	});
}

module.exports = { defineWpConfig, SIZES };
