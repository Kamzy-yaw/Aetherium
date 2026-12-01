"use strict";

// AETHERIUM NIGHT CYCLE CONTROLLER
// Chat controls: .night / .day / .timecycle / .timecycle status

const AETHERIUM_NIGHT_MODE_KEY = "aetherium-night-mode";

function aetheriumSetNightMode(mode) {
    Core.settings.put(AETHERIUM_NIGHT_MODE_KEY, mode);

    // Lighting must be enabled for Drawf.light to be visible. Manual night
    // and auto mode enable it for the current local rules when in a game.
    if (mode !== "day" && Vars.state != null && Vars.state.isGame() && Vars.state.rules != null) {
        Vars.state.rules.lighting = true;
    }

    var label = mode === "night" ? "FORCED NIGHT" : (mode === "day" ? "FORCED DAY" : "AUTO DAY/NIGHT");
    if (Vars.ui != null && Vars.ui.hudfrag != null) {
        Vars.ui.hudfrag.showToast("[orange][AETHERIUM][] " + label);
    }
}

function aetheriumNightModeStatus() {
    var mode = Core.settings.getString(AETHERIUM_NIGHT_MODE_KEY, "auto");
    if (Vars.ui != null && Vars.ui.hudfrag != null) {
        Vars.ui.hudfrag.showToast("[orange][AETHERIUM][] Mode: " + mode.toUpperCase() + " | Auto cycle: 8 min");
    }
}

if (Core.settings.getString(AETHERIUM_NIGHT_MODE_KEY, null) == null) {
    Core.settings.put(AETHERIUM_NIGHT_MODE_KEY, "auto");
}

Events.on(EventType.ClientChatEvent, event => {
    if (event == null || event.message == null) return;

    var command = String(event.message).trim().toLowerCase();
    if (command === ".night" || command === "/night") {
        aetheriumSetNightMode("night");
    } else if (command === ".day" || command === "/day") {
        aetheriumSetNightMode("day");
    } else if (command === ".timecycle" || command === "/timecycle") {
        aetheriumSetNightMode("auto");
    } else if (command === ".timecycle status" || command === "/timecycle status") {
        aetheriumNightModeStatus();
    }
});

print("[AETHERIUM] Night cycle controller loaded.");
