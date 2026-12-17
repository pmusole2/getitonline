# Gettitonline Web

The Next.js app supports browsing, messaging, checkout, order tracking, disputes, seller tools and administration. Payment availability depends on the backend configuration.

## Local development

1. From the repository root, install dependencies with `npm ci`.
2. In `apps/web/.env.local`, set `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` for your development environment.
3. Run `npm run dev --workspace=apps/web`.

## Verification

- `npm run typecheck --workspace=apps/web`
- `npm run lint --workspace=apps/web`
- `npm run build --workspace=apps/web`

## Important implementation notes

- Listing image uploads now use Convex storage, not demo placeholder URLs.
- The web app depends on Clerk and Convex env being configured correctly.
- The current Next.js `middleware` file still builds, but Next 16 warns that `proxy` is the preferred convention.
