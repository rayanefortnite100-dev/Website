"use strict";

window.RaykoVideo = (() => {
    let player = null;

    function initialize() {
        if (typeof window.videojs !== "function") {
            throw new Error("Video.js n'est pas chargé.");
        }

        if (!player) {
            player = window.videojs("raykoPlayer", {
                controls: true,
                responsive: true,
                fluid: true,
                preload: "metadata",
                autoplay: false,
                playbackRates: [
                    0.5, 0.75, 1, 1.25, 1.5, 1.75, 2
                ]
            });
        }

        return player;
    }

    function detectFormat(url) {
        const clean = String(url).split("?")[0].toLowerCase();

        if (clean.endsWith(".m3u8")) {
            return "application/x-mpegURL";
        }

        if (clean.endsWith(".mp4")) {
            return "video/mp4";
        }

        if (clean.endsWith(".webm")) {
            return "video/webm";
        }

        return "";
    }

    function load(url, label = "") {
        const instance = initialize();

        let parsed;

        try {
            parsed = new URL(url);
        } catch {
            throw new Error("URL vidéo invalide.");
        }

        if (!["https:", "http:"].includes(parsed.protocol)) {
            throw new Error("Protocole vidéo non autorisé.");
        }

        const type = detectFormat(url);

        instance.pause();
        instance.src({
            src: parsed.href,
            ...(type ? { type } : {})
        });
        instance.load();

        const message = document.getElementById("playerMessage");

        if (message) {
            message.textContent = label || "Source chargée.";
        }
    }

    async function play() {
        const instance = initialize();

        try {
            await instance.play();
        } catch (error) {
            throw new Error(
                "La lecture n'a pas pu démarrer. Vérifie la source vidéo."
            );
        }
    }

    function stop() {
        if (!player) return;

        player.pause();
        player.reset();
    }

    function dispose() {
        if (!player) return;

        player.dispose();
        player = null;
    }

    return {
        initialize,
        load,
        play,
        stop,
        dispose
    };
})();