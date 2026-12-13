<?php

namespace BackendAdminlte\Tests\Support;

use matrix\web\RequestHandler;

class RequestHandlerStub {

    use RequestHandler;

    public $session = [];

    public function decryptForm($form) {
        return $this->decrypt($form);
    }

    protected function get($name) {
        return $this->session[$name] ?? null;
    }

    protected function set($name, $value) {
        $this->session[$name] = $value;
    }

}
