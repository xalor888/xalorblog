#!/usr/bin/env python3
"""Measure Xalorblog responsive layout, image CLS risk, and typography."""

import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright


BASE = "http://127.0.0.1:15173"

UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/159.0.0.0 Safari/537.36"
)
WIDTHS = (320, 390, 768, 1440)
VIEWPORTS = {320: (320, 760), 390: (390, 844), 768: (768, 1024), 1440: (1440, 900)}


def main():
    global BASE
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--base", default=BASE)
    args = parser.parse_args()
    BASE = args.base
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    results = {"base": BASE, "browser": "Chromium (Playwright)", "runs": []}
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        )
        context = browser.new_context(
            viewport={"width": VIEWPORTS[390][0], "height": VIEWPORTS[390][1]},
            reduced_motion="reduce",
            user_agent=UA,
        )
        page = context.new_page()
        # The local backend's PoW gate signs METHOD|path; Vite's dev proxy
        # preserves that path, but the browser's HeadlessChrome UA is also on
        # the anti-bot list. Override the UA while leaving Chromium's runtime.
        page.add_init_script(
            "Object.defineProperty(navigator, 'webdriver', {get: () => false});"
        )
        for width in WIDTHS:
            page.set_viewport_size({"width": VIEWPORTS[width][0], "height": VIEWPORTS[width][1]})
            for path, label in (
                ("/", "home"),
                ("/#/articles", "articles"),
                ("/#/archive", "archive"),
                ("/#/links", "links"),
            ):
                page.goto(BASE + path, wait_until="networkidle")
                page.wait_for_timeout(2500)
                data = page.evaluate(
                    """() => {
                      const vw = innerWidth;
                      const overflow = [];
                      document.querySelectorAll('body *').forEach(el => {
                        const r = el.getBoundingClientRect();
                        if (r.width > 0 && (r.right > vw + .5 || r.left < -.5)) {
                          const s = getComputedStyle(el);
                          if (s.position === 'fixed' && s.visibility === 'hidden') return;
                          if (el.closest('.hp-field') || el.classList.contains('hp-field')) return;
                          if (el.classList.contains('hero-bg')) return;
                          // 筛选 chip 位于自己的横向滚动容器内：这是有意的局部滚动，
                          // 且 documentElement.scrollWidth === innerWidth（无整页溢出）。
                          if (el.closest('.chips')) return;
                          if (s.clipPath === 'inset(50%)' || s.clip === 'rect(0px, 0px, 0px, 0px)') return;
                          overflow.push({tag: el.tagName.toLowerCase(), cls: typeof el.className === 'string' ? el.className.slice(0, 80) : '',
                            left: Math.round(r.left), right: Math.round(r.right), text: (el.textContent || '').trim().slice(0, 40)});
                        }
                      });
                      const visible = el => {
                        let n = el;
                        while (n && n.nodeType === 1) {
                          const s = getComputedStyle(n);
                          if (s.display === 'none' || s.visibility === 'hidden') return false;
                          n = n.parentElement;
                        }
                        return true;
                      };
                      const imgs = [...document.images].filter(i => visible(i) && i.getBoundingClientRect().width > 2).map(i => ({
                        src: i.currentSrc || i.src, w: i.getAttribute('width'), h: i.getAttribute('height'),
                        naturalW: i.naturalWidth, naturalH: i.naturalHeight,
                        displayW: Math.round(i.getBoundingClientRect().width),
                        displayH: Math.round(i.getBoundingClientRect().height)
                      }));
                      return {
                        innerWidth: vw,
                        docScrollWidth: document.documentElement.scrollWidth,
                        bodyScrollWidth: document.body.scrollWidth,
                        overflow: overflow.slice(0, 15),
                        overflowCount: overflow.length,
                        imgs,
                        fonts: [...document.fonts].map(f => ({family: f.family, status: f.status})).slice(0, 10)
                      };
                    }"""
                )
                data.update({"width": width, "path": path, "label": label})
                results["runs"].append(data)
                page.screenshot(path=str(out / f"{label}-{width}.png"), full_page=True, animations="disabled")
        browser.close()
    (out / "measure.json").write_text(json.dumps(results, indent=2, ensure_ascii=False))
    print(json.dumps(results, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
