import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
const root = resolve('kolyan-app');
const source = 'https://raw.githubusercontent.com/Gosha812/-/668255ab5ef614a78684f3893c222da2786560cd/kolyan-studio/';
const manifest = [
  {
    "path": ".gitignore",
    "sha": "a11151c45209084468e9da3a1284d742ced7a914"
  },
  {
    "path": "README.md",
    "sha": "3a9a02c7a720409f6c83e46b5faec7c73dee1a45"
  },
  {
    "path": "build.mjs",
    "sha": "9cd24e98f7dc9c05acf509d7c128a5a7ebc953c3"
  },
  {
    "path": "package-lock.json",
    "sha": "c5d9e19a807f5c502dfdd4bf4a52001e2b57ba36"
  },
  {
    "path": "package.json",
    "sha": "e2afbbd59ab9622fd8ac3a0afdbdf373cdf20360"
  },
  {
    "path": "public/admin.html",
    "sha": "4bbd8d8c659a7a4587da303dd7dc965d74196008"
  },
  {
    "path": "public/admin.js",
    "sha": "b0659bcf78a2e5acf470c6021aef11267e036562"
  },
  {
    "path": "public/app.js",
    "sha": "287946ffc032aa0db238ca84baf50ec547043839"
  },
  {
    "path": "public/assets/OFL-Manrope.txt",
    "sha": "e271172a9ed0cddc895aabb6509f1c7d880b492d"
  },
  {
    "path": "public/assets/OFL-Unbounded.txt",
    "sha": "1c7db28325aa3a1e8bd8978ef1d760daf3bb357b"
  },
  {
    "path": "public/assets/favicon.svg",
    "sha": "57bc5380b98970c3d0f5e501eee0a42cade5c901"
  },
  {
    "path": "public/assets/font-0.woff",
    "sha": "eac75488cf8bc26cf61d01cb1da9d7d405e909d7"
  },
  {
    "path": "public/assets/font-1.woff",
    "sha": "40d01f6e6fe5a42f01132e50fcf71530c8342ba9"
  },
  {
    "path": "public/assets/font-2.woff",
    "sha": "cf0d17fd20f437c818e32246b71e1cffe34af9c6"
  },
  {
    "path": "public/assets/font-3.woff",
    "sha": "f1aaf34495ae9d5ecf0d6805adc1e71ab7a63418"
  },
  {
    "path": "public/assets/font-4.woff",
    "sha": "9b727534747f8e43f0250974ef2baffb714e3e6f"
  },
  {
    "path": "public/assets/font-5.woff",
    "sha": "2b57e03e8d50b0ff5faddba845f825bc129ee3ea"
  },
  {
    "path": "public/assets/font-6.woff",
    "sha": "c49aa138a3202d00e89ec8fe7c5d65a73dfb2156"
  },
  {
    "path": "public/assets/font-7.woff",
    "sha": "8593c42353655a6bf45de395d37d9266f4cbddb7"
  },
  {
    "path": "public/assets/font-8.woff",
    "sha": "ac09abc8896e9dc3650d520af56f48ae76f32f93"
  },
  {
    "path": "public/assets/fonts.css",
    "sha": "a8e3215676514a0bdf7c209910e7b5448ba84ed8"
  },
  {
    "path": "public/index.html",
    "sha": "d46539ea49562a9f2d44a65a5d9518f0950e22e0"
  },
  {
    "path": "public/style.css",
    "sha": "078e44ee6cfab078f987a96dcf0b314636e7d9ee"
  },
  {
    "path": "render.yaml",
    "sha": "f97b97a67d8ac7beb099364ba0d1c4e4ad04b860"
  },
  {
    "path": "server.mjs",
    "sha": "ca872bfde1ba5f48e2141890112458019990361f"
  },
  {
    "path": "store.mjs",
    "sha": "786219fe4a538a3f782a2a304333cb19a82183a6"
  },
  {
    "path": "test/server.test.mjs",
    "sha": "87f01452e0d396917e6eb990c7b7b0027e7de08e"
  }
];
await mkdir(root, { recursive: true });
let index = 0;
async function worker() {
  while (index < manifest.length) {
    const file = manifest[index++];
    const path = resolve(root, file.path);
    if (!path.startsWith(root + sep)) throw new Error('Invalid source path');
    const response = await fetch(source + file.path, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Source download failed: ' + file.path + ' (HTTP ' + response.status + ')');
    const bytes = Buffer.from(await response.arrayBuffer());
    const sha = createHash('sha1').update('blob ' + bytes.length).update(Buffer.from([0])).update(bytes).digest('hex');
    if (sha !== file.sha) throw new Error('Source integrity check failed: ' + file.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
console.log('Verified and prepared ' + manifest.length + ' studio source files.');
