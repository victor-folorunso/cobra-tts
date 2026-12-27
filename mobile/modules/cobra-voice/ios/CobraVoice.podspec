require 'digest'
require 'fileutils'

# Phonon's compiled core (87 MB) is downloaded here once instead of being kept in git.
# Same file and checksum as in Gradium's own Package.swift for this release.
phonon_core_url = 'https://github.com/gradium-ai/xn-ptts/releases/download/v0.10.1/PhononCore.xcframework.zip'
phonon_core_sha256 = 'dbea482f72283338c04f590b6586aadd170ae0373e848b286b7379ae2a116c15'

frameworks = File.join(__dir__, 'Frameworks')
stamp = File.join(frameworks, "#{phonon_core_sha256}.ok")
unless File.exist?(stamp)
  FileUtils.rm_rf(frameworks)
  FileUtils.mkdir_p(frameworks)
  zip = File.join(frameworks, 'core.zip')
  system('curl', '-fsSL', '--retry', '5', '-o', zip, phonon_core_url) || raise('Could not download PhononCore')
  raise 'PhononCore does not match its checksum' unless Digest::SHA256.file(zip).hexdigest == phonon_core_sha256
  system('unzip', '-q', zip, '-d', frameworks) || raise('Could not unpack PhononCore')
  FileUtils.rm(zip)
  FileUtils.touch(stamp)
end

Pod::Spec.new do |s|
  s.name           = 'CobraVoice'
  s.version        = '0.2.0'
  s.summary        = 'On-device voices for Cobra TTS'
  s.description    = 'Runs the Kokoro and Phonon speech models locally with Core ML and exposes them to React Native.'
  s.author         = 'wonderperk'
  s.homepage       = 'https://github.com/victor-folorunso/cobra-tts'
  s.license        = 'Apache-2.0'
  # Both models are Core ML programs for iOS 18.
  s.platforms      = { :ios => '18.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreML', 'CoreVideo', 'Accelerate', 'NaturalLanguage', 'Metal', 'QuartzCore', 'IOSurface', 'AVFoundation', 'PDFKit', 'BackgroundTasks', 'CoreText', 'WidgetKit', 'Vision'
  s.vendored_frameworks = 'Frameworks/PhononCore.xcframework'

  # (not '**/*': that would pick up the headers inside Frameworks)
  s.source_files = '*.swift', 'Kokoro/**/*.swift', 'Phonon/**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
  }
end
