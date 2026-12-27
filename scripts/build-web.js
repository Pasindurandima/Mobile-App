// Builds the web app into dist/.
// Expo puts the icon and text fonts in dist/assets/node_modules, but Netlify skips folders with that name
// when a folder is uploaded, which would leave the app without icons. So the folder is renamed after the build.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');

for (const key of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY']) {
  if (process.env.NETLIFY && !process.env[key]) {
    console.error(`Missing ${key}. Add it to the environment variables of the Netlify project.`);
    process.exit(1);
  }
}

execSync('npx expo export --platform web', { stdio: 'inherit', cwd: root });

const from = path.join(dist, 'assets', 'node_modules');
if (fs.existsSync(from)) {
  fs.renameSync(from, path.join(dist, 'assets', 'vendor'));
  for (const entry of fs.readdirSync(dist, { recursive: true })) {
    const file = path.join(dist, entry);
    if (!/\.(js|html|css|json)$/.test(file) || !fs.statSync(file).isFile()) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('assets/node_modules/')) {
      fs.writeFileSync(file, text.replaceAll('assets/node_modules/', 'assets/vendor/'));
    }
  }
}
// The fonts the app really uses (see app/_layout.tsx). The other Inter weights are exported but never loaded.
const usedFont = /(Inter_(400Regular|500Medium|600SemiBold|700Bold|800ExtraBold)|Ionicons)\.[0-9a-f]+\.ttf$/;
const allFiles = fs.readdirSync(dist, { recursive: true })
  .map((entry) => String(entry).split(path.sep).join('/'))
  .filter((rel) => fs.statSync(path.join(dist, rel)).isFile());

// Ask for the fonts at the same time as the code, instead of after it has started.
const indexFile = path.join(dist, 'index.html');
const fonts = allFiles.filter((rel) => rel.startsWith('assets/') && usedFont.test(rel));
const preload = fonts.map((rel) => `<link rel="preload" href="/${rel}" as="font" type="font/ttf" crossorigin>`).join('');
fs.writeFileSync(indexFile, fs.readFileSync(indexFile, 'utf8').replace('</head>', preload + '</head>'));

// Fill in the service worker's file list. Its version comes from the file names, which change when the code does.
const swFile = path.join(dist, 'sw.js');
if (fs.existsSync(swFile)) {
  // The app's code, icons and used fonts. Other files are kept the first time they are used.
  const files = ['/index.html', '/manifest.json', ...fonts.map((rel) => '/' + rel)];
  for (const rel of allFiles) {
    if (/^(_expo|icons)\//.test(rel) && !rel.endsWith('.map')) files.push('/' + rel);
  }
  files.sort();
  const hash = require('crypto').createHash('sha256');
  hash.update(files.join('\n'));
  hash.update(fs.readFileSync(indexFile));
  const sw = fs.readFileSync(swFile, 'utf8')
    .replace('__VERSION__', hash.digest('hex').slice(0, 12))
    .replace('__FILES__', JSON.stringify(files));
  fs.writeFileSync(swFile, sw);
  console.log(`Service worker: ${files.length} files saved for offline start.`);
}
console.log('Web app is ready in dist/');
