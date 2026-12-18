(() => {
  'use strict';
  const root = document.getElementById('sb');
  if (!root) return;
  const one = (selector, parent = root) => parent.querySelector(selector);
  const all = (selector, parent = root) => Array.from(parent.querySelectorAll(selector));
  const fa = n => n.toLocaleString('fa-IR');
  const menu = one('.sb-menu');
  const menuButton = one('summary', menu);
  document.addEventListener('click', event => {
    if (!menu.contains(event.target) || event.target.closest('a')) menu.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) {
      menu.open = false;
      menuButton.focus();
    }
  });
  menu.addEventListener('focusout', event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
  });

  const filter = one('.sb-filter');
  if (filter) {
    filter.hidden = false;
    filter.addEventListener('click', () => {
      const differencesOnly = filter.getAttribute('aria-pressed') !== 'true';
      filter.setAttribute('aria-pressed', String(differencesOnly));
      all('#account-table [data-shared]').forEach(row => row.hidden = differencesOnly);
    });
  }

  // Keep the five lessons linkable and readable even before enhancement.
  const steps = all('.sb-steps a');
  const lessons = all('.sb-lesson');
  const selectStep = index => {
    steps.forEach((step, i) => {
      if (i === index) step.setAttribute('aria-current', 'step');
      else step.removeAttribute('aria-current');
      lessons[i].hidden = i !== index;
    });
  };
  lessons.forEach((lesson, i) => {
    const next = one('[data-next]', lesson);
    next.hidden = false;
    next.addEventListener('click', () => {
      if (i === lessons.length - 1) location.hash = 'funding';
      else steps[i+1].click();
    });
    const pages = one('.sb-pages', lesson);
    if (!pages) return;
    let start = 0;
    const shots = all('.sb-screen', lesson);
    const [back, forward] = all('button', pages);
    function show(first) {
      start = first;
      shots.forEach((shot, j) => { shot.hidden = j < start || j >= start + 3; });
      one('span', pages).textContent = fa(start + 1) + ' تا ' + fa(Math.min(start + 3, shots.length)) + ' از ' + fa(shots.length);
      back.disabled = start === 0;
      forward.disabled = start + 3 >= shots.length;
    }
    back.addEventListener('click', () => show(start - 3));
    forward.addEventListener('click', () => show(start + 3));
    pages.hidden = false;
    show(0);
  });
  steps.forEach((step, i) => step.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    selectStep(i);
    history.pushState(null, '', step.hash);
    step.focus({preventScroll: true});
    one('.sb-steps').scrollIntoView({block:'nearest'});
  }));

  const modal = one('.sb-view');
  if (typeof modal.showModal === 'function') {
    const title = one('h2', modal);
    const media = one('.sb-media', modal);
    const pages = one('.sb-pages', modal);
    const [prev,next] = all('button', pages);
    const original = one('[data-external]', modal);
    let list = [], index = 0;
    function openItem(n) {
      index = n;
      const item = list[n];
      const film = item.hasAttribute('data-film');
      const el = document.createElement(film ? 'video' : 'img');
      title.textContent = item.dataset.caption || item.textContent.trim();
      pages.hidden = list.length < 2;
      prev.disabled = n === 0;
      next.disabled = n === list.length-1;
      one('span', pages).textContent = fa(n+1) + ' از ' + fa(list.length);
      original.href = item.href;
      if (film) {
        el.controls = true;
        el.playsInline = true;
        el.setAttribute('aria-label', title.textContent);
        el.addEventListener('error', () => {
          const note = document.createElement('p');
          note.textContent = 'ویدیو بارگیری نشد. فایل اصلی را باز کنید یا راهنمای متنی را بخوانید.';
          media.replaceChildren(note);
        }, {once:true});
      } else {
        el.alt = title.textContent;
      }
      el.src = item.href;
      media.replaceChildren(el);
      if (!modal.open) modal.showModal();
      if (film) el.play().catch(() => { /* Keep native controls available. */ });
    }
    all('.sb-screen, .sb-record, [data-film]').forEach(item => item.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      list = item.matches('.sb-screen') ? all('.sb-screen', item.parentElement) : [item];
      openItem(list.indexOf(item));
    }));
    prev.onclick = () => openItem(index-1);
    next.onclick = () => openItem(index+1);
    one('[data-close]', modal).onclick = () => modal.close();
    modal.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft' && !next.disabled) next.click();
      if (e.key === 'ArrowRight' && !prev.disabled) prev.click();
    });
    modal.addEventListener('close', () => media.replaceChildren());
    modal.addEventListener('click', e => { if (e.target === modal) modal.close(); });
  }

  // Reveal complete WordPress threads, including replies, on direct permalink visits.
  const threads = all('.sb-thread > li');
  const more = one('.sb-more');
  let shown = 0;
  function showThreads(count) {
    shown = count;
    threads.forEach((li,i) => { li.hidden = i >= count; });
    if (more) more.hidden = count >= threads.length;
  }
  showThreads(2);
  if (more) more.onclick = () => {
    const first = threads[shown];
    showThreads(shown + 5);
    if (first) { first.tabIndex = -1; first.focus({preventScroll:true}); }
  };
  const updateHash = () => {
    const hash = location.hash;
    const step = steps.findIndex(link => link.hash === hash);
    if (step >= 0) selectStep(step);
    const target = document.getElementById(hash.slice(1));
    if (target && target.closest('.sb-thread')) {
      const row = threads.findIndex(thread => thread.contains(target));
      if (row >= shown) {
        showThreads(row+1);
        target.scrollIntoView();
      }
    }
  };
  selectStep(0);
  updateHash();
  window.addEventListener('hashchange', updateHash);
})();
