<?php

namespace BackendAdminlte\Tests\Unit;

use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use Throwable;
use Twig\Environment;
use Twig\Error\RuntimeError;
use Twig\Error\SyntaxError;
use Twig\Extension\StringLoaderExtension;
use Twig\Extra\String\StringExtension;
use Twig\Loader\FilesystemLoader;
use Twig\Node\Expression\BlockReferenceExpression;
use Twig\Node\Expression\ConstantExpression;
use Twig\Node\Expression\FunctionExpression;
use Twig\Node\ImportNode;
use Twig\Node\IncludeNode;
use Twig\Node\ModuleNode;
use Twig\Node\Node;
use Twig\Sandbox\SecurityError;
use Twig\Source;

class TwigTemplateTest extends TestCase {

    private static function environment($sandboxed = false) {
        $paths = [];

        foreach (RESOURCE_FOLDERS as $folder) {
            if (is_dir("{$folder}view/twig/")) {
                $paths[] = "{$folder}view/twig/";
            }
        }

        $twig = new Environment(new FilesystemLoader($paths), ['strict_variables' => false]);

        $twig->addExtension(new StringExtension());
        $twig->addExtension(new StringLoaderExtension());
        twig_sandbox($twig, $sandboxed);

        $twig->registerUndefinedFilterCallback(fn ($name) => load_resource("include/twig/filter/{$name}.php") ?: false);
        $twig->registerUndefinedFunctionCallback(fn ($name) => load_resource("include/twig/function/{$name}.php") ?: false);

        return $twig;
    }

    private static function references(Node $node, &$names = []) {
        $expressions = [];

        if ($node instanceof ModuleNode && $node->hasNode('parent')) {
            $expressions[] = $node->getNode('parent');
        }

        if ($node instanceof IncludeNode) {
            $expressions[] = $node->getNode('expr');
        }

        if ($node instanceof ModuleNode) {
            foreach ($node->getNode('traits') as $trait) {
                $expressions[] = $trait->getNode('template');
            }
        }

        if ($node instanceof ImportNode) {
            $expressions[] = $node->getNode('expr');
        }

        if ($node instanceof FunctionExpression && in_array($node->getAttribute('name'), ['include', 'source'], true)) {
            foreach ($node->getNode('arguments') as $argument) {
                $expressions[] = $argument;
                break;
            }
        }

        if ($node instanceof BlockReferenceExpression && $node->hasNode('template')) {
            $expressions[] = $node->getNode('template');
        }

        foreach ($expressions as $expression) {
            if ($expression instanceof ConstantExpression && is_string($expression->getAttribute('value'))) {
                $names[] = $expression->getAttribute('value');
            }
        }

        foreach ($node as $child) {
            self::references($child, $names);
        }

        return array_values(array_unique($names));
    }

    private function templates() {
        $root = ADMINLTE_HOME . 'view/twig/';
        $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, RecursiveDirectoryIterator::SKIP_DOTS));
        $names = [];

        foreach ($files as $file) {
            if ($file->getExtension() === 'twig') {
                $name = substr($file->getPathname(), strlen($root));
                $names[$name] = [$name];
            }
        }

        ksort($names);

        return $names;
    }

    public function testTemplatesAreFound() {
        $this->assertGreaterThanOrEqual(80, count($this->templates()));
    }

    public function testEveryTemplateCompilesAndReferencesExistingTemplates() {
        $failures = [];

        foreach ($this->templates() as list($name)) {
            $twig = self::environment();

            try {
                $source = $twig->getLoader()->getSourceContext($name);

                if ($source->getPath() !== ADMINLTE_HOME . "view/twig/{$name}") {
                    $failures[$name] = "resolved to {$source->getPath()}";
                    continue;
                }

                $module = $twig->parse($twig->tokenize($source));

                if (strpos($twig->compile($module), 'class __TwigTemplate_') === false) {
                    $failures[$name] = 'compiled source has no template class';
                    continue;
                }

                foreach (self::references($module) as $reference) {
                    if (!$twig->getLoader()->exists($reference)) {
                        $failures[$name] = "references missing template {$reference}";
                    }
                }

                $twig->load($name);
            } catch (Throwable $e) {
                $failures[$name] = get_class($e) . ': ' . $e->getMessage();
            }
        }

        $this->assertSame([], $failures);
    }

    public function testDynamicComponentIncludesResolveForEveryReadonlyComponent() {
        $twig = self::environment();

        foreach (glob(ADMINLTE_HOME . 'view/twig/backend/component/readonly/*.twig') as $file) {
            $type = basename($file, '.twig');

            $this->assertTrue($twig->getLoader()->exists("backend/component/{$type}.twig"), "readonly/{$type}.twig has no editable counterpart");
        }
    }

    public function testSandboxCatchesDisallowedSyntaxInSandboxedEnvironment() {
        $twig = self::environment(true);

        $this->expectException(SecurityError::class);

        $twig->createTemplate("{{ constant('APP_DATA') }}")->render([]);
    }

    public function testBrokenSyntaxIsReported() {
        $twig = self::environment();

        $this->expectException(SyntaxError::class);

        $twig->parse($twig->tokenize(new Source('{% if %}', 'broken.twig')));
    }

    public function testUnknownFilterIsReported() {
        $twig = self::environment();

        $this->expectException(SyntaxError::class);

        $twig->parse($twig->tokenize(new Source('{{ x|no_such_filter_here }}', 'unknown.twig')));
    }


    private static function withI18n($token, $value, $callback) {
        list($name, $key) = explode('.', $token, 2);
        $original = load_bundle('i18n/' . LANGUAGE . "/{$name}")[$key] ?? null;

        set_i18n($token, $value);

        try {
            return $callback();
        } finally {
            set_i18n($token, $original);
        }
    }

    private static function controller() {
        return new class() {

            public $user = ['username' => 'tester'];

            public function args() {
                return [];
            }

        };
    }

    private static function renderSlot($slot) {
        $twig = self::environment();

        switch ($slot) {
        case 'backend.login-logo':
            return $twig->render('backend/login-form.twig', ['result' => ['path' => '/']]);
        case 'backend.logo':
            return $twig->render('backend/index.twig', ['result' => ['nodes' => []], 'controller' => self::controller(), 'form' => []]);
        case 'backend.list-rows':
            return $twig->render('backend/list/pager.twig', ['count' => 45, 'size' => 10, 'page' => 2, 'path' => 'list', 'parameters' => ['q' => 'x']]);
        }
    }

    public function testLoginFormRendersDefaultLogo() {
        $html = self::renderSlot('backend.login-logo');

        $this->assertStringContainsString('<div class="login-logo">', $html);
        $this->assertStringContainsString(i18n('backend.login-logo'), $html);
        $this->assertStringContainsString('aesRenew()', $html);
        $this->assertStringContainsString('js/matrix-token.js', $html);
    }

    public function testIndexFallsBackToTitleWithoutLogo() {
        $html = self::withI18n('backend.logo', null, fn () => self::renderSlot('backend.logo'));

        $this->assertMatchesRegularExpression('/brand-link[^>]*>\s*<span data-edit="backend.title">/', $html);
    }

    public function testPagerRendersBundledListRowsInEveryLanguage() {
        foreach (['tw', 'en', 'cn'] as $language) {
            $text = (require RESOURCE_FOLDERS['core'] . "i18n/{$language}/backend.php")['list-rows'];
            $html = self::withI18n('backend.list-rows', $text, fn () => self::renderSlot('backend.list-rows'));

            $this->assertStringContainsString('<span data-edit="backend.list-rows">', $html, $language);
            $this->assertStringContainsString('45', $html, $language);
            $this->assertStringContainsString('<select name="p">', $html, $language);
            $this->assertStringContainsString('<select data-reaction="user/change-page-size" name="s">', $html, $language);
            $this->assertStringContainsString('href="list?q=x&amp;p=3"', $html, $language);
        }
    }

    private const SLOTS = ['backend.login-logo', 'backend.logo', 'backend.list-rows'];

    private const PAYLOADS = [
        'constant()' => "{{ constant('APP_DATA') }}",
        'cfg()' => "{{ cfg('system.default-key') }}",
        'filter system' => "{{ ['id']|filter('system') }}",
        'map system' => "{{ ['id']|map('system') }}",
        'reduce' => "{{ ['id']|reduce('system') }}",
        'sort' => "{{ ['id']|sort('system') }}",
        'include tag' => "{% include 'backend/menu.twig' %}",
        'include()' => "{{ include('backend/menu.twig') }}",
        'source()' => "{{ source('backend/menu.twig') }}",
        'macro' => '{% macro x() %}{% endmacro %}',
        'object method' => '{{ _self.getTemplateName() }}',
        'query()' => "{{ query('select 1') }}",
    ];

    public function testEditableI18nAllowsWhitelistedSyntax() {
        $template = '<img alt="logo" src="logo.png"> {% if 1 %}{{ "ok"|upper }}{% endif %} {{ label("backend.title") }}';

        foreach (self::SLOTS as $slot) {
            $html = self::withI18n($slot, $template, fn () => self::renderSlot($slot));

            $this->assertStringContainsString('<img alt="logo" src="logo.png"> OK <span data-edit="backend.title">', $html, $slot);
        }
    }

    public function testEditableI18nIsSandboxed() {
        $results = [];

        foreach (self::SLOTS as $slot) {
            foreach (self::PAYLOADS as $label => $payload) {
                try {
                    self::withI18n($slot, $payload, fn () => self::renderSlot($slot));
                    $result = 'rendered';
                } catch (Throwable $e) {
                    for ($error = $e; $error && !$error instanceof SecurityError; $error = $error->getPrevious());

                    if (!$error && $e instanceof RuntimeError && preg_match('/^Macro "[^"]+" is not defined/', $e->getRawMessage())) {
                        $error = $e;
                    }

                    $result = $error ? 'blocked' : get_class($e) . ': ' . $e->getMessage();
                }

                $results["{$slot}: {$label}"] = $result;
            }
        }

        $this->assertCount(count(self::SLOTS) * count(self::PAYLOADS), $results);
        $this->assertSame(array_fill_keys(array_keys($results), 'blocked'), $results);
    }
}
