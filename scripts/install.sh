#!/usr/bin/env bash
set -euo pipefail

SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
SCRIPT_DIR=""
PROJECT_ROOT=""
LOCAL_PACKAGE_JSON=""

if [ -n "$SCRIPT_SOURCE" ] && [ -f "$SCRIPT_SOURCE" ]; then
  SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$SCRIPT_SOURCE")" && pwd)"
  PROJECT_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
  LOCAL_PACKAGE_JSON="${PROJECT_ROOT}/package.json"
fi

if [ -n "${WELLAU_INSTALLER_PACKAGE:-}" ]; then
  PACKAGE="$WELLAU_INSTALLER_PACKAGE"
elif [ -n "${WELLAU_CODEX_PACKAGE:-}" ]; then
  PACKAGE="$WELLAU_CODEX_PACKAGE"
elif [ -n "$LOCAL_PACKAGE_JSON" ] && [ -f "$LOCAL_PACKAGE_JSON" ]; then
  PACKAGE="$PROJECT_ROOT"
else
  PACKAGE="@wellau/installer"
fi

TARGET="${1:-all}"
if [ "$TARGET" = "codex" ] || [ "$TARGET" = "claude" ] || [ "$TARGET" = "all" ]; then
  shift || true
else
  TARGET="all"
fi
NODE_VERSION="v24.16.0"
MIN_NODE_MAJOR=24
NODE_BASE_URL="https://nodejs.org/dist/${NODE_VERSION}"
NODE_INSTALL_ROOT="${HOME}/.wellau"
NODE_LOCAL_DIR="${NODE_INSTALL_ROOT}/node-${NODE_VERSION}"

STEP=0
TOTAL_STEPS=3

COLOR_RESET='\033[0m'
COLOR_CYAN='\033[36m'
COLOR_GREEN='\033[32m'
COLOR_YELLOW='\033[33m'
COLOR_RED='\033[31m'
COLOR_DIM='\033[2m'

step() {
  STEP=$((STEP + 1))
  printf '\n%b[%s/%s] %s%b\n' "$COLOR_CYAN" "$STEP" "$TOTAL_STEPS" "$1" "$COLOR_RESET"
}

info() {
  printf '%b  -%b %s\n' "$COLOR_YELLOW" "$COLOR_RESET" "$1"
}

ok() {
  printf '%b  OK%b %s\n' "$COLOR_GREEN" "$COLOR_RESET" "$1"
}

fail() {
  printf '%b错误:%b %s\n' "$COLOR_RED" "$COLOR_RESET" "$1" >&2
  exit 1
}

download_file() {
  local url="$1"
  local output="$2"

  info "下载: $url"
  if command -v curl >/dev/null 2>&1; then
    curl -fL "$url" -o "$output"
  elif command -v wget >/dev/null 2>&1; then
    wget -O "$output" "$url"
  else
    fail "需要 curl 或 wget 才能下载安装文件。"
  fi
}

node_major() {
  node -p "process.versions.node.split('.')[0]" 2>/dev/null || printf '0'
}

node_ready() {
  command -v node >/dev/null 2>&1 &&
    command -v npm >/dev/null 2>&1 &&
    [ "$(node_major)" -ge "$MIN_NODE_MAJOR" ]
}

wait_for_node() {
  local seconds="${1:-120}"
  local deadline=$((SECONDS + seconds))

  while [ "$SECONDS" -lt "$deadline" ]; do
    hash -r 2>/dev/null || true
    if node_ready; then
      ok "Node.js 和 npm 已可用"
      return 0
    fi
    info "等待 Node.js/npm 写入 PATH..."
    sleep 2
  done

  return 1
}

ensure_linux_profile_path() {
  local path_line="export PATH=\"${NODE_LOCAL_DIR}/bin:\$PATH\""
  local profile="${HOME}/.profile"

  touch "$profile"
  if ! grep -F "${NODE_LOCAL_DIR}/bin" "$profile" >/dev/null 2>&1; then
    {
      printf '\n'
      printf '# Added by Wellau Installer\n'
      printf '%s\n' "$path_line"
    } >>"$profile"
  fi
}

install_node_macos() {
  local pkg="/tmp/node-${NODE_VERSION}.pkg"

  download_file "${NODE_BASE_URL}/node-${NODE_VERSION}.pkg" "$pkg"
  info "使用官方 macOS pkg 安装 Node.js ${NODE_VERSION}，可能需要输入管理员密码。"
  sudo installer -pkg "$pkg" -target /

  wait_for_node 120 || fail "Node.js 已安装，但 PATH 中仍找不到 node/npm。"
}

install_node_linux() {
  local machine
  local arch
  local tarball
  local download_path

  machine="$(uname -m)"
  case "$machine" in
    x86_64 | amd64) arch="x64" ;;
    arm64 | aarch64) arch="arm64" ;;
    *) fail "暂不支持此 Linux CPU 架构: $machine" ;;
  esac

  tarball="node-${NODE_VERSION}-linux-${arch}.tar.xz"
  download_path="/tmp/${tarball}"

  mkdir -p "$NODE_INSTALL_ROOT"
  download_file "${NODE_BASE_URL}/${tarball}" "$download_path"

  info "安装 Node.js ${NODE_VERSION} 到 ${NODE_LOCAL_DIR}"
  rm -rf "$NODE_LOCAL_DIR"
  mkdir -p "$NODE_LOCAL_DIR"
  tar -xJf "$download_path" -C "$NODE_LOCAL_DIR" --strip-components=1
  export PATH="${NODE_LOCAL_DIR}/bin:${PATH}"
  ensure_linux_profile_path

  wait_for_node 30 || fail "Node.js 已解压，但当前脚本仍找不到 node/npm。"
}

install_node_official() {
  case "$(uname -s)" in
    Darwin) install_node_macos ;;
    Linux) install_node_linux ;;
    *) fail "暂不支持此系统: $(uname -s)" ;;
  esac
}

ensure_node_and_npm() {
  step "检查 Node.js 和 npm"

  if node_ready; then
    ok "Node.js $(node --version)"
    ok "npm $(npm --version)"
    return
  fi

  if command -v node >/dev/null 2>&1; then
    info "需要 Node.js ${MIN_NODE_MAJOR}+，当前版本是 $(node --version)"
  else
    info "未检测到 Node.js/npm"
  fi

  install_node_official

  if ! node_ready; then
    fail "需要 Node.js ${MIN_NODE_MAJOR}+，当前版本是 $(node --version)"
  fi
}

main() {
  printf '%b%s%b\n' "$COLOR_CYAN" "Wellau Installer" "$COLOR_RESET"
  printf '%b%s%b\n' "$COLOR_DIM" "脚本只负责准备 Node.js/npm 和 Wellau CLI；安装流程由 wellau ${TARGET} install 执行。" "$COLOR_RESET"

  ensure_node_and_npm

  step "安装 Wellau 包"
  ok "Node.js $(node --version)"
  ok "npm $(npm --version)"

  if command -v wellau >/dev/null 2>&1; then
    ok "已检测到 wellau 命令: $(command -v wellau)"
    info "仍会执行 npm install -g 以确保使用当前指定包"
  fi

  info "安装: $PACKAGE"
  npm install -g "$PACKAGE"
  ok "Wellau 包已安装"

  step "执行 Wellau ${TARGET} 分支"
  info "执行: wellau ${TARGET} install $*"
  wellau "$TARGET" install "$@"
}

main "$@"
