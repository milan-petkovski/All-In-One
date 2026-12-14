import { trackEvent, escapeHtml, getI18nMsg, switchView, showToast } from './popup-core.js';

const trackerList = document.getElementById("trackerList");
const trackerDate = document.getElementById("trackerDate");
const trackerMode = document.getElementById("trackerMode");
const trackerDatePrikaz = document.getElementById("trackerDatePrikaz");
const trackerFileInput = document.getElementById("importTrackerFile");

let trackerRefreshQueue = Promise.resolve();
let renderStatsDebounceId = null;
let trackerDataCache = null;
let trackerDataPromise = null;
let hideDevDomains = false;
let trackerLimits = {};
const faviconCache = new Map();
const faviconInFlight = new Map();
const TRACKER_DAY_KEY_RE = /^tracker_(\d{4})_(\d{1,2})_(\d{1,2})$/;

function parseTrackerDayKey(key) {
    const match = TRACKER_DAY_KEY_RE.exec(String(key || ""));
    if (!match) return null;
    return {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3])
    };
}

function isDevDomain(domain) {
    if (!domain) return false;
    const d = domain.toLowerCase();
    return d === "localhost" ||
        d === "127.0.0.1" ||
        d === "::1" ||
        d === "0.0.0.0" ||
        d.endsWith(".local") ||
        d.endsWith(".test") ||
        d.endsWith(".internal") ||
        d.endsWith(".localhost") ||
        d.includes(":");
}

function invalidateTrackerCache() {
    trackerDataCache = null;
    trackerDataPromise = null;
}

function loadTrackerData() {
    if (trackerDataCache) return Promise.resolve(trackerDataCache);
    if (!trackerDataPromise) {
        trackerDataPromise = new Promise((resolve) => {
            chrome.storage.local.get(["tracker_index"], (indexRes) => {
                const keys = Array.isArray(indexRes.tracker_index) && indexRes.tracker_index.length > 0
                    ? indexRes.tracker_index
                    : null;
                chrome.storage.local.get(keys || null, (items) => {
                    trackerDataCache = items || {};
                    trackerDataPromise = null;
                    resolve(trackerDataCache);
                });
            });
        });
    }
    return trackerDataPromise;
}

async function forceTrackerTickAndRender() {
    trackerRefreshQueue = trackerRefreshQueue.then(async () => {
        let domain = "";
        try {
            const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (activeTab?.url?.startsWith("http")) {
                domain = new URL(activeTab.url).hostname;
            }
        } catch {
            domain = "";
        }
        // Send a message and wait for background confirmation. Use callback wrapper to be reliable across browsers.
        const sendMessageAsync = (msg) => new Promise((resolve) => {
            try {
                chrome.runtime.sendMessage(msg, (res) => {
                    if (chrome.runtime.lastError) return resolve({ ok: false, error: chrome.runtime.lastError.message });
                    resolve(res || { ok: false });
                });
            } catch (err) {
                resolve({ ok: false, error: String(err?.message || err) });
            }
        });

        let response = { ok: false };
        try {
            response = await sendMessageAsync({ action: "tracker_force_tick", domain });
        } catch {
            response = { ok: false };
        }

        // Always refresh UI from storage, but return whether background confirmed a refresh
        invalidateTrackerCache();
        renderStats();
        return response.ok === true;
    }).catch(() => {
        // Silent fail
    });
    return trackerRefreshQueue;
}

function formatTime(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

function debouncedRenderStats() {
    clearTimeout(renderStatsDebounceId);
    renderStatsDebounceId = setTimeout(() => {
        requestAnimationFrame(renderStats);
    }, 50);
}

function getUtf8ByteLength(value) {
    try {
        return new TextEncoder().encode(String(value || "")).length;
    } catch {
        return unescape(encodeURIComponent(String(value || ""))).length;
    }
}

function resolveFavicon(domain, imgEl) {
    if (!domain || !imgEl) return;
    if (faviconCache.has(domain)) {
        imgEl.src = faviconCache.get(domain);
        return;
    }

    if (faviconInFlight.has(domain)) return;
    faviconInFlight.set(domain, true);

    const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`;
    fetch(faviconUrl)
        .then((res) => res.blob())
        .then((blob) => new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.readAsDataURL(blob);
        }))
        .then((dataUrl) => {
            if (dataUrl) {
                faviconCache.set(domain, dataUrl);
                if (imgEl.isConnected) imgEl.src = dataUrl;
            }
        })
        .catch(() => { })
        .finally(() => {
            faviconInFlight.delete(domain);
        });
}

function renderStats() {
    if (!trackerDataCache) {
        loadTrackerData().then(() => renderStats());
        return;
    }

    const today = new Date();
    let selDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (trackerDate?.value && typeof trackerDate.value === "string") {
        const parts = trackerDate.value.split('-').map(Number);
        if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n > 0)) {
            const [yyyy, mm, dd] = parts;
            if (yyyy >= 2000 && yyyy <= 2100 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
                selDate = new Date(yyyy, mm - 1, dd);
            }
        } else if (parts.length === 2 && parts.every((n) => Number.isFinite(n) && n > 0)) {
            const [yyyy, mm] = parts;
            if (yyyy >= 2000 && yyyy <= 2100 && mm >= 1 && mm <= 12) {
                selDate = new Date(yyyy, mm - 1, 1);
            }
        }
    }
    const mode = trackerMode.value;
    const selYear = selDate.getFullYear();
    const selMonth = selDate.getMonth() + 1;
    const selDay = selDate.getDate();
    const items = trackerDataCache || {};

    {
        const listTotals = {};
        let listTotalSec = 0;
        let totalMonth = 0;
        let totalAll = 0;
        let activeDays = 0;
        let activeDaysInMonth = 0;

        for (const key in items) {
            const parsedKey = parseTrackerDayKey(key);
            if (!parsedKey) continue;
            if ((mode === "day" || mode === "month") && (parsedKey.year !== selYear || parsedKey.month !== selMonth)) {
                continue;
            }
            if (!items[key] || typeof items[key] !== "object" || Array.isArray(items[key])) continue;
            let daySum = 0;
            for (const dom in items[key]) {
                const sec = Number(items[key][dom]);
                if (Number.isFinite(sec) && sec > 0) daySum += sec;
            }
            if (daySum > 0) {
                activeDays++;
            }
            totalAll += daySum;
            const isInSelectedMonth = parsedKey.year === selYear && parsedKey.month === selMonth;
            if (isInSelectedMonth) {
                totalMonth += daySum;
                if (daySum > 0) activeDaysInMonth++;
            }
            const shouldInclude = (mode === "day" && isInSelectedMonth && parsedKey.day === selDay) ||
                (mode === "month" && isInSelectedMonth) ||
                (mode === "all");
            if (shouldInclude) {
                listTotalSec += daySum;
                for (const dom in items[key]) {
                    const sec = Number(items[key][dom]);
                    if (!Number.isFinite(sec) || sec <= 0) continue;
                    listTotals[dom] = (listTotals[dom] || 0) + sec;
                }
            }
        }

        let secondBoxValue, avgValue;
        const statBox2 = document.getElementById("statBox2");
        const trackerDateWrapper = document.getElementById("trackerDateWrapper");
        if (mode === "all") {
            avgValue = Math.floor(totalAll / (activeDays || 1));
            if (statBox2) statBox2.classList.add("hidden");
            if (trackerDateWrapper) trackerDateWrapper.classList.add("hidden");
        } else if (mode === "month") {
            avgValue = Math.floor(totalMonth / (activeDaysInMonth || 1));
            if (statBox2) statBox2.classList.add("hidden");
            if (trackerDateWrapper) trackerDateWrapper.classList.remove("hidden");
        } else {
            secondBoxValue = totalMonth;
            avgValue = Math.floor(totalMonth / (activeDaysInMonth || 1));
            if (statBox2) statBox2.classList.remove("hidden");
            if (trackerDateWrapper) trackerDateWrapper.classList.remove("hidden");
        }

        document.getElementById("statTotal").textContent = formatTime(listTotalSec);
        if (secondBoxValue !== undefined && statBox2) {
            document.getElementById("statMonth").textContent = formatTime(secondBoxValue);
        }
        document.getElementById("statAvg").textContent = formatTime(avgValue);

        const isCurrentMonth = selDate.getMonth() === today.getMonth() && selDate.getFullYear() === today.getFullYear();
        const isToday = selDate.toDateString() === today.toDateString();
        const label = document.getElementById("statTotalLabel");
        if (mode === "day") {
            label.textContent = isToday ? getI18nMsg("trackerToday", "Danas") : getI18nMsg("trackerThatDay", "Taj dan");
        } else if (mode === "month") {
            label.textContent = isCurrentMonth ? getI18nMsg("trackerThisMonth", "Ovaj mesec") : getI18nMsg("trackerSelectedMonth", "Izabrani mesec");
        } else {
            label.textContent = getI18nMsg("trackerTotal", "Ukupno");
        }

        const monthLabel = document.getElementById("statMonthLabel");
        if (monthLabel && mode === "day") {
            monthLabel.textContent = isCurrentMonth ? getI18nMsg("trackerThisMonthShort", "Ovaj mesec") : getI18nMsg("trackerThatMonth", "Taj mesec");
        }

        const avgLabel = document.getElementById("statAvgLabel");
        if (avgLabel) {
            if (mode === "all") {
                avgLabel.textContent = getI18nMsg("trackerAvgTotal", "Prosek");
            } else {
                avgLabel.textContent = getI18nMsg("trackerAvgThisMonth", "Prosek (mesec)");
            }
        }

        const sorted = Object.entries(listTotals).sort((a, b) => b[1] - a[1]);
        const query = (document.getElementById("trackerSearch")?.value || "").toLowerCase().trim();
        const filtered = sorted.filter(([domain]) => {
            if (hideDevDomains && isDevDomain(domain)) return false;
            return domain.toLowerCase().includes(query);
        });
        trackerList.innerHTML = filtered.length ? "" : `<div class='empty-msg'>${escapeHtml(getI18nMsg("trackerNoData", "Nema podataka za ovaj period"))}</div>`;
        filtered.forEach(([domain, sec]) => {
            const percent = ((sec / listTotalSec) * 100).toFixed(1);
            const limitMin = Number(trackerLimits[domain]) || 0;
            const limitSec = limitMin * 60;
            const isExceeded = mode === "day" && limitSec > 0 && sec >= limitSec;

            let limitBadgeHtml = "";
            if (limitMin > 0) {
                const badgeClass = isExceeded ? "tracker-limit-badge exceeded" : "tracker-limit-badge";
                const badgeTitle = isExceeded
                    ? getI18nMsg("trackerLimitExceeded", "Limit prekoračen")
                    : `${getI18nMsg("trackerSetLimit", "Dnevni limit (min)")}: ${limitMin}m`;
                limitBadgeHtml = `<span class="${badgeClass}" title="${escapeHtml(badgeTitle)}">${limitMin}m</span>`;
            }

            const item = document.createElement("div");
            item.className = "tracker-item" + (isExceeded ? " limit-exceeded" : "");
            item.innerHTML = `
                <div style="display:flex; justify-content:space-between; position:relative; z-index:2; align-items:center;">
                    <span style="font-weight:bold; max-width:60%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:flex; align-items:center; gap:6px;">
                        <img data-domain="${escapeHtml(domain)}" width="16" height="16" style="border-radius:2px; display:inline-block; vertical-align:middle;" alt="">
                        ${escapeHtml(domain)}
                        ${limitBadgeHtml}
                    </span>
                    <div style="display:flex; align-items:center; gap:8px;">
                        <span style="color:var(--accent); font-family:monospace;">${formatTime(sec)}</span>
                        <button class="tracker-limit-btn" data-limit-domain="${escapeHtml(domain)}" title="${escapeHtml(getI18nMsg("trackerSetLimit", "Dnevni limit (min)"))}">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="12" cy="12" r="10"></circle>
                                <polyline points="12 6 12 12 16 14"></polyline>
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="tracker-bar${isExceeded ? " limit-exceeded" : ""}" style="width: ${percent}%"></div>
            `;
            trackerList.appendChild(item);

            const imgEl = item.querySelector("img[data-domain]");
            if (imgEl) resolveFavicon(domain, imgEl);
        });
    }
}

export function initTracker() {
    chrome.storage.local.get(["tracker_hide_dev", "tracker_limits"], (res) => {
        hideDevDomains = Boolean(res.tracker_hide_dev);
        trackerLimits = (res.tracker_limits && typeof res.tracker_limits === "object") ? res.tracker_limits : {};
        const filterDevBtn = document.getElementById("trackerFilterDevBtn");
        if (filterDevBtn) filterDevBtn.classList.toggle("active", hideDevDomains);
    });

    document.getElementById("trackerFilterDevBtn")?.addEventListener("click", () => {
        hideDevDomains = !hideDevDomains;
        const filterDevBtn = document.getElementById("trackerFilterDevBtn");
        if (filterDevBtn) filterDevBtn.classList.toggle("active", hideDevDomains);
        chrome.storage.local.set({ tracker_hide_dev: hideDevDomains });
        debouncedRenderStats();
    });

    let activeLimitDomain = null;
    const trackerLimitModal = document.getElementById("trackerLimitModal");
    const trackerLimitDomainTitle = document.getElementById("trackerLimitDomainTitle");
    const trackerLimitInput = document.getElementById("trackerLimitInput");
    const trackerLimitCancelBtn = document.getElementById("trackerLimitCancelBtn");
    const trackerLimitSaveBtn = document.getElementById("trackerLimitSaveBtn");
    const presetChips = trackerLimitModal?.querySelectorAll(".limit-preset-chip");

    presetChips?.forEach(chip => {
        chip.addEventListener("click", () => {
            const min = chip.getAttribute("data-min");
            if (trackerLimitInput) {
                trackerLimitInput.value = min;
                presetChips.forEach(c => c.classList.remove("active"));
                chip.classList.add("active");
            }
        });
    });

    const closeLimitModal = () => {
        activeLimitDomain = null;
        if (trackerLimitModal) trackerLimitModal.classList.add("hidden");
    };

    trackerLimitCancelBtn?.addEventListener("click", () => {
        closeLimitModal();
    });

    trackerLimitSaveBtn?.addEventListener("click", () => {
        if (!activeLimitDomain) {
            closeLimitModal();
            return;
        }
        const val = trackerLimitInput?.value?.trim();
        const num = parseInt(val, 10);
        if (Number.isFinite(num) && num > 0) {
            trackerLimits[activeLimitDomain] = num;
        } else {
            delete trackerLimits[activeLimitDomain];
        }
        chrome.storage.local.set({ tracker_limits: trackerLimits }, () => {
            debouncedRenderStats();
            closeLimitModal();
            showToast(getI18nMsg("toastSettingsSaved", "Podešavanja su sačuvana!"), "success");
        });
    });

    trackerLimitModal?.addEventListener("click", (e) => {
        if (e.target === trackerLimitModal) {
            closeLimitModal();
        }
    });

    trackerList?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-limit-domain]");
        if (!btn) return;
        const domain = btn.getAttribute("data-limit-domain");
        if (!domain) return;
        activeLimitDomain = domain;
        const currentLimit = trackerLimits[domain] || "";
        if (trackerLimitDomainTitle) trackerLimitDomainTitle.textContent = domain;
        if (trackerLimitInput) {
            trackerLimitInput.value = currentLimit ? String(currentLimit) : "30";
        }
        presetChips?.forEach(c => {
            c.classList.toggle("active", c.getAttribute("data-min") === String(trackerLimitInput?.value));
        });
        if (trackerLimitModal) {
            trackerLimitModal.classList.remove("hidden");
            setTimeout(() => trackerLimitInput?.focus(), 50);
        }
    });

    // Otvaranje trackera
    document.getElementById("trackerBtn")?.addEventListener("click", () => {
        trackEvent("tracker_open");
        const trackerView = document.getElementById("trackerView");
        if (!trackerView) return;
        switchView("mainView", "trackerView");
        const d = new Date();
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        trackerDate.type = "date";
        trackerDate.value = iso;
        trackerDate.max = iso;
        trackerDatePrikaz.value = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}.`;
        trackerMode.value = "day";
        const searchInput = document.getElementById("trackerSearch");
        if (searchInput) searchInput.value = "";
        invalidateTrackerCache();
        forceTrackerTickAndRender();
    });

    document.getElementById("trackerSearch")?.addEventListener("input", () => {
        debouncedRenderStats();
    });

    trackerDate?.addEventListener("change", (e) => {
        trackEvent("tracker_date_change", { value: e.target.value });
        const parts = e.target.value.split("-");
        if (trackerDate.type === "month") {
            trackerDatePrikaz.value = `${parts[1]}.${parts[0]}.`;
        } else {
            trackerDatePrikaz.value = `${parts[2]}.${parts[1]}.${parts[0]}.`;
        }
        debouncedRenderStats();
    });

    trackerMode?.addEventListener("change", (e) => {
        const mode = e.target.value;
        trackEvent("tracker_mode_change", { mode: mode });
        if (mode === "all") {
            debouncedRenderStats();
            return;
        }
        const currentVal = trackerDate.value;
        const parts = currentVal ? currentVal.split('-') : [];
        if (mode === "month") {
            trackerDate.type = "month";
            if (parts.length >= 2) {
                trackerDate.value = `${parts[0]}-${String(parts[1]).padStart(2, '0')}`;
                trackerDatePrikaz.value = `${String(parts[1]).padStart(2, '0')}.${parts[0]}.`;
            } else {
                const d = new Date();
                trackerDate.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                trackerDatePrikaz.value = `${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}.`;
            }
        } else {
            trackerDate.type = "date";
            if (parts.length === 2) {
                trackerDate.value = `${parts[0]}-${String(parts[1]).padStart(2, '0')}-01`;
                trackerDatePrikaz.value = `01.${String(parts[1]).padStart(2, '0')}.${parts[0]}.`;
            } else if (parts.length === 3) {
                trackerDatePrikaz.value = `${String(parts[2]).padStart(2, '0')}.${String(parts[1]).padStart(2, '0')}.${parts[0]}.`;
            } else {
                const d = new Date();
                const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                trackerDate.value = iso;
                trackerDatePrikaz.value = `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}.`;
            }
        }
        debouncedRenderStats();
    });

    trackerDatePrikaz?.addEventListener("click", () => {
        trackEvent("tracker_date_picker_open");
        if (trackerDate?.showPicker) trackerDate.showPicker();
        else trackerDate?.click();
    });

    let lastRefreshConfirmedAt = 0;
    const REFRESH_COOLDOWN_MS = 5000; // match heartbeat interval to prevent spam

    document.getElementById("trackerRefreshBtn")?.addEventListener("click", async () => {
        trackEvent("tracker_refresh");
        const btn = document.getElementById("trackerRefreshBtn");

        // Prevent spam: if we had a confirmed refresh recently, ignore click silently
        if (Date.now() - lastRefreshConfirmedAt < REFRESH_COOLDOWN_MS) {
            return;
        }

        if (btn) {
            btn.disabled = true;
            btn.classList.add("spinning");
        }
        try {
            const ok = await forceTrackerTickAndRender();
            const icon = document.getElementById("trackerRefreshBtn");
            if (ok) {
                lastRefreshConfirmedAt = Date.now();
                if (icon) {
                    icon.style.color = "var(--accent)";
                    setTimeout(() => icon.style.color = "", 500);
                }
                showToast(getI18nMsg("toastTrackerRefreshed", "Podaci su osveženi!"), "success");
            } else {
                // No confirmed refresh: do not show toast to avoid spam. UI already refreshed from storage.
            }
        } catch (err) {
            console.error('tracker refresh click error', err);
            showToast(getI18nMsg("toastTrackerError", "Greška pri osvežavanju"), "error");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.classList.remove("spinning");
            }
        }
    });

    document.getElementById("trackerBackBtn")?.addEventListener("click", () => {
        trackEvent("tracker_back");
        switchView("trackerView", "mainView", true);
    });

    // EXPORT
    document.getElementById("exportTrackerBtn")?.addEventListener("click", () => {
        trackEvent("tracker_export");
        chrome.storage.local.get(["tracker_index"], (indexRes) => {
            const indexKeys = Array.isArray(indexRes.tracker_index) && indexRes.tracker_index.length > 0
                ? indexRes.tracker_index
                : null;

            chrome.storage.local.get(indexKeys || null, (items) => {
                const trackerData = {};
                const MAX_TRACKER_EXPORT_BYTES = 10 * 1024 * 1024;
                let accumulatedBytes = 0;
                for (const key in items) {
                    if (parseTrackerDayKey(key) && items[key] && typeof items[key] === "object" && !Array.isArray(items[key])) {
                        const jsonChunk = JSON.stringify(items[key]);
                        const chunkBytes = getUtf8ByteLength(jsonChunk);
                        if (accumulatedBytes + chunkBytes > MAX_TRACKER_EXPORT_BYTES) {
                            break;
                        }
                        trackerData[key] = items[key];
                        accumulatedBytes += chunkBytes;
                    }
                }
                if (Object.keys(trackerData).length === 0) return;
                const blob = new Blob([JSON.stringify(trackerData, null, 2)], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `AllInOne_Tracker_Backup.json`;
                a.click();
                URL.revokeObjectURL(url);
                showToast(getI18nMsg("toastTrackerExported", "Tracker podaci su uspešno izvezeni!"), "success");
            });
        });
    });

    // IMPORT
    trackerFileInput?.addEventListener("change", (e) => {
        trackEvent("tracker_import_confirm");
        const file = e.target.files[0];
        if (!file) return;
        const MAX_TRACKER_IMPORT_BYTES = 10 * 1024 * 1024;
        if (file.size > MAX_TRACKER_IMPORT_BYTES) {
            showToast(getI18nMsg("toastTrackerImportError", "Greška pri uvozu tracker podataka!"), "error");
            e.target.value = "";
            return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const raw = String(event.target?.result || "{}");
                const parsed = JSON.parse(raw);
                const data = {};
                Object.keys(parsed || {}).forEach((key) => {
                    if (parseTrackerDayKey(key) && parsed[key] && typeof parsed[key] === "object" && !Array.isArray(parsed[key])) {
                        const cleanDay = {};
                        Object.keys(parsed[key]).forEach((domain) => {
                            const sec = Number(parsed[key][domain]);
                            const normalizedDomain = String(domain || "").trim().toLowerCase();
                            const isValidDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(normalizedDomain)
                                && normalizedDomain.length <= 255;
                            if (isValidDomain && Number.isFinite(sec) && sec > 0) {
                                cleanDay[normalizedDomain] = Math.floor(sec);
                            }
                        });
                        if (Object.keys(cleanDay).length > 0) {
                            data[key] = cleanDay;
                        }
                    }
                });
                if (Object.keys(data).length === 0) {
                    showToast(getI18nMsg("toastTrackerImportError", "Greška pri uvozu tracker podataka!"), "error");
                    return;
                }
                const index = Object.keys(data);
                chrome.storage.local.set({ ...data, tracker_index: index }, () => {
                    chrome.runtime.sendMessage({ action: "tracker_clear_cache" }).catch(() => { });
                    invalidateTrackerCache();
                    renderStats();
                    showToast(getI18nMsg("toastTrackerImported", "Tracker podaci su uspešno uvezeni!"), "success");
                });
            } catch {
                showToast(getI18nMsg("toastTrackerImportError", "Greška pri uvozu tracker podataka!"), "error");
            }
        };
        reader.readAsText(file);
    });

    document.getElementById("importTrackerBtn")?.addEventListener("click", () => {
        trackEvent("tracker_import_open");
        trackerFileInput.click();
    });
}
