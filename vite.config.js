import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// base './' so the build runs from any static path (tunnel, share, GitHub Pages under /<repo>/).
// The offline service worker gets the exact list of built files, so the first visit caches everything.
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const publicDir = path.resolve('public'), files = [];
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
      const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(path.relative(publicDir, p).split(path.sep).join('/'));
    });
    walk(publicDir);
    const assets = ['./', ...Object.keys(bundle), ...files].filter(f => f !== 'sw.js');
    const version = crypto.createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0, 12);
    const source = fs.readFileSync(path.resolve('src/sw.js'), 'utf8')
      .replace('__ASSETS__', JSON.stringify(assets)).replace('__VERSION__', JSON.stringify(version));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

export default { base: './', plugins: [serviceWorker()] };
