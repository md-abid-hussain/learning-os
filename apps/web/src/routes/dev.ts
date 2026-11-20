/** Developer-only routes (the Kernel lab): always on in `pnpm dev`, and in a build only with VITE_ENABLE_DEV_ROUTES=true. */
export const DEV_ROUTES: boolean = import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_ROUTES === "true";
