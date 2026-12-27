<?php

namespace BackendAdminlte\Tests;

use BackendAdminlte\Tests\Support\Renderer;
use BackendAdminlte\Tests\Support\TemplateTestCase;

require_once __DIR__ . '/support/TemplateTestCase.php';

class FormTemplateTest extends TemplateTestCase {

    private static function style($name, $column = [], $style = []) {
        return array_replace(['column' => $column + ['i18n' => 'backend.username'], 'name' => $name, 'type' => 'text'], $style);
    }

    private function page($template, $result, $form = [], $controller = []) {
        return $this->response(self::render("backend/{$template}.twig", [
            'controller' => Renderer::controller($controller),
            'form' => $form,
            'result' => array_replace(['breadcrumbs' => [], 'data' => ['id' => 7, 'name' => '甲'], 'styles' => [self::style('name')]], $result),
        ]));
    }

    private static function wrapperId($html) {
        return self::xpath($html)->query('//*[contains(@class, "form-wrapper") or contains(@class, "modal-body")]')->item(0)->getAttribute('id');
    }

    public function testFormShowsValuesAndRequiredMarks() {
        $response = $this->page('form', ['styles' => [self::style('name', [], ['required' => true]), self::style('note')]], ['r' => 'cD0y']);
        $html = $response['html'];

        $this->assertSame('.content-wrapper', $response['target']);
        $this->assertSame('甲', $this->one($html, '//input[@name="name"]')->getAttribute('value'));
        $this->assertCountOf(1, $html, '//span[text()="*"]');
        $this->assertCountOf(1, $html, '//span[@class="invalid-feedback"][@data-name="name"]');
        $this->assertSame(['name', 'note'], self::texts($html, '//span[@class="hint"]'));
        $this->assertSame('cD0y', $this->one($html, '//input[@name="r"]')->getAttribute('value'));
        $this->assertStringContainsString('initForm($("#' . self::wrapperId($html) . '"));', $response['postprocess']);
    }

    public function testTabsAppearInOrderAndSkipTheEmptyDefault() {
        $tab = self::style('note', ['tab' => 'other']);
        $html = $this->page('form', ['styles' => [self::style('name'), $tab]])['html'];

        $this->assertSame([i18n('backend.tab-default'), i18n('backend.tab-other')], self::texts($html, '//ul[contains(@class, "nav-tabs")]//a'));
        $this->assertCountOf(1, $html, '//div[@id="tab-other"]//input[@name="note"]');
        $this->assertCountOf(0, $html, '//div[@id="tab-default"]//input[@name="note"]');
        $this->assertCountOf(1, $html, '//div[contains(@class, "tab-pane")][contains(@class, "active")]');

        $this->assertSame([i18n('backend.tab-other')], self::texts($this->page('form', ['styles' => [$tab]])['html'], '//ul[contains(@class, "nav-tabs")]//a'));
    }

    public function testGroupedColumnsShareOneRow() {
        $html = $this->page('form', ['styles' => [
            self::style('first', ['group' => 'g', 'weight' => 4]),
            self::style('alone'),
            self::style('second', ['group' => 'g']),
        ]])['html'];

        $this->assertCountOf(1, $html, '//input[@name="first"]');
        $this->assertCountOf(1, $html, '//input[@name="second"]');
        $this->assertCountOf(1, $html, '//div[contains(@class, "row")][.//input[@name="first"]][.//input[@name="second"]][not(.//input[@name="alone"])]');
        $this->assertCountOf(1, $html, '//div[contains(@class, "col-md-4")]//input[@name="first"]');
    }

    public function testMultilingualColumnUsesTheLocalNameAndFallsBackToTheBaseValue() {
        $style = self::style('name', ['multilingual' => true]);
        $local = 'name__' . LANGUAGES[0];

        $this->assertSame('甲', $this->one($this->page('form', ['styles' => [$style]])['html'], "//input[@name='{$local}']")->getAttribute('value'));

        $html = $this->page('form', ['data' => [$local => '乙', 'name' => '甲'], 'styles' => [$style]])['html'];

        $this->assertSame('乙', $this->one($html, "//input[@name='{$local}']")->getAttribute('value'));
        $this->assertCountOf(0, $html, '//input[@name="name"]');
    }

    public function testHiddenColumnHasNoLabel() {
        $html = $this->page('form', ['data' => ['__version__' => 3], 'styles' => [['name' => '__version__', 'type' => 'hidden']]])['html'];

        $this->assertSame('3', $this->one($html, '//input[@name="__version__"]')->getAttribute('value'));
        $this->assertCountOf(0, $html, '//label');
    }

    public function testRemarkMayUseRowDataButEscapesIt() {
        set_i18n('backend.test-remark', '編號 {{ id }} {{ name }}');

        $html = $this->page('form', [
            'data' => ['id' => 7, 'name' => self::HOSTILE],
            'styles' => [self::style('name', ['remark' => 'backend.test-remark'])],
        ])['html'];

        $this->assertSame(['編號 7 ' . self::HOSTILE], self::texts($html, '//span[@data-edit="backend.test-remark"]'));
        $this->assertCountOf(0, $html, '//img');
    }

    public function testButtonsAndLinks() {
        $html = $this->page('form', [
            'buttons' => ['update' => ['path' => 'product/update/{{ id }}', 'ranking' => 200], 'cancel' => ['ranking' => 100], 'removed' => null],
            'links' => ['history' => ['path' => 'product/history/{{ id }}', 'ranking' => 1]],
        ], ['r' => 'cD0y'])['html'];
        $form = '#' . self::wrapperId($html);

        $this->assertSame('cD0y', $this->one($html, '//button[@data-backward]')->getAttribute('data-backward'));
        $this->assertSame($form, $this->one($html, '//button[@data-ajax="product/update/7"]')->getAttribute('data-form'));
        $this->assertSame($form, $this->one($html, '//button[@data-ajax="product/history/7"]')->getAttribute('data-form'));
        $this->assertLessThan(strpos($html, 'product/update/7'), strpos($html, 'data-backward'));
    }

    public function testSublistTabs() {
        $html = $this->page('form', [
            'data' => ['id' => 7, 'order/item:count' => 0],
            'sublist' => [
                'order/item' => ['i18n' => 'backend.username', 'path' => 'order/7/item?sublist=1', 'tab' => 'order-7-item'],
                'order/log' => ['i18n' => 'backend.password', 'path' => 'order/7/log?sublist=1', 'tab' => 'order-7-log'],
            ],
        ])['html'];

        $this->assertSame([i18n('backend.username') . '(0)', i18n('backend.password')], self::texts($html, '//a[contains(@class, "sublist")]'));
        $this->assertCountOf(1, $html, '//a[@data-path="order/7/item?sublist=1"][@href="#sublist-order-7-item"]');
        $this->assertCountOf(1, $html, '//div[@id="sublist-order-7-item"]');
    }

    public function testBreadcrumbs() {
        $html = $this->page('form', ['breadcrumbs' => [
            ['i18n' => 'backend.username'],
            ['i18n' => 'backend.password', 'path' => 'order'],
            ['path' => 'order/7', 'subtitle' => self::HOSTILE],
        ], 'subtitle' => self::HOSTILE])['html'];

        $this->assertSame([i18n('backend.username'), i18n('backend.password'), self::HOSTILE], self::texts($html, '//li[contains(@class, "breadcrumb-item")]'));
        $this->assertCountOf(1, $html, '//li//a[@data-ajax][@href="order"]');
        $this->assertCountOf(0, $html, '//li[@data-menu="order/7"]//a');
        $this->assertCountOf(1, $html, '//li[@data-menu="order/7"][contains(@class, "active")]');
        $this->assertCountOf(0, $html, '//img');
    }

    public function testModalForm() {
        $response = $this->page('form/modal', ['buttons' => ['cancel' => ['ranking' => 1], 'update' => ['path' => 'product/update/{{ id }}', 'ranking' => 2]]], ['refresh' => 1]);
        $html = $response['html'];

        $this->assertStringContainsString(substr($response['target'], 1), $response['preprocess']);
        $this->assertStringContainsString("$(\"{$response['target']} > .modal\")", $response['postprocess']);
        $this->assertSame('modal', $this->one($html, '//input[@name="form-type"]')->getAttribute('value'));
        $this->assertSame('1', $this->one($html, '//input[@name="refresh-after-save"]')->getAttribute('value'));
        $this->assertCountOf(1, $html, '//div[contains(@class, "modal-footer")]//button[@data-dismiss="modal"]');
        $this->assertSame('#' . self::wrapperId($html), $this->one($html, '//button[@data-ajax="product/update/7"]')->getAttribute('data-form'));
    }

}
