#!/usr/bin/env bash
# Builds the Framework Distiller debug APK inside WSL Ubuntu (root's toolchain).
# Run from Windows:  wsl -d Ubuntu -u root bash /mnt/c/<path-to-this-folder>/android-build.sh
set -euo pipefail
export JAVA_HOME=/root/.local/jdk21
export ANDROID_HOME=/root/.local/android-sdk
export ANDROID_SDK_ROOT=$ANDROID_HOME
export PATH="$JAVA_HOME/bin:$PATH"
cd "$(dirname "$(readlink -f "$0")")/android"
echo "sdk.dir=$ANDROID_HOME" > local.properties
# gradlew has Windows line endings on this checkout, so run the wrapper jar directly.
java -Dorg.gradle.appname=gradlew -classpath gradle/wrapper/gradle-wrapper.jar \
  org.gradle.wrapper.GradleWrapperMain assembleDebug --no-daemon --console=plain -q
ls -la app/build/outputs/apk/debug/
