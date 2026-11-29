#!/usr/bin/env bash
# Psalm taint analysis of a WordPress plugin: does input from a request
# ($_GET, $_POST, $_COOKIE, ...) reach SQL, HTML output, a header, a file
# name or a shell command without being made safe on the way?
#
#   psalm/run.sh [plugin-dir]   analyse the plugin (default: the current directory)
#   psalm/run.sh --selftest     check this setup against psalm/selftest/cases.php
#
# Only what the plugin ships is analysed: the files `git archive` exports
# (uncommitted changes to tracked files included), so tests, scripts and
# other export-ignore'd files stay out. Their WordPress stand-ins would
# otherwise hide the real escaping functions.
#
# Reports only Tainted* issues and exits 1 when there is one. A finding that
# is safe for a reason Psalm can't see is best fixed in the code (take the
# value from an allowlist, cast to int); otherwise put
# /** @psalm-suppress TaintedHtml -- why */ above the line.
#
# Needs: psalm (vimeo/psalm 7) and php-stubs/wordpress-stubs. PSALM and
# WP_STUBS point at them; by default the Composer global install.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
global_vendor=$(composer global config vendor-dir --absolute 2>/dev/null || true)
PSALM=${PSALM:-${global_vendor}/bin/psalm}
WP_STUBS=${WP_STUBS:-${global_vendor}/php-stubs/wordpress-stubs/wordpress-stubs.php}
for f in "$PSALM" "$WP_STUBS"; do
  [ -e "$f" ] || { echo "Not found: $f (set PSALM / WP_STUBS)" >&2; exit 2; }
done

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/plugin"

selftest=false
if [ "${1:-}" = "--selftest" ]; then
  selftest=true
  cp "$here/selftest/cases.php" "$work/plugin/"
else
  src=$(cd "${1:-.}" && pwd)
  if git -C "$src" rev-parse --git-dir >/dev/null 2>&1; then
    tree=$(git -C "$src" stash create 2>/dev/null || true)
    git -C "$src" archive "${tree:-HEAD}" | tar -x -C "$work/plugin"
  else
    cp -R "$src/." "$work/plugin/"
  fi
fi

cat > "$work/psalm.xml" <<XML
<?xml version="1.0"?>
<psalm errorLevel="8" resolveFromConfigFile="false" findUnusedCode="false"
       findUnusedBaselineEntry="false" xmlns="https://getpsalm.org/schema/config">
    <projectFiles>
        <directory name="$work/plugin"/>
        <ignoreFiles allowMissingFiles="true">
            <directory name="$work/plugin/vendor"/>
            <directory name="$work/plugin/node_modules"/>
        </ignoreFiles>
    </projectFiles>
    <stubs>
        <file name="$WP_STUBS"/>
        <file name="$here/wordpress-taint.phpstub"/>
    </stubs>
    <globals>
        <var name="wpdb" type="\\wpdb"/>
    </globals>
</psalm>
XML

# Psalm also reports type issues (missing WordPress constants and the like);
# its exit code says nothing about taint, so the report decides.
(cd "$work/plugin" && php -d memory_limit=4G "$PSALM" -c "$work/psalm.xml" --taint-analysis \
  --no-cache --no-progress --threads="$(nproc 2>/dev/null || echo 2)" \
  --report="$work/report.json" --output-format=compact >/dev/null 2>&1) || true
[ -s "$work/report.json" ] || { echo "Psalm wrote no report" >&2; exit 2; }

SELFTEST=$selftest CASES="$work/plugin/cases.php" php -r '
$issues = array_values(array_filter(json_decode(file_get_contents($argv[1]), true),
    static fn(array $i): bool => str_starts_with($i["type"], "Tainted")));
$gh = getenv("GITHUB_ACTIONS") === "true";
if (getenv("SELFTEST") === "true") {
    $want = [];
    foreach (file(getenv("CASES")) as $n => $line) {
        if (preg_match("/expect: (\w+)/", $line, $m)) { $want[] = ($n + 1) . " " . $m[1]; }
    }
    $got = array_values(array_unique(array_map(static fn($i) => $i["line_from"] . " " . $i["type"], $issues)));
    $got = array_values(array_filter($got, static fn($g) => !str_ends_with($g, "TextWithQuotes")));
    sort($want); sort($got);
    $missing = array_diff($want, $got); $extra = array_diff($got, $want);
    foreach ($missing as $m) { echo "MISSED  line $m\n"; }
    foreach ($extra as $e) { echo "EXTRA   line $e\n"; }
    echo ($missing || $extra) ? "Self-test failed\n" : "Self-test: " . count($want) . " leaks found, safe cases quiet\n";
    exit(($missing || $extra) ? 1 : 0);
}
$seen = [];
foreach ($issues as $i) {
    $key = $i["file_name"] . ":" . $i["line_from"] . ":" . $i["type"];
    if (isset($seen[$key])) { continue; }
    $seen[$key] = true;
    echo "{$i["file_name"]}:{$i["line_from"]} {$i["type"]}: {$i["message"]}\n";
    foreach ($i["taint_trace"] ?? [] as $step) {
        // Steps inside the stubs only repeat the call before them.
        if (isset($step["file_name"], $step["line_from"]) && !str_starts_with($step["file_name"], "../")) {
            echo "    {$step["label"]} ({$step["file_name"]}:{$step["line_from"]})\n";
        }
    }
    if ($gh) {
        $msg = str_replace(["%", "\r", "\n"], ["%25", "%0D", "%0A"], $i["message"]);
        echo "::error file={$i["file_name"]},line={$i["line_from"]},title={$i["type"]}::{$msg}\n";
    }
}
echo $seen ? count($seen) . " taint finding(s)\n" : "No taint findings\n";
exit($seen ? 1 : 0);
' "$work/report.json"
