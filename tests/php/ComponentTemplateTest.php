<?php

namespace BackendAdminlte\Tests;

use BackendAdminlte\Tests\Support\Renderer;
use BackendAdminlte\Tests\Support\TemplateTestCase;

require_once __DIR__ . '/support/TemplateTestCase.php';

class ComponentTemplateTest extends TemplateTestCase {

    private $imageOptimization;

    private const OPTIONS = [1 => ['title' => '紅'], 2 => ['title' => '綠'], 3 => ['title' => '藍']];

    /** 開啟時 img 過濾器會讀實際的圖檔。 */
    protected function setUp(): void {
        $this->imageOptimization = cfg('system.image-optimization');

        set_cfg('system.image-optimization', false);
    }

    protected function tearDown(): void {
        set_cfg('system.image-optimization', $this->imageOptimization);
    }

    private static function component($type, $value, $style = [], $context = []) {
        // filename 的預設值與 core 的 matrix\db\column\File 相同
        $column = ($style['column'] ?? []) + ['filename' => '{{ _file.name }}', 'i18n' => 'backend.title'];
        $data = array_replace(['id' => 7, 'field' => $value], $context['data'] ?? []);

        return self::render('backend/component.twig', array_replace($context, [
            'controller' => $context['controller'] ?? Renderer::controller(),
            'data' => $data,
            'style' => array_replace(['name' => 'field', 'type' => $type], $style, ['column' => $column]),
        ]));
    }

    private static function readonlyComponent($type, $value, $column = [], $context = []) {
        return self::component($type, $value, ['column' => $column, 'readonly' => true], $context);
    }

    public function inputs() {
        return [
            'text' => ['text', 'abc', 'text', 'abc'],
            'email' => ['email', 'user@example.test', 'email', 'user@example.test'],
            'url' => ['url', 'https://example.test/?a=1&b=2', 'url', 'https://example.test/?a=1&b=2'],
            'integer' => ['integer', 0, 'number', '0'],
            'double' => ['double', 1.50, 'number', '1.5'],
            'double 0' => ['double', 0, 'number', '0'],
            'date' => ['date', '2020-01-02', 'text', '2020-01-02'],
            'timestamp' => ['timestamp', '2020-01-02 03:04:05', 'text', '2020-01-02 03:04:05'],
            'time' => ['time', '03:04', 'text', '03:04'],
            'color' => ['color', '#ff0000', 'text', '#ff0000'],
            'hidden' => ['hidden', 'secret', 'hidden', 'secret'],
        ];
    }

    /** @dataProvider inputs */
    public function testInputCarriesNameTypeAndValue($type, $value, $inputType, $expected) {
        $input = $this->one(self::component($type, $value), '//input');

        $this->assertSame('field', $input->getAttribute('name'));
        $this->assertSame($inputType, $input->getAttribute('type'));
        $this->assertSame($expected, $input->getAttribute('value'));
    }

    /** @dataProvider inputs */
    public function testInputWithoutValueHasNoValueAttribute($type) {
        $this->assertFalse($this->one(self::component($type, null), '//input')->hasAttribute('value'));
    }

    /** 清單內可編輯的欄位靠「欄位@編號」分辨是哪一列。 */
    public function testSuffixIsAppendedToEveryFieldName() {
        $types = ['text', 'color', 'hidden', 'html', 'password', 'tag', 'textarea', 'time', 'radio', 'select', 'checkbox-group', 'sortable-options', 'file', 'image', 'block-module'];

        foreach ($types as $type) {
            $html = self::component($type, null, ['column' => ['options' => self::OPTIONS]], ['suffix' => '@7']);
            $names = [];

            foreach (self::xpath($html)->query('//*[@name]') as $node) {
                $names[] = $node->getAttribute('name');
            }

            $this->assertNotSame([], $names, $type);

            foreach ($names as $name) {
                $this->assertMatchesRegularExpression('/^field(#filename)?@7$/', $name, $type);
            }
        }
    }

    public function testPatternsAreTranslatedForTheDatePickers() {
        $cases = [
            ['date', 'Y-m-d', 'YYYY-MM-DD', '//input/@data-pattern'],
            ['timestamp', 'Y-m-d H:i:s', 'YYYY-MM-DD HH:mm:ss', '//input/@data-pattern'],
            ['time', 'H:i', 'HH:mm', '//div[@data-format="time"]/@data-pattern'],
        ];

        foreach ($cases as list($type, $pattern, $expected, $query)) {
            $this->assertSame($expected, $this->one(self::component($type, null, ['column' => ['pattern' => $pattern]]), $query)->value, $type);
        }
    }

    public function testUnitIsShownAfterNumbers() {
        foreach (['integer', 'double'] as $type) {
            $html = self::component($type, 1, ['column' => ['unit' => 'backend.username']]);

            $this->assertSame([i18n('backend.username')], self::texts($html, '//span[contains(@class, "input-group-text")]'), $type);
        }
    }

    public function testDisabledAndPlaceholder() {
        foreach (['text', 'email', 'integer', 'double', 'date', 'timestamp', 'time', 'color', 'password'] as $type) {
            $input = $this->one(self::component($type, null, ['disabled' => true, 'placeholder' => 'a"b']), '//input');

            $this->assertTrue($input->hasAttribute('disabled'), $type);
            $this->assertSame('a"b', $input->getAttribute('placeholder'), $type);
        }

        $textarea = $this->one(self::component('textarea', null, ['disabled' => true, 'placeholder' => 'x']), '//textarea');

        $this->assertTrue($textarea->hasAttribute('disabled'));
        $this->assertSame('x', $textarea->getAttribute('placeholder'));
    }

    public function testPasswordNeverEchoesTheValue() {
        $this->assertStringNotContainsString('hash-value', self::component('password', 'hash-value'));
        $this->assertStringNotContainsString('hash-value', self::readonlyComponent('password', 'hash-value'));
    }

    public function testTextValuesAreEscapedInEditableComponents() {
        $types = ['text', 'email', 'url', 'integer', 'date', 'timestamp', 'time', 'color', 'hidden', 'textarea', 'html', 'tag', 'place'];

        foreach ($types as $type) {
            $html = self::component($type, self::HOSTILE);

            $this->assertCountOf(0, $html, '//img');

            $field = $this->one($html, '//*[@name="field"]');
            $this->assertSame(self::HOSTILE, $field->nodeName === 'textarea' ? $field->textContent : $field->getAttribute('value'), $type);
        }
    }

    public function testTextValuesAreEscapedInReadonlyComponents() {
        foreach (['text', 'date', 'time', 'timestamp', 'integer', 'place', 'tag', 'email', 'url', 'color', 'textarea', 'html'] as $type) {
            $this->assertCountOf(0, self::readonlyComponent($type, self::HOSTILE), '//img');
        }
    }

    public function testOptionTitlesAreEscapedInEditableComponents() {
        $options = [1 => ['title' => self::HOSTILE]];

        foreach (['select', 'radio', 'checkbox-group', 'sortable-options'] as $type) {
            $html = self::component($type, 1, ['column' => ['options' => $options]]);

            $this->assertCountOf(0, $html, '//img');
            $this->assertStringContainsString(self::HOSTILE, self::xpath($html)->document->textContent, $type);
        }
    }

    public function optionComponents() {
        return [['select'], ['radio'], ['checkbox-group'], ['sortable-options']];
    }

    /** @dataProvider optionComponents */
    public function testOptionTitlesAreEscapedInReadonlyComponents($type) {
        $html = self::readonlyComponent($type, 1, ['options' => [1 => ['title' => self::HOSTILE]]]);

        $this->assertCountOf(0, $html, '//img');
        $this->assertSame([self::HOSTILE], self::texts($html, '//div'));
    }

    /** separator 由開發者在欄位設定，可以是 HTML。 */
    public function testReadonlySeparatorMayBeHtml() {
        $html = self::readonlyComponent('select', '1,3', ['options' => self::OPTIONS, 'separator' => '<br>']);

        $this->assertCountOf(1, $html, '//br');
    }

    public function testReadonlyOptionsShowTitles() {
        $column = ['options' => self::OPTIONS];

        $this->assertSame(['綠'], self::texts(self::readonlyComponent('select', 2, $column), '//div'));
        $this->assertSame(['綠'], self::texts(self::readonlyComponent('radio', 2, $column), '//div'));
        $this->assertSame(['紅,藍'], self::texts(self::readonlyComponent('checkbox-group', '1,3', $column), '//div'));
        $this->assertSame(['紅、藍'], self::texts(self::readonlyComponent('sortable-options', '1,3', $column + ['separator' => '、']), '//div'));
        $this->assertSame([''], self::texts(self::readonlyComponent('select', null, $column), '//div'));
        $this->assertSame([''], self::texts(self::readonlyComponent('radio', 99, $column), '//div'));
    }

    public function testBooleanValueSelectsTheMatchingRadio() {
        $options = ['true' => ['title' => '是'], 'false' => ['title' => '否']];
        $html = self::component('radio', false, ['column' => ['options' => $options]]);

        $this->assertSame('false', $this->one($html, '//input[@checked]')->getAttribute('value'));
        $this->assertSame(['否'], self::texts(self::readonlyComponent('radio', false, ['options' => $options]), '//div'));
    }

    public function testRadioWithoutValueChecksNothing() {
        $html = self::component('radio', null, ['column' => ['options' => [0 => ['title' => '零'], 1 => ['title' => '壹']]]]);

        $this->assertCountOf(2, $html, '//input');
        $this->assertCountOf(0, $html, '//input[@checked]');

        foreach ([0, '0'] as $value) {
            $html = self::component('radio', $value, ['column' => ['options' => [0 => ['title' => '零'], 1 => ['title' => '壹']]]]);

            $this->assertSame('0', $this->one($html, '//input[@checked]')->getAttribute('value'));
        }
    }

    public function testRadioLabelsBelongToTheirInputs() {
        $html = self::component('radio', 2, ['column' => ['options' => self::OPTIONS]]);

        foreach (self::xpath($html)->query('//input') as $input) {
            $this->assertCountOf(1, $html, "//label[@for='{$input->getAttribute('id')}']");
        }
    }

    public function testCheckboxGroupChecksSelectedValuesOnly() {
        $options = self::OPTIONS + [12 => ['title' => '黑']];
        $html = self::component('checkbox-group', '12,3', ['column' => ['options' => $options]]);

        $this->assertCountOf(4, $html, '//input');
        $this->assertCountOf(2, $html, '//input[@checked]');
        $this->assertCountOf(1, $html, '//input[@checked][@value="12"]');
        $this->assertCountOf(1, $html, '//input[@checked][@value="3"]');
    }

    public function testBlockModuleOffersEveryModule() {
        $html = self::component('block-module', null, ['column' => ['options' => ['banner' => ['title' => '橫幅'], 'text' => ['title' => '文字']]]]);

        $this->assertCountOf(2, $html, '//input[@type="radio"][@name="field"]');
        $this->assertCountOf(1, $html, '//img[@src="/assets/block-module/banner.png"]');
    }

    public function testDisabledOptionsCannotBeChanged() {
        foreach (['radio', 'select'] as $type) {
            $html = self::component($type, 1, ['column' => ['options' => self::OPTIONS], 'disabled' => true]);

            $this->assertCountOf(0, $html, '//input[not(@disabled)] | //select[not(@disabled)]');
        }
    }

    public function testDisabledCheckboxGroupCannotBeChanged() {
        $html = self::component('checkbox-group', '1', ['column' => ['options' => self::OPTIONS], 'disabled' => true]);

        $this->assertCountOf(0, $html, '//input[not(@disabled)]');
    }

    public function testDisabledSortableOptionsCannotBeChanged() {
        $html = self::component('sortable-options', '1', ['column' => ['options' => self::OPTIONS], 'disabled' => true]);

        $this->assertCountOf(0, $html, '//*[@role="button"] | //i | //div[contains(@class, "options-unchecked")]');
        $this->assertSame('1', $this->one($html, '//input[@name="field"]')->getAttribute('value'));
    }

    public function testSelectMarksCurrentValue() {
        $html = self::component('select', 2, ['column' => ['options' => self::OPTIONS]]);

        $this->assertCountOf(4, $html, '//option');
        $this->assertSame('2', $this->one($html, '//option[@selected]')->getAttribute('value'));
        $this->assertCountOf(0, $html, '//select[@multiple]');
    }

    public function testRequiredSelectDropsTheBlankOptionOnceItHasAValue() {
        $column = ['options' => self::OPTIONS];

        $this->assertCountOf(1, self::component('select', null, ['column' => $column, 'required' => true]), '//option[@value=""]');
        $this->assertCountOf(0, self::component('select', 2, ['column' => $column, 'required' => true]), '//option[@value=""]');
    }

    public function testMultipleSelectHasNoBlankOption() {
        $html = self::component('select', '1,3', ['column' => ['multiple' => true, 'options' => self::OPTIONS]]);

        $this->assertCountOf(1, $html, '//select[@multiple]');
        $this->assertCountOf(0, $html, '//option[@value=""]');
        $this->assertCountOf(2, $html, '//option[@selected]');
    }

    public function testSelectInFilterIsMultiple() {
        $this->assertCountOf(1, self::component('select', null, ['column' => ['options' => self::OPTIONS], 'search' => null]), '//select[@multiple]');
    }

    public function testSelectWithTenAssociatedOptionsIsSearchable() {
        $options = array_fill(1, 10, ['title' => 'x']);
        $column = ['association' => 'category', 'options' => $options];

        $this->assertCountOf(1, self::component('select', null, ['column' => $column]), '//select[@data-searchable]');

        array_pop($column['options']);

        $this->assertCountOf(0, self::component('select', null, ['column' => $column]), '//select[@data-searchable]');
    }

    public function testSelectCreationButtonTarget() {
        $column = ['association' => 'category', 'creation' => true, 'options' => self::OPTIONS];

        $this->assertSame('category/new', $this->one(self::component('select', null, ['column' => $column]), '//button/@data-ajax')->value);

        $column['creation'] = 'shop/category';

        $this->assertSame('shop/category/new', $this->one(self::component('select', null, ['column' => $column]), '//button/@data-ajax')->value);
    }

    public function testCascadeSelectPreselectsTheParent() {
        $model = new class() {

            public function query() {
                return [['id' => 10, 'title' => '北區'], ['id' => 20, 'title' => '南區']];
            }

        };

        $html = self::component('select', 2, ['column' => [
            'cascade' => ['foreign' => ['model' => $model], 'target' => ['name' => 'id']],
            'options' => [1 => ['parent_id' => 10, 'title' => '甲'], 2 => ['parent_id' => 20, 'title' => '乙']],
        ]]);

        $this->assertSame('20', $this->one($html, '//select[@data-cascade="field"]/option[@selected]')->getAttribute('value'));
        $this->assertSame('20', $this->one($html, '//select[@name="field"]/option[@selected]')->getAttribute('data-parent-id'));
    }

    public function testSortableOptionsKeepTheStoredOrder() {
        $html = self::component('sortable-options', '3,1', ['column' => ['options' => self::OPTIONS]]);

        $this->assertSame(['藍', '紅'], self::texts($html, '//div[contains(@class, "options-checked")]/div'));
        $this->assertSame(['綠'], self::texts($html, '//div[contains(@class, "options-unchecked")]/div'));
        $this->assertCountOf(2, $html, '//input[@name="field"]');
    }

    public function testEmptySortableOptionsStillSubmitTheField() {
        $this->assertSame('', $this->one(self::component('sortable-options', null, ['column' => ['options' => self::OPTIONS]]), '//input[@name="field"]')->getAttribute('value'));
    }

    public function testCheckboxTreeChecksGrantedTags() {
        $nodes = [
            'shop' => ['label' => '商店', 'nodes' => ['shop/order' => ['label' => '訂單', 'labels' => ['query' => '查詢', 'update' => '修改'], 'ranking' => 1, 'tags' => ['query', 'update']]], 'ranking' => 2],
            'user' => ['label' => '帳號', 'labels' => ['query' => '查詢'], 'ranking' => 1, 'tags' => ['query']],
            'empty' => ['label' => '不顯示', 'ranking' => 3],
        ];

        $html = self::component('checkbox-tree', ['shop/order' => ['query' => true], 'user' => ['query' => true]], ['column' => ['options' => $nodes]]);

        $this->assertStringNotContainsString('不顯示', $html);
        $this->assertCountOf(1, $html, '//input[@checked][@value="shop/order:query"]');
        $this->assertCountOf(1, $html, '//input[not(@checked)][@value="shop/order:update"]');
        $this->assertCountOf(1, $html, '//input[@checked][@data-all][@data-group="user"]');
        $this->assertCountOf(1, $html, '//input[not(@checked)][@data-all][@data-group="shop/order"]');
        $this->assertLessThan(strpos($html, '商店'), strpos($html, '帳號'));
    }

    public function testTagListsOptionTitles() {
        $textarea = $this->one(self::component('tag', '紅,藍', ['column' => ['options' => self::OPTIONS]]), '//textarea');

        $this->assertSame('紅,綠,藍', $textarea->getAttribute('data-options'));
        $this->assertSame('紅,藍', $textarea->textContent);
    }

    public function testHtmlEditorOptions() {
        $textarea = $this->one(self::component('html', '<p>x</p>', ['disabled' => true, 'editorClass' => 'article', 'placeholder' => '內容']), '//textarea[@data-format="html"]');

        $this->assertTrue($textarea->hasAttribute('data-disabled'));
        $this->assertSame('article', $textarea->getAttribute('data-editor-class'));
        $this->assertSame('內容', $textarea->getAttribute('data-placeholder'));
        $this->assertSame('<p>x</p>', $textarea->textContent);
    }

    public function testSearchShowsTheTitleAndSubmitsTheId() {
        $html = self::component('search', 5, ['column' => ['passive' => true, 'path' => 'member', 'title' => 'member.name']], ['data' => ['member.name' => '王小明']]);

        $this->assertSame('王小明', $this->one($html, '//input[@data-node="member"]')->getAttribute('value'));
        $this->assertSame('5', $this->one($html, '//input[@name="field"]')->getAttribute('value'));
        $this->assertSame('search-modal?path=member&passive=1', $this->one($html, '//button')->getAttribute('data-ajax'));
    }

    /** 以 null 當陣列鍵的棄用訊息從 PHP 8.5 才有，較舊的版本測不到。 */
    private static function withoutDeprecation($render) {
        $deprecations = [];

        set_error_handler(function ($level, $message) use (&$deprecations) {
            $deprecations[] = $message;

            return true;
        }, E_DEPRECATED);

        try {
            $html = $render();
        } finally {
            restore_error_handler();
        }

        self::assertSame([], $deprecations);

        return $html;
    }

    public function testSearchWithoutATitleIsBlankAndRaisesNoDeprecation() {
        $html = self::withoutDeprecation(function () {
            return self::component('search', 5, ['column' => ['path' => 'member', 'title' => null]]);
        });

        $this->assertSame('', $this->one($html, '//input[@data-node="member"]')->getAttribute('value'));
    }

    public function testReadonlyRadioWithoutValueIsBlankAndRaisesNoDeprecation() {
        $html = self::withoutDeprecation(function () {
            return self::readonlyComponent('radio', null, ['options' => self::OPTIONS]);
        });

        $this->assertSame('', trim(strip_tags($html)));
        $this->assertSame('綠', trim(strip_tags(self::readonlyComponent('radio', 2, ['options' => self::OPTIONS]))));
    }

    public function testCascadeSelectWithoutValueRaisesNoDeprecation() {
        $html = self::withoutDeprecation(function () {
            return self::component('select', null, ['column' => ['cascade' => ['target' => ['name' => 'parent']], 'options' => [1 => ['parent_id' => 9, 'title' => '紅']]]]);
        });

        $this->assertCountOf(1, $html, '//select[@data-cascade="field"]');
    }

    public function testSearchTextHasAButton() {
        $html = self::component('search-text', 'abc');

        $this->assertSame('abc', $this->one($html, '//input[@name="field"]')->getAttribute('value'));
        $this->assertCountOf(1, $html, '//button');
    }

    public function testPlaceSubmitsCoordinates() {
        $html = self::component('place', '台北', ['column' => ['latitude' => 'lat']], ['data' => ['lat' => 25.03, 'longitude' => 121.5]]);

        $this->assertSame('25.03', $this->one($html, '//input[@name="lat"]')->getAttribute('value'));
        $this->assertSame('121.5', $this->one($html, '//input[@name="longitude"]')->getAttribute('value'));
        $this->assertSame('lat', $this->one($html, '//div[contains(@class, "google-map")]')->getAttribute('data-latitude'));
    }

    public function testReadonlyDoubleDropsTrailingZeros() {
        $this->assertSame(['1.5'], self::texts(self::readonlyComponent('double', '1.500000'), '//div'));
        $this->assertSame(['0'], self::texts(self::readonlyComponent('double', 0), '//div'));
        $this->assertSame([''], self::texts(self::readonlyComponent('double', null), '//div'));
    }

    public function testLongTextIsTruncatedToOneLine() {
        $this->assertSame(['一二 三四'], self::texts(self::readonlyComponent('textarea', " 一二\n\n三四 "), '//div'));
        $this->assertSame([str_repeat('長', 20) . '...'], self::texts(self::readonlyComponent('textarea', str_repeat('長', 30)), '//div'));
        $this->assertSame(['粗體 文字'], self::texts(self::readonlyComponent('html', "<p><b>粗體</b>\n文字</p>"), '//div'));
    }

    public function testHiddenAndCheckboxTreeAreNotListed() {
        foreach (['hidden', 'checkbox-tree'] as $type) {
            $this->assertSame('', trim(self::readonlyComponent($type, 'secret')), $type);
        }
    }

    public function testReadonlyLinks() {
        $this->assertSame('mailto:user@example.test', $this->one(self::readonlyComponent('email', 'user@example.test'), '//a')->getAttribute('href'));
        $this->assertSame('https://example.test/', $this->one(self::readonlyComponent('url', 'https://example.test/'), '//a')->getAttribute('href'));
        $this->assertStringContainsString('fa-facebook', self::readonlyComponent('url', 'https://example.test/', ['useIcon' => 'facebook']));
        $this->assertCountOf(0, self::readonlyComponent('url', null), '//a');
        $this->assertCountOf(0, self::readonlyComponent('email', null), '//a');
    }

    /** 既有資料可能在 core 的 url 驗證器擋下之前就已存入。 */
    /** @dataProvider scriptUrls */
    public function testReadonlyUrlDoesNotLinkToScripts($url) {
        $html = self::readonlyComponent('url', $url);

        $this->assertCountOf(0, $html, '//a');
        $this->assertStringContainsString('alert(1)', self::texts($html, '//div')[0]);
    }

    /** @dataProvider scriptUrls */
    public function testEmbeddedUrlDoesNotLoadScripts($url) {
        $this->assertCountOf(0, self::component('url', $url, ['column' => ['embed' => true]]), '//iframe');
    }

    public function scriptUrls() {
        return [
            ['javascript://example.test/%0aalert(1)'],
            [' JavaScript:alert(1)'],
            ["java\tscript:alert(1)"],
            ["\x01javascript:alert(1)"],
            ['data:text/html,<script>alert(1)</script>'],
            ['vbscript:alert(1)'],
        ];
    }

    public function testOtherUrlsAreStillLinked() {
        foreach (['http://example.test/?a=b:c', 'line://ti/p/x', 'mailto:user@example.test', 'www.example.test/a', '/files/a.pdf', '?p=1', '//example.test'] as $url) {
            $this->assertSame($url, $this->one(self::readonlyComponent('url', $url), '//a')->getAttribute('href'));
        }
    }

    public function testEmbeddedUrlUsesAnIframe() {
        $html = self::component('url', 'https://example.test/', ['column' => ['embed' => true]]);

        $this->assertSame('https://example.test/', $this->one($html, '//iframe')->getAttribute('src'));
        $this->assertCountOf(0, $html, '//input');
    }

    public function testAnchorKinds() {
        foreach ([true, false] as $readonly) {
            $anchor = fn ($column) => self::component('anchor', '開啟', ['column' => $column, 'readonly' => $readonly]);

            $this->assertSame('_blank', $this->one($anchor(['href' => 'https://example.test/{{ id }}']), '//a[@href="https://example.test/7"]')->getAttribute('target'));
            $this->assertTrue($this->one($anchor(['href' => 'order/{{ id }}', 'link' => true]), '//a[@href="order/7"]')->hasAttribute('data-ajax'));
            $this->assertSame('modal', $this->one($anchor(['href' => 'order/{{ id }}']), '//button[@data-ajax="order/7"]')->getAttribute('data-args'));
        }
    }

    public function testCounterLinksToTheSublist() {
        $column = ['alias' => 'item', 'relation' => ['column' => ['name' => 'id']]];
        $context = ['controller' => Renderer::controller(['node' => '/order'])];

        $this->assertSame('order/7/item', $this->one(self::readonlyComponent('counter', 3, $column, $context), '//a')->getAttribute('href'));
        $this->assertSame('items/7', $this->one(self::component('counter', 3, ['column' => ['href' => 'items/{{ id }}']]), '//a')->getAttribute('href'));
    }

    public function testCounterWithoutPermissionShowsADash() {
        $html = self::render('backend/component.twig', ['data' => ['id' => 7], 'style' => ['column' => [], 'name' => 'field', 'readonly' => true, 'type' => 'counter']]);

        $this->assertSame('-', trim($html));
    }

    private static function files() {
        Renderer::storeFile('one.pdf', ['description' => '說明 "一"', 'id' => 11, 'name' => '合約.pdf']);
        Renderer::storeFile('two.png', ['description' => null, 'id' => 12, 'name' => 'two.png']);

        return 'one.pdf,two.png';
    }

    public function testFileListsStoredFiles() {
        $html = self::component('file', self::files(), ['column' => ['multiple' => true]]);
        $link = $this->one($html, '//a[@href="/files/one.pdf"]');

        $this->assertSame('合約.pdf', trim($link->textContent));
        $this->assertSame('合約.pdf', $link->getAttribute('download'));
        $this->assertSame('說明 "一"', $link->getAttribute('title'));
        $this->assertCountOf(1, $html, '//button[@data-ajax="file-info/11"]');
        $this->assertCountOf(2, $html, '//button[@data-remove-attachment]');
        $this->assertCountOf(2, $html, '//input[@type="hidden"][@name="field"]');
        $this->assertCountOf(1, $html, '//input[@type="file"][@multiple]');
    }

    /** Twig 3.28.0 前後，include() 的結果指定給變數後是否再跳脫並不相同。 */
    public function testFileNameIsEscapedOnlyOnce() {
        Renderer::storeFile('special.pdf', ['description' => null, 'id' => 13, 'name' => 'A & <B>.pdf']);

        foreach ([true, false] as $readonly) {
            $link = $this->one(self::component('file', 'special.pdf', ['readonly' => $readonly]), '//a');

            $this->assertSame('A & <B>.pdf', trim($link->textContent));
            $this->assertSame('A & <B>.pdf', $link->getAttribute('download'));
        }
    }

    public function testFileNameTemplateUsesRowData() {
        self::files();

        $html = self::component('file', 'one.pdf', ['column' => ['filename' => '訂單{{ id }}.pdf']]);

        $this->assertSame('訂單7.pdf', $this->one($html, '//a')->getAttribute('download'));
    }

    public function testSingleAttachmentHidesThePickerUntilRemoved() {
        self::files();

        foreach (['file', 'image'] as $type) {
            $this->assertStringContainsString('d-none', $this->one(self::component($type, 'two.png'), '//button[contains(@class, "attachment-picker")]')->getAttribute('class'), $type);

            $html = self::component($type, null);

            $this->assertStringNotContainsString('d-none', $this->one($html, '//button[contains(@class, "attachment-picker")]')->getAttribute('class'), $type);
            $this->assertCountOf(1, $html, '//input[@type="hidden"][@name="field"]');
            $this->assertCountOf(1, $html, '//input[@type="hidden"][@name="field#filename"]');
        }
    }

    public function testDisabledAttachmentsCannotBeChanged() {
        self::files();

        foreach (['file', 'image'] as $type) {
            foreach (['two.png', null] as $value) {
                $html = self::component($type, $value, ['disabled' => true]);

                $this->assertCountOf(0, $html, '//input[@type="file"]');
                $this->assertCountOf(0, $html, '//button[@data-remove-attachment]');
                $this->assertCountOf(0, $html, '//button[contains(@class, "attachment-picker")][not(@disabled)]');
            }
        }
    }

    public function testImageShowsPreviewAndSize() {
        $html = self::component('image', self::files(), ['column' => ['height' => 80, 'multiple' => true, 'width' => 120]]);

        $this->assertCountOf(1, $html, '//a[@data-toggle="lightbox"][@href="/images/0/0/' . base64_urlencode('two.png') . '"]');
        $this->assertCountOf(1, $html, '//img[@alt="合約.pdf"]');
        $this->assertCountOf(2, $html, '//div[@style="width:120px"]');
        $this->assertCountOf(2, $html, '//div[@style="height:80px"]');
        $this->assertSame('image/*', $this->one($html, '//input[@type="file"]')->getAttribute('accept'));
    }

    public function testReadonlyFilesAreAllListed() {
        $html = self::readonlyComponent('file', self::files());

        $this->assertSame(['合約.pdf', 'two.png'], self::texts($html, '//a'));

        $html = self::readonlyComponent('file', 'two.png', ['useIcon' => 'export']);

        $this->assertCountOf(1, $html, '//a/i[contains(@class, "fa-file-export")]');
    }

    public function testReadonlySingleImage() {
        $html = self::readonlyComponent('image', self::files());

        $this->assertCountOf(1, $html, '//img');
        $this->assertCountOf(0, self::readonlyComponent('image', null), '//img');
    }

    public function testReadonlyMultipleImagesAreAllListed() {
        $html = self::readonlyComponent('image', self::files(), ['multiple' => true]);

        $this->assertCountOf(2, $html, '//img');
    }

}
