<?php
namespace SSA\Broker;
defined( 'ABSPATH' ) || exit;
$sections = [
    'intro'=>'معرفی بروکر', 'benefits'=>'مزایای آکادمی', 'accounts'=>'انواع حساب',
    'guide'=>'آموزش ثبت‌نام', 'funding'=>'واریز و برداشت', 'faq'=>'سؤالات متداول'
];
$videos = require __DIR__ . '/../data/videos.php';
$menu = require __DIR__ . '/../data/menu.php';
?>
<!doctype html>
<html lang="fa-IR" dir="rtl">
<head>
<meta charset="<?php bloginfo( 'charset' ); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1">
<?php wp_head(); ?>
</head>
<body <?php body_class( 'ssa-broker-page' ); ?>>
<?php wp_body_open(); the_post(); ?>
<div id="sb" dir="rtl">
<?php require __DIR__ . '/../assets/symbols.svg'; ?>
<a href="#main-content" class="sb-skip">رفتن به محتوای اصلی</a>
<header class="sb-header">
 <div class="sb-wrap sb-top">
  <a class="sb-brand" href="<?php echo esc_url(SITE); ?>"><img width="300" height="134" src="<?php echo esc_url(asset('academy.png')); ?>" alt="آکادمی سبحان صمدی"></a>
  <nav class="sb-nav" aria-label="بخش‌های صفحه">
   <?php foreach ( $sections as $id=>$text ): ?>
    <a href="#<?php echo esc_attr($id); ?>" <?php if ($id==='intro') echo 'aria-current="location"'; ?>><?php echo esc_html($text); ?></a>
   <?php endforeach; ?>
  </nav>
  <div class="sb-tools">
   <a class="sb-support" href="<?php echo esc_url(SUPPORT); ?>"><?php echo icon('headset'); ?> پشتیبانی<span> آکادمی</span></a>
   <details class="sb-menu">
    <summary aria-label="منوی آکادمی"><?php echo icon('menu'); ?></summary>
    <div class="sb-drawer">
     <nav class="sb-local" aria-label="دسترسی سریع">
      <?php foreach ($sections+['trust'=>'مجوز و ریسک','comments'=>'دیدگاه‌ها'] as $id=>$text): ?>
       <a href="#<?php echo esc_attr($id); ?>"><?php echo esc_html($text); ?></a>
      <?php endforeach; ?>
     </nav>
     <nav aria-label="وب‌سایت آکادمی">
      <a href="https://sobhansamadi.com/dashboard/"><?php echo icon('user-round'); ?> حساب کاربری</a>
      <a href="https://sobhansamadi.com/cart/"><?php echo icon('shopping-bag'); ?> سبد خرید</a>
      <a href="https://sobhansamadi.com/dashboard/?action=register">ایجاد حساب آکادمی</a>
      <a href="https://sobhansamadi.com?login=true&amp;type=forgot-password">بازیابی رمز آکادمی</a>
      <?php foreach ($menu as $path=>$name): ?>
       <a href="<?php echo esc_url( trailingslashit( SITE.$path ) ); ?>"><?php echo esc_html($name); ?></a>
      <?php endforeach; ?>
     </nav>
     <nav class="sb-social" aria-label="شبکه‌های اجتماعی">
      <a href="https://www.instagram.com/sobhansamaddi?igsh=MW8zempsenU0MHNkeg==">اینستاگرام</a>
      <a href="https://youtube.com/@sobhansamaddi?si=bY4a0wgiAwys_hG7">یوتیوب</a>
      <a href="https://www.aparat.com/sobhansamaddi">آپارات</a>
      <a href="https://rubika.ir/sobhansamadddi">روبیکا</a>
      <a href="https://ble.ir/sobhansamaddi">بله</a>
     </nav>
     <form role="search" method="get" action="<?php echo esc_url(SITE); ?>"><input type="search" name="s" aria-label="جستجو در آکادمی" placeholder="جستجو در آکادمی"><button aria-label="جستجو"><?php echo icon('search'); ?></button></form>
    </div>
   </details>
  </div>
 </div>
</header>
<main id="main-content">
 <section id="intro" class="sb-hero">
  <div class="sb-wrap sb-stage">
   <div class="sb-copy">
    <div class="sb-label">
     <img width="512" height="445" alt="" src="<?php echo esc_url(asset('wm-color.png')); ?>">
     <span>راهنمای آکادمی سبحان صمدی</span>
    </div>
    <h1>معرفی بروکر <bdi dir="ltr" lang="en">WM Markets</bdi></h1>
    <p>با ثبت‌نام از طریق آکادمی، برای افتتاح حساب، واریز و برداشت از مدیر حساب اختصاصی و پشتیبانی فارسی کمک بگیرید.</p>
    <div class="sb-actions">
     <?php signup(); ?>
     <a class="sb-btn sb-ghost" href="#guide"><?php echo icon('circle-play'); ?> آموزش ثبت‌نام</a>
    </div>
    <small><?php echo icon('triangle-alert'); ?><span>آکادمی معرف بروکر است. معامله با اهرم می‌تواند کل سرمایه را از بین ببرد. <a href="#trust">ریسک‌ها و محدودیت‌ها</a></span></small>
   </div>
   <div class="sb-art">
    <img class="sb-laptop" width="1000" height="660" fetchpriority="high" src="<?php echo esc_url(asset('market-desktop.svg')); ?>" alt="نمودار آموزشی نرخ مرجع یورو به دلار در سال ۲۰۲۵ بر اساس داده‌های بانک مرکزی اروپا">
    <img class="sb-phone" width="540" height="1080" src="<?php echo esc_url(asset('wm-euro.webp')); ?>" alt="نمای فارسی اپلیکیشن WM Markets">
   </div>
  </div>
 </section>
 <div class="sb-wrap sb-facts">
  <dl aria-label="مشخصات کلیدی بروکر">
   <?php foreach ([
    ['wallet-minimal','حداقل واریز پرایم','۵۰ دلار'],
    ['chart-candlestick','اسپرد حساب زیرو','از ۰ پیپ'],
    ['layers-3','حداکثر لوریج','<bdi dir="ltr">۱:۲۰۰۰</bdi>'],
    ['monitor-smartphone','پلتفرم معاملاتی','<bdi dir="ltr">MT4 / MT5</bdi>'],
    ['headset','زبان پشتیبانی','فارسی']
   ] as [$glyph,$label,$value]): ?>
   <div><dt><?php echo icon($glyph); echo esc_html($label); ?></dt><dd><?php echo $value; ?></dd></div>
   <?php endforeach; ?>
  </dl>
 </div>
 <?php require __DIR__ . '/accounts.php'; ?>
 <?php require __DIR__ . '/learn.php'; ?>
 <?php require __DIR__ . '/trust.php'; ?>
 <?php if ( comments_open() || get_comments_number() ): ?>
 <section class="sb-pad sb-comments" aria-label="دیدگاه‌ها">
  <div class="sb-wrap">
   <?php
   $comment_view = static function () { return __DIR__ . '/discussion.php'; };
   add_filter('comments_template', $comment_view, 99);
   comments_template();
   remove_filter('comments_template', $comment_view, 99);
   ?>
  </div>
 </section>
 <?php endif; ?>
 <section class="sb-end">
  <div class="sb-wrap">
   <div><h2>افتتاح حساب در <bdi>WM Markets</bdi></h2>
   <p>پیش از ثبت‌نام، شرایط حساب و امکان دریافت خدمات در محل اقامت خود را از بروکر بپرسید.</p>
   <small>استفاده از لینک معرفی اختیاری است. معاملات اهرمی می‌تواند به از دست رفتن کل سرمایه منجر شود.</small></div>
   <div class="sb-actions"><?php signup(); ?><a class="sb-btn sb-ghost" href="<?php echo esc_url(SUPPORT); ?>"><?php echo icon('send'); ?> پشتیبانی تلگرام</a></div>
  </div>
 </section>
</main>
<footer class="sb-foot">
 <div class="sb-wrap">
  <img width="300" height="134" src="<?php echo esc_url(asset('academy.png')); ?>" alt="آکادمی سبحان صمدی" loading="lazy">
  <nav aria-label="پیوندهای آکادمی">
   <a href="https://sobhansamadi.com/about/">درباره ما</a>
   <a href="https://sobhansamadi.com/contact-us/">تماس با ما</a>
   <a href="https://sobhansamadi.com/mag/">وبلاگ</a>
   <a href="https://t.me/SobhanSamadiAcademy_bot">کانال آکادمی</a>
   <a href="https://telegram.me/share/url?url=https://sobhansamadi.com/broker-introduce/">اشتراک‌گذاری</a>
  </nav>
  <a class="sb-call" href="tel:09121575569"><?php echo icon('phone'); ?><bdi dir="ltr">۰۹۱۲ ۱۵۷ ۵۵۶۹</bdi></a>
 </div>
</footer>
</div>
<?php wp_footer(); ?>
</body></html>
