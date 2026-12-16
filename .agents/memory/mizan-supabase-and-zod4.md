---
name: Mizan Supabase project and Zod v4 forms
description: Mizan uses its own Supabase project from Replit Secrets (with public.profiles), separate from the MCP-connected store project, and uses zod4Resolver for Zod v4 forms.
---

- The Mizan web app connects to the Supabase project configured in `SUPABASE_URL` / `SUPABASE_Publishable_key` (Replit Secrets), which uses `public.profiles (id, username, salary, created_at)`. The connected `Supabase Mizan` MCP points to this same project (`mezzan`), though always verify the target project ref matches `SUPABASE_URL` before running DDL or migrations.
  **Why:** Earlier sessions had a different store project connected; verifying the project ref prevents applying migrations to the wrong Supabase project.
  **How to apply:** When modifying Mizan's Supabase schema or queries, target `public.profiles` (keyed by `id`) and verify the MCP project ref matches `SUPABASE_URL` before running `applyMigration`.

- Use `zod4Resolver` (`artifacts/mizan-web/src/lib/zod-resolver.ts`) instead of `@hookform/resolvers/zod`'s `zodResolver` in `mizan-web`.
  **Why:** `@hookform/resolvers` 3.10.0 expects Zod v3's `error.errors`, while the workspace runs `zod` 4.6.7 (`error.issues`), causing uncaught `ZodError` crashes on validation failure.
  **How to apply:** Import `zod4Resolver` for any `react-hook-form` form in `mizan-web`.
