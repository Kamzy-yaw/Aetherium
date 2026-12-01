"use strict";

// AETHERIUM — ECLIPSE T5
// Independent celestial orbit renderer. Sprite art is loaded from Eclipse-Sprites;
// the singularity uses the supplied opaque core sprite and is never health-flickered.
var AFX = require("aetherium-fx");

var ECLIPSE_HALO = 56;
var ECLIPSE_CORE_SIZE = 35;
var ECLIPSE_HOLO_OFFSET = -6;
var ECLIPSE_SPAWN_TICKS = 90;
var ECLIPSE_DEATH_HOLD = 12;
var ECLIPSE_DEATH_COLLAPSE = 24;
var ECLIPSE_DEATH_FLASH = 7;
var ECLIPSE_DEATH_BURST = 72;
var ECLIPSE_DEATH_DURATION = ECLIPSE_DEATH_HOLD + ECLIPSE_DEATH_COLLAPSE + ECLIPSE_DEATH_FLASH + ECLIPSE_DEATH_BURST;

// Mindustry's positive sprite rotation is counter-clockwise: inner ring is clockwise.
var ECLIPSE_INNER_SPEED = -0.25;
var ECLIPSE_OUTER_SPEED = 0.13;
var ECLIPSE_STAR_SPEED = 0.035;
var ECLIPSE_CRYSTAL_SPEED = -0.047;
var ECLIPSE_DIAMOND_SPEED = 0.082;
var ECLIPSE_SHARD_SPEED = -0.061;
var ECLIPSE_MICRO_SPEED = 0.11;
var ECLIPSE_STAR_DIRECTIONS = [90, 0, -90, 180];
var ECLIPSE_STAR_NAMES = ["eclipse-star-top", "eclipse-star-right", "eclipse-star-bottom", "eclipse-star-left"];
var ECLIPSE_COLORS = {
    glow: Color.valueOf("ff8d32"),
    energy: Color.valueOf("ffb04b"),
    white: Color.white,
    death: Color.valueOf("ff542b")
};

var ECLIPSE_SPRITE_NAMES = [
    "eclipse-core", "eclipse-inner-ring", "eclipse-outer-ring",
    "eclipse-star-top", "eclipse-star-right", "eclipse-star-bottom", "eclipse-star-left",
    "eclipse-crystal-long-01", "eclipse-crystal-long-02",
    "eclipse-crystal-long-03", "eclipse-crystal-long-04", "eclipse-crystal-long-05",
    "eclipse-crystal-long-06", "eclipse-crystal-long-07", "eclipse-crystal-long-08",
    "eclipse-crystal-small-01", "eclipse-crystal-small-02",
    "eclipse-diamond-medium-01", "eclipse-diamond-medium-02", "eclipse-diamond-medium-03", "eclipse-diamond-medium-04",
    "eclipse-diamond-outline-01", "eclipse-diamond-small-01", "eclipse-diamond-small-02",
    "eclipse-diamond-small-03", "eclipse-diamond-small-04",
    "eclipse-faceted-shard-01", "eclipse-faceted-shard-02", "eclipse-faceted-shard-03",
    "eclipse-faceted-shard-04", "eclipse-faceted-shard-05", "eclipse-faceted-shard-06",
    "eclipse-faceted-shard-07", "eclipse-faceted-shard-08", "eclipse-faceted-shard-09",
    "eclipse-faceted-shard-10", "eclipse-faceted-shard-11", "eclipse-faceted-shard-12",
    "eclipse-fragment-01", "eclipse-glint-01", "eclipse-glint-02", "eclipse-glint-03", "eclipse-glint-04",
    "eclipse-micro-chip-01", "eclipse-micro-chip-02", "eclipse-micro-chip-03", "eclipse-micro-chip-04",
    "eclipse-orbit-diamond-01", "eclipse-orbit-diamond-02", "eclipse-orbit-diamond-03", "eclipse-orbit-diamond-04",
    "eclipse-orbit-diamond-05", "eclipse-orbit-diamond-06", "eclipse-orbit-diamond-07", "eclipse-orbit-diamond-08",
    "eclipse-shard-01", "eclipse-shard-02", "eclipse-spark-01", "eclipse-spark-02"
];
var ECLIPSE_REQUIRED = [
    "eclipse-core", "eclipse-inner-ring", "eclipse-outer-ring",
    "eclipse-star-top", "eclipse-star-right", "eclipse-star-bottom", "eclipse-star-left"
];
var eclipseRegions = Object.create(null);
var eclipseSpawnTimes = Object.create(null);
var eclipseVisualStates = Object.create(null);
var eclipseReady = false;
var eclipseAttached = false;
var eclipseFlickerState = null;
var eclipseFlickerIndex = 0;

function eclipseFind(name) {
    var region = Core.atlas.find("aetherium-" + name);
    if (region == null || !region.found()) region = Core.atlas.find(name);
    return region;
}
function eclipseRegion(name) {
    var region = eclipseRegions[name];
    if (region == null || !region.found()) {
        region = eclipseFind(name);
        eclipseRegions[name] = region;
    }
    return region;
}
function eclipseLoadSprites() {
    var missingRequired = [];
    var missingOptional = 0;
    for (var i = 0; i < ECLIPSE_SPRITE_NAMES.length; i++) {
        var name = ECLIPSE_SPRITE_NAMES[i];
        var region = eclipseFind(name);
        eclipseRegions[name] = region;
        if (region == null || !region.found()) {
            var required = false;
            for (var j = 0; j < ECLIPSE_REQUIRED.length; j++) if (ECLIPSE_REQUIRED[j] === name) required = true;
            if (required) missingRequired.push(name);
            else { missingOptional++; print("[AETHERIUM] Eclipse optional sprite missing; skipping: " + name); }
        }
    }
    if (missingRequired.length > 0) {
        print("[AETHERIUM] ERROR: Eclipse T5 cosmetic disabled; required sprites missing: " + missingRequired.join(", "));
        eclipseReady = false;
        return;
    }
    eclipseReady = true;
    print("[AETHERIUM] Eclipse T5 sprite manifest checked: " + ECLIPSE_SPRITE_NAMES.length + " names; optional missing=" + missingOptional);
    if (!eclipseAttached && UnitTypes.eclipse != null && UnitTypes.eclipse.abilities != null) {
        UnitTypes.eclipse.abilities.add(eclipseT5Cosmetic);
        eclipseAttached = true;
        print("[AETHERIUM] Eclipse T5 grand orbital cosmetic registered.");
    }
}
Events.on(ClientLoadEvent, eclipseLoadSprites);

function eclipseNightFactor() {
    var mode = Core.settings.getString("aetherium-night-mode", "auto");
    if (mode === "night") return 1;
    if (mode === "day") return 0;
    var phase = (Time.time % 28800) / 28800;
    if (phase >= 0.45 && phase < 0.55) {
        var dusk = (phase - 0.45) / 0.10;
        return Mathf.clamp(dusk * dusk * (3 - 2 * dusk));
    }
    if (phase >= 0.55 && phase < 0.95) return 1;
    if (phase >= 0.95) {
        var dawn = (phase - 0.95) / 0.05;
        return Mathf.clamp(1 - dawn * dawn * (3 - 2 * dawn));
    }
    return 0;
}
function eclipseNightGlow(x, y, alpha, color) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null || Vars.state.rules.lighting !== true) return;
    var strength = Mathf.clamp(alpha) * eclipseNightFactor();
    if (strength <= 0.001) return;
    try { Drawf.light(x, y, Vars.tilesize * 36, color == null ? ECLIPSE_COLORS.glow : color, strength * 0.78); } catch (e) {}
}

function eclipseDraw(name, x, y, width, height, rotation, alpha, tint, noFlicker) {
    var region = eclipseRegion(name);
    if (region == null || !region.found() || alpha <= 0.001) return;
    if (!noFlicker && eclipseFlickerState != null) {
        alpha *= AFX.flicker(eclipseFlickerState, eclipseFlickerIndex++);
        if (alpha <= 0.001) return;
    }
    Draw.color(tint == null ? Color.white : tint);
    Draw.alpha(Mathf.clamp(alpha));
    Draw.rect(region, x, y, width, height, rotation);
}
function eclipseDrawBox(name, x, y, box, rotation, alpha, tint, noFlicker) {
    var region = eclipseRegion(name);
    if (region == null || !region.found()) return;
    // Fit the original silhouette into a square without changing its aspect ratio.
    var rw = region.width;
    var rh = region.height;
    if (rw <= 0 || rh <= 0) return;
    var width = box;
    var height = box;
    if (rw > rh) height = box * rh / rw;
    else width = box * rw / rh;
    eclipseDraw(name, x, y, width, height, rotation, alpha, tint, noFlicker);
}
function eclipseEase(p) { p = Mathf.clamp(p); return p * p * (3 - 2 * p); }
function eclipseOut(p) { p = Mathf.clamp(p); return 1 - Math.pow(1 - p, 3); }

// Render one orbital assembly. Scale/alpha affect orbiting material only; the
// core is explicitly rendered separately at its constant, opaque idle size.
function eclipseDrawAssembly(x, y, t, bodyScale, alpha, tint, mode, progress, burstFade) {
    var collapse = mode === 1 ? eclipseEase(progress) : 0;
    var launch = mode === 2 ? eclipseOut(progress) : 0;
    var orbitScale = bodyScale;
    var layerAlpha = alpha;
    var explosion = mode === 2;
    if (mode === 1) { orbitScale *= 1 - 0.94 * collapse; layerAlpha *= 1 - 0.14 * collapse; }
    if (explosion) { orbitScale *= 0.10 + launch * 1.95; layerAlpha *= burstFade; }

    var innerRot = t * ECLIPSE_INNER_SPEED;
    var outerRot = t * ECLIPSE_OUTER_SPEED;
    eclipseDraw("eclipse-outer-ring", x, y, ECLIPSE_HALO * orbitScale, ECLIPSE_HALO * orbitScale,
        outerRot, layerAlpha * 0.95, tint, false);
    // Keep the outer ring in the back layer. The inner ring is intentionally
    // rendered above decorative material near the end of this function.

    // Four prominent 3D crystals, each with its own phase and slow procession.
    for (var c = 0; c < 4; c++) {
        var ca = t * ECLIPSE_CRYSTAL_SPEED + c * 90 + 45;
        var cr = ECLIPSE_HALO * 0.48 * orbitScale;
        if (mode === 1) cr *= 1 - 0.9 * collapse;
        if (explosion) cr += launch * (10 + c * 2.4);
        eclipseDrawBox("eclipse-crystal-long-0" + (c + 1),
            x + Angles.trnsx(ca, cr, 0), y + Angles.trnsy(ca, cr, 0),
            ECLIPSE_HALO * 0.25 * orbitScale, ca - 90 + t * 0.012,
            layerAlpha * 0.88, tint, false);
    }

    // Additional long crystal variations appear on a wider, slower orbit.
    for (var lc = 4; lc < 8; lc++) {
        var li = lc - 4;
        var la = t * (ECLIPSE_CRYSTAL_SPEED * 0.62) + li * 90 + 22;
        var lr = ECLIPSE_HALO * (0.61 + (li % 2) * 0.045) * orbitScale;
        if (mode === 1) lr *= 1 - 0.88 * collapse;
        if (explosion) lr += launch * (16 + li * 2.8);
        eclipseDrawBox("eclipse-crystal-long-0" + (lc + 1),
            x + Angles.trnsx(la, lr, 0), y + Angles.trnsy(la, lr, 0),
            ECLIPSE_HALO * 0.18 * orbitScale, la - 90 - t * 0.009,
            layerAlpha * 0.72, tint, false);
    }

    // Diamonds, shards, chips and glints use fixed, staggered phases and remain restrained.
    for (var d = 0; d < 8; d++) {
        var da = t * ECLIPSE_DIAMOND_SPEED + d * 45 + 18;
        var dr = ECLIPSE_HALO * (0.43 + (d % 4) * 0.047) * orbitScale;
        if (mode === 1) dr *= 1 - 0.91 * collapse;
        if (explosion) dr += launch * (12 + (d % 3) * 3.5);
        var diamond = "eclipse-orbit-diamond-0" + (d + 1);
        eclipseDrawBox(diamond, x + Angles.trnsx(da, dr, 0), y + Angles.trnsy(da, dr, 0),
            ECLIPSE_HALO * (0.12 + (d % 3) * 0.012) * orbitScale, da + t * (0.03 + d * 0.001), layerAlpha * 0.86, tint, false);
    }
    for (var m = 0; m < 4; m++) {
        var ma = -t * 0.037 + m * 90 + 12;
        var mr = ECLIPSE_HALO * 0.69 * orbitScale;
        if (mode === 1) mr *= 1 - 0.92 * collapse;
        if (explosion) mr += launch * (18 + m * 2);
        eclipseDrawBox("eclipse-diamond-medium-0" + (m + 1),
            x + Angles.trnsx(ma, mr, 0), y + Angles.trnsy(ma, mr, 0),
            ECLIPSE_HALO * 0.115 * orbitScale, ma + t * 0.025,
            layerAlpha * 0.82, tint, false);
    }
    for (var f = 0; f < 12; f++) {
        var fa = t * ECLIPSE_SHARD_SPEED + f * 30 + (f % 3) * 7;
        var fr = ECLIPSE_HALO * (0.64 + (f % 4) * 0.048) * orbitScale;
        if (mode === 1) fr *= 1 - 0.93 * collapse;
        if (explosion) fr += launch * (21 + (f % 4) * 3.7);
        eclipseDrawBox("eclipse-faceted-shard-" + (f < 9 ? "0" : "") + (f + 1),
            x + Angles.trnsx(fa, fr, 0), y + Angles.trnsy(fa, fr, 0),
            ECLIPSE_HALO * 0.09 * orbitScale, fa + t * 0.021,
            layerAlpha * 0.70, tint, false);
    }
    for (var g = 0; g < 4; g++) {
        var ga = t * 0.026 + g * 90 + 34;
        var gr = ECLIPSE_HALO * 0.78 * orbitScale;
        if (mode === 1) gr *= 1 - 0.93 * collapse;
        if (explosion) gr += launch * (24 + g * 3);
        eclipseDrawBox("eclipse-glint-0" + (g + 1), x + Angles.trnsx(ga, gr, 0), y + Angles.trnsy(ga, gr, 0),
            ECLIPSE_HALO * 0.07 * orbitScale, ga, layerAlpha * 0.62, tint, false);
    }
    for (var q = 0; q < 4; q++) {
        var qa = t * ECLIPSE_MICRO_SPEED + q * 90 + 10;
        var qr = ECLIPSE_HALO * 0.81 * orbitScale;
        if (mode === 1) qr *= 1 - 0.94 * collapse;
        if (explosion) qr += launch * (27 + q * 3.5);
        eclipseDrawBox("eclipse-micro-chip-0" + (q + 1), x + Angles.trnsx(qa, qr, 0), y + Angles.trnsy(qa, qr, 0),
            ECLIPSE_HALO * 0.058 * orbitScale, qa + t * 0.018, layerAlpha * 0.62, tint, false);
    }
    // Original small crystals and spark pair; no artificial star replacements.
    for (var z = 0; z < 2; z++) {
        var za = -t * 0.052 + z * 180 + 45;
        var zr = ECLIPSE_HALO * 0.58 * orbitScale;
        if (mode === 1) zr *= 1 - 0.92 * collapse;
        if (explosion) zr += launch * (15 + z * 6);
        eclipseDrawBox("eclipse-crystal-small-0" + (z + 1), x + Angles.trnsx(za, zr, 0), y + Angles.trnsy(za, zr, 0),
            ECLIPSE_HALO * 0.13 * orbitScale, za - 90, layerAlpha * 0.74, tint, false);
    }
    for (var sp = 0; sp < 2; sp++) {
        var spa = t * 0.17 + sp * 180;
        var spr = ECLIPSE_HALO * 0.87 * orbitScale;
        if (mode === 1) spr *= 1 - 0.95 * collapse;
        if (explosion) spr += launch * (31 + sp * 6);
        eclipseDrawBox("eclipse-spark-0" + (sp + 1), x + Angles.trnsx(spa, spr, 0), y + Angles.trnsy(spa, spr, 0),
            ECLIPSE_HALO * 0.058 * orbitScale, spa + t * 0.03, layerAlpha * 0.58, tint, false);
    }
    if (eclipseRegion("eclipse-diamond-outline-01") != null && eclipseRegion("eclipse-diamond-outline-01").found()) {
        var oa = -t * 0.058 + 45;
        var or = ECLIPSE_HALO * 0.75 * orbitScale;
        if (mode === 1) or *= 1 - 0.92 * collapse;
        if (explosion) or += launch * 20;
        eclipseDrawBox("eclipse-diamond-outline-01", x + Angles.trnsx(oa, or, 0), y + Angles.trnsy(oa, or, 0),
            ECLIPSE_HALO * 0.105 * orbitScale, oa, layerAlpha * 0.66, tint, false);
    }
    if (eclipseRegion("eclipse-diamond-small-01") != null && eclipseRegion("eclipse-diamond-small-01").found()) {
        for (var sd = 0; sd < 4; sd++) {
            var sda = t * 0.095 + sd * 90 + 13;
            var sdr = ECLIPSE_HALO * (0.72 + (sd % 2) * 0.05) * orbitScale;
            if (mode === 1) sdr *= 1 - 0.93 * collapse;
            if (explosion) sdr += launch * (24 + sd * 2);
            eclipseDrawBox("eclipse-diamond-small-0" + (sd + 1), x + Angles.trnsx(sda, sdr, 0), y + Angles.trnsy(sda, sdr, 0),
                ECLIPSE_HALO * 0.068 * orbitScale, sda + t * 0.02, layerAlpha * 0.58, tint, false);
        }
    }
    eclipseDrawBox("eclipse-fragment-01", x + Angles.trnsx(t * -0.08, ECLIPSE_HALO * 0.71 * orbitScale, 0),
        y + Angles.trnsy(t * -0.08, ECLIPSE_HALO * 0.71 * orbitScale, 0), ECLIPSE_HALO * 0.06 * orbitScale,
        t * 0.12, layerAlpha * 0.60, tint, false);

    // Inner ring is now above the crowded middle details and large enough that
    // its segmented circumference sits outside the fixed black disk.
    var innerSize = ECLIPSE_HALO * 1.28 * orbitScale;
    eclipseDraw("eclipse-inner-ring", x, y, innerSize, innerSize, innerRot, layerAlpha, tint, false);

    // The four sprite files are already oriented top/right/bottom/left. Do not
    // rotate them into one another's orientations; only move their centers on
    // cardinal radial tracks. Their centers are outside the core's silhouette.
    for (var s = 0; s < 4; s++) {
        var wobble = Math.sin(t * ECLIPSE_STAR_SPEED + s * 1.5707963) * 0.65 * orbitScale;
        var radius = ECLIPSE_HALO * 0.50 * orbitScale + wobble;
        if (explosion) radius += launch * (8 + s * 1.2);
        if (mode === 1) radius *= 1 - 0.82 * collapse;
        var angle = ECLIPSE_STAR_DIRECTIONS[s];
        var sx = x + Angles.trnsx(angle, radius, 0);
        var sy = y + Angles.trnsy(angle, radius, 0);
        var starSize = ECLIPSE_HALO * 0.26 * orbitScale;
        var forward = s === 0 ? 1.07 : 1;
        eclipseDrawBox(ECLIPSE_STAR_NAMES[s], sx, sy, starSize * forward,
            0, layerAlpha * 0.98, tint, true);
    }
}

function eclipseDeathEffectDraw(e) {
    var elapsed = e.time;
    var snap = e.data || {};
    var time0 = snap.time === undefined ? e.rotation : snap.time;
    var scale = snap.spawnScale === undefined ? 1 : snap.spawnScale;
    var startAlpha = snap.spawnAlpha === undefined ? 1 : snap.spawnAlpha;
    var tint = snap.hpTint === undefined ? Color.white : snap.hpTint;
    var holdEnd = ECLIPSE_DEATH_HOLD;
    var collapseEnd = holdEnd + ECLIPSE_DEATH_COLLAPSE;
    var flashEnd = collapseEnd + ECLIPSE_DEATH_FLASH;
    Draw.z(AFX.bloomActive() ? Layer.effect + 0.01 : Layer.flyingUnit + 0.02);
    try {
        if (elapsed < holdEnd) {
            eclipseDrawAssembly(e.x, e.y, time0 + elapsed, scale, startAlpha, tint, 0, 0, 1);
            Draw.color(ECLIPSE_COLORS.death);
            Draw.alpha(0.12 + 0.18 * elapsed / holdEnd);
            Lines.stroke(0.7);
            Lines.circle(e.x, e.y, ECLIPSE_HALO * 0.83 * scale);
        } else if (elapsed < collapseEnd) {
            var cp = (elapsed - holdEnd) / ECLIPSE_DEATH_COLLAPSE;
            eclipseDrawAssembly(e.x, e.y, time0 + elapsed, scale, startAlpha, tint, 1, cp, 1);
        } else if (elapsed < flashEnd) {
            var fp = (elapsed - collapseEnd) / ECLIPSE_DEATH_FLASH;
            var bright = eclipseEase(fp);
            // The singularity remains a fixed opaque disk above this energy flash.
            Draw.color(ECLIPSE_COLORS.energy);
            Draw.alpha(0.72 * bright);
            Fill.circle(e.x, e.y, 1.5 + bright * 5.5);
            Draw.color(Color.white);
            Draw.alpha(Mathf.clamp((fp - 0.38) / 0.62));
            Fill.circle(e.x, e.y, 0.7 + bright * 3.8);
        } else {
            var p = Mathf.clamp((elapsed - flashEnd) / ECLIPSE_DEATH_BURST);
            var out = eclipseOut(p);
            var fade = Math.pow(1 - p, 1.14);
            eclipseDrawAssembly(e.x, e.y, time0 + elapsed, scale, startAlpha, tint, 2, p, fade);
            // Three lagged, additive shock fronts. The original ring textures remain the source art.
            for (var w = 0; w < 3; w++) {
                var delay = w * 0.16;
                if (p < delay) continue;
                var wp = Mathf.clamp((p - delay) / (1 - delay));
                var r = ECLIPSE_HALO * scale * (0.25 + eclipseOut(wp) * (2.25 + w * 0.38));
                Draw.color(w === 1 ? Color.white : ECLIPSE_COLORS.energy);
                Draw.alpha((1 - wp) * fade * (0.58 - w * 0.12));
                Lines.stroke(1.8 * (1 - wp) + 0.25);
                Lines.circle(e.x, e.y, r);
            }
            // Distinct radial debris trajectories; actual facet sprites are used.
            for (var d = 0; d < 12; d++) {
                var angle = d * 30 + (d % 3) * 8 + time0 * ECLIPSE_SHARD_SPEED;
                var distance = scale * (8 + out * (19 + (d % 4) * 5.5));
                var px = e.x + Angles.trnsx(angle, distance, 0);
                var py = e.y + Angles.trnsy(angle, distance, 0);
                eclipseDrawBox("eclipse-faceted-shard-" + (d < 9 ? "0" : "") + (d + 1), px, py,
                    (7 - p * 4) * scale, angle + (d % 2 === 0 ? 1 : -1) * p * 160, fade * 0.78, tint, true);
            }
            for (var q = 0; q < 2; q++) {
                var qa = q * 180 + 67;
                var qd = scale * (12 + out * (25 + q * 9));
                eclipseDrawBox("eclipse-shard-0" + (q + 1), e.x + Angles.trnsx(qa, qd, 0),
                    e.y + Angles.trnsy(qa, qd, 0), (9 - p * 5) * scale, qa + p * (q === 0 ? 210 : -165), fade * 0.7, tint, true);
            }
            Draw.color(ECLIPSE_COLORS.energy);
            Draw.alpha(fade * 0.36);
            Fill.circle(e.x, e.y, 2 + out * 4);
        }
        // The opaque core sprite is the singularity, so it stays at its fixed
        // idle size through hold / collapse / flash. It must NOT persist into the
        // detonation: a permanent opaque disk is the dark circular cutout. It
        // hands over to the shared luminous core within the first ~10% of the
        // burst, under the white detonation flash.
        var coreAlpha = elapsed < flashEnd ? 1
            : 1 - Mathf.clamp((elapsed - flashEnd) / (ECLIPSE_DEATH_BURST * 0.10));
        if (coreAlpha > 0.001) {
            eclipseDraw("eclipse-core", e.x, e.y, ECLIPSE_CORE_SIZE, ECLIPSE_CORE_SIZE, 0, coreAlpha, Color.white, true);
        }
    } finally { Draw.reset(); }
}
var eclipseDeathEffect = new Effect(ECLIPSE_DEATH_DURATION, 180, eclipseDeathEffectDraw);

var ECLIPSE_FX = {
    id: "eclipse",
    type: UnitTypes.eclipse,
    glow: ECLIPSE_COLORS.glow,
    baseTint: Color.white,
    warnTint: Color.valueOf("ffa070"),
    critTint: Color.valueOf("ff4330"),
    deathTint: ECLIPSE_COLORS.death,
    accent: ECLIPSE_COLORS.energy,
    intensity: 1.30,
    radius: ECLIPSE_HALO * 0.5,
    initialFlashRadius: ECLIPSE_HALO * 0.36,
    maxExplosionRadius: ECLIPSE_HALO * 1.40,
    particleTravel: ECLIPSE_HALO * 0.88,
    sphereRadius: ECLIPSE_HALO * 0.62,
    haloRadius: ECLIPSE_HALO * 1.20,
    shockwaveRadius: ECLIPSE_HALO * 1.30,
    lightRadius: 8 * 36,
    initialFlashDuration: 6,
    timing: { hold: ECLIPSE_DEATH_HOLD, collapse: ECLIPSE_DEATH_COLLAPSE, flash: ECLIPSE_DEATH_FLASH, burst: ECLIPSE_DEATH_BURST },
    rays: 20, sparks: 26, shockwaves: 3,
    deathEffect: eclipseDeathEffect,
    snapshots: eclipseVisualStates,
    spawnTimes: eclipseSpawnTimes,
    rotationOf: function(snap) { return snap.rotation; },
    makeFallback: function(unit, spawnTime) {
        var p = spawnTime === undefined ? 1 : Mathf.clamp((Time.time - spawnTime) / ECLIPSE_SPAWN_TICKS);
        var sc = 0.02 + 0.98 * eclipseOut(p);
        return { x: unit.x + Angles.trnsx(unit.rotation, ECLIPSE_HOLO_OFFSET, 0),
            y: unit.y + Angles.trnsy(unit.rotation, ECLIPSE_HOLO_OFFSET, 0), rotation: unit.rotation,
            time: Time.time, spawnScale: sc * AFX.unitScale(unit, ECLIPSE_FX), spawnAlpha: sc,
            hpTint: Color.white, hpFlickerSpeed: 0 };
    }
};
AFX.register(ECLIPSE_FX);

var eclipseT5Cosmetic = extend(Ability, {
    display: false,
    draw: function(unit) {
        if (unit == null || !unit.isAdded() || !eclipseReady) return;
        if (Vars.player == null || unit.team !== Vars.player.team() || unit.type !== UnitTypes.eclipse) return;
        var key = String(unit.id);
        if (eclipseSpawnTimes[key] === undefined) eclipseSpawnTimes[key] = Time.time;
        var time = Time.time;
        var sp = Mathf.clamp((time - eclipseSpawnTimes[key]) / ECLIPSE_SPAWN_TICKS);
        var ease = eclipseOut(sp);
        var spawnScale = 0.018 + 0.982 * ease;
        var spawnAlpha = ease;
        var x = unit.x + Angles.trnsx(unit.rotation, ECLIPSE_HOLO_OFFSET, 0);
        var y = unit.y + Angles.trnsy(unit.rotation, ECLIPSE_HOLO_OFFSET, 0);
        var hs = AFX.health(unit, ECLIPSE_FX);
        var tint = AFX.tint(hs, ECLIPSE_FX);
        var light = AFX.glow(hs, ECLIPSE_FX);
        var lightFlicker = AFX.flicker(hs, 97);
        var unitScale = AFX.unitScale(unit, ECLIPSE_FX);
        var orbitScale = spawnScale * hs.wobble * unitScale;
        var centerSize = ECLIPSE_CORE_SIZE * unitScale;

        var state = eclipseVisualStates[key];
        if (state == null) state = eclipseVisualStates[key] = {};
        state.x = x; state.y = y; state.rotation = unit.rotation; state.time = time;
        state.spawnScale = orbitScale; state.spawnAlpha = spawnAlpha; state.hpTint = tint; state.hpFlickerSpeed = 0;

        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, function() {
                eclipseFlickerState = hs; eclipseFlickerIndex = 0;
                try {
                    eclipseDrawAssembly(x, y, time, orbitScale, spawnAlpha, Color.white, 0, 0, 1);
                    // The core stays out of the bloom pass.
                } finally { eclipseFlickerState = null; Draw.reset(); }
            });
        }
        Draw.draw(Layer.flyingUnit + 0.01, function() {
            eclipseNightGlow(x, y, spawnAlpha * lightFlicker, light);
            eclipseFlickerState = hs; eclipseFlickerIndex = 0;
            try {
                eclipseDrawAssembly(x, y, time, orbitScale, spawnAlpha, tint, 0, 0, 1);
                // Fixed opaque center, independent of spawn easing, health wobble, and flicker.
                eclipseDraw("eclipse-core", x, y, centerSize, centerSize, 0, 1, Color.white, true);
            } finally { eclipseFlickerState = null; Draw.reset(); }
        });
    }
});
print("[AETHERIUM] Eclipse T5 script initialized; cosmetic waits for required atlas regions.");