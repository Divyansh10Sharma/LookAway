/**
 * The type of the detachable setup module, for when it is not there.
 *
 * `src/main/setup/setupModule.ts` can be deleted (SPEC.md §9), and
 * `tsc --noEmit` has to keep succeeding when it has been. A relative import of
 * a missing file is an error TypeScript cannot be talked out of, so the call
 * site imports through the `@setup/*` alias instead, and this ambient
 * declaration stands in when the real file is absent.
 *
 * When the file *is* present, path resolution finds it and this is ignored —
 * so the real module is still fully type-checked against
 * `SetupModule` and `SetupDeps`, and a mismatch is still a compile error.
 *
 * Written with inline `import()` types on purpose: a top-level `import` would
 * make this file a module, and `declare module` inside a module means
 * augmentation, which requires the target to exist — the opposite of what is
 * needed here.
 */
declare module '@setup/setupModule' {
  const createSetupModule: (
    deps: import('@shared/types/setup').SetupDeps,
  ) => import('@shared/types/setup').SetupModule

  export default createSetupModule
}
