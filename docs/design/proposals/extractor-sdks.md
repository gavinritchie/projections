# Proposal: an extractor SDK for every ecosystem

Status: **proposed; every question is decided** (see [decided](#decided)), and
none remain open. Nothing here is implemented. This proposal designs the
infrastructure for publishing an extractor SDK per language, in order: where
each layer of an extractor lives (read, facts and build), the one contract the
SDKs share, what is generated from it and what is written by hand, one
conformance suite, packaging per ecosystem, the changes to the decomposition
rule and its gate, conventions in three tiers (declarative inputs, CEL hooks and
code) with every built-in classified by the tiers it needs, what this means for
built-ins that read configuration rather than a programming language, and the
order of work. A language-neutral post-processing alternative is described and
deferred.

## Decision summary

**The rule.** An extractor has three layers
([where each layer lives](#where-each-layer-lives)). **Read** gets the model out
of the source with whatever reads it most definitively: the ecosystem's own
toolchain when it exposes a documented, versioned model, and otherwise our own
parser, usually in Rust. **Facts**, typed and published, are always the seam
between read and build, so the two may be in different languages
([the facts seam](#the-facts-seam)). **Build** turns facts into items with the
default passes, and a team's passes compose with them in the same process, so
build is in the language the built-in's users extend it in: the ecosystem's
language for built-ins with a code audience (dependency injection, request
flows, routes, public APIs, data and schema tools), and Rust for formats,
lockfiles and configuration. No built-in builds in two languages. After phase 1
the .NET built-ins build in C#; there are no in-process hooks.

**Facts are a flat array of tagged objects.** Each fact has a `kind`, namespaced
by library (`efcore.entity`), and, when other facts refer to it, an `id`; facts
refer to each other by ID, never by nesting. What counts as a fact will keep
changing, so facts change kind by kind rather than as one versioned document:
within a kind only additively, a breaking change mints a new kind, readers skip
what they don't know, and new kinds can start experimental. A CI gate holds
stable kinds to that ([the shape of facts](#the-shape-of-facts),
[how facts change](#how-facts-change)).

**Most conventions need no code.** Conventions come in
[three tiers](#conventions-in-three-tiers): declarative `inputs.conventions`,
CEL hooks for computed cases (the interpreter comparators and rules already
use), and code as the deep fallback. There is one `inputs.conventions` shape,
with shared sections and per-format ones. Tiers 1 and 2 need no `--trust` and no
SDK in the team's language: the Projections engine evaluates them over a
built-in's facts and its built items, the same way for every built-in, whatever
its read and build languages. Of 46 built-ins, 37 need only tiers 1 and 2, two
need none, and seven need code regularly: the four dependency injection
built-ins, `go-request-flows`, `rails-routes` and `phoenix-routes`
([every built-in by tier](#every-built-in-by-tier)).

**SDK order.** Phase 0 puts the three SDKs we have (and the runner's Python
module) under one generated contract and one conformance suite. Phase 1 is the
.NET SDK (`net10.0`), with `dotnet-di`, `efcore-schema` and
`dotnet-public-api`'s libraries in C#; from then those three built-ins require a
.NET 10 runtime. Java (`spring-di`) is next. After that, demand decides (issues,
discussions, contributors, trials), defaulting to the tier order: Ruby and
Elixir (route DSLs, starting with the evaluator boundary
[their phase](#then-by-demand) designs), then Python and PHP. Prisma's and
GORM's builds move to TypeScript and Go, whose SDKs exist, after phase 1
([builds that move to SDKs we have](#builds-that-move-to-sdks-we-have)). Tier 1
and 2 conventions ship alongside the .NET phase, built-in by built-in.

**Generated from one source** (the published JSON Schemas, plus a new `sdk.ts`
contract for what isn't a schema), by our own generator in `tools/sdkgen/`:
protocol types, domain data types, constants and limits, the diagnostics
envelope's codes, token weights, shared messages, a schema and type per fact
kind, and the concept table. The Rust SDK gains a typed `schema` module, adopted
incrementally by new or touched built-ins. Each runtime and every ecosystem
library stays hand-written. quicktype, measured on our schemas, drops the
`if`/`then` refinements and fails for Python and Java
([why our own](#our-generator-or-an-off-the-shelf-one)).

**One conformance suite**: shared fixtures and expected outputs in
`packages/schemas/fixtures/sdk/`, one runner, a small driver per SDK, gaps
declared in one file, seeded from `sdk-go`'s `conformance_test.go` and
`drift_test.go` ([the suite](#one-conformance-suite)).

**Packaging**: every package at the CLI's version, in lockstep, named
`GitHubNext.Projections.*` (NuGet), `com.githubnext.projections:<artifact>`
(Maven), `githubnext-projections` (PyPI, RubyGems) and `githubnext_projections`
(Hex). Registry ownership and approval are deferred, so every SDK ships through
release assets and Git tags until then, npm included. Swift and PHP ship from
mirror repositories (`githubnext/projections-swift`, `-php`), synced by the
Release workflow, built only when each SDK starts. Our builds never consume our
own packages from a registry ([packaging](#packaging-and-distribution)).

**Rust builds that move.** A built-in whose build belongs in its ecosystem's
language keeps its Rust passes only until that language's library ships, and
they are removed in that same release with a migration note: `dotnet-services`
(`dotnet-di`) in the .NET release, `spring-beans` (`spring-di`) and `jpa`'s
passes in the Java one, `python-api`, `django-models` and `django`'s passes in
the Python one, and likewise for Prisma and GORM (TypeScript and Go), Ruby,
Elixir, PHP and Swift. A Rust reader stays, as that built-in's read layer. No
long-term support and no parallel maintenance: most first shipped in 0.7.0, so
nobody depends on them yet, we're at 0.x, and keeping both would double the
work. Until then they are marked provisional. `efcore-schema`'s Rust library
([#1185](https://github.com/githubnext/projections/pull/1185)) and
`dotnet-public-api`'s decomposition are held until phase 1, with no provisional
merge. Configuration-format and lockfile libraries keep both layers in Rust,
which is their home under this proposal
([libraries already shipped](#libraries-already-shipped-in-rust)).

**Option B**, a transform over a built-in's finished extraction in any language,
is **held**, to avoid too many ways to do the same thing. It is revisited only
on a demonstrated gap ([option B](#option-b-post-processing-in-any-language)).

**Decided**: every question, recorded in [decided](#decided), including the
latest: where each layer of an extractor lives, and that tiers 1 and 2 belong to
the engine. No questions remain open.

## Where each layer lives

Decided by the owner on 2026-12-17. An extractor has three layers:

1. **Read**: get the model out of the source. Its language follows whatever
   reads the source most definitively: the ecosystem's own toolchain if it
   exposes a documented, versioned model (a C# helper that loads the
   application, the TypeScript compiler, Prisma 8's `contract.json`); otherwise
   our own parser, usually in Rust.
2. **Facts**: the typed, published, language-neutral contract between read and
   build: JSON, with a schema per kind
   ([the shape of facts](#the-shape-of-facts)). Facts are always the seam, so
   read and build may be in different languages.
3. **Build the extraction**: the default passes turn facts into entities and
   relationships, and a team's passes compose with them. Composition happens in
   one process (`before`, `after`, `replace` and `without`, plus the
   preservation check), so the default passes and a team's passes must share a
   language. That language is the one the built-in's users write extensions in.

**Tiers 1 and 2 belong to the engine.** Static `inputs.conventions` and CEL
hooks ([conventions in three tiers](#conventions-in-three-tiers)) aren't part of
any layer, and no SDK exports them as passes. The Projections engine evaluates
them over a built-in's facts and its built items, the same way for every
built-in, independent of the read and build languages. Their order around the
passes is fixed:

- **Conventions over facts** apply where the facts cross the seam, before the
  first pass, so every default pass and every team pass sees their result: a
  `Rollout` declared a workload is a workload to every pass. `workloads` and
  `naming` are of this kind.
- **Conventions over items** apply after the last pass, to the built items: they
  see the items a team's pass added, and no pass sees their result. `fields`,
  `groups`, `references`, `exclude` and `mark` are of this kind; a hook here
  sees one item and the facts.

The route DSLs' `macros` are the exception for now: a macro expands inside the
Rails, Phoenix and Laravel evaluators, which are those built-ins' read layer, so
the evaluator applies it, on the same interpreter, until
[their phase](#then-by-demand) designs the boundary.

**Where build lives depends on the audience.**

- Built-ins whose users regularly need tier 3, or that have a code audience in
  an ecosystem language, build in that language: dependency injection, request
  flows, routes and public APIs, and data and schema tools such as Prisma,
  Drizzle, EF Core and Django. That's TypeScript, C#, Python and Go, and Java,
  Ruby, Elixir, PHP and Swift as their SDKs arrive. Until a language's SDK
  ships, its built-ins build in Rust; the build then moves whole, in one
  release, and the Rust passes are removed in it
  ([libraries already shipped](#libraries-already-shipped-in-rust)).
- Formats, lockfiles and configuration build in Rust: the dependency built-ins,
  Kubernetes, Terraform, Tetragon, GitHub Actions, OpenAPI, ARM, GraphQL, SQL,
  Aspire's app model and the repository built-ins.
- No built-in builds in two languages: there is no parallel maintenance.

[The problem](#the-problem)'s table lists every built-in's read language and
build language, today and under this rule.

**The trade-off.** Building in the ecosystem's language requires that runtime on
every run, even for a team that never writes a pass: Node for Prisma, .NET 10
for `dotnet-di`. That's acceptable because Projections runs last in CI, after
the project's toolchain is installed, and we never download runtimes. Building
in Rust keeps a single binary, but forces a team's passes into Rust.

**Worked examples.**

- **Prisma 5 to 7** reads with our Rust parser, because Prisma offers no
  documented, stable model (its DMMF is explicitly unstable), emits `prisma.*`
  facts and builds in TypeScript. **Prisma 8** reads its documented, versioned
  `contract.json`, in TypeScript.
- **Drizzle** (not a built-in yet) reads drizzle-kit's migration snapshots,
  emits `drizzle.*` facts and builds in TypeScript. Reading the snapshots in
  Rust is fine if their format is versioned, which is still to be confirmed.
- **.NET** already follows the pattern: the C# helper gathers facts, and C#
  builds ([phase 1](#phase-1-the-net-sdk-and-its-libraries)).

**Words.** This document calls layer 3 building the extraction, and says a pass
adds items; renderers draw. Today's APIs say `draw` (`Draw` in C#) for adding
items to the extraction, as the TypeScript public API library's `api.draw` and
[the C# sketch](#a-c-extension)'s `Graph.Draw` do. This document doesn't rename
them; a rename is a possible follow-up before 1.0.

## The problem

A team that extends a built-in writes a custom extractor that composes the
built-in's public library with passes of its own
([decomposable built-ins](../decomposable-built-ins.md)). Today that library is
almost always a Rust crate. Only two ecosystems have another choice: TypeScript
(`@githubnext/projections-sdk`, for `typescript-public-api`, `effect-di` and
`nestjs-di`) and Go (`sdk-go`, for `go-request-flows` and `go-public-api`).

| Built-in                                                                   | Library                                                 | Read                                                                                    | Build today | Build under this proposal |
| -------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------- | ------------------------- |
| `dotnet-di`                                                                | `dotnet-services`                                       | a C# helper that loads the application                                                  | Rust        | C#                        |
| `efcore-schema` (#1185, open)                                              | `efcore`                                                | the same C# helper                                                                      | Rust, held  | C#                        |
| `dotnet-public-api` (pending)                                              | none: the C# helper builds it all                       | the C# helper, with the SDK's Roslyn                                                    | C#, private | C#                        |
| `spring-di`                                                                | `spring-beans`                                          | a Java helper that starts the context                                                   | Rust        | Java                      |
| `jpa-schema`                                                               | `jpa`                                                   | Rust reads Java and Kotlin source                                                       | Rust        | Java                      |
| `python-public-api`                                                        | `python-api`                                            | a Python helper that reads `ast`                                                        | Rust        | Python                    |
| `django-schema`                                                            | `django-models`                                         | a Python helper that imports the models                                                 | Rust        | Python                    |
| `django-migrations`                                                        | `django`                                                | Rust reads migrations                                                                   | Rust        | Python                    |
| `rails-routes`, `rails-schema`                                             | `rails-routing`, `active-record`                        | Rust reads Ruby                                                                         | Rust        | Ruby                      |
| `phoenix-routes`, `ecto-schema`                                            | `phoenix-routing`, `ecto`                               | Rust reads Elixir                                                                       | Rust        | Elixir                    |
| `laravel-routes`, `laravel-schema`, `php-public-api`                       | `laravel-routing`, `laravel-database`, `php-api`        | Rust reads PHP                                                                          | Rust        | PHP                       |
| `swift-public-api`                                                         | `swift-api`                                             | Rust reads Swift symbol graphs                                                          | Rust        | Swift                     |
| `prisma-schema`                                                            | `prisma`                                                | Rust reads the schema; under this proposal, TypeScript reads Prisma 8's `contract.json` | Rust        | TypeScript                |
| `go-orm-schema`                                                            | `go-orm`                                                | Rust reads Go source                                                                    | Rust        | Go                        |
| `typescript-public-api`, `effect-di`, `nestjs-di`                          | exports of `@githubnext/projections-sdk`                | the TypeScript compiler                                                                 | TypeScript  | TypeScript                |
| `go-request-flows`, `go-public-api`                                        | `requestflows`, `publicapi`                             | Go's own packages, through `go-support`                                                 | Go          | Go                        |
| `rust-public-api`                                                          | `rust-api`                                              | Rust reads rustdoc JSON                                                                 | Rust        | Rust                      |
| `aspire-app-model`                                                         | `aspire`                                                | Rust reads the AppHost's C# source                                                      | Rust        | Rust                      |
| `github-actions-jobs`, `terraform-*` and the other configuration built-ins | see [configuration](#built-ins-that-read-configuration) | Rust reads configuration                                                                | Rust        | Rust                      |
| the `*-dependencies` built-ins                                             | one per ecosystem (`bundler`, `nuget`, …)               | Rust reads manifests and lockfiles                                                      | Rust        | Rust                      |
| `code-statistics`, `repository-map` and the other repository built-ins     | `code-counts`, `repository-layout`, …                   | Rust reads the repository                                                               | Rust        | Rust                      |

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
Roslyn. Rust builds the project, starts the helper, parses its failures and
turns the facts into items.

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
| Missing or duplicate names | missing fails when it runs; duplicates allowed, first match                                                             | missing fails when it runs; first match                                                                | both rejected when composed                                                     | —                                |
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
6. **Fact kinds**: per kind, its schema as a record; per library, a tagged union
   over the kinds it reads, with an `Unknown` variant that keeps the raw object;
   and the facts envelope as a protocol message (see
   [the shape of facts](#the-shape-of-facts)).
7. **The concept table** in the extractor contract, from the contract source's
   names per language, so the document, the test and the SDKs can't disagree.

Hand-written, idiomatic, in each SDK:

- the runtime: the entry point, reading stdin with its bound, exit codes;
- file listing (the listing file, Git, a walk), safe paths, reading Git objects;
- normalization and its checks, canonical JSON, UTF-16 ordering;
- the token estimator's algorithm (the weights are generated);
- subprocesses, environment grants and trust checks;
- the pass primitives and the conformance harness;
- every ecosystem library: its facts lookups, passes, default composition and
  `main`.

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
| `facts`        | new, from [how facts change](#how-facts-change)                         | a facts document; the union it reads into, and the document it writes back                                |
| `redaction`    | #1179's `redaction.json`, once it lands                                 | as #1179 defines                                                                                          |

**Facts cases** hold every SDK to the open-world rules: an unknown kind is
skipped by passes and kept as `Unknown`; an unknown field on a known kind is
preserved, so a document read and written back is unchanged; an experimental
kind reads like a stable one and is marked experimental in its type.

**Gaps are declared in one place.** `packages/schemas/fixtures/sdk/gaps.json`
lists, per SDK, each case it doesn't run and why, as Go's `notApplicable` does
now ("Extraction.Entities is a slice"). A gap for a case that no longer exists
fails. A gap is visible next to the concept table's `—` cells and can only be
removed.

**Tiers.** The families group into tiers an SDK passes whole: **core**
(`protocol`, `round-trip`, `contract`, `failures`, `files`, `canonical`),
**paths and processes**, **generated values**, **tokens**, **decomposition**
(`composition`, `preservation`, `facts`) and **redaction** (`redaction`).
Redaction is required, not optional: once #1179's `Redaction` utility ships in
an SDK, as its migration orders them (Rust, then TypeScript, Go and Python),
that SDK declares the tier and must pass it, and every new SDK passes it from
its first release; until then the tier is a declared gap. An SDK declares the
tiers it implements in `.sdks/<language>.yaml`, and the runner runs those tiers'
families whole, with core always required; a tier it doesn't declare is a gap in
the concept table, not a list of failing cases. An SDK ships when it passes
core. A built-in's library may live in an SDK only once that SDK passes
decomposition, and paths and processes if the library runs tools.

**Messages are shared.** The Rust SDK's protocol errors move to the shared
messages too, so it runs the `protocol` family whole. An SDK's own errors beyond
the contract are its own.

## Packaging and distribution

### Versions

Every SDK package has the CLI's release version, in lockstep, as the TypeScript
SDK, the Go module and the crates do now. `tools version` writes it into every
manifest (`Directory.Build.props`, `pyproject.toml`, the gemspec, `mix.exs`,
`composer.json`, `pom.xml`), and the versions gate checks that they agree.
Ecosystems spell prereleases differently, so the gate compares normalized
versions:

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
not this week. Until then every SDK ships through release assets and Git tags,
npm included, and each `publish-<registry>.yml` stays inert. NuGet and Maven
have no workable dependency-by-URL path, so their interim channel is a release
asset that a team adds as a local source: clumsier for CI caches and teams, and
the reason they move to their registries first once approval comes.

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

### The facts seam

[#1185](https://github.com/githubnext/projections/pull/1185) explains why
`efcore-schema`'s conventions are Rust passes rather than hooks in the C#
helper: hooks would be the plugins the decomposition design rejects, and they'd
have to compile against the application's EF Core, which the prebuilt,
reflection-only helper exists to avoid. The answer isn't to move the passes into
the helper's process. It's to keep the process boundary and move the passes to
the other side of it in C#:

```text
 1. read     the gatherer: the C#, Java or Python helper, the TypeScript compiler,
             or our own parser (usually Rust)
                 │
                 ▼  2. facts: a flat JSON array of tagged objects, a schema per kind
             the engine applies conventions over facts (tiers 1 and 2)
                 │
                 ▼
 3. build    the library, in the built-in's build language: facts reader, passes,
             Defaults(), Main; a team's passes compose here (tier 3)
                 │
                 ▼  items
             the engine applies conventions over items (tiers 1 and 2)
                 │
                 ▼
             the extraction
```

- The **gatherer**, the read layer, collects structural facts and adds no items.
  For .NET it stays the prebuilt helper: first-party code only, loading the
  application in its own process.
- The **facts** are one flat array of objects, each tagged with its kind (see
  [the shape of facts](#the-shape-of-facts)), and they change kind by kind (see
  [how facts change](#how-facts-change)). A missing fact is a fact to add, never
  a hook.
- The **library**, the build layer, reads the facts and runs passes over them.
  It never loads the application, so an extension compiles against the SDK and
  the library alone, never against the application's EF Core or Roslyn.

Which language each layer is in is
[where each layer lives](#where-each-layer-lives)'s rule. The facts document is
the seam in every built-in, whatever its languages: the runner runs the read,
under the built-in's trust and scope, the engine applies conventions over facts,
and the runner passes the facts to the build in its request. The build never
starts the reader itself, so the engine always stands between them, which
conventions over facts need to reach every pass, and a team's hooks and passes
read the same kinds. That holds when read and build share a language and when
they don't (Prisma 5 to 7 reading in Rust and building in TypeScript, say). A
team's extension asks for a built-in's facts the same way, as **upstream
facts**: its definition names the built-in under `extractor.upstream` as it does
today, asks for its facts rather than its extraction, naming the kinds it needs,
and the runner runs the built-in's read and the engine's conventions over facts,
and passes those facts in. A custom extractor in another SDK can do the same.
Every kind has a schema, but a kind becomes stable only on demand, when
something outside its built-in relies on it (a team's hooks or passes, or
another SDK's custom extractor), since each stable kind is a contract to keep.
This extends [upstream extractions](../extractor-composition.md) and keeps
[the invariant](../../../CONTRIBUTING.md#invariants): the facts are of the
commit being projected. Porting a large Rust parser into every language is
rejected; see [alternatives](#alternatives-considered).

### The shape of facts

What counts as a fact is open-ended, and it will change far more than the other
contracts: each helper keeps learning things about its ecosystem that a library
or a team wants to read. So facts aren't a document per library with a fixed
structure. They are one flat array of objects, in an envelope that names the
gatherer:

```json
{
  "factsVersion": 0,
  "gatherer": {"name": "dotnet-helper", "version": "0.8.0"},
  "facts": [
    {"kind": "efcore.entity", "id": "entity:Billing.Customer", "clrType": "Billing.Customer", "table": "customers"},
    {"kind": "efcore.entity", "id": "entity:Billing.Invoice", "clrType": "Billing.Invoice", "table": "invoices"},
    {"kind": "efcore.property", "id": "property:Billing.Invoice.Total", "entity": "entity:Billing.Invoice", "name": "Total", "columnType": "numeric(18,2)"},
    {"kind": "efcore.relationship", "id": "relationship:Invoice.Customer", "from": "entity:Billing.Invoice", "to": "entity:Billing.Customer", "foreignKey": ["CustomerId"]},
    {"kind": "source.location", "of": "entity:Billing.Invoice", "path": "src/Billing/Invoice.cs", "line": 12}
  ]
}
```

- Every fact has a **`kind`**, its discriminator, and, when another fact can
  refer to it, an **`id`**, unique in the document. Its other fields are the
  kind's own.
- Facts **refer to each other by ID, never by nesting**, as an extraction's
  relationships refer to its entities. A property names its entity, and a
  location names what it locates, so a new kind can say more about an existing
  fact without changing that fact's kind.
- The gatherer writes facts in a stable order (by kind, then ID, then each
  fact's canonical JSON text, which orders facts without an ID), so the same
  commit gives the same bytes.

Each SDK's generated types are a **tagged union** over the kinds a library
reads, discriminated on `kind`, with an **`Unknown` variant** that keeps the raw
object: a `Fact` record hierarchy with
`UnknownFact(string Kind, JsonElement Raw)` in C#, an enum with `Unknown(Value)`
in Rust, a union on `kind` in TypeScript. A pass matches the kinds it reads and
looks facts up by kind or by ID (`collection.Facts.OfKind<EfCoreEntity>()`,
`collection.Facts.ById(id)`), the same way in every library.

### How facts change

Facts change kind by kind, so a new or changed fact never breaks the readers of
any other:

1. **Kinds are namespaced by library**: `efcore.`, `di.`, `routes.`. A few
   shared kinds mean the same in every library, such as `source.location`.
2. **Within a kind, only additive changes**: a new optional field. Renaming,
   retyping or removing a field, or adding a required one, is a breaking change.
3. **A breaking change mints a new kind**: `efcore.entity.v2`, or a new name
   when the meaning changed. The gatherer may emit both kinds through a
   deprecation window, and drops the old one in a release whose changelog says
   so.
4. **Readers are open-world.** A library ignores kinds and fields it doesn't
   know, and passing facts through loses nothing: an unknown kind stays
   `Unknown` with its raw object, and a known kind keeps its unknown fields
   (`[JsonExtensionData]` in C#, a flattened map in Rust). So a newer gatherer
   works with an older library, and an older extension with a newer built-in.
5. **A kind can be experimental.** A kind whose schema says
   `"stability": "experimental"` makes no promise: it may change or disappear in
   any release, so a new fact can be iterated freely and stabilized later, when
   rules 2 and 3 start to apply. Its generated type says so (`[Experimental]` in
   C#, a documentation comment elsewhere), so an extension that reads it knows.
6. **A compatibility gate holds stable kinds to this.** Each stable kind's
   schema is published with a snapshot per release, as
   [the other schemas](../../contracts.md#versioning-and-publishing) are. A CI
   check beside the versions gate compares each one with the last release's
   snapshot and fails on anything that isn't additive: a field removed, renamed
   or retyped, a new required field, a tightened constraint, or a stable kind
   dropped without a deprecation.
7. **Only the envelope has a document version.** `factsVersion` covers the array
   and the gatherer's name and version, and should almost never change. Adding,
   changing or retiring a kind never changes it.

### A C# extension

An invented example. Larkspur's services are registered in modules, each class
marked `[LarkspurModule("billing")]`; a review should show which module a
changed registration belongs to. This is a sketch of the API phase 1 proposes:

```csharp
using GitHubNext.Projections.Extractors.DotnetServices;

return DotnetServices.Main(
    DotnetServices.Defaults().After(DotnetServices.PassDependencies, LarkspurModules()));

static Pass LarkspurModules() => new("larkspur-modules", collection =>
{
    foreach (var registration in collection.Registered)
    {
        var type = collection.Facts.Type(registration.Implementation);
        if (type?.Attribute("Larkspur.Composition.LarkspurModuleAttribute") is not { } module) continue;
        var name = module.Argument(0);
        var id = collection.Graph.Draw(new Node($"module:{name}", "module", name));
        collection.Graph.Connect("contains", id, registration.Id);
    }
});
```

A prepare step in the repository's environment file builds it
(`{"id": "larkspur-projections", "run": ["dotnet", "build", "-c", "Release", "tools/Larkspur.Projections"], "key": ["tools/Larkspur.Projections/**"]}`),
since extractors run without the network and the protocol's stdout must hold
only the extraction: `dotnet run` would build first, and MSBuild's output could
reach stdout before the SDK's entry point controls it. The definition then runs
the built assembly directly, with the repository's own .NET, and asks for
`dotnet-di`'s facts as upstream facts:

```json
{
  "id": "services",
  "extractor": {
    "command": ["dotnet", "tools/Larkspur.Projections/bin/Release/net10.0/Larkspur.Projections.dll"],
    "sources": ["tools/Larkspur.Projections"],
    "upstream": {
      "services": {
        "extractor": "dotnet-di",
        "inputs": {"project": "src/Billing.Api/Billing.Api.csproj"},
        "facts": ["di.registration", "di.type"]
      }
    }
  },
  "renderer": "dependency-injection",
  "execution": {
    "environment": ["HOME", "DOTNET_ROOT", "NUGET_PACKAGES"],
    "prepare": ["larkspur-projections"]
  }
}
```

`DotnetServices.Main` reads the facts from the request, runs the passes and
writes the extraction with the SDK's entry point. It never builds the project or
starts the helper: the runner runs `dotnet-di`'s read layer first, as it does
for the built-in itself. That layer is `dotnet-support`, in Rust as today: it
builds the project, runs the prebuilt helper in its own process and reports
their failures. The engine then applies conventions over facts, so the team's
pass sees them.

### Changes to the design doc

[Decomposable built-ins](../decomposable-built-ins.md) changes in five places:

- **The library** may be a package of any SDK registered in `.sdks/` that passes
  the decomposition tier, not only a Go package, a Rust crate or an SDK export.
- **The built-in's entry** may be a thin Rust crate (descriptor, relevance
  hints, starting the read and the build) plus a program in the build language,
  as Go built-ins already are (`go-support` and `sdk-go/cmd/<id>`). The runtime
  crate is declared under `runtime`, as now.
- **Where each layer lives**: [the layer rule](#where-each-layer-lives).
- **Replaced builds**: when a built-in's build moves to its ecosystem's SDK, the
  Rust passes it replaces are removed in the same release (see below).
- **Shared conventions**: `inputs.conventions` and CEL hooks are the engine's,
  not sugar over a library's pass. A built-in's own inputs, such as
  `go-request-flows`' `flagChecks`, stay sugar over its passes.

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

### Libraries already shipped in Rust

Under [the layer rule](#where-each-layer-lives), every built-in with a code
audience builds in its ecosystem's language, and most of them build in Rust
today. Two kinds of Rust library move:

- **Whole libraries**, whose facts already come from a helper: `dotnet-services`
  (`dotnet-di`'s library, facts from the C# helper), `spring-beans`
  (`spring-di`'s, facts from the Java helper), `python-api`
  (`python-public-api`'s, facts from the Python helper) and `django-models`
  (`django-schema`'s, facts from the Python helper that imports the models).
  `efcore` ([#1185](https://github.com/githubnext/projections/pull/1185)) would
  join them if it shipped first.
- **Passes over a Rust reader**: `jpa` (Java), `prisma` (TypeScript), `go-orm`
  (Go), `django` (Python), `rails-routing` and `active-record` (Ruby),
  `phoenix-routing` and `ecto` (Elixir), `laravel-routing`, `laravel-database`
  and `php-api` (PHP) and `swift-api` (Swift). Each keeps its parser, which
  becomes the built-in's read layer and writes its facts; its passes, default
  composition and `main` move to the build language.

**Each Rust build stays only until its native replacement ships, and is removed
in that same release.** There is no long-term support and no parallel
maintenance:

- Most first ship stable in 0.7.0, so there are no real dependents yet.
- Projections is at 0.x, where a release may change an extension's API.
- Keeping both would double the maintenance of every fact and pass, and split
  where teams look for the library.

Until then:

- Each is **provisional**: its README and crate documentation say its passes may
  move to its ecosystem's SDK, so a team that builds on it knows its pass will
  be ported.
- `efcore-schema`'s Rust library (#1185) and `dotnet-public-api`'s decomposition
  are **held**, so neither ships a Rust library that phase 1 would remove.
- New built-ins for .NET, Java, Ruby and Elixir that need code conventions start
  with an issue, as
  [#1217](https://github.com/githubnext/projections/pull/1217)'s interim
  guidance says.

The release that removes one says so as a behavior change, with a migration
note: the native package that replaces it, its pass and composition names beside
the Rust ones, and its README's Extending example ported, giving the same
extraction. The built-in's own extraction doesn't change.

**Configuration-format and lockfile libraries keep both layers in Rust**:
`kubernetes`, `terraform-*`, `github-actions`, `openapi`, `arm`, `tetragon`,
`graphql`, `sql-ddl`, `aspire`, the `*-dependencies` libraries and the
repository built-ins' libraries. That is their home under this proposal, not a
stopgap, and a team's passes over them are Rust.

After phase 1, `dotnet-di`'s registry entry names only the C# library:

```yaml
decomposed:
  extractors/dotnet-di:
    library: [packages/extractors/sdk-dotnet/Projections.Extractors.DotnetServices]
    entry:
      - packages/extractors/dotnet-di/src/lib.rs
      - packages/extractors/sdk-dotnet/cmd/DotnetDi/Program.cs
    runtime: [packages/extractors/dotnet-support]
    composition: DotnetServices.Defaults
    conformance: packages/extractors/sdk-dotnet/test/DotnetServices.Tests/ExtendTests.cs
pending: []
```

## Conventions in three tiers

Most conventions a team adds to a built-in don't need code: a custom kind that
behaves like a known one, a field path that holds a reference, an annotation
that names an owner, a macro that is an alias for a scope. Writing each of them
as a pass in a library makes every team that has one write code, in that
library's language, and run it with `--trust`. So conventions come in three
tiers, and a team uses the lowest one that can say what it means:

1. **Declarative conventions**, in the definition's `inputs.conventions`: no
   code and no `--trust`. A built-in's conventions have a published JSON Schema,
   so an editor completes and checks them, and a definition with an unknown
   convention fails to load, naming it. Several built-ins already have inputs of
   this kind (see [every built-in by tier](#every-built-in-by-tier)).
2. **CEL hooks**, for what a table can't express: a computed name, a condition,
   a value from an argument or from two fields. CEL is already Projections'
   expression language for [comparators](../../contracts/comparisons.md) and
   [structural rules](../../contracts/structural-rules.md), run by the rules
   interpreter, type-checked when the file loads and bounded by a deterministic
   cost budget. Cluster operators already know it from Kubernetes'
   ValidatingAdmissionPolicy and CRD validation rules, where it reads the
   manifest as `object`, as it would here. A hook sees one fact or one item, and
   the facts, which it queries by kind and ID the same way in every built-in
   (`facts.ofKind('efcore.property')`, `facts.byId(id)`; an unknown field is
   absent to `has()`, never an error). The engine runs it natively, on the same
   interpreter and cost meter as comparators rather than in their WebAssembly
   sandbox, and it needs no `--trust`: there are no I/O functions by
   construction, so it can't read files, run tools or reach the network. A test
   holds the native interpreter to `rules.wasm`'s results.
   [#1256](https://github.com/githubnext/projections/pull/1256) landed that
   native evaluator in the Rust SDK's `hooks` feature, linked into an extractor.
   Under [the layer rule](#where-each-layer-lives) the engine calls it instead,
   in a worker process of its own under the same memory ceiling and timeout as
   an extractor's process. The cost meter can't charge every allocation before
   it happens, so those limits stay the boundary: a hook that exhausts them
   fails its extraction, never the engine.
3. **A code library**, the deep fallback: a convention that joins across items,
   reads another file in the repository, follows calls, or needs state. It is a
   custom extractor, needs `--trust`, and is written in the built-in's build
   language ([where each layer lives](#where-each-layer-lives)): the ecosystem's
   SDK for a built-in with a code audience, and Rust for a format, a lockfile or
   configuration (see [below](#built-ins-that-read-configuration)).

Tiers 1 and 2 are implemented once, in the engine, for every built-in: no SDK
exports them as passes, so they need no SDK in the team's language and work the
same whatever a built-in's read and build languages are. The engine applies
conventions over facts before the first pass and conventions over items after
the last ([the order](#where-each-layer-lives)). A team that outgrows one
convention writes that one as a pass and keeps the rest, which the engine
applies around its extension as it does around the built-in. Configuration is
still never the only way in: whatever a convention does, a pass can do. The
engine's tests hold each convention section to its documented meaning, on the
fixtures of every built-in that reads it. Conventions and hooks are part of the
definition, so its digest covers them. The engine evaluates them, so the
Projections build that the cache key already names covers the interpreter.

There is one `inputs.conventions` shape across built-ins: shared sections
(`fields`, `groups`, `references`, `exclude`, `mark`) mean the same everywhere,
and per-format sections (`workloads`, `naming`, `macros`) belong to the
built-ins whose model has them. A convention vocabulary is shared where
built-ins share a model. Tetragon's `WorkloadKind` and Kubernetes' workloads are
the same convention (a kind and where its pod template is), so both built-ins
read the same `workloads` schema; the database schema built-ins share `naming`,
and the public API built-ins share `exclude` and `mark`.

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
`aspire-app-model`. Under [the layer rule](#where-each-layer-lives) they read
and build in Rust: their users write configuration rather than code in an
ecosystem language, and their conventions are tiers 1 and 2, so a team's rare
tier 3 pass is Rust, composed with the same library the built-in is. Aspire's
AppHosts are C#, but its model is configuration in kind, so it builds in Rust
too; it would move whole to C# only if its users came to need tier 3 regularly.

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
resource's owner, and `app.kubernetes.io/part-of` groups resources:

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

**Tier 2.** A `Rollout` can also run another workload's pods through
`spec.workloadRef` instead of a template of its own. Which object it refers to
depends on the manifest, so the reference is a CEL expression that returns the
target's ID, or null for none:

```json
{
  "references": [
    {
      "kind": "Rollout",
      "to": "has(object.spec.workloadRef) ? objectId('apps', object.spec.workloadRef.kind, namespace, object.spec.workloadRef.name) : null"
    }
  ]
}
```

**Tier 3.** Larkspur's service catalog, `catalog/services.yaml`, maps each
service to its on-call rotation. A review should show the rotation that owns a
changed Deployment. That joins manifests with a file that isn't a manifest, so
it's a Rust pass composed with the Kubernetes library. A sketch on the library's
current API, with `Catalog` and its `parse` the team's own:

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
reads its own revision's catalog. Once the Kubernetes built-in reads at the
seam, `collect` takes the manifests' facts from the request instead of reading
them.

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
added and aren't in the output. Tiers 1 and 2 do that without code, so option B
matters less for configuration than for languages, which is part of why it is
held.

## Every built-in by tier

Which tiers each built-in's conventions need, read from its inputs, its
library's passes and its README's `## Extending` example, or, for a built-in
still `pending` or in an open pull request, from its model. "Existing" names the
inputs that are tier 1 conventions today: inputs that change what is built, not
only which files or packages are read. "Tier 3" names what only code can say,
and in which language.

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

| Built-in                             | Tiers          | Existing            | Tier 3 (Rust)                                     |
| ------------------------------------ | -------------- | ------------------- | ------------------------------------------------- |
| `kubernetes-resources` (#1157, open) | 1, 2; rarely 3 | none                | joins across objects or with other files          |
| `tetragon-policies`                  | 1, 2           | none                | rarely                                            |
| `azure-what-if`                      | 1, 2           | none                | rarely                                            |
| `terraform-infrastructure`           | 1, 2           | none                | rarely                                            |
| `terraform-modules`                  | 1, 2           | none                | rarely                                            |
| `openapi-spec`                       | 1, 2           | `extensions`        | rarely                                            |
| `github-actions-jobs`                | 1, 2           | none                | rarely                                            |
| `github-agentic-workflows`           | 1              | `groups`, `classes` | none seen                                         |
| `aspire-app-model`                   | 1; rarely 3    | none                | an integration whose resources depend on its code |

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
  SDK, since the engine applies them to every built-in. They can ship alongside
  phase 1, built-in by built-in.
- Tier 3's languages, excluding Go and TypeScript, whose SDKs exist: **C#**
  (`dotnet-di`), **Java** (`spring-di`), **Ruby** (`rails-routes`), **Elixir**
  (`phoenix-routes`), then **PHP** (`laravel-routes`) and, rarely, **Python**
  (`django-migrations`). So the order after .NET is Java, then Ruby and Elixir,
  then PHP and Python. Python moves later than the first ordering had it.
- When an ecosystem's SDK arrives, its other code-audience built-ins (schemas
  and public APIs) move their builds to it in the same release, even where their
  conventions are only tiers 1 and 2
  ([where each layer lives](#where-each-layer-lives)). Configuration's rare tier
  3 is Rust, so it needs no SDK.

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
- Shared pass primitives: `projections_extractor_sdk::passes` (a generic
  `Passes<State>`) adopted by the 17 Rust libraries, and a Go `extractor/passes`
  package adopted by `requestflows` and `publicapi`. Both reject duplicate
  names, the tightening the pass contract proposes; a missing name keeps failing
  when it runs, as their users' code expects. A shared preservation harness in
  the Rust SDK's `testing` feature and in Go.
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

### Phase 1: the .NET SDK and its libraries

Deliverables:

- `packages/extractors/sdk-dotnet/`: `GitHubNext.Projections.Extractor` (core,
  paths and processes, generated values, tokens, decomposition) and
  `GitHubNext.Projections.Extractor.Testing`, targeting `net10.0`, with the BCL
  alone (the helper keeps whatever target it needs to load older applications);
  its C# emitter in `tools/sdkgen`; its conformance driver.
- `tools` support: a .NET unit in the package map, `tools test`,
  `tools check --only dotnet` (`dotnet format --verify-no-changes`, warnings as
  errors), a CI job with the pinned SDK restoring through the proxy.
- The facts envelope (`factsVersion` 0), the tagged-union emitter in
  `tools/sdkgen`, and a schema per kind for `dotnet-services`, `efcore` and the
  public API (`di.`, `efcore.` and `api.` kinds, plus the shared
  `source.location`), generated into the helper's writer and the C# libraries.
  Kinds the libraries' `Defaults` or their `## Extending` examples read are
  stable when phase 1 ships; others may start experimental. The facts
  compatibility gate runs in CI from the first stable kind.
- The C# libraries: `GitHubNext.Projections.Extractors.DotnetServices`,
  `.EfCore` and `.PublicApi`, each with typed facts, named passes, `Defaults`,
  `Main` (reading the facts from the request, running the passes and writing the
  extraction or a failure report), an `## Extending` README section and an xUnit
  conformance test.
- The read layer stays `dotnet-support`, in Rust: it builds the project, runs
  the prebuilt helper in its own process and reports their failures. The runner
  runs it, the engine applies conventions over facts, and the runner passes the
  facts to the C# build, for the built-ins and for extensions that ask for their
  facts as upstream facts.
- The built-ins switch: each entry is its Rust crate (descriptor and read layer)
  plus a C# `Program.cs` composing `Defaults` (the build), shipped prebuilt with
  the CLI beside the helper. `dotnet-public-api` leaves `pending`.
- The three built-ins require a .NET 10 runtime from this release, where the
  helper alone needed .NET SDK 8.0.100 or newer. Their READMEs and the changelog
  say so, and on a machine without it they fail with a report that names the
  requirement.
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
  fixture of the three built-ins, before and after.
- The ported Extending example gives the extraction the Rust one gave.
- The size the CLI ships grows only by the prebuilt entries, measured and
  reported against the helper's 110 KB.
- An example extension in `examples/extractors/` builds from the release's
  `.nupkg` with no network.

### Conventions, beside the .NET phase

Tiers 1 and 2 need no SDK, and
[37 of 46 built-ins](#what-it-says-about-the-order) need nothing more, so they
ship alongside the .NET phase, in the engine, a built-in at a time:

- the engine applying conventions over facts where they cross the seam and
  conventions over items after the last pass, with an `extractor` CEL
  environment per built-in (`object`, `namespace` and helpers such as `objectId`
  for Kubernetes). A built-in gains conventions over facts once its read writes
  the facts document at the seam; conventions over items need only its
  extraction;
- the one `inputs.conventions` shape, its shared sections and, per built-in, its
  per-format sections, published with the schemas, each section documented as
  acting on facts or on items;
- shared vocabularies first: Kubernetes and Tetragon `workloads`, database
  `naming`, public API `exclude` and `mark`;
- each built-in's README gains a "Conventions" section before `## Extending`, so
  a team reads the tiers in order.

Checks: each convention section gives the extraction its documentation says, on
the fixtures of every built-in that reads it; a definition with an unknown
convention or an ill-typed hook fails to load, naming it; no convention requires
`--trust`.

### Builds that move to SDKs we have

`prisma-schema` and `go-orm-schema` build in TypeScript and Go
([where each layer lives](#where-each-layer-lives)), whose SDKs exist, so they
need no new SDK: only phase 1's facts envelope, and the runner carrying a Rust
reader's facts to a build in another language. They come after phase 1, and
their order beside Java is by demand:

- `prisma-schema`: the `prisma` crate's parser becomes its read layer for Prisma
  5 to 7, writing `prisma.*` facts, and a TypeScript reader of `contract.json`
  is its read layer for Prisma 8. Its passes move to a TypeScript library in
  `@githubnext/projections-sdk`.
- `go-orm-schema`: the `go-orm` crate's parser stays its read layer, writing its
  facts, and its passes move to a Go package in `sdk-go`.
- Each removes its Rust passes in the same release, with a migration note.
- A Drizzle built-in, if trials ask for one, starts in this shape: drizzle-kit's
  migration snapshots read (in Rust, if their format is versioned), `drizzle.*`
  facts, and a TypeScript build.

### Then, by demand

Each later SDK repeats phase 1's list: the core and driver, `tools` support, a
CI job, schemas for the facts kinds its libraries read, its libraries, the gate
adapter, `.sdks/<language>.yaml`, publishing and documentation. Java is next.
After it, demand decides (issues, discussions, contributors, trials), defaulting
to where tier 3 is needed (see
[every built-in by tier](#what-it-says-about-the-order)):

1. **Java**: `spring-di`'s helper is already Java, so `spring-beans` moves to a
   Java library as `dotnet-services` does, and is removed in that release.
   `jpa-schema` keeps its Rust reader, which writes `jpa.*` facts, and its build
   moves to Java in the same release, though its conventions are tiers 1 and 2.
   Release assets until Maven Central is approved.
2. **Ruby and Elixir**: `rails-schema` and `ecto-schema` keep their Rust readers
   and build in Ruby and Elixir. Libraries for route DSLs that generate routes
   need more than one-way facts. A team's routing helper is a `Method`
   (`rails-routing`) or a `Macro` (`phoenix-routing`) that runs inside the Rust
   evaluator and calls its scope and expansion utilities, so a Ruby or Elixir
   pass can't do the same over a facts document after the fact. The phase starts
   by designing that boundary: a staged contract in which the evaluator reports
   each call it can't resolve with its scope, the library answers with the
   routes and scopes it expands to, and the evaluator evaluates them in place.
   Until that contract exists, `rails-routes` and `phoenix-routes` build in
   Rust: tiers 1 and 2 (fixed and argument-dependent macros, which run in the
   evaluator) cover them, and a data-driven DSL stays a Rust pass on the
   existing `Method` and `Macro` extension points. Once it exists, their builds
   move whole to Ruby and Elixir, and their Rust passes are removed in that
   release.
3. **Python and PHP**. Python: the runner's module becomes the published package
   from the same source, for the rare `django-migrations` operation and custom
   extractors. `python-public-api`, `django-schema` and `django-migrations`
   build in it: `python-api` and `django-models` move to it whole, and
   `django`'s passes move over its Rust migration reader; each Rust build is
   removed in that release. PHP, from its mirror repository: `laravel-schema`
   and `php-public-api` keep their Rust readers and build in PHP, and
   `laravel-routes` follows once the evaluator boundary designed for Ruby and
   Elixir serves it too.
4. **Swift**: `swift-public-api` keeps its Rust reader of symbol graphs and
   builds in Swift; its conventions are tier 1. The SDK also serves custom
   extractors, whose `projections init` starter speaks the protocol today, from
   its mirror repository.

## Alternatives considered

- **Stay Rust-only.** It's the status quo, and it's why an all-C# repository
  needs a Rust toolchain to add a pass.
- **Build every built-in in Rust, reading in any language.** It keeps a single
  binary and no runtime per run, but forces every team's passes into Rust, since
  a team's passes compose with the defaults in one process.
- **Build a built-in in two languages**, Rust for teams without the ecosystem's
  runtime and the ecosystem's language for teams that extend it. It doubles the
  maintenance of every pass, and the two drift.
- **Apply tiers 1 and 2 in each built-in's library**, as passes every SDK
  exports. Every SDK would implement every convention section and hook
  environment, and a section would behave differently by language. The engine
  applies them once, the same way for every built-in.
- **Port each Rust core into every language.** The Ruby, Elixir and JPA readers
  are thousands of lines each; copies would drift from every fix, the problem
  decomposition exists to solve. Facts give every build language the same model
  from one reader.
- **Ship the Engine as WebAssembly or a C library inside every SDK**, so no SDK
  ports normalization. It would add a WebAssembly runtime or native binaries to
  SDKs that today need only their standard library. The ported surface is small,
  and the suite holds it to the Engine's answers.
- **A library server**: the Rust core runs as a long-lived process that passes
  in any language call over JSON-RPC. It's chatty, adds a process lifecycle to
  every extension, and puts the facts behind calls rather than in a document a
  test can hold.
- **Keep shipped Rust libraries beside the native ones**, maintained but not
  extended. It would double the work on every fact and pass for libraries nobody
  depends on yet, at 0.x.
- **Hooks inside the helpers**: rejected by #1185 and the decomposition design,
  and kept rejected here; the facts seam is the alternative.
- **A versioned facts document per library** (`facts/dotnet-services/v0`, a JSON
  Schema with a fixed, nested structure), the first revision's design. What
  counts as a fact is too open-ended for that: each helper keeps learning more,
  so any rename or new required field would be a new major version of the whole
  document, breaking every library and extension that reads it at once. Nested
  structure also ties a new fact to its parent's shape, and shared facts (a
  source location) would be copied into each library's schema. Kinds confine a
  change to the one kind that changed, let the old and new kind run side by
  side, and let readers skip what they don't know.
- **Off-the-shelf generators**: see
  [our generator or an off-the-shelf one](#our-generator-or-an-off-the-shelf-one).
- **GitHub Packages for NuGet and Maven**: it needs authentication to read.

## Decided

The owner's decisions on the open questions of earlier revisions:

1. **The facts seam for .NET: passes over typed facts in a separate process.**
   No in-process hooks over live Roslyn or EF Core objects.
2. **The built-ins run the C# libraries after phase 1.**
3. **Shipped Rust libraries** for code ecosystems are removed in the release
   that ships their native replacement
   ([libraries already shipped](#libraries-already-shipped-in-rust)).
4. **The held decompositions** (`efcore-schema`,
   [#1185](https://github.com/githubnext/projections/pull/1185), and
   `dotnet-public-api`) stay held until phase 1, with no provisional merge.
5. **Names.** NuGet: reserve the `GitHubNext.Projections` prefix. Maven:
   `com.githubnext`, verified by DNS TXT on githubnext.com, so artifacts are
   `com.githubnext.projections:<artifact>`. PyPI and RubyGems:
   `githubnext-projections`. Hex: `githubnext_projections`.
6. **The .NET floor.** The SDK targets `net10.0`. The helper keeps whatever
   target it needs to load older applications.
7. **Registry ownership and approval: deferred.** SDKs ship through release
   assets and Git tags until then, and npm waits too.
8. **Option B: held**, to avoid too many ways to do the same thing. It is out of
   phase 0 and revisited only on a demonstrated gap.
9. **Facts are always the seam; stable kinds are on demand.** Every built-in's
   read writes the facts document, with a schema per kind, but a kind becomes
   stable, a contract to keep, only when something outside its built-in relies
   on it: a team's hooks or passes, or another SDK's custom extractor through
   upstream facts.
10. **Configuration tiers.** CEL is tier 2, and there is one
    `inputs.conventions` shape with per-format sections.
11. **SwiftPM and Composer: mirror repositories**,
    `githubnext/projections-swift` and `githubnext/projections-php`, synced by
    the Release workflow, built only when each SDK starts.
12. **Typed Rust.** Generate the typed `schema` module and adopt it
    incrementally: new or touched built-ins use it; no migration all at once.
13. **The order after .NET.** Java is next. After it, demand decides (issues,
    discussions, contributors, trials), defaulting to the tier order: Ruby and
    Elixir, then Python and PHP. Tiers 1 and 2 ship alongside the .NET phase.
14. **A .NET 10 runtime for the .NET built-ins.** `dotnet-di`, `efcore-schema`
    and `dotnet-public-api` require a .NET 10 runtime from phase 1, since their
    C# entries compose `net10.0` libraries; their READMEs and the changelog say
    so. The SDK doesn't also target `net8.0` for the built-ins' prebuilt
    entries: that would keep today's reach (the helper alone needs .NET SDK
    8.0.100 or newer) at the cost of a second target to build and test.
15. **Facts are a flat array of tagged objects that change kind by kind.** Each
    fact has a namespaced `kind` and, when it can be referred to, an `id`;
    relations are by ID. Within a kind changes are additive, a breaking change
    mints a new kind, readers are open-world, kinds can be experimental, a CI
    gate checks stable kinds against the last release, and only the envelope has
    a document version ([the shape of facts](#the-shape-of-facts),
    [how facts change](#how-facts-change)).
16. **Hooks run natively, in the engine.** Tier 2 hooks run on the rules
    interpreter natively: the same crate, standard library, checker and cost
    meter as `rules.wasm`, which a test holds to the same results, with no I/O
    functions by construction. A comparator runs in the WebAssembly sandbox
    because a pull request's base judges its head in the reviewer's process; a
    convention is the extracted commit's own configuration, applied while
    extracting that commit, so it is in the extractor's position. Since decision
    17, the engine evaluates hooks rather than each built-in's library, in a
    worker process of its own under an extractor's memory ceiling and timeout,
    so tier 2 works the same beside a tier 3 extension in any language, and a
    team that moves one convention into code keeps the others.
17. **Where each layer lives** (2026-12-17). An extractor reads, writes facts
    and builds. Read uses whatever reads the source most definitively: the
    ecosystem's toolchain if it exposes a documented, versioned model, otherwise
    our own parser, usually Rust. Facts are always the seam. Build is in the
    language the built-in's users extend it in: the ecosystem's language for
    built-ins with a code audience, and Rust for formats, lockfiles and
    configuration; no built-in builds in two languages. Tiers 1 and 2 are the
    engine's, applied over facts before the first pass and over items after the
    last ([where each layer lives](#where-each-layer-lives)).

## Open questions

None remain open.
