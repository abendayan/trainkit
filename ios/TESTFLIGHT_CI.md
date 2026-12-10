# Automatic TestFlight builds

The [Publish to TestFlight workflow](../.github/workflows/testflight.yml) runs when app source, assets, dependencies, native code, build scripts or the workflow change on `main` or `master`. The repository currently uses `main`. Documentation-only changes outside these paths do not publish a build. You can also run it manually from GitHub Actions on either release branch.

The workflow verifies the exact commit in a reusable unsigned simulator job, running JavaScript tests, native service checks, typechecking, web bundling and actual cold launch and relaunch. A separate publishing job rebuilds that same commit and signs and exports a Release archive with stable Xcode 27.2 on GitHub's `xcode-27` Apple Silicon runner. No signing secrets are passed to the verification job. Fastlane uploads the IPA, waits up to 40 minutes for Apple processing, and adds the build to the existing **Trainkit Internal** group. This also works with the group's current manual distribution setting. It does not invite testers or submit an external beta review or public App Store release.

## SDK requirement and release guard

Apple requires the iOS/iPadOS 27 SDK or newer for App Store Connect uploads starting April 2027. The previous Xcode 26.3 toolchain reported the iOS 26.2 SDK in the archive, producing ITMS-90725. CI now explicitly selects Xcode 27.2 (iOS 27.2 SDK), rather than relying on the runner default. See [Apple submission requirements](https://developer.apple.com/app-store/submitting/) and [GitHub's Xcode 27 image](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md).

The workflow checks the actual `xcodebuild -version` and `xcrun --sdk iphoneos --show-sdk-version` before tests or signing. After export and before upload, `ios/check_release_sdk.py` checks the IPA's main application Info.plist and the executable's Mach-O build-version load commands using `vtool`. An old/missing SDK, simulator platform, unexpected deployment target, or missing launch-screen declaration fails the build before submission. The verified versions are written to the GitHub Actions summary. There is deliberately no fallback to Xcode 26. If the pinned path is removed by GitHub, update it to a supported stable Xcode 27-or-newer installation, keeping the SDK guard. Unit tests cover valid and stale release metadata and executable records.

### Mandatory scene lifecycle and runtime launch gate

Apple's [TN3187](https://developer.apple.com/documentation/technotes/tn3187-migrating-to-the-uikit-scene-based-life-cycle) documents the launch failure when an app linked against iOS 27 still uses the legacy app-delegate window lifecycle. The app now declares one UIWindowScene with Trainkit.SceneDelegate; the app delegate initializes Clerk, HealthKit, and push services at process launch, while the scene delegate owns the window, foreground callbacks and auth callback URLs. Scene disconnection releases the loopback listener and WebKit bridge without deleting user data.

After bundling and before installing release signing credentials, CI builds the actual Release simulator app with Xcode 27.2 and launches it twice on an iOS 27.2 iPhone simulator on the disposable runner. Following an installer timeout on the hosted runner (run 47979767147), CI warms CoreSimulator before building, prefers a preinstalled iPhone, verifies boot and application registry readiness, allows up to five minutes for installation, and retries failed preparation once using a different simulator. After both devices became unresponsive before installation on run 47986756260, the workflow now prefers the previously successful iPhone 17 and separates verification from publishing. Only exhausted simulator preparation returns exit 75; the primary verification job reports an explicit retry status (no verified commit). This triggers one verification on a different hosted runner. Any compilation, test, script, actual launch, missing render or process-exit failure blocks release; the second runner cannot request a further retry. The publishing job independently requires a successful launch result for the exact commit from either the primary runner or its authorized fallback before installing credentials. A setup retry may increase CI runner time; it never substitutes for the actual launch check. No fallback to an older SDK/runtime or bypass of the launch gate is permitted. The check requires the connected window scene, rendered bundled training interface, and surviving process. A build that cannot launch, or a runner with no usable simulator, cannot upload. No authentication bypass, account fixture or Health permission grant is used. The exported IPA is also checked for the expected scene manifest. This is launch coverage, not a physical-device sign-in or HealthKit test.

The minimum deployment target remains iOS 17.0; SDK and deployment target are separate. Bundle ID, signing, entitlements, build numbering, and internal TestFlight group remain unchanged. No certificate/profile rotation is required solely for this SDK update. Install the new build on a physical device to verify behavior under the new SDK.

### Stuck CoreSimulator registry recovery

Run `48360921688` first exhausted simulator setup, then GitHub abandoned the replacement job before assigning a runner. On 10 December, rerunning that job acquired a runner but reproduced the registry timeouts on both devices, including a shutdown timeout. Changing devices alone left the shared CoreSimulator service in place.

CI now explicitly passes `--recover-ci-service` to permit one bounded restart of that service between failed setup attempts, before selecting the other device. This option is rejected outside GitHub Actions and is off by default for local invocations. It does not erase simulator data or retry an app crash, failed render or process exit. Both actual launches and the same-commit upload gate remain required; exhausted preparation still fails or requests the existing single fresh-runner retry. Sixteen Python release regressions cover these boundaries. This is a recovery attempt for the observed shared-service failure, not proof of a hosted image root cause.

Run `48465650023` subsequently passed both actual launches, signed production APNs export verification, Apple processing and internal distribution for **0.1.0 (1048.1)**, commit `6e850a1`. That hosted runner succeeded on its first setup attempt; the new daemon-restart branch was covered by regression tests but was not exercised in the successful hosted run.

## One-time repository setup

All six repository secrets below were configured on 6 December 2026. API authentication, access to **Trainkit Internal**, the distribution signing identity and the profile's Trainkit/HealthKit entitlements were verified. The certificate and provisioning profile expire on 6 December 2027. Protected local backups are in `~/.config/trainkit-ci`, outside the repository. Workflow run `47990454494` subsequently completed upload, Apple processing and assignment to Trainkit Internal. Physical-device checks remain separate.

On 9 December 2026, the existing distribution profile was regenerated with production Push Notifications and its Actions secret replaced after checking the matching certificate, team, bundle ID and retained HealthKit/background delivery. Distributed builds now require production APNs; CI also inspects the exported IPA's signed entitlement, embedded profile and native push feature flag before uploading. The unsigned simulator verification still uses the checked-in push-disabled configuration. See [notification provisioning](../docs/COACHING_PUSH.md).

Add these six **repository Actions secrets** in [GitHub settings](https://github.com/abendayan/trainkit/settings/secrets/actions):

| Secret | Value |
| --- | --- |
| `IOS_DISTRIBUTION_P12_BASE64` | Base64-encoded Apple Distribution certificate **including its private key**, exported from Keychain as a password-protected `.p12`. |
| `IOS_DISTRIBUTION_P12_PASSWORD` | Password used to export that `.p12`. |
| `IOS_PROVISIONING_PROFILE_BASE64` | Base64-encoded **App Store Connect distribution** `.mobileprovision` for `app.trainkit.companion`, team `B39Q295P7G`, including HealthKit/background delivery and the exported distribution certificate. |
| `ASC_KEY_ID` | App Store Connect team API key ID. |
| `ASC_ISSUER_ID` | Issuer ID for that team API key. |
| `ASC_PRIVATE_KEY` | Full contents of the downloaded `.p8` key, including the PEM header/footer and actual newlines. |

Use an App Store Connect team API key with **App Manager** or **Admin** access so it can upload and assign builds to the existing group. Creating API keys and accepting any Apple agreements requires the account holder. The workflow reports missing secret names before building. No Apple ID password or interactive two-factor session is needed.

If API access is disabled, the account holder must first open **Users and Access → Integrations → App Store Connect API → Request Access**, review Apple's internal-use terms, and submit the request. Apple must approve access before a key can be generated. Team API keys cover all apps in the Apple account, so use the narrower **App Manager** role for this workflow rather than Admin.

For example, send files directly to GitHub without printing their contents (replace the example paths):

```sh
base64 -i /secure/path/distribution.p12 | gh secret set IOS_DISTRIBUTION_P12_BASE64
gh secret set IOS_DISTRIBUTION_P12_PASSWORD
base64 -i /secure/path/trainkit.mobileprovision | gh secret set IOS_PROVISIONING_PROFILE_BASE64
gh secret set ASC_KEY_ID
gh secret set ASC_ISSUER_ID
gh secret set ASC_PRIVATE_KEY < /secure/path/AuthKey_YOUR_KEY_ID.p8
```

Keep signing material outside the checkout. Rotate the certificate/profile before expiry and update the corresponding secrets together. Credentials are installed in a temporary keychain and removed by an always-run cleanup step on the disposable hosted runner.

## Build numbering and verification

CI writes the app target's signing settings and `CURRENT_PROJECT_VERSION` into the disposable XcodeGen spec, rather than passing global signing overrides to xcodebuild (which would incorrectly apply the provisioning profile to Swift package resource bundles). The profile is installed in both Xcode provisioning profile directories and selected by its embedded name. The CI build number is `1000 + github.run_number`, followed by `.github.run_attempt`: the first run is `1001.1`, its first rerun is `1001.2`, and the next run is `1002.1`. This starts above the existing manual build 7 and makes reruns distinct without committing generated version changes. Keep manual uploads below the next CI build number, and retain this workflow's run counter. The marketing version remains controlled by `ios/project.yml`.

Uploads are serialized, including manual runs, and a new push does not cancel an upload in progress. GitHub may replace an older pending run with the newest pending run when pushes arrive faster than builds finish.

Once secrets are configured and the workflow is on the default branch:

```sh
gh workflow run testflight.yml --ref main
gh run list --workflow testflight.yml --limit 5
```

A successful upload alone is not success: the final Fastlane step must finish processing and group assignment. If Apple processing exceeds the timeout, check App Store Connect before rerunning; an uploaded build may still finish later. A rerun intentionally uploads a new build. Apple compliance or account blockers fail the run and require the account holder to resolve them. The existing encryption declaration is inherited from the app's Info.plist; changes to encryption must be reviewed before release. Builds are exported for internal TestFlight testing only.

After the first successful run, verify the exact build appears under **Trainkit Internal**, then install it through TestFlight for the physical-device smoke checks in [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md).
