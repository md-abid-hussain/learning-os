/**
 * Motion wrappers. Screens import effects only from here and never from `motion` directly. Each wrapper reads the Motion
 * setting through `useMotion()` and renders static output when motion is reduced or off. Only the two the product uses
 * remain: streamed answer text and the thinking state.
 */
export { StreamText } from "./StreamText";
export { ShimmerLines } from "./ShimmerLines";
