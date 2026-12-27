<?php

namespace BackendAdminlte\Tests;

use BackendAdminlte\Tests\Support\Renderer;
use BackendAdminlte\Tests\Support\TemplateTestCase;

require_once __DIR__ . '/support/TemplateTestCase.php';

class PageTemplateTest extends TemplateTestCase {

    private function page($template, $result = [], $form = [], $controller = []) {
        return $this->response(self::render("backend/{$template}.twig", [
            'controller' => Renderer::controller($controller),
            'form' => $form,
            'result' => $result,
        ]));
    }

    private static function index($result = [], $controller = []) {
        return self::render('backend/index.twig', [
            'controller' => Renderer::controller($controller),
            'result' => array_replace(['max_file_uploads' => 20, 'nodes' => [], 'post_max_size' => 8388608, 'upload_max_filesize' => 2097152], $result),
        ]);
    }

    private static function withCfg($token, $value, $callback) {
        $original = cfg($token);

        set_cfg($token, $value);

        try {
            return $callback();
        } finally {
            set_cfg($token, $original);
        }
    }

    public function testIndexPassesUploadLimitsToTheScript() {
        $script = $this->one(self::index([], ['args' => ['order', '7']]), '//script[last()]');

        $this->assertStringContainsString('js/backend-adminlte.js', $script->getAttribute('src'));
        $this->assertSame('20', $script->getAttribute('data-max-file-count'));
        $this->assertSame('2097152', $script->getAttribute('data-max-file-size'));
        $this->assertSame('8388608', $script->getAttribute('data-max-post-size'));
        $this->assertSame('order/7', $script->getAttribute('data-path'));
    }

    public function testIndexLoadsOnlyTheConfiguredEditor() {
        foreach (['ckeditor' => 'summernote', 'summernote' => 'ckeditor'] as $editor => $other) {
            $html = self::withCfg('backend.editor', $editor, fn () => self::index());

            $this->assertMatchesRegularExpression("/<script src=\"[^\"]*{$editor}/", $html);
            $this->assertStringNotContainsString($other, $html);
        }
    }

    public function testGoogleMapIsLoadedOnlyWithAKey() {
        $this->assertStringNotContainsString('maps.googleapis.com', self::index());
        $this->assertStringContainsString('key=fake-key', self::withCfg('system.google-map-api-key', 'fake-key', fn () => self::index()));
    }

    public function testLanguageMenuNeedsMoreThanOneLanguage() {
        $html = self::withCfg('system.languages', 'en|tw', fn () => self::index());

        $this->assertCountOf(1, $html, '//button[@data-language][@data-path="/en/backend/"]');
        $this->assertCountOf(1, $html, '//button[@data-language][@data-path="/tw/backend/"]');
        $this->assertCountOf(0, self::withCfg('system.languages', 'tw', fn () => self::index()), '//button[@data-language]');
    }

    public function testBackendFolderChangesTheBase() {
        $this->assertCountOf(1, self::withCfg('backend.folder', 'admin', fn () => self::index()), '//base[@href="/admin/"]');
        $this->assertCountOf(1, self::index(), '//base[@href="/backend/"]');
    }

    public function testMenuIsNestedAndSorted() {
        $html = self::index(['nodes' => [
            'user' => ['i18n' => 'backend.username', 'ranking' => 2],
            'shop' => ['i18n' => 'backend.password', 'icon' => 'fas fa-store', 'nodes' => ['order' => ['i18n' => 'backend.search', 'ranking' => 1]], 'ranking' => 1],
        ]]);

        $this->assertCountOf(1, $html, '//li[contains(@class, "has-treeview")][a[@data-branch="shop"]]/ul//a[@data-leaf][@href="order"]');
        $this->assertCountOf(1, $html, '//a[@data-branch="shop"]/i[contains(@class, "fa-store")]');
        $this->assertCountOf(1, $html, '//a[@data-leaf][@href="user"]/i[contains(@class, "fa-circle")]');
        $this->assertLessThan(strpos($html, 'href="user"'), strpos($html, 'data-branch="shop"'));
    }

    public function testUsernameIsEscaped() {
        $this->assertSame([self::HOSTILE], self::texts(self::index([], ['user' => ['username' => self::HOSTILE]]), '//span[@class="dropdown-header"]'));
    }

    private static function redirectTarget($html) {
        preg_match('/location\.replace\((".*?")\);/', $html, $matches);

        return json_decode($matches[1]);
    }

    public function testLoginReturnsToTheRequestedPage() {
        $html = self::render('backend/login-form.twig', ['result' => ['path' => '/backend/order?p=2']]);

        $this->assertSame('/backend/order?p=2', self::redirectTarget($html));
        $this->assertStringContainsString('url: "/backend/user/login"', $html);
    }

    /** <script> 內不會解碼 HTML 實體。 */
    public function testLoginKeepsEveryParameterOfTheRequestedPage() {
        $html = self::render('backend/login-form.twig', ['result' => ['path' => '/backend/order?q=abc&p=2']]);

        $this->assertSame('/backend/order?q=abc&p=2', self::redirectTarget($html));
    }

    public function testDeleteConfirmationSendsTheSelectedRows() {
        $response = $this->page('delete-confirmation', ['args' => ['7', '8']], ['sublist' => 1], ['node' => 'order/delete']);

        $this->assertSame('.confirmation-wrapper', $response['target']);
        $this->assertStringContainsString('perform("order/delete?sublist=1", {args: ["7","8"], confirm: 1});', $response['postprocess']);
        $this->assertCountOf(1, $response['html'], '//button[@data-submit]');

        $this->assertStringContainsString('perform("order/delete", {', $this->page('delete-confirmation', ['args' => ['7']], [], ['node' => 'order/delete'])['postprocess']);
    }

    public function testLabelFormShowsTheCurrentText() {
        $html = $this->page('label', [], ['name' => 'backend.list-rows'])['html'];

        $this->assertSame('backend.list-rows', $this->one($html, '//input[@name="name"]')->getAttribute('value'));
        $this->assertSame(i18n('backend.list-rows'), $this->one($html, '//textarea')->textContent);
        $this->assertCountOf(1, $html, '//button[@data-ajax="label/update"]');
    }

    public function testLabelFormOfAnUnknownNameIsEmpty() {
        $this->assertSame('', $this->one($this->page('label', [], ['name' => 'backend.no-such-label'])['html'], '//textarea')->textContent);
    }

    public function testUpdatedLabelIsWrittenAsAScriptString() {
        set_i18n('backend.test-label', "第一行\n\"引號\" </script>");

        $script = $this->page('label-updated', [], ['name' => 'backend.test-label'])['postprocess'];

        $this->assertStringContainsString("$(\"[data-edit='backend.test-label']\")", $script);
        $this->assertStringContainsString('.html(' . json_encode("第一行\n\"引號\" </script>") . ')', $script);
    }

    public function testUpdatedLabelMayContainACdataTerminator() {
        set_i18n('backend.test-label', 'a]]>b');

        $this->assertStringContainsString('.html("a]]>b")', $this->page('label-updated', [], ['name' => 'backend.test-label'])['postprocess']);
    }

    public function testResponseStartsWithTheXmlDeclaration() {
        $this->assertStringStartsWith('<?xml', self::render('backend/password-changed.twig'));
    }

    public function testControlCharactersKeepTheResponseValid() {
        $html = $this->page('label', [], ['name' => "a.b\x00\x0b\x1f\tc"])['html'];

        $this->assertSame("a.b\tc", $this->one($html, '//input[@name="name"]')->getAttribute('value'));
    }

    public function testHistoryListsLogs() {
        $html = $this->page('history', ['data' => ['.title' => self::HOSTILE], 'history' => [
            ['ip' => '192.0.2.1', 'log_time' => '2020-01-02 03:04:05', 'type' => 1, 'user' => 'admin'],
            ['ip' => '192.0.2.2', 'log_time' => '2020-01-02 03:04:06', 'member' => 'member', 'type' => 4],
        ]])['html'];

        $this->assertCountOf(0, $html, '//img');
        $this->assertCountOf(1, $html, '//tr[@data-widget="expandable-table"]');
        $this->assertCountOf(1, $html, '//tr[contains(@class, "expandable-body")]');
        $this->assertSame(['1', i18n('options/manipulation-type.1'), '2020-01-02 03:04:05', '@admin', '192.0.2.1'], self::texts($html, '//tbody/tr[1]/td'));
        $this->assertSame('member', self::texts($html, '//tbody/tr[3]/td')[3]);
    }

    public function testPasswordForm() {
        $html = $this->page('password-form')['html'];

        foreach (['current', 'password', 'confirm'] as $name) {
            $this->assertSame('password', $this->one($html, "//input[@name='{$name}']")->getAttribute('type'));
            $this->assertCountOf(1, $html, "//span[@class='invalid-feedback'][@data-name='{$name}']");
        }

        $this->assertCountOf(1, $html, '//button[@data-ajax="user/change-password"]');
        $this->assertStringContainsString(i18n('backend.password-changed'), $this->page('password-changed')['postprocess']);
    }

    public function testSearchModal() {
        $response = $this->page('search-modal', [], ['args' => ['keyword' => self::HOSTILE], 'path' => 'member?type=1']);

        $this->assertSame('.search-wrapper', $response['target']);
        $this->assertSame(self::HOSTILE, $this->one($response['html'], '//input[@name="keyword"]')->getAttribute('value'));
        $this->assertStringContainsString('perform("member?type=1", form, options);', $response['postprocess']);
        $this->assertStringContainsString('.submit();', $response['postprocess']);
    }

    public function testPassiveSearchModalWaitsForAKeyword() {
        $this->assertStringNotContainsString('.submit();', $this->page('search-modal', [], ['passive' => 1, 'path' => 'member'])['postprocess']);
    }

    public function testScriptStringsCannotBreakOut() {
        $hostile = '"</script>\\';

        $this->assertSame($hostile, self::redirectTarget(self::render('backend/login-form.twig', ['result' => ['path' => $hostile]])));

        $script = $this->page('search-modal', [], ['next-path' => $hostile, 'path' => $hostile])['postprocess'];
        $string = json_encode($hostile, JSON_HEX_TAG | JSON_UNESCAPED_SLASHES);

        $this->assertStringContainsString("\"next-path\": {$string}}", $script);
        $this->assertStringContainsString("perform({$string}, form, options);", $script);
    }

    public function testInvalidUtf8KeepsTheScriptValid() {
        $this->assertSame("/a\u{FFFD}", self::redirectTarget(self::render('backend/login-form.twig', ['result' => ['path' => "/a\xff"]])));
        $this->assertStringContainsString('"next-path": "\ufffd"}', $this->page('search-modal', [], ['next-path' => "\xff", 'path' => 'member'])['postprocess']);
    }

    public function testSearchModalKeepsNextPathParameters() {
        $script = $this->page('search-modal', [], ['next-path' => 'order/new/{{ id }}?a=1&b=2', 'path' => 'member'])['postprocess'];

        $this->assertMatchesRegularExpression('/"next-path": "[^"]*\?a=1(&|\\\\u0026)b=2"/', $script);
    }

    public function testDeploymentModal() {
        $result = ['buttons' => ['cancel' => ['ranking' => 1], 'update' => ['path' => 'deployment/update/abc', 'ranking' => 2]], 'data' => [['id' => 8, 'title' => self::HOSTILE], ['id' => 7, 'title' => '乙']], 'titles' => ['甲', '乙'], 'type' => 'ranking'];
        $response = $this->page('deployment-modal', $result);
        $html = $response['html'];
        $id = $this->one($html, '//div[contains(@class, "modal-body")]/div')->getAttribute('id');
        $ids = [];

        foreach (self::xpath($html)->query('//input[@name="id"]') as $input) {
            $ids[] = $input->getAttribute('value');
        }

        $this->assertSame(['8', '7'], $ids);
        $this->assertCountOf(0, $html, '//img');
        $this->assertSame("#{$id}", $this->one($html, '//button[@data-ajax="deployment/update/abc"]')->getAttribute('data-form'));
        $this->assertStringContainsString("Sortable.create({$id}, ", $response['postprocess']);
    }

    public function testDeploymentModalWithImages() {
        $html = self::withCfg('system.image-optimization', false, fn () => $this->page('deployment-modal', ['buttons' => [], 'data' => [['id' => 7, 'photo' => 'one.png']], 'image' => 'photo', 'titles' => [], 'type' => 'ranking']))['html'];

        $this->assertCountOf(1, $html, '//img[@src="/images/0/0/' . base64_urlencode('one.png') . '"]');
        $this->assertCountOf(1, $html, '//input[@name="id"][@value="7"]');
    }

    public function testOverviewIsAnEmptyPage() {
        $response = $this->page('overview');

        $this->assertSame('.content-wrapper', $response['target']);
        $this->assertSame('toggleMenu();', $response['postprocess']);
    }

    /** core 依 cfg 的檔名找樣板，寫錯時只有開啟該頁才會發現。 */
    public function testConfiguredTemplatesExist() {
        $checked = 0;

        foreach (require ADMINLTE_HOME . 'cfg/backend.php' as $name => $value) {
            if (is_string($value) && substr($value, -5) === '.twig') {
                $this->assertFileExists(ADMINLTE_HOME . "view/twig/{$value}", $name);
                $checked += 1;
            }
        }

        $this->assertGreaterThan(10, $checked);
        $this->assertFileExists(ADMINLTE_HOME . 'www/js/' . cfg('system.csrf-token-type') . '-token.js');
    }

}
