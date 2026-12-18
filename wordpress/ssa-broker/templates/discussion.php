<?php namespace SSA\Broker;
defined( 'ABSPATH' ) || exit;
if ( post_password_required() ) return;
$render = static function ( $comment, $args, $depth ) {
    $id = (int) $comment->comment_ID;
    ?>
    <li id="comment-<?php echo $id; ?>" <?php comment_class( 'sb-entry', $comment ); ?>>
     <div id="div-comment-<?php echo $id; ?>">
      <div class="sb-by">
       <strong><?php echo esc_html( get_comment_author($comment) ); ?></strong>
       <a href="<?php echo esc_url(get_comment_link($comment)); ?>"><?php echo esc_html(get_comment_date('', $comment)); ?></a>
      </div>
      <?php if ( '0' === $comment->comment_approved ): ?><p>دیدگاه شما در انتظار بررسی است.</p><?php endif; ?>
      <div class="sb-speech"><?php comment_text($comment); ?></div>
      <?php comment_reply_link( array_merge( $args, [
        'depth'=>$depth, 'max_depth'=>$args['max_depth'], 'add_below'=>'div-comment',
        'reply_text'=>'پاسخ', 'reply_to_text'=>'پاسخ به %s'
      ] ), $comment ); ?>
     </div>
    <?php // Walker closes each list item after rendering its children.
};
?>
<div id="comments">
 <div class="sb-row"><h2>دیدگاه‌های کاربران <span><?php echo esc_html(digits(get_comments_number())); ?></span></h2>
 <?php if (comments_open()): ?><a href="#respond" class="sb-link">نوشتن دیدگاه <?php echo icon('message-circle'); ?></a><?php endif; ?></div>
 <p class="sb-caption">دیدگاه‌ها و پاسخ‌ها مربوط به زمان ارسال‌اند. برای شرایط کنونی حساب به اسناد بروکر مراجعه کنید.</p>
 <?php if ( have_comments() ): ?>
 <ol class="sb-thread">
  <?php wp_list_comments( ['style'=>'ol','avatar_size'=>0,'callback'=>$render,'type'=>'all'] ); ?>
 </ol>
 <button class="sb-more sb-btn" hidden>نمایش دیدگاه‌های بیشتر <?php echo icon('chevron-down'); ?></button>
 <?php the_comments_pagination( ['prev_text'=>'دیدگاه‌های قبل','next_text'=>'دیدگاه‌های بعد'] ); ?>
 <?php endif; ?>
 <?php if (comments_open()) comment_form([
    'title_reply'=>'دیدگاهتان را بنویسید', 'title_reply_to'=>'پاسخ به %s', 'cancel_reply_link'=>'لغو پاسخ',
    'label_submit'=>'ارسال دیدگاه', 'class_submit'=>'sb-btn sb-submit', 'comment_notes_before'=>'<p>نشانی ایمیل شما منتشر نمی‌شود. اطلاعات خصوصی حسابتان را ننویسید.</p>',
    'comment_field'=>'<p class="comment-form-comment"><label for="comment">دیدگاه *</label><textarea id="comment" name="comment" rows="3" maxlength="65525" required></textarea></p>'
 ]); ?>
</div>
