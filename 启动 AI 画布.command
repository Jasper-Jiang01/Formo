#!/bin/zsh
set -eu
cd "${0:A:h}"
exec /bin/zsh scripts/launch-macos.zsh
