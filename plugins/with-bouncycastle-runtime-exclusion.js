const { withAppBuildGradle } = require('@expo/config-plugins');

const MARKER = '// Keep the newer Bouncy Castle artifacts from Kadb at runtime.';

module.exports = function withBouncyCastleRuntimeExclusion(config) {
  return withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'groovy') {
      throw new Error('The Bouncy Castle Gradle plugin only supports Groovy app build files.');
    }

    const { contents } = modConfig.modResults;
    if (contents.includes(MARKER)) return modConfig;

    const dependencyBlock = 'dependencies {';
    if (!contents.includes(dependencyBlock)) {
      throw new Error('Could not find the Android app dependencies block.');
    }

    modConfig.modResults.contents = contents.replace(
      dependencyBlock,
      `${MARKER}\nconfigurations.configureEach {\n  if (name.endsWith('RuntimeClasspath')) {\n    exclude group: 'org.bouncycastle', module: 'bcprov-jdk15to18'\n    exclude group: 'org.bouncycastle', module: 'bcutil-jdk15to18'\n  }\n}\n\n${dependencyBlock}`,
    );

    return modConfig;
  });
};
