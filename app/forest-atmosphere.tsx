"use client";

import { useEffect, useRef } from "react";

// Fixed clearings keep the lights sparse and the initial server paint deterministic.
const clearings = [[16, 43], [39, 68], [53, 39], [61, 57], [72, 71], [79, 33], [86, 61], [93, 48]];

export default function ForestAtmosphere() {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = scene.current!;
    const hero = layer.parentElement!;
    const stories = hero.nextElementSibling?.querySelectorAll(".woodland-story");
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    const pointer = matchMedia("(hover: hover) and (pointer: fine)");
    let frame = 0;
    let x = 0;
    let y = 0;
    const paint = () => {
      layer.style.setProperty("--look-x", x.toFixed(3));
      layer.style.setProperty("--look-y", y.toFixed(3));
      frame = 0;
    };
    const move = (event: PointerEvent) => {
      if (!motion.matches || !pointer.matches || event.pointerType !== "mouse") return;
      const box = hero.getBoundingClientRect();
      x = (event.clientX - box.left) / box.width * 2 - 1;
      y = (event.clientY - box.top) / box.height * 2 - 1;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const reset = () => { x = 0; y = 0; cancelAnimationFrame(frame); paint(); };
    hero.addEventListener("pointermove", move);
    hero.addEventListener("pointerleave", reset);
    motion.addEventListener("change", reset);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target === hero) {
          layer.toggleAttribute("data-paused", !entry.isIntersecting);
        } else if (entry.isIntersecting) {
          entry.target.setAttribute("data-arrived", "");
          observer.unobserve(entry.target);
        }
      }
    });
    observer.observe(hero);
    stories?.forEach(story => observer.observe(story));
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", reset);
      motion.removeEventListener("change", reset);
    };
  }, []);

  return (
    <div className="woodland-atmosphere" ref={scene} aria-hidden="true">
      <div className="woodland-distance" />
      <div className="woodland-sun" />
      <div className="woodland-mist" />
      <div className="woodland-near">
        <div className="woodland-mist woodland-mist-near" />
        {clearings.map(([left, top], index) => (
          <i key={left} className="woodland-firefly" style={{
            left: left + "%", top: top + "%",
            animationDelay: -index * 2.7 + "s",
            animationDuration: 8 + (index * 3 % 7) + "s",
          }} />
        ))}
      </div>
    </div>
  );
}
