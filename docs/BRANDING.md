# Trainkit Flow identity

The approved artwork is the flowing mint/teal/cyan route loop with an upward arrow. It represents the cycle of planning, training, feedback and forward progression across endurance and strength. The original generated ribbon and gradient are preserved; only the perimeter preview matte was replaced with a smooth dark background for the full-square asset. Apple applies its own corner mask. The icon has no alpha channel.

## Release assets

- `branding/trainkit-flow-1024.png`: canonical 1024 × 1024 RGB artwork.
- Native AppIcon uses the exact canonical bytes; native loading screen uses the 512-pixel BrandMark image set.
- `public/trainkit-flow-192.png`: shared web and iOS-bundle brand mark.
- `public/trainkit-flow-512.png`: standard install icon and onboarding art.
- `public/trainkit-flow-maskable-512.png`: inset ribbon with smooth extended background for adaptive icon cropping.
- `public/trainkit-flow-apple-touch-180.png`, `public/trainkit-flow-favicon-48.png`: platform-specific icons. Older PNG/SVG paths remain aliases.
- `src/brand.css`: shared dark teal, mint, aqua and soft light surfaces. Run, ride, swim, strength and warning colors remain distinct. The existing layout and account, workout and sync flows are unchanged.

Run `node scripts/check-brand-assets.mjs` to verify dimensions, RGB color type, exact release hashes, aliases and manifest. The build also checks the packaged assets and cache version. To copy the canonical master into the native asset catalog manually, run `swift scripts/generate-ios-icon.swift` from the repository root. To update artwork in future, regenerate all platform sizes and update hashes together; keep a separate maskable safe-zone asset. Installed browsers and iOS home screens may retain cached icons until refresh/reinstall or the next signed TestFlight update.
