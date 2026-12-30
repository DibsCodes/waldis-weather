/* Vertical swipe between the graphs and the "what to wear" page. The page
   being left and the one arriving move together under the fixed top bar. */

const AXIS_SLOP = 7;

/* 'x', 'y' or null while the finger has not moved far enough to tell. */
export function swipeAxis(dx, dy) {
  if (Math.hypot(dx, dy) < AXIS_SLOP) return null;
  return Math.abs(dy) > Math.abs(dx) * 1.2 ? 'y' : 'x';
}

export function createPager({ main, graphs, wear, reducedMotion, onSettle }) {
  let page = 'graphs';
  let progress = 0; // 0 = graphs, 1 = wear
  let distance = 1;
  let moving = false;
  let raf = 0;
  let gesture = null;

  function paint(value) {
    progress = Math.min(1, Math.max(0, value));
    graphs.style.transform = `translateY(${(-progress * distance).toFixed(1)}px)`;
    wear.style.transform = `translateY(${((1 - progress) * distance).toFixed(1)}px)`;
    graphs.style.opacity = String(1 - progress * 0.7);
  }

  function start() {
    cancelAnimationFrame(raf);
    if (moving) return;
    moving = true;
    if (page === 'wear') window.scrollTo(0, 0);
    distance = Math.max(320, graphs.getBoundingClientRect().height);
    main.style.minHeight = `${distance}px`;
    main.classList.add('is-moving');
    wear.hidden = false;
    paint(page === 'wear' ? 1 : 0);
  }

  function settle(next) {
    const changed = next !== page;
    page = next;
    progress = next === 'wear' ? 1 : 0;
    moving = false;
    main.classList.remove('is-moving');
    main.dataset.page = next;
    if (next === 'graphs') main.style.minHeight = '';
    graphs.style.transform = '';
    graphs.style.opacity = '';
    wear.style.transform = '';
    wear.hidden = next === 'graphs';
    graphs.inert = next === 'wear';
    if (changed) onSettle(next);
  }

  function go(next) {
    if (next === page && !moving) return;
    start();
    const from = progress;
    const to = next === 'wear' ? 1 : 0;
    if (reducedMotion() || Math.abs(to - from) < 0.002) {
      settle(next);
      return;
    }
    const duration = 180 + 220 * Math.abs(to - from);
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / duration));
      paint(from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) raf = requestAnimationFrame(step);
      else settle(next);
    };
    raf = requestAnimationFrame(step);
  }

  function begin(x, y) {
    if (moving) return;
    gesture = { x, y, lastY: y, lastT: performance.now(), velocity: 0, axis: null };
  }

  /* Returns true while this gesture is turning the page. */
  function move(x, y) {
    if (!gesture) return false;
    if (!gesture.axis) {
      gesture.axis = swipeAxis(x - gesture.x, y - gesture.y);
      if (!gesture.axis) return false;
      const towardOther = page === 'graphs' ? y < gesture.y : y > gesture.y && window.scrollY <= 0;
      if (gesture.axis !== 'y' || !towardOther) {
        gesture = null;
        return false;
      }
      start();
    }
    const now = performance.now();
    if (now > gesture.lastT) {
      gesture.velocity = gesture.velocity * 0.6 + ((y - gesture.lastY) / (now - gesture.lastT)) * 0.4;
      gesture.lastY = y;
      gesture.lastT = now;
    }
    paint((page === 'wear' ? 1 : 0) - (y - gesture.y) / distance);
    return true;
  }

  function end() {
    const g = gesture;
    gesture = null;
    if (!g?.axis) return;
    const velocity = performance.now() - g.lastT > 90 ? 0 : g.velocity;
    if (velocity < -0.35) go('wear');
    else if (velocity > 0.35) go('graphs');
    else if (page === 'graphs') go(progress > 0.22 ? 'wear' : 'graphs');
    else go(progress < 0.78 ? 'graphs' : 'wear');
  }

  /* Graph page: fingers anywhere, the mouse only on the charts. */
  graphs.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    if (event.target.closest('button, a')) return;
    if (event.pointerType === 'mouse' && !event.target.closest('.chart-window')) return;
    begin(event.clientX, event.clientY);
  });
  graphs.addEventListener('pointermove', (event) => {
    if (event.isPrimary) move(event.clientX, event.clientY);
  });
  graphs.addEventListener('pointerup', end);
  graphs.addEventListener('pointercancel', end);

  /* Wear page: touch events, so a pull down at the top can win over scrolling. */
  wear.addEventListener('touchstart', (event) => {
    if (event.touches.length > 1 || event.target.closest('input')) gesture = null;
    else if (window.scrollY <= 0) begin(event.touches[0].clientX, event.touches[0].clientY);
  }, { passive: true });
  wear.addEventListener('touchmove', (event) => {
    if (move(event.touches[0].clientX, event.touches[0].clientY) && event.cancelable) event.preventDefault();
  }, { passive: false });
  wear.addEventListener('touchend', end);
  wear.addEventListener('touchcancel', end);

  return { go, get page() { return page; }, get moving() { return moving; } };
}
