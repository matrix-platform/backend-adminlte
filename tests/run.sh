#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f tests/local.env ]; then
    set -a
    . tests/local.env
    set +a
fi

MATRIX_CORE=$(cd "${MATRIX_CORE:-../core}" && pwd)
. "$MATRIX_CORE/tests/env.sh"

suite=${1:-all}
[ $# -gt 0 ] && shift

run_js() {
    node --test tests/js/*.test.mjs
}

run_browser() {
    local files=()

    for file in tests/browser/*"${1:-}"*.test.mjs; do
        [ -f "$file" ] && files+=("$file")
    done

    if [ ${#files[@]} -eq 0 ]; then
        echo "No browser test matches '${1:-}'" >&2
        exit 2
    fi

    node --test --test-concurrency=4 "${files[@]}"
}

run_php() {
    local phpunit="$MATRIX_CORE/tests/tools/vendor/bin/phpunit"

    if [ ! -f "$phpunit" ]; then
        echo "PHPUnit not found at $phpunit (run core's tests/run.sh once to install it)" >&2
        exit 1
    fi

    echo "PHP $("$PHP" -r 'echo PHP_VERSION;'), vendor $MATRIX_VENDOR"
    "$PHP" "$phpunit" -c tests/phpunit.xml.dist "$@"
}

case $suite in
    js) run_js ;;
    browser) run_browser "$@" ;;
    php) run_php "$@" ;;
    all) run_js && run_php "$@" && run_browser ;;
    *) echo "usage: $0 [js|browser [file]|php [phpunit args]|all [phpunit args]]" >&2; exit 2 ;;
esac
