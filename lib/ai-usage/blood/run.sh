#!/usr/bin/env bash
set -euo pipefail
if [[ $# -eq 0 ]]; then set -- lib/ai-usage/eur.js; fi
reference="$(realpath "${1:?Provide a path to the upstream JavaScript file}")"
cd "$(dirname "${BASH_SOURCE[0]}")"
node check.mjs "$reference"
