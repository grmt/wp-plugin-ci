<?php
/**
 * Plugin Name: wp-plugin-ci test login
 * Description: Browser tests only. A password login for sites where a plugin
 * replaces wp-login.php (SSO, e-mail codes). wp-env maps this folder into
 * wp-content/mu-plugins of the test site; it is never part of a plugin.
 *
 * POST /?wp_plugin_ci_login with log and pwd logs that user in. Only on a
 * local environment (WP_ENVIRONMENT_TYPE "local", as wp-env sets it) whose
 * address is localhost; anywhere else it does nothing.
 */

defined('ABSPATH') || exit;

add_action('init', static function (): void {
    // phpcs:ignore WordPress.Security.NonceVerification.Missing -- a login form has no nonce yet
    if (!isset($_GET['wp_plugin_ci_login']) || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        return;
    }
    if (wp_get_environment_type() !== 'local' || !preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?/?$#', home_url())) {
        return;
    }
    $login    = sanitize_user(wp_unslash($_POST['log'] ?? ''));
    $password = (string) wp_unslash($_POST['pwd'] ?? '');
    $user     = get_user_by('login', $login);
    if (!$user || !wp_check_password($password, $user->user_pass, $user->ID)) {
        wp_send_json_error('Wrong user name or password.', 403);
    }
    wp_set_current_user($user->ID);
    wp_set_auth_cookie($user->ID, true);
    wp_send_json_success(['user' => $user->user_login]);
}, 0);
