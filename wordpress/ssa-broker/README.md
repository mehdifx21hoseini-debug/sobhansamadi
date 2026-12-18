# Sobhan Samadi Academy · broker introduction

## Review build 2.0.0

A front-end WordPress plugin for the existing top-level page at /broker-introduce/. Requires WordPress 6.3+ and PHP 7.4+. No new tables, rewrites, external package installs, REST endpoints or admin settings. No changes to the saved post, Elementor data, theme or comments. Review before enabling in production.

## Staging procedure

1. Keep a staging backup of page 2681, its Elementor metadata, Yoast fields and comments. Confirm the permalink, title, locale, featured social image, ownership of the referral identifier 44467 and contact routes. The plugin finds the page by top-level path so it works if the staging copy has a different ID.
2. On the staging copy upload ssa-broker.zip through Plugins → Add New → Upload Plugin and activate. Alternatively put the ssa-broker folder in wp-content/plugins. Clear staging caches. No permalink flush is required.
3. Check the public URL in a signed-out window. The template intentionally uses its own page header, menu and footer. It retains wp_head, wp_body_open, wp_footer, body_class and the main WordPress query. The original Elementor document is visible to the editor. Use the regular front-end URL to view this template. Editorial changes to Elementor widgets do not update this template.
4. Compare the real theme, mobile toolbar, banners, consent, login, account, search, cart and comment moderation with the prior site. Check logged-in and logged-out users, nested replies, pagination and permalinks. Examine any Elementor Pro popup targeting this page. Narrow the popup’s display condition if it covers the new layout. No site-wide dequeue or popup removal is performed.
5. Verify the three outbound anchors, referral reporting with the broker, the Telegram handle, both videos and captions, gallery, legal pages, canonical, Open Graph, Yoast graph and caching. Review the separate content audit before release. Do not copy fixture comments or the static preview into WordPress.
6. Roll back by deactivating this plugin and purging the page cache. The existing theme and saved Elementor post resume serving the page.

## Editing map

- ssa-broker.php controls the route, asset loading, referral address and support URL. Bump VERSION and the plugin header when publishing changed assets.
- templates/page.php contains the header, facts, primary disclosure and closing actions. templates/accounts.php contains benefits, official terms and support. templates/learn.php and data/guide.php define the five stages. templates/trust.php contains the disclosures and questions. templates/discussion.php uses wp_list_comments and comment_form.
- data/menu.php records original site navigation as a page-specific menu. Reconcile this list after global menu changes. Account and other live links point to the Academy domain. data/videos.php holds the original MP4 addresses. assets/steps/01–26.webp follows the source order.
- assets/broker.css is page-scoped. assets/broker.js adds optional navigation, a comparison filter, native dialog previews and progressive thread expansion. The comparison filter hides rows with data-shared. Recheck that attribute when updating account data. No build step or external runtime libraries are required.
- The general theme header, footer widget areas, counters and forms are not mounted here. Theme-only personalization and custom code tied to the_content, get_header or get_footer need staging review. The Academy login, registration, recovery, search, cart, core navigation, social channels and contact paths are linked. Confirm whether the agency credit from the old footer is contractually required.
- In WordPress settings and search integrations the stored Elementor copy still exists. Review what search, REST, feeds and external SEO tools expose before launch. The plugin does not overwrite that source.

## Provenance

- The original [Academy wordmark](https://sobhansamadi.com/wp-content/uploads/2024/12/New-Project-2024-11-18T142833.484.png) is unchanged in the header and footer. The blue, white and silver palette applies to the page UI.
- The broker’s official [stacked mark](https://fa.wmmarkets.com/wp-content/uploads/2024/02/WM-Stacked.png) is stored as wm-color.png. The desktop chart header uses the paths from the [monochrome mark](https://fa.wmmarkets.com/wp-content/uploads/2024/03/WM-mono-only.svg). The broker’s [EUR/USD app view](https://fa.wmmarkets.com/wp-content/uploads/2021/06/dark-2.png) and [welcome screen](https://fa.wmmarkets.com/wp-content/uploads/2021/06/fa-mob-light.png) are local WebP exports. Screen appearance and quotes reflect the dates of the respective examples.
- market-desktop.svg is an original vector illustration with a historical chart. It is not a screenshot of a trading terminal. market-trace.svg repeats the weekly ranges as decoration. Both use [ECB daily EUR/USD reference rates](https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?format=csvdata&startPeriod=2024-06-01&endPeriod=2025-12-31) grouped into 51 weeks from January 6 through December 26, 2025. Each candle represents the first, highest, lowest and last published daily reference rates of a week. The two lines show 5-week and 10-week moving averages. These are historical reference points, not tradable intraday quotes. Do not infer pricing, future performance or live execution from the illustration.
- Page 2681 supplies the historical licence extract, videos and instructional screenshots. Fonts and icons are locally served subsets with notices alongside the files. Confirm usage rights for the marks, screenshots, videos and educational assets. Do not redistribute public reviews as newly submitted comments.
