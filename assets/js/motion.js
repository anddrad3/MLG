/* Genie-like transition; never waits on an animation before navigating. */
(() => {
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function enter(el) {
    if (!el || reduced() || !el.animate) return;
    el.animate(
      [
        {
          opacity: 0,
          transform: "perspective(1000px) translateY(70px) scale(.86,.32)",
          clipPath: "polygon(38% 0,62% 0,100% 100%,0 100%)",
        },
        {
          opacity: 1,
          transform: "perspective(1000px) translateY(-3px) scale(1.01)",
          clipPath: "polygon(0 0,100% 0,100% 100%,0 100%)",
        },
        { opacity: 1, transform: "none", clipPath: "none" },
      ],
      { duration: 520, easing: "cubic-bezier(.2,.75,.25,1)", fill: "none" },
    );
  }
  async function leave(el) {
    if (!el || reduced() || !el.animate) return;
    try {
      await el.animate(
        [
          {
            opacity: 1,
            transform: "none",
            clipPath: "polygon(0 0,100% 0,100% 100%,0 100%)",
          },
          {
            opacity: 0.3,
            transform: "translateY(90px) scale(.7,.12)",
            clipPath: "polygon(42% 0,58% 0,100% 100%,0 100%)",
          },
          { opacity: 0, transform: "translateY(100px) scale(.1,0)" },
        ],
        { duration: 380, easing: "cubic-bezier(.6,0,.8,.3)" },
      ).finished;
    } catch {}
  }
  window.MLGMotion = { enter, leave };
  document.addEventListener("DOMContentLoaded", () => {
    if (!document.startViewTransition)
      enter(
        document.querySelector(
          "#home-screen,#app-page,.admin-intro,#main-app-container",
        ),
      );
  });
  // Browser tab changes cannot animate another tab; animate the returning document.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden)
      enter(
        document.querySelector(
          "#home-screen,#app-page,.admin-intro,#main-app-container",
        ),
      );
  });
})();
