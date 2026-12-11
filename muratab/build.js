'use strict';
/**
 * Builds the standalone prototype: the whole app (back end + UI) in ONE html file
 * that runs in any browser with no server. Data is kept in that browser.
 *
 *   npm run build  ->  dist/muratab.html            (open directly in a browser)
 *                      dist/muratab.artifact.html   (body-only variant for embedding)
 *                      dist/muratab-preview.html    (team preview: setup skipped, demo data, team bar)
 */
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = __dirname;
const swap = { crypto: 'web/crypto-browser.js', storage: 'web/storage-browser.js' };

const swapNodeModules = {
  name: 'swap-node-modules',
  setup(build) {
    build.onResolve({ filter: /^\.\/(crypto|storage)(\.js)?$/ }, (args) => {
      if (!args.importer.startsWith(path.join(root, 'src'))) return undefined;
      const name = args.path.replace(/^\.\//, '').replace(/\.js$/, '');
      return { path: path.join(root, swap[name]) };
    });
  },
};

async function main() {
  const result = await esbuild.build({
    entryPoints: [path.join(root, 'web/standalone.js')],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    plugins: [swapNodeModules],
    logLevel: 'warning',
  });
  const engine = result.outputFiles[0].text;
  const read = (f) => fs.readFileSync(path.join(root, 'public', f), 'utf8');
  const html = read('index.html');
  const css = read('styles.css');
  const safe = (js) => js.replace(/<\/script/gi, '<\\/script');

  const head = html.slice(html.indexOf('<head>') + 6, html.indexOf('</head>'))
    .replace('<link rel="stylesheet" href="styles.css" />', () => `<style>\n${css}</style>`);
  const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'))
    // (function replacers: the code contains `$'`-style sequences that string replacement would expand)
    .replace(/<script src="([\w-]+\.js)"><\/script>/g, (m, file, offset, all) => {
      const first = all.indexOf('<script src=') === offset;
      return `${first ? `<script>${safe(engine)}</script>\n  ` : ''}<script>\n${safe(read(file))}</script>`;
    });

  fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist/muratab.html'), `<!doctype html>\n<html lang="en">\n<head>${head}</head>\n<body>${body}</body>\n</html>\n`);

  // Body-only variant: the host page supplies <!doctype>, <html>, <head> and <body>.
  const keep = head.split('\n').filter((l) => /<title>|<meta name="claude|fonts\.g|<style>/.test(l) || !/<meta|<link/.test(l)).join('\n');
  fs.writeFileSync(path.join(root, 'dist/muratab.artifact.html'), `${keep}\n${body}\n`);

  // Team preview: same app, opens on the filled-in sample restaurant with setup skipped.
  const flag = '<script>window.MURATAB_PREVIEW = true;</script>\n  ';
  const pBody = body.replace('<script>', () => `${flag}<script>`);
  const pHead = head.replace('<title>Muratab</title>', '<title>Muratab Team Preview</title>');
  const pKeep = keep.replace('<title>Muratab</title>', '<title>Muratab Team Preview</title>');
  fs.writeFileSync(path.join(root, 'dist/muratab-preview.html'), `<!doctype html>\n<html lang="en">\n<head>${pHead}</head>\n<body>${pBody}</body>\n</html>\n`);
  fs.writeFileSync(path.join(root, 'dist/muratab-preview.artifact.html'), `${pKeep}\n${pBody}\n`);

  const kb = (f) => `${Math.round(fs.statSync(path.join(root, f)).size / 1024)} KB`;
  console.log(`Built dist/muratab.html (${kb('dist/muratab.html')}), dist/muratab-preview.html and their .artifact.html variants`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
