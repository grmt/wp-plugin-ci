# wp-plugin-ci

Shared GitHub Actions checks for our own WordPress plugins. The PHP versions
live in one place, [`plugin-checks.yml`](.github/workflows/plugin-checks.yml):
`PHP_FLOOR` (the plugins' minimum and the servers' PHP, now 8.4) and
`PHP_NEWEST` (8.6). When the servers move up, change them there.

## Checks

| Job | What |
|---|---|
| Declared PHP floor | The plugin header's `Requires PHP` (required), `readme.txt`'s and `composer.json`'s `require.php` / `config.platform.php` (when present) all state `PHP_FLOOR`. Checked on the build when there is one. |
| Global prefix | Only with the `prefixes` input: WordPress' `PrefixAllGlobals` sniff, so functions, classes, constants, namespaces and hook names start with one of the prefixes (global variables excepted). Checked on the build when there is one. |
| Naming style | Functions, methods and properties follow WordPress (`snake_case`) or PSR (`camelCase`) style, classes `Capitalised_Words` or `PascalCase`, never a mix within one name. Magic methods and a property named `ID` (WordPress's own spelling, as in `WP_Post::$ID`) exempt; `vendor/`, `node_modules/`, `tests/`, `.phan/` skipped. Checked on the build when there is one. |
| Dependencies on PHP floor | `composer check-platform-reqs --no-dev --lock`, if the plugin has a `composer.lock` |
| PHP syntax | `php -l` on every PHP file, on the floor and the newest PHP |
| PHP compatibility | PHPCS with PHPCompatibilityWP, `testVersion` floor and later |
| PHPStan | Static analysis with `szepeviktor/phpstan-wordpress` at `phpstan-level` (default `8`) on the floor PHP |
| Psalm taint analysis | Only with `psalm-taint: true`: [`psalm/run.sh`](psalm/run.sh) follows request input (`$_GET`, `$_POST`, `$_COOKIE`, query vars) to SQL, HTML output, headers, files and shell commands, and fails on a path without escaping. Analyses what `git archive` ships. A self-test against known leaks runs first. |
| Plugin check | [WordPress Plugin Check](https://github.com/WordPress/plugin-check-action) on the floor PHP |
| Repo conventions | `.github/dependabot.yml` exists. It has an entry for each ecosystem the repo uses (`github-actions`, plus `composer` and `npm` when `composer.json` / `package.json` exist), every entry is `weekly`, and each groups `minor` and `patch` updates into one PR (majors stay separate). |

`vendor/`, `node_modules/` and `dist/` are skipped by the syntax and
compatibility checks.

## Use

A plugin whose repository is the plugin:

```yaml
jobs:
  plugin-checks:
    uses: grmt/wp-plugin-ci/.github/workflows/plugin-checks.yml@main
    with:
      slug: my-plugin
```

A plugin that is built first (pass the build's artifact; the plugin check
then runs on the build, the other checks on the source):

```yaml
jobs:
  build:
    # ... uploads the built plugin as artifact "build-artifact"
  plugin-checks:
    needs: build
    uses: grmt/wp-plugin-ci/.github/workflows/plugin-checks.yml@main
    with:
      slug: my-plugin
      artifact: build-artifact
      ignore-codes: |
        plugin_updater_detected
```

Inputs:

- `slug` (required): the plugin folder name.
- `artifact`: build artifact holding the plugin files at its root. Without
  it the repo itself is the plugin; its runtime Composer dependencies
  (`composer install --no-dev`) are installed first.
- `ignore-codes`, `exclude-checks`, `exclude-files`, `exclude-directories`:
  passed to Plugin Check, one per line.
- `prefixes`: the prefixes global names must carry, one per line, e.g. `avpvh_flst` (see the naming convention in the plugins' shared CLAUDE.md). Without it the prefix check is skipped.
- `phpstan-level`: the PHPStan rule level (`0`–`10`), default `8`. Pass `""` to skip the PHPStan check.
- `psalm-taint`: `true` runs the Psalm taint analysis. Off by default while
  plugins are brought to zero findings.

### Psalm taint analysis

`psalm/run.sh` runs Psalm 7 with `php-stubs/wordpress-stubs` plus
[`psalm/wordpress-taint.phpstub`](psalm/wordpress-taint.phpstub), which adds
what the WordPress stubs lack: the `$wpdb` methods that run SQL as sinks,
`prepare()` and `esc_sql()` as escapes, and flows through `wp_unslash()`,
`sanitize_text_field()` and similar, so input stays traced after them.
`esc_html()`, `esc_attr()`, `absint()` and the other escaping functions
already return a clean value.

Only files that `git archive` exports are analysed, so `export-ignore`
decides: test scripts with their own `esc_html()` stand-ins and CLI scripts
stay out.

Run it locally (Docker, from the plugin's checkout):

```sh
docker run --rm -v "$PWD":/app -v /path/to/wp-plugin-ci:/ci -w /app composer:2 sh -c \
  'apk add -q bash; git config --global --add safe.directory "*";
   composer global require -q vimeo/psalm:^7 php-stubs/wordpress-stubs;
   /ci/psalm/run.sh --selftest && /ci/psalm/run.sh'
```

A finding that is safe for a reason Psalm can't see is best fixed in the
code, for example by taking the value from an allowlist instead of from the
request. Otherwise put `/** @psalm-suppress TaintedHtml -- why */` above the
line.
- `extra-plugins`: other public plugin repos (`owner/repo`, main branch)
  installed next to this one, e.g. a plugin this one depends on.

## Tests and quality

[`quality.yml`](.github/workflows/quality.yml) is a second shared workflow:

| Job | What |
|---|---|
| PHPUnit | `vendor/bin/phpunit` from the repo's own `composer.json` and `phpunit.xml.dist`, on the floor and the newest PHP. Coverage (pcov, Clover) on the floor, uploaded to Codecov over OIDC. A failed upload doesn't fail CI. |
| WordPress tests | Only with `wordpress-tests: true`. `phpunit-wordpress.xml.dist` from the repo runs against WordPress and its test suite, with MySQL 8.4 as a service and PHPUnit 9.6 with the PHPUnit Polyfills: the WordPress test suite doesn't support newer PHPUnit. These are installed apart from the repo's `vendor/`, so its unit tests can stay on a newer PHPUnit. The matrix is PHP floor and newest × WordPress: the newest patch release of `WP_FLOOR`, and the newest release when that is a different version. Coverage comes from PHP floor with the floor WordPress, and is uploaded to Codecov with the flag `wordpress` and handed to SonarQube Cloud. The job sets `WP_TESTS_DIR`, `WP_CORE_DIR` and `WP_TESTS_PHPUNIT_POLYFILLS_PATH`. The repo's bootstrap loads `$WP_TESTS_DIR/includes/functions.php`, hooks its plugin into `muplugins_loaded` and requires `$WP_TESTS_DIR/includes/bootstrap.php`. |
| pytest | Only with `pytest: true`: `python -m pytest` with pytest-cov (Cobertura XML) on Python 3.13, for repos with Python scripts next to the plugin. |
| Vitest | Only with `vitest: true`: `npx vitest run` with V8 coverage (lcov) on Node.js 24, for the plugin's JavaScript or TypeScript. Coverage goes to Codecov (flag `js`) and SonarQube Cloud. |
| SonarQube Cloud | CI-based analysis, with the coverage of PHPUnit, the WordPress tests, pytest and Vitest when they ran. Project key `<owner>_<repo>`, name `<repo>`, organisation `<owner>`. After a repo rename, change the key in SonarQube Cloud (project Administration → Update Key); the name follows on the next analysis. Skipped, with a notice, when the repo has no `SONAR_TOKEN` secret. That includes forks and Dependabot's pull requests, which get no secrets. |

It is a separate file because Codecov's OIDC upload needs `id-token: write`. GitHub checks a called workflow's permissions when the run starts, skipped jobs included. Asking for that permission in `plugin-checks.yml` would fail every caller that doesn't grant it.

```yaml
jobs:
  quality:
    uses: grmt/wp-plugin-ci/.github/workflows/quality.yml@main
    permissions:
      contents: read
      id-token: write
    secrets: inherit
```

Inputs:

- `phpunit` (default `true`): set `false` for a repo without PHPUnit tests. SonarQube Cloud still runs.
- `wordpress-tests` (default `false`): also run the WordPress integration tests (see above).
- `caller-coverage` (default `false`): the caller's own test job already made PHP coverage and uploaded it as the artifact `coverage-wordpress` (a Clover file `coverage-wordpress.xml`, paths relative to the repo): SonarQube Cloud uses it. For a plugin whose tests can't run in the jobs here, for example because they load a built `dist/`. Give the caller's `quality` job `needs:` that test job.
- `tests-directory` (default `tests`): analysed as test code when it exists.
- `pytest` (default `false`): also run pytest; its coverage goes to SonarQube Cloud as `sonar.python.coverage.reportPaths`. With `python-requirements` (a pip requirements file installed first) and `python-coverage-source` (default `.`, the directory pytest-cov measures).
- `vitest` (default `false`): also run Vitest; its coverage goes to SonarQube Cloud as `sonar.javascript.lcov.reportPaths` (which covers TypeScript too). The repo needs `vitest` and `@vitest/coverage-v8` in `devDependencies` and its own Vitest config for which tests run and which files coverage measures. With `node-version` (default `24`).
- `sonar-exclusions`: comma-separated paths to skip, on top of `vendor`, `node_modules`, `dist` and the tests.
- A `.sonarcloud.properties` in the repo (the file Automatic Analysis reads) is added after the generated settings, so rule exceptions (`sonar.issue.ignore.multicriteria…`) and test inclusions carry over when a repo moves to CI-based analysis. A key set there replaces the generated one: a `sonar.exclusions` there must list `vendor/**` itself.

A repo also needs:

- **Codecov:** the repo active in Codecov. After a rename, use Resync in Codecov. A `codecov.yml` is optional; [avpvh-gallery's](https://github.com/grmt/avpvh-gallery/blob/main/codecov.yml) makes the statuses informational.
- **SonarQube Cloud:** the project created in SonarQube Cloud, with **Automatic Analysis turned off**. SonarQube Cloud refuses CI-based analysis while it is on. You also need a `SONAR_TOKEN` secret. `grmt` is a user account, so there are no organisation secrets: set it per repo with `bin/set-sonar-token`. Public repos fall under the free plan for open source.

`PHP_FLOOR` and `PHP_NEWEST` appear in both workflows; change them together. `WP_FLOOR` (the minimum WordPress) and `PYTHON_VERSION` are only in `quality.yml`.

## Browser tests (Playwright)

[`e2e.yml`](.github/workflows/e2e.yml) runs a plugin's Playwright tests against a fresh WordPress from [wp-env](https://www.npmjs.com/package/@wordpress/env), in Docker on the runner. The steps:

1. Install the runtime Composer dependencies.
2. Run `npm ci`, then install Chromium.
3. `wp-env start`.
4. Run the `seed` command.
5. `playwright test`.
6. Upload the HTML report and, for a failed test, its screenshot, trace and video, as the artifact `playwright-report`.

```yaml
jobs:
  e2e:
    uses: grmt/wp-plugin-ci/.github/workflows/e2e.yml@<commit>
    with:
      seed: npm run e2e:seed
```

Inputs:

- `config` (default `tests/e2e/playwright.config.cjs`): the repo's Playwright config.
- `composer` (default `true`): run `composer install --no-dev` first, when there is a `composer.json`.
- `seed`: the command that fills the site with test data after it started.
- `node-version`: override the shared Node.js version.

The shared Playwright setup is in [`playwright/`](playwright/). A plugin installs this repo as a devDependency, next to `@playwright/test` and `@wordpress/env`:

```sh
npm i -D @playwright/test @wordpress/env github:grmt/wp-plugin-ci#<commit>
```

```js
// tests/e2e/playwright.config.cjs
const { defineWpConfig } = require('wp-plugin-ci/playwright');
module.exports = defineWpConfig({ testDir: __dirname, port: 8892 });
```

`defineWpConfig()` gives:

- **Login.** A `setup` project logs in once, and every other project reuses that session.
- **Screen sizes.** One project per size: `desktop` (1440×900), `mobile` (412×915, touch) and `tablet` (iPad Pro 11). Pick some with `sizes`. An entry can also be an object `{ name, use, grep, testIgnore, testMatch }`: a size from the list with changes (`{ name: 'mobile', use: { viewport: { width: 412, height: 925 } } }`), or a size of its own such as a phone held sideways. With `layoutTag` (a RegExp), only `desktop` runs every test; the other sizes run only the tests whose title matches.
- **Failures.** A failed test keeps its screenshot, trace and (in CI) video. In CI a failed test is retried once.

Options:

- `port`: the port in the plugin's `.wp-env.json`. Give each plugin its own port, so several can run at once.
- `login`: how the `setup` project logs in.
  - `form` (default) fills in `wp-login.php`.
  - `test-endpoint` posts to the mu-plugin [`playwright/mu-plugins/wp-plugin-ci-test-login.php`](playwright/mu-plugins/wp-plugin-ci-test-login.php). Use it for a plugin that replaces `wp-login.php`, as avpvh-members does. The mu-plugin only works where `wp_get_environment_type()` is `local` (wp-env sets it so) and the address is localhost. The plugin's `.wp-env.json` maps `wp-content/mu-plugins` to `./node_modules/wp-plugin-ci/playwright/mu-plugins`, or to a folder of its own whose mu-plugin requires that file.
- `use`, `projects` and any other key are passed on to Playwright.

The tests log in as wp-env's `admin` / `password`. Against another site, set `WP_BASE_URL`, `WP_USERNAME` and `WP_PASSWORD`. `E2E_BROWSER_CHANNEL=chrome` uses the installed Chrome; `PW_HEADLESS=false` and `PW_SLOW_MO=500` let you watch a run.

There is no Dependabot for the `github:` dependency: move the commit by hand, like the workflow pins.

## Repository settings

Some settings need an admin token, so a workflow can't check them:

- `bin/check-repo-settings` lists, for every repo that calls these workflows, whether Dependabot alerts and security updates are on, whether it calls `quality.yml`, and whether it has `SONAR_TOKEN`. `--fix` turns the Dependabot settings on; it never touches secrets.
- `bin/set-sonar-token [owner/repo ...]` asks for the token without echoing it and stores it as an Actions secret. Without arguments it stores it in every calling repo.
- `bin/repos` prints the repos that call these workflows.
