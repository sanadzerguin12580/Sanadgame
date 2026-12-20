// Metro configuration for the monorepo: the mobile app consumes the shared
// package from ../shared (built to ../shared/dist by `npm run build` there).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, '..', 'shared');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [sharedRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
config.resolver.extraNodeModules = {
  '@chat/shared': sharedRoot,
};
config.resolver.sourceExts = Array.from(new Set([...config.resolver.sourceExts, 'cjs', 'mjs']));

module.exports = config;
