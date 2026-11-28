#!/usr/bin/env node
/**
 * Spacing, type, radius and shadows come from the tokens of src/styles/tokens.css (F19.10, D-108: «que todos los
 * paddings sean uniformes»; F19.11, G9). This check fails on a raw value in those properties of any stylesheet of the
 * front:
 * - padding*, margin*, gap, row-gap, column-gap: only var(--…) tokens, 0, auto, percentages and 1 px (a hairline
 *   nudge, like the margin: -1px of the visually hidden pattern);
 * - font-size: only var(--text-…), inherit, a percentage or a keyword;
 * - border-radius*: only var(--radius-…), 0, a percentage or 1 px;
 * - box-shadow, text-shadow: only the shadow tokens tokens.css defines (--shadow-…, --glow-…: three elevations, the
 *   accent glow and the lines drawn with box-shadow), alone or several separated by commas, or none;
 * - the widths of every @media query, and of every matchMedia('…') of a component: only the breakpoints tokens.css
 *   lists (--bp-…, in px; LAY-5). A container query (@container) answers to its component's own width: not checked.
 * It reads every .css under src/ (tokens.css defines the tokens, so it is skipped) and the inline `styles` of the
 * components (.ts). A documented exception carries `tokens-exception: <why>` in a comment on its line or the line
 * above. Run by `npm run lint` (so by `npm run verify`, the local gate and CI), after its own cases (--self-test).
 * Usage: node scripts/check-tokens.mjs [--self-test] [files…]   (no files: all of src/)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set([join(ROOT, 'src/styles/tokens.css')]);

const SPACING =
  /^(padding|margin)(-(top|right|bottom|left|inline|block|inline-start|inline-end|block-start|block-end))?$|^(row-|column-)?gap$/;
const RADIUS = /^border(-(top|bottom|start|end)-(left|right|start|end))?-radius$/;
const SHADOW = /^(box|text)-shadow$/;
const KEYWORDS = new Set(['none', 'inherit', 'initial', 'unset', 'revert', 'revert-layer']);
const TOKENS = readFileSync(join(ROOT, 'src/styles/tokens.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);
/** The shadow tokens: the --shadow-… and --glow-… custom properties src/styles/tokens.css defines. */
const SHADOW_TOKENS = new Set(
  [...TOKENS.matchAll(/(--(?:shadow|glow)-[\w-]+)\s*:/g)].map((match) => match[1]),
);
/** The breakpoints: the --bp-… custom properties src/styles/tokens.css defines, in px (LAY-5). */
const BREAKPOINTS = new Set(
  [...TOKENS.matchAll(/--bp-[\w-]+\s*:\s*(\d+)px/g)].map((match) => Number(match[1])),
);
const BREAKPOINT_LIST = [...BREAKPOINTS].sort((a, b) => a - b).join(', ');
/** A number with a unit (px, em, rem, any viewport or container unit…): only % is not a length here. */
const LENGTH = /(^|[^\w.-])(-?\d*\.?\d+)([a-z]+)\b/gi;

function files(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...files(path));
    else if (/\.(css|ts)$/.test(name) && !/\.spec\.ts$|\.d\.ts$/.test(name)) found.push(path);
  }
  return found;
}

/** A value split at its top-level commas (not the ones inside parentheses). */
function layers(value) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < value.length; at += 1) {
    if (value[at] === '(') depth += 1;
    else if (value[at] === ')') depth -= 1;
    else if (value[at] === ',' && depth === 0) {
      parts.push(value.slice(start, at).trim());
      start = at + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

/** The layers of a shadow that are not a shadow token of tokens.css; empty when it is fine. */
function literalShadows(value) {
  const bare = value.replace(/\s*!important\s*$/i, '').trim();
  if (KEYWORDS.has(bare.toLowerCase())) return [];
  return layers(bare)
    .filter((layer) => {
      const token = /^var\(\s*(--[\w-]+)\s*\)$/.exec(layer);
      return !token || !SHADOW_TOKENS.has(token[1]);
    })
    .map((layer) => layer.replace(/\s+/g, ' '));
}

/** The raw values a declaration may not use (lengths, or literal shadow layers); empty when it is fine. */
export function offending(property, value) {
  const name = property.toLowerCase();
  if (SHADOW.test(name)) return literalShadows(value);
  const kind = SPACING.test(name)
    ? 'spacing'
    : name === 'font-size'
      ? 'font-size'
      : RADIUS.test(name)
        ? 'radius'
        : null;
  if (!kind) return [];
  const bad = [];
  for (const match of value.matchAll(LENGTH)) {
    const number = Math.abs(parseFloat(match[2]));
    if (number === 0) continue;
    if (kind !== 'font-size' && match[3] === 'px' && number === 1) continue;
    bad.push(`${match[2]}${match[3]}`);
  }
  return bad;
}

/**
 * The CSS a file holds, as [offset, text] chunks: a stylesheet whole, or the inline `styles` of a component (each
 * template literal after `styles:`, also `styles: [\`…\`, \`…\`]`).
 */
function sources(text, isTs) {
  if (!isTs) return [[0, text]];
  const chunks = [];
  const start = /styles\s*:\s*\[?/g;
  for (let match = start.exec(text); match; match = start.exec(text)) {
    let at = match.index + match[0].length;
    // One or more template literals separated by commas, up to the closing bracket.
    for (;;) {
      while (/[\s,]/.test(text[at] ?? '')) at += 1;
      if (text[at] !== '`') break;
      const close = text.indexOf('`', at + 1);
      if (close < 0) break;
      chunks.push([at + 1, text.slice(at + 1, close)]);
      at = close + 1;
    }
  }
  return chunks;
}

/**
 * Declarations of the CSS (a value may span lines; comments do not count): [offset, property, value]. Custom
 * properties (--name) define tokens and are skipped.
 */
function declarations(css) {
  const blanked = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  const found = [];
  const declaration = /(^|[{;\s])([a-zA-Z-]+)\s*:\s*([^;{}]+?)\s*(?=;|}|$)/g;
  for (let match = declaration.exec(blanked); match; match = declaration.exec(blanked)) {
    const property = match[2];
    // A selector with a pseudo-class («a:hover {») is followed by a brace, not a declaration end.
    const after = blanked.slice(match.index + match[0].length).trimStart()[0];
    if (property.startsWith('--') || after === '{') continue;
    found.push([match.index + match[1].length, property, match[3]]);
  }
  return found;
}

/** Comments blanked out, so the offsets of the rest do not move. */
function blank(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
}

/** The widths of a media query that are not a breakpoint (a width in any unit but px is never one). */
function offBreakpoints(query) {
  const bad = [];
  for (const match of query.matchAll(/(-?\d*\.?\d+)([a-z]+)\b/gi)) {
    if (match[2] !== 'px' || !BREAKPOINTS.has(Number(match[1]))) bad.push(`${match[1]}${match[2]}`);
  }
  return bad;
}

/**
 * The media queries of a file, as [offset, query]: each @media of its CSS (a stylesheet, or a component's inline
 * styles) and each matchMedia('…') of a component.
 */
function mediaQueries(text, isTs) {
  const found = [];
  for (const [base, css] of sources(text, isTs)) {
    for (const match of blank(css).matchAll(/@media\s+([^{;]+)\{/g))
      found.push([base + match.index, `@media ${match[1].trim()}`]);
  }
  if (isTs) {
    for (const match of blank(text).matchAll(/matchMedia\??\.?\(\s*(['"`])([^'"`]*)\1/g))
      found.push([match.index, `matchMedia ${match[2].trim()}`]);
  }
  return found;
}

/** Problems of one file's text, as «line: property: value (raw …)» or «line: @media … (not a breakpoint …)». */
export function checkText(text, isTs) {
  const lines = text.split('\n');
  const lineOf = (offset) => text.slice(0, offset).split('\n').length - 1;
  const excepted = (index) =>
    /tokens-exception:\s*\S/.test(`${lines[index]}\n${index > 0 ? lines[index - 1] : ''}`);
  const problems = [];
  for (const [offset, query] of mediaQueries(text, isTs)) {
    const bad = offBreakpoints(query.replace(/^\S+\s/, ''));
    const index = lineOf(offset);
    if (!bad.length || excepted(index)) continue;
    problems.push(
      `${index + 1}: ${query} (not a breakpoint: ${bad.join(', ')}; use ${BREAKPOINT_LIST} px)`,
    );
  }
  for (const [base, css] of sources(text, isTs)) {
    for (const [offset, property, value] of declarations(css)) {
      const bad = offending(property, value);
      if (!bad.length) continue;
      const index = lineOf(base + offset);
      if (excepted(index)) continue;
      const what = SHADOW.test(property.toLowerCase()) ? 'not a shadow token' : 'raw';
      problems.push(
        `${index + 1}: ${property}: ${value.replace(/\s+/g, ' ').trim()} (${what} ${bad.join(', ')})`,
      );
    }
  }
  return problems;
}

/** The check's own cases: what it must reject and what it must let through. */
function selfTest() {
  const cases = [
    ['a { padding: 10px; }', false, 1],
    ['a {\n  padding: var(--space-3) var(--card-pad);\n}', false, 0],
    ['a {\n  margin: -1px;\n  gap: 0;\n  margin: 0 auto;\n}', false, 0],
    ['a {\n  gap: 6px 8px;\n}', false, 1],
    ['a {\n  font-size: calc(12px + var(--font-size-increase));\n}', false, 1],
    ['a {\n  font-size: var(--text-sm);\n  border-radius: 50%;\n}', false, 0],
    ['a {\n  border-radius: 14px;\n  border-top-left-radius: 7px;\n}', false, 2],
    ['a {\n  padding: 0.5em;\n}', false, 1],
    ['a {\n  /* tokens-exception: the native control */\n  padding: 3px;\n}', false, 0],
    ['a {\n  --peek: 28px;\n  width: 28px;\n  top: 14px;\n}', false, 0],
    ['@Component({\n  styles: `\n    a {\n      padding: 6px;\n    }\n  `,\n})', true, 1],
    ['const css = "padding: 6px;";', true, 0],
    ['a {\n  padding:\n    10px\n    var(--space-2);\n}', false, 1],
    ['@Component({ styles: `a { padding: 6px; }` })', true, 1],
    ['@Component({\n  styles: [`a { gap: 0; }`, `b { margin: 3dvh; }`],\n})', true, 1],
    ['a {\n  height: 100dvh;\n  padding-block: 2svh;\n}', false, 1],
    ['a:hover,\nb:focus-visible {\n  margin: 0;\n}', false, 0],
    ['a { padding: var(--space-0-5) var(--text-2xs); }', false, 0],
    ['a { box-shadow: 0 3px 10px #3510440a; }', false, 1],
    ['a {\n  box-shadow: var(--shadow-1);\n  text-shadow: none;\n}', false, 0],
    ['a {\n  box-shadow: var(--shadow-2), var(--glow-accent);\n}', false, 0],
    [
      'a {\n  box-shadow:\n    var(--shadow-3),\n    0 0 32px rgba(165, 55, 255, 0.12);\n}',
      false,
      1,
    ],
    ['a {\n  box-shadow: var(--shadow-card);\n  text-shadow: 0 1px 2px #000;\n}', false, 2],
    ['a {\n  box-shadow: none !important;\n  transition: box-shadow 0.2s ease;\n}', false, 0],
    ['@Component({ styles: `a { box-shadow: 0 0 0 1px red; }` })', true, 1],
    [
      'a {\n  /* tokens-exception: the native control */\n  box-shadow: inset 0 1px 0 #fff;\n}',
      false,
      0,
    ],
    ['@media (max-width: 700px) {\n  a { color: red; }\n}', false, 1],
    [
      '@media (max-width: 560px) and (pointer: coarse) {\n}\n@media (width < 1440px) {\n}',
      false,
      0,
    ],
    ['@media (min-width: 1601px) {\n}\n@media (max-width: 40em) {\n}', false, 2],
    ['@media (prefers-reduced-motion: reduce) {\n}\n@container (max-width: 180px) {\n}', false, 0],
    ['/* @media (max-width: 700px) { */\na { color: red; }', false, 0],
    ['/* tokens-exception: the print layout */\n@media (max-width: 700px) {\n}', false, 0],
    ["const phone = window.matchMedia('(max-width: 600px)');", true, 1],
    ["const phone = view?.matchMedia?.('(max-width: 560px)');", true, 0],
    ['@Component({ styles: `@media (max-width: 900px) { a { color: red; } }` })', true, 1],
  ];
  const failed = cases.filter(([text, isTs, count]) => checkText(text, isTs).length !== count);
  if (failed.length) {
    console.error(`check-tokens: ${failed.length} self-test case(s) failed:`);
    for (const [text] of failed) console.error(`  ${JSON.stringify(text)}`);
    process.exit(1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) selfTest();
  const named = args.filter((arg) => !arg.startsWith('--'));
  const paths = named.length
    ? named.map((arg) => resolve(process.cwd(), arg))
    : files(join(ROOT, 'src'));
  const problems = [];
  for (const path of paths) {
    if (SKIP.has(path)) continue;
    for (const problem of checkText(readFileSync(path, 'utf8'), path.endsWith('.ts')))
      problems.push(`${relative(ROOT, path)}:${problem}`);
  }
  if (problems.length) {
    console.error(
      `check-tokens: ${problems.length} raw length(s), literal shadow(s) or width(s) off the breakpoints; use ` +
        'the tokens of src/styles/tokens.css (or add `tokens-exception: <why>` in a comment):',
    );
    for (const problem of problems) console.error(`  ${problem}`);
    process.exit(1);
  }
  console.log(
    `check-tokens: ${paths.length} files, no raw spacing, font size, radius or shadow; ` +
      `media widths only ${BREAKPOINT_LIST} px`,
  );
}
