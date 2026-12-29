#!/usr/bin/env bash
#
# 唯一的測試執行入口。每個工作在各自斷網的容器內執行，結束後全部刪除。需要旁邊的 ../core。
#
#   ./test.sh                        # 全部：Unit、Browser
#   ./test.sh --layer Unit           # 只跑一層
#   ./test.sh --filter CKEditor      # 只跑名稱符合的測試，可與 --layer 一起用
#   ./test.sh --coverage             # 同時收集 JS 覆蓋率，跑全部時與 tests/README.md 的基準比對
#   ./test.sh --detailed             # 結束時印出完整輸出
#
# 結束碼：0 通過；1 測試失敗；2 參數錯誤或環境未就緒。

set -euo pipefail

cd "$(dirname "$0")"

LAYER=All
FILTER=
COVERAGE=
DETAILED=

fail() { echo "$1" >&2; exit 2; }

while [ $# -gt 0 ]; do
    case $1 in
    --layer) LAYER=${2:-}; shift ;;
    --filter) FILTER=${2:-}; [ -n "$FILTER" ] || fail '--filter 需要名稱'; shift ;;
    --coverage) COVERAGE=1 ;;
    --detailed) DETAILED=1 ;;
    *) fail "不認得的參數：$1" ;;
    esac
    shift
done

case $LAYER in
All) jobs='Unit-7.4 Unit-8.5 Unit-js Browser' ;;
Unit) jobs='Unit-7.4 Unit-8.5 Unit-js' ;;
Browser) jobs=Browser ;;
*) fail '--layer 只能是 Unit、Browser、All' ;;
esac

CORE=$(cd "${MATRIX_CORE:-../core}" 2>/dev/null && pwd) || fail '找不到 core，請以環境變數 MATRIX_CORE 指定'

image() {
    docker build -q -t "matrix-core-test:$2" --build-arg "PHP=$2" -f "$CORE/tests/tools/Dockerfile" "$CORE" >/dev/null \
        && docker build -q -t "matrix-adminlte-test:$1" --build-arg "PHP=$2" --target "$3" -f tests/tools/Dockerfile . >/dev/null \
        || fail "建立測試映像 $1 失敗"
}

image 7.4 7.4 unit
image 8.5 8.5 unit
[ "$LAYER" = Unit ] || image browser 8.5 browser

mkdir -p TestResults
RESULTS=$(mktemp -d "$PWD/TestResults/$(date +%Y%m%d-%H%M%S).XXXX")
chmod 777 "$RESULTS"
[ -z "$COVERAGE" ] || { mkdir "$RESULTS/coverage"; chmod 777 "$RESULTS/coverage"; }

# 程式唯讀掛載。每個工作最多 5 分鐘，逾時沒有完整的報告，判定失敗
run() {
    docker run --rm --init --network none --user www-data --shm-size 512m \
        -v "$PWD:/app:ro" -v "$CORE:/core:ro" -v "$RESULTS:/results" --tmpfs /tmp:mode=1777,exec \
        -e HOME=/tmp -e MATRIX_CORE=/core ${COVERAGE:+-e TEST_JS_COVERAGE=/results/coverage} "$@"
}

node_test() {
    local image=$1 name=$2
    shift 2

    run "matrix-adminlte-test:$image" timeout 300 node --import=/app/tests/Support/completion.mjs --test --test-concurrency=6 --test-reporter=spec --test-reporter-destination=stdout \
        --test-reporter=junit --test-reporter-destination="/results/$name.xml" ${FILTER:+--test-name-pattern="$FILTER"} "$@"
}

job() {
    local name=$1 code=0

    case $name in
    Unit-js) node_test 8.5 "$name" tests/Unit/*.test.mjs ;;
    Browser) node_test browser "$name" tests/Browser/*.test.mjs ;;
    *) run "matrix-adminlte-test:${name#Unit-}" sh -c 'exec timeout 300 php "$PHPUNIT_VENDOR/bin/phpunit" "$@"' sh --log-junit "/results/$name.xml" ${FILTER:+--filter "$FILTER"} ;;
    esac > "$RESULTS/$name.log" 2>&1 || code=$?

    echo "$code" > "$RESULTS/$name.exit"
}

for name in $jobs; do job "$name" & done
wait

[ -z "$DETAILED" ] || cat "$RESULTS"/*.log

code=0
run matrix-adminlte-test:8.5 php /core/tests/Support/judge.php /results || code=1

if [ -n "$COVERAGE" ]; then
    below=0
    run matrix-adminlte-test:8.5 node tests/Support/coverage-report.mjs /results/coverage /results/coverage.md || below=1
    if [ "$LAYER" = All ] && [ -z "$FILTER" ] && [ $below = 1 ]; then code=1; fi
    find "$RESULTS/coverage" -name '*.json' -delete && rmdir "$RESULTS/coverage"
fi

echo "結果：${RESULTS#"$PWD"/}/summary.md"
exit $code
