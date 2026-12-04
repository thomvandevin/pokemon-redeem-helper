import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const NAME = 'pokemon-redeem-helper';
const REPOSITORY = `https://github.com/thomvandevin/${NAME}`;
const DIST_URL = `https://raw.githubusercontent.com/thomvandevin/${NAME}/main/dist`;
const PX_PER_REM = 16;

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

const metadata = `// ==UserScript==
// @name         Pokémon TCG Live redeem helper
// @namespace    ${REPOSITORY}
// @version      ${version}
// @description  Submits each Pokémon TCG Live code you scan on redeem.tcg.pokemon.com and presses Redeem after every 10.
// @author       thomvandevin
// @license      MIT
// @homepageURL  ${REPOSITORY}
// @supportURL   ${REPOSITORY}/issues
// @updateURL    ${DIST_URL}/${NAME}.meta.js
// @downloadURL  ${DIST_URL}/${NAME}.user.js
// @match        https://redeem.tcg.pokemon.com/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==
`;

function compilePanelCss() {
  mkdirSync('.build', { recursive: true });
  execFileSync('node_modules/.bin/tailwindcss', ['-i', 'src/panel.css', '-o', '.build/panel.css', '--minify'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const css = readFileSync('.build/panel.css', 'utf8');

  // The redeem site sets its root font size to 10px, which would shrink every rem-based HeroUI and Tailwind size.
  const pxCss = css.replace(/(-?\d*\.?\d+)rem\b/g, (_, value) => `${Number((value * PX_PER_REM).toFixed(3))}px`);

  const propertyRules = pxCss.match(/@property\s+[^{]+\{[^}]*\}/g) ?? [];
  return {
    panelCss: propertyRules.reduce((rest, rule) => rest.replace(rule, ''), pxCss),
    propertyCss: propertyRules.join(''),
  };
}

function licenseNotices() {
  const notice = (title, path) => `${title}\n\n${readFileSync(path, 'utf8').trim()}`;
  const notices = [
    notice('The panel styles include compiled CSS from HeroUI (@heroui/styles).', 'node_modules/@heroui/styles/LICENSE'),
    notice('The panel styles include compiled CSS from Tailwind CSS (tailwindcss).', 'node_modules/tailwindcss/LICENSE'),
  ];
  return `\n/*\n${notices.join('\n\n----------------------------------------\n\n').replaceAll('*/', '* /')}\n*/\n`;
}

const { panelCss, propertyCss } = compilePanelCss();

const bundle = await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  target: ['safari15', 'chrome100', 'firefox100'],
  charset: 'utf8',
  legalComments: 'none',
  write: false,
  define: {
    __PANEL_CSS__: JSON.stringify(panelCss),
    __PROPERTY_CSS__: JSON.stringify(propertyCss),
  },
});

mkdirSync('dist', { recursive: true });
writeFileSync(`dist/${NAME}.user.js`, `${metadata}\n${bundle.outputFiles[0].text}${licenseNotices()}`);
writeFileSync(`dist/${NAME}.meta.js`, metadata);

console.log(`Built ${NAME} ${version}: dist/${NAME}.user.js`);
