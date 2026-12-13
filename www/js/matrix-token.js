/*global $,crypto*/
/*jslint browser,long*/

(function () {

    const read = function () {
        const match = document.cookie.match(/(?:^|;\s*)matrix-token=([0-9a-f]{48})(?:;|$)/);

        return match ? match[1] : null;
    };

    const token = function () {
        let value = read();

        if (!value) {
            value = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("");

            if (location.protocol === "https:") {
                document.cookie = `matrix-token=${value}; path=/; samesite=strict; secure`;
            } else {
                document.cookie = `matrix-token=${value}; path=/`;
            }
        }

        return value;
    };

    token();

    $(document).ajaxSend(function (ignore, request) {
        request.setRequestHeader("matrix-token", token());
    });

}());
