const genericWebAdapter = {
    id: 'generic-web',
    label: 'Universal Web Login & Panel Bridge',
    matches: () => true,
    buildLoginInjectionScript({ attemptId, requireUsername, username, password }) {
        const safeAttemptId = JSON.stringify(String(attemptId || Date.now()));
        const safeUser = JSON.stringify(requireUsername ? username || '' : '');
        const safePass = JSON.stringify(password || '');
        const useUser = JSON.stringify(Boolean(requireUsername));

        return `
(function () {
    if (window.__ispLastAttemptId === ${safeAttemptId}) return;
    window.__ispLastAttemptId = ${safeAttemptId};

    function collectDocs() {
        var docs = [document];
        var frames = document.querySelectorAll('iframe, frame');
        for (var i = 0; i < frames.length; i++) {
            try {
                if (frames[i].contentDocument) docs.push(frames[i].contentDocument);
            } catch (e) {}
        }
        return docs;
    }

    function isVisible(el, win) {
        if (!el) return false;
        var rect = el.getBoundingClientRect();
        var style = (win || window).getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }

    function setNativeValue(el, value, win) {
        try { el.focus(); } catch (e) {}
        var proto = Object.getOwnPropertyDescriptor((win || window).HTMLInputElement.prototype, 'value');
        if (proto && proto.set) {
            proto.set.call(el, value);
        } else {
            el.value = value;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
        try { el.blur(); } catch (e) {}
    }

    function hasDashboardIndicators(doc) {
        var text = (doc.body && doc.body.innerText ? doc.body.innerText : '').toLowerCase();
        return /(log\\s*out|sign\\s*out)/.test(text) && /(wireless|network map|dhcp|internet|advanced|quick setup|system tools|status)/.test(text);
    }

    function findSubmitButton(doc, win, passInput) {
        var form = passInput.closest('form');
        var selectors = [
            '#login-btn',
            '#loginBtn',
            '#pc-login-btn',
            'button[type="submit"]',
            'input[type="submit"]',
            'a[id*="login"]',
            'button[id*="login"]',
            'div[id*="login"]',
            'a.button-button',
            'button.login-btn',
            '.login-btn'
        ];
        for (var s = 0; s < selectors.length; s++) {
            var list = (form || doc).querySelectorAll(selectors[s]);
            for (var j = 0; j < list.length; j++) {
                if (isVisible(list[j], win)) return list[j];
            }
        }
        var candidates = (form || doc).querySelectorAll('button, input[type="button"], a, div[role="button"]');
        for (var k = 0; k < candidates.length; k++) {
            var el = candidates[k];
            if (!isVisible(el, win)) continue;
            var txt = ((el.innerText || el.value || el.getAttribute('title') || el.getAttribute('aria-label') || '') + '').trim().toLowerCase();
            if (txt === 'log in' || txt === 'login' || txt === 'sign in' || txt === 'submit' || txt === 'ok' || txt === 'enter') {
                return el;
            }
        }
        return null;
    }

    function triggerClick(el) {
        try {
            el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
            el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            el.click();
        } catch (e) {
            try { el.click(); } catch (e2) {}
        }
    }

    function post(payload) {
        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    }

    var attempts = 0;
    var maxAttempts = 22; // ~8s polling for SPA routers

    var timer = setInterval(function () {
        attempts++;
        var docs = collectDocs();

        for (var d = 0; d < docs.length; d++) {
            var doc = docs[d];
            var win = doc.defaultView || window;
            var passInputs = Array.from(doc.querySelectorAll('input[type="password"]')).filter(function (el) {
                return isVisible(el, win);
            });

            if (passInputs.length > 0 && !hasDashboardIndicators(doc)) {
                clearInterval(timer);
                var passInput = passInputs[0];

                if (${useUser}) {
                    var textInputs = Array.from(doc.querySelectorAll('input[type="text"], input[type="email"], input:not([type])')).filter(function (el) {
                        return isVisible(el, win);
                    });
                    if (textInputs.length > 0) {
                        setNativeValue(textInputs[0], ${safeUser}, win);
                    }
                }

                setNativeValue(passInput, ${safePass}, win);

                setTimeout(function () {
                    var btn = findSubmitButton(doc, win, passInput);
                    post({
                        type: 'LOGIN_SUBMITTED',
                        attemptId: ${safeAttemptId},
                        url: location.href,
                        hasSubmitBtn: Boolean(btn)
                    });

                    if (btn) {
                        triggerClick(btn);
                    }

                    // 700ms পরও একই পাসওয়ার্ড ইনপুট থাকলে Enter বা form submit ফায়ার করা
                    setTimeout(function () {
                        if (isVisible(passInput, win)) {
                            passInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
                            passInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
                            var f = passInput.closest('form');
                            if (f) {
                                try { f.requestSubmit ? f.requestSubmit() : f.submit(); } catch (e) {}
                            }
                        }
                    }, 700);
                }, 350);
                return;
            }

            if (hasDashboardIndicators(doc)) {
                clearInterval(timer);
                post({
                    type: 'ALREADY_LOGGED_IN',
                    attemptId: ${safeAttemptId},
                    url: location.href,
                    title: doc.title || document.title || ''
                });
                return;
            }
        }

        if (attempts >= maxAttempts) {
            clearInterval(timer);
            post({
                type: 'LOGIN_FORM_NOT_FOUND',
                attemptId: ${safeAttemptId},
                url: location.href,
                title: document.title || ''
            });
        }
    }, 350);
})();
true;`;
    },
};

const adapters = [];

export function registerRouterAdapter(adapter) {
    if (adapter?.id && typeof adapter.matches === 'function') {
        adapters.unshift(adapter);
    }
}

export function resolveRouterAdapter(meta = {}) {
    return adapters.find((a) => {
        try {
            return a.matches(meta);
        } catch {
            return false;
        }
    }) || genericWebAdapter;
}

export function buildAuthWatcherScript() {
    return `
(function () {
    if (window.__ispAuthWatcherInstalled) return;
    window.__ispAuthWatcherInstalled = true;

    function collectDocs() {
        var docs = [document];
        var frames = document.querySelectorAll('iframe, frame');
        for (var i = 0; i < frames.length; i++) {
            try {
                if (frames[i].contentDocument) docs.push(frames[i].contentDocument);
            } catch (e) {}
        }
        return docs;
    }

    function isVisible(el, win) {
        if (!el) return false;
        var rect = el.getBoundingClientRect();
        var style = (win || window).getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }

    function extractSnapshot(docs) {
        var ipRe = /\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b/g;
        var macRe = /\\b(?:[0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}\\b/;
        var clients = [];
        var seenClients = {};
        var privateIps = {};

        for (var d = 0; d < docs.length; d++) {
            var doc = docs[d];
            var rows = doc.querySelectorAll('tr, .client-item, .device-item');
            for (var r = 0; r < rows.length; r++) {
                var rowText = (rows[r].innerText || '').replace(/\\s+/g, ' ').trim();
                if (!rowText || rowText.length > 260) continue;
                var macMatch = rowText.match(macRe);
                var ipMatches = rowText.match(ipRe) || [];
                var clientIp = ipMatches.find(function (ip) {
                    return /^(192\\.168\\.|10\\.|172\\.(1[6-9]|2[0-9]|3[0-1])\\.)/.test(ip);
                });
                if (clientIp) privateIps[clientIp] = true;
                if (clientIp && macMatch) {
                    var key = clientIp + '|' + macMatch[0].toUpperCase();
                    if (!seenClients[key]) {
                        seenClients[key] = true;
                        clients.push({
                            ip: clientIp,
                            mac: macMatch[0].toUpperCase(),
                            summary: rowText.slice(0, 90)
                        });
                    }
                }
            }
        }

        return {
            url: location.href,
            title: document.title || '',
            detectedIps: Object.keys(privateIps).slice(0, 40),
            clients: clients.slice(0, 64)
        };
    }

    function sendState() {
        var docs = collectDocs();
        var hasPasswordInput = false;
        var hasDashboardNav = false;
        var singleSessionError = false;
        var errorDetected = false;
        var combinedLen = 0;

        for (var d = 0; d < docs.length; d++) {
            var doc = docs[d];
            var win = doc.defaultView || window;
            var bodyText = (doc.body && doc.body.innerText ? doc.body.innerText : '').toLowerCase();
            combinedLen += bodyText.length;

            var passInputs = Array.from(doc.querySelectorAll('input[type="password"]')).filter(function (el) {
                return isVisible(el, win);
            });
            if (passInputs.length > 0) hasPasswordInput = true;

            if (/(log\\s*out|sign\\s*out)/.test(bodyText) && /(wireless|network map|dhcp|internet|advanced|quick setup|system tools|status)/.test(bodyText)) {
                hasDashboardNav = true;
            }
            if (/(only one administrator|already logged in|another device|another user|session limit|login at a time)/.test(bodyText)) {
                singleSessionError = true;
            }
            if (/(incorrect|invalid password|wrong password|login failed|unauthorized|mismatch|please try again|error code|attempts left|password is wrong)/.test(bodyText)) {
                errorDetected = true;
            }
        }

        window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'AUTH_STATE',
            url: location.href,
            title: document.title || '',
            hasPasswordInput: hasPasswordInput,
            hasDashboardNav: hasDashboardNav,
            singleSessionError: singleSessionError,
            errorDetected: errorDetected,
            textLength: combinedLen,
            snapshot: hasDashboardNav ? extractSnapshot(docs) : null
        }));
    }

    setTimeout(sendState, 600);
    setInterval(sendState, 1800);
})();
true;`;
}

export function buildLogoutScript() {
    return `
(function () {
    function clickLogout(doc) {
        var els = doc.querySelectorAll('a, button, div[role="button"], span');
        for (var i = 0; i < els.length; i++) {
            var txt = ((els[i].innerText || els[i].getAttribute('title') || '') + '').trim().toLowerCase();
            if (txt === 'log out' || txt === 'logout' || txt === 'sign out') {
                try { els[i].click(); } catch (e) {}
                return true;
            }
        }
        return false;
    }

    clickLogout(document);
    var frames = document.querySelectorAll('iframe, frame');
    for (var i = 0; i < frames.length; i++) {
        try {
            if (frames[i].contentDocument) clickLogout(frames[i].contentDocument);
        } catch (e) {}
    }

    try {
        document.cookie.split(';').forEach(function (c) {
            document.cookie = c.replace(/^ +/, '').replace(/=.*/, '=;expires=' + new Date(0).toUTCString() + ';path=/');
        });
        sessionStorage.clear();
        localStorage.clear();
    } catch (e) {}
})();
true;`;
}

export function buildPanelActionScript(action) {
    const keywordMap = {
        router_nav_clients: ['clients', 'dhcp client', 'attached devices', 'connected devices', 'dhcp'],
        router_nav_wireless: ['wireless', 'wi-fi', 'wifi', 'wlan'],
        router_nav_wan: ['internet', 'wan', 'network'],
    };

    const keywords = JSON.stringify(keywordMap[action] || []);

    if (action === 'router_logout') {
        return buildLogoutScript();
    }

    return `
(function () {
    var keys = ${keywords};
    function tryClickInDoc(doc) {
        if (!keys.length) return false;
        var els = doc.querySelectorAll('a, button, li, div[role="tab"], span');
        for (var k = 0; k < keys.length; k++) {
            for (var i = 0; i < els.length; i++) {
                var txt = ((els[i].innerText || els[i].getAttribute('title') || '') + '').trim().toLowerCase();
                if (txt === keys[k] || (txt.length < 28 && txt.indexOf(keys[k]) !== -1)) {
                    try { els[i].click(); return true; } catch (e) {}
                }
            }
        }
        return false;
    }

    var clicked = tryClickInDoc(document);
    if (!clicked) {
        var frames = document.querySelectorAll('iframe, frame');
        for (var f = 0; f < frames.length; f++) {
            try {
                if (frames[f].contentDocument && tryClickInDoc(frames[f].contentDocument)) {
                    clicked = true;
                    break;
                }
            } catch (e) {}
        }
    }

    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'ACTION_RESULT',
        action: ${JSON.stringify(action)},
        clicked: clicked
    }));
})();
true;`;
}