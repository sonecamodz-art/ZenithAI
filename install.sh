#!/usr/bin/env bash
# install.sh — Install Zenith as a global command
#
# Usage:
#   chmod +x install.sh
#   ./install.sh
#
# What this does:
#   1. Installs npm dependencies
#   2. Makes bin/zenith.js executable
#   3. Creates a 'zenith' symlink in /usr/local/bin (or ~/bin as fallback)
#   4. Verifies Ollama is installed
#   5. Checks your model is pulled

set -e

ZENITH_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BOLD='\033[1m'
CYAN='\033[36m'
GREEN='\033[32m'
YELLOW='\033[33m'
RED='\033[31m'
RESET='\033[0m'

info()    { echo -e "  ${CYAN}ℹ${RESET}  $*"; }
success() { echo -e "  ${GREEN}✓${RESET}  $*"; }
warning() { echo -e "  ${YELLOW}⚠${RESET}  $*"; }
error()   { echo -e "  ${RED}✗${RESET}  $*"; }
header()  { echo -e "\n${BOLD}${CYAN}$*${RESET}"; }

header "⚡ Zenith Installer"
echo ""
info "Zenith directory: $ZENITH_DIR"

# ── Check Node.js ─────────────────────────────────────────────────────────────
header "Checking prerequisites..."

if ! command -v node &>/dev/null; then
  error "Node.js not found. Install from https://nodejs.org (v20+)"
  exit 1
fi

NODE_VERSION=$(node --version | sed 's/v//' | cut -d. -f1)
if [ "$NODE_VERSION" -lt 20 ]; then
  error "Node.js v20+ required (found v${NODE_VERSION}). Please upgrade."
  exit 1
fi
success "Node.js $(node --version)"

# ── Install dependencies ──────────────────────────────────────────────────────
header "Installing dependencies..."
cd "$ZENITH_DIR"
npm install --silent
success "Dependencies installed"

# ── Make executable ───────────────────────────────────────────────────────────
chmod +x "$ZENITH_DIR/bin/zenith.js"
success "bin/zenith.js made executable"

# ── Create symlink ────────────────────────────────────────────────────────────
header "Creating global command..."

INSTALL_DIR=""
if [ -w "/usr/local/bin" ]; then
  INSTALL_DIR="/usr/local/bin"
elif [ -w "$HOME/.local/bin" ]; then
  INSTALL_DIR="$HOME/.local/bin"
elif [ -w "$HOME/bin" ]; then
  INSTALL_DIR="$HOME/bin"
fi

if [ -n "$INSTALL_DIR" ]; then
  LINK="$INSTALL_DIR/zenith"
  if [ -L "$LINK" ]; then
    rm "$LINK"
  fi
  ln -s "$ZENITH_DIR/bin/zenith.js" "$LINK"
  success "Symlink created: $LINK -> $ZENITH_DIR/bin/zenith.js"

  # Verify it's on PATH
  if command -v zenith &>/dev/null; then
    success "'zenith' is now available globally"
  else
    warning "'$INSTALL_DIR' may not be on your PATH"
    warning "Add this to your shell config (~/.bashrc or ~/.zshrc):"
    echo ""
    echo "    export PATH=\"$INSTALL_DIR:\$PATH\""
    echo ""
  fi
else
  warning "Could not find a writable bin directory."
  warning "Run Zenith directly with:"
  echo ""
  echo "    node $ZENITH_DIR/bin/zenith.js"
  echo ""
  warning "Or add this alias to your shell config:"
  echo ""
  echo "    alias zenith='npx tsx $ZENITH_DIR/src/index.ts'"
  echo ""
fi

# ── Check Ollama ──────────────────────────────────────────────────────────────
header "Checking Ollama..."

if command -v ollama &>/dev/null; then
  success "Ollama found: $(ollama --version 2>/dev/null || echo 'installed')"
else
  warning "Ollama not found. Install from https://ollama.ai"
  warning "Then run: ollama pull qwen2.5-coder:14b-instruct-q4_K_M"
fi

# ── Check model ───────────────────────────────────────────────────────────────
MODEL="qwen2.5-coder:14b-instruct-q4_K_M"
if command -v ollama &>/dev/null; then
  if ollama list 2>/dev/null | grep -q "qwen2.5-coder:14b"; then
    success "Model found: $MODEL"
  else
    warning "Model not found: $MODEL"
    info "Pull it with: ollama pull $MODEL"
    echo ""
    read -p "  Pull the model now? [y/N] " -n 1 -r
    echo ""
    if [[ $REPLY =~ ^[Yy]$ ]]; then
      info "Pulling $MODEL (this may take a while)..."
      ollama pull "$MODEL"
      success "Model pulled successfully"
    fi
  fi
fi

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}${GREEN}Installation complete!${RESET}"
echo ""
echo -e "  Start Ollama:  ${CYAN}ollama serve${RESET}"
echo -e "  Run Zenith:    ${CYAN}zenith${RESET}  (from any project directory)"
echo ""
echo -e "  ${YELLOW}Tip:${RESET} Create ZENITH.md in your project with:  ${CYAN}zenith /init${RESET}"
echo ""
