/**
 * Motion wrappers. Screens import effects only from here, never from a copied registry component or from `motion` directly.
 * Each one reads the Motion setting through `useMotion()` and returns static output when motion is reduced or off.
 */
export { Reveal } from "./Reveal";
export { GradientText } from "./GradientText";
export { CountUp } from "./CountUp";
export { SpotlightCard } from "./SpotlightCard";
export { SignalBorder } from "./SignalBorder";
export { RotatingText } from "./RotatingText";
export { StreamText } from "./StreamText";
export { ShimmerLines } from "./ShimmerLines";
export { PulseBeam } from "./PulseBeam";
