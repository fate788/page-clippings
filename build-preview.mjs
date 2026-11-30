import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const text = file => readFile(new URL(file, import.meta.url), 'utf8');
const [html, css, app, model] = await Promise.all([
  text('web/index.html'), text('web/styles.css'), text('web/app.mjs'), text('extension/lib/model.mjs'),
]);

const asModule = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
const dependencies = '../extension/lib/model.mjs';
if (!app.includes(dependencies)) throw new Error('找不到摘录模型的导入语句');
const bundled = asModule(app.replace(dependencies, asModule(model)));
const policy = "default-src 'none'; script-src data:; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
const output = html.replace('<head>', `<head>\n  <meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${css}\n</style>`)
  .replace('<script type="module" src="app.mjs"></script>', () => `<script type="module" src="${bundled}"></script>`);
const target = resolve(process.argv[2] ?? 'dist/index.html');
await mkdir(dirname(target), { recursive: true });
await writeFile(target, output, 'utf8');
console.log('已生成 ' + target);
