# Proposal: an extractor SDK for every ecosystem

Status: **proposed; the model is decided and its details are open** (see
[decided](#decided) and [open questions](#open-questions)). Nothing here is
implemented. This revision makes every integration an extension: core has one
seam, a versioned extension protocol, and each integration is a library of
small, typed steps with a version of its own, written in its ecosystem's
language and pinned by its package manager, or bundled with the CLI in Rust for
a language-neutral format. It replaces the previous revision's facts seam. The
rest designs what that model needs, in order: the one contract the SDKs share,
what is generated from it and what is written by hand, one conformance suite,
packaging per ecosystem, the changes to the decomposition rule and its gate,
conventions in three tiers with every built-in classified by the tiers it needs,
what this means for built-ins that read configuration, and the order of work. A
language-neutral post-processing alternative is described and deferred.

## Decision summary

**What it optimizes for** ([principles](#what-it-optimizes-for)). Correctness
first, then ergonomic customization: a team extends an integration in a language
it already uses. Working with no setup ranks far below both and isn't a goal of
its own. And Projections runs code, as a test runner does: the design doesn't
try to avoid running code, so extensions run under today's conservative
`--trust` model ([trust](#trust)).

**Integrations are extensions**
([integrations as extensions](#integrations-as-extensions)). Core, the Rust CLI,
has one seam: a versioned extension protocol, in which an extension takes the
repository and its options and returns an extraction. Core versions the protocol
and the extraction format, and those rarely break. Each extension has a semantic
version of its own, so a breaking change in one ecosystem never bumps core's
major version. An extension for a code ecosystem is written in that ecosystem's
language and installed and pinned by its package manager, as a development
dependency. Extensions for language-neutral formats (Kubernetes, OpenAPI, GitHub
Actions and the like) are written in Rust and bundled with the CLI, each with
its own version, since those formats have no ecosystem language to write them
in. Comparisons extract each side with the extension version pinned at that
commit.

**An extension is a library of steps**
([decomposition](#an-extension-is-a-library-of-steps)). It's small, typed,
public steps (for Prisma, something like `readSchema`, `resolveRelations`,
`applyNaming` and `toItems`), and its default extractor is a short, readable
function that calls them in order. A team's local extension writes its own
version of that function and can insert, replace or drop code between any two
steps. There are no fixed hook points and no single facts slot. The steps run in
the team's process, in its language, which is why an extension is written in its
ecosystem's language.

**No facts layer in core.** Core sees only extractions. How an extension reads
its source, and any helper it runs, are its own: the .NET extensions still run a
helper that loads the application and passes JSON to their C# code, but that
JSON is private to them. A team that needs facts of its own adds a step in a
local extension.

**Most conventions need no code.** Conventions come in
[three tiers](#conventions-in-three-tiers): options, whose schema each extension
declares and core validates; CEL rules over any extraction, which core
evaluates; and, as the deep fallback, a local extension in the repository that
composes a published extension's steps with its own. Tiers 1 and 2 need no SDK
in the team's language and add no `--trust` requirement of their own: the
extension they configure runs under its own rules, so a published extension
still needs `--trust` ([trust](#trust)). Of 46 built-ins, 37 need only tiers 1
and 2, two need none, and seven need code regularly: the four dependency
injection built-ins, `go-request-flows`, `rails-routes` and `phoenix-routes`
([every built-in by tier](#every-built-in-by-tier)).

**Migration, with no big bang** ([order of work](#order-of-work)). First, every
built-in runs through the extension protocol in process, each with its own
version. Then they move out, one at a time, to extensions in their ecosystems:
the .NET ones first, on the .NET SDK (`net10.0`), from which they require a .NET
10 runtime; Java (`spring-di`) next; then demand decides (issues, discussions,
contributors, trials), defaulting to the tier order: Ruby and Elixir, then
Python and PHP. Prisma and GORM move to the TypeScript and Go SDKs, which exist.
A new built-in for a code ecosystem, such as Drizzle
([#1280](https://github.com/githubnext/projections/pull/1280)), may land bundled
and move out later. We're before 1.0, so a move may change an extension's API.

**Generated from one source** (the published JSON Schemas, plus a new `sdk.ts`
contract for what isn't a schema), by our own generator in `tools/sdkgen/`:
protocol types, domain data types, constants and limits, the diagnostics
envelope's codes, token weights, shared messages and the concept table. The Rust
SDK gains a typed `schema` module, adopted incrementally by new or touched
built-ins. Each runtime and every extension stays hand-written. quicktype,
measured on our schemas, drops the `if`/`then` refinements and fails for Python
and Java ([why our own](#our-generator-or-an-off-the-shelf-one)).

**One conformance suite**: shared fixtures and expected outputs in
`packages/schemas/fixtures/sdk/`, one runner, a small driver per SDK, gaps
declared in one file, seeded from `sdk-go`'s `conformance_test.go` and
`drift_test.go` ([the suite](#one-conformance-suite)).

**Packaging**: every SDK package at the CLI's version, in lockstep, and every
extension at its own version. Every package is named under a GitHub-owned
namespace, never a general one such as `@projections/*`:
`@githubnext/projections-<ecosystem>` (npm), `GitHubNext.Projections.*` (NuGet),
`com.githubnext.projections:<artifact>` (Maven), `githubnext-projections` (PyPI,
RubyGems) and `githubnext_projections` (Hex), with each extension's name
extending its registry's ([extension names](#extension-names)). Registry
ownership and approval are deferred, so every package ships through release
assets and Git tags until then, npm included. Swift and PHP ship from mirror
repositories (`githubnext/projections-swift`, `-php`), synced by the Release
workflow, built only when each SDK starts. Our builds never consume our own
packages from a registry ([packaging](#packaging-and-distribution)).

**Rust libraries that move.** A Rust library for an integration that moves out
to its ecosystem stays only until its extension ships, and is removed in that
same release with a migration note: `dotnet-services` (`dotnet-di`) in the .NET
release, `spring-beans` (`spring-di`) in the Java one, and so on. No long-term
support and no parallel maintenance: most first shipped in 0.7.0, so nobody
depends on them yet, we're at 0.x, and keeping both would double the work. Until
then they are marked provisional. `efcore-schema`'s Rust library
([#1185](https://github.com/githubnext/projections/pull/1185)) and
`dotnet-public-api`'s decomposition are held until phase 1, with no provisional
merge. Bundled extensions keep their Rust libraries, which are their home
([built-ins that move out](#built-ins-that-move-out)).

**Option B**, a transform over a built-in's finished extraction in any language,
is **held**, to avoid too many ways to do the same thing. It is revisited only
on a demonstrated gap ([option B](#option-b-post-processing-in-any-language)).

**Decided**: the model, recorded in [decided](#decided). Its details are
[open questions](#open-questions), ordered by the principles: local comparisons
across installs and trust on machines that aren't the code author's (each with a
proposed answer), references across extensions, expressions inside an
extension's options, the bundled set, the protocol's transport and renderers.

## Integrations as extensions

Decided by the owner on 2026-12-17. It replaces the previous revision's facts
seam, in which a built-in's reader wrote a facts document that core carried to a
library in another language. That made facts a second contract core had to
version for every ecosystem, split one integration across two languages, and
gave a team one place to add its own facts, after the reader, rather than
anywhere it needed them.

### What it optimizes for

In order:

1. **Correctness.** A projection says what the code means, the way its ecosystem
   means it, and each side of a comparison is extracted the way that commit
   would be.
2. **Ergonomic customization**: a team extends an integration in a language it
   already uses, with its own types and tools, rather than learning ours.
3. **Working with no setup** ranks far below both, and isn't a goal on its own.
   Teams are expected to write their own renderers to be really happy, and a web
   UI is much harder to write than a step of processing logic, so Projections
   isn't a low-setup product. And with coding agents, people mostly aren't the
   ones doing the setup.

A decision that trades setup for correctness or ergonomics takes correctness or
ergonomics.

### Trust

Projections is like a test runner. Running Jest or xUnit runs a project's code
and its dependencies, which nobody reviewed line by line, and needs no flag to
say so. Projections runs code too, extensions and their dependencies included,
and the design doesn't try to avoid that; avoiding it isn't worth the trade.

It keeps today's conservative model, which suits a fast-moving project that may
still have security problems nobody has found: an extension is code from the
repository's installed dependencies, so it runs under `--trust`, as a custom
extractor does. That's a documented, minor regression from built-ins, which run
without `--trust` when they only read files, and each moved built-in's migration
note says so. A built-in that runs the project's toolchain, such as `dotnet-di`,
needs `--trust` already.

Where trust matters by design is where the machine running Projections isn't the
code author's: CI for a pull request from a fork, and hosted views or other
services that extract someone else's repository. That's the scope of the
[open question](#open-questions) about trust. Declaring an extension's access,
so that one that only reads files could run sandboxed without `--trust` where
its runtime can enforce that, is a possible later refinement, not a requirement.

### One seam: the extension protocol

Core, the Rust CLI, talks to every integration the same way. An extension takes
the repository and its options and returns an extraction: the
[extractor request](../../../packages/schemas/schemas/extractor-request/v0.json)
and [extraction](../../../packages/schemas/schemas/extraction/v0.json) that
custom extractors already use. Core versions the two:

- **The protocol** (`protocolVersion`) and **the extraction format**
  (`extraction/v0` and the domain schemas) are core's, and they rarely break.
- **Each extension has its own semantic version.** When an ecosystem breaks (a
  framework's new major version, a new schema language), its extension takes a
  major version, and core doesn't.

Much of the protocol already works for an extension. A Prisma 8 prototype
([#1312](https://github.com/githubnext/projections/pull/1312), a draft) runs
today as a custom extractor, with no change to core: its failure reports and its
absent extraction, for a revision without a contract, go through the protocol as
a built-in's do.

Precedents:

- **Terraform providers**, the closest. Terraform core speaks a versioned plugin
  protocol to providers, each released and versioned on its own, and a
  configuration's lock file pins each provider's version.
- **ESLint and Prettier plugins**: npm packages with their own versions, which
  declare the core versions they support, installed and pinned by the project's
  package manager.
- **`gh` and `az` extensions**: separate repositories and versions behind one
  command line. Unlike those, which the CLI installs, ours are installed by the
  ecosystem's package manager.

### An extension is a library of steps

This is what [decomposable built-ins](../decomposable-built-ins.md) means for an
extension. An extension is a library of small, typed, public steps, and its
default extractor is a short, readable function that calls them in order. For
Prisma:

```ts
export async function extract(request: Request): Promise<Extraction> {
  const schema = await readSchema(request)
  const related = resolveRelations(schema)
  const named = applyNaming(related, request.options.naming)
  return toItems(named)
}
```

A team's local extension writes its own version of that function. It can insert
code between any two steps, replace a step or drop one. Larkspur marks
soft-deleted models with a `/// @softDelete` documentation comment, and a review
should show which models are soft-deleted:

```ts
import {main, readSchema, resolveRelations, applyNaming, toItems, type PrismaSchema} from '@githubnext/projections-prisma'

function markSoftDeletes(schema: PrismaSchema): PrismaSchema {
  for (const model of schema.models) {
    if (model.documentation.includes('@softDelete')) model.data.softDelete = true
  }
  return schema
}

await main(async request => {
  const schema = await readSchema(request)
  const related = markSoftDeletes(resolveRelations(schema))
  const named = applyNaming(related, request.options.naming)
  return toItems(named)
})
```

There are no fixed hook points and no single facts slot: a team adds its own
facts with a step wherever it needs them, before naming or after it, and core
never sees anything but the extraction. That requires, of every extension:

- **Intermediate values have public types**: `PrismaSchema` and each step's
  other inputs and outputs are documented, exported types, so a team's step
  reads and writes the same model the extension's steps do.
- **The default composition stays short enough to copy.** It's a few lines that
  name each step, so a team starts from it rather than from a blank file.
- **Step signatures are covered by the extension's semantic version.** Renaming
  a step, changing its types or removing it is a breaking change, like any other
  public API.
- **Steps run in process, in the team's language.** A team's step takes the
  extension's typed values and returns them, with no serialization between
  steps. That's the real reason an extension is written in its ecosystem's
  language: it's where its users write the code that goes between its steps.

**The trade-off.** A team that rewrites the composition doesn't automatically
pick up a change to the default order: if a release adds a step to the default,
a team's copy runs without it until the team adds it. Two things keep that
small: the default composition stays short, so a difference is easy to see, and
an extension's changelog calls out every change to its default composition, with
the line to add. An SDK also offers named passes (`before`, `after`, `replace`
and `without` over a list of steps) for an extension whose steps share one
state, as the [pass contract](../extractor-passes.md) describes, so a team can
insert a step without copying the default. Either way, the extension point is
the steps and their types.

Core has no facts layer and no notion of drawing: it receives an extraction.
Today's APIs say `draw` (`Draw` in C#) for adding items to an extraction, as the
TypeScript public API library's `api.draw` does. This proposal says "add"; a
rename is a possible follow-up before 1.0.

### Options reach passes when they're created

1. **Parse once, typed.** The extension declares an options schema, core
   validates a definition against it (tier 1), and the extension parses the
   options into a typed `Options` value before any pass runs.
2. **Configure passes when they're created, not while they run.** A pass is made
   by a factory that captures its options, such as `tables({naming})`, and
   `defaults(options)` builds the list from those factories. The state passes
   share carries only the data being processed, never settings. Closures or
   structs do this in TypeScript, Go, Rust, C# and Swift alike.
3. **A team's options pass through.** `compose` gets the extension's typed
   options and the rest of `inputs`, untouched, so a team's own passes parse
   their own options:

   ```ts
   await main((options, inputs) =>
     defaults(options).after(PASS_TABLES, softDelete({column: String(inputs.softDeleteColumn ?? 'deleted_at')})),
   )
   ```

4. **Today's code doesn't do this yet; moving it is migration work.** The
   TypeScript prototype
   ([#1312](https://github.com/githubnext/projections/pull/1312)) parses typed
   options, but its passes ignore them. Rust built-ins read raw
   `definition["inputs"]` while their passes run, as `prisma-schema`'s files and
   conventions passes do. Both move to the pattern above.

### How a step is named

A composition refers to a step, to insert before or after it, replace it or drop
it, by a stable string name that the extension exports as a constant
(`PASS_TABLES`), not by the function's identity. Function identity doesn't carry
across languages: Go's function values aren't comparable, Rust closures have no
equality and function pointers' equality isn't guaranteed, Swift closures aren't
`Equatable`, and two C# lambdas are never equal.

- **Names are namespaced per extension** (`prisma/tables`), so two extensions
  composed together can't collide.
- **Names are public API**, under the extension's semantic version, like step
  signatures.
- **A language may check names when it compiles** (literal types in TypeScript;
  a typed name wrapper in Rust, C# or Swift), but the set of names stays open,
  never a closed enum, because teams and other extensions add passes.
- **Composition fails before any pass runs** on an unknown or duplicate name, as
  it does in the TypeScript, Rust and Go SDKs, and in the C# SDK in
  [#1292](https://github.com/githubnext/projections/pull/1292).

### Written and pinned in its ecosystem

An extension for a code ecosystem is written in that ecosystem's language, on
its SDK, and the ecosystem's package manager installs and pins it: for example
`@githubnext/projections-prisma` as an npm development dependency, or
`GitHubNext.Projections.Extractors.DotnetServices` as a NuGet package reference.
A definition names the extension's package, not a script, and core resolves it
from the dependencies installed for the revision being extracted and starts it
with the ecosystem's runtime. Core never installs one: if it's missing, the
extraction fails, naming the package and how to add it. The package declares, in
a `projections` field of its manifest, what a built-in's descriptor declares
today: its entry and runtime, the protocol version it speaks, its output schema,
its default renderer, its options schema, the paths that suggest it applies, and
its timeout and determinism. This works because:

- **Projections runs last in CI**, after the project's toolchain is installed,
  so the runtime is already there.
- **The lockfile pins the version**, as it pins every other development tool,
  and an upgrade is a reviewed change to the lockfile.
- **Nothing is downloaded silently.** The team's package manager fetches the
  extension, as it fetches everything else; Projections never puts a package or
  a runtime on a machine.
- **A team's code is in its own language**, and composes the steps of the
  extension it already depends on.

Such an extension needs its runtime on every run, even for a team that never
writes a step of its own, such as Node for Prisma and .NET 10 for `dotnet-di`.
That's an accepted, minor cost: the project already uses that runtime, CI
installs it before Projections runs, and the extension is one more development
dependency for whoever, or whichever agent, sets the repository up.

The prototype ([#1312](https://github.com/githubnext/projections/pull/1312))
found three more requirements:

- **The SDK is the runtime contract.** An extension declares the SDK range it
  needs, and core checks it, or provides that SDK. Today the runner preloads the
  TypeScript SDK's `/extractor` entry for Node extractors but not
  `/decomposition`, so an extension can't count on the SDK it was built against.
- **Extensions version on their own.** The versions gate holds every workspace
  in this repository at the CLI's version; an extension published from it needs
  its own version, and the gate has to exempt it.
- **Extensions run under `--trust`**, as every custom command does today, even a
  published extension that only reads files. That's accepted ([trust](#trust)).

### Bundled extensions for language-neutral formats

Formats that belong to no programming language (Kubernetes manifests, OpenAPI
documents, GitHub Actions workflows, Terraform and the other
[configuration formats](#built-ins-that-read-configuration)) get extensions
written in Rust and bundled with the CLI. Each still has its own version, speaks
the same protocol and is a library of steps. They're written in Rust because
their formats belong to no ecosystem whose language a team would extend them in,
and Rust is Projections' own; they ship with the CLI because there's no
ecosystem package manager to install them with. How the bundled set and its
versions are chosen is an [open question](#open-questions).

**An allowed exception: one format in several languages.** By default a
language-neutral format has one extension, in Rust. That stays open to
implementing one format in more languages, such as OpenAPI in Rust, TypeScript
and Python, when it's well warranted. It's an exception we allow, not a plan:

- **What justifies one.** Repeated, real demand from teams in that language to
  customize the format with tier 3 code: issues, discussions and trials that
  options and rules couldn't satisfy, not one request or a guess.
- **How the implementations stay in sync.** Each passes
  [the one conformance suite](#one-conformance-suite) for that format: the same
  fixtures and expected outputs, the same item IDs and the same step names, so a
  team can switch from one language's extension to another's with no diff in its
  projection.
- **What it costs.** Every step is maintained once per language, every fix lands
  in each, and the suite has to cover the whole format, not only the cases one
  implementation happens to test.

### Comparisons pin each side

Each side of a comparison is extracted with the extension version pinned at that
commit. The extension's resolved version is part of the extraction cache's key
and of the extraction's provenance, so an upgrade never reuses an extraction the
old version made, and a reader can see which version made each side. A pull
request that upgrades an extension can show that upgrade's effect as its own
diff, beside the code it changes, which is what a reviewer should see, as long
as the extension's version stays out of the definition digest, so the two sides
still pair. In CI this follows from
[the invariant](../../../CONTRIBUTING.md#invariants): the CI job that installed
a commit's dependencies projects that commit, and the base side comes from the
base commit's own artifact. Locally, how each side is pinned, and whether an
upgrade pairs, are [open questions](#open-questions).

### Helpers stay inside the extension

An extension may run whatever it needs to read its source. The .NET extensions
still build the project and run a prebuilt helper that loads the application in
its own process and passes JSON to their C# code, so neither the extension nor a
team's code compiles against the application's EF Core or Roslyn. That JSON is
the extension's own, not a core concept: the [facts](../../contracts/facts.md)
document [#1289](https://github.com/githubnext/projections/pull/1289) specified
becomes the .NET extensions' internal format, and core neither reads nor
versions it.

### Migration, with no big bang

1. **Every built-in through the protocol, in process.** Each built-in runs
   through the same protocol as an extension, still inside the CLI, with a
   version of its own and its options schema declared. Extractions don't change
   ([the phase](#every-built-in-through-the-protocol)).
2. **Out, one at a time.** Each integration for a code ecosystem then moves out
   to an extension in its ecosystem's language, in a release whose changelog
   says so, with a migration note. We're before 1.0, so a move may break an
   extension's API.
3. **New built-ins may start bundled.** Drizzle
   ([#1280](https://github.com/githubnext/projections/pull/1280)) can land as a
   bundled built-in now and move out to TypeScript later.

[The problem](#the-problem)'s table lists where each built-in is today and where
it goes.

### Worked examples

- **Prisma** becomes `@githubnext/projections-prisma`, in TypeScript, pinned in
  the team's `package.json`. The prototype
  ([#1312](https://github.com/githubnext/projections/pull/1312)) reads Prisma
  8's `contract.json`, builds a `database/v0` extraction with exported steps,
  keeps `prisma-schema`'s item IDs so a project moving from Prisma 7 keeps them,
  and has a team example that adds one step. How `readSchema` reads the schema
  (a port of today's Rust parser, a parser compiled into the package, or Prisma
  8's documented, versioned `contract.json`) is the extension's choice, and
  changing it is a release of the extension, not of core.
- **Drizzle** lands bundled
  ([#1280](https://github.com/githubnext/projections/pull/1280)) and later moves
  out to TypeScript. It reads drizzle-kit's migration snapshots, which are
  versioned but undocumented, and whose format changed three times in
  drizzle-kit's 1.0 pre-releases. That's the churn an extension's own version
  absorbs: each change is a release of the Drizzle extension, never of core.
- **.NET**: `dotnet-di`, `efcore-schema` and `dotnet-public-api` become C#
  extensions on the .NET SDK, running their helper privately
  ([phase 1](#phase-1-the-net-sdk-and-its-libraries)).
- **Kubernetes** stays bundled, in Rust; a team's rare tier 3 is a local Rust
  extension that composes its library's steps.

## The problem

A team that extends a built-in writes a custom extractor that composes the
built-in's public library with code of its own
([decomposable built-ins](../decomposable-built-ins.md)). Today that library is
almost always a Rust crate. Only two ecosystems have another choice: TypeScript
(`@githubnext/projections-sdk`, for `typescript-public-api`, `effect-di` and
`nestjs-di`) and Go (`sdk-go`, for `go-request-flows` and `go-public-api`). And
every built-in ships inside the CLI, at the CLI's version: a change to how one
ecosystem is read is a release of all of Projections.

| Built-in                                                               | Library today                                           | Language today                                     | Under this proposal            |
| ---------------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------- | ------------------------------ |
| `dotnet-di`                                                            | `dotnet-services`                                       | Rust, over a C# helper that loads the application  | a C# extension, on NuGet       |
| `efcore-schema` (#1185, open)                                          | `efcore`                                                | Rust, over the same C# helper; held                | a C# extension, on NuGet       |
| `dotnet-public-api` (pending)                                          | none: the C# helper builds it all                       | C#, private                                        | a C# extension, on NuGet       |
| `aspire-app-model`                                                     | `aspire`                                                | Rust, reading the AppHost's C# source              | a C# extension, on NuGet       |
| `spring-di`                                                            | `spring-beans`                                          | Rust, over a Java helper that starts the context   | a Java extension, on Maven     |
| `jpa-schema`                                                           | `jpa`                                                   | Rust, reading Java and Kotlin source               | a Java extension, on Maven     |
| `python-public-api`                                                    | `python-api`                                            | Rust, over a Python helper that reads `ast`        | a Python extension, on PyPI    |
| `django-schema`                                                        | `django-models`                                         | Rust, over a Python helper that imports the models | a Python extension, on PyPI    |
| `django-migrations`                                                    | `django`                                                | Rust, reading migrations                           | a Python extension, on PyPI    |
| `rails-routes`, `rails-schema`                                         | `rails-routing`, `active-record`                        | Rust, reading Ruby                                 | Ruby extensions, on RubyGems   |
| `phoenix-routes`, `ecto-schema`                                        | `phoenix-routing`, `ecto`                               | Rust, reading Elixir                               | Elixir extensions, on Hex      |
| `laravel-routes`, `laravel-schema`, `php-public-api`                   | `laravel-routing`, `laravel-database`, `php-api`        | Rust, reading PHP                                  | PHP extensions, on Composer    |
| `swift-public-api`                                                     | `swift-api`                                             | Rust, reading Swift symbol graphs                  | a Swift extension, on SwiftPM  |
| `prisma-schema`                                                        | `prisma`                                                | Rust, reading the schema                           | a TypeScript extension, on npm |
| `go-orm-schema`                                                        | `go-orm`                                                | Rust, reading Go source                            | a Go extension, a Go module    |
| `typescript-public-api`, `effect-di`, `nestjs-di`                      | exports of `@githubnext/projections-sdk`                | TypeScript, over the compiler                      | TypeScript extensions, on npm  |
| `go-request-flows`, `go-public-api`                                    | `requestflows`, `publicapi`                             | Go, through `go-support`                           | Go extensions, Go modules      |
| `rust-public-api`                                                      | `rust-api`                                              | Rust, reading rustdoc JSON                         | bundled, in Rust               |
| configuration built-ins, `graphql-schema`, `sql-schema`                | see [configuration](#built-ins-that-read-configuration) | Rust                                               | bundled, in Rust               |
| the `*-dependencies` built-ins                                         | one per ecosystem (`bundler`, `nuget`, …)               | Rust, reading manifests and lockfiles              | bundled, in Rust, for now      |
| `code-statistics`, `repository-map` and the other repository built-ins | `code-counts`, `repository-layout`, …                   | Rust                                               | bundled, in Rust               |

The dependency built-ins read lockfiles without their ecosystem's runtime, so
they stay bundled for now; whether any of them moves is part of the
[open question](#open-questions) about the bundled set.

An all-C# repository that wants its own dependency injection conventions on top
of `dotnet-di` has to add a Cargo crate, a Rust toolchain and Rust code to its
build. The decomposition gate allows nothing else: `npm run check:built-ins`
accepts a library only if it is a Go package, a Rust crate or an export of
`@githubnext/projections-sdk`
([`library.mjs`](../../../tools/scripts/check-built-ins/library.mjs)), and its
entry, conformance and library checks read only Go, Rust, TypeScript and
JavaScript.

The .NET case is the sharpest. The C# helper
([`dotnet-support/helper`](../../../packages/extractors/dotnet-support/helper))
already does the real work: it loads the application, reads its service
collection and EF Core model, and reads the public API with the SDK's own
Roslyn. Rust builds the project, starts the helper, parses its failures and adds
the items.

More SDKs are coming. Each one, written by hand from the others, would repeat
work that already drifts across the three we have: the protocol's types are
copied into Go and checked by a test that greps the other SDKs' sources, the
token weights are copied by a script, and each Rust library has its own copy of
the pass primitives.

## The contract, defined once

Everything an SDK does, grouped by concept. The concept names stay the
[SDK consistency table](../../contracts/extractors.md#sdk-consistency)'s.
`extractor-sdks.test.mjs` already checks that table.

### The request, the response and the entry point

An extractor reads one request on stdin
([`extractor-request/v0`](../../../packages/schemas/schemas/extractor-request/v0.json))
and writes one extraction on stdout
([`extraction/v0`](../../../packages/schemas/schemas/extraction/v0.json)), with
its items checked, normalized and sorted by ID in UTF-16 code-unit order, and
with `protocolVersion`, `schema`, `presence`, `missingInputs` and `warnings`
filled in. When it fails, it writes a failure report on stdout and exits
nonzero. The entry point does all of that around the extractor's own function.

### Failures and warnings

A `Diagnostic` is a message with an optional path (relative to the project),
line, column and tool code. Warnings travel beside the extraction, at most
`MAX_WARNINGS` (20). A failure report is
`{"protocolVersion": 0, "failure": {"summary", "first"}, "warnings"}`.

[#1179](https://github.com/githubnext/projections/pull/1179)'s phase 1 changes
the boundary. Every error becomes a failure report, not only one made with
`fail`, and a tool's own text stays out of it: the envelope carries a code, a
summary the extractor wrote, a validated location, counts and a remediation. The
runner no longer promotes stderr lines. Phase 1 is implemented for the Rust SDK
and held for review until 0.7.0 is out; #1179 lists the Go, TypeScript and
Python SDKs as follow-ups. Here the envelope becomes part of the contract every
SDK implements, with shared cases (see [the suite](#one-conformance-suite)), and
its codes become generated constants. #1179's shared `Redaction` utility and its
`redaction.json` cases are part of the contract too once they land.

### Repository paths, access and scope

- `files()`: the revision's own files, project-relative, `/`-separated, in byte
  order. They come from the runner's listing (`repository.files`), or else from
  Git, or from a walk of a materialized copy. They include declared build
  outputs and are filtered by `repository.scope` and the project.
- Reading: paths stay inside the repository, never traverse symlinks, and refuse
  files that aren't the revision's (ignored files in a checkout).
- Access mode: with `Access::Files`, the runner gives the revision as Git
  objects with nothing on disk, and the SDK reads blobs with one
  `git cat-file --batch` process.
- Subject anchors: `subjectExists`, `subjectMatches`; `presence` and
  `missingInputs` are derived from them. An anchor outside the scope is an
  error.
- `checkout`, where the project's dependencies are installed; `trusted`.

### Source locations

Evidence locates an item at a path and, when known, a line. The Rust SDK's
`KeyLines` and `json_pointer` find where a JSON or YAML document writes each
key, so evidence points at the line, which lets a structural rule's violation
land on the right line of a diff.

### Typed extraction formats

The domain schemas (`graph`, `dag`, `treemap`, `metrics`, `api`, `database`,
`architecture` and the vocabularies) refine the extraction envelope: each one
says, with `allOf` and `if`/`then` on an entity's `kind`, what that kind's
`data` holds (a `database/v0` column's `type`, `databaseType`, `nullable`,
`list`, `primaryKey`). They are written in TypeBox
(`packages/schemas/src/typebox`) and published as JSON Schema 2020-12.

### Generated values

`basis(parts)` hashes what a value was generated from (each part SHA-256, the
`model` kept verbatim), `basisDigest` names it, and `generations` reads the
runner's store so the same declared path and basis reuse the stored value.
`MAX_BASIS_PARTS` is 16 and `MAX_BASIS_PART_BYTES` 256. Canonical JSON is
RFC 8785.

### Tokens

`estimateTokens(text, version, family)`, with every estimator version's weight
table. Rust uses the reference estimator itself
([`projections-tokens`](../../../packages/tokens/README.md)); TypeScript, Python
and Go port it, and `tools/scripts/token-weights.mjs` already generates their
weight tables from `packages/tokens/weights/*.json`. `token-estimates.json`
holds every port to the reference's answers.

### Subprocesses with bounded output

`run`/`execute` start a tool after checking trust, with the base environment
plus the variables the definition grants (`environment(names)`), keep it in the
runner's supervision, bound its stdout (`DEFAULT_STDOUT` 64 MiB, at most the
Engine's extraction limit) and keep the end of its stderr (`MAX_STDERR` 64 KiB,
with `[earlier output omitted]`). A tool that failed is a `Failure`.

### Decomposition primitives

From the [pass contract](../extractor-passes.md): a named `Pass` over a shared
state; `Passes` with `before`, `after`, `replace` and `without`, each returning
a new composition; `defaults()`, the built-in; a `Graph` that keeps items once
by ID and sorts them; namespaces that extensions add items in, and that the
built-in reserves; and the extension conformance harness. The harness runs the
built-in and the extension on the same input and checks that every built-in item
is unchanged, that the extension builds the same extraction twice, and that the
result is well formed.

### Testing helpers

A context for a directory without a runner (trusted or not, with tools
substituted), a golden-file comparison, and the conformance harness above.

## Where the SDKs differ today

| Concept                    | Rust (`packages/extractors/sdk`)                                                                                        | Go (`sdk-go/extractor`)                                                                                | TypeScript (`packages/sdk`)                                                     | Python (the runner's module)     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | -------------------------------- |
| Entry point                | `main(id, collect)`, `serve`                                                                                            | `Main(extract)`                                                                                        | none: a script reads `request` and calls `result()`                             | as TypeScript                    |
| An error that isn't `fail` | failure report (#1179 phase 1, held for review); before it, error text on stderr                                        | `error: …` on stderr, exit 1, no report                                                                | an uncaught exception's stack on stderr                                         | as TypeScript                    |
| Shared messages            | its own words; runs only the shared cases that write an extraction                                                      | the shared words, but skips 13 cases its types rule out (`notApplicable`)                              | the shared words                                                                | the shared words                 |
| Protocol types             | `serde_json::Value`                                                                                                     | hand-written structs, checked by `drift_test.go` (field names against the schemas, constants by regex) | TypeBox `Static` types from `@githubnext/projections-schemas`                   | dicts                            |
| Domain data types          | `Value` with `json!`; `database::Emitter` for `database/v0`                                                             | `map[string]any`                                                                                       | `ExtractionOf<'database/v0'>`, `EntityOf<S, kind>`                              | dicts                            |
| Normalization              | the Engine's own (`projections-engine` dependency) and its strict parser                                                | a port, `Normalize`                                                                                    | a port, `extraction()`                                                          | a port                           |
| Safe paths and reads       | `path`, `read_source`, `read_json`, bounded `read_file`                                                                 | none: `os.ReadFile` under `Root()`                                                                     | none                                                                            | none                             |
| Git objects (`files` mode) | yes                                                                                                                     | `Root()` fails                                                                                         | `root` fails                                                                    | `root` fails                     |
| Source locations           | `KeyLines`, `json_pointer`                                                                                              | none                                                                                                   | none                                                                            | none                             |
| Subprocesses               | `run`, `execute`, `spawn_bounded`, `Failure`, `environment(names)`, `require_trust`                                     | none (`os/exec` only for `git ls-files`)                                                               | none                                                                            | none                             |
| Generated values           | `Basis`, `Generations`                                                                                                  | `NewBasis`, `LoadGenerations`, `Generate`                                                              | `basis()`, `generations()`                                                      | none                             |
| Tokens                     | the reference crate                                                                                                     | a port, generated weights                                                                              | a port, generated weights                                                       | a port, generated weights        |
| Passes                     | none in the SDK: 17 library crates each define the same `Pass`/`Passes` (about 80 lines), differing in their state type | none in the module's core: `requestflows` and `publicapi` each define `Passes`                         | shared `Passes`, `Flow`, `Graph`, `Namespace` in `/decomposition`               | none                             |
| Missing or duplicate names | both rejected before any pass runs (#1278)                                                                              | both rejected before any pass runs (#1278)                                                             | both rejected when composed                                                     | —                                |
| Conformance harness        | none: each `tests/extend.rs` asserts by hand                                                                            | `requestflows/flowstest` only                                                                          | `compose` in `/decomposition/testing`                                           | none                             |
| Testing helpers            | the `testing` feature: `context`, `trusted`, `Process`, `extract`, `golden`                                             | none public                                                                                            | none for extractors                                                             | none                             |
| YAML                       | `parse_yaml`, `parse_yaml_documents`                                                                                    | none (the standard library has none)                                                                   | none                                                                            | none                             |
| Runner services            | `compare` (with `with_comparisons`)                                                                                     | none                                                                                                   | none                                                                            | none                             |
| Distribution               | Git tag; `publish = false`                                                                                              | the subdirectory tag `packages/extractors/sdk-go/vX.Y.Z`                                               | a release asset tarball; the runner preloads `/extractor` for `node` extractors | on `PYTHONPATH`, from the runner |
| Dependencies               | `anyhow`, `regex`, `serde_json`, `yaml-rust2`, and the Engine and token crates                                          | the standard library                                                                                   | `typebox` (and the renderer kit's)                                              | the standard library             |

The C# helper speaks the protocol too, with its own private copy of it: it reads
the request with `System.Text.Json`, sorts items with `StringComparer.Ordinal`,
and writes relationship IDs as `edge:<kind>:<["from","to"]>`, where the pass
contract's are `kind:from->to`.

## Generated and hand-written

### The rule

**Generate what is data. Write by hand what is behavior and what is idiom.** A
generated file carries no logic a reader would need to step through.

Generated, from one source:

1. **Protocol messages**: the request, the extraction envelope, the failure
   report and its diagnostics envelope, the generation store's entries, as types
   with the language's own naming, documentation from the schema's
   `description`s, and lenient decoding (an unknown field is kept or ignored,
   never an error, so an SDK reads a newer runner's request).
2. **Domain types**: per domain schema, each kind's `data` as a record, and
   typed constructors (`database.Column(id, label, ColumnData{…})`), the way
   TypeScript's `EntityOf<S, kind>` already types them.
3. **Constants and limits**: `PROTOCOL_VERSION`, `DEFAULT_SCHEMA`,
   `MAX_WARNINGS`, the basis limits, `MAX_REQUEST_BYTES`, `MAX_UPSTREAM_BYTES`,
   `DEFAULT_STDOUT`, `MAX_STDOUT`, `MAX_STDERR`, the entry point's error bound,
   and the diagnostics envelope's codes, each with its comment.
4. **Token weight tables**, as `token-weights.mjs` does now, folded in.
5. **Message templates** for the shared protocol messages
   (`A warning needs a message, a nonempty string, not %s`), so every SDK says
   the same words without copying them.
6. **The concept table** in the extractor contract, from the contract source's
   names per language, so the document, the test and the SDKs can't disagree.

Hand-written, idiomatic, in each SDK:

- the runtime: the entry point, reading stdin with its bound, exit codes;
- file listing (the listing file, Git, a walk), safe paths, reading Git objects;
- normalization and its checks, canonical JSON, UTF-16 ordering;
- the token estimator's algorithm (the weights are generated);
- subprocesses, environment grants and trust checks;
- the pass primitives and the conformance harness;
- every extension: its steps, their types, its default composition and `main`.

Hand-written code is held to the contract by the
[conformance suite](#one-conformance-suite), not by generation.

### The source

The published JSON Schemas are the source for types, since they are what a third
party writing an SDK reads. Everything that isn't a schema (constants, limits,
codes, messages, the concept names) moves into one TypeBox module,
`packages/schemas/src/sdk.ts`, emitted beside the schemas as
`packages/schemas/fixtures/sdk/contract.json`, so a third-party SDK can read it
too. Today these values live in each SDK's source, and `drift_test.go` checks
them with regular expressions over the TypeScript and Rust files.

### Our generator or an off-the-shelf one

We measured [quicktype](https://quicktype.io) 26.0.0, the most widely used
multi-language JSON Schema generator, on `extraction/v0`, `definition/v0` and
`database/v0`:

- **C#, Go, Swift and Rust** produce code, but the `database/v0` refinements are
  gone: no column type carries `databaseType` or `primaryKey`, because the
  `if`/`then` refinements on `kind` are ignored. The refinement's
  `relationships` become `object[]`, `[]interface{}`, `[JSONAny]?` and
  `Vec<Option<serde_json::Value>>`, with a warning that it can't infer them.
- **Python and Java** fail with `Maximum call stack size exceeded`.
- Names come from titles and positions: `ProjectionsDomainSchemaDatabaseV0`,
  `EntityElement`, `ComparatorClass`, `KindValue`.

The other candidates are one tool per language: typify (Rust), go-jsonschema
(Go), datamodel-code-generator (Python), NJsonSchema or Corvus.JsonSchema (C#),
jsonschema2pojo (Java). Each would bring:

- **A toolchain per language into `tools fix`.** Generators here run offline,
  deterministically and without toolchains (`needs: []` in
  [`generated.ts`](../../../tools/cli/src/lib/generated.ts)), so any contributor
  can regenerate everything. Java, Python and .NET generators would make
  `tools fix` need every toolchain.
- **A naming and nullability convention per tool**, where the concept table asks
  for one set of names in each language's case.
- **Uneven support** for 2020-12, `$ref` to absolute `$id`s and `if`/`then`.
- **No answer for constants, messages, token weights or the concept table**, so
  we would still need our own generator for those.

**Recommendation: our own generator**, `tools/sdkgen/`, in Node, like the other
generators. It reads the schemas into a small intermediate model (records,
string enums, kind-discriminated refinements, maps, references, documentation)
and has one emitter per language, each a few hundred lines. The emitters write
formatted code themselves, so no formatter runs during generation; each
language's own lint (`gofmt -l`, `cargo fmt --check`,
`dotnet format --verify-no-changes`) checks the output in its CI job. The
generator rejects any schema construct its model doesn't map, naming it, so the
schemas stay inside the subset every SDK can type. It is registered in
`generated.ts` with `fix: true`, and replaces `token-weights.mjs`.

If its emitters grow beyond a few hundred lines each, phase 0 can measure typify
and one C# generator against the same three schemas before committing. Neither
changes the recommendation for constants, messages and weights.

## One conformance suite

### What exists

- [`extractor-helpers.json`](../../../packages/schemas/fixtures/sdk/protocol.json):
  49 cases of requests, accessors, subject checks, warnings, failures and
  extractions. TypeScript and Python run them through a driver process each
  (`packages/cli/test/extractor-helpers/driver.mjs`, `driver.py`), Go in process
  (`conformance_test.go`, skipping 13 it lists in `notApplicable`), and Rust
  only the `missingInputs` and `presence` that `finish` adds.
- [`token-estimates.json`](../../../packages/schemas/fixtures/token-estimates.json):
  every port against the reference estimator.
- `drift_test.go`: Go's constants against the TypeScript SDK's and the Engine's,
  and its types' fields against the schemas' properties.

### The design

**One runner, a driver per SDK.** Each SDK ships a small driver program (about
150 lines) that reads `{"family": "…", "case": {…}}` on stdin and writes
`{"value": …}` or `{"error": "…"}` on stdout. One runner,
`tools test sdk-conformance`, runs every case of the families each SDK's tiers
cover (see below) through its driver, so a new SDK proves conformance by adding
a driver, never by copying cases. This is the pattern
`extractor-helpers.test.mjs` already uses for TypeScript and Python, made
general. An SDK may also run the cases in process for a fast loop, as Go does.

**Families**, in `packages/schemas/fixtures/sdk/`, each with its expected
outputs:

| Family         | Seeded from                                                             | What a case gives and expects                                                                             |
| -------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `protocol`     | `extractor-helpers.json`, run as `conformance_test.go`'s `runCase` does | a request (or text), files, accessors, checks, warnings, a failure or a result; the values or the message |
| `round-trip`   | `drift_test.go`'s `TestTypesHaveTheSchemasFields`                       | a request or extraction using every property; decoded and encoded unchanged                               |
| `contract`     | `drift_test.go`'s `TestConstantsMatchTheOtherSDKsAndTheEngine`          | the constant's name; its value (the generated value, echoed, proving it is the one the SDK uses)          |
| `failures`     | #1179 phase 1                                                           | an extractor function that fails in a given way; the failure report and exit code                         |
| `paths`        | the Rust SDK's `path` and `windows_reason`                              | a path, a tree with symlinks; read or refused, with the reason                                            |
| `files`        | `tests/source.rs`                                                       | a listing file, scope, project, build outputs or Git objects; `files()`                                   |
| `processes`    | `process.rs`                                                            | a tool's output sizes and exit; what is kept and the `Failure`                                            |
| `generations`  | `tests/generation.rs`                                                   | basis parts and a store; digests and reuse                                                                |
| `canonical`    | the TypeScript and Go `canonicalJson` tests                             | a value; its RFC 8785 text, or an error for a non-finite number                                           |
| `tokens`       | `token-estimates.json`, unchanged                                       | text, version, family; the estimate                                                                       |
| `composition`  | the pass contract                                                       | passes and operations; the order, or the error naming the passes the composition has                      |
| `preservation` | `compose` and `flowstest`                                               | a built-in's and an extension's extraction; accepted, or the item and field that changed                  |
| `redaction`    | #1179's `redaction.json`, once it lands                                 | as #1179 defines                                                                                          |

**Gaps are declared in one place.** `packages/schemas/fixtures/sdk/gaps.json`
lists, per SDK, each case it doesn't run and why, as Go's `notApplicable` does
now ("Extraction.Entities is a slice"). A gap for a case that no longer exists
fails. A gap is visible next to the concept table's `—` cells and can only be
removed.

**Tiers.** The families group into tiers an SDK passes whole: **core**
(`protocol`, `round-trip`, `contract`, `failures`, `files`, `canonical`),
**paths and processes**, **generated values**, **tokens**, **decomposition**
(`composition`, `preservation`) and **redaction** (`redaction`). Redaction is
required, not optional: once #1179's `Redaction` utility ships in an SDK, as its
migration orders them (Rust, then TypeScript, Go and Python), that SDK declares
the tier and must pass it, and every new SDK passes it from its first release;
until then the tier is a declared gap. An SDK declares the tiers it implements
in `.sdks/<language>.yaml`, and the runner runs those tiers' families whole,
with core always required; a tier it doesn't declare is a gap in the concept
table, not a list of failing cases. An SDK ships when it passes core. A
built-in's library may live in an SDK only once that SDK passes decomposition,
and paths and processes if the library runs tools.

**Messages are shared.** The Rust SDK's protocol errors move to the shared
messages too, so it runs the `protocol` family whole. An SDK's own errors beyond
the contract are its own.

## Packaging and distribution

### Versions

Every SDK package has the CLI's release version, in lockstep, as the TypeScript
SDK, the Go module and the crates do now. Extensions don't: each extension,
bundled or published, has its own semantic version and declares the protocol
versions it speaks, and each extraction records the extension and the version
that made it. `tools version` leaves extensions' manifests alone.
`tools version` writes it into every manifest (`Directory.Build.props`,
`pyproject.toml`, the gemspec, `mix.exs`, `composer.json`, `pom.xml`), and the
versions gate checks that they agree. Ecosystems spell prereleases differently,
so the gate compares normalized versions:

| Ecosystem                                     | `0.7.0-rc.4` is written | Note                                                 |
| --------------------------------------------- | ----------------------- | ---------------------------------------------------- |
| npm, Cargo, Go, NuGet, Hex, Composer, SwiftPM | `0.7.0-rc.4`            | Go's tag is `packages/extractors/sdk-go/v0.7.0-rc.4` |
| PyPI                                          | `0.7.0rc4`              | PEP 440 normalizes the hyphenated form               |
| RubyGems                                      | `0.7.0.pre.rc.4`        | RubyGems rewrites a hyphen as `.pre.`                |
| Maven                                         | `0.7.0-rc.4`            | an ordinary qualifier                                |

The protocol keeps its own version (`protocolVersion: 0`). The guidance stays
what it is: use the SDK of the Projections release that runs your extractor. A
request that a newer runner sends with a field an older SDK doesn't know is
still read (see [lenient decoding](#the-rule)).

### Per ecosystem

Registry ownership and approval are deferred: the owner is settling them, and
not this week. It isn't a design question: having an SDK per significant
ecosystem already meant publishing pipelines for each registry, and extensions
use the same ones. It's operational work to schedule, registry by registry:

- **The pipeline**: a `publish-<registry>.yml` per registry, with trusted
  publishing where the registry offers it.
- **Ownership**: the namespace for each registry
  ([extension names](#extension-names)), owned by accounts the project controls.
- **Security hardening**: provenance and attestations where the registry
  supports them, the release environment's protections, and who can approve a
  publish.

A built-in moves out once its extension can be installed from its registry;
until then it stays bundled, running through the protocol in process with its
own version, so no team loses an integration it can't install. npm comes first,
since Prisma is the prototype, and NuGet next, for phase 1. Until then every SDK
ships through release assets and Git tags, npm included, and each
`publish-<registry>.yml` stays inert. NuGet and Maven have no workable
dependency-by-URL path, so their interim channel is a release asset that a team
adds as a local source: clumsier for CI caches and teams, and the reason they
move to their registries first once approval comes.

| Ecosystem | Package                                                                                                            | First channel                                                                                                                                                     | Registry                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| npm       | `@githubnext/projections-sdk` (today)                                                                              | the release asset tarball, by URL (today)                                                                                                                         | npmjs.com: `publish-npm.yml` exists and awaits security approval                                                                                                         |
| Go        | `github.com/githubnext/projections/packages/extractors/sdk-go` (today)                                             | the subdirectory tag (today)                                                                                                                                      | proxy.golang.org, automatically; `tag-go-module.yml` records each version in the checksum database                                                                       |
| Cargo     | `projections-extractor-sdk` and the library crates (today)                                                         | `git` and `tag` (today)                                                                                                                                           | crates.io, with trusted publishing, once wanted: every dependency must be published first, the Engine and token crates included                                          |
| PyPI      | `githubnext-projections`, imported as `projections`                                                                | the runner's module on `PYTHONPATH` (today), plus a wheel attached to the release and `git+https://…@v<version>#subdirectory=packages/extractors/sdk-python`      | PyPI, with trusted publishing                                                                                                                                            |
| RubyGems  | `githubnext-projections`                                                                                           | Bundler's `git:` with `tag:` and `glob: "packages/extractors/sdk-ruby/*.gemspec"`                                                                                 | rubygems.org, with trusted publishing                                                                                                                                    |
| Hex       | `githubnext_projections`                                                                                           | Mix's `git:` with `tag:` and `sparse: "packages/extractors/sdk-elixir"`                                                                                           | hex.pm, with an API key in a release environment                                                                                                                         |
| Composer  | `githubnext/projections-php`                                                                                       | the mirror repository `githubnext/projections-php`, synced from the subdirectory by the Release workflow, by its tags                                             | Packagist, which reads `composer.json` at a repository's root, from the mirror                                                                                           |
| SwiftPM   | a library product `Projections`                                                                                    | the mirror repository `githubnext/projections-swift`, synced by the Release workflow, with `Package.swift` at its root; `.package(url:, from:)` resolves its tags | none: SwiftPM resolves Git; the Swift Package Index only indexes                                                                                                         |
| NuGet     | `GitHubNext.Projections.Extractor` and one package per library, under the reserved `GitHubNext.Projections` prefix | the `.nupkg` files attached to the release, added as a local folder source                                                                                        | nuget.org once approved, first, with trusted publishing (OIDC)                                                                                                           |
| Maven     | `com.githubnext.projections:extractor` and one artifact per library                                                | the artifacts attached to the release, as a file repository                                                                                                       | Maven Central once approved, first: the `com.githubnext` namespace verified by DNS TXT on githubnext.com, GPG-signed artifacts, sources and javadoc jars, a Portal token |

GitHub Packages isn't a channel: it needs authentication even to read public
packages, so a team couldn't add a dependency without a token.

### Extension names

Extensions are named under the same GitHub-owned namespaces as the SDKs. We
don't assume we can get a general-sounding name such as an `@projections` scope
or a `projections` organization, so no package uses one:

| Registry | An extension's name                                     | For example                                         |
| -------- | ------------------------------------------------------- | --------------------------------------------------- |
| npm      | `@githubnext/projections-<ecosystem>`                   | `@githubnext/projections-prisma`                    |
| NuGet    | `GitHubNext.Projections.Extractors.<Name>`              | `GitHubNext.Projections.Extractors.DotnetServices`  |
| Maven    | `com.githubnext.projections:<ecosystem>`                | `com.githubnext.projections:spring`                 |
| PyPI     | `githubnext-projections-<ecosystem>`                    | `githubnext-projections-django`                     |
| RubyGems | `githubnext-projections-<ecosystem>`                    | `githubnext-projections-rails`                      |
| Hex      | `githubnext_projections_<ecosystem>`                    | `githubnext_projections_phoenix`                    |
| Composer | `githubnext/projections-<ecosystem>`                    | `githubnext/projections-laravel`                    |
| Go       | a module path under `github.com/githubnext/projections` | `github.com/githubnext/projections/extensions/gorm` |
| SwiftPM  | a repository in the `githubnext` organization           | `githubnext/projections-swift`                      |

Each registry gets a `publish-<registry>.yml`, dispatched by the release at its
tag after approval and inert until configured, as `publish-npm.yml` is, so its
trusted publishing policy names one workflow. The mirror repositories are
created only when the Swift or PHP SDK starts; until then nothing syncs. Every
package is also attached to the GitHub release with a `.sha256`, so the
release's attestation covers it.

### Consumption in our own builds

Our builds install through packagefeedproxy.microsoft.io (`.npmrc`,
`nuget.config`, `PIP_INDEX_URL` in CI; Maven moves to
`https://packagefeedproxy.microsoft.io/maven/` once it is live, as
[CONTRIBUTING](../../../CONTRIBUTING.md#package-sources) plans). Two rules
follow:

- **We never consume our own SDK packages from a registry.** The proxy serves
  only versions about a week old, so a release could never test what it just
  published. Our tests, examples and the conformance suite use the SDKs from the
  workspace (project references, path dependencies, `replace`). The release
  proof installs each package from its release asset (a local NuGet or Maven
  folder, a wheel file), as it does the npm tarball today.
- **Each SDK's core depends on its language's standard library alone**, as the
  Go SDK does: `System.Text.Json` in .NET, `json` in Python, Ruby and PHP,
  Elixir's `JSON` (1.18 and later), Foundation in Swift. Java has no JSON parser
  in the JDK, so its core carries a small strict reader of its own, which it
  needs anyway to reject duplicate keys and unsafe numbers as the Engine does. A
  team adding an SDK then fetches nothing new, and the ecosystems the proxy
  doesn't serve (Go, Cargo, RubyGems, Hex, Composer, SwiftPM) need nothing from
  it.

## The decomposition rule and its gate

### A C# extension

An invented example. Larkspur's services are registered in modules, each class
marked `[LarkspurModule("billing")]`; a review should show which module a
changed registration belongs to. The team writes a local extension that calls
`dotnet-di`'s steps, as its default does, and adds a step of its own between
them. This is a sketch of the API phase 1 proposes:

```csharp
using GitHubNext.Projections.Extractors.DotnetServices;

return DotnetServices.Main(async request =>
{
    var model = await DotnetServices.ReadModel(request);
    var registrations = DotnetServices.Registrations(model);
    var graph = DotnetServices.Dependencies(registrations);
    AddLarkspurModules(model, registrations, graph);
    return DotnetServices.ToItems(graph);
});

static void AddLarkspurModules(ServiceModel model, Registrations registrations, ServiceGraph graph)
{
    foreach (var registration in registrations)
    {
        if (model.Type(registration.Implementation)?.Attribute("Larkspur.Composition.LarkspurModuleAttribute") is not { } module) continue;
        var name = module.Argument(0);
        var id = graph.Add(new Node($"module:{name}", "module", name));
        graph.Connect("contains", id, registration.Id);
    }
}
```

`ReadModel` builds the project and runs the prebuilt helper (shipped inside the
package) in its own process, and reads its JSON into the typed `ServiceModel`;
the helper and its JSON are the package's own. The team's project references
`GitHubNext.Projections.Extractors.DotnetServices` at a version its lock file
pins.

A prepare step in the repository's environment file builds it
(`{"id": "larkspur-projections", "run": ["dotnet", "build", "-c", "Release", "tools/Larkspur.Projections"], "key": ["tools/Larkspur.Projections/**"]}`),
since extractors run without the network and the protocol's stdout must hold
only the extraction: `dotnet run` would build first, and MSBuild's output could
reach stdout before the SDK's entry point controls it. The definition then runs
the built assembly directly, with the repository's own .NET:

```json
{
  "id": "services",
  "extractor": {
    "command": ["dotnet", "tools/Larkspur.Projections/bin/Release/net10.0/Larkspur.Projections.dll"],
    "sources": ["tools/Larkspur.Projections"]
  },
  "renderer": "dependency-injection",
  "inputs": {"project": "src/Billing.Api/Billing.Api.csproj"},
  "execution": {
    "environment": ["HOME", "DOTNET_ROOT", "NUGET_PACKAGES"],
    "prepare": ["larkspur-projections"]
  }
}
```

### Changes to the design doc

[Decomposable built-ins](../decomposable-built-ins.md) changes in five places:

- **Built-ins become extensions**, bundled or in their ecosystem's packages, and
  the rule applies inside each: its library is the steps it exports, and its
  default is a short function a team can copy and change between any two steps
  ([a library of steps](#an-extension-is-a-library-of-steps)).
- **The library** may be a package of any SDK registered in `.sdks/` that passes
  the decomposition tier, not only a Go package, a Rust crate or an SDK export.
- **The entry**: a bundled extension's entry is a Rust crate, as now; a
  published extension's entry is its package's program, which calls its default
  composition, within the same 300 lines.
- **Moved libraries**: when an integration moves out, the Rust library it
  replaces is removed in the same release (see below).
- **Inputs** become the options schema an extension declares, which core
  validates, and stay sugar over its steps. CEL rules over an extraction are
  core's, not a step of any extension.

### The SDK registry

`.sdks/<language>.yaml` declares each SDK, as `.built-ins/` declares each
built-in: its root, packages and published names, manifest, how to build and
test it, its conformance driver, the tiers it passes and its gate adapter.
`tools map`, `tools test`, `tools check --only <language>`,
`extractor-sdks.test.mjs`, the conformance runner and the gate all read it, so
adding an SDK is one file plus its code, not edits across the tools.

### Teaching the gate new languages

`check-built-ins` reads each language with code of its own today: `go.mjs`,
`rust.mjs`, `conformance-go.mjs`, `conformance-rust.mjs` and the TypeScript
compiler for scripts. Phase 0 makes that an adapter interface,
`check-built-ins/languages/<language>.mjs`, with Go, Rust and TypeScript moved
into it without a change in what they report:

| Hook                  | Decides                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `libraryKind`         | whether a path is this language's library (a `.csproj`, `pom.xml`, `pyproject.toml`, …)      |
| `libraryProblems`     | (a): published by a registered SDK, documented, exports something, not internal              |
| `entryProblems`       | (b): imports only the library, the SDKs and its runtime; at most 300 code lines              |
| `conformanceEvidence` | (c): a test case uses the composition through the library's import, in code a test case runs |

Each adapter reads source without the language's toolchain, so
`tools check --fast` stays fast and runs on machines without .NET or a JDK. That
makes it an approximation where the build evaluates more than the files say. For
C#, the adapter reads the project file's `ProjectReference` and
`PackageReference` items, and `using` directives and test attributes (`[Fact]`,
`[Theory]`, `[Test]`) with a small lexer that skips comments and strings, as the
Rust and Go adapters do. MSBuild can add references through
`Directory.Build.props`, targets and imports, under properties and conditions,
so the project file alone isn't the reference set. The .NET job therefore also
checks the references MSBuild evaluates for each entry project
(`dotnet msbuild -getItem:ProjectReference -getItem:PackageReference`) against
the same allowed list, and the gate checks that this test exists. Each later
language's job does the same with its build tool's evaluated dependencies.

### Built-ins that move out

Under [integrations as extensions](#integrations-as-extensions), every
integration for a code ecosystem moves out to an extension in its ecosystem's
language, one at a time. The Rust libraries they leave behind include three that
shipped stable in 0.7.0 over a helper (`dotnet-services`, `spring-beans` and
`python-api`) and the Rust readers of source (`jpa`, `prisma`, `go-orm`,
`django`, `django-models`, `rails-routing`, `active-record`, `phoenix-routing`,
`ecto`, `laravel-routing`, `laravel-database`, `php-api`, `swift-api` and
`aspire`). `efcore`
([#1185](https://github.com/githubnext/projections/pull/1185)) would join them
if it shipped first.

**Each stays only until its extension ships, and is removed in that same
release.** There is no long-term support and no parallel maintenance:

- Most first ship stable in 0.7.0, so there are no real dependents yet.
- Projections is at 0.x, where a release may change an extension's API.
- Keeping both would double the maintenance of every step, and split where teams
  look for the library.

Until then:

- Each is **provisional**: its README and crate documentation say it will move
  to an extension in its ecosystem, so a team that builds on it knows its code
  will be ported.
- `efcore-schema`'s Rust library (#1185) and `dotnet-public-api`'s decomposition
  are **held**, so neither ships a Rust library that phase 1 would remove.
- New built-ins for .NET, Java, Ruby and Elixir that need code conventions start
  with an issue, as
  [#1217](https://github.com/githubnext/projections/pull/1217)'s interim
  guidance says.

The release that removes one says so as a behavior change, with a migration
note: the package that replaces it, its step names beside the Rust ones, and its
README's Extending example ported, giving the same extraction. A definition that
names a built-in that moved out fails with a report that names the package to
add. The extension's own extraction doesn't change.

How a moved extension reads its source is its choice: the ecosystem's own tools
where they exist, or a port of today's Rust reader. The Ruby, Elixir and JPA
readers are thousands of lines each, so those moves wait for demand.

**Bundled extensions keep their Rust libraries**: `kubernetes`, `terraform-*`,
`github-actions`, `openapi`, `arm`, `tetragon`, `graphql`, `sql-ddl`,
`rust-api`, the `*-dependencies` libraries and the repository built-ins'. That
is their home under this proposal, not a stopgap, and a team's tier 3 over one
of them is a local Rust extension.

After phase 1, `dotnet-di` is a C# extension, with no Rust crate:

```yaml
decomposed:
  extractors/dotnet-di:
    library: [packages/extractors/sdk-dotnet/Projections.Extractors.DotnetServices]
    entry: [packages/extractors/sdk-dotnet/cmd/DotnetDi/Program.cs]
    composition: DotnetServices.Extract
    conformance: packages/extractors/sdk-dotnet/test/DotnetServices.Tests/ExtendTests.cs
pending: []
```

## Conventions in three tiers

Most conventions a team adds to a built-in don't need code: a custom kind that
behaves like a known one, a field path that holds a reference, an annotation
that names an owner, a macro that is an alias for a scope. Writing each of them
as a step makes every team that has one write code, in the extension's language,
and run it with `--trust`. So conventions come in three tiers, and a team uses
the lowest one that can say what it means:

1. **Options**, in the definition's `inputs`: no code, and no `--trust` beyond
   what the extension itself needs. Each extension declares its options' JSON
   Schema, and core validates a definition against it, so an editor completes
   and checks them, and a definition with an unknown option fails to load,
   naming it. Several built-ins already have options of this kind (see
   [every built-in by tier](#every-built-in-by-tier)). Inside the extension, an
   option stays sugar over a step a team could write.
2. **CEL rules over the extraction**, for what an option can't express: a
   computed field, a condition, a value from two fields. CEL is already
   Projections' expression language for
   [comparators](../../contracts/comparisons.md) and
   [structural rules](../../contracts/structural-rules.md), run by the rules
   interpreter, type-checked when the file loads and bounded by a deterministic
   cost budget. Cluster operators already know it from Kubernetes'
   ValidatingAdmissionPolicy and CRD validation rules. A rule reads the items of
   an extraction from any extension, and core evaluates it on the finished
   extraction, so it works the same for every extension, whatever its language.
   It adds no `--trust` requirement of its own: there are no I/O functions by
   construction, so it can't read files, run tools or reach the network. A test
   holds the native interpreter to `rules.wasm`'s results.
   [#1256](https://github.com/githubnext/projections/pull/1256) landed the
   interpreter for extractors' hooks, linked into an extractor; under this
   proposal core evaluates rules instead, in a worker process of its own under
   the same memory ceiling and timeout as an extractor's process. The cost meter
   can't charge every allocation before it happens, so those limits stay the
   boundary: a rule that exhausts them fails its extraction, never the CLI.
3. **A local extension**, the deep fallback: a convention that joins across
   items, reads another file in the repository, follows calls, needs state, or
   needs facts the extraction doesn't hold. It is an extension in the repository
   that composes a published extension's steps with its own
   ([a library of steps](#an-extension-is-a-library-of-steps)). It needs
   `--trust`, and is written in that extension's language.

Tier 1 is each extension's and tier 2 is core's, so neither needs an SDK in the
team's language. A team that outgrows one option writes that one as a step in
its local extension and keeps the rest, since the extension's steps take the
same options. Options and rules are part of the definition, so its digest covers
them, and the Projections build that the cache key already names covers the
interpreter.

Some conventions an earlier revision called tier 2 are expressions evaluated
while an extension reads (a naming strategy, a macro whose routes depend on its
arguments), not rules over the finished extraction.
[Every built-in by tier](#every-built-in-by-tier) names them. Whether an
extension may declare an option that holds a CEL expression, evaluated with
core's interpreter, or must leave them to tier 3, is an
[open question](#open-questions).

Options can share a vocabulary where extensions share a model. Tetragon's
`WorkloadKind` and Kubernetes' workloads are the same convention (a kind and
where its pod template is), so both extensions declare the same `workloads`
schema, published as a fragment an extension's options schema can reference; the
database schema extensions share `naming`, and the public API extensions share
`exclude` and `mark`. A shared fragment is an agreement between extensions, not
something core interprets.

## Built-ins that read configuration

Several built-ins read a configuration format, not a programming language:
`kubernetes-resources`
([#1157](https://github.com/githubnext/projections/pull/1157), open, with its
library in the Rust crate `projections-extractor-kubernetes`),
`github-actions-jobs`, `terraform-infrastructure`, `terraform-modules`,
`openapi-spec`, `azure-what-if` (its library `arm` in
[#1200](https://github.com/githubnext/projections/pull/1200), open),
`tetragon-policies` (its library `tetragon` in
[#1201](https://github.com/githubnext/projections/pull/1201), open) and
`aspire-app-model`. Under
[integrations as extensions](#integrations-as-extensions) they are bundled
extensions in Rust: their formats belong to no programming language, so there's
no ecosystem language to write them in, and no ecosystem package manager to
install them with. Their conventions are tiers 1 and 2, so a team's rare tier 3
is a local Rust extension that composes the bundled extension's steps.
`aspire-app-model` is the exception: AppHosts are C#, so it moves out to a C#
extension, by demand, and stays bundled until then.

### What their conventions look like

Every one of these libraries' `## Extending` examples, read from the code, is a
declarative convention written as a Rust pass:

| Built-in (library)                              | Its Extending example                                                                               | What the pass really says                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `kubernetes-resources` (`kubernetes`)           | a `VaultSecret`'s `spec.target` refers to a Secret; the `example.com/owner` annotation is a field   | a field path is a reference; a field is data |
| `tetragon-policies` (`tetragon`)                | `Microservice` runs pods from `spec.pod` (`WorkloadKind::new`); an owner annotation is a field      | a custom kind is a workload; field is data   |
| `azure-what-if` (`arm`)                         | the `keyVault` tag names the vault a resource reads; property names with `pepper` hold secrets      | a tag is a reference; a word means secret    |
| `terraform-infrastructure` (`terraform-plan`)   | the `team` tag is the resource's owner                                                              | a field is data                              |
| `terraform-modules` (`terraform-configuration`) | names ending `_dsn` hold secrets (`database.secret`, over `sensitive_name`)                         | a name pattern means secret                  |
| `openapi-spec` (`openapi`)                      | operations marked `x-internal: true` are left out; `x-audience` is an attribute                     | a selector excludes; an extension is data    |
| `github-actions-jobs` (`github-actions`)        | a job calling `shop/platform/.github/workflows/deploy.yml@…` is "Deploy to" its `environment` input | a selector relabels; an input is data        |
| `aspire-app-model` (`aspire`)                   | `AddAcmeBus` is a `broker`, `AddAcmeLedger` a `database-server` (`model.kinds.define`)              | a method name maps to a kind                 |

None of them needs a loop the reader has to follow, and `openapi-spec` already
has the declarative form for one of them: `inputs.extensions` keeps named `x-`
extensions as attributes.

### An example per tier

Invented examples for `kubernetes-resources`.

**Tier 1.** The platform runs Argo Rollouts, so a `Rollout` is a workload whose
pod template is `spec.template`, like a Deployment's. A `VaultSecret` creates
the Secret its `spec.target` names. The `larkspur.dev/team` annotation is each
resource's owner, and `app.kubernetes.io/part-of` groups resources. These are
options the Kubernetes extension declares:

```json
{
  "inputs": {
    "paths": ["deploy/**/*.yaml"],
    "conventions": {
      "workloads": [{"group": "argoproj.io", "kind": "Rollout", "podTemplate": "spec.template"}],
      "references": [{"kind": "VaultSecret", "path": "spec.target", "to": {"kind": "Secret"}}],
      "fields": {"owner": {"annotation": "larkspur.dev/team"}},
      "groups": {"label": "app.kubernetes.io/part-of"}
    }
  }
}
```

**Tier 2.** On older manifests the owner is a `team` label instead of the
annotation. Which one applies depends on the manifest, so it's CEL rules over
the extraction, which core evaluates after the Kubernetes extension returns. The
extension keeps an object's metadata, flattened, under its item's `data.values`.
A rule applies only to the items its `when` matches, and a later rule wins, so
the annotation takes precedence over the label, and an item with neither, such
as a namespace, gets no owner. A sketch:

```json
{
  "rules": [
    {
      "field": "owner",
      "when": "has(item.data.values) && 'metadata.labels.team' in item.data.values",
      "value": "item.data.values['metadata.labels.team']"
    },
    {
      "field": "owner",
      "when": "has(item.data.values) && 'metadata.annotations[larkspur.dev/team]' in item.data.values",
      "value": "item.data.values['metadata.annotations[larkspur.dev/team]']"
    }
  ]
}
```

**Tier 3.** Larkspur's service catalog, `catalog/services.yaml`, maps each
service to its on-call rotation. A review should show the rotation that owns a
changed Deployment. That joins manifests with a file that isn't a manifest, so
it's a local Rust extension over the Kubernetes library. A sketch on the
library's current API, whose steps are named passes, with `Catalog` and its
`parse` the team's own:

```rust
use projections_extractor_kubernetes::{PASS_ACCESS, Pass, collect, defaults};

fn rotations(catalog: Catalog) -> Pass {
    Pass::new("rotations", move |cluster| {
        for resource in &mut cluster.resources {
            let Some(object) = &resource.object else { continue };
            let service = object.value["metadata"]["labels"]["app.kubernetes.io/name"].as_str();
            if let Some(rotation) = service.and_then(|service| catalog.rotation(service)) {
                resource.entity["data"]["rotation"] = rotation.into();
            }
        }
        Ok(())
    })
}

fn main() -> std::process::ExitCode {
    projections_extractor_sdk::main("rotations", |cx| {
        let catalog = Catalog::parse(&cx.read_source("catalog/services.yaml")?)?;
        collect(cx, || defaults().after(PASS_ACCESS, [rotations(catalog)]))
    })
}
```

It reads the catalog through the request's context, so each side of a comparison
reads its own revision's catalog.

### What would move, built-in by built-in

From the public state each library's passes change today. "Tier 3" is what stays
code.

| Built-in                   | Tier 1                                                                                                                                                                                         | Tier 2                                                 | Tier 3 (Rust)                                                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `kubernetes-resources`     | custom workload kinds and their pod template paths; references by field path (`Cluster::refer`); annotation or label fields; groups by label; excluded kinds (`Cluster::remove`); secret names | a computed reference target; an exclusion predicate    | joins across objects or with other files; new relationship kinds over many objects |
| `tetragon-policies`        | workload kinds (`WorkloadKind`), shared with Kubernetes; owner annotations                                                                                                                     | which workloads a selector covers, beyond labels       | rarely                                                                             |
| `azure-what-if`            | secret words (`secrets.words`); references from a tag to a resource type by name (`lookup`)                                                                                                    | a reference target computed from several tags          | rarely                                                                             |
| `terraform-infrastructure` | data fields from attribute paths (`values.tags.team`); references from attribute paths; grouping by tag or module                                                                              | an owner from several tags                             | rarely                                                                             |
| `terraform-modules`        | secret names (`database.secret`, as words and suffixes over `sensitive_name`); module source classes                                                                                           | a secret predicate over the name                       | rarely                                                                             |
| `openapi-spec`             | kept extensions (`inputs.extensions`, today); exclusion by extension value                                                                                                                     | an exclusion or attribute predicate over a declaration | rarely                                                                             |
| `github-actions-jobs`      | labels and data for jobs calling a reusable workflow (`uses()` prefix, `with()` inputs)                                                                                                        | a label built from inputs                              | rarely                                                                             |
| `aspire-app-model`         | method names to kinds (`model.kinds.define`)                                                                                                                                                   | rarely needed                                          | rarely: an integration whose resources depend on its code                          |

Secret names in every row become one entry in #1179's shared `Redaction` rules
rather than a convention per built-in.

### Where option B fits

[Option B](#option-b-post-processing-in-any-language) sees only the finished
extraction. For configuration that's enough to relabel, group and add data the
built-in already copied, but not to make a `Rollout` a workload: the built-in
never looked inside it, so its references to ConfigMaps and Secrets were never
added and aren't in the output. Tier 2 is core's own transform over a finished
extraction, in CEL and without code, and option B would be the same in any
language, with code. Tier 1 does what neither can, inside the extension, so
option B matters less for configuration than for languages, which is part of why
it is held.

## Every built-in by tier

Which tiers each built-in's conventions need, read from its inputs, its
library's passes and its README's `## Extending` example, or, for a built-in
still `pending` or in an open pull request, from its model. "Existing" names the
inputs that are tier 1 conventions today: inputs that change what is built, not
only which files or packages are read. "Tier 3" names what only code can say,
and in which language.

A few tier 2 entries below are expressions that run while the extension reads,
not rules over the finished extraction: `jpa-schema`'s naming strategy,
`rails-schema`'s and `ecto-schema`'s statements whose effect depends on their
arguments, `django-migrations`' custom operations, `python-public-api`'s
decorators that depend on their arguments, and the route built-ins' macros whose
routes depend on their arguments. Whether they stay tier 2, as options holding a
CEL expression, or become tier 3 is an [open question](#open-questions).

### Dependencies

All nine are `pending` on `main`, with decomposition pull requests open
([#1169](https://github.com/githubnext/projections/pull/1169),
[#1191](https://github.com/githubnext/projections/pull/1191),
[#1194](https://github.com/githubnext/projections/pull/1194),
[#1202](https://github.com/githubnext/projections/pull/1202),
[#1206](https://github.com/githubnext/projections/pull/1206),
[#1207](https://github.com/githubnext/projections/pull/1207),
[#1208](https://github.com/githubnext/projections/pull/1208),
[#1210](https://github.com/githubnext/projections/pull/1210) and
[#1212](https://github.com/githubnext/projections/pull/1212)). Their conventions
are which packages are the team's own (a name prefix, a scope, a registry, a
source), how they group and who owns them.

| Built-in                     | Tiers | Existing | Conventions                                    |
| ---------------------------- | ----- | -------- | ---------------------------------------------- |
| `bundler-dependencies`       | 1     | none     | internal gems by source or name prefix; groups |
| `cargo-dependencies`         | 1     | none     | internal crates by registry or name prefix     |
| `composer-dependencies`      | 1     | none     | internal packages by vendor                    |
| `go-dependencies`            | 1     | none     | internal modules by path prefix                |
| `mix-dependencies`           | 1     | none     | internal packages by organization or source    |
| `nuget-dependencies`         | 1     | none     | internal packages by ID prefix or feed         |
| `python-dependencies`        | 1     | none     | internal packages by index or name prefix      |
| `swift-package-dependencies` | 1     | none     | internal packages by URL host                  |
| `workspace-dependencies`     | 1     | none     | internal packages by scope; workspace groups   |

### Repository and size

| Built-in                  | Tiers | Existing   | Conventions                                           |
| ------------------------- | ----- | ---------- | ----------------------------------------------------- |
| `code-statistics`         | 1     | none       | which files are tests, generated or vendored, by glob |
| `repository-map`          | 1     | none       | groups by path                                        |
| `scip-file-references`    | 1     | none       | groups of files; references to leave out              |
| `xcode-modules`           | 1     | none       | modules that are the team's own                       |
| `openrewrite-data-tables` | 1     | `detail`   | recipes to group                                      |
| `command-output`          | none  | `commands` | the commands are the team's own already               |
| `renderer-scenarios`      | none  | none       | development input                                     |

### Configuration

From [built-ins that read configuration](#built-ins-that-read-configuration).

| Built-in                             | Tiers          | Existing            | Tier 3 (Rust)                                                           |
| ------------------------------------ | -------------- | ------------------- | ----------------------------------------------------------------------- |
| `kubernetes-resources` (#1157, open) | 1, 2; rarely 3 | none                | joins across objects or with other files                                |
| `tetragon-policies`                  | 1, 2           | none                | rarely                                                                  |
| `azure-what-if`                      | 1, 2           | none                | rarely                                                                  |
| `terraform-infrastructure`           | 1, 2           | none                | rarely                                                                  |
| `terraform-modules`                  | 1, 2           | none                | rarely                                                                  |
| `openapi-spec`                       | 1, 2           | `extensions`        | rarely                                                                  |
| `github-actions-jobs`                | 1, 2           | none                | rarely                                                                  |
| `github-agentic-workflows`           | 1              | `groups`, `classes` | none seen                                                               |
| `aspire-app-model`                   | 1; rarely 3    | none                | an integration whose resources depend on its code; C# once it moves out |

### Database schemas

| Built-in                      | Tiers          | Existing                           | Conventions, and what is tier 2 or 3                                                                                                                                                                                                         |
| ----------------------------- | -------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prisma-schema`               | 1              | none                               | documentation tags (`/// @pii`, `/// @audited`) as data, the Extending example                                                                                                                                                               |
| `go-orm-schema`               | 1              | `inferForeignKeys`                 | GORM's `NamingStrategy{TablePrefix}`, the Extending example, is a prefix                                                                                                                                                                     |
| `jpa-schema`                  | 1, 2           | `naming` (JPA or Spring Boot)      | a table prefix, the Extending example, is tier 1; a custom `PhysicalNamingStrategy`'s rule, such as join table names ([#1167](https://github.com/githubnext/projections/pull/1167)), is tier 2: a CEL function from logical to physical name |
| `rails-schema`                | 1, 2           | `inflections`                      | a gem's statement such as `create_hypertable`, kept as data, and foreign keys a column name implies (`created_by_id`), both from the Extending example, are tier 1; a statement whose effect depends on its arguments is tier 2              |
| `ecto-schema`                 | 1, 2           | none                               | `soft_delete()`, which adds a fixed `deleted_at`, is tier 1; `money :name`, two columns named from its argument, is tier 2                                                                                                                   |
| `django-schema` (#1174, open) | 1              | none                               | the helper imports the models, so Django has already resolved abstract bases and mixins; conventions are field classes and options as data                                                                                                   |
| `django-migrations`           | 1, 2; rarely 3 | `fields`, `userModel`, `swappable` | custom field classes are mapped today (`fields`); a custom operation, such as the Extending example's `CreateAuditTrigger`, is tier 2 when its arguments say what it adds, and Python code when only running it would                        |
| `efcore-schema` (#1185, open) | 1, 2           | none                               | the facts #1185 gathers (value converters, attributes, shadow properties, query filters, annotation keys) as data or groups                                                                                                                  |

The rarely-3 cases the first pass named don't apply where the built-in reads the
result rather than the source: `rails-schema` reads `db/schema.rb` or
`structure.sql`, in which concerns don't appear, and `django-schema` reads the
models Django built, abstract bases included.

### Public APIs

| Built-in                       | Tiers | Existing | Conventions                                                                                                                 |
| ------------------------------ | ----- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `typescript-public-api`        | 1, 2  | none     | JSDoc tags (`@internal`, `@beta`) and generated files, which the library's convention utilities already read                |
| `python-public-api`            | 1, 2  | none     | subpackages to leave out (the Extending example's `experimental`); decorators as marks, tier 2 when it depends on arguments |
| `go-public-api`                | 1     | none     | the published packages; `exp/` as experimental, the Extending example                                                       |
| `swift-public-api`             | 1     | none     | a leading underscore as not API, the Extending example                                                                      |
| `rust-public-api`              | 1     | none     | `#[doc(hidden)]` and feature-gated items as marks                                                                           |
| `dotnet-public-api` (pending)  | 1, 2  | none     | attributes such as `[EditorBrowsable(Never)]` and `[Experimental]` as marks                                                 |
| `php-public-api` (#1177, open) | 1, 2  | none     | `@internal` docblocks and namespaces                                                                                        |

### Routes

| Built-in                       | Tiers   | Existing      | Conventions                                                                                                                                                                                              |
| ------------------------------ | ------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rails-routes`                 | 1, 2, 3 | `inflections` | `health_check`, a fixed route, is tier 1; `api_version N do … end`, a scope whose path, module and names come from its argument, is tier 2; routes a helper generates by looping over data are Ruby code |
| `phoenix-routes`               | 1, 2, 3 | none          | `health_check` and `admin_scope path do … end`, a scope with fixed pipelines, are tier 1; a macro whose routes depend on its arguments is tier 2; a macro that generates routes from data is Elixir code |
| `laravel-routes` (#1183, open) | 1, 2, 3 | none          | the same three kinds, in PHP                                                                                                                                                                             |
| `laravel-schema` (#1183, open) | 1, 2    | none          | as `rails-schema`                                                                                                                                                                                        |

### Dependency injection

For `dotnet-di`, `spring-di` and `nestjs-di`, the container has already run
every registration, so whatever a team's helpers register is in the facts, and
the common conventions (an attribute or annotation that puts a service in a
module, a factory known to depend on a service) are tier 1. `effect-di` is
different: it reads the project's syntax and types with its compiler and runs
nothing, so wiring behind runtime branches or layers that functions build is
missing from its facts, as its README says, and conventions there are more often
code. What a team means by a decorator, a keyed resolution rule or a factory
that builds several services is code, so tier 3 is more common here than
anywhere else.

| Built-in    | Tiers   | Existing                            | Tier 3                                                                              |
| ----------- | ------- | ----------------------------------- | ----------------------------------------------------------------------------------- |
| `dotnet-di` | 1, 2, 3 | none                                | factories and decorators; C#. The Extending example's modules are tier 1            |
| `spring-di` | 1, 2, 3 | `profiles`, `properties`, `include` | custom conditions and factory beans; Java                                           |
| `nestjs-di` | 1, 2, 3 | none                                | dynamic modules; TypeScript, whose SDK exists                                       |
| `effect-di` | 1, 2, 3 | none                                | layers its static analysis can't see, built by the team's own functions; TypeScript |

### Request flows

| Built-in           | Tiers | Existing               | Tier 3                                                                                                                                                                                                   |
| ------------------ | ----- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `go-request-flows` | 1, 3  | `flagChecks`, `detail` | entry points that aren't routes (tools dispatched by a `switch` on constants, as in [the motivating example](../decomposable-built-ins.md#why)), path dispatch, injected functions; Go, whose SDK exists |

### What it says about the order

Of the 46 built-ins (the 45 on `main` and `kubernetes-resources`), 37 need only
tiers 1 and 2, two need no conventions (`command-output`, `renderer-scenarios`),
and seven need tier 3 regularly: the four dependency injection built-ins,
`go-request-flows`, `rails-routes` and `phoenix-routes`. Among the 37, a few
name a rare tier 3: joins across objects in the configuration built-ins, an
Aspire integration's code, and a `django-migrations` operation only running it
explains. The first pass's conclusion holds: tier 3 concentrates in dependency
injection, request flows and route DSLs. Two of its examples don't apply, as the
database section says.

What that means for the SDKs:

- **Tiers 1 and 2 reach the most teams for the least work**, and need no new
  SDK: options are each extension's, and rules are core's. They can ship
  alongside phase 1, built-in by built-in.
- Tier 3's languages, excluding Go and TypeScript, whose SDKs exist: **C#**
  (`dotnet-di`), **Java** (`spring-di`), **Ruby** (`rails-routes`), **Elixir**
  (`phoenix-routes`), then **PHP** (`laravel-routes`) and, rarely, **Python**
  (`django-migrations`). So the order after .NET is Java, then Ruby and Elixir,
  then PHP and Python. Python moves later than the first ordering had it.
- When an ecosystem's SDK arrives, its integrations move out to it one at a
  time, schemas and public APIs included, even where their conventions are only
  tiers 1 and 2: an extension is written in its ecosystem's language.
  Configuration's rare tier 3 is a local Rust extension, so it needs no SDK.

## Option B: post-processing in any language

Status: **held.** The owner wants to avoid too many ways to do the same thing,
so it isn't in any phase, and it's revisited only on a demonstrated gap: a
convention tiers 1 and 2 can't express, for a team whose language has no SDK.
The design is kept here for that day.

An alternative, or a complement, to per-language libraries: a transform that
runs over a built-in's finished extraction, in any language, typed by our
schemas.

### How it works

Most of it exists. A custom extractor can already name built-ins under
`extractor.upstream` and receives their extractions in the request
([upstream extractions](../extractor-composition.md)). Option B adds:

- **A transform helper in every SDK**: `Transform(upstream, func)` reads the
  named upstream extraction as the generated domain type, calls the team's
  function and writes the result. It needs only the SDK's core tier and the
  generated types, so it could arrive in any SDK after phase 0.
- **A preservation check for transforms**, the `preservation` family run against
  the upstream extraction: every item keeps its ID; changes are limited to what
  the transform declares (labels, data fields, added items in its own
  namespace).
- **Documentation**, in the extending guide, of when to use it.

An invented example in Python: Larkspur's payments schema marks columns holding
card data with a `pci_` prefix, and reviewers should see them:

```python
from projections import transform

def mark_pci(schema):
    for column in schema.entities_of_kind("column"):
        if column.label.startswith("pci_"):
            column.data["classification"] = "pci"
    return schema

transform("schema", mark_pci)
```

### Its limits

- **It sees only the output.** Facts the built-in gathered and didn't build into
  items (an attribute's arguments, a `switch`'s constants, an unexported type)
  are gone. A convention that needs them can't be written.
- **It can't change what the built-in finds.** A new entry point that reach
  should follow, a custom kind whose references should be added, or a naming
  strategy that changes physical table names all happen inside the passes.
- **Bounds.** At most eight upstream extractions, each held to the downstream
  definition's `execution.maxOutputBytes` and `maxEntities` (64 MiB and 50,000
  entities by default, up to 128 MiB and 250,000). The composition design's "8
  MiB per extraction" predates those limits.
- **Trust.** It is a custom extractor, so it needs `--trust`, which tiers 1 and
  2 of [conventions](#conventions-in-three-tiers) don't.

### If it is revisited

It would be a complement for annotation-style conventions, costing a helper and
a check on top of the generated types. Per-language libraries stay the way to
change what a built-in finds, which is what decomposition exists for.

## Order of work

Each phase is a series of pull requests. Every phase ends with the built-ins'
extractions unchanged on their fixtures (the extraction documents compared
before and after), `npm run check:built-ins` passing, and the full
`tools check`.

### Phase 0: one contract for the SDKs we have

Deliverables:

- `packages/schemas/src/sdk.ts` and
  `packages/schemas/fixtures/sdk/contract.json`: the constants, limits, codes,
  messages and concept names.
- `tools/sdkgen/`: the intermediate model and emitters for Rust, Go, Python and
  TypeScript, registered in `generated.ts` (`needs: []`, `fix: true`), replacing
  `token-weights.mjs`. Go's protocol types become generated, keeping their
  names; their methods stay hand-written in other files. The Rust SDK gains a
  generated, typed `schema` module beside its `Value` API, without breaking it,
  adopted incrementally: new or touched built-ins use it, with no migration of
  the rest at once. The concept table in the extractor contract is generated.
- The conformance suite: the families, `gaps.json`, the driver protocol, drivers
  for Rust, Go, TypeScript and Python, and `tools test sdk-conformance` in CI.
  `drift_test.go` is replaced by the `round-trip` and `contract` families;
  `conformance_test.go`'s cases move into the `protocol` family.
- Shared pass primitives, the convenience for libraries whose steps share one
  state ([a library of steps](#an-extension-is-a-library-of-steps)):
  `projections_extractor_sdk::passes` (a generic `Passes<State>`) adopted by the
  17 Rust libraries, and a Go `extractor/passes` package adopted by
  `requestflows` and `publicapi`. Both reject duplicate names, the tightening
  the pass contract proposes; a missing name keeps failing when it runs, as
  their users' code expects. A shared preservation harness in the Rust SDK's
  `testing` feature and in Go.
- The gate's language adapters (Go, Rust, TypeScript), with the same output, and
  `.sdks/` with four files: Rust, Go, TypeScript, and Python, whose entry names
  the runner's module (`packages/cli/python/projections`), its driver and its
  tiers (core and tokens) without publishing a package, so the conformance
  runner finds it.
- #1179's phase 1 follow-up for the other SDKs (every error a failure report),
  landing with its `failures` cases.

Checks:

- `tools generated` reports nothing stale, and `tools fix` regenerates
  everything without a toolchain.
- `tools test sdk-conformance` passes, for each of the four SDKs, the families
  of the tiers it declares: Rust, Go and TypeScript every tier they implement
  today, and Python core and tokens (it has no generated values, processes or
  passes, which phase 0 doesn't add). `gaps.json` has no more entries than
  `notApplicable` and the Rust exemptions have today.
- `extractor-sdks.test.mjs` passes against the generated table.
- `check-built-ins.test.mjs` passes unchanged.

### Every built-in through the protocol

The first step of the migration, beside phase 0. Deliverables:

- Every built-in runs through the extension protocol in process: the CLI hands
  it the request a published extension would get and reads back an extraction,
  with nothing else passing between them.
- Each built-in has a version of its own, starting at the CLI's, recorded in
  each extraction it returns.
- Each built-in declares its options' JSON Schema, and core validates a
  definition against it when it loads.
- The extractor contract documents the protocol's version, the extraction
  format's, and the rule that an extension's major version, not core's, moves
  when its ecosystem breaks.

Checks: every built-in's extractions are unchanged on its fixtures, apart from
the version they record; a definition with an unknown or ill-typed option fails
to load, naming it.

### Phase 1: the .NET SDK and its libraries

The first integrations to move out. Deliverables:

- `packages/extractors/sdk-dotnet/`: `GitHubNext.Projections.Extractor` (core,
  paths and processes, generated values, tokens, decomposition) and
  `GitHubNext.Projections.Extractor.Testing`, targeting `net10.0`, with the BCL
  alone (the helper keeps whatever target it needs to load older applications);
  its C# emitter in `tools/sdkgen`; its conformance driver.
- `tools` support: a .NET unit in the package map, `tools test`,
  `tools check --only dotnet` (`dotnet format --verify-no-changes`, warnings as
  errors), a CI job with the pinned SDK restoring through the proxy.
- The C# extensions: `GitHubNext.Projections.Extractors.DotnetServices`,
  `.EfCore` and `.PublicApi`, each with its own version, public steps and the
  types they pass (`ReadModel`, which builds the project, runs the prebuilt
  helper in its own process and reports their failures, ported from
  `dotnet-support`'s `toolchain.rs`, `failure.rs` and `output.rs`, and the steps
  that turn its model into items), a short default `Extract` and `Main`, its
  options schema, an `## Extending` README section and an xUnit conformance
  test.
- The helper's JSON: the [facts](../../contracts/facts.md) document
  [#1289](https://github.com/githubnext/projections/pull/1289) specified, kept
  as the extensions' private format. It moves out of the published schemas into
  the .NET SDK, and needs no compatibility gate.
- The three built-ins move out: the CLI no longer ships them or the helper, and
  a definition names the extension, whose package the team references. They
  require a .NET 10 runtime from this release, where the helper alone needed
  .NET SDK 8.0.100 or newer. Their READMEs and the changelog say so, and on a
  machine without it they fail with a report that names the requirement.
  `dotnet-public-api` leaves `pending`.
- `dotnet-services` removed in the same release, with its migration note and its
  Extending example ported to C#. `efcore-schema` and `dotnet-public-api` become
  composable for the first time, in C#.
- The gate's C# adapter and `.sdks/dotnet.yaml`.
- The `.nupkg` files attached to the release, and the release proof building an
  extension from those assets offline; `publish-nuget.yml` with trusted
  publishing, inert until registry approval.
- A C# column in the concept table, a "Write an extractor in C#" guide and a
  `projections init` C# starter, beside the Go, Node, Python and Swift ones.

Checks:

- The .NET SDK passes every tier of the suite.
- The opt-in native .NET suite gives byte-identical extractions for every
  fixture of the three built-ins, before and after, apart from the version they
  record.
- The ported Extending example gives the extraction the Rust one gave.
- A comparison across a commit that upgrades an extension extracts each side
  with its own pinned version.
- An example extension in `examples/extractors/` builds from the release's
  `.nupkg` with no network.

### Conventions, beside the .NET phase

Tiers 1 and 2 need no SDK, and
[37 of 46 built-ins](#what-it-says-about-the-order) need nothing more, so they
ship alongside the .NET phase:

- each built-in's conventions as options in the schema it declares
  ([every built-in through the protocol](#every-built-in-through-the-protocol)),
  a built-in at a time, each building a step inside it;
- shared option fragments first: Kubernetes and Tetragon `workloads`, database
  `naming`, public API `exclude` and `mark`;
- CEL rules over the extraction, evaluated by core in a bounded worker, with a
  CEL environment for extractions (`item`, its `data`, and the extraction's
  other items by ID);
- each built-in's README gains a "Conventions" section before `## Extending`, so
  a team reads the tiers in order.

Checks: each option and rule gives the extraction its documentation says, on the
fixtures of every built-in that reads it; a definition with an unknown option or
an ill-typed rule fails to load, naming it; no option or rule adds a `--trust`
requirement beyond what its extension needs.

### Extensions on SDKs we have

`prisma-schema` and `go-orm-schema` move out to the TypeScript and Go SDKs,
which exist, so they need no new SDK. They come after phase 1, and their order
beside Java is by demand:

- `prisma-schema` becomes `@githubnext/projections-prisma`, an npm package whose
  steps and default are [the example](#an-extension-is-a-library-of-steps)'s.
- `go-orm-schema` becomes a Go extension, reading Go source with Go's own
  packages, as `go-request-flows` does, where today a Rust lexer reads it.
- Each removes its Rust library in the same release, with a migration note.
- Drizzle ([#1280](https://github.com/githubnext/projections/pull/1280)) lands
  bundled, and moves out to TypeScript the same way, in a release of its own.

### Then, by demand

Each later SDK repeats phase 1's list: the core and driver, `tools` support, a
CI job, its extensions, the gate adapter, `.sdks/<language>.yaml`, publishing
and documentation, with its integrations moving out one at a time. Java is next.
After it, demand decides (issues, discussions, contributors, trials), defaulting
to where tier 3 is needed (see
[every built-in by tier](#what-it-says-about-the-order)):

1. **Java**: `spring-di`'s helper is already Java, so `spring-beans` moves to a
   Java extension, with the helper inside it, as `dotnet-services` does, and is
   removed in that release. `jpa-schema` follows. Release assets until Maven
   Central is approved.
2. **Ruby and Elixir**: `rails-routes`, `rails-schema`, `phoenix-routes` and
   `ecto-schema`. A team's routing helper is a `Method` (`rails-routing`) or a
   `Macro` (`phoenix-routing`) inside today's Rust evaluator; in a Ruby or
   Elixir extension it is code in the team's own language, between the
   evaluator's steps. Until then, a data-driven DSL stays a Rust pass on the
   existing `Method` and `Macro` extension points.
3. **Python and PHP**. Python: the runner's module becomes the published SDK
   from the same source, and `python-public-api`, `django-schema` and
   `django-migrations` move to Python extensions, the first two with their
   helpers inside them. PHP, from its mirror repository: `laravel-routes`,
   `laravel-schema` and `php-public-api`.
4. **Swift**: `swift-public-api` moves to a Swift extension; its conventions are
   tier 1. The SDK also serves custom extractors, whose `projections init`
   starter speaks the protocol today, from its mirror repository.
5. **Aspire**: `aspire-app-model` moves to a C# extension when its users need
   tier 3 regularly.

## Alternatives considered

- **Stay Rust-only, every integration bundled.** It's the status quo. Its gain
  is one binary with nothing else to install, which isn't a goal. Its costs are
  in what is: an all-C# repository needs a Rust toolchain to add a step, and a
  change to one ecosystem's integration is a release of all of Projections.
- **A facts seam** (the previous revision): every built-in's reader writes a
  facts document, and core carries it, applies conventions to it and passes it
  to a library in the ecosystem's language. Facts became a second public
  contract, one per ecosystem, that core had to version and keep stable, so an
  ecosystem's change became core's; each integration was split across two
  languages; and a team could add its own facts in one place, after the reader.
  An extension keeps its reading and its building together, as steps a team can
  compose anywhere, behind the one protocol core already has.
- **Fixed hook points**: named slots a team's code plugs into, such as "after
  the reader" or "before naming". Every convention we've seen needs a different
  slot, and each slot is an API to keep. Public steps and a default short enough
  to copy let a team put code anywhere.
- **An integration for a code ecosystem in two languages**, Rust for teams
  without the ecosystem's runtime and the ecosystem's language for teams that
  extend it. It doubles the maintenance of every step, and the two drift. A
  language-neutral format is different, and may have more than one
  implementation as an
  [allowed exception](#bundled-extensions-for-language-neutral-formats).
- **Install extensions on demand**, as `gh` and `az` do. It would put packages
  on a machine without the team's package manager asking for them, and keep the
  version out of the lockfile.
- **Ship the Engine as WebAssembly or a C library inside every SDK**, so no SDK
  ports normalization. It would add a WebAssembly runtime or native binaries to
  SDKs that today need only their standard library. The ported surface is small,
  and the suite holds it to the Engine's answers.
- **A library server**: a Rust reader runs as a long-lived process that steps in
  any language call over JSON-RPC. It's chatty, adds a process lifecycle to
  every extension, and puts the model behind calls rather than in typed values.
- **Keep shipped Rust libraries beside their extensions**, maintained but not
  extended. It would double the work on every step for libraries nobody depends
  on yet, at 0.x.
- **Hooks inside the helpers**: rejected by #1185 and the decomposition design,
  and kept rejected. A helper never runs a team's code; a team's code is a local
  extension.
- **Off-the-shelf generators**: see
  [our generator or an off-the-shelf one](#our-generator-or-an-off-the-shelf-one).
- **GitHub Packages for NuGet and Maven**: it needs authentication to read.

## Decided

The owner's decisions:

1. **Integrations are extensions** (2026-12-17). Core has one seam, the
   versioned extension protocol: an extension takes the repository and its
   options and returns an extraction. Core versions the protocol and the
   extraction format; each extension has its own semantic version. Extensions
   for code ecosystems are written in their ecosystem's language and pinned by
   its package manager; language-neutral formats are bundled Rust extensions.
   Comparisons pin each side's extension version. It replaces the facts seam
   ([integrations as extensions](#integrations-as-extensions)).
2. **An extension is a library of steps** (2026-12-17). Small, typed, public
   steps; a default extractor short enough to copy; a team's own function that
   inserts, replaces or drops code between any two steps. No fixed hook points
   ([a library of steps](#an-extension-is-a-library-of-steps)).
3. **No facts layer in core.** A .NET extension still runs a helper that loads
   the application and passes JSON to its C# code, in the flat, tagged shape
   #1289 specified, but that JSON is the extension's own. No in-process hooks
   over live Roslyn or EF Core objects.
4. **Tiers.** Tier 1 is an options schema each extension declares and core
   validates; tier 2 is CEL rules over any extraction, in core; tier 3 is a
   local extension that composes a published extension's steps.
5. **Migration with no big bang.** Every built-in first runs through the
   protocol in process, with its own version; then they move out, one at a time.
   Before 1.0, a move may break. A new built-in may start bundled.
6. **Rust libraries that move** are removed in the release that ships their
   extension ([built-ins that move out](#built-ins-that-move-out)).
7. **The held decompositions** (`efcore-schema`,
   [#1185](https://github.com/githubnext/projections/pull/1185), and
   `dotnet-public-api`) stay held until phase 1, with no provisional merge.
8. **Names.** Every package, SDK or extension, is named under a GitHub-owned
   namespace, never a general one such as `@projections/*`
   ([extension names](#extension-names)). npm:
   `@githubnext/projections-<ecosystem>`. NuGet: reserve the
   `GitHubNext.Projections` prefix. Maven: `com.githubnext`, verified by DNS TXT
   on githubnext.com, so artifacts are `com.githubnext.projections:<artifact>`.
   PyPI and RubyGems: `githubnext-projections`. Hex: `githubnext_projections`.
9. **The .NET floor.** The SDK targets `net10.0`. The helper keeps whatever
   target it needs to load older applications.
10. **Registry ownership and approval: deferred.** Packages ship through release
    assets and Git tags until then, and npm waits too.
11. **Option B: held**, to avoid too many ways to do the same thing. It is out
    of phase 0 and revisited only on a demonstrated gap.
12. **SwiftPM and Composer: mirror repositories**,
    `githubnext/projections-swift` and `githubnext/projections-php`, synced by
    the Release workflow, built only when each SDK starts.
13. **Typed Rust.** Generate the typed `schema` module and adopt it
    incrementally: new or touched built-ins use it; no migration all at once.
14. **The order after .NET.** Java is next. After it, demand decides (issues,
    discussions, contributors, trials), defaulting to the tier order: Ruby and
    Elixir, then Python and PHP. Tiers 1 and 2 ship alongside the .NET phase.
15. **A .NET 10 runtime for the .NET extensions.** `dotnet-di`, `efcore-schema`
    and `dotnet-public-api` require a .NET 10 runtime from phase 1, since they
    are `net10.0` extensions; their READMEs and the changelog say so. The SDK
    doesn't also target `net8.0`: that would keep today's reach (the helper
    alone needs .NET SDK 8.0.100 or newer) at the cost of a second target to
    build and test.
16. **Trust: today's conservative model** (2026-12-18). Projections runs code,
    as a test runner does. Extensions run under `--trust`, a documented, minor
    regression from built-ins; trust by declared access is at most a later
    refinement ([trust](#trust)).
17. **Rules run natively, in core.** Tier 2 rules run on the rules interpreter
    natively: the same crate, standard library, checker and cost meter as
    `rules.wasm`, which a test holds to the same results, with no I/O functions
    by construction, in a worker process under an extractor's memory ceiling and
    timeout. A comparator runs in the WebAssembly sandbox because a pull
    request's base judges its head in the reviewer's process; a rule is the
    extracted commit's own configuration, applied while extracting that commit,
    so it is in the extractor's position.

## Open questions

The model is decided; these details aren't. They're ordered by
[the principles](#what-it-optimizes-for): correctness first, then ergonomics,
then the rest. Two come with proposed answers, marked as proposals for the owner
to accept or change; the first is pending the owner's discussion.

- **Local comparisons across installs** (correctness and ergonomics). In CI each
  side comes from its own commit's artifact. A local comparison of two revisions
  needs each revision's own installed extension, which a checkout of one
  revision doesn't have. Most of the machinery exists: `compare` already picks a
  source for each side (the extraction cache, a CI artifact with `--ci`, in
  place, Git objects or a [workspace](../../runner/environments.md)), and for
  extractors that read Node packages it already installs a commit's own packages
  in a workspace when its lockfile differs. What's missing is a rule for the
  extension itself, which is both code that runs and an installed package. Today
  that gap gives a wrong answer with the right label: a definition that runs an
  extension from `node_modules` by path, compared with `--definition head`, runs
  the working tree's extension on the base and labels the extraction `exact`.

  _Proposed, pending the owner's discussion; nothing here is decided:_
  1. **Pinned by default**, as CI is. Each side comes from the first of: the
     extraction cache; in place (the working tree, or a clean checkout's
     `HEAD`); its CI artifact, when artifacts are enabled; or a prepared
     workspace that runs that revision's own frozen install.
  2. **The extension resolves from the examined side's install**, never the
     definition's or the working tree's, and the package, its resolved version
     and its identity version go into `provenance.extractor` and the extraction
     cache's key, as a built-in's release does. When the two sides' versions
     differ, the comparison says so with the attribution that already names a
     difference in release.
  3. **The extension's version stays out of `definitionDigest`**, so an
     upgrade's two sides still pair, and the upgrade shows as an attributed diff
     rather than the head alone.
  4. **An explicit "held fixed" mode** runs the working tree's extension on both
     sides, with each revision's own project dependencies where the extension
     reads them. A notice says so, and the extraction is `approximate` when the
     base pinned another version. It's never a silent fallback.
  5. **Prepare steps come from the examined revision's environment file**, so
     two sides with different package managers or lockfiles each prepare their
     own way. The runner reads the definition revision's today.

  Decisions this leaves open, for the owner, one at a time:
  1. The local default: pinned, or held fixed.
  2. When a side can't be pinned (no `--trust`, a failed install, a missing
     package manager, no lockfile): fail, naming the side and the remedies, or
     fall back to held fixed with a label.
  3. Where a local extension's dependency on a published extension is pinned: in
     the project's lockfile, per side, which risks a composition running against
     another version's steps, or in the definition directory's own lockfile, so
     it travels with the definition.
  4. Whether an extension upgrade pairs, with its version in provenance (an
     attributed diff) or in the definition digest (the head alone); and whether
     a changed local extension keeps showing the head alone in CI, as changed
     custom extractor code does today.
  5. Whether local hosts (the viewer, VS Code and the Copilot canvas) read CI
     artifacts by default when `gh` is signed in, making a pinned base free in
     most views at the cost of network calls and an authentication dependency.

- **Trust where the machine isn't the code author's** (safety). Extensions run
  under today's `--trust` model ([trust](#trust)), and that's decided. What's
  open is the narrower case: CI for a pull request from a fork, and hosted views
  or other services that extract someone else's repository, where running that
  repository's extensions means running code its author chose on a machine they
  don't own. Whether those surfaces read only published artifacts, extract in an
  isolated runner, or refuse extensions is to be decided.

  _Proposed:_
  - **A fork's pull request in CI** runs extensions in the same job as its
    tests, which already runs the fork's code under the CI provider's
    restrictions for forks (on GitHub Actions, a read-only token and no
    secrets). Projections adds no exposure that job doesn't already have, so it
    needs nothing new. The consumer that compares artifacts and comments on the
    pull request, which runs with write access, never runs an extension: it only
    reads artifacts, as [the invariant](../../../CONTRIBUTING.md#invariants)
    already requires.
  - **Hosted views** read only artifacts the repository's own CI published, and
    never run an extension.
  - **A service that must extract someone else's repository** does it in a
    disposable, isolated runner with no credentials and no network beyond the
    package registries its install needs, treating extensions like any other
    code from that repository. Without such a runner, it doesn't extract.

- **References across extensions** (correctness). An item one extension returns
  may refer to another's: a Deployment running an image a Dockerfile builds, a
  route calling a service. That needs stable, namespaced item IDs that one
  extension can name without depending on the other.
- **Expressions inside an extension** (ergonomics). Whether an extension may
  declare an option that holds a CEL expression, evaluated with core's
  interpreter while it reads (a naming strategy, a macro whose routes depend on
  its arguments), or must leave those to tier 3.
- **The bundled set and its versions.** Which extensions ship with the CLI
  (language-neutral formats, surely; the dependency and lockfile readers,
  perhaps), how a bundled extension's version moves, and whether a team can pin
  another version of one.
- **The protocol's transport.** A process with JSON on stdin and stdout, as
  custom extractors use today, in process for bundled extensions, or both.
- **Renderers.** Probably not the same treatment: renderers are generic over the
  extraction formats core versions, so they don't need a package per ecosystem.
  To be confirmed.
