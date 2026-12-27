const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

const NO_TRACKING = "apply from: '../../modules/cobra-voice/android/no-tracking.gradle'";

// Voices and audiobooks are hundreds of megabytes and can be made again, so they stay out of
// Android's backups. The rules are in modules/cobra-voice/android/src/main/res/xml.
const withoutBackups = (config) =>
  withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:fullBackupContent'] = '@xml/cobra_backup';
    app.$['android:dataExtractionRules'] = '@xml/cobra_backup_rules';
    return cfg;
  });

// The app puts the native libraries together, so the change to Google's has to happen there too.
const withoutTracking = (config) =>
  withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(NO_TRACKING)) cfg.modResults.contents += `\n${NO_TRACKING}\n`;
    return cfg;
  });

module.exports = (config) => withoutTracking(withoutBackups(config));
