const { withPodfile } = require('expo/config-plugins');

// React Native builds every static pod that uses a Swift package straight into
// one shared folder. CobraVoice (MLX) and ExpoIap (OpenIAP) then both put a
// module map with an umbrella header there, and Xcode refuses the second:
// "Umbrella for module 'CobraVoice' already covers this directory".
// The shared folder only matters for packages with C targets (MLX). OpenIAP is
// pure Swift, so ExpoIap goes back to its own folder.
const MARKER = '# cobra: ExpoIap builds in its own folder';

const RUBY = `
    ${MARKER}
    shared = '\${PODS_CONFIGURATION_BUILD_DIR}'
    iap = installer.pods_project.targets.find { |t| t.name == 'ExpoIap' }
    raise 'with-separate-iap-pod: no ExpoIap target' unless iap
    iap.build_configurations.each do |c|
      c.build_settings.delete('CONFIGURATION_BUILD_DIR')
      c.build_settings['SWIFT_INCLUDE_PATHS'] = ['$(inherited)', shared]
    end
    installer.aggregate_targets.each do |aggregate|
      aggregate.xcconfigs.each do |name, xcconfig|
        %w[OTHER_CFLAGS OTHER_SWIFT_FLAGS].each do |key|
          next unless xcconfig.attributes[key]
          xcconfig.attributes[key] = xcconfig.attributes[key].gsub(
            "#{shared}/ExpoIap.modulemap", "#{shared}/ExpoIap/ExpoIap.modulemap"
          )
        end
        xcconfig.save_as(aggregate.xcconfig_path(name))
      end
    end
    installer.pods_project.save
`;

module.exports = (config) =>
  withPodfile(config, (cfg) => {
    const podfile = cfg.modResults.contents;
    if (podfile.includes(MARKER)) return cfg;
    const patched = podfile.replace(
      /(react_native_post_install\([\s\S]*?\n {4}\)\n)/,
      (call) => call + RUBY
    );
    if (patched === podfile) throw new Error('with-separate-iap-pod: post_install not found in the Podfile');
    cfg.modResults.contents = patched;
    return cfg;
  });
