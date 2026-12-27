// Metro (the bundler) settings. Default Expo config, plus one change to make the web app smaller.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// zod re-exports all of its language packs (about 250) from one file. The app only uses English,
// so that file is swapped for one that has English alone.
const zodLocales = path.join(__dirname, 'src/lib/zodLocales.js');
const resolveDefault = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '../locales/index.js' && /[\\/]zod[\\/]v4[\\/]/.test(context.originModulePath)) {
    return { type: 'sourceFile', filePath: zodLocales };
  }
  return (resolveDefault ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
