# Current Specifications

`openspec/specs/` is the source of truth for what the system does **today**.

It is empty because the project has not shipped yet. During v1, behavior is
defined by the delta specs in
[`../changes/v1-foundation/specs/`](../changes/v1-foundation/specs/).

When v1 is complete, archive `changes/v1-foundation/` and merge each delta spec
into a capability folder here, for example:

```
specs/
  app-shell/spec.md
  library/spec.md
  editor/spec.md
  ai-review/spec.md
  ai-refactor/spec.md
  versioning/spec.md
  settings/spec.md
```
