"use strict";

// ==========================================================
// AETHERIUM - MONO T1 SUPPORT HOLOGRAM
// Compact overhead projection + health-reactive mint glow.
// Mindustry v8 / Build 160
//
// Sprite atlas name: aetherium-mono-t1-holo
// ==========================================================

var AFX = require("aetherium-fx");

// -------------------- CONFIG --------------------

// Smaller, overhead projection. It is NOT attached to the cockpit/front.
var MONO_HOLO_SIZE = 4.9;

var MONO_SPAWN_DURATION = 42;
var MONO_SPAWN_START_SCALE = 0.025;

var MONO_MINT = Color.valueOf("78ffc0");
var MONO_MINT_BRIGHT = Color.valueOf("d8ffeb");
var MONO_WARN_GREEN = Color.valueOf("58c98a");
var MONO_CRIT_GREEN = Color.valueOf("174f35");

var MONO_DEATH_TIMING = {
    hold: 8,
    collapse: 16,
    flash: 4,
    burst: 42
};

// -------------------- STATE --------------------

var monoHoloRegion = null;
var monoSpawnTimes = Object.create(null);
var monoVisualStates = Object.create(null);
var monoAttached = false;

// -------------------- HELPERS --------------------

function monoEaseOut(p) {
    p = Mathf.clamp(p);
    return 1 - Math.pow(1 - p, 3);
}

function monoSpriteReady() {
    return monoHoloRegion != null && monoHoloRegion.found();
}

function monoHoloPosition(unit) {
    // Exact unit-center anchor: no cockpit/front/side offset.
    // Elevation is applied symmetrically as the unit rises/falls.
    var elevation = unit.elevation == null ? 0 : unit.elevation;
    return {
        x: unit.x,
        y: unit.y + elevation * 0.65,
        rotation: (unit.rotation == null ? 0 : unit.rotation) - 90
    };
}

// -------------------- SPAWN IGNITION --------------------

var monoSpawnEffect = new Effect(MONO_SPAWN_DURATION, 36, function(e) {
    var p = Mathf.clamp(e.fin());
    var out = monoEaseOut(p);
    var fade = 1 - p;

    Draw.z(Layer.effect + 0.02);

    Draw.color(MONO_MINT);
    Draw.alpha(0.48 * fade);
    Lines.stroke(0.75 + 1.0 * fade);
    Lines.circle(e.x, e.y, 1.2 + out * 9.0);

    Draw.color(MONO_MINT_BRIGHT);
    Draw.alpha(0.68 * fade);
    Lines.stroke(0.4 + 0.5 * fade);
    Lines.circle(e.x, e.y, 0.7 + out * 5.8);

    for (var i = 0; i < 10; i++) {
        var angle = i * 36 + 18;
        var travel = out * (5.0 + (i % 3) * 1.1);
        var sx = e.x + Angles.trnsx(angle, travel, 0);
        var sy = e.y + Angles.trnsy(angle, travel, 0);
        var inner = 0.55 + (i % 2) * 0.25;
        var outer = 1.2 + (i % 3) * 0.35;

        Draw.color(MONO_MINT_BRIGHT);
        Draw.alpha(fade * 0.82);
        Lines.stroke(0.35 + fade * 0.28);
        Lines.line(
            sx - Angles.trnsx(angle, inner, 0),
            sy - Angles.trnsy(angle, inner, 0),
            sx + Angles.trnsx(angle, outer, 0),
            sy + Angles.trnsy(angle, outer, 0)
        );
        Fill.circle(sx, sy, 0.16 + fade * 0.12);
    }

    Draw.color(MONO_MINT);
    Draw.alpha(0.15 * fade);
    Fill.circle(e.x, e.y, 1.5 + out * 3.0);

    try {
        Drawf.light(e.x, e.y, 24 * out + 2, MONO_MINT, 0.48 * fade);
    } catch (err) {
        // Optional lighting must never interrupt rendering.
    }

    Draw.reset();
});

// -------------------- SHARED DEATH FX --------------------

var MONO_FX = {
    id: "mono-t1",
    type: UnitTypes.mono,

    glow: MONO_MINT,
    baseTint: Color.white,
    warnTint: MONO_WARN_GREEN,
    critTint: MONO_CRIT_GREEN,
    deathTint: MONO_MINT_BRIGHT,
    accent: MONO_MINT,

    intensity: 0.82,
    flickerSpeed: 1.18,
    flickerDepth: 1.12,

    radius: MONO_HOLO_SIZE * 0.48,
    initialFlashRadius: MONO_HOLO_SIZE * 0.38,
    maxExplosionRadius: MONO_HOLO_SIZE * 1.28,
    particleTravel: MONO_HOLO_SIZE * 1.00,
    sphereRadius: MONO_HOLO_SIZE * 0.54,
    haloRadius: MONO_HOLO_SIZE * 1.08,
    shockwaveRadius: MONO_HOLO_SIZE * 1.12,
    lightRadius: 30,

    initialFlashDuration: 3,
    timing: MONO_DEATH_TIMING,
    rays: 12,
    sparks: 16,
    shockwaves: 2,

    snapshots: monoVisualStates,
    spawnTimes: monoSpawnTimes,

    rotationOf: function(snap) {
        return snap.rotation == null ? 0 : snap.rotation;
    },

    makeFallback: function(unit, spawnTime) {
        var pos = monoHoloPosition(unit);
        var spawnScale = 1;

        if (spawnTime !== undefined) {
            var p = Mathf.clamp((Time.time - spawnTime) / MONO_SPAWN_DURATION);
            spawnScale = MONO_SPAWN_START_SCALE +
                (1 - MONO_SPAWN_START_SCALE) * monoEaseOut(p);
        }

        return {
            x: pos.x,
            y: pos.y,
            time: Time.time,
            rotation: pos.rotation,
            spawnScale: spawnScale,
            hpTint: new Color().set(Color.white),
            glowAlpha: 0.34,
            glowScale: 1.16
        };
    },

    onFinalize: function(snap) {
        snap.glowAlpha = Math.max(snap.glowAlpha || 0, 0.54);
        snap.glowScale = Math.max(snap.glowScale || 1, 1.24);
    }
};

AFX.register(MONO_FX);

// -------------------- LOAD SPRITE --------------------

function monoLoadSprite() {
    monoHoloRegion = Core.atlas.find("aetherium-mono-t1-holo");

    if (!monoSpriteReady()) {
        print("[AETHERIUM] ERROR: Mono T1 hologram sprite missing: aetherium-mono-t1-holo");
        return;
    }

    if (!monoAttached && UnitTypes.mono != null && UnitTypes.mono.abilities != null) {
        UnitTypes.mono.abilities.add(monoT1Hologram);
        monoAttached = true;
        print("[AETHERIUM] Mono T1 health-reactive hologram registered.");
    }
}

Events.on(ClientLoadEvent, monoLoadSprite);

// -------------------- COSMETIC ABILITY --------------------

var monoT1Hologram = extend(Ability, {
    display: false,

    draw: function(unit) {
        if (unit == null || !unit.isAdded()) return;
        if (Vars.player == null || unit.team !== Vars.player.team()) return;
        if (unit.type !== UnitTypes.mono || !monoSpriteReady()) return;

        var key = String(unit.id);
        var pos = monoHoloPosition(unit);

        // One-shot spawn ignition.
        if (monoSpawnTimes[key] === undefined) {
            monoSpawnTimes[key] = Time.time;
            monoSpawnEffect.at(pos.x, pos.y, 0, MONO_MINT);
        }

        var elapsed = Time.time - monoSpawnTimes[key];
        var spawnP = Mathf.clamp(elapsed / MONO_SPAWN_DURATION);
        var spawnEase = monoEaseOut(spawnP);
        var spawnScale = MONO_SPAWN_START_SCALE +
            (1 - MONO_SPAWN_START_SCALE) * spawnEase;
        var spawnAlpha = spawnEase;

        // Shared AFX health controller: low HP means faster/deeper flicker
        // and a continuous mint -> dark-green colour shift.
        var hs = AFX.health(unit, MONO_FX);
        var hpTint = AFX.tint(hs, MONO_FX);
        var glowColor = AFX.glow(hs, MONO_FX);
        var fGlow = AFX.flicker(hs, 0);
        var fCore = AFX.flicker(hs, 1);
        var fBloom = AFX.flicker(hs, 2);
        var lightFlicker = AFX.flicker(hs, 97);

        var scale = spawnScale * hs.wobble * AFX.unitScale(unit, MONO_FX);
        var w = MONO_HOLO_SIZE * scale;
        var h = w * monoHoloRegion.height / Math.max(monoHoloRegion.width, 1);

        // Save the exact last frame for the shared AFX death sequence.
        var snap = monoVisualStates[key];
        if (snap == null) snap = monoVisualStates[key] = {};
        snap.x = pos.x;
        snap.y = pos.y;
        snap.time = Time.time;
        snap.rotation = pos.rotation;
        snap.spawnScale = scale;
        snap.hpTint = new Color().set(hpTint);
        snap.glowAlpha = 0.34 * fGlow;
        snap.glowScale = 1.16;

        // Restrained bloom capture; detailed artwork remains on flyingUnit.
        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, function() {
                try {
                    Draw.color(Color.white);
                    Draw.alpha(0.075 * spawnAlpha * fBloom);
                    Draw.rect(monoHoloRegion, pos.x, pos.y,
                        w * 1.04, h * 1.04, pos.rotation);
                } finally {
                    Draw.reset();
                }
            });
        }

        Draw.draw(Layer.flyingUnit + 0.025, function() {
            try {
                // Broad soft underglow.
                Draw.color(glowColor);
                Draw.alpha(0.19 * spawnAlpha * fGlow);
                Draw.rect(monoHoloRegion, pos.x, pos.y,
                    w * 1.30, h * 1.30, pos.rotation);

                // Tighter glow keeps the thick neon stroke readable.
                Draw.color(glowColor);
                Draw.alpha(0.27 * spawnAlpha * fBloom);
                Draw.rect(monoHoloRegion, pos.x, pos.y,
                    w * 1.12, h * 1.12, pos.rotation);

                // Crisp line-art pass, tinted by the shared health controller.
                Draw.color(hpTint);
                Draw.alpha(0.94 * spawnAlpha * fCore);
                Draw.rect(monoHoloRegion, pos.x, pos.y,
                    w, h, pos.rotation);

                // Local lighting follows the same health tint and flicker.
                if (!Vars.headless && Vars.state != null &&
                    Vars.state.rules != null && Vars.state.rules.lighting === true) {
                    Drawf.light(pos.x, pos.y, 16,
                        glowColor, 0.19 * spawnAlpha * lightFlicker);
                }
            } finally {
                Draw.reset();
            }
        });
    }
});

print("[AETHERIUM] Mono T1 hologram script loaded.");
