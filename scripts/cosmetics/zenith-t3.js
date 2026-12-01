"use strict";

const AFX = require("aetherium-fx");

function aetheriumNightCycleFactor() {
    var mode = Core.settings.getString("aetherium-night-mode", "auto");
    if (mode === "night") return 1;
    if (mode === "day") return 0;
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
const AETHERIUMZENITHNIGHTGLOW_COLOR = Color.valueOf("ffa665");

function aetheriumZenithNightGlow(x, y, visualAlpha, color) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null) return;
    if (Vars.state.rules.lighting !== true) return;
    const nightFactor = aetheriumNightCycleFactor();
    const alpha = Mathf.clamp(visualAlpha === undefined ? 1 : visualAlpha) * nightFactor;
    if (alpha <= 0.001) return;
    const pulse = 0.97 + 0.03 * Mathf.sin(Time.time * 0.045 + 3 * 0.7);
    try {
        Drawf.light(x, y, Vars.tilesize * 24, color == null ? AETHERIUMZENITHNIGHTGLOW_COLOR : color, 0.68 * alpha *
            pulse);
    } catch (error) {}
}

function aetheriumZenithBloomActive() {
    return !Vars.headless && Vars.renderer != null && Vars.renderer.bloom != null;
}
const ZENITH_SIZE = 23;
const OUTER_SWAY_DEG = 5;
const OUTER_SWAY_SPEED = 0.014;
const INNER_RING_SCALE = 0.81;
const INNER_DECO_SCALE = 0.81;
const SHOW_INNER_DECO = false;
const SHOW_IDLE_AURA = false;
const CORE_RING_ALPHA = 0.5;
const BLADE_BREATH = 0.55;
const BLADE_BREATH_SPEED = 0.05;
const BLADE_WOBBLE_DEG = 2.5;
const BLADE_WOBBLE_SPEED = 0.021;
const BLADE_FACE_OFFSET = 180;
const OUTER_PULSE_SPEED = 0.045;
const OUTER_PULSE_AMOUNT = 0.025;
const INNER_SPEED = -0.20;
const INNER_PULSE_SPEED = 0.065;
const INNER_PULSE_AMOUNT = 0.035;
const BLADE_SIZE = 7.4;
const BLADE_ORBIT_RADIUS = 9.1;
const BLADE_BASE_ANGLES = [45, 135, 315, 225];
const CORE_PULSE_SPEED = 0.12;
const CORE_PULSE_AMOUNT = 0.16;
const SPAWN_DURATION = 30;
const HP_MEDIUM_START = 0.60;
const HP_CRITICAL_START = 0.30;
const HP_MEDIUM_FLICKER_SPEED = 0.28;
const HP_CRITICAL_FLICKER_SPEED = 0.65;
const HP_MEDIUM_TINT = Color.valueOf("ffb8bb");
const HP_CRITICAL_TINT = Color.valueOf("ff303a");
const SHARD_COUNT = 6;
const SHARD_START_RADIUS = 25.0;
const SHARD_END_RADIUS = 31.0;
const SHARD_SIZE = 1.8;
const SHARD_ORBIT_SPEED = 0.028;
const SHARD_ROTATION_SPEED = 0.09;
const DASHED_ORBIT_SPEED = -0.27;
const DASHED_ORBIT_SCALE = 1.22;
const DIAMOND_ORBIT_SPEED = -0.045;
const DIAMOND_INNER_RADIUS = 20.0;
const DIAMOND_OUTER_RADIUS = 25.0;
const DIAMOND_ORBIT_SIZE = 1.5;
const EXPECTED_DIAMOND_NAMES = ["aetherium-zenith_t3_diamond_01",
    "aetherium-zenith_t3_diamond_02", "aetherium-zenith_t3_diamond_03",
    "aetherium-zenith_t3_diamond_04", "aetherium-zenith_t3_diamond_05",
    "aetherium-zenith_t3_diamond_06", "aetherium-zenith_t3_diamond_07",
    "aetherium-zenith_t3_diamond_08"
];

const DEATH_HOLD_TIME = 24;
const DEATH_COLLAPSE_TIME = 24;
const DEATH_FLASH_TIME = 6;
const DEATH_EXPLOSION_TIME = 60;
const DEATH_DURATION = DEATH_HOLD_TIME + DEATH_COLLAPSE_TIME + DEATH_FLASH_TIME + DEATH_EXPLOSION_TIME;
const DEATH_EFFECT_CLIP = 72;
const DEATH_SHARD_COUNT = SHARD_COUNT;
const ZENITH_EFFECT_COLORS = {
    tint: Color.valueOf("ffa665"),
    glow: Color.valueOf("ffa665"),
    energy: Color.valueOf("ffa665")
};

const ZENITH_HOLO_OFFSET = -6;
const EXPECTED_SHARD_NAMES = ["aetherium-zenith_t3_shard_1",
    "aetherium-zenith_t3_shard_2", "aetherium-zenith_t3_shard_3",
    "aetherium-zenith_t3_shard_4", "aetherium-zenith_t3_shard_5"
];

let outerRegion = null;
let innerRegion = null;
let innerDecoRegion = null;
let bladeNE = null;
let bladeNW = null;
let bladeSE = null;
let bladeSW = null;
let bladeRegions = [];
let coreRegion = null;
let coreRingRegion = null;
let dashedOrbitRegion = null;
let diamondRegions = [];
let shardRegions = [];
const zenithSpawnTimes = Object.create(null);
const zenithVisualStates = Object.create(null);

function zenithSpriteReady(region) {
    return region != null && region.found();
}

function zenithBladeDX(index, rotation, radius) {
    return Angles.trnsx(BLADE_BASE_ANGLES[index], radius, 0);
}

function zenithBladeDY(index, rotation, radius) {
    return Angles.trnsy(BLADE_BASE_ANGLES[index], radius, 0);
}

function zenithOuterAngle(t) {
    return OUTER_SWAY_DEG * Mathf.sin(t * OUTER_SWAY_SPEED);
}

function zenithBladeWobble(t) {
    return BLADE_WOBBLE_DEG * Mathf.sin(t * BLADE_WOBBLE_SPEED + 1.3);
}

function zenithBladeBreath(t) {
    return BLADE_BREATH * Mathf.sin(t * BLADE_BREATH_SPEED);
}

function zenithDrawOrbitalAccents(x, y, time, scale, alpha, tint, mode, progress) {
    if (scale === undefined) scale = 1;
    if (alpha === undefined) alpha = 1;
    if (tint === undefined) tint = ZENITH_EFFECT_COLORS.tint;
    if (mode === undefined) mode = 1;
    if (progress === undefined) progress = 0;
    if (mode !== 2 && !SHOW_IDLE_AURA) return;
    const p = Mathf.clamp(progress);
    const collapse = mode === 0 ? p * p * (3 - 2 * p) : 0;
    const launch = mode === 2 ? 1 - Math.pow(1 - p, 3) : 0;
    let trackScale = 1;
    let trackAlpha = alpha;
    if (mode === 0) {
        trackScale = 1 - collapse * 0.92;
        trackAlpha *= 1 - collapse * 0.45;
    } else if (mode === 2) {
        trackScale = 0.08 + launch * 2.15;
        trackAlpha *= Math.pow(1 - p, 0.9);
    }
    if (zenithSpriteReady(dashedOrbitRegion) && trackAlpha > 0.001) {
        const trackSize = ZENITH_SIZE * DASHED_ORBIT_SCALE * scale * trackScale;
        zenithDrawEffectSprite(dashedOrbitRegion, x, y, trackSize, trackSize, time * DASHED_ORBIT_SPEED, trackAlpha,
            0.10, tint, tint);
    }
    if (diamondRegions.length === 0) return;
    const count = Math.min(diamondRegions.length, 6);
    const breathing = 1 + Mathf.sin(time * 0.018) * 0.012;
    for (let i = 0; i < count; i++) {
        const phase = i * (360 / count);
        const angle = phase + time * DIAMOND_ORBIT_SPEED;
        const radius = (i % 2 === 0 ? DIAMOND_INNER_RADIUS : DIAMOND_OUTER_RADIUS) * breathing * (mode === 2 && !
            SHOW_IDLE_AURA ? launch : 1);
        let dx = Math.cos(angle * Math.PI / 180) * radius;
        let dy = Math.sin(angle * Math.PI / 180) * radius;
        let diamondScale = 0.88 + (i % 3) * 0.07;
        let diamondAlpha = alpha;
        if (mode === 0) {
            const factor = 1 - collapse * 0.96;
            dx *= factor;
            dy *= factor;
            diamondScale *= 1 - collapse * 0.5;
            diamondAlpha *= 1 - collapse * 0.72;
        } else if (mode === 2) {
            const travel = launch * (20 + (i % 4) * 2.5);
            dx += Math.cos(angle * Math.PI / 180) * travel;
            dy += Math.sin(angle * Math.PI / 180) * travel;
            diamondScale *= 1 - launch * 0.22;
            diamondAlpha *= Math.pow(1 - p, 0.9);
        }
        const spriteRotation = i * 47 + time * (0.07 + (i % 3) * 0.012);
        const size = DIAMOND_ORBIT_SIZE * scale * diamondScale;
        const flicker = 0.94 + 0.06 * Mathf.sin(time * 0.045 + i * 1.7);
        zenithDrawEffectSprite(diamondRegions[i], x + dx * scale,
            y + dy * scale, size, size, spriteRotation, diamondAlpha * flicker,
            0.075, tint, Color.white);
    }
}

function zenithDrawEffectSprite(region, x, y, width, height, rotation, alpha, glowAmount, tintColor, baseTint) {
    if (!zenithSpriteReady(region) || alpha <= 0) return;
    if (glowAmount === undefined) glowAmount = 0.34;
    if (tintColor === undefined) tintColor = ZENITH_EFFECT_COLORS.tint;
    if (baseTint === undefined) baseTint = Color.white;
    if (glowAmount > 0) {
        Draw.color(tintColor);
        Draw.alpha(alpha * glowAmount);
        Draw.rect(region, x, y, width, height, rotation);
    }
    Draw.color(baseTint);
    Draw.alpha(alpha);
    Draw.rect(region, x, y, width, height, rotation);
}

function zenithDrawDeathBody(x, y, timeAtDeath, elapsed, mode, progress, spawnScale, spawnAlpha, hpTint, flickerAlpha,
    snapshotFrame) {
    const freezeUntil = DEATH_HOLD_TIME + DEATH_COLLAPSE_TIME + DEATH_FLASH_TIME;
    const animationTime = timeAtDeath + (elapsed < freezeUntil ? 0 : elapsed);
    const frame = snapshotFrame != null ? snapshotFrame : null;
    const outerPulse = frame != null ? frame.outerPulse : 1 + OUTER_PULSE_AMOUNT * Mathf.sin(timeAtDeath *
        OUTER_PULSE_SPEED);
    const innerPulse = frame != null ? frame.innerPulse : 1 + INNER_PULSE_AMOUNT * Mathf.sin(timeAtDeath *
        INNER_PULSE_SPEED);
    const corePulse = frame != null ? frame.corePulse : 1 + CORE_PULSE_AMOUNT * Mathf.sin(timeAtDeath *
        CORE_PULSE_SPEED);
    const collapseEase = mode === 0 ? progress * progress * (3 - 2 * progress) : mode === 1 ? 1 : 0;
    const launchEase = mode === 2 ? 1 - Math.pow(1 - progress, 3) : 0;
    const alpha = mode === 0 ? spawnAlpha : mode === 1 ? spawnAlpha * (1 - progress * 0.45) : spawnAlpha * Math.pow(1 -
        progress, 1.15);
    const glowAmount = mode === 0 ? 0.62 : 0.82;
    const bodyAlpha = alpha * (flickerAlpha === undefined ? 1 : flickerAlpha);
    const criticalIntensity = elapsed < DEATH_HOLD_TIME ? Mathf.clamp((elapsed - DEATH_HOLD_TIME * 0.5) / Math.max(1,
        DEATH_HOLD_TIME * 0.5)) : 0;
    const deathComponentAlpha = function(index) {
        if (criticalIntensity <= 0) return bodyAlpha;
        const rate = (0.58 + (index % 5) * 0.095) * (1 + criticalIntensity * 2.4);
        const wave = 0.5 + 0.5 * Math.sin(elapsed * rate + index * 1.713 + timeAtDeath * 0.031);
        const dropout = 0.5 + 0.5 * Math.sin(elapsed * (rate * 1.83) + index * 2.417);
        const instability = 0.18 + wave * 0.48 + dropout * 0.34;
        return bodyAlpha * (1 - criticalIntensity * (1 - instability));
    };
    if (hpTint === undefined) hpTint = Color.white;
    const outerRotation = (frame != null ? frame.outerRotation : zenithOuterAngle(timeAtDeath)) + (mode === 2 ?
        launchEase * 220 : 0);
    const innerRotation = (frame != null ? frame.innerRotation : timeAtDeath * INNER_SPEED) - (mode === 2 ? launchEase *
        240 : 0);
    const outerScale = mode === 0 ? 1 - collapseEase * 0.94 : mode === 1 ? 0.06 : 0.06 + launchEase * 2.05;
    const innerScale = mode === 0 ? 1 - collapseEase * 0.94 : mode === 1 ? 0.06 : 0.06 + launchEase * 2.25;
    const decoScale = mode === 0 ? 1 - collapseEase * 0.92 : mode === 1 ? 0.08 : 0.08 + launchEase * 1.9;
    zenithDrawEffectSprite(outerRegion, x, y, ZENITH_SIZE * outerPulse * spawnScale * outerScale,
        ZENITH_SIZE * outerPulse * spawnScale * outerScale,
        outerRotation, deathComponentAlpha(0), glowAmount, ZENITH_EFFECT_COLORS.tint,
        hpTint);
    zenithDrawEffectSprite(innerRegion, x, y, ZENITH_SIZE * INNER_RING_SCALE * innerPulse * spawnScale * innerScale,
        ZENITH_SIZE * INNER_RING_SCALE * innerPulse * spawnScale * innerScale,
        innerRotation, deathComponentAlpha(1), glowAmount, ZENITH_EFFECT_COLORS.tint,
        hpTint);
    zenithDrawEffectSprite(innerDecoRegion, x, y, ZENITH_SIZE * INNER_DECO_SCALE * spawnScale * decoScale,
        ZENITH_SIZE * INNER_DECO_SCALE * spawnScale * decoScale,
        innerRotation * 1.15, SHOW_INNER_DECO ? deathComponentAlpha(2) : 0,
        glowAmount, ZENITH_EFFECT_COLORS.tint, hpTint);
    const deathOuterRotation = frame != null ? frame.outerRotation : zenithOuterAngle(timeAtDeath);
    const bladeScale = mode === 0 ? 1 - collapseEase * 0.84 : mode === 1 ? 0.16 : 0.16 + launchEase * 1.35;
    const bladeRadiusFactor = mode === 0 ? 1 - collapseEase : 0;
    for (let i = 0; i < bladeRegions.length; i++) {
        let bladeRotation = frame != null ? frame.bladeRotation : zenithBladeWobble(timeAtDeath);
        let bladeDirRotation = bladeRotation;
        let bladeRadius = mode === 2 ? launchEase * (13 + i * 2.2) : (BLADE_ORBIT_RADIUS + zenithBladeBreath(
            timeAtDeath)) * spawnScale * bladeRadiusFactor;
        zenithDrawEffectSprite(bladeRegions[i], x + zenithBladeDX(i,
                bladeDirRotation, bladeRadius), y + zenithBladeDY(i,
                bladeDirRotation, bladeRadius), BLADE_SIZE * spawnScale * bladeScale,
            BLADE_SIZE * spawnScale * bladeScale, bladeRotation + BLADE_FACE_OFFSET + (mode === 2 ? launchEase * (
                i % 2 === 0 ? 95 : -95) : 0),
            deathComponentAlpha(7 + i), 0.12, ZENITH_EFFECT_COLORS.tint,
            hpTint);
    }
    zenithDrawOrbitalAccents(x, y, animationTime, spawnScale,
        deathComponentAlpha(11) * (mode === 2 ? Math.pow(1 - progress,
            0.9) : 0.92), hpTint, mode === 2 ? 2 : (mode === 1 ? 1 : 0),
        mode === 0 ? progress : 1);
    zenithDrawDeathParticles(x, y, timeAtDeath, elapsed, mode,
        progress, spawnScale, spawnAlpha, hpTint, bodyAlpha > 0.0001 ? deathComponentAlpha(12) / bodyAlpha : 0);
    const coreRingScale = mode === 0 ? 1 - collapseEase * 0.94 : mode === 1 ? 0.06 : 0.06 + launchEase * 3.8;
    const coreScale = mode === 0 ? 1 - collapseEase * 0.82 : mode === 1 ? 0.18 : 0.18 + launchEase * 3.0;
    zenithDrawEffectSprite(coreRingRegion, x, y, ZENITH_SIZE * 0.19 * corePulse * spawnScale * coreRingScale,
        ZENITH_SIZE * 0.19 * corePulse * spawnScale * coreRingScale,
        -innerRotation, deathComponentAlpha(13) * CORE_RING_ALPHA,
        glowAmount, ZENITH_EFFECT_COLORS.tint, hpTint);
    zenithDrawEffectSprite(coreRegion, x, y, ZENITH_SIZE * 0.10 * corePulse * spawnScale * coreScale,
        ZENITH_SIZE * 0.10 * corePulse * spawnScale * coreScale,
        0, deathComponentAlpha(14), glowAmount, ZENITH_EFFECT_COLORS.tint,
        hpTint);
}

function zenithDrawIdleShards(x, y, time, scale, alpha, tint) {
    if (!SHOW_IDLE_AURA) return;
    if (shardRegions.length === 0 || alpha <= 0.001) return;
    for (let i = 0; i < SHARD_COUNT; i++) {
        const region = shardRegions[i % shardRegions.length];
        if (!zenithSpriteReady(region)) continue;
        const phase = i * (360 / SHARD_COUNT) + (i % 3) * 8;
        const speed = SHARD_ORBIT_SPEED * (0.82 + (i % 5) * 0.08);
        const angle = phase + time * speed + Mathf.sin(time * 0.012 + i * 1.9) * 4;
        const baseRadius = SHARD_START_RADIUS + (SHARD_END_RADIUS - SHARD_START_RADIUS) * (i % 4) / 3;
        const radius = baseRadius + Mathf.sin(time * 0.022 + i * 2.3) * 1.35;
        const size = SHARD_SIZE * (0.78 + (i % 4) * 0.09) * scale;
        const shardAlpha = alpha * (0.34 + (i % 4) * 0.09);
        const rotation = i * 37 + time * (SHARD_ROTATION_SPEED + (i % 4) * 0.018);
        zenithDrawEffectSprite(region, x + Angles.trnsx(angle, radius * scale,
                0), y + Angles.trnsy(angle, radius * scale, 0), size,
            size, rotation, shardAlpha, 0.08, ZENITH_EFFECT_COLORS.energy,
            tint);
    }
}

function zenithDrawDeathParticles(x, y, timeAtDeath, elapsedSinceDeath, phase, progress, spawnScale, spawnAlpha, hpTint,
    flickerAlpha) {
    if (flickerAlpha === undefined) flickerAlpha = 1;
    if (shardRegions.length === 0) return;
    if (phase === 0 && !SHOW_IDLE_AURA) return;
    const count = DEATH_SHARD_COUNT;
    const hold = elapsedSinceDeath < DEATH_HOLD_TIME;
    const p = Mathf.clamp(progress);
    const ease = p * p * (3 - 2 * p);
    for (let i = 0; i < count; i++) {
        const region = shardRegions[i % shardRegions.length];
        if (!zenithSpriteReady(region)) continue;
        const phaseAngle = i * (360 / count) + (i % 3) * 8;
        const seed = i + 1;
        let angle = phaseAngle + timeAtDeath * (0.025 + (i % 4) * 0.004);
        let radius;
        let size;
        let alpha;
        let rotation = phaseAngle + timeAtDeath * (0.06 + (i % 3) * 0.012);
        if (phase === 0) {
            const speed = SHARD_ORBIT_SPEED * (0.82 + (i % 5) * 0.08);
            angle = phaseAngle + timeAtDeath * speed + Mathf.sin(timeAtDeath * 0.012 + i * 1.9) * 4;
            const baseRadius = SHARD_START_RADIUS + (SHARD_END_RADIUS - SHARD_START_RADIUS) * (i % 4) / 3;
            const orbit = baseRadius + Mathf.sin(timeAtDeath * 0.022 + i * 2.3) * 1.35;
            const collapse = hold ? 0 : ease;
            radius = orbit * (1 - collapse * 0.96) * spawnScale;
            size = SHARD_SIZE * (0.78 + (i % 4) * 0.09) * spawnScale * (1 - collapse * 0.55);
            alpha = spawnAlpha * 0.10 * (0.34 + (i % 4) * 0.09) * (1 - collapse * 0.55);
            rotation = i * 37 + timeAtDeath * (SHARD_ROTATION_SPEED + (i % 4) * 0.018);
        } else if (phase === 1) {
            radius = (2.8 + (i % 5) * 0.72) * spawnScale;
            size = 0.78 * (0.82 + (i % 3) * 0.08) * spawnScale;
            alpha = spawnAlpha * 0.28 * (0.75 + (i % 4) * 0.06);
            angle += timeAtDeath * 0.035;
            rotation += elapsedSinceDeath * (0.12 + (i % 4) * 0.025);
        } else {
            const launch = 1 - Math.pow(1 - p, 3);
            const travel = 24 + (i % 5) * 4.5 + (i % 3) * 1.8;
            radius = (3.0 + launch * travel) * spawnScale;
            size = 1.35 * (0.82 + (i % 4) * 0.07) * spawnScale * (1 - p * 0.22);
            alpha = spawnAlpha * Math.pow(1 - p, 1.1) * (0.34 + (i % 4) * 0.07);
            angle += timeAtDeath * 0.035;
            rotation += elapsedSinceDeath * (0.18 + (i % 5) * 0.035);
        }
        zenithDrawEffectSprite(region, x + Angles.trnsx(angle, radius,
                0), y + Angles.trnsy(angle, radius, 0), size, size,
            rotation, alpha * flickerAlpha, 0.08, ZENITH_EFFECT_COLORS.energy,
            phase === 2 ? ZENITH_EFFECT_COLORS.energy : hpTint);
    }
}

Events.on(ClientLoadEvent, () => {
    outerRegion = Core.atlas.find("aetherium-zenith_t3_outer");
    innerRegion = Core.atlas.find("aetherium-zenith_t3_inner_ring");
    innerDecoRegion = Core.atlas.find("aetherium-zenith_t3_inner_deco");
    bladeNE = Core.atlas.find("aetherium-zenith_t3_blade_ne");
    bladeNW = Core.atlas.find("aetherium-zenith_t3_blade_nw");
    bladeSE = Core.atlas.find("aetherium-zenith_t3_blade_se");
    bladeSW = Core.atlas.find("aetherium-zenith_t3_blade_sw");
    bladeRegions = [bladeNE,
        bladeNW, bladeSE, bladeSW
    ];
    coreRegion = Core.atlas.find("aetherium-zenith_t3_core");
    coreRingRegion = Core.atlas.find("aetherium-zenith_t3_core_ring");
    dashedOrbitRegion = Core.atlas.find("aetherium-zenith_t3_outer_dashed_orbit");
    diamondRegions = [];
    for (let i = 0; i < EXPECTED_DIAMOND_NAMES.length; i++) {
        let diamond = Core.atlas.find(EXPECTED_DIAMOND_NAMES[i]);
        if (!zenithSpriteReady(diamond)) {
            diamond = Core.atlas.find(EXPECTED_DIAMOND_NAMES[i].replace("aetherium-", ""));
        }
        if (zenithSpriteReady(diamond)) diamondRegions.push(diamond);
        print("[AETHERIUM] Zenith diamond " + (i + 1) + ": " + (zenithSpriteReady(diamond) ? "OK" : "MISSING"));
    }
    shardRegions = [];
    for (let i = 0; i < EXPECTED_SHARD_NAMES.length; i++) {
        let region = Core.atlas.find(EXPECTED_SHARD_NAMES[i]);
        if (!zenithSpriteReady(region)) {
            let plainName = EXPECTED_SHARD_NAMES[i].replace("aetherium-", "");
            region = Core.atlas.find(plainName);
        }
        let found = zenithSpriteReady(region);
        print("[AETHERIUM] Zenith shard " + (i + 1) + ": " + (found ? "OK" : "MISSING"));
        if (found) shardRegions.push(region);
    }
    const requiredNames = ["outer", "inner ring", "inner deco",
        "blade NE", "blade NW", "blade SE", "blade SW", "core",
        "core ring"
    ];
    const requiredRegions = [outerRegion,
        innerRegion, innerDecoRegion, bladeNE, bladeNW, bladeSE,
        bladeSW, coreRegion, coreRingRegion
    ];
    let missingRequired = 0;
    for (let i = 0; i < requiredRegions.length; i++) {
        let found = zenithSpriteReady(requiredRegions[i]);
        if (!found) missingRequired++;
        print("[AETHERIUM] Zenith " + requiredNames[i] + ": " + (found ? "OK" : "MISSING"));
    }
    if (!zenithSpriteReady(dashedOrbitRegion)) {
        print("[AETHERIUM] WARNING: Zenith outer dashed orbit missing");
    }
    if (diamondRegions.length !== EXPECTED_DIAMOND_NAMES.length) {
        print("[AETHERIUM] WARNING: Zenith diamond regions loaded " + diamondRegions.length + "/" +
            EXPECTED_DIAMOND_NAMES.length);
    }
    if (shardRegions.length !== EXPECTED_SHARD_NAMES.length) {
        print("[AETHERIUM] WARNING: Zenith shard regions loaded " + shardRegions.length + "/" +
            EXPECTED_SHARD_NAMES.length);
    }
    if (missingRequired > 0) {
        print("[AETHERIUM] WARNING: missing required Zenith sprites: " + missingRequired);
    }
    try {
        Vars.ui.showInfoToast("[AETHERIUM] Zenith T3 Orbital | diamond " + diamondRegions.length + "/" +
            EXPECTED_DIAMOND_NAMES.length, 6);
    } catch (e) {}
});

const zenithT3Cosmetic = extend(Ability, {
    display: false,
    draw(unit) {
        if (unit == null || !unit.isAdded()) return;
        if (Vars.player == null || unit.team !== Vars.player.team()) return;
        if (unit.type !== UnitTypes.zenith) return;
        if (!zenithSpriteReady(outerRegion) || !zenithSpriteReady(innerRegion) || !zenithSpriteReady(
                innerDecoRegion) || !zenithSpriteReady(bladeNE) || !zenithSpriteReady(bladeNW) || !
            zenithSpriteReady(bladeSE) || !zenithSpriteReady(bladeSW) || !zenithSpriteReady(coreRegion) || !
            zenithSpriteReady(coreRingRegion)) return;
        const unitId = String(unit.id);
        if (zenithSpawnTimes[unitId] === undefined) {
            zenithSpawnTimes[unitId] = Time.time;
        }
        const spawnProgress = Math.max(0, Math.min(1, (Time.time - zenithSpawnTimes[unitId]) / SPAWN_DURATION));
        const spawnEase = 1 - Math.pow(1 - spawnProgress,
            3);
        const spawnScale = spawnEase;
        const spawnAlpha = spawnEase;
        const holoOffsetX = Angles.trnsx(unit.rotation,
            ZENITH_HOLO_OFFSET, 0);
        const holoOffsetY = Angles.trnsy(unit.rotation,
            ZENITH_HOLO_OFFSET, 0);
        const x = unit.x + holoOffsetX;
        const y = unit.y + holoOffsetY;
        const time = Time.time;
        const hs = AFX.health(unit,
            ZENITH_FX);
        const hpRatio = hs.hp;
        const hpTint = AFX.tint(hs,
            ZENITH_FX);
        const lightColor = AFX.glow(hs, ZENITH_FX);
        const drawScale = spawnScale * hs.wobble * AFX.unitScale(unit,
            ZENITH_FX);
        const f0 = AFX.flicker(hs, 0);
        const f1 = AFX.flicker(hs,
            1);
        const f2 = AFX.flicker(hs, 2);
        const f11 = AFX.flicker(hs,
            11);
        const f12 = AFX.flicker(hs, 12);
        const f13 = AFX.flicker(hs,
            13);
        const outerRotation = zenithOuterAngle(time);
        const innerRotation = time * INNER_SPEED;
        const bladeRotation = zenithBladeWobble(time);
        const outerPulse = 1 + OUTER_PULSE_AMOUNT * Mathf.sin(time * OUTER_PULSE_SPEED);
        const innerPulse = 1 + INNER_PULSE_AMOUNT * Mathf.sin(time * INNER_PULSE_SPEED);
        const corePulse = 1 + CORE_PULSE_AMOUNT * Mathf.sin(time * CORE_PULSE_SPEED);
        let visualState = zenithVisualStates[unitId];
        if (visualState == null) {
            visualState = {};
            zenithVisualStates[unitId] = visualState;
        }
        visualState.x = x;
        visualState.y = y;
        visualState.time = time;
        visualState.spawnScale = drawScale;
        visualState.spawnAlpha = spawnAlpha;
        visualState.hpTint = hpTint;
        visualState.hpFlickerSpeed = hpRatio <= HP_CRITICAL_START ? HP_CRITICAL_FLICKER_SPEED : hpRatio <=
            HP_MEDIUM_START ? HP_MEDIUM_FLICKER_SPEED : 0;
        visualState.hpRatio = hpRatio;
        visualState.drawScale = drawScale;
        visualState.health = hs;
        visualState.outerRotation = outerRotation;
        visualState.innerRotation = innerRotation;
        visualState.bladeRotation = bladeRotation;
        visualState.outerPulse = outerPulse;
        visualState.innerPulse = innerPulse;
        visualState.corePulse = corePulse;
        visualState.f0 = f0;
        visualState.f1 = f1;
        visualState.f2 = f2;
        visualState.f11 = f11;
        visualState.f12 = f12;
        visualState.f13 = f13;
        visualState.frame = {
            outerRotation: outerRotation,
            innerRotation: innerRotation,
            bladeRotation: bladeRotation,
            outerPulse: outerPulse,
            innerPulse: innerPulse,
            corePulse: corePulse,
            bladeSpin: 0
        };
        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, () => {
                try {
                    zenithDrawIdleAssembly(visualState, true);
                } finally {
                    Draw.reset();
                }
            });
        }
        Draw.draw(Layer.flyingUnit + 0.01, () => {
            try {
                aetheriumZenithNightGlow(x, y, spawnAlpha * AFX.flicker(hs, 98), lightColor);
                zenithDrawIdleAssembly(visualState, false);
            } finally {
                Draw.reset();
            }
        });
    }
});

function zenithDrawIdleSprite(region, x, y, size, rotation, alpha) {
    if (region == null || alpha <= 0.001) return;
    Draw.alpha(alpha);
    Draw.rect(region, x, y, size, size, rotation);
}

function zenithDrawIdleAssembly(s, bloomPass) {
    const a = s.spawnAlpha;
    const k = s.drawScale;
    const tint = bloomPass ? Color.white : s.hpTint;
    const bladeRadius = (BLADE_ORBIT_RADIUS + zenithBladeBreath(s.time)) * k;
    Draw.color(tint);
    zenithDrawIdleSprite(outerRegion, s.x, s.y, ZENITH_SIZE * s.outerPulse * k, s.outerRotation, a * s.f0 * (bloomPass ?
        0.06 : 1));
    zenithDrawIdleSprite(innerRegion, s.x, s.y, ZENITH_SIZE * INNER_RING_SCALE * s.innerPulse * k, s.innerRotation, a *
        s.f1 * (bloomPass ? 0.10 : 1));
    if (SHOW_INNER_DECO) {
        zenithDrawIdleSprite(innerDecoRegion, s.x, s.y, ZENITH_SIZE * INNER_DECO_SCALE * k, s.innerRotation * 1.15, a *
            (bloomPass ? s.f1 * 0.10 : s.f2));
    }
    for (let i = 0; i < bladeRegions.length; i++) {
        const flicker = bloomPass ? 0.12 : AFX.flicker(s.health, 7 + i);
        const radius = bladeRadius;
        zenithDrawIdleSprite(bladeRegions[i], s.x + zenithBladeDX(i,
                s.bladeRotation, radius), s.y + zenithBladeDY(i, s.bladeRotation,
                radius), BLADE_SIZE * k, s.bladeRotation + BLADE_FACE_OFFSET,
            a * flicker);
    }
    zenithDrawOrbitalAccents(s.x, s.y, s.time, k, a * (bloomPass ? 0.18 * s.f11 : s.f11), s.hpTint);
    zenithDrawIdleShards(s.x, s.y, s.time, k, a * (bloomPass ? 0.10 * s.f11 : AFX.flicker(s.health, 15)), s.hpTint);
    Draw.color(tint);
    zenithDrawIdleSprite(coreRingRegion, s.x, s.y, ZENITH_SIZE * 0.19 * s.corePulse * k,
        -s.innerRotation, a * s.f12 * (bloomPass ? 0.22 : CORE_RING_ALPHA));
    zenithDrawIdleSprite(coreRegion, s.x, s.y, ZENITH_SIZE * 0.10 * s.corePulse * k, 0, a * s.f13 * (bloomPass ? 0.34 :
        1));
}

const zenithDeathEffect = new Effect(DEATH_DURATION, DEATH_EFFECT_CLIP, e => {
    const elapsed = e.time;
    const data = e.data || {};
    const timeAtDeath = data.time !== undefined ? data.time : e.rotation;
    const spawnScale = data.spawnScale !== undefined ? data.spawnScale : 1;
    const spawnAlpha = data.spawnAlpha !== undefined ? data.spawnAlpha : 1;
    const hpTint = data.hpTint !== undefined ? data.hpTint : Color.white;
    const snapshotFrame = data.frame != null ? data.frame : null;
    const deathFlicker = 1;
    const freezeUntil = DEATH_HOLD_TIME + DEATH_COLLAPSE_TIME + DEATH_FLASH_TIME;
    const animationTime = timeAtDeath + (elapsed < freezeUntil ? 0 : elapsed);
    const collapseStart = DEATH_HOLD_TIME;
    const collapseEnd = collapseStart + DEATH_COLLAPSE_TIME;
    const flashEnd = collapseEnd + DEATH_FLASH_TIME;
    Draw.z(aetheriumZenithBloomActive() ? Layer.effect + 0.01 : Layer.flyingUnit + 0.02);
    try {
        if (elapsed < collapseStart) {
            zenithDrawDeathBody(e.x, e.y, timeAtDeath, elapsed, 0, 0, spawnScale, spawnAlpha, hpTint,
                deathFlicker, snapshotFrame);
        } else if (elapsed < collapseEnd) {
            const collapseProgress = Mathf.clamp((elapsed - collapseStart) / DEATH_COLLAPSE_TIME);
            zenithDrawDeathBody(e.x,
                e.y, timeAtDeath, elapsed, 0, collapseProgress, spawnScale,
                spawnAlpha, hpTint, 1, snapshotFrame);
        } else if (elapsed < flashEnd) {
            const flashProgress = Mathf.clamp((elapsed - collapseEnd) / DEATH_FLASH_TIME);
            zenithDrawDeathBody(e.x,
                e.y, timeAtDeath, elapsed, 1, flashProgress, spawnScale,
                spawnAlpha, hpTint, 1, snapshotFrame);
            const pulseScale = 0.12 + flashProgress * 0.95;
            zenithDrawEffectSprite(outerRegion,
                e.x, e.y, ZENITH_SIZE * pulseScale, ZENITH_SIZE * pulseScale,
                zenithOuterAngle(animationTime) + flashProgress * 120,
                spawnAlpha * (1 - flashProgress), 0.85, ZENITH_EFFECT_COLORS.glow,
                hpTint);
            Draw.color(ZENITH_EFFECT_COLORS.glow);
            Draw.alpha(spawnAlpha * (1 - flashProgress * 0.28));
            Fill.circle(e.x,
                e.y, 1.4 + flashProgress * 4.2);
            Draw.color(Color.white);
            Draw.alpha(spawnAlpha * (1 - flashProgress));
            Fill.circle(e.x,
                e.y, 0.7 + flashProgress * 2.5);
        } else {
            const explosionProgress = Mathf.clamp((elapsed - flashEnd) / DEATH_EXPLOSION_TIME);
            const launchEase = 1 - Math.pow(1 - explosionProgress,
                3);
            const explosionAlpha = spawnAlpha * Math.pow(1 - explosionProgress,
                1.65);
            zenithDrawDeathBody(e.x, e.y, timeAtDeath, elapsed,
                2, explosionProgress, spawnScale, spawnAlpha, hpTint,
                1, snapshotFrame);
            Draw.blend(Blending.additive);
            const blastFlash = Math.pow(1 - explosionProgress,
                2.35);
            Draw.color(ZENITH_EFFECT_COLORS.energy);
            Draw.alpha(explosionAlpha * 0.92 * blastFlash);
            Fill.circle(e.x,
                e.y, 3.8 + launchEase * 5.8);
            Draw.color(Color.white);
            Draw.alpha(explosionAlpha * blastFlash);
            Fill.circle(e.x,
                e.y, 2.0 + launchEase * 3.8);
            Draw.color(Color.white);
            Draw.alpha(explosionAlpha * 0.72 * blastFlash);
            Lines.stroke(2.4 * blastFlash + 0.2);
            Lines.circle(e.x,
                e.y, 3.0 + launchEase * 13.0);
            for (let i = 0; i < 3; i++) {
                let delay = i * 0.13;
                if (explosionProgress < delay) continue;
                let waveProgress = Mathf.clamp((explosionProgress - delay) / (1 - delay));
                let waveScale = 0.34 + waveProgress * (0.62 + i * 0.08);
                let waveAlpha = explosionAlpha * (1 - waveProgress) * (i === 0 ? 1.0 : 0.84 - i * 0.10);
                zenithDrawEffectSprite(innerRegion,
                    e.x, e.y, ZENITH_SIZE * waveScale, ZENITH_SIZE * waveScale,
                    animationTime * (0.8 + i * 0.2), waveAlpha, 0.82, i === 0 ? Color.white :
                    ZENITH_EFFECT_COLORS.energy,
                    ZENITH_EFFECT_COLORS.energy);
            }
            const flash = Math.pow(1 - explosionProgress, 0.8);
            Draw.color(ZENITH_EFFECT_COLORS.energy);
            Draw.alpha(explosionAlpha * 0.7);
            Fill.circle(e.x,
                e.y, 2.0 + launchEase * 4.5);
            Draw.color(Color.white);
            Draw.alpha(explosionAlpha * flash);
            Fill.circle(e.x,
                e.y, 0.9 + flash * 2.8);
        }
    } finally {
        Draw.blend();
        Draw.reset();
    }
});
const ZENITH_FX = {
    id: "zenith",
    type: UnitTypes.zenith,
    glow: ZENITH_EFFECT_COLORS.glow,
    baseTint: Color.white,
    warnTint: HP_MEDIUM_TINT,
    critTint: HP_CRITICAL_TINT,
    deathTint: Color.valueOf("ff182d"),
    flickerSpeed: 1.12,
    flickerDepth: 1.08,
    accent: ZENITH_EFFECT_COLORS.energy,
    intensity: 1.20,
    radius: ZENITH_SIZE * 0.34,
    initialFlashRadius: ZENITH_SIZE * 0.36,
    maxExplosionRadius: ZENITH_SIZE * 1.40,
    particleTravel: ZENITH_SIZE * 0.92,
    sphereRadius: ZENITH_SIZE * 0.62,
    haloRadius: ZENITH_SIZE * 1.20,
    shockwaveRadius: ZENITH_SIZE * 1.30,
    lightRadius: 8 * 24,
    initialFlashDuration: 5,
    overlayScale: 0.80,
    clipScale: 5.5,
    burstScale: 0.78,
    burstFadePower: 1.8,
    timing: {
        hold: DEATH_HOLD_TIME,
        collapse: DEATH_COLLAPSE_TIME,
        flash: DEATH_FLASH_TIME,
        burst: DEATH_EXPLOSION_TIME
    },
    rays: 12,
    sparks: 14,
    shockwaves: 2,
    deathEffect: zenithDeathEffect,
    snapshots: zenithVisualStates,
    spawnTimes: zenithSpawnTimes,
    rotationOf: snap => snap.time,
    onFinalize(snap) {
        snap.hpTint = ZENITH_FX.deathTint;
        snap.hpFlickerSpeed = Math.max(snap.hpFlickerSpeed || 0, HP_CRITICAL_FLICKER_SPEED);
    },
    makeFallback(unit, spawnTime) {
        let spawnScale = 1;
        if (spawnTime !== undefined) {
            const spawnProgress = Mathf.clamp((Time.time - spawnTime) / SPAWN_DURATION);
            spawnScale = 1 - Math.pow(1 - spawnProgress, 3);
        }
        return {
            x: unit.x + Angles.trnsx(unit.rotation, ZENITH_HOLO_OFFSET,
                0),
            y: unit.y + Angles.trnsy(unit.rotation, ZENITH_HOLO_OFFSET,
                0),
            time: Time.time,
            spawnScale: spawnScale * AFX.unitScale(unit,
                ZENITH_FX),
            spawnAlpha: spawnScale,
            hpTint: Color.white,
            hpFlickerSpeed: 0,
            hpRatio: Mathf.clamp(unit.health / Math.max(unit.maxHealth,
                1))
        };
    }
};

AFX.register(ZENITH_FX);

UnitTypes.zenith.abilities.add(zenithT3Cosmetic);

print("[AETHERIUM] Zenith T3 cosmetic registered!");