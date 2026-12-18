import { useLayoutEffect, useRef } from "react";

// Distances are in card pitches, so resizing preserves both the order and the current phase.
function wrap(distance: number, count: number) {
  return distance - Math.round(distance / count) * count;
}

export function useGalleryMotion(initialIndex: number) {
  const gallery = useRef<HTMLElement>(null);
  const move = useRef<(direction: number) => void>(() => {});

  useLayoutEffect(() => {
    const root = gallery.current;
    const strip = root?.querySelector<HTMLElement>(".work-strip");
    const cards = Array.from(strip?.querySelectorAll<HTMLButtonElement>(".work-card") ?? []);
    const first = cards[0];
    if (!root || !strip || !first) return;

    const controller = new AbortController();
    const { signal } = controller;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let position = initialIndex;
    let pitch = 1;
    let speed = 0;
    let hovered = root.matches(":hover");
    let focused = false;
    let inspected: HTMLButtonElement | null = null;
    let visible = false;
    let resumeAt = performance.now() + 750;
    let frame = 0;
    let lastTime = 0;
    let wheelTimer = 0;
    let slide: { start: number; from: number; to: number } | null = null;
    let drag: { id: number; x: number; y: number; from: number } | null = null;

    function paint() {
      // The furthest card switches sides outside the clip, with no clones or scroll reset.
      cards.forEach((card, index) => {
        const x = wrap(index - position, cards.length) * pitch;
        card.style.transform = `translate3d(${x}px, 0, 0)`;
      });
    }

    function schedule() {
      if (!frame && visible && !document.hidden) {
        lastTime = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    function tick(now: number) {
      frame = 0;
      const elapsed = Math.max(0, Math.min(now - lastTime, 50));
      lastTime = now;
      if (!visible || document.hidden || drag || wheelTimer) return;

      if (slide) {
        const t = Math.min(1, Math.max(0, (now - slide.start) / 460));
        position = slide.from + (slide.to - slide.from) * (1 - (1 - t) ** 4);
        if (t === 1) slide = null;
      } else {
        if (reduced.matches) return;
        const paused = hovered || focused || inspected !== null;
        if (paused && speed === 0) return;
        if (now < resumeAt) {
          frame = requestAnimationFrame(tick);
          return;
        }
        // Exponential easing keeps the same acceleration on 60 and 120 Hz displays.
        const target = paused ? 0 : Math.min(36, pitch / 9);
        speed += (target - speed) * (1 - Math.exp(-elapsed / (paused ? 50 : 240)));
        if (paused && speed < 0.25) speed = 0;
        position += (speed * elapsed) / (1000 * pitch);
      }
      paint();
      frame = requestAnimationFrame(tick);
    }

    function interrupt() {
      clearTimeout(wheelTimer);
      wheelTimer = 0;
      slide = null;
      speed = 0;
    }

    function select(index: number) {
      interrupt();
      const start = performance.now();
      resumeAt = start + 1800;
      if (reduced.matches || !visible) {
        position = index;
        paint();
      } else {
        slide = { start, from: position, to: index };
        schedule();
      }
    }
    function dismiss() {
      if (!inspected) return;
      inspected.removeAttribute("data-open");
      inspected = null;
      schedule();
    }
    move.current = (direction) => {
      dismiss();
      select(Math.round(slide?.to ?? position) + direction);
    };

    // A touch previews the references and centers even a partially visible card.
    // The next tap goes through to the same action as a mouse or keyboard click.
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (inspected && event.target instanceof Node && !inspected.contains(event.target))
          dismiss();
      },
      { signal, capture: true },
    );
    strip.addEventListener(
      "click",
      (event) => {
        if (!event.detail || !root.hasAttribute("data-touch")) return;
        const card =
          event.target instanceof Element
            ? event.target.closest<HTMLButtonElement>(".work-card")
            : null;
        if (!card || card === inspected) return;
        event.stopPropagation();
        inspected = card;
        card.setAttribute("data-open", "");
        select(position + wrap(cards.indexOf(card) - position, cards.length));
      },
      { signal, capture: true },
    );

    root.addEventListener(
      "pointerenter",
      (event) => {
        hovered = event.pointerType === "mouse";
        root.toggleAttribute("data-touch", !hovered);
      },
      { signal },
    );
    root.addEventListener(
      "pointerleave",
      () => {
        hovered = false;
        schedule();
      },
      { signal },
    );
    root.addEventListener(
      "focusin",
      (event) => {
        const card = event.target;
        if (!(card instanceof HTMLElement) || !card.matches(":focus-visible")) return;
        dismiss();
        focused = true;
        if (card.dataset.index !== undefined) {
          select(position + wrap(Number(card.dataset.index) - position, cards.length));
        }
      },
      { signal },
    );
    root.addEventListener(
      "focusout",
      () => {
        focused = false;
        schedule();
      },
      { signal },
    );
    root.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        focused = true;
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        const index = event.target instanceof HTMLElement ? event.target.dataset.index : undefined;
        if (index === undefined) move.current(direction);
        else
          cards[(Number(index) + direction + cards.length) % cards.length]?.focus({
            preventScroll: true,
          });
      },
      { signal },
    );

    strip.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        root.toggleAttribute("data-touch", event.pointerType !== "mouse");
        interrupt();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: position };
      },
      { signal },
    );
    strip.addEventListener(
      "pointermove",
      (event) => {
        if (!drag || drag.id !== event.pointerId) return;
        const delta = drag.x - event.clientX;
        if (!strip.dataset.dragging) {
          if (Math.abs(delta) < Math.max(6, Math.abs(event.clientY - drag.y))) return;
          dismiss();
          strip.setPointerCapture(event.pointerId);
          strip.dataset.dragging = "true";
        }
        position = drag.from + delta / pitch;
        paint();
      },
      { signal },
    );

    function release(event: PointerEvent) {
      if (drag?.id !== event.pointerId || !strip) return;
      const delta = position - drag.from;
      const start = drag.from;
      drag = null;
      if (strip.dataset.dragging) {
        delete strip.dataset.dragging;
        // A short swipe advances to the next center even between two cards.
        let target = Math.round(position);
        if (delta * pitch > 40) target = Math.max(target, Math.floor(start) + 1);
        if (delta * pitch < -40) target = Math.min(target, Math.ceil(start) - 1);
        select(target);
      } else {
        resumeAt = performance.now() + 1000;
        schedule();
      }
    }
    window.addEventListener("pointerup", release, { signal });
    window.addEventListener("pointercancel", release, { signal });
    strip.addEventListener(
      "wheel",
      (event) => {
        if (drag || event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
        event.preventDefault();
        dismiss();
        interrupt();
        position += event.deltaX / pitch;
        paint();
        wheelTimer = window.setTimeout(() => select(Math.round(position)), 140);
      },
      { passive: false, signal },
    );

    const measure = () => {
      pitch = first.getBoundingClientRect().width * (1 + 26 / 540);
      paint();
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(first);
    const viewport = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      if (visible) schedule();
      else dismiss();
    });
    viewport.observe(strip);
    const captions = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.toggleAttribute("data-partial", entry.intersectionRatio < 0.94);
        }
      },
      { root: strip, threshold: 0.94 },
    );
    for (const card of cards) captions.observe(card);

    reduced.addEventListener(
      "change",
      () => {
        if (reduced.matches) select(Math.round(slide?.to ?? position));
        else schedule();
      },
      { signal },
    );
    document.addEventListener("visibilitychange", schedule, { signal });
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);
      clearTimeout(wheelTimer);
      resize.disconnect();
      viewport.disconnect();
      captions.disconnect();
    };
  }, [initialIndex]);

  return { gallery, step: (direction: number) => move.current(direction) };
}
