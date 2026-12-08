#!/usr/bin/env bash

set -euo pipefail

load_library() {
  local script_dir
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # shellcheck source=library_scripts.sh
  . "${script_dir}/library_scripts.sh"
}

ensure_node_modules() {
  require_command pnpm
  ensure_writable_dir node_modules

  if [[ -f node_modules/.modules.yaml ]]; then
    return
  fi

  pnpm install --frozen-lockfile
}

main() {
  load_library
  ensure_node_modules
}

main "$@"
