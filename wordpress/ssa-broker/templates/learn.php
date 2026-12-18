<?php
namespace SSA\Broker;
defined( 'ABSPATH' ) || exit;
$lessons = require __DIR__ . '/../data/guide.php';
$screen = 0;
?>
<section class="sb-pad sb-dark" id="guide">
 <div class="sb-wrap">
  <div class="sb-row">
   <div><div class="sb-label">راهنمای گام‌به‌گام</div><h2>آموزش ثبت‌نام و افتتاح حساب</h2></div>
   <a class="sb-btn sb-ghost" data-film href="<?php echo esc_url($videos['oldvideo']); ?>"><?php echo icon('circle-play'); ?> ویدیوی ثبت‌نام و اتصال به متاتریدر <bdi dir="ltr">۱۵:۳۴</bdi></a>
  </div>
  <div class="sb-steps">
   <?php foreach ($lessons as $index=>$lesson): ?>
    <a href="#step-<?php echo $index+1; ?>"><span><?php echo digits($index+1); ?></span><?php echo esc_html($lesson[0]); ?></a>
   <?php endforeach; ?>
  </div>
  <?php foreach ($lessons as $index=>[$name,$title,$text,$stills]): ?>
  <div class="sb-lesson" id="step-<?php echo $index+1; ?>">
   <div>
    <div class="sb-order">گام <?php echo digits($index+1); ?> از ۵</div>
    <h3><?php echo esc_html($title); ?></h3>
    <p><?php echo esc_html($text); ?></p>
    <?php if ($index===0): ?><div class="sb-start"><?php signup('ورود به پرتال با لینک آکادمی'); ?></div><?php endif; ?>
    <button class="sb-link" data-next="<?php echo $index+1; ?>" hidden><?php echo $index<4 ? 'گام بعدی، ' . esc_html($lessons[$index+1][0]) : 'راهنمای واریز و برداشت'; ?> <?php echo icon('arrow-left'); ?></button>
   </div>
   <div>
    <div class="sb-shots">
    <?php foreach ($stills as $i=>$caption):
       $url=asset( sprintf('steps/%02d.webp',++$screen) ); ?>
     <a class="sb-screen" href="<?php echo esc_url($url); ?>" data-caption="<?php echo esc_attr($caption); ?>">
      <img src="<?php echo esc_url($url); ?>" alt="" width="591" height="1280" loading="lazy" decoding="async">
      <span><?php echo digits($i+1).' · '.esc_html($caption); ?></span>
      <?php echo icon('maximize-2'); ?>
     </a>
    <?php endforeach; ?>
    </div>
    <?php if (count($stills)>3): ?>
    <div class="sb-pages" hidden><button aria-label="تصاویر قبلی"><?php echo icon('chevron-right'); ?></button><span aria-live="polite"></span><button aria-label="تصاویر بعدی"><?php echo icon('chevron-left'); ?></button></div>
    <?php endif; ?>
   </div>
  </div>
  <?php endforeach; ?>
  <small>برای بزرگ‌نمایی، تصویر را انتخاب کنید. تصاویر مربوط به زمان ضبط آموزش‌اند و ممکن است ظاهر پرتال تغییر کرده باشد.</small>
 </div>
</section>
<section class="sb-pad sb-wrap sb-funding" id="funding">
 <div>
  <div class="sb-label">مدیریت موجودی</div>
  <h2>واریز و برداشت وجه</h2>
  <p id="usdt-trade">در این آموزش، انتقال با تتر (USDT) و انتقال ریالی از طریق واسطه را می‌بینید. پیش از انتقال، روش‌های فعال برای حساب و محل اقامت خود را در پرتال بررسی کنید.</p>
  <div class="sb-list">
   <div><?php echo icon('arrow-down-to-line'); ?><div><h3>واریز به حساب</h3><p>در «واریز وجه»، حساب، روش و مبلغ را مشخص کنید. در انتقال تتر، نام شبکه و آدرس مقصد باید در هر دو سمت یکی باشد. رسید را نگه دارید.</p></div></div>
   <div><?php echo icon('arrow-up-from-line'); ?><div><h3>برداشت از حساب</h3><p>در «برداشت وجه»، روش مجاز و مقصد به نام خودتان را وارد کنید. مبلغ خالص، کارمزد و زمان تخمینی را ببینید، سپس درخواست را ثبت و وضعیت آن را در سوابق پیگیری کنید.</p></div></div>
  </div>
  <a class="sb-link" href="https://sobhansamadi.com/broker-deposit-withdrawal/">راهنمای کامل واریز و برداشت <?php echo icon('arrow-left'); ?></a>
 </div>
 <div>
  <a data-film class="sb-poster" href="<?php echo esc_url($videos['depvideo']); ?>">
   <img width="540" height="1080" alt="" loading="lazy" decoding="async" src="<?php echo esc_url(asset('wm-app.webp')); ?>">
   <span><?php echo icon('circle-play'); ?>آموزش واریز و برداشت <bdi dir="ltr">۵۱:۳۵</bdi></span>
  </a>
  <p class="sb-caption">کارمزد شبکه، نرخ تبدیل و زمان پردازش متغیر است. رمز، کد تأیید و عبارت بازیابی کیف پول را در اختیار هیچ‌کس نگذارید.</p>
 </div>
</section>
<dialog class="sb-view" aria-labelledby="sb-view-title">
 <div class="sb-view-top"><h2 id="sb-view-title"></h2><button aria-label="بستن" data-close><?php echo icon('x'); ?></button></div>
 <div class="sb-media"></div>
 <div class="sb-pages"><button aria-label="تصویر قبلی"><?php echo icon('chevron-right'); ?></button><span aria-live="polite"></span><button aria-label="تصویر بعدی"><?php echo icon('chevron-left'); ?></button></div>
 <a class="sb-link" data-external target="_blank" rel="noopener">باز کردن فایل اصلی <?php echo icon('external-link'); ?></a>
</dialog>
