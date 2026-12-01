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
const AETHERIUMANTUMBRANIGHTGLOW_COLOR = Color.valueOf("ffa665");
function aetheriumAntumbraNightGlow(x, y, visualAlpha, color) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null) return;
    if (Vars.state.rules.lighting !== true) return;

    const nightFactor = aetheriumNightCycleFactor();
    const alpha = Mathf.clamp(visualAlpha === undefined ? 1 : visualAlpha) * nightFactor;
    if (alpha <= 0.001) return;

    const pulse = 0.97 + 0.03 * Mathf.sin(Time.time * 0.045 + 4 * 0.7);
    try {
        Drawf.light(x, y, Vars.tilesize * 32, color == null ? AETHERIUMANTUMBRANIGHTGLOW_COLOR : color, 0.82 * alpha * pulse);
    } catch (error) {
        // Lighting is optional; never let it interrupt unit rendering.
    }
}

function aetheriumAntumbraBloomActive() {
    return !Vars.headless && Vars.renderer != null && Vars.renderer.bloom != null;
}


// ==========================================
// AETHERIUM - ANTUMBRA T4 COSMETIC
// Grand orbital halo / independent particle animation
// Mindustry v8 / Build 160
// ==========================================

// NOTE:
// Mindustry's vanilla internal UnitType name is "antumbra".
// The visual asset naming intentionally follows the project's "antumbra_t4" files.

// ==========================================
// CONFIGURATION
// ==========================================

const ANTUMBRA_HALO_SIZE = 50;
const ANTUMBRA_SPIKY_SIZE = 54;
const ANTUMBRA_INNER_SIZE = 43;
const ANTUMBRA_HOLO_OFFSET = -4.0;

// Spawn: a small singularity expands into the complete orbital system.
const ANTUMBRA_SPAWN_DURATION = 72;
const ANTUMBRA_SPAWN_START_SCALE = 0.015;

// Idle ring motion (degrees per tick).
const ANTUMBRA_OUTER_SPEED = 0.13;
const ANTUMBRA_SPIKY_SPEED = -0.21;
const ANTUMBRA_INNER_SPEED = 0.34;
const ANTUMBRA_CRYSTAL_SPEED = 0.19;
const ANTUMBRA_MINI_SPEED = -0.29;
const ANTUMBRA_ARC_SPEED = 0.11;
const ANTUMBRA_STREAK_SPEED = -0.38;
const ANTUMBRA_SPARK_SPEED = 0.43;

// Idle breathing / energy pulse.
const ANTUMBRA_OUTER_PULSE_SPEED = 0.055;
const ANTUMBRA_OUTER_PULSE_AMOUNT = 0.045;
const ANTUMBRA_INNER_PULSE_SPEED = 0.085;
const ANTUMBRA_INNER_PULSE_AMOUNT = 0.065;
const ANTUMBRA_CORE_PULSE_SPEED = 0.16;

// Orbital sprite canvas sizes. Each sprite is 1536x1536 with its art
// positioned around the shared center, so scaling the full canvas changes
// both particle size and orbital radius while preserving the pivot.
const ANTUMBRA_CRYSTAL_SIZE = 128;
const ANTUMBRA_MINIDIAMOND_SIZE = 106;
const ANTUMBRA_SPARK_SIZE = 114;
const ANTUMBRA_ARC_SIZE = 122;
const ANTUMBRA_STREAK_SIZE = 118;

// HP state.
const ANTUMBRA_HP_MEDIUM_START = 0.60;
const ANTUMBRA_HP_CRITICAL_START = 0.30;
const ANTUMBRA_HP_MEDIUM_SPEED = 0.30;
const ANTUMBRA_HP_CRITICAL_SPEED = 0.72;

const ANTUMBRA_COLORS = {
    glow: Color.valueOf("ff8a32"),
    energy: Color.valueOf("ff9b42"),
    critical: Color.valueOf("ff5428"),
    white: Color.white
};

// Death sequence: hold -> implode -> white-hot flash -> outward detonation.
const ANTUMBRA_DEATH_HOLD = 12;
const ANTUMBRA_DEATH_COLLAPSE = 24;
const ANTUMBRA_DEATH_FLASH = 7;
const ANTUMBRA_DEATH_EXPLOSION = 72;
const ANTUMBRA_DEATH_DURATION =
    ANTUMBRA_DEATH_HOLD +
    ANTUMBRA_DEATH_COLLAPSE +
    ANTUMBRA_DEATH_FLASH +
    ANTUMBRA_DEATH_EXPLOSION;

const ANTUMBRA_DEATH_CLIP = 180;

// ==========================================
// SPRITE REFERENCES / STATE
// ==========================================

let antumbraOuterRegion = null;
let antumbraSpikyRegion = null;
let antumbraInnerRegion = null;

let antumbraCrystalRegions = [];
let antumbraMiniRegions = [];
let antumbraSparkRegions = [];
let antumbraArcRegions = [];
let antumbraStreakRegions = [];

const antumbraSpawnTimes = Object.create(null);
const antumbraVisualStates = Object.create(null);

// Cropped atlas metadata: source art is preserved pixel-for-pixel; only transparent canvas is removed.
// Values are [left, top, right, bottom] in the original 1536x1536 canvas.
const ANTUMBRA_CROP = {"antumbra_t4_arc_01":[328,449,502,617],"antumbra_t4_arc_02":[566,296,840,359],"antumbra_t4_arc_03":[930,432,1136,551],"antumbra_t4_arc_04":[1216,564,1306,791],"antumbra_t4_arc_05":[1074,870,1252,1103],"antumbra_t4_arc_06":[750,1081,1027,1156],"antumbra_t4_arc_07":[394,1006,663,1155],"antumbra_t4_arc_08":[230,736,324,998],"antumbra_t4_arc_09":[287,504,442,681],"antumbra_t4_arc_10":[494,340,769,425],"antumbra_t4_arc_11":[850,339,1100,468],"antumbra_t4_arc_12":[1179,539,1295,718],"antumbra_t4_crystal_01":[731,423,814,482],"antumbra_t4_crystal_02":[1062,501,1136,575],"antumbra_t4_crystal_03":[1223,687,1285,771],"antumbra_t4_crystal_04":[1135,911,1208,986],"antumbra_t4_crystal_05":[824,1048,907,1106],"antumbra_t4_crystal_06":[464,1002,544,1065],"antumbra_t4_crystal_07":[262,797,323,881],"antumbra_t4_crystal_08":[312,566,379,646],"antumbra_t4_innerring":[495,496,1042,1041],"antumbra_t4_minidiamond_01":[907,448,952,501],"antumbra_t4_minidiamond_02":[1053,477,1111,544],"antumbra_t4_minidiamond_03":[1178,567,1241,642],"antumbra_t4_minidiamond_04":[1250,660,1285,701],"antumbra_t4_minidiamond_05":[1268,806,1313,859],"antumbra_t4_minidiamond_06":[1197,874,1255,941],"antumbra_t4_minidiamond_07":[1086,974,1149,1049],"antumbra_t4_minidiamond_08":[993,1015,1028,1056],"antumbra_t4_minidiamond_09":[701,1049,746,1102],"antumbra_t4_minidiamond_10":[552,1031,610,1098],"antumbra_t4_minidiamond_11":[346,954,409,1029],"antumbra_t4_minidiamond_12":[296,884,331,925],"antumbra_t4_minidiamond_13":[224,736,269,789],"antumbra_t4_minidiamond_14":[234,631,292,698],"antumbra_t4_minidiamond_15":[382,495,445,570],"antumbra_t4_minidiamond_16":[522,478,557,519],"antumbra_t4_minidiamond_17":[718,433,763,486],"antumbra_t4_minidiamond_18":[880,429,938,496],"antumbra_t4_minidiamond_19":[1072,480,1135,555],"antumbra_t4_minidiamond_20":[1226,611,1261,652],"antumbra_t4_outerring":[33,37,1504,1496],"antumbra_t4_spark_01":[816,415,854,452],"antumbra_t4_spark_02":[1007,447,1048,487],"antumbra_t4_spark_03":[1171,537,1218,584],"antumbra_t4_spark_04":[1243,619,1277,653],"antumbra_t4_spark_05":[1297,768,1336,804],"antumbra_t4_spark_06":[1254,856,1294,895],"antumbra_t4_spark_07":[1152,969,1200,1018],"antumbra_t4_spark_08":[1035,1043,1069,1077],"antumbra_t4_spark_09":[807,1078,844,1115],"antumbra_t4_spark_10":[618,1075,659,1115],"antumbra_t4_spark_11":[398,1011,447,1060],"antumbra_t4_spark_12":[307,936,341,970],"antumbra_t4_spark_13":[203,785,241,822],"antumbra_t4_spark_14":[222,682,264,723],"antumbra_t4_spark_15":[312,542,359,588],"antumbra_t4_spark_16":[452,472,486,506],"antumbra_t4_spark_17":[653,411,692,448],"antumbra_t4_spark_18":[832,422,871,462],"antumbra_t4_spark_19":[1035,458,1083,506],"antumbra_t4_spark_20":[1173,539,1207,573],"antumbra_t4_spark_21":[1280,664,1317,701],"antumbra_t4_spikyring":[282,282,1255,1255],"antumbra_t4_streak_01":[290,532,349,600],"antumbra_t4_streak_02":[618,403,692,448],"antumbra_t4_streak_03":[1025,444,1094,500],"antumbra_t4_streak_04":[1276,648,1324,720],"antumbra_t4_streak_05":[1209,915,1267,984],"antumbra_t4_streak_06":[872,1082,946,1130],"antumbra_t4_streak_07":[475,1049,544,1103],"antumbra_t4_streak_08":[221,840,271,911],"antumbra_t4_streak_09":[244,584,298,655],"antumbra_t4_streak_10":[536,416,609,466],"antumbra_t4_streak_11":[938,419,1010,469],"antumbra_t4_streak_12":[1243,592,1295,661]};
const ANTUMBRA_SOURCE_SIZE = 1536;


function antumbraSpriteReady(region) {
    return region != null && region.found();
}

function antumbraFindSprite(baseName) {
    // Prefer the same mod-prefixed atlas convention used by the other
    // Aetherium cosmetic scripts, then try the plain sprite name.
    let region = Core.atlas.find("aetherium-" + baseName);
    if (!antumbraSpriteReady(region)) {
        region = Core.atlas.find(baseName);
    }
    return region;
}

function antumbraLoadSpriteList(prefix, count) {
    const result = [];
    for (let i = 1; i <= count; i++) {
        const number = i < 10 ? "0" + i : String(i);
        const region = antumbraFindSprite(prefix + number);
        if (antumbraSpriteReady(region)) {
            result.push(region);
        } else {
            print("[AETHERIUM] Missing sprite: " + prefix + number);
        }
    }
    return result;
}

// Health flicker of the unit being drawn (null for death art). Each sprite call
// takes the next index, so every sprite flickers on its own phase.
let antumbraFlickerState = null;
let antumbraFlickerIndex = 0;
let antumbraGlowColor = null; // per-unit glow color during live draw

// Draw a crisp sprite with a separate orange glow pass.
// For tiny sparks, glowAmount can be reduced to keep the image clean.
function antumbraDrawSprite(
    region,
    x,
    y,
    width,
    height,
    rotation,
    alpha,
    glowAmount,
    tint,
    cropKey,
    bloomOnly
) {
    if (antumbraFlickerState != null) {
        // Index advances even for skipped sprites so phases stay stable.
        alpha *= AFX.flicker(antumbraFlickerState, antumbraFlickerIndex++);
    }
    if (!antumbraSpriteReady(region) || alpha <= 0.001) return;

    if (glowAmount === undefined) glowAmount = 0.30;
    if (tint === undefined || tint == null) tint = Color.white;

    // Cropped sprites retain their original canvas placement through a pivot offset.
    // This avoids loading dozens of mostly-transparent 1536x1536 textures.
    const crop = cropKey != null ? ANTUMBRA_CROP[cropKey] : null;
    let drawX = x;
    let drawY = y;
    let drawWidth = width;
    let drawHeight = height;

    if (crop != null) {
        const cropWidth = crop[2] - crop[0];
        const cropHeight = crop[3] - crop[1];
        const offsetX = ((crop[0] + crop[2]) * 0.5 - ANTUMBRA_SOURCE_SIZE * 0.5)
            / ANTUMBRA_SOURCE_SIZE * width;
        const offsetY = (ANTUMBRA_SOURCE_SIZE * 0.5 - (crop[1] + crop[3]) * 0.5)
            / ANTUMBRA_SOURCE_SIZE * height;
        const radians = rotation * Math.PI / 180;
        const cos = Math.cos(radians);
        const sin = Math.sin(radians);

        drawX += offsetX * cos - offsetY * sin;
        drawY += offsetX * sin + offsetY * cos;
        drawWidth = width * cropWidth / ANTUMBRA_SOURCE_SIZE;
        drawHeight = height * cropHeight / ANTUMBRA_SOURCE_SIZE;
    }

    if (glowAmount > 0) {
        Draw.color(bloomOnly ? Color.white : (antumbraGlowColor != null ? antumbraGlowColor : ANTUMBRA_COLORS.glow));
        Draw.alpha(alpha * glowAmount);
        Draw.rect(
            region,
            drawX,
            drawY,
            bloomOnly ? drawWidth : drawWidth * 1.045,
            bloomOnly ? drawHeight : drawHeight * 1.045,
            rotation
        );
    }

    if (bloomOnly) return;

    Draw.color(tint);
    Draw.alpha(alpha);
    Draw.rect(region, drawX, drawY, drawWidth, drawHeight, rotation);
}

function antumbraDrawNativeBloom(x, y, time, spawnScale, alpha) {
    const outerPulse = 1 + ANTUMBRA_OUTER_PULSE_AMOUNT *
        Math.sin(time * ANTUMBRA_OUTER_PULSE_SPEED);
    const innerPulse = 1 + ANTUMBRA_INNER_PULSE_AMOUNT *
        Math.sin(time * ANTUMBRA_INNER_PULSE_SPEED);

    antumbraDrawSprite(
        antumbraOuterRegion, x, y,
        ANTUMBRA_HALO_SIZE * outerPulse * spawnScale,
        ANTUMBRA_HALO_SIZE * outerPulse * spawnScale,
        time * ANTUMBRA_OUTER_SPEED, alpha, 0.08, Color.white,
        "antumbra_t4_outerring", true
    );
    antumbraDrawSprite(
        antumbraSpikyRegion, x, y,
        ANTUMBRA_SPIKY_SIZE * spawnScale,
        ANTUMBRA_SPIKY_SIZE * spawnScale,
        time * ANTUMBRA_SPIKY_SPEED, alpha * 0.96, 0.10, Color.white,
        "antumbra_t4_spikyring", true
    );
    antumbraDrawSprite(
        antumbraInnerRegion, x, y,
        ANTUMBRA_INNER_SIZE * innerPulse * spawnScale,
        ANTUMBRA_INNER_SIZE * innerPulse * spawnScale,
        time * ANTUMBRA_INNER_SPEED, alpha * 0.90, 0.18, Color.white,
        "antumbra_t4_innerring", true
    );

    // Crystals emit at a lower level than the rings and core.
    const crystalRotation = time * ANTUMBRA_CRYSTAL_SPEED;
    for (let i = 0; i < antumbraCrystalRegions.length; i++) {
        const number = i + 1 < 10 ? "0" + (i + 1) : String(i + 1);
        const itemAlpha = alpha * (0.78 + 0.22 * Math.sin(time * 0.075 + i * 1.71));
        antumbraDrawSprite(
            antumbraCrystalRegions[i], x, y,
            ANTUMBRA_CRYSTAL_SIZE * spawnScale,
            ANTUMBRA_CRYSTAL_SIZE * spawnScale,
            crystalRotation + i * 45 + time * 0.012,
            itemAlpha, 0.10, Color.white,
            "antumbra_t4_crystal_" + number, true
        );
    }

    Draw.color(ANTUMBRA_COLORS.energy);
    Draw.alpha(alpha * 0.42);
    Fill.circle(x, y, 1.8 * spawnScale);
    Draw.color(Color.white);
    Draw.alpha(alpha * 0.55);
    Fill.circle(x, y, 0.72 * spawnScale);
}

function antumbraDrawFullCanvas(
    regions,
    x,
    y,
    size,
    rotation,
    alpha,
    glowAmount,
    tint,
    perItemPhase,
    perItemSpeed,
    time,
    cropPrefix
) {
    if (regions == null || regions.length === 0) return;

    for (let i = 0; i < regions.length; i++) {
        const phase = perItemPhase ? i * perItemPhase : 0;
        const speed = perItemSpeed ? perItemSpeed : 0;
        const itemRotation = rotation + phase + time * speed;
        const itemAlpha = alpha * (
            0.78 + 0.22 * Math.sin(time * 0.075 + i * 1.71)
        );

        antumbraDrawSprite(
            regions[i],
            x,
            y,
            size,
            size,
            itemRotation,
            itemAlpha,
            glowAmount,
            tint,
            cropPrefix != null ? cropPrefix + (i + 1 < 10 ? "0" + (i + 1) : String(i + 1)) : null
        );
    }
}

// ==========================================
// LOAD SPRITES
// ==========================================

Events.on(ClientLoadEvent, () => {
    antumbraOuterRegion = antumbraFindSprite("antumbra_t4_outerring");
    antumbraSpikyRegion = antumbraFindSprite("antumbra_t4_spikyring");
    antumbraInnerRegion = antumbraFindSprite("antumbra_t4_innerring");

    antumbraCrystalRegions = antumbraLoadSpriteList("antumbra_t4_crystal_", 8);
    antumbraMiniRegions = antumbraLoadSpriteList("antumbra_t4_minidiamond_", 20);
    antumbraSparkRegions = antumbraLoadSpriteList("antumbra_t4_spark_", 21);
    antumbraArcRegions = antumbraLoadSpriteList("antumbra_t4_arc_", 12);
    antumbraStreakRegions = antumbraLoadSpriteList("antumbra_t4_streak_", 12);

    print("[AETHERIUM] Antumbra T4 outer ring: " + antumbraSpriteReady(antumbraOuterRegion));
    print("[AETHERIUM] Antumbra T4 spiky ring: " + antumbraSpriteReady(antumbraSpikyRegion));
    print("[AETHERIUM] Antumbra T4 inner ring: " + antumbraSpriteReady(antumbraInnerRegion));
    print("[AETHERIUM] Antumbra T4 crystals: " + antumbraCrystalRegions.length + "/8");
    print("[AETHERIUM] Antumbra T4 mini diamonds: " + antumbraMiniRegions.length + "/20");
    print("[AETHERIUM] Antumbra T4 sparks: " + antumbraSparkRegions.length + "/21");
    print("[AETHERIUM] Antumbra T4 arcs: " + antumbraArcRegions.length + "/12");
    print("[AETHERIUM] Antumbra T4 streaks: " + antumbraStreakRegions.length + "/12");

    if (
        !antumbraSpriteReady(antumbraOuterRegion) ||
        !antumbraSpriteReady(antumbraSpikyRegion) ||
        !antumbraSpriteReady(antumbraInnerRegion)
    ) {
        print("[AETHERIUM] WARNING: Antumbra T4 base halo sprites are incomplete.");
    }

    try {
        Vars.ui.showInfoToast(
            "[AETHERIUM] Antumbra T4 VFX | " +
            antumbraCrystalRegions.length + " crystals / " +
            antumbraArcRegions.length + " arcs",
            6
        );
    } catch (e) {}
});

// ==========================================
// DRAW THE COMPLETE ANTUMBRA HALO
// mode 0 = idle/spawn
// mode 1 = collapse
// mode 2 = explosion
// ==========================================

function antumbraDrawHalo(
    x,
    y,
    time,
    spawnScale,
    alpha,
    hpTint,
    mode,
    progress
) {
    if (hpTint == null) hpTint = Color.white;
    if (progress === undefined) progress = 0;

    let collapseEase = 0;
    let launchEase = 0;

    if (mode === 1) {
        collapseEase = progress * progress * (3 - 2 * progress);
    } else if (mode === 2) {
        launchEase = 1 - Math.pow(1 - progress, 3);
    }

    const outerPulse =
        1 + ANTUMBRA_OUTER_PULSE_AMOUNT *
        Math.sin(time * ANTUMBRA_OUTER_PULSE_SPEED);

    const innerPulse =
        1 + ANTUMBRA_INNER_PULSE_AMOUNT *
        Math.sin(time * ANTUMBRA_INNER_PULSE_SPEED);

    const corePulse =
        1 + 0.12 * Math.sin(time * ANTUMBRA_CORE_PULSE_SPEED);

    let ringScale = spawnScale;
    let particleScale = spawnScale;
    let drawAlpha = alpha;

    if (mode === 1) {
        ringScale *= 1 - collapseEase * 0.94;
        particleScale *= 1 - collapseEase * 0.98;
        drawAlpha *= 1 - collapseEase * 0.20;
    } else if (mode === 2) {
        ringScale *= 0.06 + launchEase * 2.15;
        particleScale *= 0.04 + launchEase * 1.75;
        drawAlpha *= Math.pow(1 - progress, 1.12);
    }

    const outerRotation = time * ANTUMBRA_OUTER_SPEED;
    const spikyRotation = time * ANTUMBRA_SPIKY_SPEED;
    const innerRotation = time * ANTUMBRA_INNER_SPEED;

    // Base halo: separate glow pass + clean sprite pass.
    antumbraDrawSprite(
        antumbraOuterRegion, x, y,
        ANTUMBRA_HALO_SIZE * outerPulse * ringScale,
        ANTUMBRA_HALO_SIZE * outerPulse * ringScale,
        outerRotation, drawAlpha, 0.62, hpTint, "antumbra_t4_outerring"
    );

    antumbraDrawSprite(
        antumbraSpikyRegion, x, y,
        ANTUMBRA_SPIKY_SIZE * ringScale,
        ANTUMBRA_SPIKY_SIZE * ringScale,
        spikyRotation, drawAlpha * 0.96, 0.68, hpTint, "antumbra_t4_spikyring"
    );

    antumbraDrawSprite(
        antumbraInnerRegion, x, y,
        ANTUMBRA_INNER_SIZE * innerPulse * ringScale,
        ANTUMBRA_INNER_SIZE * innerPulse * ringScale,
        innerRotation, drawAlpha * 0.90, 0.54, hpTint, "antumbra_t4_innerring"
    );

    // The five particle families each rotate independently.
    // During implosion all orbits are pulled into the core; on detonation
    // they expand dramatically and fade away.
    const crystalRotation =
        time * ANTUMBRA_CRYSTAL_SPEED +
        (mode === 2 ? launchEase * 210 : 0);

    const miniRotation =
        time * ANTUMBRA_MINI_SPEED -
        (mode === 2 ? launchEase * 265 : 0);

    const arcRotation =
        time * ANTUMBRA_ARC_SPEED +
        (mode === 2 ? launchEase * 175 : 0);

    const streakRotation =
        time * ANTUMBRA_STREAK_SPEED -
        (mode === 2 ? launchEase * 320 : 0);

    const sparkRotation =
        time * ANTUMBRA_SPARK_SPEED +
        (mode === 2 ? launchEase * 390 : 0);

    const crystalAlpha = drawAlpha * (mode === 1 ? 1 : 0.96);
    const arcAlpha = drawAlpha * (mode === 1 ? 0.90 : 0.84);

    antumbraDrawFullCanvas(
        antumbraArcRegions, x, y,
        ANTUMBRA_ARC_SIZE * particleScale,
        arcRotation, arcAlpha, 0, hpTint,
        29, 0.006, time, "antumbra_t4_arc_"
    );

    antumbraDrawFullCanvas(
        antumbraStreakRegions, x, y,
        ANTUMBRA_STREAK_SIZE * particleScale,
        streakRotation, drawAlpha * 0.72, 0, hpTint,
        37, -0.009, time, "antumbra_t4_streak_"
    );

    antumbraDrawFullCanvas(
        antumbraCrystalRegions, x, y,
        ANTUMBRA_CRYSTAL_SIZE * particleScale *
            (1 + 0.035 * Math.sin(time * 0.09)),
        crystalRotation, crystalAlpha, 0, hpTint,
        45, 0.012, time, "antumbra_t4_crystal_"
    );

    antumbraDrawFullCanvas(
        antumbraMiniRegions, x, y,
        ANTUMBRA_MINIDIAMOND_SIZE * particleScale,
        miniRotation, drawAlpha * 0.92, 0, hpTint,
        18, -0.014, time, "antumbra_t4_minidiamond_"
    );

    antumbraDrawFullCanvas(
        antumbraSparkRegions, x, y,
        ANTUMBRA_SPARK_SIZE * particleScale,
        sparkRotation, drawAlpha * 0.90, 0, hpTint,
        17, 0.019, time, "antumbra_t4_spark_"
    );

    // Core pulse / central energy point.
    Draw.color(ANTUMBRA_COLORS.glow);
    Draw.alpha(drawAlpha * 0.42 * corePulse);
    Fill.circle(x, y, 1.8 * spawnScale * (mode === 2 ? 1 + launchEase * 2 : 1));

    Draw.color(Color.white);
    Draw.alpha(drawAlpha * 0.76 * corePulse);
    Fill.circle(x, y, 0.72 * spawnScale * (mode === 2 ? 1 + launchEase * 1.5 : 1));
}

// ==========================================
// DEATH EFFECT
// ==========================================

const antumbraDeathEffect = new Effect(
    ANTUMBRA_DEATH_DURATION,
    ANTUMBRA_DEATH_CLIP,
    e => {
        const elapsed = e.time;
        const data = e.data || {};

        const timeAtDeath =
            data.time !== undefined ? data.time : 0;

        const spawnScale =
            data.spawnScale !== undefined ? data.spawnScale : 1;

        const spawnAlpha =
            data.spawnAlpha !== undefined ? data.spawnAlpha : 1;

        const hpTint =
            data.hpTint !== undefined ? data.hpTint : Color.white;

        const flickerSpeed =
            data.hpFlickerSpeed !== undefined ? data.hpFlickerSpeed : 0;

        const deathFlicker = flickerSpeed > 0
            ? 0.58 + 0.42 * Math.abs(Math.sin(elapsed * flickerSpeed * 2.2))
            : 1;

        const collapseStart = ANTUMBRA_DEATH_HOLD;
        const collapseEnd = collapseStart + ANTUMBRA_DEATH_COLLAPSE;
        const flashEnd = collapseEnd + ANTUMBRA_DEATH_FLASH;

        Draw.z(aetheriumAntumbraBloomActive()
            ? Layer.effect + 0.01
            : Layer.flyingUnit + 0.02);

        try {
            // PHASE 1 — keep the orbital halo alive for a short dramatic beat.
            if (elapsed < collapseStart) {
                const pulse = 0.94 + 0.06 * Math.sin(elapsed * 0.8);
                antumbraDrawHalo(
                    e.x, e.y, timeAtDeath + elapsed,
                    spawnScale * pulse,
                    spawnAlpha * deathFlicker,
                    hpTint, 0, 0
                );
            }

            // PHASE 2 — every ring and orbit is pulled into the singularity.
            else if (elapsed < collapseEnd) {
                const p = Mathf.clamp(
                    (elapsed - collapseStart) / ANTUMBRA_DEATH_COLLAPSE
                );

                antumbraDrawHalo(
                    e.x, e.y, timeAtDeath + elapsed,
                    spawnScale, spawnAlpha,
                    hpTint, 1, p
                );
            }

            // PHASE 3 — compressed core charges to white-hot intensity.
            else if (elapsed < flashEnd) {
                const p = Mathf.clamp(
                    (elapsed - collapseEnd) / ANTUMBRA_DEATH_FLASH
                );

                const flashAlpha = spawnAlpha * (1 - p * 0.18);
                const flashSize = 1.5 + p * 6.0;

                Draw.color(ANTUMBRA_COLORS.glow);
                Draw.alpha(flashAlpha * (0.72 + 0.28 * Math.sin(p * Math.PI)));
                Fill.circle(e.x, e.y, flashSize);

                Draw.color(Color.white);
                Draw.alpha(flashAlpha * (1 - p * 0.15));
                Fill.circle(e.x, e.y, flashSize * 0.48);

                // A tight remnant of the rings spins inside the flash.
                antumbraDrawSprite(
                    antumbraOuterRegion, e.x, e.y,
                    ANTUMBRA_HALO_SIZE * (0.10 + p * 0.10),
                    ANTUMBRA_HALO_SIZE * (0.10 + p * 0.10),
                    timeAtDeath * ANTUMBRA_OUTER_SPEED + p * 260,
                    flashAlpha, 0.95, Color.white, "antumbra_t4_outerring"
                );
            }

            // PHASE 4 — huge multi-layer burst; crystals, arcs and sparks
            // expand away from the center in different directions and speeds.
            else {
                const p = Mathf.clamp(
                    (elapsed - flashEnd) / ANTUMBRA_DEATH_EXPLOSION
                );

                const launchEase = 1 - Math.pow(1 - p, 3);
                const fade = Math.pow(1 - p, 1.18);
                const animationTime = timeAtDeath + elapsed;

                antumbraDrawHalo(
                    e.x, e.y, animationTime,
                    spawnScale, spawnAlpha,
                    hpTint, 2, p
                );

                // Three expanding shock rings, staggered like successive pulses.
                for (let i = 0; i < 3; i++) {
                    const delay = i * 0.17;
                    if (p < delay) continue;

                    const wave = Mathf.clamp((p - delay) / (1 - delay));
                    const waveScale = 0.32 + wave * (2.7 + i * 0.55);
                    const waveAlpha = fade * (1 - wave) * (0.78 - i * 0.16);

                    antumbraDrawSprite(
                        i === 1 ? antumbraSpikyRegion : antumbraOuterRegion,
                        e.x, e.y,
                        ANTUMBRA_HALO_SIZE * waveScale,
                        ANTUMBRA_HALO_SIZE * waveScale,
                        animationTime * (0.8 + i * 0.3) + wave * (110 + i * 45),
                        waveAlpha, 0.85,
                        i === 1 ? Color.white : ANTUMBRA_COLORS.energy,
                        i === 1 ? "antumbra_t4_spikyring" : "antumbra_t4_outerring"
                    );
                }

                // Final outward energy lance.
                Draw.color(ANTUMBRA_COLORS.glow);
                Draw.alpha(fade * 0.62);
                Fill.circle(e.x, e.y, 2.0 + launchEase * 5.5);

                Draw.color(Color.white);
                Draw.alpha(fade * Math.pow(1 - p, 0.72));
                Fill.circle(e.x, e.y, 0.9 + (1 - p) * 3.0);
            }
        } finally {
            Draw.reset();
        }
    }
);

// ==========================================
// UNIT DESTROY EVENT
// ==========================================

const ANTUMBRA_FX = {
    id: "antumbra",
    type: UnitTypes.antumbra,
    glow: ANTUMBRA_COLORS.glow,
    baseTint: Color.white,
    warnTint: Color.valueOf("ffa070"),
    critTint: Color.valueOf("ff3a2a"),
    deathTint: Color.valueOf("ff2a3a"),
    accent: ANTUMBRA_COLORS.energy,
    intensity: 1.25,
    radius: ANTUMBRA_HALO_SIZE * 0.5,
    initialFlashRadius: ANTUMBRA_HALO_SIZE * 0.36,
    maxExplosionRadius: ANTUMBRA_HALO_SIZE * 1.30,
    particleTravel: ANTUMBRA_HALO_SIZE * 0.88,
    sphereRadius: ANTUMBRA_HALO_SIZE * 0.60,
    haloRadius: ANTUMBRA_HALO_SIZE * 1.15,
    shockwaveRadius: ANTUMBRA_HALO_SIZE * 1.20,
    lightRadius: 8 * 32,
    initialFlashDuration: 6,
    timing: {
        hold: ANTUMBRA_DEATH_HOLD, collapse: ANTUMBRA_DEATH_COLLAPSE,
        flash: ANTUMBRA_DEATH_FLASH, burst: ANTUMBRA_DEATH_EXPLOSION
    },
    rays: 20, sparks: 26, shockwaves: 3,
    deathEffect: antumbraDeathEffect,
    snapshots: antumbraVisualStates,
    spawnTimes: antumbraSpawnTimes,
    rotationOf: snap => 0,
    makeFallback(unit, spawnTime) {
        let spawnScale = 1;
        if (spawnTime !== undefined) {
            const p = Mathf.clamp((Time.time - spawnTime) / ANTUMBRA_SPAWN_DURATION);
            spawnScale = ANTUMBRA_SPAWN_START_SCALE +
                (1 - ANTUMBRA_SPAWN_START_SCALE) * (1 - Math.pow(1 - p, 3));
        }
        return {
            x: unit.x + Angles.trnsx(unit.rotation, ANTUMBRA_HOLO_OFFSET, 0),
            y: unit.y + Angles.trnsy(unit.rotation, ANTUMBRA_HOLO_OFFSET, 0),
            time: Time.time,
            spawnScale: spawnScale * AFX.unitScale(unit, ANTUMBRA_FX),
            spawnAlpha: spawnScale,
            hpTint: Color.white,
            hpFlickerSpeed: 0
        };
    }
};
AFX.register(ANTUMBRA_FX);

// ==========================================
// COSMETIC ABILITY
// ==========================================

const antumbraT4Cosmetic = extend(Ability, {
    display: false,

    draw(unit) {
        if (unit == null || !unit.isAdded()) return;
        if (Vars.player == null || unit.team !== Vars.player.team()) return;
        if (unit.type !== UnitTypes.antumbra) return;

        // Base layers are required; individual particle families are optional.
        if (
            !antumbraSpriteReady(antumbraOuterRegion) ||
            !antumbraSpriteReady(antumbraSpikyRegion) ||
            !antumbraSpriteReady(antumbraInnerRegion)
        ) return;

        const unitId = String(unit.id);

        if (antumbraSpawnTimes[unitId] === undefined) {
            antumbraSpawnTimes[unitId] = Time.time;
        }

        const elapsed = Time.time - antumbraSpawnTimes[unitId];
        const spawnProgress = Mathf.clamp(
            elapsed / ANTUMBRA_SPAWN_DURATION
        );

        // Overshoot gives the halo a little "powering on" impact.
        const spawnEase = 1 - Math.pow(1 - spawnProgress, 3);
        const spawnBounce = spawnProgress < 1
            ? 1 + Math.sin(spawnProgress * Math.PI) * 0.12
            : 1;

        const spawnScale =
            (ANTUMBRA_SPAWN_START_SCALE +
            (1 - ANTUMBRA_SPAWN_START_SCALE) * spawnEase) *
            spawnBounce;

        const spawnAlpha = spawnEase;

        const offsetX = Angles.trnsx(
            unit.rotation, ANTUMBRA_HOLO_OFFSET, 0
        );
        const offsetY = Angles.trnsy(
            unit.rotation, ANTUMBRA_HOLO_OFFSET, 0
        );

        const x = unit.x + offsetX;
        const y = unit.y + offsetY;
        const time = Time.time;

        // Universal health state: continuous, per-unit, eased.
        const hs = AFX.health(unit, ANTUMBRA_FX);
        const hpTint = AFX.tint(hs, ANTUMBRA_FX);
        const glowColor = AFX.glow(hs, ANTUMBRA_FX);
        const lightFlicker = AFX.flicker(hs, 97);
        const drawScale = spawnScale * hs.wobble * AFX.unitScale(unit, ANTUMBRA_FX);

        // Save the exact latest frame so the death animation starts seamlessly.
        let visualState = antumbraVisualStates[unitId];
        if (visualState == null) {
            visualState = {};
            antumbraVisualStates[unitId] = visualState;
        }

        visualState.x = x;
        visualState.y = y;
        visualState.time = time;
        visualState.spawnScale = drawScale;
        visualState.spawnAlpha = spawnAlpha;
        visualState.hpTint = hpTint;
        visualState.hpFlickerSpeed = 0;

        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, () => {
                antumbraFlickerState = hs;
                antumbraFlickerIndex = 0;
                antumbraGlowColor = glowColor;
                try {
                    antumbraDrawNativeBloom(
                        x, y, time, drawScale, spawnAlpha
                    );
                } finally {
                    antumbraFlickerState = null;
                    antumbraGlowColor = null;
                    Draw.reset();
                }
            });
        }

        Draw.draw(Layer.flyingUnit + 0.01, () => {

            // Tier 4 Aetherium holo emits world light at night; it drifts red as health falls.
            aetheriumAntumbraNightGlow(x, y, spawnAlpha * lightFlicker, glowColor);
            antumbraFlickerState = hs;
            antumbraFlickerIndex = 0;
            antumbraGlowColor = glowColor;
            try {
                // Spawn animation and idle use the same renderer:
                // every sprite grows out from the center, then keeps orbiting.
                antumbraDrawHalo(
                    x,
                    y,
                    time,
                    drawScale,
                    spawnAlpha,
                    hpTint,
                    0,
                    0
                );
            } finally {
                antumbraFlickerState = null;
                antumbraGlowColor = null;
                Draw.reset();
            }
        });
    }
});

// ==========================================
// REGISTER ANTUMBRA T4
// ==========================================

// Vanilla Mindustry's T4 unit is UnitTypes.antumbra.
UnitTypes.antumbra.abilities.add(antumbraT4Cosmetic);

print("[AETHERIUM] Antumbra T4 grand orbital cosmetic registered!");