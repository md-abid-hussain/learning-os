/**
 * Motion wrappers. Screens import effects only from here, never from `./vendor` (copied React Bits and Aceternity files) and
 * never from `motion` directly. Each wrapper reads the Motion setting through `useMotion()` and renders static output when
 * motion is reduced or off.
 *
 * React Bits (MIT + Commons Clause): SpotlightCard, CountUp, GradientText, ShinyText, AuroraBackdrop.
 * Aceternity UI (free plan): OmnibarInput (Placeholders and Vanish Input), HoverBorderGradient.
 * Ours, on `motion`: Reveal, StreamText, ShimmerLines, PulseBeam.
 */
export { Reveal } from "./Reveal";
export { GradientText } from "./GradientText";
export { CountUp } from "./CountUp";
export { SpotlightCard } from "./SpotlightCard";
export { ShinyText } from "./ShinyText";
export { AuroraBackdrop } from "./AuroraBackdrop";
export { OmnibarInput } from "./OmnibarInput";
export { HoverBorderGradient } from "./HoverBorderGradient";
export { StreamText } from "./StreamText";
export { ShimmerLines } from "./ShimmerLines";
export { PulseBeam } from "./PulseBeam";
export { InView } from "./InView";
