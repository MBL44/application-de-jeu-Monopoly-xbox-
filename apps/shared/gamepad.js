"use strict";

(() => {
  const FOCUSABLE_SELECTOR =
    "a[href], button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
  const STICK_THRESHOLD = 0.5;
  const REPEAT_FIRST_MS = 350;
  const REPEAT_NEXT_MS = 140;
  const TEXT_FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

  const state = {
    directions: new Set(),
    nextRepeat: 0,
    a: false,
    b: false,
  };

  const isTextEntry = (element) => element && TEXT_FIELDS.has(element.tagName);

  const isVisible = (element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && element.getClientRects().length > 0;
  };

  const focusables = () =>
    Array.from(document.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isVisible);

  const current = () => {
    const active = document.activeElement;
    return active && active.matches(FOCUSABLE_SELECTOR) ? active : null;
  };

  const syncRing = () => {
    document.querySelectorAll(".gamepad-focus").forEach((element) => {
      if (element !== document.activeElement) element.classList.remove("gamepad-focus");
    });
  };

  const focus = (element) => {
    if (!element) return;
    element.focus({ preventScroll: true });
    element.classList.add("gamepad-focus");
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const moveFocus = (direction) => {
    const vectors = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
    const from = current();
    if (!from) {
      focus(focusables()[0]);
      return;
    }
    const rect = from.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const [vx, vy] = vectors[direction];
    let best = null;
    let bestScore = Infinity;
    for (const candidate of focusables()) {
      if (candidate === from) continue;
      const candidateRect = candidate.getBoundingClientRect();
      const dx = candidateRect.left + candidateRect.width / 2 - cx;
      const dy = candidateRect.top + candidateRect.height / 2 - cy;
      const along = dx * vx + dy * vy;
      if (along <= 0) continue;
      const across = Math.abs(dx * vy - dy * vx);
      const score = along + across * 2;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (best) focus(best);
  };

  const activate = () => {
    const element = current();
    if (element && !isTextEntry(element)) element.click();
  };

  const goBack = () => {
    const element = current();
    if (!isTextEntry(element)) history.back();
  };

  const poll = (now) => {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find(Boolean);
    if (!pad) {
      state.directions = new Set();
      return;
    }
    const pressed = (index) => Boolean(pad.buttons[index] && pad.buttons[index].pressed);
    const axes = pad.axes || [];
    const held = new Set();
    if (pressed(14) || axes[0] < -STICK_THRESHOLD) held.add("left");
    if (pressed(15) || axes[0] > STICK_THRESHOLD) held.add("right");
    if (pressed(12) || axes[1] < -STICK_THRESHOLD) held.add("up");
    if (pressed(13) || axes[1] > STICK_THRESHOLD) held.add("down");
    for (const name of ["up", "down", "left", "right"]) {
      if (!held.has(name)) continue;
      if (!state.directions.has(name)) {
        moveFocus(name);
        state.nextRepeat = now + REPEAT_FIRST_MS;
      } else if (now >= state.nextRepeat) {
        moveFocus(name);
        state.nextRepeat = now + REPEAT_NEXT_MS;
      }
    }
    state.directions = held;
    const a = pressed(0);
    if (a && !state.a) activate();
    state.a = a;
    const b = pressed(1);
    if (b && !state.b) goBack();
    state.b = b;
    requestAnimationFrame(poll);
  };

  document.addEventListener("gamepadconnected", () => {
    requestAnimationFrame(poll);
  });

  document.addEventListener("focusin", syncRing);
})();
