"use strict";
/* Rayko Player : lecteur de style YouTube autour d'un <video> natif */
window.RaykoUI = (() => {
    const I = {
        play: "<svg viewBox='0 0 24 24'><path d='M8 5v14l11-7z'/></svg>",
        pause: "<svg viewBox='0 0 24 24'><path d='M6 5h4v14H6zM14 5h4v14h-4z'/></svg>",
        replay: "<svg viewBox='0 0 24 24'><path d='M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z'/></svg>",
        back: "<svg viewBox='0 0 24 24'><path d='M11.99 5V1l-5 5 5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6h-2c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z'/><text x='12' y='16' font-size='7' text-anchor='middle' font-weight='700'>10</text></svg>",
        fwd: "<svg viewBox='0 0 24 24'><path d='M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z'/><text x='12' y='16' font-size='7' text-anchor='middle' font-weight='700'>10</text></svg>",
        vol: "<svg viewBox='0 0 24 24'><path d='M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1c2.9.9 5 3.5 5 6.7s-2.1 5.8-5 6.7v2.1c4-.9 7-4.5 7-8.8s-3-7.9-7-8.8z'/></svg>",
        mute: "<svg viewBox='0 0 24 24'><path d='M16.5 12A4.5 4.5 0 0 0 14 8v2.2l2.4 2.4c.1-.2.1-.4.1-.6zM19 12c0 .9-.2 1.8-.5 2.600l1.500 1.500A8.800 8.800 0 0 0 21 12c0-4.300-3-7.900-7-8.800v2.100c2.900.9 5 3.500 5 6.700zM4.300 3L3 4.300 7.700 9H3v6h4l5 5v-6.700l4.300 4.300c-.7.5-1.400.9-2.300 1.200v2.100c1.400-.3 2.600-1 3.700-1.800l2 2 1.300-1.300L4.300 3zM12 4L9.900 6.100 12 8.200V4z'/></svg>",
        fs: "<svg viewBox='0 0 24 24'><path d='M7 14H5v5h5v-2H7v-3zM5 10h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z'/></svg>",
        fsx: "<svg viewBox='0 0 24 24'><path d='M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z'/></svg>",
        pip: "<svg viewBox='0 0 24 24'><path d='M19 7h-8v6h8V7zm2-4H3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16H3V5h18v14z'/></svg>",
        next: "<svg viewBox='0 0 24 24'><path d='M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z'/></svg>",
        gear: "<svg viewBox='0 0 24 24'><path d='M19.4 13a7.800 7.800 0 0 0 0-2l2.100-1.600-2-3.500-2.500 1a7.300 7.300 0 0 0-1.700-1L15 3h-4l-.4 2.900c-.6.3-1.200.6-1.700 1l-2.500-1-2 3.500L6.600 11a7.800 7.800 0 0 0 0 2l-2.100 1.600 2 3.500 2.500-1c.5.4 1.100.7 1.700 1L11 21h4l.4-2.900c.6-.3 1.200-.6 1.700-1l2.500 1 2-3.500L19.400 13zM13 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6z'/></svg>"
    };
    const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

    function fmt(s) {
        if (!isFinite(s) || s < 0) s = 0;
        s = Math.floor(s);
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        const p = n => String(n).padStart(2, "0");
        return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
    }
    function el(tag, cls, html) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html != null) e.innerHTML = html;
        return e;
    }
    function btn(cls, icon, label) {
        const b = el("button", "ry-btn " + cls, icon);
        b.type = "button";
        b.setAttribute("aria-label", label);
        b.title = label;
        return b;
    }

    function attach(video) {
        if (video._ryRoot) return video._ryRoot;
        video.removeAttribute("controls");
        video.controls = false;
        video.setAttribute("playsinline", "");
        video.disableRemotePlayback = true;

        const root = el("div", "ry-player ry-paused");
        root.tabIndex = 0;
        video._ryRoot = root;
        video.parentNode.insertBefore(root, video);
        root.appendChild(video);
        video.classList.add("ry-video");

        const title = el("div", "ry-title");
        const spinner = el("div", "ry-spinner");
        const bigPlay = el("button", "ry-bigplay", I.play);
        bigPlay.type = "button";
        bigPlay.setAttribute("aria-label", "Lecture");
        const toast = el("div", "ry-toast");

        const controls = el("div", "ry-controls");
        const progress = el("div", "ry-progress");
        const buf = el("div", "ry-buf");
        const fill = el("div", "ry-fill");
        const knob = el("div", "ry-knob");
        const tip = el("div", "ry-tip", "0:00");
        progress.append(buf, fill, knob, tip);

        const row = el("div", "ry-row");
        const bPlay = btn("ry-play", I.play, "Lecture (espace)");
        const bBack = btn("ry-skip", I.back, "Reculer de 10 s");
        const bFwd = btn("ry-skip", I.fwd, "Avancer de 10 s");
        const bMute = btn("ry-mute", I.vol, "Son (m)");
        const vol = el("input", "ry-vol");
        vol.type = "range"; vol.min = 0; vol.max = 1; vol.step = 0.02; vol.value = 1;
        vol.setAttribute("aria-label", "Volume");
        const time = el("div", "ry-time", "0:00 / 0:00");
        const spacer = el("div", "ry-spacer");
        const bNext = el("button", "ry-nextbtn", I.next + "<span></span>");
        bNext.type = "button";
        bNext.style.display = "none";
        const bSet = btn("ry-set", I.gear, "Paramètres");
        const menu = el("div", "ry-menu");
        const setWrap = el("div", "ry-speedwrap");
        setWrap.append(menu, bSet);
        const subBox = el("div", "ry-subs");
        const bPip = btn("ry-pip", I.pip, "Picture-in-picture");
        const bFs = btn("ry-fs", I.fs, "Plein écran (f)");
        if (!document.pictureInPictureEnabled) bPip.style.display = "none";
        const speedWrap = el("div", "ry-speedwrap");
        
        row.append(bPlay, bBack, bFwd, bMute, vol, time, spacer, bNext, setWrap, bPip, bFs);
        controls.append(progress, row);
        root.append(title, spinner, bigPlay, toast, subBox, controls);

        let hideT = null, dragging = false, toastT = null;
        const dur = () => (isFinite(video.duration) ? video.duration : 0);

        function showUI() {
            root.classList.add("ry-ui");
            clearTimeout(hideT);
            if (!video.paused && !dragging) {
                hideT = setTimeout(() => { root.classList.remove("ry-ui"); menu.classList.remove("open"); }, 2800);
            }
        }
        function flash(text) {
            toast.textContent = text;
            toast.classList.add("show");
            clearTimeout(toastT);
            toastT = setTimeout(() => toast.classList.remove("show"), 700);
        }
        function toggle() {
            if (video.paused || video.ended) video.play().catch(() => {});
            else video.pause();
        }
        function seekBy(d) {
            video.currentTime = Math.max(0, Math.min(dur() || Infinity, video.currentTime + d));
            flash((d > 0 ? "+" : "") + d + " s");
        }
        let pseudoFs = false;
        function fsActive() { return pseudoFs || document.fullscreenElement === root || document.webkitFullscreenElement === root; }
        function setFsUI() {
            const a = fsActive();
            root.classList.toggle("ry-fullscreen", a);
            document.documentElement.classList.toggle("ry-noscroll", pseudoFs);
            bFs.innerHTML = a ? I.fsx : I.fs;
            styleSubs();
        }
        function lockLandscape() { try { screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape").catch(() => {}); } catch (_) {} }
        function unlockOrientation() { try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (_) {} }
        function enterFs() {
            const req = root.requestFullscreen || root.webkitRequestFullscreen;
            if (req) {
                let p; try { p = req.call(root); } catch (_) { p = Promise.reject(); }
                if (p && p.then) p.then(lockLandscape).catch(() => { pseudoFs = true; setFsUI(); });
                else lockLandscape();
            } else if (video.webkitEnterFullscreen) {
                video.webkitEnterFullscreen();      // iPhone : lecteur natif plein écran
            } else { pseudoFs = true; setFsUI(); }
        }
        function exitFs() {
            if (pseudoFs) { pseudoFs = false; setFsUI(); return; }
            (document.exitFullscreen || document.webkitExitFullscreen).call(document);
            unlockOrientation();
        }
        function toggleFs() { if (fsActive()) exitFs(); else enterFs(); }
        function updateVol() {
            const m = video.muted || video.volume === 0;
            bMute.innerHTML = m ? I.mute : I.vol;
            vol.value = m ? 0 : video.volume;
            vol.style.setProperty("--v", (m ? 0 : video.volume) * 100 + "%");
        }
        function updateTime() {
            const d = dur();
            const pct = d ? (video.currentTime / d) * 100 : 0;
            fill.style.width = pct + "%";
            knob.style.left = pct + "%";
            time.textContent = fmt(video.currentTime) + " / " + fmt(d);
            if (video.buffered.length) {
                let end = 0;
                for (let i = 0; i < video.buffered.length; i++) {
                    if (video.buffered.start(i) <= video.currentTime + 0.5) end = Math.max(end, video.buffered.end(i));
                }
                buf.style.width = d ? (end / d) * 100 + "%" : "0%";
            }
        }
        function updatePlay() {
            const ended = video.ended;
            const paused = video.paused;
            root.classList.toggle("ry-paused", paused);
            const ic = ended ? I.replay : paused ? I.play : I.pause;
            bPlay.innerHTML = ic;
            bigPlay.innerHTML = ended ? I.replay : I.play;
            showUI();
        }

        video.addEventListener("play", updatePlay);
        video.addEventListener("pause", updatePlay);
        video.addEventListener("ended", updatePlay);
        video.addEventListener("timeupdate", updateTime);
        video.addEventListener("progress", updateTime);
        video.addEventListener("loadedmetadata", updateTime);
        video.addEventListener("durationchange", updateTime);
        video.addEventListener("volumechange", updateVol);
        video.addEventListener("waiting", () => root.classList.add("ry-loading"));
        video.addEventListener("seeking", () => root.classList.add("ry-loading"));
        ["playing", "canplay", "seeked", "loadeddata"].forEach(e =>
            video.addEventListener(e, () => root.classList.remove("ry-loading")));
        video.addEventListener("loadstart", () => root.classList.add("ry-loading"));
        video.addEventListener("error", () => root.classList.remove("ry-loading"));
        video.addEventListener("emptied", updateTime);

        // clic : lecture/pause ; double clic : plein écran
        let clickT = null;
        video.addEventListener("click", ev => {
            if (clickT) {
                clearTimeout(clickT); clickT = null;
                const r = video.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width;
                const coarse = window.matchMedia && matchMedia("(pointer: coarse)").matches;
                if (coarse && x < 0.33) seekBy(-10);
                else if (coarse && x > 0.67) seekBy(10);
                else toggleFs();
                return;
            }
            clickT = setTimeout(() => { clickT = null; toggle(); }, 220);
        });
        bigPlay.addEventListener("click", toggle);
        bPlay.addEventListener("click", toggle);
        bBack.addEventListener("click", () => seekBy(-10));
        bFwd.addEventListener("click", () => seekBy(10));
        bFs.addEventListener("click", toggleFs);
        bPip.addEventListener("click", () => {
            if (document.pictureInPictureElement) document.exitPictureInPicture();
            else video.requestPictureInPicture?.().catch(() => {});
        });
        bMute.addEventListener("click", () => { video.muted = !video.muted; if (!video.muted && video.volume === 0) video.volume = 0.5; });
        vol.addEventListener("input", () => { video.muted = false; video.volume = Number(vol.value); });
        // ---------- sous-titres ----------
        const SK = "rayko.subs";
        const prefs = Object.assign({ size: 100, color: "#ffffff", bg: 0.6, lang: "", on: false },
            (() => { try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch (_) { return {}; } })());
        const savePrefs = () => { try { localStorage.setItem(SK, JSON.stringify(prefs)); } catch (_) {} };
        let extra = [];            // pistes ajoutées (API ou fichier)
        let current = null;        // TextTrack actif
        const tracks = () => Array.from(video.textTracks).filter(t => t.kind === "subtitles" || t.kind === "captions" || t.kind === "");
        const tlabel = t => t.label || (t.language ? t.language.toUpperCase() : "Piste " + (tracks().indexOf(t) + 1));
        function styleSubs() {
            subBox.style.fontSize = "max(12px, " + (prefs.size / 100) * 2.6 + "cqw)";
            subBox.style.setProperty("--sc", prefs.color);
            subBox.style.setProperty("--sb", "rgba(0,0,0," + prefs.bg + ")");
        }
        function renderCues() {
            subBox.textContent = "";
            if (!current || current.mode === "disabled") return;
            const cues = current.activeCues ? Array.from(current.activeCues) : [];
            cues.forEach(c => {
                const line = el("div", "ry-subline");
                line.textContent = (c.text || "").replace(/<[^>]+>/g, "");
                subBox.appendChild(line);
            });
        }
        let subHook = null;
        function selectTrack(t) {
            if (subHook) { try { subHook(t || null, t ? tracks().indexOf(t) : -1); } catch (_) {} }
            tracks().forEach(x => { if (x !== t) { x.oncuechange = null; x.mode = "disabled"; } });
            current = t || null;
            if (t) {
                t.mode = "hidden";
                t.oncuechange = renderCues;
                prefs.on = true; prefs.lang = t.language || tlabel(t);
            } else prefs.on = false;
            savePrefs(); renderCues(); styleSubs();
        }
        function autoSelect() {
            if (current || !prefs.on) return;
            const list = tracks();
            const t = list.find(x => (x.language || tlabel(x)) === prefs.lang) || list[0];
            if (t) selectTrack(t);
        }
        function addTrack(url, label, lang) {
            const tr = document.createElement("track");
            tr.kind = "subtitles"; tr.label = label || "Sous-titres"; tr.srclang = lang || "";
            tr.src = url; extra.push(tr); video.appendChild(tr);
            tr.track.mode = "disabled";
            return tr.track;
        }
        function srtToVtt(txt) {
            return "WEBVTT\n\n" + txt.replace(/\r/g, "").replace(/^\uFEFF/, "").replace(/(\d+:\d\d:\d\d),(\d{3})/g, "$1.$2");
        }
        function pickFile() {
            const inp = document.createElement("input");
            inp.type = "file"; inp.accept = ".srt,.vtt";
            inp.onchange = async () => {
                const f = inp.files[0]; if (!f) return;
                let txt = await f.text();
                if (!/^\uFEFF?WEBVTT/.test(txt)) txt = srtToVtt(txt);
                const url = URL.createObjectURL(new Blob([txt], { type: "text/vtt" }));
                const t = addTrack(url, f.name.replace(/\.(srt|vtt)$/i, ""), "");
                setTimeout(() => { selectTrack(t); flash("Sous-titres activés"); }, 50);
            };
            inp.click();
        }
        video.textTracks.addEventListener?.("addtrack", () => { autoSelect(); });

        // ---------- panneau paramètres ----------
        let page = "main";
        let langs = [];            // [{label, active, onSelect}]
        let quals = [];            // [{label, active, onSelect}]
        function item(label, value, onclick, active) {
            const o = el("button", "ry-opt" + (active ? " active" : ""));
            o.type = "button";
            o.innerHTML = "<span>" + label + "</span>" + (value != null ? "<em>" + value + "</em>" : "");
            o.addEventListener("click", e => { e.stopPropagation(); onclick(); });
            return o;
        }
        function header(text) {
            const h = item("‹ " + text, null, () => { page = "main"; renderMenu(); });
            h.classList.add("ry-menu-head");
            return h;
        }
        function renderMenu() {
            menu.textContent = "";
            if (page === "main") {
                const act = langs.find(l => l.active);
                const actQ = quals.find(q => q.active);
                if (langs.length) menu.appendChild(item("Langue", act ? act.label : "", () => { page = "lang"; renderMenu(); }));
                if (quals.length) menu.appendChild(item("Qualité", actQ ? actQ.label : "", () => { page = "qual"; renderMenu(); }));
                menu.append(
                    item("Vitesse", video.playbackRate === 1 ? "Normale" : video.playbackRate + "x", () => { page = "speed"; renderMenu(); }),
                    item("Sous-titres", current ? tlabel(current) : "Désactivés", () => { page = "subs"; renderMenu(); })
                );
            } else if (page === "lang") {
                menu.appendChild(header("Langue"));
                langs.forEach(l => menu.appendChild(item(l.label, null, () => {
                    menu.classList.remove("open"); page = "main";
                    if (!l.active) l.onSelect();
                }, l.active)));
            } else if (page === "qual") {
                menu.appendChild(header("Qualité"));
                quals.forEach(q => menu.appendChild(item(q.label, null, () => {
                    menu.classList.remove("open"); page = "main";
                    if (!q.active) q.onSelect();
                }, q.active)));
            } else if (page === "speed") {
                menu.appendChild(header("Vitesse"));
                RATES.forEach(r => menu.appendChild(item(r === 1 ? "Normale" : r + "x", null, () => {
                    video.playbackRate = r; flash(r + "x"); page = "main"; renderMenu();
                }, video.playbackRate === r)));
            } else if (page === "subs") {
                menu.appendChild(header("Sous-titres"));
                menu.appendChild(item("Désactivés", null, () => { selectTrack(null); renderMenu(); }, !current));
                tracks().forEach(t => menu.appendChild(item(tlabel(t), null, () => { selectTrack(t); renderMenu(); }, t === current)));
                menu.appendChild(item("Ajouter un fichier (.srt, .vtt)…", null, pickFile));
                menu.appendChild(item("Apparence", null, () => { page = "style"; renderMenu(); }));
            } else if (page === "style") {
                const back = header("Apparence");
                back.addEventListener("click", e => { page = "subs"; renderMenu(); e.stopImmediatePropagation(); }, true);
                menu.appendChild(back);
                menu.appendChild(item("Taille", prefs.size + " %", () => {
                    const sizes = [75, 100, 125, 150, 200];
                    prefs.size = sizes[(sizes.indexOf(prefs.size) + 1) % sizes.length]; savePrefs(); styleSubs(); renderMenu();
                }));
                menu.appendChild(item("Couleur", prefs.color === "#ffffff" ? "Blanc" : prefs.color === "#fde047" ? "Jaune" : "Violet", () => {
                    const cs = ["#ffffff", "#fde047", "#c084fc"];
                    prefs.color = cs[(cs.indexOf(prefs.color) + 1) % cs.length]; savePrefs(); styleSubs(); renderMenu();
                }));
                menu.appendChild(item("Fond", Math.round(prefs.bg * 100) + " %", () => {
                    const bs = [0, 0.4, 0.6, 0.85];
                    prefs.bg = bs[(bs.indexOf(prefs.bg) + 1) % bs.length]; savePrefs(); styleSubs(); renderMenu();
                }));
            }
        }
        bSet.addEventListener("click", () => {
            const open = !menu.classList.contains("open");
            page = "main"; renderMenu();
            menu.classList.toggle("open", open);
        });
        menu.addEventListener("click", e => e.stopPropagation());
        video.addEventListener("ratechange", () => { if (menu.classList.contains("open")) renderMenu(); });
        styleSubs();

        bNext.addEventListener("click", () => { if (nextFn) nextFn(); });
        let nextFn = null;

        document.addEventListener("fullscreenchange", setFsUI);
        document.addEventListener("webkitfullscreenchange", setFsUI);

        // barre de progression : clic, glisser, aperçu du temps au survol
        function ratio(e) {
            const r = progress.getBoundingClientRect();
            const x = (e.touches ? e.touches[0].clientX : e.clientX);
            return Math.max(0, Math.min(1, (x - r.left) / r.width));
        }
        function scrub(e) {
            const d = dur(); if (!d) return;
            const p = ratio(e);
            video.currentTime = p * d;
            fill.style.width = p * 100 + "%";
            knob.style.left = p * 100 + "%";
        }
        progress.addEventListener("pointerdown", e => {
            dragging = true; progress.setPointerCapture(e.pointerId);
            root.classList.add("ry-scrub"); scrub(e);
        });
        progress.addEventListener("pointermove", e => {
            const d = dur(); const p = ratio(e);
            tip.textContent = fmt(p * d);
            const w = progress.clientWidth, tw = tip.offsetWidth;
            tip.style.left = Math.max(tw / 2, Math.min(w - tw / 2, p * w)) + "px";
            if (dragging) scrub(e);
        });
        const endDrag = e => {
            if (!dragging) return;
            dragging = false; root.classList.remove("ry-scrub"); showUI();
        };
        progress.addEventListener("pointerup", endDrag);
        progress.addEventListener("pointercancel", endDrag);

        root.addEventListener("mousemove", showUI);
        root.addEventListener("touchstart", showUI, { passive: true });
        root.addEventListener("mouseleave", () => { if (!video.paused) { clearTimeout(hideT); hideT = setTimeout(() => root.classList.remove("ry-ui"), 600); } });

        // raccourcis (actifs quand le lecteur a le focus ou la souris dessus)
        root.addEventListener("keydown", e => {
            if (e.target.tagName === "INPUT" && e.target !== vol) return;
            const k = e.key.toLowerCase();
            e.stopPropagation(); // évite que le gestionnaire global rejoue la même touche
            if (k === "escape" && pseudoFs) { exitFs(); }
            else if (e.code === "Space" || k === "k") { e.preventDefault(); toggle(); }
            else if (k === "arrowright" || k === "l") { e.preventDefault(); seekBy(k === "l" ? 10 : 5); }
            else if (k === "arrowleft" || k === "j") { e.preventDefault(); seekBy(k === "j" ? -10 : -5); }
            else if (k === "arrowup") { e.preventDefault(); video.volume = Math.min(1, video.volume + 0.05); video.muted = false; flash(Math.round(video.volume * 100) + "%"); }
            else if (k === "arrowdown") { e.preventDefault(); video.volume = Math.max(0, video.volume - 0.05); flash(Math.round(video.volume * 100) + "%"); }
            else if (k === "m") { video.muted = !video.muted; }
            else if (k === "f") { e.preventDefault(); toggleFs(); }
            else if (/^[0-9]$/.test(k) && dur()) { video.currentTime = dur() * Number(k) / 10; }
            showUI();
        });

        updateVol(); updatePlay(); updateTime();
        root.classList.add("ry-ui");

        root._ry = {
            setTitle(t) { title.textContent = t || ""; },
            setNext(label, fn) {
                nextFn = label ? fn : null;
                bNext.style.display = label ? "" : "none";
                bNext.querySelector("span").textContent = label || "";
                bNext.title = label || "";
            },
            setSubtitleHook(fn) { subHook = fn; },
            setLanguages(data) {
                if (Array.isArray(data)) {
                    langs = data || [];
                    quals = [];
                } else {
                    langs = data?.langs || [];
                    quals = data?.quals || [];
                }
                if (menu.classList.contains("open")) renderMenu();
            },
            resetSubs() {
                extra.forEach(t => t.remove()); extra = []; current = null; subBox.textContent = "";
            },
            setSubtitles(list) {
                (list || []).forEach(s => addTrack(s.url, s.label, s.lang));
                setTimeout(autoSelect, 80);
            },
            toggleFs, fsActive
        };
        return root;
    }
    return { attach };
})();
