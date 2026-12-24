// Slice 2: fail-closed release signing that survives
// `expo prebuild --clean`. The generated android/app/build.gradle
// template signs release builds with the debug key; this plugin
// rewrites it so release always uses the local release keystore
// (GOSTUDY_* properties from ~/.gradle/gradle.properties, never
// the repo) and any release task aborts before running when
// signing is not configured. Debug/Expo Go tasks are untouched.
// No secrets live here — only property names.
// Via the expo package so it resolves under pnpm's strict
// node_modules (same pattern as with-min-sdk.js).
const { withAppBuildGradle } = require("expo/config-plugins");

const GUARD_MARKER = "// Fail-closed release signing guard (with-release-signing)";

const RELEASE_SIGNING_CONFIG = `        release {
            // Local release signing. Credentials live only in
            // ~/.gradle/gradle.properties (never in the repo).
            if (project.hasProperty('GOSTUDY_STORE_FILE')) {
                storeFile file(GOSTUDY_STORE_FILE)
                storePassword GOSTUDY_STORE_PASSWORD
                keyAlias GOSTUDY_KEY_ALIAS
                keyPassword GOSTUDY_KEY_PASSWORD
            }
        }
`;

const GUARD = `
${GUARD_MARKER}: any task that builds/packages a release
// variant requires all GOSTUDY_* properties and an existing
// keystore file. The error names missing properties only.
gradle.taskGraph.whenReady { graph ->
    def releaseTasks = graph.allTasks.findAll { task ->
        task.name ==~ /(?i).*(assemble|bundle|package|install|sign).*release.*/
    }
    if (!releaseTasks.isEmpty()) {
        def required = ['GOSTUDY_STORE_FILE', 'GOSTUDY_STORE_PASSWORD', 'GOSTUDY_KEY_ALIAS', 'GOSTUDY_KEY_PASSWORD']
        def missing = required.findAll { name ->
            !project.hasProperty(name) || project.property(name).toString().trim().isEmpty()
        }
        if (!missing.isEmpty()) {
            throw new GradleException(
                "Release signing is not configured (missing: \${missing.join(', ')}). " +
                "Set them in ~/.gradle/gradle.properties; release builds never fall back to the debug key."
            )
        }
        if (!file(GOSTUDY_STORE_FILE).exists()) {
            throw new GradleException(
                "Release keystore file from GOSTUDY_STORE_FILE does not exist. " +
                "Release builds never fall back to the debug key."
            )
        }
    }
}
`;

function transform(contents) {
  let out = contents;
  // 1. Release signing config (credentials from gradle.properties).
  if (!out.includes("GOSTUDY_STORE_FILE")) {
    out = out.replace(
      "    signingConfigs {\n        debug {",
      `    signingConfigs {\n${RELEASE_SIGNING_CONFIG}        debug {`,
    );
  }
  // 2. Release build type never falls back to the debug key.
  out = out.replace(
    /(buildTypes \{[\s\S]*?\n        release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
    "$1signingConfig signingConfigs.release",
  );
  out = out.replace(
    /signingConfig project\.hasProperty\('GOSTUDY_STORE_FILE'\) \? signingConfigs\.release : signingConfigs\.debug/,
    "signingConfig signingConfigs.release",
  );
  // 3. Fail-closed guard before the dependencies block.
  if (!out.includes(GUARD_MARKER)) {
    out = out.replace("\ndependencies {", `\n${GUARD}\ndependencies {`);
  }
  return out;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = transform(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.transform = transform;
