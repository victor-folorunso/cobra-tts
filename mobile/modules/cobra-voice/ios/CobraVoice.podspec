require 'json'

Pod::Spec.new do |s|
  s.name           = 'CobraVoice'
  s.version        = '0.1.0'
  s.summary        = 'On-device Qwen3-TTS voice for Cobra TTS'
  s.description    = 'Runs Qwen3-TTS with MLX on Apple silicon iPhones.'
  s.license        = 'Apache-2.0'
  s.author         = 'wonderperk'
  s.homepage       = 'https://github.com/victor-folorunso'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Qwen3-TTS on MLX: the Swift sources of sammcj/mlx-swift-qwen3-tts (Apache-2.0,
  # commit 1529e9f) are vendored in ./Qwen3TTS with iPhone memory fixes; MLX itself
  # comes from Apple's ml-explore/mlx-swift package, pinned.
  spm_dependency(s,
    url: 'https://github.com/ml-explore/mlx-swift.git',
    requirement: { kind: 'exactVersion', version: '0.33.1' },
    products: ['MLX', 'MLXNN', 'MLXRandom', 'MLXFast']
  )

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
