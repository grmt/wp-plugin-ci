<?php
// Self-test for psalm/run.sh: each function is one case. A line that must be
// reported carries "expect: <Issue>"; every other line must stay quiet.
// Run: psalm/run.sh --selftest

function leak_echo(): void { echo $_GET['a']; } // expect: TaintedHtml
function leak_unslash(): void { echo wp_unslash($_GET['a']); } // expect: TaintedHtml
function leak_post_array(): void { $d = wp_unslash($_POST); echo $d['a']; } // expect: TaintedHtml
function leak_request(): void { echo $_REQUEST['a']; } // expect: TaintedHtml
function leak_via_param(string $v): void { echo $v; } // expect: TaintedHtml
function leak_caller(): void { leak_via_param($_GET['b']); }
function leak_sql(): void { global $wpdb; $wpdb->query("DELETE FROM t WHERE id = " . $_POST['id']); } // expect: TaintedSql
function leak_sql_sanitized(): void { global $wpdb; $wpdb->get_results("SELECT * FROM t WHERE n = '" . sanitize_text_field(wp_unslash($_POST['n'])) . "'"); } // expect: TaintedSql
function leak_sql_typed(\wpdb $db): void { $db->get_var("SELECT n FROM t WHERE n = '" . $_GET['n'] . "'"); } // expect: TaintedSql
function leak_redirect(): void { wp_redirect($_GET['to']); } // expect: TaintedHeader
function leak_query_var(): void { echo get_query_var('x'); } // expect: TaintedHtml

function safe_esc_html(): void { echo esc_html(wp_unslash($_GET['a'])); }
function safe_esc_attr(): void { echo '<a title="' . esc_attr(wp_unslash($_GET['a'])) . '">'; }
function safe_prepare(): void { global $wpdb; $wpdb->get_results($wpdb->prepare("SELECT * FROM t WHERE n = %s", wp_unslash($_GET['n']))); }
function safe_absint(): void { global $wpdb; $wpdb->query("DELETE FROM t WHERE id = " . absint($_POST['id'])); }
function safe_int_cast(): void { global $wpdb; $wpdb->query("DELETE FROM t WHERE id = " . (int) $_POST['id']); }
function safe_esc_sql(): void { global $wpdb; $wpdb->query("DELETE FROM t WHERE n = '" . esc_sql(wp_unslash($_POST['n'])) . "'"); }
function safe_kses(): void { echo wp_kses_post(wp_unslash($_POST['body'])); }
function safe_allowlist(): void { $l = in_array($_GET['l'], ['nl', 'en'], true) ? $_GET['l'] : 'nl'; echo $l === 'en' ? 'en' : 'nl'; }
