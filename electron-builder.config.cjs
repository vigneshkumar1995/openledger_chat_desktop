/** Installers for macOS, Windows and Linux. Signing details come from the environment (docs/DESKTOP_RELEASE_GUIDE.md). */
const notarize = Boolean(process.env.APPLE_TEAM_ID);

module.exports = {
  appId: "ai.heyopen.desktop",
  productName: "HeyOpen",
  copyright: "Copyright © HeyOpen",
  directories: { output: "release", buildResources: "build" },
  files: ["out/app/**/*", "package.json", "!**/*.map"],
  asar: true,
  npmRebuild: false,
  protocols: [{ name: "HeyOpen", schemes: ["heyopen"] }],
  publish: process.env.HEYOPEN_UPDATE_URL ? [{ provider: "generic", url: process.env.HEYOPEN_UPDATE_URL }] : null,
  /* Turn off the ways an installed copy could be made to run other code. */
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
  },
  mac: {
    category: "public.app-category.productivity",
    icon: "build/icon.png",
    target: [{ target: "dmg", arch: ["arm64", "x64"] }, { target: "zip", arch: ["arm64", "x64"] }],
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: "build/entitlements.mac.plist",
    entitlementsInherit: "build/entitlements.mac.plist",
    extendInfo: { NSMicrophoneUsageDescription: "HeyOpen uses the microphone when you dictate a message or start a voice chat." },
    notarize,
  },
  win: { icon: "build/icon.png", target: [{ target: "nsis", arch: ["x64", "arm64"] }] },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
  linux: { icon: "build/icon.png", category: "Network;Chat", executableName: "heyopen", syncDesktopName: true, maintainer: "HeyOpen <support@heyopen.ai>", target: [{ target: "AppImage", arch: ["x64"] }, { target: "deb", arch: ["x64"] }] },
};
