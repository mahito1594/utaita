// Enforces the one-way layer direction from
// docs/architecture/directory-structure.md (app → pages → entities →
// {api, ui}). api and ui are both leaves with
// no dependents of their own, so entities may import ui (a shared UI primitive)
// the same way it imports api; only the two leaves must not import each other
// or anything above them. Siblings within a layer stay independent too: no
// entity imports another entity and no page imports another page
// (no-entity-sideways, no-page-sideways). Biome cannot do this job: its import
// rules glob-match the literal import specifier, so a relative `../status/...`
// between sibling entities is invisible to it. Also enforces dependency
// hygiene: production code must only import declared production dependencies
// (not-to-dev-dep below).

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "api-stays-leaf",
      comment:
        "src/api is a bottom layer; it must not know its consumers, nor " +
        "reach sideways into the other bottom layer.",
      severity: "error",
      from: { path: "^src/api/" },
      to: { path: "^src/(entities|pages|app|ui)/" },
    },
    {
      name: "ui-stays-leaf",
      comment:
        "src/ui is a bottom layer; it must not know its consumers, nor " +
        "reach sideways into the other bottom layer.",
      severity: "error",
      from: { path: "^src/ui/" },
      to: { path: "^src/(entities|pages|app|api)/" },
    },
    {
      name: "entities-do-not-reach-up",
      severity: "error",
      from: { path: "^src/entities/" },
      to: { path: "^src/(pages|app)/" },
    },
    {
      name: "pages-do-not-reach-up",
      severity: "error",
      from: { path: "^src/pages/" },
      to: { path: "^src/app/" },
    },
    {
      name: "no-entity-sideways",
      comment:
        "Entities stay independent of each other; shared needs live in api " +
        "or a lower layer. $1 back-references the entity's own folder.",
      severity: "error",
      from: { path: "^src/entities/([^/]+)/" },
      to: { path: "^src/entities/", pathNot: "^src/entities/$1/" },
    },
    {
      name: "no-page-sideways",
      comment:
        "Pages stay independent of each other; what several pages share " +
        "moves down to entities or ui. $1 back-references the " +
        "page's own folder. Test files are exempt: the retention tests " +
        "mount several pages on one router.",
      severity: "error",
      from: {
        path: "^src/pages/([^/]+)/",
        pathNot: "[.](?:spec|test)[.](?:js|mjs|cjs|jsx|ts|mts|cts|tsx)$",
      },
      to: { path: "^src/pages/", pathNot: "^src/pages/$1/" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "not-to-dev-dep",
      comment:
        "Shipped code must depend only on packages declared in " +
        "dependencies; devDependencies and undeclared (phantom) packages " +
        "would still bundle but escape the --prod scope of " +
        "check:licenses. Type-only imports never reach the bundle and " +
        "are exempt, as are src/test/ helpers, which only test files import.",
      severity: "error",
      from: {
        path: "^src/",
        pathNot: [
          "[.](?:spec|test)[.](?:js|mjs|cjs|jsx|ts|mts|cts|tsx)$",
          "^src/test/",
        ],
      },
      to: {
        dependencyTypes: ["npm-dev", "npm-no-pkg", "npm-unknown"],
        dependencyTypesNot: ["type-only"],
        pathNot: ["node_modules/@types/"],
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.app.json" },
    // Type-only imports must respect the same boundaries; without this they
    // vanish at compile time and would slip through.
    tsPreCompilationDeps: true,
  },
};
