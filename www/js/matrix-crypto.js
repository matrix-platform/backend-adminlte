/*global atob,btoa,console,crypto*/
/*jslint browser,long*/

(function () {

    let aes = null;
    let rsa = null;

    const toBase64 = (bytes) => {
        let text = "";

        for (let i = 0; i < bytes.length; i += 0x8000) {
            text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }

        return btoa(text);
    };

    const toUint8Array = (text) => new Uint8Array(atob(text).split("").map((value) => value.charCodeAt(0)));

    const generate = async function () {
        const key = await crypto.subtle.generateKey({length: 256, name: "AES-GCM"}, true, ["encrypt", "decrypt"]);

        localStorage.setItem("MATRIX_AES", JSON.stringify({
            key: toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", key)))
        }));

        return key;
    };

    const init = async function () {
        if (aes) {
            return;
        }

        try {
            const source = JSON.parse(localStorage.getItem("MATRIX_AES"));

            aes = await crypto.subtle.importKey("raw", toUint8Array(source.key).buffer, {name: "AES-GCM"}, true, ["encrypt", "decrypt"]);
        } catch (ignore) {
            aes = await generate();
        }
    };

    window.aesDecrypt = async function (data) {
        await init();

        const bytes = toUint8Array(data);

        return new TextDecoder().decode(await crypto.subtle.decrypt({iv: bytes.slice(0, 12), name: "AES-GCM"}, aes, bytes.slice(12)));
    };

    window.aesEncrypt = async function (data) {
        await init();

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = new Uint8Array(await crypto.subtle.encrypt({iv, name: "AES-GCM"}, aes, new TextEncoder().encode(data)));
        const bytes = new Uint8Array(iv.length + encrypted.length);

        bytes.set(iv);
        bytes.set(encrypted, iv.length);

        return toBase64(bytes);
    };

    window.aesRenew = async function () {
        aes = await generate();
    };

    window.rsaEncrypt = async function (data) {
        if (!rsa) {
            const pem = await fetch("files/rsa-public-key").then((response) => response.text());

            rsa = await crypto.subtle.importKey("spki", toUint8Array(pem.substring(26, pem.length - 25)), {hash: "SHA-1", name: "RSA-OAEP"}, false, ["encrypt"]);
        }

        return toBase64(new Uint8Array(await crypto.subtle.encrypt({name: "RSA-OAEP"}, rsa, new TextEncoder().encode(data))));
    };

}());
