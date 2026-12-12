/*global $,crypto*/
/*jslint browser,long*/

(function () {

    $(document).ajaxSend(function (ignore, request) {
        let token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (value) => value.toString(16).padStart(2, "0")).join("");

        if (location.protocol === "https:") {
            document.cookie = `matrix-token=${token}; path=/; samesite=strict; secure`;
        } else {
            document.cookie = `matrix-token=${token}; path=/`;
        }

        request.setRequestHeader("matrix-token", token);
    });

}());
