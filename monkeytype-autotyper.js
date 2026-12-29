// ==UserScript==
// @name         Monkeytype Auto-Typer
// @namespace    monkeytype
// @version      1.2
// @description  Tampermonkey auto-typing script for Monkeytype with human-like keystroke timing.
// @author       executed
// @license      MIT
// @match        https://monkeytype.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  const DEFAULT_SETTINGS = {
    targetWpm: 200,
    calibration: 1.15,
    errorRate: 0,
    thinkChance: 0.04,
    holdMean: 55,
    holdSd: 12,
    pauseMean: 160,
    pauseSd: 60,
  };

  let settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem("mtat_settings");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        for (const key of Object.keys(DEFAULT_SETTINGS)) {
          const v = parseFloat(parsed[key]);
          if (Number.isFinite(v)) settings[key] = v;
        }
      }
    }
  } catch (_) {}

  function saveSettings() {
    try {
      localStorage.setItem("mtat_settings", JSON.stringify(settings));
    } catch (_) {}
  }

  function msPerChar() {
    return 60000 / (settings.targetWpm * settings.calibration * 5);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
  const isDone = (l) =>
    l.classList.contains("correct") || l.classList.contains("incorrect");
  const activeWord = () => document.querySelector(".word.active");
  const lettersOf = (w) => Array.from(w.querySelectorAll("letter"));

  const gauss = (mean, sd) => {
    let u = 0,
      v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  const CODES = {
    " ": "Space",
    "-": "Minus",
    "=": "Equal",
    "[": "BracketLeft",
    "]": "BracketRight",
    "\\": "Backslash",
    ";": "Semicolon",
    "'": "Quote",
    "`": "Backquote",
    ",": "Comma",
    ".": "Period",
    "/": "Slash",
    "!": "Digit1",
    "@": "Digit2",
    "#": "Digit3",
    $: "Digit4",
    "%": "Digit5",
    "^": "Digit6",
    "&": "Digit7",
    "*": "Digit8",
    "(": "Digit9",
    ")": "Digit0",
    _: "Minus",
    "+": "Equal",
    "{": "BracketLeft",
    "}": "BracketRight",
    "|": "Backslash",
    ":": "Semicolon",
    '"': "Quote",
    "<": "Comma",
    ">": "Period",
    "?": "Slash",
    "~": "Backquote",
    Backspace: "Backspace",
  };
  const SHIFTED = '!@#$%^&*()_+{}|:"<>?~';
  const codeFor = (ch) =>
    CODES[ch] ||
    (/[a-z]/i.test(ch)
      ? "Key" + ch.toUpperCase()
      : /[0-9]/.test(ch)
        ? "Digit" + ch
        : "NoCode");

  // ---- Mode & state ----
  let mode = "manual";
  try {
    const stored = localStorage.getItem("mtat_mode");
    if (stored === "manual" || stored === "auto") mode = stored;
  } catch (_) {}
  let enabled = mode === "auto";
  let el = null;
  let panel = null;

  function saveMode() {
    try {
      localStorage.setItem("mtat_mode", mode);
    } catch (_) {}
  }

  function findInput() {
    const sels = [
      "#wordsInput",
      "textarea#wordsInput",
      ".words-input",
      "textarea",
      "input",
    ];
    for (const s of sels) {
      const e = document.querySelector(s);
      if (e) return e;
    }
    return document.activeElement || document.body;
  }

  function focused() {
    if (!el || !el.isConnected) el = findInput();
    if (document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch (_) {}
    }
    return el;
  }

  function mkKey(type, ch) {
    const kc =
      ch === " " ? 32 : ch === "Backspace" ? 8 : ch.toUpperCase().charCodeAt(0);
    const ev = new KeyboardEvent(type, {
      key: ch,
      code: codeFor(ch),
      bubbles: true,
      cancelable: true,
      composed: true,
      shiftKey: SHIFTED.includes(ch) || ch !== ch.toLowerCase(),
    });
    try {
      Object.defineProperty(ev, "keyCode", { get: () => kc });
      Object.defineProperty(ev, "which", { get: () => kc });
    } catch (_) {}
    return ev;
  }

  function holdDuration() {
    return Math.max(25, gauss(settings.holdMean, settings.holdSd));
  }

  function spacingDelay(prevChar, nextChar) {
    const base = Math.max(8, msPerChar() - settings.holdMean);
    let delay = gauss(base, base * 0.4);
    if (nextChar === " " || /[.,;:!?'"\-]/.test(prevChar || "")) delay *= 1.25;
    if (
      prevChar &&
      nextChar &&
      /th|he|in|er|an|re|on|at|en|nd|ti|es|or|te|of|ed|is|it|al|ar|st|to|nt|ng|se|ha|as|ou|io|le|ve|co|me|de|hi|ri|ro|ic|ne|ea|ra|ce|li|ch|ll|be|ma|si|om|ur/.test(
        prevChar + nextChar,
      )
    )
      delay *= 0.8;
    if (Math.random() < settings.thinkChance)
      delay += Math.max(40, gauss(settings.pauseMean, settings.pauseSd));
    return Math.max(8, delay);
  }

  async function press(ch, lastChar) {
    const t = focused();
    if (!t || !t.isConnected) return;
    const hold = holdDuration();
    const gap = spacingDelay(lastChar, ch);

    const kd = mkKey("keydown", ch);
    t.dispatchEvent(kd);

    if (!kd.defaultPrevented) {
      if (ch === "Backspace") {
        if (typeof t.value === "string" && t.value.length) {
          t.value = t.value.slice(0, -1);
          t.dispatchEvent(
            new InputEvent("input", {
              inputType: "deleteContentBackward",
              data: null,
              bubbles: true,
              composed: true,
            }),
          );
        }
      } else {
        const be = new InputEvent("beforeinput", {
          inputType: "insertText",
          data: ch,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        t.dispatchEvent(be);
        if (!be.defaultPrevented && typeof t.value === "string") {
          t.value += ch;
          t.dispatchEvent(
            new InputEvent("input", {
              inputType: "insertText",
              data: ch,
              bubbles: true,
              composed: true,
            }),
          );
        }
      }
    }

    await sleep(hold);
    t.dispatchEvent(mkKey("keyup", ch));
    await sleep(gap);
  }

  const NEIGHBORS = {
    a: "sqwz",
    b: "vghn",
    c: "xdfv",
    d: "sfrce",
    e: "wrsdf",
    f: "dgrte",
    g: "fhtyb",
    h: "gjuyv",
    i: "uojkh",
    j: "hkui",
    k: "jlio",
    l: "kop",
    m: "njk",
    n: "bhjm",
    o: "ipkl",
    p: "ol",
    q: "wa",
    r: "etdf",
    s: "adwxz",
    t: "rygf",
    u: "yijk",
    v: "cbgf",
    w: "qeas",
    x: "zcsd",
    y: "tuhg",
    z: "asx",
  };

  function typoFor(ch) {
    const n = NEIGHBORS[ch.toLowerCase()];
    if (!n) return "a";
    const pick = n[Math.floor(Math.random() * n.length)];
    return ch === ch.toUpperCase() && /[a-z]/i.test(ch)
      ? pick.toUpperCase()
      : pick;
  }

  async function typeChar(ch, lastChar) {
    if (!enabled) return;
    if (Math.random() < settings.errorRate && /[a-z]/i.test(ch)) {
      await press(typoFor(ch), lastChar);
      await sleep(Math.max(40, gauss(90, 30)));
      await press("Backspace", null);
      await sleep(Math.max(30, gauss(70, 25)));
    }
    await press(ch, lastChar);
  }

  async function run() {
    while (true) {
      if (!enabled) {
        await sleep(100);
        continue;
      }
      const w = activeWord();
      if (!w) {
        await sleep(120);
        continue;
      }

      const letters = lettersOf(w);
      let lastChar = null;
      for (let i = 0; i < letters.length; i++) {
        if (!enabled) break;
        const l = letters[i];
        if (isDone(l)) {
          lastChar = l.textContent;
          continue;
        }
        try {
          await typeChar(l.textContent, lastChar);
        } catch (e) {
          console.error("[auto-typer]", e);
        }
        lastChar = l.textContent;
      }

      if (enabled && activeWord() === w) {
        try {
          await typeChar(" ", lastChar);
        } catch (_) {}
      }
    }
  }

  // ---- UI ----
  function paint() {
    if (!panel) return;

    const header = panel.querySelector(".mtat-header");
    if (header) header.textContent = `Auto-Typer · ${settings.targetWpm} WPM`;

    const status = panel.querySelector(".mtat-status");
    if (status) {
      status.textContent = enabled ? "ON" : "OFF";
      status.style.background = enabled ? "#e2b714" : "#444";
      status.style.color = enabled ? "#111" : "#ddd";
    }

    const mBtn = panel.querySelector(".mtat-m");
    const aBtn = panel.querySelector(".mtat-a");
    if (mBtn) {
      mBtn.style.background = mode === "manual" ? "#e2b714" : "#2a2a2a";
      mBtn.style.color = mode === "manual" ? "#111" : "#ddd";
    }
    if (aBtn) {
      aBtn.style.background = mode === "auto" ? "#e2b714" : "#2a2a2a";
      aBtn.style.color = mode === "auto" ? "#111" : "#ddd";
    }
  }

  function setEnabled(v) {
    enabled = v;
    paint();
    if (enabled) {
      el = findInput();
      try {
        el.focus({ preventScroll: true });
      } catch (_) {}
    }
  }

  function setMode(m) {
    if (m !== "manual" && m !== "auto") return;
    mode = m;
    saveMode();
    setEnabled(mode === "auto");
  }

  function buildSettingRow(label, key, min, max, step) {
    const row = document.createElement("div");
    row.style.cssText =
      "display:flex;justify-content:space-between;align-items:center;gap:8px";

    const lbl = document.createElement("span");
    lbl.textContent = label;
    lbl.style.opacity = ".7";
    row.appendChild(lbl);

    const input = document.createElement("input");
    input.type = "number";
    input.dataset.key = key;
    input.value = settings[key];
    input.min = min;
    input.max = max;
    input.step = step;
    input.style.cssText =
      "width:70px;padding:3px 6px;border-radius:4px;border:1px solid #444;" +
      "background:#111;color:#eee;font:inherit;font-size:10px;text-align:right";
    input.addEventListener("change", () => {
      const v = parseFloat(input.value);
      if (Number.isFinite(v)) {
        settings[key] = Math.max(min, Math.min(max, v));
        saveSettings();
        paint();
      }
      input.value = settings[key];
    });
    row.appendChild(input);

    return row;
  }

  function buildSettingsSection() {
    const box = document.createElement("details");
    box.style.cssText = "margin-top:4px;font-size:11px";

    const summary = document.createElement("summary");
    summary.textContent = "Settings";
    summary.style.cssText =
      "cursor:pointer;padding:4px 0;opacity:.85;user-select:none";
    box.appendChild(summary);

    const body = document.createElement("div");
    body.style.cssText =
      "display:flex;flex-direction:column;gap:4px;padding-top:6px;border-top:1px solid #333";
    box.appendChild(body);

    const rows = [
      ["WPM", "targetWpm", 20, 500, 5],
      ["Calibration", "calibration", 0.5, 3, 0.05],
      ["Error rate", "errorRate", 0, 1, 0.05],
      ["Think chance", "thinkChance", 0, 1, 0.01],
      ["Hold mean", "holdMean", 20, 200, 5],
      ["Hold SD", "holdSd", 0, 100, 1],
      ["Pause mean", "pauseMean", 50, 1000, 10],
      ["Pause SD", "pauseSd", 0, 500, 5],
    ];
    for (const [label, key, min, max, step] of rows) {
      body.appendChild(buildSettingRow(label, key, min, max, step));
    }

    const resetBtn = document.createElement("button");
    resetBtn.textContent = "Reset defaults";
    resetBtn.style.cssText =
      "margin-top:6px;border:none;padding:5px 8px;border-radius:4px;cursor:pointer;" +
      "font:inherit;font-size:10px;background:#2a2a2a;color:#ddd";
    resetBtn.addEventListener("click", () => {
      settings = { ...DEFAULT_SETTINGS };
      saveSettings();
      panel.querySelectorAll("input[data-key]").forEach((inp) => {
        const k = inp.dataset.key;
        if (k in settings) inp.value = settings[k];
      });
      paint();
    });
    body.appendChild(resetBtn);

    const warn = document.createElement("div");
    warn.textContent =
      "⚠ WPM >130 on tests <120s may trigger Monkeytype key-timing bot check";
    warn.style.cssText =
      "font-size:10px;opacity:.6;padding-top:4px;line-height:1.3";
    body.appendChild(warn);

    return box;
  }

  function mount() {
    if (panel && panel.isConnected) return;

    panel = document.createElement("div");
    panel.style.cssText =
      "position:fixed;right:14px;bottom:14px;z-index:99999;" +
      "background:#1a1a1a;border:1px solid #333;border-radius:10px;" +
      "padding:10px;font:600 12px/1.2 system-ui,sans-serif;" +
      "color:#eee;box-shadow:0 4px 16px rgba(0,0,0,.5);" +
      "display:flex;flex-direction:column;gap:8px;" +
      "min-width:210px;user-select:none";

    const header = document.createElement("div");
    header.className = "mtat-header";
    header.style.cssText = "font-size:10px;opacity:.7;letter-spacing:.5px";
    panel.appendChild(header);

    const modeRow = document.createElement("div");
    modeRow.style.cssText = "display:flex;gap:4px";

    const mBtn = document.createElement("button");
    mBtn.className = "mtat-m";
    mBtn.textContent = "Manual";
    mBtn.title = "Manual: press Alt+S to start/stop";
    mBtn.style.cssText =
      "flex:1;border:none;padding:5px 8px;border-radius:5px;cursor:pointer;font:inherit;font-size:11px";
    mBtn.addEventListener("click", () => setMode("manual"));
    modeRow.appendChild(mBtn);

    const aBtn = document.createElement("button");
    aBtn.className = "mtat-a";
    aBtn.textContent = "Auto";
    aBtn.title = "Auto: types automatically";
    aBtn.style.cssText =
      "flex:1;border:none;padding:5px 8px;border-radius:5px;cursor:pointer;font:inherit;font-size:11px";
    aBtn.addEventListener("click", () => setMode("auto"));
    modeRow.appendChild(aBtn);

    panel.appendChild(modeRow);

    const statusRow = document.createElement("div");
    statusRow.style.cssText =
      "display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px";

    const label = document.createElement("span");
    label.textContent = "Status";
    label.style.opacity = ".7";
    statusRow.appendChild(label);

    const status = document.createElement("span");
    status.className = "mtat-status";
    status.style.cssText =
      "padding:2px 8px;border-radius:4px;font-size:10px;font-weight:700";
    statusRow.appendChild(status);

    panel.appendChild(statusRow);

    const toggleBtn = document.createElement("button");
    toggleBtn.className = "mtat-toggle";
    toggleBtn.textContent = "Toggle (Alt+S)";
    toggleBtn.style.cssText =
      "border:none;padding:6px 10px;border-radius:5px;cursor:pointer;font:inherit;" +
      "font-size:11px;background:#2a2a2a;color:#ddd";
    toggleBtn.addEventListener("click", () => setEnabled(!enabled));
    panel.appendChild(toggleBtn);

    panel.appendChild(buildSettingsSection());

    panel.addEventListener("mousedown", (e) => {
      if (e.target.closest("input, textarea, select, button, summary, details"))
        return;
      e.preventDefault();
    });
    document.body.appendChild(panel);
    paint();
  }

  setInterval(() => {
    if (document.body && (!panel || !panel.isConnected)) mount();
  }, 500);

  window.autoTyper = {
    start: () => setEnabled(true),
    stop: () => setEnabled(false),
    toggle: () => setEnabled(!enabled),
    setMode,
    getMode: () => mode,
    isRunning: () => enabled,
    getSettings: () => ({ ...settings }),
    setSetting: (k, v) => {
      if (k in DEFAULT_SETTINGS && Number.isFinite(parseFloat(v))) {
        settings[k] = parseFloat(v);
        saveSettings();
        paint();
      }
    },
  };

  document.addEventListener(
    "keydown",
    (e) => {
      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        !e.metaKey &&
        e.code === "KeyS"
      ) {
        e.preventDefault();
        e.stopPropagation();
        setEnabled(!enabled);
      }
    },
    true,
  );

  run();
})();
