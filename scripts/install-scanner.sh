#!/bin/bash
set -euo pipefail
case "$(uname -sm)" in
  "Linux x86_64") platform=linux_x64; digest=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  "Darwin arm64") platform=darwin_arm64; digest=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
  *) exit 1 ;;
esac
dir=$(mktemp -d "${RUNNER_TEMP:?}/scanner.XXXXXXXX")
cd "$dir"
curl -fsSL "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_${platform}.tar.gz" -o scanner.tar.gz
echo "$digest  scanner.tar.gz" | shasum -a 256 -c -
tar -xzf scanner.tar.gz gitleaks
echo "$dir" >> "${GITHUB_PATH:?}"
