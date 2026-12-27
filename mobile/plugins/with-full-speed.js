const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

// Cobra reads at up to 3x, and both phones play audio that fast without changing the pitch, but
// expo-audio (58.0.12) quietly holds every player at 2x. It is compiled from source (on Android
// because package.json asks for it), so the limit is raised there before the app is built.
const LIMITS = {
  ios: { file: ['ios', 'AudioModule.swift'], held: 'Float(min(rate, 2.0))', raised: 'Float(min(rate, 3.0))' },
  android: {
    file: ['android', 'src', 'main', 'java', 'expo', 'modules', 'audio', 'AudioPlayer.kt'],
    held: 'rate.coerceIn(0.1f, 2.0f)',
    raised: 'rate.coerceIn(0.1f, 3.0f)',
  },
};

const raise = (config, platform) =>
  withDangerousMod(config, [
    platform,
    (cfg) => {
      const { file: parts, held, raised } = LIMITS[platform];
      const pkg = require.resolve('expo-audio/package.json', { paths: [cfg.modRequest.projectRoot] });
      const file = path.join(path.dirname(pkg), ...parts);
      const source = fs.readFileSync(file, 'utf8');
      if (source.includes(raised)) return cfg;
      if (source.split(held).length !== 2) throw new Error(`with-full-speed: the 2x limit is not where it was in expo-audio (${platform})`);
      fs.writeFileSync(file, source.replace(held, raised));
      return cfg;
    },
  ]);

module.exports = (config) => raise(raise(config, 'ios'), 'android');
