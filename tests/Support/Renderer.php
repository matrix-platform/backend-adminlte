<?php

namespace BackendAdminlte\Tests\Support;

use Twig\Environment;
use Twig\Extension\StringLoaderExtension;
use Twig\Extra\String\StringExtension;
use Twig\Loader\FilesystemLoader;

/**
 * 以 core 的 matrix\view\Twig 相同的設定渲染樣板。
 *
 * 不直接用該類別，是因為它只能傳 controller、form、result，無法單獨渲染 component 與 list 的片段。
 */
class Renderer {

    public static function render($template, $context = []) {
        static $twig;

        // form/inputs.twig 只有編號 1 的帳號會看到欄位名稱
        defined('USER_ID') || define('USER_ID', 1);

        if (!$twig) {
            $paths = [];

            foreach (RESOURCE_FOLDERS as $folder) {
                if (is_dir("{$folder}view/twig/")) {
                    $paths[] = "{$folder}view/twig/";
                }
            }

            $twig = new Environment(new FilesystemLoader($paths), ['strict_variables' => false]);
            $twig->addExtension(new StringExtension());
            $twig->addExtension(new StringLoaderExtension());
            twig_sandbox($twig, false);

            $twig->registerUndefinedFilterCallback(fn ($name) => load_resource("include/twig/filter/{$name}.php") ?: false);
            $twig->registerUndefinedFunctionCallback(fn ($name) => load_resource("include/twig/function/{$name}.php") ?: false);
        }

        return $twig->render($template, $context);
    }

    public static function controller($values = []) {
        return new class($values) {

            public $args;
            public $conditions;
            public $menu;
            public $node;
            public $path;
            public $response;
            public $user;

            public function __construct($values) {
                $this->args = $values['args'] ?? [];
                $this->conditions = $values['conditions'] ?? [];
                $this->menu = $values['menu'] ?? ['i18n' => 'backend.title'];
                $this->node = $values['node'] ?? 'product';
                $this->path = $values['path'] ?? '/backend/product';
                $this->user = $values['user'] ?? ['username' => 'tester'];

                $this->response = new class() {

                    public function headers($headers) {
                    }

                    public function xml($xml) {
                    }

                };
            }

            public function args() {
                return $this->args;
            }

            public function permitted($node) {
                return ['i18n' => 'backend.search', 'node' => $node];
            }

        };
    }

    /** load_file_data() 先讀這個檔，有檔就不會查資料庫。 */
    public static function storeFile($path, $info) {
        create_folder(dirname(APP_DATA . "files/{$path}"));
        file_put_contents(APP_DATA . "files/{$path}", json_encode($info));
    }

}
