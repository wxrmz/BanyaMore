const DESIGN_WIDTH = 1903;
const RANGE_MIN = 1280;
const RANGE_MAX = DESIGN_WIDTH - 1;
const RANGE = `(min-width: ${RANGE_MIN}px) and (max-width: ${RANGE_MAX}px)`;
const SCOPE = ':where(:has(.site-page))';

const BOOST = 1.14;
const BOOST_WIDTH = 1440;
const SLOPE = ((1 - (BOOST_WIDTH / DESIGN_WIDTH) * BOOST) / (DESIGN_WIDTH - BOOST_WIDTH)).toFixed(7);
const UNIT = `calc(1px - (${DESIGN_WIDTH}px - 100vw) * ${SLOPE})`;

function parseMedia(params) {
  if (/,|\bnot\b|\bonly\b|\bprint\b/.test(params)) return null;
  const parts = params.split(/\s+and\s+/).map((part) => part.trim()).filter(Boolean);
  const media = { min: [], max: [], other: [] };
  for (const part of parts) {
    const width = part.match(/^\((min|max)-width:\s*(\d+(?:\.\d+)?)px\)$/);
    if (width) {
      media[width[1]].push(Number(width[2]));
    } else if (part === 'screen' || part === 'all') {
      continue;
    } else {
      media.other.push(part);
    }
  }
  return media;
}

function mediaChain(rule) {
  const chain = [];
  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
    if (node.type !== 'atrule' || node.name !== 'media') return null;
    const media = parseMedia(node.params);
    if (!media) return null;
    chain.push(media);
  }
  return chain;
}

function appliesAtDesignWidth(chain) {
  return chain.every(
    (media) => media.min.every((v) => v <= DESIGN_WIDTH) && media.max.every((v) => v >= DESIGN_WIDTH),
  );
}

function scalePx(value) {
  if (/url\(|["']/.test(value)) return value;
  return value
    .replace(/(^|[^\w.#-])(-?\d*\.?\d+)px\b/g, (match, before, number) =>
      Math.abs(Number(number)) <= 1 ? match : `${before}calc(${number} * var(--u))`,
    )
    .replace(/(^|[^\w.#-])(-?\d*\.?\d+)rem\b/g, (match, before, number) =>
      `${before}calc(${Number((Number(number) * 16).toFixed(3))} * var(--u))`,
    );
}

function scaleClampVw(value) {
  let result = '';
  let index = 0;
  while (index < value.length) {
    const start = value.indexOf('clamp(', index);
    if (start === -1) {
      result += value.slice(index);
      break;
    }
    let depth = 0;
    let end = start + 5;
    for (; end < value.length; end += 1) {
      if (value[end] === '(') depth += 1;
      if (value[end] === ')' && --depth === 0) break;
    }
    const inner = value
      .slice(start, end + 1)
      .replace(/(^|[^\w.#-])(-?\d*\.?\d+)vw\b/g, (match, before, number) =>
        `${before}calc(${(Number(number) * DESIGN_WIDTH / 100).toFixed(2)} * var(--u))`,
      );
    result += value.slice(index, start) + inner;
    index = end + 1;
  }
  return result;
}

function scopeSelector(selector) {
  if (selector.includes('::view-transition')) return null;
  const lead = selector.match(/^(html|:root)((?:\[[^\]]*\]|:not\([^)]*\)|\.[\w-]+)*)/);
  if (lead) return lead[0] + SCOPE + selector.slice(lead[0].length);
  return `:where(html:has(.site-page)) ${selector}`;
}

function isElementOnly(selectors) {
  return selectors.every((selector) => !/[.#]/.test(selector) && !/^(html|:root)\[/.test(selector));
}

const LENGTH_PROPS = new Set([
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'top', 'right', 'bottom', 'left', 'inset',
  'gap', 'row-gap', 'column-gap', 'flex', 'flex-basis',
  'grid-template-columns', 'grid-template-rows', 'grid-auto-columns', 'grid-auto-rows',
  'font-size', 'line-height', 'letter-spacing',
  'transform', 'translate', 'scale',
  'border-radius', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-left-radius', 'border-bottom-right-radius',
]);

function isSizeDecl(decl) {
  return LENGTH_PROPS.has(decl.prop) || decl.prop.startsWith('--') || /\dpx\b/.test(decl.value);
}

module.exports = () => ({
  postcssPlugin: 'macbook-scale',
  Once(root, { postcss }) {
    const runs = [];

    root.walkRules((rule) => {
      const chain = mediaChain(rule);
      if (!chain || !appliesAtDesignWidth(chain) || isElementOnly(rule.selectors)) return;

      const selectors = rule.selectors.map(scopeSelector).filter(Boolean);
      if (selectors.length === 0) return;

      const copy = rule.clone({ selectors });
      copy.walkDecls((decl) => {
        if (isSizeDecl(decl)) {
          decl.value = scaleClampVw(scalePx(decl.value));
        } else {
          decl.remove();
        }
      });
      copy.walkComments((comment) => comment.remove());
      if (!copy.nodes.length) return;

      const other = chain.flatMap((media) => media.other).join(' and ');
      const last = runs[runs.length - 1];
      if (last && last.other === other) {
        last.rules.push(copy);
      } else {
        runs.push({ other, rules: [copy] });
      }
    });

    root.walkAtRules('media', (atRule) => {
      const media = parseMedia(atRule.params);
      if (!media || (media.min.includes(RANGE_MIN) && media.max.includes(RANGE_MAX))) return;
      const cut = media.max.some((v) => v >= RANGE_MIN && v < DESIGN_WIDTH);
      if (cut) {
        atRule.params = atRule.params.replace(
          /\(max-width:\s*(\d+(?:\.\d+)?)px\)/g,
          (match, value) => (Number(value) >= RANGE_MIN && Number(value) < DESIGN_WIDTH ? `(max-width: ${RANGE_MIN - 1}px)` : match),
        );
      }
    });

    const base = postcss.atRule({ name: 'media', params: RANGE });
    base.append(
      postcss.rule({
        selector: 'html:has(.site-page)',
        nodes: [
          postcss.decl({ prop: '--u-page', value: UNIT }),
          postcss.decl({ prop: '--u', value: 'var(--u-page)' }),
          postcss.decl({ prop: 'font-size', value: 'calc(16 * var(--u))' }),
        ],
      }),
    );
    root.append(base);

    for (const run of runs) {
      const atRule = postcss.atRule({ name: 'media', params: run.other ? `${RANGE} and ${run.other}` : RANGE });
      atRule.append(run.rules);
      root.append(atRule);
    }
  },
});

module.exports.postcss = true;
