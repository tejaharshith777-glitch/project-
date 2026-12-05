#!/usr/bin/env bash
# Activates SeekerLens GitHub Actions workflows by copying ci/workflows/*.yml → .github/workflows/.
#
# Why staged? OAuth/App tokens without the `workflow` scope (e.g. sandbox agents) are blocked by
# GitHub from creating files under .github/workflows/. Running this from your own terminal with
# `gh auth login` (which includes `workflow` scope by default) or SSH enables CI + APK releases.
#
# Usage:
#   bash scripts/enable-workflows.sh           # copies files & prints commit command
#   bash scripts/enable-workflows.sh --push    # copies, commits, and pushes to the current branch

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

mkdir -p .github/workflows
cp ci/workflows/ci.yml .github/workflows/ci.yml
cp ci/workflows/android-apk.yml .github/workflows/android-apk.yml

echo "✅ Installed workflows:"
echo "   .github/workflows/ci.yml"
echo "   .github/workflows/android-apk.yml"

if [[ "${1:-}" == "--push" ]]; then
  git add .github/workflows/ci.yml .github/workflows/android-apk.yml
  if git diff --cached --quiet; then
    echo "Workflows already committed — nothing to commit."
    exit 0
  fi
  git commit -m "ci: enable SeekerLens CI and Android APK release workflows"
  BRANCH="$(git branch --show-current)"
  git push origin "$BRANCH"
  echo "🚀 Pushed workflows to origin/$BRANCH"
else
  echo ""
  echo "Next, commit and push from your terminal (requires git credentials with 'workflow' scope):"
  echo "  git add .github/workflows"
  echo "  git commit -m \"ci: enable SeekerLens CI and Android APK release workflows\""
  echo "  git push"
fi
