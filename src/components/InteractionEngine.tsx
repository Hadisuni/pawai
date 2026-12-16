'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// Scroll reveal only. Elements marked [data-r] start hidden in CSS and get
// `.vis` once they enter the viewport; anything already on screen at load
// is shown at once (`.instant`) so first paint never waits on an animation.
// The custom cursor, particles, glow, parallax, magnetic buttons and tilt
// cards that used to live here were removed in the unslop redesign.
export default function InteractionEngine() {
  const pathname = usePathname();

  useEffect(() => {
    const revealBound = new WeakSet<Element>();

    const revObs = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('vis'); revObs.unobserve(e.target); }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -36px 0px' });

    function bindReveal(el: Element) {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight + 60) {
        el.classList.add('instant', 'vis');
        requestAnimationFrame(() => el.classList.remove('instant'));
      } else {
        revObs.observe(el);
      }
    }

    // `root` itself is included in matches (not just descendants) so a mutation-added
    // node that itself has [data-r] gets caught, not only its children.
    function matchesIncludingSelf(root: Document | Element, selector: string): Element[] {
      const found = Array.from(root.querySelectorAll(selector));
      if (root instanceof Element && root.matches(selector)) found.push(root);
      return found;
    }

    function scan(root: Document | Element) {
      matchesIncludingSelf(root, '[data-r]').forEach((el) => {
        if (revealBound.has(el)) return;
        revealBound.add(el);
        bindReveal(el);
      });
    }

    scan(document);

    const mutObs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType !== Node.ELEMENT_NODE) return;
          scan(node as Element);
        });
      }
    });
    mutObs.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutObs.disconnect();
      revObs.disconnect();
    };
  }, [pathname]);

  return null;
}
