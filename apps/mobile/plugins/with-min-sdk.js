// Stage 9 (D15): Android 10+ (API 29). app.json's android.minSdkVersion
// is not applied by prebuild on SDK 58 without expo-build-properties;
// this local config plugin pins it in the generated app build.gradle so
// every future prebuild keeps the floor. No new dependency.
// Via the expo package so it resolves under pnpm's strict node_modules
// (@expo/config-plugins itself is only a transitive dependency).
const { withAppBuildGradle } = require("expo/config-plugins");

module.exports = function withMinSdk(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.replace(
      "minSdkVersion rootProject.ext.minSdkVersion",
      "minSdkVersion 29",
    );
    return cfg;
  });
};
