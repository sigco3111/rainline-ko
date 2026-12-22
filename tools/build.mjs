// 用 Rollup + terser 打包成單一 dist/index.html
import { rollup } from 'rollup';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import { minify } from 'terser';
import fs from 'node:fs';
const bundle = await rollup({ input: 'src/main.js', plugins: [nodeResolve()], onwarn(w, warn) { if (w.code !== 'CIRCULAR_DEPENDENCY') warn(w); } });
let js = (await bundle.generate({ format: 'es', inlineDynamicImports: true })).output[0].code;
js = (await minify(js, { module: true, compress: { passes: 2 }, mangle: true })).code.replace(/<\/script/gi, '<\\/script');
let html = fs.readFileSync('index.html', 'utf8').replace(/\s*<script type="importmap">[\s\S]*?<\/script>/, '');
const font = fs.readFileSync('rainline-ko.woff').toString('base64');
html = html.replace('./rainline-ko.woff', () => 'data:font/woff;base64,' + font);
const tag = '<script type="module" src="./src/main.js"></script>';
if (!html.includes(tag)) throw new Error('index.html 缺少 main.js 標籤');
html = html.replace(tag, () => `<script type="module">\n${js}\n</script>`);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length / 1024).toFixed(0), 'KB');
