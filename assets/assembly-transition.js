const duration = 850;

export function createAssemblyTransition() {
  let from = 0;
  let to = 0;
  let start = 0;
  let span = 0;

  function sample(now) {
    const progress = span ? Math.min(1, Math.max(0, (now - start) / span)) : 1;
    const eased = progress * progress * (3 - 2 * progress);
    return from + (to - from) * eased;
  }

  return {
    sample,
    move(value, animate) {
      const now = performance.now();
      from = sample(now);
      to = value;
      start = now;
      span = animate ? duration : 0;
    },
  };
}

export function reserveScrollGutters(canvas) {
  canvas.addEventListener('wheel', event => {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const side = Math.min(72, rect.width * .09);
    const bottom = Math.min(52, rect.height * .10);
    if (x < side || x > rect.width - side || y > rect.height - bottom) {
      event.stopImmediatePropagation();
    }
  }, { capture: true, passive: true });
}
