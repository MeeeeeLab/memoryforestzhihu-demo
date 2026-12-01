// Each leaf grows from the same twig when a draft is reopened.
// Entries contain its centre and the point where its twig joins a larger limb.
const twigs = [
  [145, 125, 181, 159], [249, 113, 217, 140], [193, 80, 201, 114],
  [103, 86, 140, 119], [295, 72, 260, 106], [86, 157, 140, 173],
  [306, 150, 263, 165], [149, 42, 185, 76], [237, 34, 214, 71],
  [45, 116, 86, 143], [355, 111, 311, 139], [64, 55, 102, 81],
  [340, 43, 294, 66], [181, 11, 200, 43], [244, 169, 215, 180],
  [133, 185, 167, 190],
];
const ns = "http://www.w3.org/2000/svg";
const words = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("zh", { granularity: "word" }) : null;
const graphemes = words && new Intl.Segmenter(undefined, { granularity: "grapheme" });
const weakWord = /^(?:[我你他她它]们?|[我你他她它](?:们)?[在和与也都就还]|[里内边旁上下前后中外][刚才]|[住坐站躺靠落]在|以及|而且|然后|因为|所以|但是|时候)$/u;
// These complete phrases can be split across dictionary tokens by ICU.
const completePhrases = new Set([
  "河岸", "晚风", "那年夏天", "河岸边", "老屋里", "摇着蒲扇",
  "吹过来", "稻田里", "厨房里", "院子里",
]);
const leafTextWidth = 64;
const sourcePhrases = /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+(?:['’\u2010-](?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+)*|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*/gu;

function* chinesePhrases(phrase) {
  if (!words) {
    // Without a dictionary, keep the original Han span between separators.
    if ([...phrase].length >= 2 && !weakWord.test(phrase)) yield phrase;
    return;
  }
  const tokens = Array.from(words.segment(phrase), token => token.segment);
  for (let i = 0; i < tokens.length;) {
    let match = "";
    let end = i + 1;
    let candidate = "";
    for (let j = i; j < tokens.length && j < i + 4; j++) {
      candidate += tokens[j];
      if ([...candidate].length > 4) break;
      if (completePhrases.has(candidate)) {
        match = candidate;
        end = j + 1;
      }
    }
    const word = match || tokens[i];
    if ([...word].length >= 2 && !weakWord.test(word)) yield word;
    i = end;
  }
}

export function extractLeafExcerpts(source) {
  const fragments = [];
  for (const [phrase] of source.matchAll(sourcePhrases)) {
    const candidates = /^\p{Script=Han}/u.test(phrase) ? chinesePhrases(phrase) : [phrase];
    for (const candidate of candidates) {
      if (fragments.length === twigs.length) return { fragments, overflow: true };
      fragments.push(candidate);
    }
  }
  return { fragments, overflow: false };
}

function renderLeafLabel(label, text) {
  label.removeAttribute("textLength");
  label.style.removeProperty("font-size");
  label.textContent = text;
  const width = label.getComputedTextLength();
  if (width <= leafTextWidth) return;
  if (/^\p{Script=Han}+$/u.test(text)) {
    label.setAttribute("textLength", String(leafTextWidth));
    return;
  }
  const scale = leafTextWidth / width;
  // A small uniform size adjustment can keep a complete word such as well-being.
  if (scale >= 0.84) {
    const size = parseFloat(getComputedStyle(label).fontSize);
    label.style.fontSize = (size * scale) + "px";
    return;
  }
  const characters = graphemes
    ? Array.from(graphemes.segment(text), item => item.segment)
    : [...text];
  let prefixLength = 0;
  let upper = characters.length - 1;
  while (prefixLength < upper) {
    const middle = Math.ceil((prefixLength + upper) / 2);
    label.textContent = characters.slice(0, middle).join("") + "…";
    if (label.getComputedTextLength() <= leafTextWidth) prefixLength = middle;
    else upper = middle - 1;
  }
  label.textContent = characters.slice(0, prefixLength).join("") + "…";
}

export function bindCanopy(svg, field, overflowHint) {
  svg.innerHTML = `
    <defs>
      <linearGradient id="canopy-bark" x2=".86" y2=".25" gradientUnits="objectBoundingBox">
        <stop stop-color="#413e2e"/><stop offset=".45" stop-color="#b5a27b"/>
        <stop offset=".65" stop-color="#756d50"/><stop offset="1" stop-color="#c9b88b"/>
      </linearGradient>
      <linearGradient id="canopy-blade" x2=".8" y2="1">
        <stop stop-color="#6c7751"/><stop offset=".43" stop-color="#455d42"/><stop offset="1" stop-color="#233e34"/>
      </linearGradient>
      <g id="canopy-leaf-shape">
        <path d="M-39 6 Q-25 -14 -5 -14 Q17 -15 40 -6 Q25 10 7 14 Q-16 19 -39 6Z" fill="url(#canopy-blade)" stroke="#c2ae78" stroke-width=".9"/>
        <path d="M-38 6 Q0 2 38 -6 M-24 5l7 -11 M-8 3l9 -13 M10 0l9 -9 M-17 4l13 8 M2 2l9 6" fill="none" stroke="#d3c48e" opacity=".27" stroke-width=".8"/>
      </g>
    </defs>
    <g fill="url(#canopy-bark)" opacity=".85">
      <path d="M157 239Q183 233 186 210Q191 188 186 164Q180 138 161 115Q184 135 193 150Q201 133 200 111Q202 80 195 57L182 18Q198 48 204 72Q211 58 232 37Q217 57 208 82Q207 110 204 134Q219 117 249 98Q224 119 205 150Q197 172 200 192Q214 170 249 155Q218 173 201 201Q193 224 207 230L231 241Q202 234 191 233Q176 235 157 239Z"/>
      <path d="M192 203Q163 174 131 165Q93 159 64 136Q98 157 134 160Q161 165 191 191Z
               M185 157Q160 139 139 120Q116 100 92 72Q120 96 143 116Q160 130 185 149Z
               M204 143Q240 115 263 99Q290 78 306 51Q293 81 266 104Q234 125 204 149Z
               M205 189Q237 163 265 157Q307 149 335 119Q313 149 276 159Q240 168 205 196Z"/>
    </g>`;
  const labels = twigs.map(([x, y, jointX, jointY]) => {
    const direction = x < jointX ? -1 : 1;
    const stem = document.createElementNS(ns, "path");
    stem.setAttribute("d", `M${jointX} ${jointY} Q${jointX + direction * 7} ${y + 14} ${x - direction * 28} ${y + 4}`);
    stem.setAttribute("class", "mfp-canopy-twig");
    svg.append(stem);

    const group = document.createElementNS(ns, "g");
    group.setAttribute("transform", `translate(${x} ${y})`);
    group.setAttribute("class", "mfp-canopy-slot");
    const blade = document.createElementNS(ns, "use");
    blade.setAttribute("href", "#canopy-leaf-shape");
    blade.setAttribute("transform", `scale(${direction} 1)`);
    const label = document.createElementNS(ns, "text");
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("y", "5");
    label.setAttribute("lengthAdjust", "spacingAndGlyphs");
    group.append(blade, label);
    svg.append(group);
    return { group, label, text: "" };
  });
  function update() {
    const { fragments, overflow } = extractLeafExcerpts(field.value);
    overflowHint.hidden = !overflow;
    labels.forEach((entry, i) => {
      const text = fragments[i] || "";
      if (entry.text === text) return;
      entry.text = text;
      entry.group.classList.toggle("is-written", Boolean(text));
      renderLeafLabel(entry.label, text);
    });
  }
  field.addEventListener("input", event => { if (!event.isComposing) update(); });
  field.addEventListener("compositionend", update);
  document.fonts?.addEventListener("loadingdone", () => {
    if (svg.getClientRects().length) labels.forEach(({ label, text }) => renderLeafLabel(label, text));
  });
  return update;
}
