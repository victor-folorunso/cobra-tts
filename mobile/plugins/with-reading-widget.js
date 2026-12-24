/* global __dirname */
const fs = require('fs');
const path = require('path');
const { IOSConfig, withFinalizedMod } = require('expo/config-plugins');

// expo-widgets makes the widget's Xcode target, but its widgets cannot play audio: their buttons
// never reach the app. So Cobra's own widget (mobile/widget) takes the place of the generated one,
// and the button's intent goes into the app too, which is where iOS runs it.
const SOURCES = path.join(__dirname, '..', 'widget');
const read = (...names) => names.map((n) => fs.readFileSync(path.join(SOURCES, n), 'utf8')).join('\n');

module.exports = (config) => {
  config = IOSConfig.XcodeProjectFile.withBuildSourceFile(config, {
    filePath: 'CobraPlayIntent.swift',
    contents: read('PlayIntent.swift', 'PlayInApp.swift'),
    overwrite: true,
  });
  return withFinalizedMod(config, [
    'ios',
    (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'ExpoWidgetsTarget', 'ContinueReading.swift');
      if (!fs.existsSync(file)) throw new Error('with-reading-widget: expo-widgets made no ContinueReading.swift');
      fs.writeFileSync(file, read('PlayIntent.swift', 'ContinueReading.swift'));
      return cfg;
    },
  ]);
};
