const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

// Cobra reads at up to 3x, and iOS plays audio that fast without changing the pitch, but
// expo-audio (58.0.12) quietly holds every player at 2x. It is compiled from source, so the
// limit is raised there before the pods are built.
const LIMIT = 'Float(min(rate, 2.0))';
const RAISED = 'Float(min(rate, 3.0))';

module.exports = (config) =>
  withDangerousMod(config, [
    'ios',
    (cfg) => {
      const pkg = require.resolve('expo-audio/package.json', { paths: [cfg.modRequest.projectRoot] });
      const file = path.join(path.dirname(pkg), 'ios', 'AudioModule.swift');
      const source = fs.readFileSync(file, 'utf8');
      if (source.includes(RAISED)) return cfg;
      if (source.split(LIMIT).length !== 2) throw new Error('with-full-speed: the 2x limit is not where it was in expo-audio');
      fs.writeFileSync(file, source.replace(LIMIT, RAISED));
      return cfg;
    },
  ]);
