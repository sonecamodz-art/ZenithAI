#!/bin/bash
ZENITH_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="$ZENITH_DIR/node/bin:$PATH"
exec node "$ZENITH_DIR/node_modules/.bin/tsx" "$ZENITH_DIR/src/index.ts"
