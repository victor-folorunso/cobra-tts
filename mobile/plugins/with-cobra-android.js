const { withAndroidManifest } = require('expo/config-plugins');

// Voices and audiobooks are hundreds of megabytes and can be made again, so they stay out of
// Android's backups. The rules are in modules/cobra-voice/android/src/main/res/xml.
module.exports = (config) =>
  withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application[0];
    app.$['android:fullBackupContent'] = '@xml/cobra_backup';
    app.$['android:dataExtractionRules'] = '@xml/cobra_backup_rules';
    return cfg;
  });
