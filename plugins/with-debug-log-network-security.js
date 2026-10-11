const fs = require('node:fs/promises');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

const HOST = '192.168.3.167';
const RESOURCE = 'network_security_config';

module.exports = function withDebugLogNetworkSecurity(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) throw new Error('Android manifest has no application element.');
    application.$ ??= {};
    application.$['android:usesCleartextTraffic'] = 'false';
    application.$['android:networkSecurityConfig'] = `@xml/${RESOURCE}`;
    return modConfig;
  });

  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const resourceDirectory = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      const resourcePath = path.join(resourceDirectory, `${RESOURCE}.xml`);
      await fs.mkdir(resourceDirectory, { recursive: true });
      await fs.writeFile(resourcePath, `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n    <base-config cleartextTrafficPermitted="false" />\n    <domain-config cleartextTrafficPermitted="true">\n        <domain includeSubdomains="false">${HOST}</domain>\n    </domain-config>\n</network-security-config>\n`, 'utf8');
      return modConfig;
    },
  ]);
};
