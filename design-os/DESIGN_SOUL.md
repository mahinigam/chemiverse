# DESIGN SYSTEM DIRECTIVE: RISOGRAPH PRESS (CHEMIVERSE)

Chemiverse's visual soul is **Risograph Press** — a tactile, museum-grade
printed chemistry atlas inspired by 4-ink editorial screenprints. It replaces
blurry dark glassmorphism with warm unbleached paper, speckled cotton-rag
grain, deep midnight-indigo ink, and hard offset registration shadows.

## Core Invariants

1. **Strict 4-Ink Harmony**:
   - **Paper Ground:** Warm peach-parchment (`#E9C9A9`) with cream knock-out
     card faces (`#F6E2CC`).
   - **Terracotta Coral (`#DF7D53`):** Reserved for primary actions, staged
     elements, active tabs, and focal accents.
   - **Dusty Rose-Mauve (`#A86457`):** Secondary structural planes, mineral
     washes, and subtle disc faces.
   - **Midnight Indigo Ink (`#28194E`):** Replaces pure black for *all*
     typography, crisp borders, stippled rims, and hard offset drop shadows.
2. **Tactile Print Substrate**: Every surface sits on a subtle SVG cotton-rag
   grain layer and uses crisp offset shadows (`3px 3px 0 #28194E`) rather than
   soft Gaussian blurs. Hover lifts slightly; active presses into the paper.
3. **3-Voice Editorial Typography**:
   - `Fraunces` (optical serif) for brand mark, section headings, modal title,
     and balanced chemical equations.
   - `DM Sans` (warm grotesk) for readable prose, navigation, and labels.
   - `JetBrains Mono` (`tabular-nums`) strictly for atomic numbers, formulas,
     ΔG / ΔH / ΔS / K readouts, pressure, and telemetry.
4. **Adaptive Print Editions**:
   - `riso-day` (default): Daylight peach-parchment paper + deep indigo ink.
   - `riso-indigo`: Inverted darkroom edition on midnight plum paper (`#1E1438`)
     with warm peach-cream ink (`#F4DEC6`) and luminous terracotta accents.
5. **Living Orbital Disc Substrate**: `LivingField` renders drifting tactile
   orbital discs/coins with speckled indigo bevel rims, faint nodal rings, and
   registration crosshairs (`+`). Solving Gibbs LP draws the field inward;
   reaction completion pulses outward; errors surface mineral-crimson marks.
6. **Whole-Environment Restraint & Accessibility**: Zero neon glare, ≥ 4.5:1
   text contrast on both editions, full keyboard focus rings, `aria-live`
   reaction announcements, and complete `prefers-reduced-motion` support.
