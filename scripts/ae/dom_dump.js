// Measures the static layout of index.html (GSAP removed, so no transforms) for the AE rebuild.
// usage: node dom_dump.js <page.html> <out.json>
const path = require("path");
const fs = require("fs");
const puppeteer = require(process.env.PPTR);

(async () => {
  const [page_html, out] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, args: ["--allow-file-access-from-files"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1920 });
  await page.goto("file:///" + page_html.replace(/\\/g, "/"), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const data = await page.evaluate(() => {
    const R = (r) => [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 100) / 100);
    // baseline of Outfit relative to the top of a text range, per px of font size
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;left:0;top:0;font:800 100px Outfit;line-height:normal;white-space:nowrap";
    probe.innerHTML = 'Hg<i style="display:inline-block;width:0;height:0;vertical-align:baseline"></i>';
    document.body.appendChild(probe);
    const rg = document.createRange(); rg.selectNodeContents(probe.firstChild);
    const tr = rg.getBoundingClientRect(), mk = probe.querySelector("i").getBoundingClientRect();
    const metrics = { base: (mk.top - tr.top) / 100, height: tr.height / 100 };
    probe.remove();

    function style(el) {
      const c = getComputedStyle(el);
      return {
        bg: c.backgroundColor, bgimg: c.backgroundImage, radius: c.borderTopLeftRadius, bw: c.borderTopWidth, bc: c.borderTopColor,
        bstyle: c.borderTopStyle, color: c.color, fs: c.fontSize, fw: c.fontWeight, ff: c.fontFamily, ls: c.letterSpacing, ta: c.textAlign,
        op: c.opacity, z: c.zIndex, of: c.objectFit, shadow: c.boxShadow, tshadow: c.textShadow, blend: c.mixBlendMode,
        overflow: c.overflow, origin: c.transformOrigin, display: c.display, inlineOpacity: el.style.opacity,
      };
    }
    function node(el) {
      const n = { id: el.id || "", tag: el.tagName.toLowerCase(), cls: el.getAttribute("class") || "", box: R(el.getBoundingClientRect()), cs: style(el), attrs: {}, kids: [], texts: [] };
      for (const a of ["data-start", "data-duration", "data-media-start", "data-playback-rate", "src", "data-track-index"]) if (el.hasAttribute(a)) n.attrs[a] = el.getAttribute(a);
      if (n.tag === "svg") {
        n.svg = { viewBox: el.getAttribute("viewBox"), shapes: [] };
        for (const s of el.querySelectorAll("path,polygon,line,circle,rect")) {
          const c = getComputedStyle(s);
          n.svg.shapes.push({ tag: s.tagName, id: s.id || "", d: s.getAttribute("d"), points: s.getAttribute("points"), fill: c.fill, stroke: c.stroke, sw: c.strokeWidth, cap: c.strokeLinecap });
        }
        return n;
      }
      for (const ch of el.childNodes) {
        if (ch.nodeType === 3) {
          const t = ch.textContent.replace(/\s+/g, " ");
          if (!t.trim()) continue;
          const rg = document.createRange(); rg.selectNodeContents(ch);
          const box = R(rg.getBoundingClientRect());
          // baseline: wrap the text with a zero-size baseline marker (one inline item either way, so layout does not move)
          const sp = document.createElement("span"); const mk = document.createElement("i");
          mk.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
          ch.parentNode.insertBefore(sp, ch); sp.appendChild(ch); sp.appendChild(mk);
          const base = mk.getBoundingClientRect().top;
          sp.parentNode.insertBefore(ch, sp); sp.remove();
          n.texts.push({ t: ch.textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim(), raw: ch.textContent, box, base, order: n.kids.length });
        } else if (ch.nodeType === 1) n.kids.push(node(ch));
      }
      return n;
    }
    const root = document.getElementById("root");
    const top = [];
    for (const el of root.children) {
      if (el.id === "cam" || el.id === "caps" || el.tagName === "AUDIO") continue;
      top.push(node(el));
    }
    // caption groups: positions of each group (normal / low / dark)
    const caps = [];
    for (const g of document.querySelectorAll("#caps .capg")) {
      const ws = [];
      for (const w of g.querySelectorAll(".cw")) {
        const mk = document.createElement("i"); mk.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
        w.appendChild(mk); const base = mk.getBoundingClientRect().top; mk.remove();
        ws.push({ id: w.id, t: w.textContent, k: w.classList.contains("k"), box: R(w.getBoundingClientRect()), base, color: getComputedStyle(w).color, tshadow: getComputedStyle(w).textShadow });
      }
      caps.push({ id: g.id, cls: g.getAttribute("class"), start: +g.dataset.start, dur: +g.dataset.duration, box: R(g.getBoundingClientRect()), words: ws, fs: getComputedStyle(g.querySelector(".cw")).fontSize });
    }
    return { metrics, top, caps };
  });
  fs.writeFileSync(out, JSON.stringify(data));
  await browser.close();
  console.log("dumped", out, data.top.length, "elements", data.caps.length, "caption groups", JSON.stringify(data.metrics));
})();
