"use strict";

// Shared universal controller: health state, flicker, lifecycle, destruction overlay.
const AFX = require("aetherium-fx");

// Aetherium internal day/night cycle. Shared through Core.settings because
// Mindustry require() scripts run in isolated Rhino scopes.
function aetheriumNightCycleFactor() {
    var mode = Core.settings.getString("aetherium-night-mode", "auto");
    if (mode === "night") return 1;
    if (mode === "day") return 0;

    // One full cycle = 8 minutes of in-game time (60 ticks/second).
    var phase = (Time.time % 28800) / 28800;
    var factor = 0;
    if (phase >= 0.45 && phase < 0.55) {
        var dusk = (phase - 0.45) / 0.10;
        factor = dusk * dusk * (3 - 2 * dusk);
    } else if (phase >= 0.55 && phase < 0.95) {
        factor = 1;
    } else if (phase >= 0.95) {
        var dawn = (phase - 0.95) / 0.05;
        factor = 1 - (dawn * dawn * (3 - 2 * dawn));
    }
    return Mathf.clamp(factor);
}

// Module-local night lighting helper. Mindustry require() scripts have isolated scopes.
// Radius is measured in world units: Vars.tilesize converts requested map tiles to world units.
const AETHERIUMHORIZONNIGHTGLOW_COLOR = Color.valueOf("ffa665");
function aetheriumHorizonNightGlow(x, y, visualAlpha, color) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null) return;
    if (Vars.state.rules.lighting !== true) return;

    const nightFactor = aetheriumNightCycleFactor();
    const alpha = Mathf.clamp(visualAlpha === undefined ? 1 : visualAlpha) * nightFactor;
    if (alpha <= 0.001) return;

    const pulse = 0.97 + 0.03 * Mathf.sin(Time.time * 0.045 + 2 * 0.7);
    try {
        Drawf.light(x, y, Vars.tilesize * 16, color == null ? AETHERIUMHORIZONNIGHTGLOW_COLOR : color, 0.55 * alpha * pulse);
    } catch (error) {
        // Lighting is optional; never let it interrupt unit rendering.
    }
}

// Use Mindustry's native Bloom capture for a few deliberately bright details;
// the full-resolution halo remains on its existing foreground layer.
function aetheriumHorizonBloomActive() {
    return !Vars.headless && Vars.renderer != null && Vars.renderer.bloom != null;
}


// ==========================================
// AETHERIUM - HORIZON T2 COSMETIC
// Independent Sprite Animation
// Mindustry v8 / Build 160
// ==========================================

// Spawn
const SPAWN_DURATION = 60;
const SPAWN_START_SCALE = 0.01;

// HP
const HP_MEDIUM_START = 0.60;
const HP_CRITICAL_START = 0.30;
const HP_MEDIUM_FLICKER_SPEED = 0.28;
const HP_CRITICAL_FLICKER_SPEED = 0.65;

// Shared peach-orange holographic palette.
const HORIZON_EFFECT_COLORS = {
    tint: Color.valueOf("ffa665"),
    glow: Color.valueOf("ffa665"),
    energy: Color.valueOf("ffa665")
};

// Ring
const HALO_SIZE = 22;
const HALO_HEAD_OFFSET = -2.5;
const RING_SPEED = 0.5;
const RING_DRAW_SIZE = 21;

// Needle animation
const NEEDLE_CYCLE = 2.4;
const NEEDLE_SIZE = 6.5;
const NEEDLE_RADIAL_PULSE = 2.2;
const NEEDLE_ORBIT_RADIUS = 12.0;

// Core
const CORE_PULSE_SPEED = 0.12;
const CORE_SIZE = 12;
const HOLO_VISUAL_SCALE = 0.88; // compact overlay; does not alter animation timing

// Death
const SHARD_COUNT = 40;
const SHARD_SPEED = 10;
const SHARD_DURATION = 52;   // collapse + flash + explosion (unchanged)
const DEATH_HOLD = 10;       // final overload, drawn before the collapse
const SHARD_CLIP = 110;

// ==========================================
// STATE
// ==========================================

const horizonSpawnTimes = Object.create(null);
const horizonVisualStates = Object.create(null);

let ringRegion = null;
let needleNW = null;
let needleNE = null;
let needleSW = null;
let needleSE = null;
let coreRegion = null;

// ==========================================
// LOAD SPRITES
// ==========================================

Events.on(ClientLoadEvent, () => {

    ringRegion = Core.atlas.find(
        "aetherium-horizon-t2-ring"
    );

    needleNW = Core.atlas.find(
        "aetherium-horizon-t2-needle-nw"
    );

    needleNE = Core.atlas.find(
        "aetherium-horizon-t2-needle-ne"
    );

    needleSW = Core.atlas.find(
        "aetherium-horizon-t2-needle-sw"
    );

    needleSE = Core.atlas.find(
        "aetherium-horizon-t2-needle-se"
    );

    coreRegion = Core.atlas.find(
        "aetherium-horizon-t2-core"
    );

    print("[AETHERIUM] Horizon T2 sprites loaded!");

    print("[AETHERIUM] Ring: " + ringRegion.found());
    print("[AETHERIUM] Needle NW: " + needleNW.found());
    print("[AETHERIUM] Needle NE: " + needleNE.found());
    print("[AETHERIUM] Needle SW: " + needleSW.found());
    print("[AETHERIUM] Needle SE: " + needleSE.found());
    print("[AETHERIUM] Core: " + coreRegion.found());
});

// ==========================================
// DEATH SHATTER EFFECT
// ==========================================


const DEATH_COLLAPSE_END = 0.25;
const DEATH_FLASH_END = 0.36;

const horizonBreakEffect = new Effect(
    SHARD_DURATION + DEATH_HOLD,
    SHARD_CLIP,
    e => {
        // The first DEATH_HOLD ticks hold the captured idle frame (progress 0)
        // while the shared overlay charges the final overload.
        const progress = Mathf.clamp((e.time - DEATH_HOLD) / SHARD_DURATION);
        const fade = 1 - progress;
        const data = e.data || {};
        const collapseProgress = Mathf.clamp(progress / DEATH_COLLAPSE_END);
        const flashProgress = Mathf.clamp(
            (progress - DEATH_COLLAPSE_END) / (DEATH_FLASH_END - DEATH_COLLAPSE_END)
        );
        const explosionProgress = Mathf.clamp(
            (progress - DEATH_FLASH_END) / (1 - DEATH_FLASH_END)
        );
        const collapsing = progress < DEATH_COLLAPSE_END;
        const flashing = progress >= DEATH_COLLAPSE_END && progress < DEATH_FLASH_END;
        const exploding = progress >= DEATH_FLASH_END;
        const collapseEase = collapseProgress * collapseProgress * (3 - 2 * collapseProgress);
        const launchEase = 1 - Math.pow(1 - explosionProgress, 3);

        const timeAtDeath = data.time !== undefined ? data.time : Time.time;
        const deathRotation = data.animationRotation !== undefined
            ? data.animationRotation
            : e.rotation;
        const unitRotation = data.unitRotation !== undefined
            ? data.unitRotation
            : deathRotation - timeAtDeath * RING_SPEED;
        const spawnScale = data.spawnScale !== undefined ? data.spawnScale : 1;
        const haloAlpha = data.haloAlpha !== undefined ? data.haloAlpha : 1;
        const glowAlpha = data.glowAlpha !== undefined ? data.glowAlpha : 0.18;
        const glowScale = data.glowScale !== undefined ? data.glowScale : 1.08;
        const particleAlpha = data.particleAlpha !== undefined ? data.particleAlpha : 0.9;
        const hpTint = data.hpTint || Color.white;
        const glowColor = data.glowColor || HORIZON_EFFECT_COLORS.glow;
        const orbitRotation = deathRotation + e.time * RING_SPEED;
        Draw.z(aetheriumHorizonBloomActive()
            ? Layer.effect + 0.01
            : Layer.flyingUnit + 0.02);
        try {
            // The first frame has no extra flash: it is the captured idle frame.
            const initialFlash = Math.min(1, progress / 0.035) *
                Math.max(0, 1 - progress / DEATH_COLLAPSE_END) * 0.35;
            const centralFlash = flashing ? 1 - flashProgress * 0.42 : 0;
            const flashStrength = Math.max(initialFlash, centralFlash);

            // Centered rings contract radially; their base spin stays in phase
            // with the idle needle orbit.
            let ringScale;
            if (collapsing) {
                ringScale = 1 - collapseEase * 0.88;
            } else if (flashing) {
                ringScale = 0.12;
            } else {
                ringScale = 0.12 + launchEase * 2.15;
            }

            const ringSize = RING_DRAW_SIZE * spawnScale * ringScale;
            const ringAlpha = exploding ? haloAlpha * fade : haloAlpha;
            const hasRing = ringRegion != null && ringRegion.found();
            if (hasRing) {
                Draw.color(glowColor);
                Draw.alpha(glowAlpha * ringAlpha + flashStrength * 0.24);
                Draw.rect(
                    ringRegion, e.x, e.y,
                    ringSize * glowScale, ringSize * glowScale,
                    orbitRotation
                );
            }

            let coreScale;
            if (collapsing) {
                coreScale = 1 - collapseEase * 0.78;
            } else if (flashing) {
                coreScale = 0.22 + flashProgress * 0.08;
            } else {
                coreScale = 0.3 + launchEase * 1.65;
            }
            const coreSize = CORE_SIZE * spawnScale * coreScale;
            const coreAlpha = exploding ? haloAlpha * fade : haloAlpha;
            if (coreRegion != null && coreRegion.found()) {
                Draw.color(glowColor);
                Draw.alpha(glowAlpha * coreAlpha + flashStrength * 0.35);
                Draw.rect(
                    coreRegion, e.x, e.y,
                    coreSize * glowScale, coreSize * glowScale,
                    unitRotation
                );
            }

            // Match idle's glow-underlay then crisp-art draw ordering.
            if (hasRing) {
                Draw.color(hpTint);
                Draw.alpha(ringAlpha);
                Draw.rect(ringRegion, e.x, e.y, ringSize, ringSize, orbitRotation);
            }
            if (coreRegion != null && coreRegion.found()) {
                Draw.color(flashing ? Color.white : hpTint);
                Draw.alpha(coreAlpha);
                Draw.rect(coreRegion, e.x, e.y, coreSize, coreSize, unitRotation);
            }

            if (exploding && hasRing) {
                for (let i = 0; i < 3; i++) {
                    const delay = i * 0.14;
                    if (explosionProgress < delay) continue;

                    const waveProgress = Mathf.clamp(
                        (explosionProgress - delay) / (1 - delay)
                    );
                    const waveScale = 0.8 + waveProgress * (2.8 + i * 0.35);
                    const waveAlpha = fade * (1 - waveProgress) * (0.82 - i * 0.12);
                    Draw.color(i === 1 ? Color.white : HORIZON_EFFECT_COLORS.energy);
                    Draw.alpha(waveAlpha);
                    Draw.rect(
                        ringRegion, e.x, e.y,
                        RING_DRAW_SIZE * spawnScale * waveScale,
                        RING_DRAW_SIZE * spawnScale * waveScale,
                        orbitRotation + waveProgress * (80 + i * 30)
                    );
                }
            }

            // Recreate the three idle sparks on frame zero, then draw them
            // inward along their actual idle orbit positions.
            if (!exploding) {
                for (let i = 0; i < 3; i++) {
                    const particlePhase = (timeAtDeath * 0.035 + i / 3) % 1;
                    const particleFade = Math.sin(particlePhase * Math.PI);
                    const particleAngle = unitRotation + timeAtDeath * 0.7 + i * 120;
                    const radius = RING_DRAW_SIZE * 0.19 * spawnScale *
                        (collapsing ? 1 - collapseEase : 0);
                    const px = e.x + Angles.trnsx(particleAngle, radius, 0);
                    const py = e.y + Angles.trnsy(particleAngle, radius, 0);

                    Draw.color(HORIZON_EFFECT_COLORS.energy);
                    Draw.alpha(particleAlpha * haloAlpha * particleFade);
                    Fill.circle(
                        px, py,
                        0.11 * spawnScale * (0.7 + 0.3 * particleFade)
                    );
                }
            }

            if (flashing) {
                Draw.color(HORIZON_EFFECT_COLORS.energy);
                Draw.alpha(centralFlash * 0.95);
                Fill.circle(e.x, e.y, 1.8 + flashProgress * 4.2);
                Draw.color(Color.white);
                Draw.alpha(centralFlash);
                Fill.circle(e.x, e.y, 0.9 + flashProgress * 2.5);
            } else if (initialFlash > 0) {
                Draw.color(HORIZON_EFFECT_COLORS.energy);
                Draw.alpha(initialFlash * 0.8);
                Fill.circle(e.x, e.y, 0.9 + progress * 5);
                Draw.color(Color.white);
                Draw.alpha(initialFlash);
                Fill.circle(e.x, e.y, 0.45 + progress * 2.2);
            }

            if (exploding) {
                // Horizon's secondary shards fill all directions around the
                // ring; the needle sprites themselves stay hidden on death.
                for (let i = 0; i < SHARD_COUNT; i++) {
                    const angle = i * (360 / SHARD_COUNT) + deathRotation;
                    const speed = SHARD_SPEED + (i % 5) * 1.1;
                    const distance = 1 + launchEase * speed;
                    const sx = e.x + Angles.trnsx(angle, distance, 0);
                    const sy = e.y + Angles.trnsy(angle, distance, 0);
                    const size = 0.8 * fade * (1 - explosionProgress * 0.35);
                    const spin = (i % 2 === 0 ? 1 : -1) * explosionProgress * 300;

                    Draw.color(HORIZON_EFFECT_COLORS.glow);
                    Draw.alpha(fade * 0.34);
                    Fill.rect(sx, sy, size * 1.25, size * 2.8, angle + spin);
                    Draw.color(
                        i % 6 === 0 ? Color.white : HORIZON_EFFECT_COLORS.energy
                    );
                    Draw.alpha(fade);
                    Fill.rect(sx, sy, size * 0.55, size * 1.9, angle + spin);
                }

                const coreFlash = Math.pow(1 - explosionProgress, 0.8);
                Draw.color(Color.white);
                Draw.alpha(coreFlash * fade);
                Fill.circle(e.x, e.y, 2.4 * coreFlash);
            }
        } finally {
            Draw.reset();
        }
    }
);

// ==========================================
// UNIT DESTROY EVENT
// ==========================================

const HORIZON_FX = {
    id: "horizon",
    type: UnitTypes.horizon,
    glow: HORIZON_EFFECT_COLORS.glow,
    baseTint: Color.white,
    warnTint: Color.valueOf("ffa070"),
    critTint: Color.valueOf("ff3b36"),
    deathTint: Color.valueOf("ff2a3a"),
    accent: HORIZON_EFFECT_COLORS.energy,
    intensity: 1.12,
    radius: RING_DRAW_SIZE * 0.5,
    initialFlashRadius: RING_DRAW_SIZE * 0.38,
    maxExplosionRadius: RING_DRAW_SIZE * 1.10,
    particleTravel: RING_DRAW_SIZE * 0.88,
    sphereRadius: RING_DRAW_SIZE * 0.60,
    haloRadius: RING_DRAW_SIZE * 1.00,
    shockwaveRadius: RING_DRAW_SIZE * 1.00,
    lightRadius: 8 * 16,
    initialFlashDuration: 5,
    timing: {
        hold: DEATH_HOLD,
        collapse: Math.round(SHARD_DURATION * DEATH_COLLAPSE_END),
        flash: Math.round(SHARD_DURATION * (DEATH_FLASH_END - DEATH_COLLAPSE_END)),
        burst: SHARD_DURATION - Math.round(SHARD_DURATION * DEATH_COLLAPSE_END) -
            Math.round(SHARD_DURATION * (DEATH_FLASH_END - DEATH_COLLAPSE_END))
    },
    rays: 18, sparks: 20, shockwaves: 2,
    deathEffect: horizonBreakEffect,
    snapshots: horizonVisualStates,
    spawnTimes: horizonSpawnTimes,
    rotationOf: snap => snap.animationRotation,
    makeFallback(unit, spawnTime) {
        return {
            x: unit.x + Angles.trnsx(unit.rotation, HALO_HEAD_OFFSET, 0),
            y: unit.y + Angles.trnsy(unit.rotation, HALO_HEAD_OFFSET, 0),
            time: Time.time,
            unitRotation: unit.rotation,
            animationRotation: unit.rotation + Time.time * RING_SPEED,
            spawnScale: AFX.unitScale(unit, HORIZON_FX),
            haloAlpha: 1,
            glowAlpha: 0.18,
            glowScale: 1.08,
            hpTint: Color.white,
            particleAlpha: 0.9
        };
    },
    // Stop health flicker, push the underlay red and bright for the overload.
    onFinalize(snap) {
        snap.haloAlpha = 1;
        snap.glowAlpha = Math.max(snap.glowAlpha, 0.55);
        snap.glowScale = Math.max(snap.glowScale, 1.2);
        snap.glowColor = HORIZON_FX.deathTint;
    }
};
AFX.register(HORIZON_FX);

// ==========================================
// COSMETIC ABILITY
// ==========================================

const horizonHalo = extend(Ability, {

    display: false,

    draw(unit) {
        if (unit == null || !unit.isAdded()) return;
        if (Vars.player == null || unit.team !== Vars.player.team()) return;

        if (unit.type !== UnitTypes.horizon) return;

        // ==================================
        // CHECK SPRITES
        // ==================================

        if (
            ringRegion == null ||
            !ringRegion.found() ||
            needleNW == null ||
            !needleNW.found() ||
            needleNE == null ||
            !needleNE.found() ||
            needleSW == null ||
            !needleSW.found() ||
            needleSE == null ||
            !needleSE.found() ||
            coreRegion == null ||
            !coreRegion.found()
        ) return;

        // ==================================
        // SPAWN GROW ANIMATION
        // ==================================

        const unitId = String(unit.id);

        if (horizonSpawnTimes[unitId] === undefined) {
            horizonSpawnTimes[unitId] = Time.time;
        }

        const elapsed =
            Time.time - horizonSpawnTimes[unitId];

        const spawnProgress = Math.max(
            0,
            Math.min(1, elapsed / SPAWN_DURATION)
        );

        const easedProgress =
            1 - Math.pow(1 - spawnProgress, 3);

        const spawnScale =
            SPAWN_START_SCALE +
            (1 - SPAWN_START_SCALE) * easedProgress;

        // ==================================
        // HP INTENSITY
        // ==================================

        // Universal health state: continuous, per-unit, eased.
        const hs = AFX.health(unit, HORIZON_FX);
        const hpTint = AFX.tint(hs, HORIZON_FX);
        const glowColor = AFX.glow(hs, HORIZON_FX);
        const haloAlpha = 1; // flicker is per component below, never global
        const glowAlpha = 0.18 + 0.58 * hs.sev;
        const glowScale = 1.08 + 0.28 * hs.sev;
        const particleAlpha = 0.9 - 0.45 * hs.warn + 0.20 * hs.crit;
        const drawScale = spawnScale * hs.wobble * AFX.unitScale(unit, HORIZON_FX) * HOLO_VISUAL_SCALE;
        const fRing = AFX.flicker(hs, 0);
        const fNE = AFX.flicker(hs, 1);
        const fNW = AFX.flicker(hs, 2);
        const fSW = AFX.flicker(hs, 3);
        const fSE = AFX.flicker(hs, 4);
        const fCore = AFX.flicker(hs, 5);
        const fSpark = AFX.flicker(hs, 6);
        const lightFlicker = AFX.flicker(hs, 97);

        // ==================================
        // POSITION
        // ==================================

        const offsetX = Angles.trnsx(
            unit.rotation,
            HALO_HEAD_OFFSET,
            0
        );
        const offsetY = Angles.trnsy(
            unit.rotation,
            HALO_HEAD_OFFSET,
            0
        );
        const x = unit.x + offsetX;
        const y = unit.y + offsetY;

        // ==================================
        // ROTATION
        // ==================================
        const animationRotation =
            unit.rotation + Time.time * RING_SPEED;

        const needlePulse = Mathf.sin(
            Time.time * (Math.PI * 2 / (60 * NEEDLE_CYCLE))
        );
        // The blades orbit with the ring and travel radially toward/away from the center; scale stays almost constant.
        const needleOrbitPulse = needlePulse * NEEDLE_RADIAL_PULSE;
        const needleScale = 1 + needlePulse * 0.045;

        let visualState = horizonVisualStates[unitId];
        if (visualState == null) {
            visualState = {};
            horizonVisualStates[unitId] = visualState;
        }
        visualState.x = x;
        visualState.y = y;
        visualState.time = Time.time;
        visualState.unitRotation = unit.rotation;
        visualState.animationRotation = animationRotation;
        visualState.spawnScale = drawScale;
        visualState.haloAlpha = haloAlpha;
        visualState.glowAlpha = glowAlpha;
        visualState.glowScale = glowScale;
        visualState.hpTint = hpTint;
        visualState.particleAlpha = particleAlpha;

        // Needle geometry is shared by the Bloom pass and the crisp pass (it used to
        // be declared only inside the crisp pass, which broke the Bloom pass).
        // Four pre-oriented needle sprites sit in the ring's diagonal gaps.
        // Keep their artwork facing inward; use a compact orbit radius so
        // each needle reaches toward the core instead of floating outside.
        const needleOrbit = (NEEDLE_ORBIT_RADIUS + needleOrbitPulse) * drawScale;
        const needleDrawSize = NEEDLE_SIZE * needleScale * drawScale;
        const needleGlowSize = needleDrawSize * glowScale;

        // The replacement needle sprites are individually pre-oriented toward
        // the center. Rotate their diagonal anchors together with the
        // spinning ring, while preserving their inward-facing sprite orientation.
        const needleNEX = x + Angles.trnsx(animationRotation + 45, needleOrbit, 0);
        const needleNEY = y + Angles.trnsy(animationRotation + 45, needleOrbit, 0);
        const needleNWX = x + Angles.trnsx(animationRotation + 135, needleOrbit, 0);
        const needleNWY = y + Angles.trnsy(animationRotation + 135, needleOrbit, 0);
        const needleSWX = x + Angles.trnsx(animationRotation + 225, needleOrbit, 0);
        const needleSWY = y + Angles.trnsy(animationRotation + 225, needleOrbit, 0);
        const needleSEX = x + Angles.trnsx(animationRotation + 315, needleOrbit, 0);
        const needleSEY = y + Angles.trnsy(animationRotation + 315, needleOrbit, 0);

        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, () => {
                try {
                    Draw.color(Color.white);
                    Draw.alpha(0.08 * fRing);
                    Draw.rect(ringRegion, x, y,
                        RING_DRAW_SIZE * drawScale,
                        RING_DRAW_SIZE * drawScale,
                        animationRotation);

                    Draw.alpha(0.20 * fCore);
                    Draw.rect(coreRegion, x, y,
                        CORE_SIZE * drawScale,
                        CORE_SIZE * drawScale,
                        unit.rotation);

                    Draw.alpha(0.06 * fNE);
                    Draw.rect(needleNE, needleNEX, needleNEY,
                        needleDrawSize, needleDrawSize, animationRotation);
                    Draw.alpha(0.06 * fNW);
                    Draw.rect(needleNW, needleNWX, needleNWY,
                        needleDrawSize, needleDrawSize, animationRotation);
                    Draw.alpha(0.06 * fSW);
                    Draw.rect(needleSW, needleSWX, needleSWY,
                        needleDrawSize, needleDrawSize, animationRotation);
                    Draw.alpha(0.06 * fSE);
                    Draw.rect(needleSE, needleSEX, needleSEY,
                        needleDrawSize, needleDrawSize, animationRotation);

                    Draw.color(Color.white);
                    for (let i = 0; i < 3; i++) {
                        const particlePhase = (Time.time * 0.035 + i / 3) % 1;
                        const particleAngle = unit.rotation + Time.time * 0.7 + i * 120;
                        const particleRadius = RING_DRAW_SIZE * 0.19 * drawScale;
                        const particleX = x + Angles.trnsx(particleAngle, particleRadius, 0);
                        const particleY = y + Angles.trnsy(particleAngle, particleRadius, 0);
                        const particleFade = Math.sin(particlePhase * Math.PI);

                        Draw.alpha(particleAlpha * fSpark * particleFade * 0.16);
                        Fill.circle(particleX, particleY,
                            0.11 * drawScale * (0.7 + 0.3 * particleFade));
                    }
                } finally {
                    Draw.reset();
                }
            });
        }

        Draw.draw(Layer.flyingUnit + 0.01, () => {

            // Tier 2 Aetherium holo emits world light at night; it drifts red as health falls.
            aetheriumHorizonNightGlow(x, y, drawScale * lightFlicker, glowColor);

            // Glow underlay (drifts toward crimson with health).
            Draw.color(glowColor);
            Draw.alpha(glowAlpha * fRing);
            Draw.rect(ringRegion, x, y,
                RING_DRAW_SIZE * glowScale * drawScale,
                RING_DRAW_SIZE * glowScale * drawScale,
                animationRotation);
            Draw.alpha(glowAlpha * fNE);
            Draw.rect(needleNE, needleNEX, needleNEY,
                needleGlowSize, needleGlowSize, animationRotation);
            Draw.alpha(glowAlpha * fNW);
            Draw.rect(needleNW, needleNWX, needleNWY,
                needleGlowSize, needleGlowSize, animationRotation);
            Draw.alpha(glowAlpha * fSW);
            Draw.rect(needleSW, needleSWX, needleSWY,
                needleGlowSize, needleGlowSize, animationRotation);
            Draw.alpha(glowAlpha * fSE);
            Draw.rect(needleSE, needleSEX, needleSEY,
                needleGlowSize, needleGlowSize, animationRotation);
            Draw.alpha(glowAlpha * fCore);
            Draw.rect(coreRegion, x, y,
                CORE_SIZE * glowScale * drawScale,
                CORE_SIZE * glowScale * drawScale,
                unit.rotation);

            // Crisp artwork pass.
            Draw.color(hpTint);
            Draw.alpha(fRing);
            Draw.rect(ringRegion, x, y,
                RING_DRAW_SIZE * drawScale,
                RING_DRAW_SIZE * drawScale,
                animationRotation);
            Draw.alpha(fNE);
            Draw.rect(needleNE, needleNEX, needleNEY,
                needleDrawSize, needleDrawSize, animationRotation);
            Draw.alpha(fNW);
            Draw.rect(needleNW, needleNWX, needleNWY,
                needleDrawSize, needleDrawSize, animationRotation);
            Draw.alpha(fSW);
            Draw.rect(needleSW, needleSWX, needleSWY,
                needleDrawSize, needleDrawSize, animationRotation);
            Draw.alpha(fSE);
            Draw.rect(needleSE, needleSEX, needleSEY,
                needleDrawSize, needleDrawSize, animationRotation);
            Draw.alpha(fCore);
            Draw.rect(coreRegion, x, y,
                CORE_SIZE * drawScale,
                CORE_SIZE * drawScale,
                unit.rotation);

            // Small sparks orbit around the ring.
            Draw.color(HORIZON_EFFECT_COLORS.energy);
            for (let i = 0; i < 3; i++) {
                const particlePhase = (Time.time * 0.035 + i / 3) % 1;
                const particleAngle = unit.rotation + Time.time * 0.7 + i * 120;
                const particleRadius = RING_DRAW_SIZE * 0.19 * drawScale;
                const particleX = x + Angles.trnsx(particleAngle, particleRadius, 0);
                const particleY = y + Angles.trnsy(particleAngle, particleRadius, 0);
                const particleFade = Math.sin(particlePhase * Math.PI);

                Draw.alpha(particleAlpha * fSpark * particleFade);
                Fill.circle(
                    particleX,
                    particleY,
                    0.11 * drawScale * (0.7 + 0.3 * particleFade)
                );
            }

            Draw.reset();
        });
    }
});

// ==========================================
// REGISTER
// ==========================================

UnitTypes.horizon.abilities.add(horizonHalo);

print("[AETHERIUM] Horizon T2 cosmetic registered!");