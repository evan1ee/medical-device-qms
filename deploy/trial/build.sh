#!/bin/sh
# Builds the image from the checked-out commit and puts the commit into it.
set -e
cd "$(dirname "$0")"
if [ -n "$(git status --porcelain)" ]; then
  echo "There are changed files, so the image would not match its commit. Remove them first:" >&2
  git status --short >&2
  exit 1
fi
QMS_COMMIT=$(git rev-parse HEAD)
export QMS_COMMIT
docker compose build "$@"
echo "Built version $QMS_COMMIT"
