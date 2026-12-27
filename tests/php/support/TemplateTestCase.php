<?php

namespace BackendAdminlte\Tests\Support;

use DOMDocument;
use DOMXPath;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/Renderer.php';

abstract class TemplateTestCase extends TestCase {

    /** 每個輸出 HTML 的地方都不該讓這段文字變成元素。 */
    protected const HOSTILE = '<img src=x onerror=alert(1)>"\'&';

    protected static function render($template, $context = []) {
        return Renderer::render($template, $context);
    }

    protected static function xpath($html) {
        $document = new DOMDocument();
        $previous = libxml_use_internal_errors(true);

        $document->loadHTML('<?xml encoding="UTF-8"><html><body>' . $html . '</body></html>');
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        return new DOMXPath($document);
    }

    /** 取符合的唯一一個元素；數量不是 1 就失敗。 */
    protected function one($html, $query) {
        $nodes = self::xpath($html)->query($query);

        $this->assertSame(1, $nodes->length, "{$query}\n{$html}");

        return $nodes->item(0);
    }

    protected function assertCountOf($expected, $html, $query) {
        $this->assertSame($expected, self::xpath($html)->query($query)->length, "{$query}\n{$html}");
    }

    protected static function texts($html, $query) {
        $values = [];

        foreach (self::xpath($html)->query($query) as $node) {
            $values[] = trim(preg_replace('/\s+/', ' ', $node->textContent));
        }

        return $values;
    }

    /** 解析 response.twig 的輸出，回傳各區段的文字。 */
    protected function response($xml) {
        $document = new DOMDocument();

        $this->assertTrue(@$document->loadXML(trim($xml)), "不是合法的 XML：\n{$xml}");

        $sections = [];

        foreach ($document->documentElement->childNodes as $node) {
            if ($node->nodeType === XML_ELEMENT_NODE) {
                $sections[$node->nodeName] = trim($node->textContent);
            }
        }

        $this->assertSame(['target', 'preprocess', 'html', 'postprocess'], array_keys($sections));

        return $sections;
    }

}
