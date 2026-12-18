<?php
/**
 * Plugin Name: Sobhan Samadi Academy · WM Markets
 * Description: نمایش صفحهٔ اختصاصی معرفی بروکر با حفظ محتوای المنتور و دیدگاه‌های وردپرس
 * Version: 2.0.0
 * Requires PHP: 7.4
 * Requires at least: 6.3
 * License: GPL-2.0-or-later
 */
namespace SSA\Broker;
defined( 'ABSPATH' ) || exit;

const REFERRAL = 'https://km.mywmportal.com/?pt=44467';
const SUPPORT = 'https://t.me/sobhansforex';
const SITE = 'https://sobhansamadi.com/';
const VERSION = '2.0.0';

function asset( $name ) {
    return plugins_url( 'assets/' . $name, __FILE__ );
}

function icon( $name ) {
    return '<svg class="sb-icon" focusable="false" aria-hidden="true"><use href="#ssa-' . esc_attr( $name ) . '"/></svg>';
}

function digits( $n ) {
    return strtr( (string) $n, ['۰','۱','۲','۳','۴','۵','۶','۷','۸','۹'] );
}

function signup( $label = 'ثبت‌نام از طریق آکادمی' ) {
    printf( '<a class="sb-btn sb-sign" href="%s" rel="sponsored nofollow noopener" target="_blank">%s %s</a>',
        esc_url( REFERRAL ), esc_html( $label ), icon( 'arrow-up-left' ) );
}

// Only swap the front-end template. The original Elementor document stays editable.
add_filter( 'template_include', function ( $template ) {
    if ( is_admin() || !is_page( 'broker-introduce' ) || get_page_uri() !== 'broker-introduce'
        || is_preview() || is_feed() || is_embed() || post_password_required()
        || isset( $_GET['elementor-preview'] ) || is_customize_preview() ) {
        return $template;
    }
    add_filter( 'elementor/frontend/print_google_fonts', '__return_false' );
    add_action( 'wp_enqueue_scripts', function () {
        wp_enqueue_style( 'ssa-broker', asset( 'broker.css' ), [], VERSION );
        wp_enqueue_script( 'ssa-broker', asset( 'broker.js' ), [], VERSION, ['strategy'=>'defer','in_footer'=>true] );
        if ( comments_open() && get_option( 'thread_comments' ) ) {
            wp_enqueue_script( 'comment-reply' );
        }
    }, 1000 );
    add_action( 'wp_head', function () {
        printf( '<link rel="preload" href="%s" as="font" type="font/woff2" crossorigin>', esc_url( asset( 'vazirmatn.woff2' ) ) );
    }, 1 );
    return __DIR__ . '/templates/page.php';
}, 99 );
