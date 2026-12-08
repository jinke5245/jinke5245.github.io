#!/usr/bin/env bash

set -euo pipefail

load_library() {
  local script_dir
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # shellcheck source=library_scripts.sh
  . "${script_dir}/library_scripts.sh"
}

ensure_node_env() {
  require_command pnpm

  if [[ -n "${PNPM_CONFIG_STORE_DIR:-}" ]]; then
    ensure_writable_dir "${PNPM_CONFIG_STORE_DIR}"
  fi

  if [[ -n "${NPM_REGISTRY:-}" ]]; then
    pnpm config set registry "${NPM_REGISTRY}"
  fi
}

main() {
  load_library
  ensure_node_env
}

main "$@"
