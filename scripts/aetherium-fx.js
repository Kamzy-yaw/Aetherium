"use strict";

// ==========================================================
// AETHERIUM - UNIVERSAL COSMETIC ANIMATION CONTROLLER
// Shared by Flare / Horizon / Zenith / Antumbra / Eclipse.
//
// Load from a cosmetic script with:   var AFX = require("aetherium-fx");
// (Mindustry caches a required module, so the controller exists once and the
//  UnitDestroyEvent listener below is registered once.)
//
// What lives here (shared):
//   - HealthStateController   continuous 100% -> 0% visual state per unit
//   - Color transition        relative to each cosmetic's own palette
//   - FlickerController       irregular, per-component, health-scaled
//   - Lifecycle               per-unit state, exactly-once destruction, cleanup
//   - DestructionOverlay      overload -> implosion -> singularity -> explosion
//
// What stays in the cosmetic files: their sprites, idle drawing, and their own
// death artwork. Cosmetics only hand this module a small config.
// ==========================================================

// ---------- tunables ----------
var WARN_START = 0.60;   // below this the warning ramp begins
var CRIT_START = 0.30;   // below this the critical ramp begins
var HP_FLOOR = 0.02;     // critical ramp reaches 100% here
var HP_SMOOTH_TICKS = 14; // time constant for easing damage/heal changes
var SWEEP_INTERVAL = 300; // ticks between stale-state sweeps
var MAX_DT = 6;           // clamp a single frame's delta (ticks)

var WARN_DEFAULT = Color.valueOf("ff8a50"); // orange-red target
var CRIT_DEFAULT = Color.valueOf("ff2a3a"); // crimson target
var WHITE_HOT = Color.white;

// ---------- registry / state ----------
var registry = Object.create(null); // unit type name -> cosmetic config
var healthStates = Object.create(null); // unit id -> health state
var firedDeaths = Object.create(null);  // unit id -> tick the death fired
var lastSweep = 0;

// Reusable scratch colors: no per-frame allocation.
var tmpA = new Color();

// ---------- small math ----------
function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
function smooth(e0, e1, x) {
    var t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
}
function hash01(n) {
    var s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
}

// Fixed seed tables for death particles (deterministic, allocated once).
var PARTICLES = 28;
var seedAngle = new Array(PARTICLES);
var seedSpeed = new Array(PARTICLES);
var seedSize = new Array(PARTICLES);
for (var i = 0; i < PARTICLES; i++) {
    seedAngle[i] = (i / PARTICLES) * 360 + (hash01(i + 1) - 0.5) * 24;
    seedSpeed[i] = 0.55 + hash01(i + 40) * 0.75;
    seedSize[i] = 0.7 + hash01(i + 90) * 0.6;
}

// ==========================================================
// HEALTH STATE
// ==========================================================

function newHealthState(unit) {
    var id = Number(unit.id);
    return {
        id: id,
        seed: hash01(id * 0.713 + 5),
        lastTime: Time.time,
        hp: clamp01(unit.health / Math.max(unit.maxHealth, 1)),
        warn: 0,
        crit: 0,
        sev: 0,          // 0 healthy .. 1 about to die
        flickerPhase: hash01(id) * 6.283,
        flickerAmp: 0,
        flickerSpeed: 0,
        wobblePhase: 0,
        wobble: 1,
        tintColor: new Color(),   // per-unit, reused every frame
        glowColor: new Color()
    };
}

// Advance a unit's health visuals. Call once per drawn frame; extra calls in
// the same tick are ignored, so it is safe if a draw happens twice.
function health(unit, cfg) {
    var key = String(unit.id);
    var st = healthStates[key];
    if (st === undefined) {
        st = newHealthState(unit);
        healthStates[key] = st;
        st.lastTime = Time.time - 1;
    }

    var now = Time.time;
    var dt = now - st.lastTime;
    if (dt < 0) dt = 0;          // clock reset / rewind
    if (dt > MAX_DT) dt = MAX_DT; // long stall (tab hidden, lag spike)
    if (dt === 0) return st;
    st.lastTime = now;

    var target = clamp01(unit.health / Math.max(unit.maxHealth, 1));
    var k = 1 - Math.exp(-dt / HP_SMOOTH_TICKS);
    st.hp += (target - st.hp) * k;

    var warnStart = cfg != null && cfg.warnStart !== undefined ? cfg.warnStart : WARN_START;
    var critStart = cfg != null && cfg.critStart !== undefined ? cfg.critStart : CRIT_START;

    st.warn = 1 - smooth(critStart, warnStart, st.hp); // 0 at >=60%, 1 at <=30%
    st.crit = 1 - smooth(HP_FLOOR, critStart, st.hp);  // 0 at >=30%, 1 at ~2%
    st.sev = st.warn * 0.5 + st.crit * 0.5;            // continuous 0..1

    // Frequency and depth both rise continuously. The phase is integrated, so
    // a change in speed never makes the flicker jump.
    var speedScale = cfg != null && cfg.flickerSpeed !== undefined ? cfg.flickerSpeed : 1;
    var ampScale = cfg != null && cfg.flickerDepth !== undefined ? cfg.flickerDepth : 1;
    st.flickerSpeed = st.sev > 0.001
        ? (0.10 + 0.80 * Math.pow(st.sev, 1.4)) * speedScale : 0;
    var ampTarget = st.sev > 0.001
        ? Math.min(0.78, (0.05 + 0.55 * Math.pow(st.sev, 1.25)) * ampScale) : 0;
    st.flickerAmp += (ampTarget - st.flickerAmp) * k;
    st.flickerPhase += dt * st.flickerSpeed;

    // Slow irregular "energy instability" breathing, only when hurt.
    st.wobblePhase += dt * (0.05 + 0.20 * st.sev);
    st.wobble = 1 + 0.035 * st.sev * Math.sin(st.wobblePhase) *
        Math.sin(st.wobblePhase * 0.37 + 1.1);

    return st;
}

// Alpha multiplier (1 = steady) for one component. Each component index gets
// its own phase offset and its own random dropouts, so nothing blinks in unison.
function flicker(st, index) {
    if (st == null || st.flickerAmp < 0.002) return 1;
    var p = st.flickerPhase + index * 1.7 + st.seed * 6.283;
    var v = 0.5 + 0.30 * Math.sin(p) + 0.20 * Math.sin(p * 2.37 + 1.3);

    // Soft random dropouts, more frequent as health falls.
    var f = p * 0.9 + index * 3.1;
    var cell = Math.floor(f);
    if (hash01(cell + st.seed * 97 + index * 13) > 1 - 0.20 * st.sev) {
        v *= 1 - 0.65 * Math.sin((f - cell) * Math.PI);
    }
    v = clamp01(v);
    return 1 - st.flickerAmp * (1 - v);
}

// Tint relative to the cosmetic's own palette: base -> orange-red -> crimson.
// Writes into `out` (a Color) and returns it. The result multiplies sprite
// colors, so shading and detail survive.
function tint(st, cfg, out) {
    if (out == null) out = st != null ? st.tintColor : new Color();
    var base = cfg != null && cfg.baseTint != null ? cfg.baseTint : WHITE_HOT;
    var warnT = cfg != null && cfg.warnTint != null ? cfg.warnTint : WARN_DEFAULT;
    var critT = cfg != null && cfg.critTint != null ? cfg.critTint : CRIT_DEFAULT;
    out.set(base);
    if (st == null) return out;
    if (st.warn > 0.001) out.lerp(warnT, st.warn * 0.85);
    if (st.crit > 0.001) out.lerp(critT, st.crit);
    return out;
}

// Underlay glow color drifts toward crimson as health falls.
function glow(st, cfg, out) {
    if (out == null) out = st != null ? st.glowColor : new Color();
    out.set(cfg.glow);
    if (st != null && st.sev > 0.001) {
        out.lerp(cfg.critTint != null ? cfg.critTint : CRIT_DEFAULT, st.sev * 0.9);
    }
    return out;
}

// Size scale relative to the host unit, so a different host hitSize gives a
// proportional hologram. Vanilla hosts resolve to exactly 1.
function unitScale(unit, cfg) {
    var s = 1;
    if (cfg != null && cfg.refHitSize > 0 && unit.hitSize > 0) {
        s = Math.max(0.6, Math.min(2.0, unit.hitSize / cfg.refHitSize));
    }
    return s * (cfg != null && cfg.scaleMul !== undefined ? cfg.scaleMul : 1);
}

// ==========================================================
// REGISTRATION / LIFECYCLE
// ==========================================================

function bloomActive() {
    return !Vars.headless && Vars.renderer != null && Vars.renderer.bloom != null;
}

// cfg fields:
//   id            string, e.g. "flare"
//   type          UnitType the cosmetic is attached to
//   glow          Color for glow underlay / overlay
//   baseTint, warnTint, critTint   palette (optional, see tint())
//   deathTint     Color forced during the final overload (default crimson)
//   radius        visual radius in world units at scale 1 (for the overlay)
//   timing        { hold, collapse, flash, burst } ticks - mirrors the cosmetic's own death
//   deathEffect   the cosmetic's own Effect (its artwork), or null
//   snapshots     the cosmetic's per-unit last-frame state map  (id -> object)
//   spawnTimes    the cosmetic's per-unit spawn time map        (id -> number)
//   rotationOf    function(snap) -> rotation passed to deathEffect.at (optional)
//   makeFallback  function(unit, spawnTime) -> snapshot, used if never drawn
//   onFinalize    function(snap) - cosmetic-specific "freeze flicker" tweaks
//   accent        Color for sparks/shockwave (default glow)
//   rays, sparks, shockwaves   overlay counts
function register(cfg) {
    if (cfg == null || cfg.type == null) return null;
    cfg.refHitSize = cfg.type.hitSize;
    if (cfg.deathTint == null) cfg.deathTint = CRIT_DEFAULT;
    if (cfg.critTint == null) cfg.critTint = CRIT_DEFAULT;
    if (cfg.accent == null) cfg.accent = cfg.glow;
    var t = cfg.timing;
    cfg.duration = t.hold + t.collapse + t.flash + t.burst;
    cfg.overlay = makeOverlayEffect(cfg);
    registry[String(cfg.type.name)] = cfg;
    return cfg;
}

function drop(cfg, key) {
    delete healthStates[key];
    if (cfg != null) {
        if (cfg.snapshots != null) delete cfg.snapshots[key];
        if (cfg.spawnTimes != null) delete cfg.spawnTimes[key];
    }
}

// Final state the cosmetic's own death art reads: flicker stopped, red-dominant.
function finalizeSnapshot(snap, cfg) {
    // The overlay eases hpTint from the last live tint to the overload color, so
    // the cosmetic's own death art goes red without a color pop.
    var from = new Color();
    from.set(snap.hpTint != null ? snap.hpTint : Color.white);
    snap.hpTintFrom = from;
    snap.hpTint = new Color().set(from);
    snap.hpFlickerSpeed = 0;
    if (cfg.onFinalize != null) cfg.onFinalize(snap);
    return snap;
}

function onDestroy(unit) {
    if (unit == null || unit.type == null) return;
    var cfg = registry[String(unit.type.name)];
    if (cfg == null) return;

    var key = String(unit.id);
    var snap = cfg.snapshots != null ? cfg.snapshots[key] : undefined;
    var spawnTime = cfg.spawnTimes != null ? cfg.spawnTimes[key] : undefined;
    var alreadyFired = firedDeaths[key] !== undefined;

    drop(cfg, key);
    if (alreadyFired) return;           // exactly once per unit
    firedDeaths[key] = Time.time;

    if (Vars.headless) return;
    // The cosmetic is only ever drawn for the local player's team; do not
    // spawn a death for units that never wore it.
    if (snap == null && (Vars.player == null || unit.team !== Vars.player.team())) return;

    var state = snap;
    if (state == null && cfg.makeFallback != null) state = cfg.makeFallback(unit, spawnTime);
    if (state == null) return;

    // Copy so later frames of other units can never alter this effect.
    var frozen = {};
    for (var name in state) frozen[name] = state[name];
    finalizeSnapshot(frozen, cfg);

    var rotation = cfg.rotationOf != null ? cfg.rotationOf(frozen) : 0;
    if (cfg.deathEffect != null) {
        cfg.deathEffect.at(frozen.x, frozen.y, rotation, cfg.accent, frozen);
    }
    cfg.overlay.at(frozen.x, frozen.y, rotation, cfg.accent, frozen);
}

// Remove state for units that vanished without a destroy event (despawn,
// unit cap, map change) and expire the exactly-once ledger. Units that are
// merely off-screen are kept, so their spawn animation never replays.
function sweep() {
    var now = Time.time;
    if (now - lastSweep < SWEEP_INTERVAL && now >= lastSweep) return;
    lastSweep = now;

    for (var key in healthStates) {
        if (Groups.unit.getByID(Number(key)) == null) delete healthStates[key];
    }
    for (var name in registry) {
        var cfg = registry[name];
        var maps = [cfg.snapshots, cfg.spawnTimes];
        for (var m = 0; m < maps.length; m++) {
            var map = maps[m];
            if (map == null) continue;
            for (var key in map) {
                if (Groups.unit.getByID(Number(key)) == null) delete map[key];
            }
        }
    }
    for (var key in firedDeaths) {
        if (now - firedDeaths[key] > 1200 || now < firedDeaths[key]) delete firedDeaths[key];
    }
}

Events.on(UnitDestroyEvent, function(event) {
    try { onDestroy(event.unit); } catch (error) { print("[AETHERIUM] FX destroy error: " + error); }
});

// Time.time based, so it keeps running with no per-cosmetic bookkeeping.
Events.run(Trigger.update, function() {
    try { sweep(); } catch (error) { /* cleanup must never break the frame */ }
});

// ==========================================================
// DESTRUCTION OVERLAY
// One Effect per cosmetic, all driven by the same timeline function:
//   A overload    - red-dominant charge, structure stays visible
//   B implosion   - motes accelerate inward, core brightens
//   C singularity - dense luminous core + short white-orange flash
//   D detonation  - white flash, energy sphere, halo, shockwaves, rays,
//                   fragments released FROM the core, bounded local light
//
// Responsibilities (kept in sync so nothing competes):
//   cosmetic death effect : snapshot components + unit-specific geometry
//   this overlay          : ALL central illumination (halo, sphere, hot core,
//                           flash), shockwave rings, radial rays, sigil
//                           chevrons/bars, fragments, and the local light.
// Every layer is drawn independently of the fragments, so the centre can never
// be dark while fragments glow. Everything is finite: each alpha reaches 0 at
// the end of the effect and the light is submitted per frame by the Effect
// itself (nothing persists once the Effect ends).
// ==========================================================

var WARM_HOT = Color.valueOf("ffd27a");   // yellow-orange hot core
var tmpB = new Color();
var tmpC = new Color();
var tmpH = new Color();

// Hard ceiling for any single explosion light, in world units (24 tiles).
var LIGHT_HARD_CAP = 36 * 8;

// Soft radial glow without textures: a few concentric additive discs, brightest
// in the middle. Caller must already have additive blending enabled.
function softDisc(x, y, r, color, alpha) {
    if (r <= 0.01 || alpha <= 0.002) return;
    var a = Math.min(1, alpha);
    Draw.color(color);
    Draw.alpha(Math.min(1, a * 0.25));
    Fill.circle(x, y, r);
    Draw.alpha(Math.min(1, a * 0.50));
    Fill.circle(x, y, r * 0.62);
    Draw.alpha(Math.min(1, a * 0.95));
    Fill.circle(x, y, r * 0.28);
}

// Bounded local light. Drawf.light queues a light for this frame only, so the
// light lives exactly as long as the Effect that calls it. Radius is capped and
// opacity is clamped; nothing here touches global lighting rules or overlays.
function localLight(x, y, radius, color, amount) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null) return;
    if (Vars.state.rules.lighting !== true) return;
    var op = clamp01(amount);
    var r = Math.min(LIGHT_HARD_CAP, radius);
    if (op <= 0.01 || r <= 1) return;
    try { Drawf.light(x, y, r, color, op); } catch (lightError) {}
}

function makeOverlayEffect(cfg) {
    var t = cfg.timing;
    var hold = t.hold;
    var collapseEnd = hold + t.collapse;
    var flashEnd = collapseEnd + t.flash;
    var radius = cfg.radius;
    var initialFlashRadius = cfg.initialFlashRadius !== undefined ? cfg.initialFlashRadius : radius * 0.58;
    var maxExplosionRadius = cfg.maxExplosionRadius !== undefined ? cfg.maxExplosionRadius : radius * 2.5;
    var particleTravel = cfg.particleTravel !== undefined ? cfg.particleTravel : maxExplosionRadius * 0.82;
    var flashDuration = cfg.initialFlashDuration !== undefined ? cfg.initialFlashDuration : 4;
    var burstScale = cfg.burstScale !== undefined ? cfg.burstScale : 1;
    var rays = Math.min(24, cfg.rays !== undefined ? cfg.rays : 16);
    var sparks = Math.min(PARTICLES, cfg.sparks !== undefined ? cfg.sparks : 22);
    var waves = Math.min(4, cfg.shockwaves !== undefined ? cfg.shockwaves : 2);
    var burstFadePower = cfg.burstFadePower !== undefined ? cfg.burstFadePower : 1.2;
    var intensity = Math.min(1.35, cfg.intensity !== undefined ? cfg.intensity : 1);
    // Configurable per cosmetic (world units at scale 1):
    //   initialFlashRadius  white-orange detonation flash
    //   sphereRadius        main energy sphere
    //   haloRadius          wide ambient halo
    //   shockwaveRadius     largest shockwave ring
    //   lightRadius         local environment light (hard-capped)
    //   particleTravel      fragment travel distance
    //   timing              total duration = hold + collapse + flash + burst
    var sphereRadius = cfg.sphereRadius !== undefined ? cfg.sphereRadius
        : Math.min(maxExplosionRadius * 0.62, radius * 1.25);
    var haloRadius = cfg.haloRadius !== undefined ? cfg.haloRadius
        : Math.min(maxExplosionRadius, sphereRadius * 2.4);
    var shockwaveRadius = cfg.shockwaveRadius !== undefined ? cfg.shockwaveRadius
        : maxExplosionRadius * 0.95;
    var lightRadius = cfg.lightRadius !== undefined ? cfg.lightRadius
        : Math.max(maxExplosionRadius * 1.8, 4 * 8);
    // Effect clip stays local: the largest drawn extent, never map scale.
    var clipRadius = Math.max(maxExplosionRadius * 2.05, Math.min(LIGHT_HARD_CAP, lightRadius) * 1.1);

    return new Effect(cfg.duration, clipRadius, function(e) {
        var elapsed = e.time;
        var data = e.data;
        var s = (data != null && data.spawnScale !== undefined ? data.spawnScale : 1);
        if (s < 0.2) s = 0.2;
        if (s > 2) s = 2;
        var maxR = maxExplosionRadius * s;
        var R = Math.min(maxR, radius * s);
        var S = Math.min(maxR * 0.85, sphereRadius * s);       // main sphere
        var H = Math.min(maxR, haloRadius * s);                // ambient halo
        var flashR = Math.min(maxR, initialFlashRadius * s);
        var shockMax = Math.min(maxR, shockwaveRadius * s * burstScale);
        var lightMax = lightRadius * s;

        if (data != null && data.hpTint != null && data.hpTintFrom != null) {
            var hq = elapsed >= hold ? 1 : smooth(0, 1, elapsed / hold);
            data.hpTint.set(data.hpTintFrom).lerp(cfg.deathTint, hq);
        }

        // Keep the core in the visible foreground even when bloom exists.
        // The cosmetic death art is at flyingUnit + 0.02; this overlay sits
        // just above it so the centre cannot disappear into a bloom-only pass.
        Draw.z(Layer.flyingUnit + 0.03);

        // Per-phase envelope for the central layers (radius in world units,
        // alpha 0..1) and for the local light.
        var haloRr = 0, haloA = 0, sphereRr = 0, sphereA = 0;
        var coreRr = 0, coreA = 0, whiteRr = 0, whiteA = 0;
        var pinR = 0, pinA = 0;
        var lightA = 0, lightF = 0;
        var heat = 0; // 0 = palette orange, 1 = overload red

        var phase = 0;
        var p = 0;
        if (elapsed < hold) {
            phase = 0;
            p = elapsed / hold;
            var surge = p * p;
            var flash = Math.max(0, 1 - elapsed / flashDuration);
            heat = 0.70 - 0.20 * p;
            haloRr = H * (0.35 + 0.25 * p);   haloA = 0.10 + 0.24 * surge;
            sphereRr = S * (0.30 + 0.25 * p); sphereA = 0.08 + 0.24 * surge;
            coreRr = S * (0.10 + 0.10 * p);   coreA = 0.20 + 0.35 * surge;
            // Short, modest ignition flash; the detonation flash is far larger.
            whiteRr = flashR * (0.55 + 0.45 * flash); whiteA = 0.45 * flash;
            lightA = 0.15 + 0.35 * surge + 0.25 * flash; lightF = 0.30 + 0.25 * p;
        } else if (elapsed < collapseEnd) {
            phase = 1;
            p = (elapsed - hold) / t.collapse;
            var pull = p * p * p;
            heat = 0.50 - 0.30 * p;
            haloRr = H * (0.60 - 0.12 * p);   haloA = 0.34 + 0.24 * p;
            sphereRr = S * (0.55 - 0.25 * pull); sphereA = 0.32 + 0.30 * p;
            coreRr = S * (0.20 + 0.12 * p);   coreA = 0.55 + 0.40 * p;
            pinR = S * 0.10; pinA = 0.35 + 0.45 * p;
            lightA = 0.50 + 0.32 * p; lightF = 0.50 + 0.15 * p;
        } else if (elapsed < flashEnd) {
            phase = 2;
            p = (elapsed - collapseEnd) / t.flash;
            var onset = 1 - p;
            heat = 0.12 * onset;
            haloRr = H * 0.55;                haloA = 0.60;
            sphereRr = S * (0.32 + 0.12 * p); sphereA = 0.88;
            coreRr = S * (0.22 + 0.08 * p);   coreA = 1.0;
            // Short white-orange flash that rides on the dense core.
            whiteRr = S * (0.16 + 0.34 * onset); whiteA = 0.95;
            pinR = S * 0.12; pinA = 1.0;
            lightA = 0.88 + 0.12 * onset; lightF = 0.90;
        } else {
            phase = 3;
            p = clamp01((elapsed - flashEnd) / t.burst);
            var out = 1 - Math.pow(1 - p, 3);
            var fade = Math.pow(1 - p, burstFadePower);
            // White-orange flash: full strength on the FIRST detonation frame.
            // Hold the white-hot ignition for the first third of the burst.
            var flashEnv = Math.pow(Math.max(0, 1 - p / 0.34), 1.65);
            var sphereGrow = 1 - Math.pow(1 - Math.min(1, p / 0.45), 2.5);
            var burstBody = Math.pow(1 - p, 0.82);
            heat = 0;
            haloRr = H * (0.55 + 0.45 * out);
            haloA = Math.min(1, 0.72 * Math.pow(1 - p, 1.05) + 0.42 * flashEnv);
            sphereRr = S * (0.62 + 0.38 * sphereGrow);
            sphereA = Math.min(1, 0.92 * burstBody + 0.32 * flashEnv);
            coreRr = S * (0.66 - 0.22 * p);
            coreA = Math.min(1, 0.88 * burstBody + 0.42 * flashEnv);
            whiteRr = Math.max(S * 0.28, flashR * (0.72 + 0.28 * flashEnv));
            whiteA = flashEnv;
            pinR = S * (0.24 + 0.08 * (1 - p));
            pinA = Math.min(1, 0.78 * burstBody + 0.52 * flashEnv);
            lightA = Math.min(1, 0.98 * burstBody + 0.42 * flashEnv);
            lightF = 0.90 + 0.10 * out;
        }

        // Bounded local illumination, same origin as everything below.
        localLight(e.x, e.y, lightMax * lightF, cfg.accent, lightA * intensity);

        try {
            Draw.blend(Blending.additive);

            // ---- CENTRAL LUMINOUS LAYERS (independent of fragments) ----
            // Colour: palette orange, pushed toward overload red early on.
            tmpH.set(cfg.accent).lerp(cfg.deathTint, heat);
            // A. wide ambient halo
            softDisc(e.x, e.y, haloRr, tmpH, haloA * intensity);
            // B. main energy sphere - filled (never a hollow ring)
            tmpB.set(tmpH).lerp(WARM_HOT, 0.40 * (1 - heat));
            softDisc(e.x, e.y, sphereRr, tmpB, sphereA * intensity);
            Draw.color(tmpB);
            Draw.alpha(Math.min(1, sphereA * 0.35 * intensity));
            Fill.circle(e.x, e.y, sphereRr * 0.82);
            // C. inner hot core - yellow-orange, brighter than the sphere
            tmpC.set(WARM_HOT).lerp(WHITE_HOT, 0.30);
            softDisc(e.x, e.y, coreRr, tmpC, coreA * intensity);
            // D. white-hot flash and pin-point
            if (whiteA > 0.002 && whiteRr > 0.01) {
                softDisc(e.x, e.y, whiteRr, WHITE_HOT, whiteA * intensity);
                Draw.color(WHITE_HOT);
                Draw.alpha(Math.min(1, whiteA * 0.85 * intensity));
                Fill.circle(e.x, e.y, whiteRr * 0.45);
            }
            if (pinA > 0.002 && pinR > 0.01) {
                Draw.color(WHITE_HOT);
                Draw.alpha(Math.min(1, pinA * intensity));
                Fill.circle(e.x, e.y, pinR);
            }
            // Detonation gets a filled orange body and a white-hot centre.
            // These are independent of fragments and remain visible if all
            // particle rendering is culled or disabled.
            if (phase === 3) {
                var detonationCore = Math.pow(Math.max(0, 1 - p / 0.38), 1.4);
                Draw.color(WARM_HOT);
                Draw.alpha(Math.min(1, (0.72 * Math.pow(1 - p, 0.8) + 0.28 * detonationCore) * intensity));
                Fill.circle(e.x, e.y, S * (0.34 + 0.10 * detonationCore));
                Draw.color(WHITE_HOT);
                Draw.alpha(Math.min(1, (0.46 * detonationCore + 0.12 * Math.pow(1 - p, 1.2)) * intensity));
                Fill.circle(e.x, e.y, S * (0.15 + 0.07 * detonationCore));
            }

            // ---- PHASE-SPECIFIC GEOMETRY ----
            if (phase === 0) {
                // Final energy pulse leaves the ring in the last third of the hold.
                if (p > 0.66) {
                    var pq = (p - 0.66) / 0.34;
                    Draw.color(cfg.deathTint);
                    Draw.alpha(Math.min(1, 0.55 * (1 - pq) * intensity));
                    Lines.stroke(1.4 * (1 - pq) + 0.3);
                    Lines.circle(e.x, e.y, R * (0.45 + 0.55 * pq));
                }
            } else if (phase === 1) {
                // Inward-moving energy motes, accelerating toward the exact centre.
                var pullM = p * p * p;
                for (var i = 0; i < sparks; i++) {
                    var r0 = R * (0.55 + seedSpeed[i] * 0.55);
                    var r = r0 * (1 - pullM);
                    var a = seedAngle[i] + p * 70 * (i % 2 === 0 ? 1 : -1);
                    var px = e.x + Angles.trnsx(a, r, 0);
                    var py = e.y + Angles.trnsy(a, r, 0);
                    var tail = Math.max(0.0001, r0 * 0.20 * p);
                    tmpA.set(i % 5 === 0 ? WHITE_HOT : tmpH);
                    Draw.color(tmpA);
                    Draw.alpha(Math.min(0.7, 0.7 * (1 - pullM * 0.35) * intensity));
                    Lines.stroke(0.5 * seedSize[i]);
                    Lines.line(px, py,
                        px + Angles.trnsx(a, tail, 0),
                        py + Angles.trnsy(a, tail, 0));
                }
            } else if (phase === 3) {
                var outD = 1 - Math.pow(1 - p, 3);
                var fadeD = Math.pow(1 - p, burstFadePower);

                // E. expanding shockwaves - glow band + crisp outline, same origin
                for (var w = 0; w < waves; w++) {
                    var delay = w * 0.14;
                    if (p < delay) continue;
                    var q = clamp01((p - delay) / (1 - delay));
                    var qe = 1 - Math.pow(1 - q, 2.4);
                    var wr = Math.min(shockMax, shockMax * (0.12 + 0.88 * qe) * (1 - w * 0.07));
                    tmpA.set(w === 0 ? WARM_HOT : cfg.accent);
                    Draw.color(tmpA);
                    Draw.alpha(Math.min(1, (1 - q) * 0.30 * intensity));
                    Lines.stroke(5.0 * (1 - q) + 1.2);
                    Lines.circle(e.x, e.y, wr);
                    Draw.color(w === 0 ? WHITE_HOT : tmpA);
                    Draw.alpha(Math.min(1, (1 - q) * (0.95 - w * 0.15) * intensity));
                    Lines.stroke(2.0 * (1 - q) + 0.4);
                    Lines.circle(e.x, e.y, wr);
                }

                // Radial energy streaks leaving the sphere.
                for (var ri = 0; ri < rays; ri++) {
                    var baseA = ri * (360 / rays) + (hash01(ri + 7) - 0.5) * 9;
                    var len = Math.min(maxR, R * burstScale * (0.45 + outD * (0.9 + seedSpeed[ri % PARTICLES] * 0.8)));
                    var inner = len * (0.30 + 0.40 * p);
                    Draw.color(ri % 4 === 0 ? WHITE_HOT : cfg.accent);
                    Draw.alpha(Math.min(1, fadeD * 0.75 * intensity));
                    Lines.stroke(1.2 * (1 - p) + 0.25);
                    Lines.line(
                        e.x + Angles.trnsx(baseA, inner, 0), e.y + Angles.trnsy(baseA, inner, 0),
                        e.x + Angles.trnsx(baseA, len, 0), e.y + Angles.trnsy(baseA, len, 0));
                }

                // Sigil language: four inward-facing diagonal chevrons plus
                // cardinal energy bars. Fixed loop counts keep this cheap.
                Draw.color(cfg.accent);
                Draw.alpha(Math.min(1, fadeD * 0.70 * intensity));
                Lines.stroke(0.75 + 0.25 * fadeD);
                for (var g = 0; g < 4; g++) {
                    var ga = 45 + g * 90;
                    var gr = maxR * (0.28 + outD * 0.42);
                    var tipX = e.x + Angles.trnsx(ga, gr - maxR * 0.12, 0);
                    var tipY = e.y + Angles.trnsy(ga, gr - maxR * 0.12, 0);
                    var sideAngle = ga + 90;
                    var c1x = e.x + Angles.trnsx(ga, gr + maxR * 0.08, 0) + Angles.trnsx(sideAngle, maxR * 0.11, 0);
                    var c1y = e.y + Angles.trnsy(ga, gr + maxR * 0.08, 0) + Angles.trnsy(sideAngle, maxR * 0.11, 0);
                    var c2x = e.x + Angles.trnsx(ga, gr + maxR * 0.08, 0) - Angles.trnsx(sideAngle, maxR * 0.11, 0);
                    var c2y = e.y + Angles.trnsy(ga, gr + maxR * 0.08, 0) - Angles.trnsy(sideAngle, maxR * 0.11, 0);
                    Lines.line(tipX, tipY, c1x, c1y);
                    Lines.line(tipX, tipY, c2x, c2y);
                    Lines.line(c1x, c1y, c2x, c2y);
                    var ca = g * 90;
                    var cr0 = S * (0.95 + 0.25 * outD);
                    var cr1 = cr0 + maxR * (0.10 + 0.12 * outD);
                    Lines.line(
                        e.x + Angles.trnsx(ca, cr0, 0), e.y + Angles.trnsy(ca, cr0, 0),
                        e.x + Angles.trnsx(ca, cr1, 0), e.y + Angles.trnsy(ca, cr1, 0));
                }

                // Fragments: released from the centre, individually glowing but
                // always dimmer than the core (alpha capped well below 1).
                tmpA.set(cfg.accent).lerp(cfg.deathTint, 0.20);
                for (var fi = 0; fi < sparks; fi++) {
                    var fa = seedAngle[fi];
                    var fd = Math.min(maxR * 0.88,
                        particleTravel * s * (seedSpeed[fi] / 1.3) * outD);
                    var fx = e.x + Angles.trnsx(fa, fd, 0);
                    var fy = e.y + Angles.trnsy(fa, fd, 0) - p * p * Math.min(maxR * 0.06, R * 0.12); // slight settle
                    var sz = seedSize[fi] * (1 - p) * 0.9 * burstScale;
                    var fAlpha = Math.min(0.60, fadeD * 0.70 * intensity);
                    Draw.color(tmpA);
                    Draw.alpha(fAlpha * 0.30);
                    Fill.circle(fx, fy, sz * 2.2 + 0.4);
                    Draw.color(fi % 6 === 0 ? WARM_HOT : tmpA);
                    Draw.alpha(fAlpha);
                    Fill.rect(fx, fy, sz * 1.3, sz * 2.4, fa + p * 240 * (fi % 2 === 0 ? 1 : -1));
                }
            }
        } finally {
            Draw.blend();
            Draw.reset();
        }
    });
}

var AFX = {
    health: health,
    flicker: flicker,
    tint: tint,
    glow: glow,
    unitScale: unitScale,
    register: register,
    bloomActive: bloomActive,
    smooth: smooth,
    clamp01: clamp01,
    // exposed for tests / diagnostics
    _states: healthStates,
    _fired: firedDeaths,
    _sweep: sweep,
    _constants: { WARN_START: WARN_START, CRIT_START: CRIT_START, HP_FLOOR: HP_FLOOR }
};

module.exports = AFX;
print("[AETHERIUM] Universal FX controller loaded");