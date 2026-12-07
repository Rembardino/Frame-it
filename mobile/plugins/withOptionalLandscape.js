const { withAndroidManifest } = require('expo/config-plugins');

// Keep the game's landscape layout without making landscape-capable hardware
// an installation requirement inferred by Google Play from screenOrientation.
module.exports = function withOptionalLandscape(config) {
  return withAndroidManifest(config, config => {
    const manifest = config.modResults.manifest;
    const name = 'android.hardware.screen.landscape';
    const features = manifest['uses-feature'] ?? [];
    const existing = features.find(feature => feature.$?.['android:name'] === name);
    manifest['uses-feature'] = [
      ...features.filter(feature => feature.$?.['android:name'] !== name),
      { $: { ...existing?.$, 'android:name': name, 'android:required': 'false' } },
    ];
    return config;
  });
};
