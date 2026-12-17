---
name: style
description: >-
  Anti-slop UI/UX and CSS design constraint guide. Read and enforce before
  writing or reviewing any frontend styles, components, animations, or copy.
---

# Style Skill

Before writing or reviewing any CSS, layout, component, animation, or UI copy,
read and treat [style.md](./style.md) as a hard constraint set.

## Workflow

1. Read [style.md](./style.md) in full.
2. Audit any proposed or existing UI diff against Sections 1–8 (Color,
   Typography, Layout & Structure, Animation & Interaction, Icons & Imagery,
   Components & CSS, Copy & Content, Technical Basics).
3. Run Section 9 (**The Self-Check**) on the final diff and remove any
   unjustified animation, indiscriminate `backdrop-filter: blur`, decorative
   accent bars, inconsistent icon sizing, or dead CSS before shipping.
