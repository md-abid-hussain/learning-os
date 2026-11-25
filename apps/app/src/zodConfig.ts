import { z } from "zod";

/**
 * The hosting policy (firebase.json) forbids eval. Zod probes for it (`new Function`) and compiles its validators with it, which the
 * browser reports as a blocked script. Without it, Zod validates in plain code. This module is the first import of `main.tsx`,
 * so it runs before any module that parses something at load time.
 */
z.config({ jitless: true });
