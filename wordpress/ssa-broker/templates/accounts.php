<?php namespace SSA\Broker; defined( 'ABSPATH' ) || exit; ?>
<section id="benefits" class="sb-pad sb-wrap">
 <div class="sb-benefit-intro">
  <div class="sb-label">خدمات آکادمی</div>
  <h2>مزایای ثبت‌نام از طریق آکادمی</h2>
  <p>بعد از ثبت‌نام، برای ارتباط با مدیر حسابتان به پشتیبانی آکادمی پیام بدهید.</p>
  <a class="sb-link" href="<?php echo esc_url(SUPPORT); ?>">گفت‌وگو با پشتیبانی <?php echo icon('arrow-left'); ?></a>
 </div>
 <div class="sb-benefits">
  <?php foreach ([
   ['manage-trade','user-round-check','مدیر حساب اختصاصی','مدیر حساب فارسی‌زبان در افتتاح و مدیریت حسابتان به شما کمک می‌کند.'],
   ['tel-trade','send','پشتیبانی فارسی در تلگرام','سؤال‌های مربوط به حساب و مدارک را مستقیماً از پشتیبان خود بپرسید.'],
   ['call-trade','clock-arrow-up','اولویت در پیگیری','پشتیبان درخواست‌های واریز و برداشت را در اولویت پیگیری می‌کند. زمان انجام به روش پرداخت و بروکر بستگی دارد.'],
   ['supp-trade','messages-square','پیگیری مستقیم آکادمی','اگر مشکل حل نشد، کد پیگیری را به آکادمی بدهید تا موضوع را با بروکر مطرح کند.']
  ] as [$id,$symbol,$title,$text]): ?>
  <div id="<?php echo esc_attr($id); ?>"><?php echo icon($symbol); ?><h3><?php echo esc_html($title); ?></h3><p><?php echo esc_html($text); ?></p></div>
  <?php endforeach; ?>
 </div>
 <div class="sb-note"><?php echo icon('circle-alert'); ?><p>به گفتهٔ آکادمی، این خدمات برای افرادی که از لینک معرفی ثبت‌نام می‌کنند هزینهٔ اضافه ندارد. استفاده از لینک اختیاری است و آکادمی ممکن است از معرفی شما درآمد داشته باشد.</p></div>
</section>
<section id="accounts" class="sb-pad sb-wash">
 <div class="sb-wrap">
  <div class="sb-row">
   <div><div class="sb-label">انتخاب حساب</div><h2>مقایسهٔ حساب‌های پرایم و زیرو</h2></div>
   <a class="sb-link" href="https://fa.wmmarkets.com/trading-accounts/">شرایط رسمی حساب‌ها <?php echo icon('external-link'); ?></a>
  </div>
  <p class="sb-lead">پرایم به واریز اولیهٔ کمتری نیاز دارد و کمیسیون ندارد. در زیرو، حداقل اسپرد کمتر است و برای برخی معاملات کمیسیون می‌پردازید.</p>
  <div class="sb-sheet">
   <table id="account-table">
    <caption class="sb-sr">شرایط منتشرشده برای پرایم و زیرو</caption>
    <thead><tr><th scope="col"><span class="sb-spec-name">ویژگی حساب</span><button type="button" class="sb-filter" aria-pressed="false" aria-controls="account-table" hidden><span></span>فقط تفاوت‌ها</button></th><th scope="col" lang="en">Prime</th><th scope="col" lang="en">Zero</th></tr></thead>
    <tbody>
     <tr><th scope="row">حداقل واریز</th><td>۵۰ دلار</td><td>۱٬۰۰۰ دلار</td></tr>
     <tr><th scope="row">اسپرد</th><td>از ۱ پیپ</td><td>از ۰ پیپ</td></tr>
     <tr><th scope="row">کمیسیون هر لات رفت‌وبرگشت</th><td>صفر</td><td>۸ دلار <sup>۱</sup></td></tr>
     <tr data-shared><th scope="row">حداکثر لوریج</th><td><bdi dir="ltr">۱:۲۰۰۰</bdi></td><td><bdi dir="ltr">۱:۲۰۰۰</bdi></td></tr>
     <tr data-shared><th scope="row">پلتفرم معاملاتی</th><td><bdi>MT4 / MT5</bdi></td><td><bdi>MT4 / MT5</bdi></td></tr>
     <tr><th scope="row">حساب بدون سوآپ</th><td>قابل درخواست</td><td>ندارد</td></tr>
     <tr data-shared><th scope="row">حداقل حجم معامله</th><td>۰٫۰۱ لات</td><td>۰٫۰۱ لات</td></tr>
     <tr data-shared><th scope="row">مارجین کال / استاپ اوت</th><td><bdi dir="ltr">۱۰۰٪ / ۲۰٪</bdi></td><td><bdi dir="ltr">۱۰۰٪ / ۲۰٪</bdi></td></tr>
     <tr data-shared><th scope="row">نوع اجرای سفارش</th><td colspan="2">در جدول رسمی مشخص نشده است.</td></tr>
    </tbody>
   </table>
   <div class="sb-vip">
    <strong lang="en" dir="ltr">VIP Zero</strong>
    <p>دارندگان حساب زیرو در متاتریدر ۴ یا ۵ می‌توانند درخواست ارتقا بدهند. بروکر حداقل موجودی، اسپرد و کمیسیون دقیق این سطح را در صفحهٔ ویژه اعلام نکرده است.</p>
    <a class="sb-link" href="https://fa.wmmarkets.com/vip-account/">شرایط ارتقا <?php echo icon('external-link'); ?></a>
   </div>
  </div>
  <div class="sb-notes">
   <p>۱. برای قراردادهای مابه‌التفاوت (CFD) فارکس، فلزات و رمزارزها در حساب زیرو. کمیسیون سایر CFDها طبق <a href="https://en.wmmarkets.com/trading-accounts/">جدول انگلیسی بروکر</a> صفر است. اسپرد اعلام‌شده حداقل است و می‌تواند بیشتر شود.</p>
   <p>لوریج به نماد، حجم، موجودی و زمان معامله بستگی دارد. پیش از افتتاح حساب، <a href="https://fa.wmmarkets.com/dynamic-leverage/">ضوابط لوریج پویا</a> و شرایط معافیت از سوآپ را بررسی کنید.</p>
  </div>
 </div>
</section>
<section class="sb-pad sb-wrap sb-about" id="app-trade">
 <div>
  <img loading="lazy" src="<?php echo esc_url(asset('wm-color.png')); ?>" width="512" height="445" alt="WM Markets">
  <h2>معامله در <bdi>WM Markets</bdi></h2>
  <p>پیش از واریز وجه، هزینهٔ کامل معامله روی نماد موردنظرتان و امکان برداشت در محل اقامت خود را بررسی کنید.</p>
  <a class="sb-link" href="#trust">مجوز، اسناد و محدودیت‌ها <?php echo icon('arrow-left'); ?></a>
 </div>
 <div class="sb-list">
  <div><?php echo icon('monitor-smartphone'); ?><div><h3>متاتریدر ۴ و ۵</h3><p>نسخهٔ سازگار با حساب و دستگاهتان را از صفحهٔ رسمی <a href="https://fa.wmmarkets.com/trading-platforms/wm-markets-mt4/">متاتریدر ۴</a> یا <a href="https://fa.wmmarkets.com/trading-platforms/wm-markets-mt5/">متاتریدر ۵</a> دریافت کنید.</p></div></div>
  <div><?php echo icon('chart-candlestick'); ?><div><h3>بازارهای معاملاتی</h3><p>فهرست <a href="https://fa.wmmarkets.com/products/">نمادهای بروکر</a> شامل CFD جفت‌ارزها، فلزات، شاخص‌ها، سهام و انرژی است. در این معاملات مالک دارایی پایه نمی‌شوید.</p></div></div>
  <div><?php echo icon('headset'); ?><div><h3>دسترسی به پشتیبانی بروکر</h3><p>برای تأیید روش پرداخت، وضعیت حساب یا مشکلات فنی، از <a href="https://fa.wmmarkets.com/contact/">راه‌های تماس رسمی</a> استفاده کنید.</p>
  <a href="mailto:support@wmmarkets.com"><bdi>support@wmmarkets.com</bdi></a> · <a href="tel:+441613940573"><bdi dir="ltr">+44 161 394 0573</bdi></a></div></div>
 </div>
</section>
