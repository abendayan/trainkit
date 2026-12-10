# Native coaching notifications (APNs)

## Product behavior

After enabling scheduled coaching, open Your data → Coaching delivery → iPhone notifications. Explicitly opt in to device-token sharing and grant iOS notification permission. The app requests the current token from Apple, registers it for the verified session, and saves only the consent/registration identity locally (no cached APNs token). On launch/foreground, an already-consented, still-present registration can refresh; a removed or superseded registration cannot be recreated automatically. Permission denial, device disable and sign-out stop local registration. Device revocation is server-side; offline or already in-flight alerts cannot be recalled. A 14-day renewal lease and Clerk active-session check provide additional fences.

Only one generic alert for a batch of new inbox entries is attempted per device, with no historical alerts on enable. The cron claims review IDs in the same private account blob before contacting APNs; retries or concurrent sweeps cannot claim the same batch twice. APNs receives only a device token and the app topic with a generic review-ready alert. A failure/timeout may lose the alert rather than duplicate it; the authenticated inbox remains authoritative. APNs acceptance is not proof of delivery. Invalid tokens are removed. A separate hashed token-owner binding fences superseded registrations across account switches; raw tokens are stored only in the active account's delivery extension. Disabling delivery or deleting cloud coaching clears registrations atomically. Health scope changes also clear registration. Hashed owner tombstones contain no raw token, account ID or review.

## Provisioning (Apple Developer account owner)

1. In Apple Developer → Certificates, Identifiers & Profiles → Identifiers, open the existing explicit App ID `app.trainkit.companion` and enable Push Notifications. Do not create a second App ID.
2. Create or regenerate the existing App Store Connect distribution provisioning profile for this App ID, using the existing valid Apple Distribution certificate. The profile must include `aps-environment = production`. Replace the protected GitHub Actions secret `IOS_PROVISIONING_PROFILE_BASE64` directly in GitHub Settings → Secrets and variables → Actions. Do not share the profile or signing secrets in chat.
3. Create an APNs authentication key with the production environment and appropriate topic permission, or use an existing authorized key. Store its identifiers and private .p8 in Vercel's production-only sensitive environment variables:
   - `APNS_TEAM_ID`: Apple Developer Team ID.
   - `APNS_KEY_ID`: key ID.
   - `APNS_PRIVATE_KEY_BASE64`: base64 of the PEM .p8 file (not an App Store Connect API key).
4. Redeploy the verified commit after saving environment variables. Dispatch TestFlight workflow on main. CI requires a production-push profile before XcodeGen, sets the entitlement and `TrainkitPushEnabled` flag, and checks the exported app's signed entitlement and embedded profile before upload. A non-push profile fails the release. Do not manually add an entitlement without the profile.

## Verification

### Provisioning, 9 December 2026

- Enabled Push Notifications on the existing App ID `app.trainkit.companion`. Regenerated **Trainkit GitHub Actions App Store**, verified `aps-environment = production`, matching team/certificate and retained HealthKit/background delivery. Updated `IOS_PROVISIONING_PROFILE_BASE64` in GitHub Actions. The profile expires 6 December 2027.
- After explicit account-holder approval, created **Trainkit Production Notifications**, a production-only, topic-specific APNs key for `app.trainkit.companion`. Stored `APNS_TEAM_ID`, `APNS_KEY_ID` and `APNS_PRIVATE_KEY_BASE64` as production-only sensitive Vercel variables. Protected backups are outside the checkout in `~/.config/trainkit-ci`; no key material is committed.
- Production already has `CRON_SECRET`, Clerk and private Blob configuration. A new deployment must include the new APNs variables. Previously installed non-push builds require an update through TestFlight.
- Release CI now rejects non-push profiles and independently verifies the exported IPA's feature flag, signed production APNs entitlement, matching app/team and embedded production profile before upload. Synthetic regressions cover missing/development entitlements, wrong identity and disabled flags.
- All 551 JavaScript tests across 89 files pass, including registration, consent, token binding, duplicate claims, invalid-token removal, revocation and APNs signing checks; Node API and scheduled-worker runtime checks also pass. These synthetic checks do not establish physical delivery.
- Production deployment is ready at `https://trainkit.dev`, deployment `dpl_BKnre4uLzpx3UHYQBzJvJt1xhvxh`, commit `41a6338`. New TestFlight distribution and physical-device receipt are tracked in the [release checklist](../ios/RELEASE_CHECKLIST.md). APNs acceptance and physical receipt remain separate checks.

### Push-enabled TestFlight build, 10 December 2026

[CI run 48465650023](https://github.com/abendayan/trainkit/actions/runs/48465650023) completed successfully for commit `6e850a1`. It passed real simulator cold launch/relaunch and verified production APNs in the exported app's signed entitlements, native feature flag and embedded profile. Apple processed **0.1.0 (1048.1)** and the existing **Trainkit Internal** group received the build. Update through TestFlight, then follow the device opt-in steps above. Installation, registration and actual iPhone receipt still require a physical-device check.

Verify the backend and TestFlight CI, inspect the signed app entitlement, and install a fresh build on a physical iPhone. Sign in, enable coaching sync and scheduled delivery, opt in to notifications, confirm device status, generate a new review and verify the generic APNs alert and inbox. Test permission denial, token rotation, duplicate cron, invalid tokens, sign-out/another account, device disable, scheduled-coaching deletion and cloud deletion. Verify APNs acceptance and actual device receipt independently. Credentials and Apple portal access are not supplied by this repository. No actual delivery is claimed until these checks pass.

References: https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns and https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns .
