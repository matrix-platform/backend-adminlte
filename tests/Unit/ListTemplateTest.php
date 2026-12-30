<?php

namespace BackendAdminlte\Tests\Unit;

use BackendAdminlte\Tests\Support\Renderer;
use BackendAdminlte\Tests\Support\TemplateTestCase;
use Throwable;
use Twig\Sandbox\SecurityError;

class ListTemplateTest extends TemplateTestCase {

    private const ROWS = [
        ['id' => 7, 'name' => '甲', 'price' => 10, '.visible' => true],
        ['id' => 8, 'name' => '乙', 'price' => 20, '.visible' => false],
    ];

    private static function style($name, $style = []) {
        return array_replace(['column' => ['i18n' => 'backend.username'], 'name' => $name, 'readonly' => true, 'type' => 'text'], $style);
    }

    private static function result($values = []) {
        return array_replace([
            'actions' => [],
            'backward' => null,
            'breadcrumbs' => [],
            'buttons' => [],
            'controls' => [],
            'count' => 2,
            'data' => self::ROWS,
            'filters' => [],
            'groups' => [],
            'orders' => [],
            'page' => 1,
            'parameters' => [],
            'path' => 'product',
            'size' => 10,
            'styles' => [self::style('name')],
            'switches' => [],
        ], $values);
    }

    private function page($template, $result = [], $form = [], $controller = []) {
        return $this->response(self::render("backend/{$template}.twig", [
            'controller' => Renderer::controller($controller),
            'form' => $form,
            'result' => self::result($result),
        ]));
    }

    public function testListReplacesTheContentAndInitialisesItself() {
        $response = $this->page('list');
        $id = $this->one($response['html'], '//table')->getAttribute('id');

        $this->assertSame('.content-wrapper', $response['target']);
        $this->assertStringContainsString("initForm($(\"#{$id}, #{$id}_filter\"));", $response['postprocess']);
        $this->assertStringContainsString('toggleMenu();', $response['postprocess']);
    }

    public function testRowsAreNumberedAcrossPages() {
        $html = $this->page('list', ['count' => 22, 'page' => 3])['html'];

        $this->assertSame(['21', '22'], self::texts($html, '//tbody/tr/td[1]'));
        $this->assertSame(['甲', '乙'], self::texts($html, '//td[@data-column="name"]'));
    }

    public function testEmptyListSpansEveryColumn() {
        $html = $this->page('list', [
            'actions' => ['view' => ['path' => 'product/{{ id }}', 'ranking' => 1]],
            'controls' => ['delete' => ['least' => 1, 'path' => 'product/delete', 'ranking' => 1]],
            'count' => 0,
            'data' => [],
            'styles' => [self::style('name'), self::style('price')],
            'switches' => ['visible' => ['ranking' => 1]],
        ])['html'];

        $this->assertSame(count(self::texts($html, '//th')), (int) $this->one($html, '//tbody//td')->getAttribute('colspan'));
        $this->assertSame([i18n('error.data-not-found')], self::texts($html, '//tbody//td'));
    }

    /** passive 的清單在查詢前沒有資料，與「查無資料」不同。 */
    public function testListWithoutDataHasNoTable() {
        $this->assertCountOf(0, $this->page('list', ['count' => 0, 'data' => null])['html'], '//table');
    }

    public function testCheckboxesAppearOnlyWhenAControlNeedsSelection() {
        $new = ['link' => true, 'path' => 'product/new', 'ranking' => 1];

        $this->assertCountOf(0, $this->page('list', ['controls' => ['new' => $new]])['html'], '//input[@type="checkbox"]');

        $html = $this->page('list', ['controls' => ['new' => $new, 'export' => ['least' => 0, 'path' => 'product', 'ranking' => 2]]])['html'];

        $this->assertCountOf(1, $html, '//input[@data-all]');
        $this->assertCountOf(1, $html, '//input[@data-id="7"]');
        $this->assertCountOf(1, $html, '//input[@data-id="8"]');
    }

    public function testColumnHeaderCyclesThroughOrders() {
        $href = fn ($orders) => $this->one($this->page('list', ['orders' => $orders, 'parameters' => ['q' => 'x']])['html'], '//th/a')->getAttribute('href');

        $this->assertSame('product?q=x&o=name', $href([]));
        $this->assertSame('product?q=x&o=-name', $href(['name' => 1]));
        $this->assertSame('product?q=x', $href(['name' => -1]));
    }

    public function testUnorderedColumnHasNoSortLink() {
        $style = self::style('name', ['column' => ['i18n' => 'backend.username', 'unordered' => true]]);

        $this->assertCountOf(0, $this->page('list', ['styles' => [$style]])['html'], '//th/a');
    }

    public function testActionsAreSortedAndKeepTheWayBack() {
        $html = $this->page('list', [
            'actions' => [
                'clone' => ['link' => true, 'path' => 'product/new/{{ id }}', 'ranking' => 200],
                'view' => ['path' => 'product/{{ id }}', 'ranking' => 100],
                'removed' => null,
            ],
            'backward' => ['r' => 'cD0y'],
            'data' => [self::ROWS[0]],
        ])['html'];

        $this->assertSame('product/new/7?r=cD0y', $this->one($html, '//tbody//a[@data-ajax]')->getAttribute('href'));
        $this->assertSame('modal', $this->one($html, '//tbody//button[@data-ajax="product/7"]')->getAttribute('data-args'));
        $this->assertLessThan(strpos($html, 'product/new/7'), strpos($html, 'data-ajax="product/7"'));
    }

    public function testSwitchReflectsTheRow() {
        $html = $this->page('list', ['switches' => ['visible' => ['ranking' => 1]]])['html'];

        $this->assertTrue($this->one($html, '//input[@id="visible:product/7"]')->hasAttribute('checked'));
        $this->assertFalse($this->one($html, '//input[@id="visible:product/8"]')->hasAttribute('checked'));
    }

    public function testSubtotalSumsMarkedColumns() {
        $price = self::style('price', ['column' => ['i18n' => 'backend.username', 'subtotal' => true]]);
        $html = $this->page('list', ['styles' => [self::style('name'), $price]])['html'];

        $this->assertSame([i18n('backend.subtotal'), '', '30'], self::texts($html, '//tbody/tr[last()]/td'));
    }

    public function testEditableColumnsCarryTheRowId() {
        $html = $this->page('list', ['styles' => [self::style('name', ['readonly' => false])]])['html'];

        $this->assertSame('甲', $this->one($html, '//input[@name="name@7"]')->getAttribute('value'));
        $this->assertSame('乙', $this->one($html, '//input[@name="name@8"]')->getAttribute('value'));
    }

    public function testControlKinds() {
        $html = $this->page('list', [
            'backward' => ['r' => 'cD0y'],
            'controls' => [
                'new' => ['link' => true, 'path' => 'product/new', 'ranking' => 1],
                'delete' => ['least' => 1, 'path' => 'product/delete', 'ranking' => 2],
                'export' => ['least' => 0, 'parameters' => ['export' => 1], 'path' => 'product', 'ranking' => 3],
                'import' => ['path' => 'product/import', 'ranking' => 4, 'upload' => true],
                'dialog' => ['path' => 'product/dialog', 'ranking' => 5],
            ],
        ])['html'];

        $this->assertCountOf(1, $html, '//a[@href="product/new?r=cD0y"]');
        $this->assertTrue($this->one($html, '//button[@data-ajax="product/delete"][@data-least="1"]')->hasAttribute('disabled'));
        $this->assertFalse($this->one($html, '//button[@data-ajax="product?export=1"][@data-least="0"]')->hasAttribute('disabled'));
        $this->assertCountOf(1, $html, '//span[input[@type="file"][@data-ajax="product/import"]]/button[@data-upload]');
        $this->assertCountOf(1, $html, '//button[@data-ajax="product/dialog?r=cD0y"][@data-args="modal"]');
    }

    /** 網址沒有任何參數時，core 不會提供 backward。 */
    public function testControlParametersWorkWithoutBackward() {
        $html = $this->page('list', ['controls' => ['dialog' => ['parameters' => ['a' => 1], 'path' => 'product/dialog', 'ranking' => 1]]])['html'];

        $this->assertCountOf(1, $html, '//button[@data-ajax="product/dialog?a=1"]');
    }

    public function testPathDataIsEscapedOnlyOnce() {
        $html = $this->page('list', [
            'actions' => ['view' => ['path' => 'product?a={{ name }}&copy=1', 'ranking' => 1]],
            'controls' => ['dialog' => ['path' => 'dialog/{{ q }}', 'ranking' => 1]],
            'data' => [['id' => 7, 'name' => 'a&"b']],
        ], ['q' => 'x&"y'])['html'];

        $this->assertSame('product?a=a&"b&copy=1', $this->one($html, '//td//button')->getAttribute('data-ajax'));
        $this->assertCountOf(1, $html, "//button[@data-ajax='dialog/x&\"y']");
    }

    public function testGroupFilterLinks() {
        $html = $this->page('list', ['groups' => [0, 1, 2], 'parameters' => ['g' => 1, 'q' => 'x']], ['g' => 1])['html'];

        $this->assertSame([i18n('options/list-group.0'), i18n('options/list-group.1'), i18n('options/list-group.2')], self::texts($html, '//a[contains(@class, "dropdown-item")]'));
        $this->assertCountOf(1, $html, '//a[@href="product?q=x"]');
        $this->assertCountOf(1, $html, '//a[@href="product?g=2&q=x"]');
    }

    private static function filters() {
        return [
            self::style('name', ['readonly' => null, 'search' => 'like']),
            self::style('created', ['column' => ['i18n' => 'backend.log-time', 'pattern' => 'Y-m-d H:i:s'], 'readonly' => null, 'search' => 'between', 'type' => 'timestamp']),
        ];
    }

    public function testFiltersKeepTheCurrentConditions() {
        $html = $this->page('list', ['filters' => self::filters()], [], ['conditions' => ['name' => '甲', 'created' => '2020-01-01 00:00:00', '-created' => '2020-01-31 23:59:59']])['html'];

        $this->assertSame('甲', $this->one($html, '//form[@data-search]//input[@name="name"]')->getAttribute('value'));
        $this->assertSame('2020-01-01 00:00:00', $this->one($html, '//input[@name="created"]')->getAttribute('value'));
        $this->assertSame('2020-01-31 23:59:59', $this->one($html, '//input[@name="-created"]')->getAttribute('value'));
        $this->assertCountOf(1, $html, '//form//button[@type="submit"]');
    }

    public function testTimestampRangeStacksOnSmallScreens() {
        $html = $this->page('list', ['filters' => self::filters()])['html'];

        $this->assertCountOf(2, $html, '//div[contains(@class, "col-sm-6")]');
    }

    public function testSimpleFiltersShowOnlyTheSelectedField() {
        $filters = self::filters();
        $filters[1]['selected'] = true;
        $html = $this->page('list', ['simple_filters' => $filters])['html'];

        $this->assertSame('created', $this->one($html, '//select[@data-search]/option[@selected]')->getAttribute('value'));
        $this->assertCountOf(1, $html, '//div[@data-name="name"][contains(@class, "d-none")]');
        $this->assertCountOf(2, $html, '//div[@data-name="created"][not(contains(@class, "d-none"))]');
        $this->assertCountOf(1, $html, '//input[@name="-created"]');
    }

    public function testListButtonsSubmitTheTable() {
        $html = $this->page('list', ['buttons' => [['path' => 'product/save', 'ranking' => 1, 'type' => 'update']]])['html'];
        $id = $this->one($html, '//table')->getAttribute('id');

        $this->assertSame("#{$id}", $this->one($html, '//button[@data-ajax="product/save"]')->getAttribute('data-form'));
    }

    private function pages($count, $page, $size = 10) {
        return self::texts($this->page('list', ['count' => $count, 'page' => $page, 'size' => $size])['html'], '//ul[contains(@class, "pagination")]/li');
    }

    public function testPagerWindow() {
        $this->assertSame([], $this->pages(10, 1));
        $this->assertSame(['1', '2'], $this->pages(11, 1));
        $this->assertSame(['1', '2', '3', '»'], $this->pages(100, 1));
        $this->assertSame(['1', '2', '3', '4', '5', '»'], $this->pages(100, 3));
        $this->assertSame(['«', '2', '3', '4', '5', '6', '»'], $this->pages(100, 4));
        $this->assertSame(['«', '5', '6', '7', '8', '9', '»'], $this->pages(100, 7));
        $this->assertSame(['«', '6', '7', '8', '9', '10'], $this->pages(100, 8));
        $this->assertSame(['«', '8', '9', '10'], $this->pages(100, 10));
    }

    public function testPagerLinksKeepParametersAndMarkTheCurrentPage() {
        $html = $this->page('list', ['count' => 100, 'page' => 5, 'parameters' => ['p' => 5, 'q' => 'x']])['html'];

        $this->assertSame(['5'], self::texts($html, '//li[contains(@class, "active")][contains(@class, "page-item")]'));
        $this->assertCountOf(1, $html, '//li[1]/a[@href="product?p=1&q=x"]');
        $this->assertCountOf(1, $html, '//a[@href="product?p=6&q=x"]');
        $this->assertCountOf(1, $html, '//li[last()]/a[@href="product?p=10&q=x"]');
        $this->assertSame('5', $this->one($html, '//select[@name="p"]/option[@selected]')->getAttribute('value'));
    }

    public function testPageSizeKeepsACustomSize() {
        $sizes = fn ($size) => self::texts($this->page('list', ['count' => 100, 'size' => $size])['html'], '//select[@name="s"]/option');

        $this->assertSame(['10', '20', '30', '50', '100'], $sizes(20));
        $this->assertSame(['10', '15', '20', '30', '50', '100'], $sizes(15));
    }

    public function testSublistTargetsItsTabAndUpdatesTheCount() {
        $response = $this->page('sublist', [
            'controls' => ['delete' => ['least' => 1, 'parameters' => ['sublist' => 1], 'path' => 'order/item/delete', 'ranking' => 1]],
            'path' => 'order/7/item',
        ]);

        $this->assertSame('#sublist-order-7-item', $response['target']);
        $this->assertCountOf(1, $response['html'], '//table[@id="_order-7-item"]');
        $this->assertCountOf(1, $response['html'], '//button[@data-ajax="order/item/delete?sublist=1"]');
        $this->assertCountOf(0, $response['html'], '//th/a');
        $this->assertStringContainsString('.sublist[href="#sublist-order-7-item"]', $response['postprocess']);
        $this->assertStringContainsString('(2)', $response['postprocess']);
    }

    private function searchList($path) {
        return $this->page('search-list', [
            'actions' => ['picker' => ['path' => $path, 'picker' => true, 'ranking' => 100]],
            'data' => [['id' => 7, 'name' => '甲&乙', 'password' => 'HASH', 'note' => 'NOTE', 'secret' => 'SECRET', '.title' => '甲 "A" & <B>']],
            'styles' => [self::style('name'), self::style('password', ['type' => 'password']), self::style('note', ['type' => 'textarea'])],
        ], ['form-id' => '#_123', 'next-path' => $path], ['node' => 'member']);
    }

    public function testSearchListOffersPickers() {
        $response = $this->searchList('order/new/{{ id }}');
        $picker = $this->one($response['html'], '//a[@data-picker]');

        $this->assertSame('#_123-list', $response['target']);
        $this->assertSame('7', $picker->getAttribute('data-picker'));
        $this->assertSame('member', $picker->getAttribute('data-node'));
        $this->assertSame('甲 "A" & <B>', $picker->getAttribute('data-title'));
        $this->assertSame('order/new/7', $picker->getAttribute('data-next-path'));
    }

    /** next-path 由瀏覽器送來，core 的 view/native/backend/search.php 原樣放進 action.path。 */
    public function testNextPathCannotRunArbitraryTwig() {
        foreach (["{% use 'backend/list/blocks.twig' %}{{ block('page') }}", "{{ source('backend/menu.twig') }}", "{{ constant('APP_DATA') }}", "{{ cfg('system.default-key') }}"] as $payload) {
            try {
                $this->searchList($payload);
                $this->fail("沒有擋下 {$payload}");
            } catch (Throwable $e) {
                for ($error = $e; $error && !$error instanceof SecurityError; $error = $error->getPrevious());

                $this->assertInstanceOf(SecurityError::class, $error, $e->getMessage());
            }
        }
    }

    public function testNextPathOnlySeesDisplayedColumns() {
        $path = fn ($path) => $this->one($this->searchList($path)['html'], '//a[@data-picker]')->getAttribute('data-next-path');

        $this->assertSame('a/7?b=1&copy=甲&乙', $path('a/{{id}}?b=1&copy={{ name }}'));
        $this->assertSame('a/', $path('a/{{ password }}{{ secret }}{{ note }}'));
        $this->assertSame('"><img src=x>', $path('"><img src=x>'));
    }

    public function testSublistTitleCannotRunScripts() {
        $original = i18n('backend.title');

        set_i18n('backend.title', '標題${alert(1)}`+alert(2)+`');

        try {
            $response = $this->page('sublist', ['count' => 3, 'path' => 'order/7/item']);
        } finally {
            set_i18n('backend.title', $original);
        }

        $this->assertStringNotContainsString('`標題', $response['postprocess']);
        $this->assertStringContainsString(json_encode('標題${alert(1)}`+alert(2)+`</span>(3)'), str_replace('"<span data-edit=\"backend.title\">', '"', $response['postprocess']));
    }

}
