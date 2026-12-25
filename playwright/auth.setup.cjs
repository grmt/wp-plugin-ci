// Logs in once and saves the session for every other project
// (defineWpConfig() in config.cjs runs this as the "setup" project).
//
// login "form" (the default) fills in wp-login.php. login "test-endpoint" posts
// to the test-only mu-plugin in mu-plugins/, for plugins that replace
// wp-login.php; the site's .wp-env.json maps that folder.
const { test: setup, expect } = require('@playwright/test');

function credentials(baseURL) {
	const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(String(baseURL));
	// wp-env's own admin account; never a default for any other site.
	const username = process.env.WP_USERNAME || (isLocal ? 'admin' : '');
	const password = process.env.WP_PASSWORD || (isLocal ? 'password' : '');
	if (!username || !password) {
		throw new Error('Set WP_USERNAME and WP_PASSWORD to run the browser tests against ' + baseURL);
	}
	return { username, password };
}

setup('log in to WordPress', async ({ page, baseURL }, testInfo) => {
	const { username, password } = credentials(baseURL);

	if (testInfo.project.metadata.login === 'test-endpoint') {
		const response = await page.request.post('/?wp_plugin_ci_login', { form: { log: username, pwd: password } });
		expect(response.ok(), 'the test login (mu-plugin wp-plugin-ci-test-login.php) accepted the user').toBe(true);
	} else {
		await page.goto('/wp-login.php');
		await page.locator('#user_login').fill(username);
		await page.locator('#user_pass').fill(password);
		await page.locator('#wp-submit').click();
	}

	await expect
		.poll(async () => (await page.context().cookies()).some((cookie) => cookie.name.startsWith('wordpress_logged_in_')))
		.toBe(true);

	await page.context().storageState({ path: testInfo.project.metadata.authFile });
});
