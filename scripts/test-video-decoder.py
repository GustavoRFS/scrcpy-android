#!/usr/bin/env python3
"""Exercise the production decoder with a deterministic Android event loop.

Uses Kotlin compiler dependencies already downloaded by Gradle. These fakes verify
callback scheduling and lifecycle, not actual hardware decoding or display timing.
"""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parent.parent
cache = Path(os.environ.get('GRADLE_USER_HOME', Path.home() / '.gradle')) / 'caches/modules-2/files-2.1'
artifacts = ['kotlin-compiler-embeddable', 'kotlin-stdlib', 'kotlin-script-runtime',
             'kotlin-daemon-embeddable', 'kotlin-reflect', 'kotlinx-coroutines-core-jvm', 'annotations', 'trove4j']
jars = []
for artifact in artifacts:
    matches = list(cache.glob(f'*/{artifact}/*/*/*.jar'))
    if artifact == 'annotations':
        matches = [p for p in matches if p.parents[3].name == 'org.jetbrains']
    if matches:
        jars.append(max(matches, key=lambda p: tuple(int(n) if n.isdigit() else 0 for n in p.parent.parent.name.split('.'))))
if not any('kotlin-compiler-embeddable' in p.name for p in jars):
    raise SystemExit('Run an Android Gradle build first to populate the Kotlin compiler cache.')
classpath = os.pathsep.join(map(str, jars))
video = root / 'modules/scrcpy-bridge/android/src/main/java/expo/modules/scrcpybridge/video'
sources = [video / n for n in ['ScrcpyVideoDecoder.kt', 'ScrcpyVideoMetrics.kt', 'ScrcpyProtocolV5.kt']]
android_api = '--android-api' in sys.argv
if android_api:
    sdk = Path(os.environ.get('ANDROID_HOME', os.environ.get('ANDROID_SDK_ROOT', Path.home() / 'android-sdk')))
    api = sdk / 'platforms/android-36/android.jar'
    if not api.is_file():
        raise SystemExit('Android API 36 android.jar was not found. Set ANDROID_HOME.')
    classpath += os.pathsep + str(api)
else:
    sources += list((root / 'scripts/video-tests').rglob('*.kt'))
with tempfile.TemporaryDirectory(prefix='scrcpy-video-tests-') as output:
    subprocess.run(['java', '-Dkotlin.colors.enabled=false', '-cp', classpath, 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
                    '-no-stdlib', '-no-reflect', '-nowarn', '-classpath', classpath, '-d', output,
                    *map(str, sources)], check=True)
    if android_api:
        print('PASS: production video sources compile against Android API 36')
    else:
        subprocess.run(['java', '-cp', output + os.pathsep + classpath,
                        'expo.modules.scrcpybridge.video.DecoderRegressionKt'], check=True)
