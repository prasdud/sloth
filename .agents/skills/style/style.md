# STYLE.md — Anti-Slop Design Guide for AI Agents

This document defines what not to do and what to do instead when building any frontend. Every pattern listed under DON'T is a statistically common AI default — a training data artifact, not a design decision. Treat this file as a constraint set. Follow it before writing a single line of CSS.

## 0. ROOT RULE

The model doesn't have taste. It has frequency statistics. Everything popular in 2021–2023 SaaS design is overrepresented in training data. "Modern" and "clean" typed into a prompt will produce those statistics, not design. Every choice must be justified by the product's subject, audience, and job — not by what looks contemporary.

## 1. COLOR

**DON'T**
- Purple-to-indigo gradient as primary palette — this is the Times New Roman of vibe-coded sites
- "VibeCode Purple" (#7C3AED / lavender-to-violet range) as default accent
- 5–6 saturated neon colors simultaneously (electric blue + hot pink + acid green) — nothing gets priority
- Gradient text on headlines as a substitute for typographic hierarchy
- Dark background + radial glow/bloom effects behind hero content — not premium, just a pattern absorbed from crypto/AI launches
- Body text in medium grey on dark backgrounds — routinely fails WCAG AA contrast
- Gradient fills on icons

**DO**
- Pick 1 dominant color, 1 accent, 1 neutral. Everything else is noise.
- Derive color from the product's subject and audience, not from what the category looks like
- Verify all text/background combinations against WCAG AA (4.5:1 for body, 3:1 for large text) before shipping
- Use color to carry meaning — state, hierarchy, brand — not decoration
- If using dark mode, earn depth through surface levels and typography contrast, not glow effects

## 2. TYPOGRAPHY

**DON'T**
- Default to Inter without thought — it is the most overused AI-generated font choice
- Use gradient fills on headline text
- All-caps labels on every section header
- Mismatched font weights with no scale rationale
- Oversized hero text (64px+) that crowds everything below with no typographic counterbalance

**DO**
- Choose typefaces that are specific to the brief — pair a display face and a body face deliberately
- Set a real type scale: define sizes, weights, line-heights, and letter-spacing explicitly before writing CSS
- Make the type treatment itself a memorable part of the design
- Use sentence case by default; all-caps only when it carries a specific semantic meaning
- Treat font pairing as a creative decision, not a default

## 3. LAYOUT & STRUCTURE

**DON'T**
- Default page structure: hero → 3-column feature cards → testimonials → pricing → CTA — every time
- Cards inside cards inside cards — nesting containers 3–4 levels deep with no visual hierarchy logic
- Three-column feature grids with equal-weight icons and identical copy blocks
- Oversized padding everywhere so content floats in whitespace with no tension
- Infinite rows of stat/feature blocks at equal visual weight — no element reads as primary
- A "Most Popular" badge on the middle pricing tier — always
- Tilting or rotating cards/images for "playfulness" — keep it strictly orthogonal and measured

**DO**
- Justify every structural decision with the content's actual hierarchy
- Use one strong layout primitive and repeat it — not seven different section treatments
- Let the hero be a thesis: the most characteristic thing about the product, not a big headline + blob graphic
- Structure is information — numbered lists only if the content is actually a sequence
- Design mobile layout separately, not as a squished desktop layout

## 4. ANIMATION & INTERACTION

**DON'T**
- Scroll-triggered entrance animations on every section — elements fading/sliding/scaling in on scroll across the whole page
- Looping background particle systems, meteor effects, aurora effects — they draw the eye away from content permanently
- Hover effects that fade or desaturate buttons — opposite of what interaction design requires
- Parallax backgrounds that add motion sickness risk and zero information
- Skeleton loaders on non-async content just because they "look modern"
- Decorative lines tracing down the page as you scroll with no semantic meaning

**DO**
- Animate in response to user action or to communicate state — not as decoration
- One orchestrated moment lands harder than scattered effects across the page
- Respect prefers-reduced-motion — wrap all non-essential animation in that media query
- If an animation doesn't indicate interaction, status, or hierarchy, remove it
- Test: cover the animation with your hand. If the page works without it, cut it

## 5. ICONS & IMAGERY

**DON'T**
- Emojis as navigation icons, section headers, bullet replacements, or decorative background elements
- Lucide/Heroicons at default size and stroke weight with no systematic treatment
- AI-generated abstract 3D blobs or floating shapes as "visual interest"
- Generic stock photos or pure abstract gradients in the hero
- Inconsistent icon sets — mixing styles, weights, and sizes

**DO**
- Use a consistent icon set with a defined size and stroke weight applied throughout
- Emojis belong in communication contexts (chat, microcopy) — not UI structure
- Show actual product UI or subject-specific imagery where possible
- Every image should earn its place — if it doesn't communicate something specific, remove it

## 6. COMPONENTS & CSS

**DON'T**
- Ship shadcn/ui defaults without customization — they are identifiable on sight
- Apply glassmorphism (backdrop-filter: blur) indiscriminately — it reads as an AI fingerprint
- Use border-left or absolute positioned top accent bars (`w-full h-1 bg-[accent]`) on cards — one of the most reliable tells of AI-generated UI
- Leave unused CSS classes, orphaned component code, or dead imports from iterative prompting sessions
- Add 80+ npm dependencies for a simple web app — use stdlib where it suffices
- Leave console.log in production

**DO**
- Customize any component library's tokens (color, radius, shadow, spacing) before use
- Write semantic HTML: main, nav, article, section, header, footer — not div soup
- Define a token system before writing component CSS: named color values, a spacing scale, a type scale
- Clean up dead code before shipping — orphaned code is both a readability and security problem
- Check CSS specificity conflicts, especially padding/margin between sections

## 7. COPY & CONTENT

**DON'T**
- Placeholder-quality microcopy: "Supercharge your workflow," "Built for the modern team," "Ship faster"
- Feature lists that describe UI elements instead of user outcomes
- Vague CTAs: "Get Started," "Learn More," "Explore"
- Headlines that could belong to any product in any category

**DO**
- Write from the user's side of the screen — name things by what people control, not how the system is built
- CTAs say exactly what happens: "Start your first project," "Export as CSV," "Book a 20-minute call"
- Features are outcomes: not "Real-time sync" but "Everyone sees changes the moment you make them"
- Every word earns its place — if it doesn't help someone understand or navigate, cut it
- Error states explain what went wrong and how to fix it, in plain language

## 8. TECHNICAL BASICS (commonly skipped by vibe-coded sites)

**DON'T**
- Ship without OpenGraph metadata (og:title, og:description, og:image) — the site will look broken when shared
- Leave the default browser favicon
- Skip alt text on images
- Ignore keyboard navigation and focus states

**DO**
- Set og:title, og:description, og:image, og:url on every page
- Provide a favicon (at minimum a 32×32 .ico and a 180×180 apple-touch-icon)
- All images have meaningful alt text — decorative images get alt=""
- All interactive elements are keyboard-navigable with visible focus indicators
- Run a Lighthouse audit before launch — performance, accessibility, SEO

## 9. THE SELF-CHECK (run before shipping anything)

Ask these questions about the finished design:

- **Color:** Could someone identify the brand from the palette alone, or does it look like a SaaS color picker?
- **Type:** Is the font choice specific to this brief, or is it Inter because Inter was the default?
- **Layout:** Does the page structure reflect the content's actual hierarchy, or is it hero → features → pricing?
- **Animation:** Cover each animation with your hand. Does the page work without it?
- **Cards:** Count the nesting levels. Are there containers inside containers with no purpose?
- **Copy:** Can the headline apply to any product in this category? If yes, rewrite it.
- **Icons:** Are emojis being used as UI elements anywhere?
- **Glow:** Is there a radial gradient / bloom effect that carries no semantic meaning?
- **Purple:** Is "VibeCode Purple" anywhere it wasn't explicitly requested?
- **Technical:** Is there a favicon, OpenGraph metadata, and alt text on every image?

If more than two answers are "yes / no / default" — redesign before shipping.

## 10. THE UNDERLYING PRINCIPLE

Distinctive design comes from the subject, not from the toolchain. The product's world — its materials, vocabulary, users, constraints — is where every color, font, and layout decision should originate. A site that could be mistaken for any other site is a failed site, regardless of how clean the code is.
