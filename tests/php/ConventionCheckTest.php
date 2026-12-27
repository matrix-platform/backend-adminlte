<?php

namespace BackendAdminlte\Tests;

use FilesystemIterator;
use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

class ConventionCheckTest extends TestCase {

    private const ENVIRONMENT_SKIPS = [];

    /** 「未修正」的登記；沒有測試的項目在測試欄寫「無（原因）」。 */
    private static function openIssues($root) {
        $known = is_file("{$root}/known-issues.md") ? file_get_contents("{$root}/known-issues.md") : '';

        preg_match_all('/^\| ([A-Z]+-\d+) \|(.*)$/m', explode('## 已修正', $known)[0], $matches);

        return array_combine($matches[1], $matches[2]);
    }

    private static function violations($root) {
        $open = self::openIssues($root);
        $found = [];
        $used = [];
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));

        foreach ($files as $file) {
            $path = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));

            if ($path === 'php/ConventionCheckTest.php') {
                continue;
            }

            $source = file_get_contents($file->getPathname());
            $reasons = [];

            if ($file->getExtension() === 'php') {
                if (preg_match('/public function test\w*\(/', $source) && !preg_match('#^php/[^/]+Test\.php$#', $path)) {
                    $found[] = "{$path}: 測試不在 php/ 或檔名不是 *Test.php，不會被執行";
                }

                preg_match_all('/markTestSkipped\(\s*([\'"])(.*?)\1\s*\)/s', $source, $matches);
                $reasons = $matches[2];

                if (substr_count($source, 'markTestSkipped(') !== count($reasons)) {
                    $found[] = "{$path}: Skip 的原因必須是字串";
                }
            } elseif ($file->getExtension() === 'mjs') {
                $isTest = preg_match('/^\s*(test|scenario)(\.\w+)?\(/m', $source);

                if ($isTest && !preg_match('#^(js|browser)/[^/]+\.test\.mjs$#', $path)) {
                    $found[] = "{$path}: 測試不在 js/、browser/ 或檔名不是 *.test.mjs，不會被執行";
                }

                if (preg_match('/\b(test|scenario|describe|it)\.(only|todo)\b|\{\s*(only|skip|todo):/', $source)) {
                    $found[] = "{$path}: 不使用 only、todo 與 skip 選項";
                }

                preg_match_all('/^\s*(?:test|scenario|describe|it)\.skip\(\s*([\'"`])(.*?)\1/ms', $source, $matches);
                $reasons = $matches[2];

                if (preg_match_all('/^\s*(?:test|scenario|describe|it)\.skip\(/m', $source) !== count($reasons)) {
                    $found[] = "{$path}: Skip 的標題必須是字串";
                }
            }

            foreach ($reasons as $reason) {
                if (in_array($reason, self::ENVIRONMENT_SKIPS, true)) {
                    continue;
                }

                if (preg_match('/^(?:BUG|FLAKY): ([A-Z]+-\d+) /', $reason, $matches) && isset($open[$matches[1]])) {
                    $used[$matches[1]] = true;
                } else {
                    $found[] = "{$path}: Skip「{$reason}」在 known-issues.md 沒有未修正的登記";
                }
            }
        }

        foreach ($open as $id => $row) {
            if (!isset($used[$id]) && strpos($row, '無（') === false) {
                $found[] = "known-issues.md: {$id} 沒有對應的測試";
            }
        }

        sort($found);

        return $found;
    }

    public function testTestsFollowConventions() {
        $this->assertSame([], self::violations(dirname(__DIR__)));
    }

    public function testEveryViolationIsReported() {
        $root = APP_DATA . 'convention-' . bin2hex(random_bytes(4));

        foreach (['php/support', 'js', 'browser/support'] as $folder) {
            mkdir("{$root}/{$folder}", 0700, true);
        }

        $class = "<?php\nclass A {\n    public function testA() {\n        %s\n    }\n}\n";

        file_put_contents("{$root}/known-issues.md", "| X-1 | 問題 | 測試 |\n| X-3 | 問題 | 測試 |\n| X-4 | 問題 | 無（看不到影響） |\n## 已修正\n| X-2 | 問題 | 測試 |\n");
        file_put_contents("{$root}/php/WrongName.php", sprintf($class, ''));
        file_put_contents("{$root}/php/SkipTest.php", sprintf($class, "\$this->markTestSkipped('BUG: X-1 ok'); \$this->markTestSkipped('BUG: X-2 fixed'); \$this->markTestSkipped(\$reason);"));
        file_put_contents("{$root}/js/wrong.mjs", "test('a', () => {});\n");
        file_put_contents("{$root}/js/only.test.mjs", "test.only('a', () => {});\n");
        file_put_contents("{$root}/browser/skip.test.mjs", "scenario.skip('later', {}, () => {});\nscenario.skip(title, {}, () => {});\n");

        $this->assertSame([
            'browser/skip.test.mjs: Skip 的標題必須是字串',
            'browser/skip.test.mjs: Skip「later」在 known-issues.md 沒有未修正的登記',
            'js/only.test.mjs: 不使用 only、todo 與 skip 選項',
            'js/wrong.mjs: 測試不在 js/、browser/ 或檔名不是 *.test.mjs，不會被執行',
            'known-issues.md: X-3 沒有對應的測試',
            'php/SkipTest.php: Skip 的原因必須是字串',
            'php/SkipTest.php: Skip「BUG: X-2 fixed」在 known-issues.md 沒有未修正的登記',
            'php/WrongName.php: 測試不在 php/ 或檔名不是 *Test.php，不會被執行',
        ], self::violations($root));
    }

}
