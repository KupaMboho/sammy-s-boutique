const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");
const path = require("node:path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");

const config = getDefaultConfig(projectRoot);

// This is a pnpm workspace: Metro must watch the workspace root, not just this
// app's directory, to see changes in @sammys/* packages.
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
// pnpm packages are symlinks (e.g. @sammys/core -> packages/core), and each package's
// OWN dependencies live inside ITS node_modules (e.g. expo-router's own
// @expo/metro-runtime, or bcryptjs under @sammys/core) — not under either path above.
// Ordinary hierarchical lookup (Metro's default) already walks up from each
// symlink-resolved real location and finds these; the two lines above are only a
// fallback for the rare case a workspace package isn't found by that walk.
// disableHierarchicalLookup must stay OFF here — it was tried and broke exactly
// this class of resolution (a nested package's own dependency).
config.resolver.unstable_enableSymlinks = true;
// The workspace root hoists a *different* major version of react (apps/admin
// depends on react@19, apps/pos on react@18 — both real, both intentional).
// Metro's hierarchical lookup, walking up from a hoisted package like
// react-native-css-interop, was resolving the wrong (root, v19) copy —
// producing two live React instances in one bundle and breaking hooks
// ("Cannot read property 'useContext' of null"). extraNodeModules only
// engages as a fallback when normal resolution *fails* — since "react"
// always resolves successfully (just to the wrong copy), it never
// kicked in. resolveRequest runs for every request and can force a
// redirect even when the default resolution would otherwise succeed.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "react" || moduleName.startsWith("react/")) {
    return {
      type: "sourceFile",
      filePath: require.resolve(moduleName, { paths: [projectRoot] }),
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};
// @sammys/ui's package.json exposes a "./tokens" subpath via "exports" (so both this
// app and apps/admin import the exact same tokens.ts) — Metro doesn't resolve
// package.json "exports" maps by default in this Metro version.
config.resolver.unstable_enablePackageExports = true;

module.exports = withNativeWind(config, { input: "./global.css" });
