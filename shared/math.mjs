import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
// Deliberately exclude HTML, URL, image, and dynamic package-loading commands.
const processor = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams', 'newcommand'], maxBuffer: 12000, maxMacros: 1000,
    formatError: (_jax, error) => { throw error; } }),
  OutputJax: new SVG({ fontCache: 'none' }),
});
const cache = new Map();
// Use the same TeX vocabulary as the renderer when a command such as
// \bar could also be parsed as a JSON backspace followed by "ar".
export function isMathCommand(name) {
  const handlers = processor.inputJax[0].parseOptions.handlers;
  return handlers.get('macro').contains(name) || handlers.get('delimiter').contains('\\' + name);
}
export function renderMath(latex, display = false) {
  if (!latex?.trim() || latex.length > 12000) throw new Error('公式为空或过长');
  if (/\\(?:href|url|style|class|cssId|html\w*|require|includegraphics)\b/.test(latex)) throw new Error('公式包含不支持的命令');
  const key = `${display}:${latex}`;
  if (cache.has(key)) return cache.get(key);
  processor.inputJax[0].parseOptions.tags.reset();
  let container;
  try { container = processor.convert(latex, { display, em: 16, ex: 8, containerWidth: 700 }); }
  catch (error) {
    // TeX accepts a prime followed by a power as A'^{-1}. Only retry that
    // equivalent spelling after a double exponent error. Keep both marks,
    // preserve the author's source, and never guess how to group x^a^b.
    if (error.id !== 'DoubleExponent') throw error;
    const primed = latex.replace(/(?<!\\)\^\s*(?:\\prime|\{\s*\\prime\s*\})(?=\s*\^)/g, "'");
    if (primed === latex) throw error;
    return renderMath(primed, display);
  }
  const svg = adaptor.firstChild(container);
  const result = { svg: adaptor.outerHTML(svg), width: parseFloat(adaptor.getAttribute(svg, 'width')), height: parseFloat(adaptor.getAttribute(svg, 'height')),
    depth: Math.max(0, -(parseFloat(adaptor.getStyle(svg, 'vertical-align')) || 0)) };
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}

export { mathText, parseMath, mathifyNode } from './math-syntax.mjs';
