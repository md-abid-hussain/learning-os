# @learning-os/app

The rebuilt Learning OS app ([docs/redesign/](../../docs/redesign/)). `apps/web` keeps running until the cutover (P14).

```
pnpm --filter @learning-os/app dev        # http://localhost:5180 (use 5180+ in parallel sessions)
pnpm --filter @learning-os/app test
pnpm --filter @learning-os/app typecheck
pnpm --filter @learning-os/app build
```

Copy `.env.example` to `.env.local` for the same Firebase project as `apps/web`. Without it the shell runs and everything stays on the device.

Layout: `src/shell` (rail, top bar, phone bar), `src/routes` (router), `src/features/<name>` (one folder per work package, each with `routes.ts`), `src/components/ui` (shadcn-style primitives), `src/components/fx` (motion wrappers), `src/lib/motion.tsx` (`useMotion`, Motion setting), `src/data` (Dexie), `src/auth` (Firebase guest sign-in), `src/tokens.ts` + `src/index.css` (design tokens).

How to add a screen, a component or an animation: the [ui-kit skill](../../.claude/skills/ui-kit/SKILL.md).
