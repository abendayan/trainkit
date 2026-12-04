import { useEffect, useRef, useState } from "react";
import { getAccountScopeEpoch } from "../../lib/accountScope";
import type { AppState } from "../../types";
import {
  clearSyncPairing,
  createSyncPairing,
  deleteCloudVersions,
  getSyncPairing,
  listCloudVersions,
  readCloudVersion,
  saveSyncPairing,
  uploadCloudVersion,
  validPairing,
} from "./cloud";
import type { CloudVersion } from "./cloud";
export default function CloudTransfer({
  state,
  disabled,
  onReview,
}: {
  state: AppState;
  disabled: boolean;
  onReview: (state: AppState) => void;
}) {
  const ownerEpoch = useRef(getAccountScopeEpoch()).current;
  const assertOwner = () => {
    if (ownerEpoch !== getAccountScopeEpoch())
      throw new Error("Your account changed. Reopen this action in your current account.");
  };
  const [pairing, setPairing] = useState(""),
    [passphrase, setPassphrase] = useState(""),
    [versions, setVersions] = useState<CloudVersion[]>([]),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(false),
    [showPairing, setShowPairing] = useState(false);
  useEffect(() => {
    void getSyncPairing()
      .then((value) => setPairing(value ?? ""))
      .catch(() =>
        setMessage("This device could not read its saved pairing code."),
      );
  }, []);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      assertOwner();
      await task();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const locked = disabled || busy;
  return (
    <section className="panel form">
      <h2>Encrypted device transfer</h2>
      <p>
        Optional private cloud storage can move an encrypted snapshot between
        your devices. Nothing uploads automatically. The server stores
        ciphertext and version metadata. It cannot decrypt your training data.
      </p>
      <p>
        Sign in to the same account and use the same pairing code and passphrase
        on both devices. Account verification and the private pairing code
        protect access to the encrypted files. The
        passphrase stays in memory and is never saved or sent to the server.
      </p>
      <label>
        Pairing code
        <input
          type={showPairing ? "text" : "password"}
          autoComplete="off"
          spellCheck={false}
          value={pairing}
          disabled={locked}
          onChange={(e) => {
            setPairing(e.target.value.trim());
            setVersions([]);
          }}
        />
      </label>
      <div className="button-row">
        <button
          className="button secondary"
          disabled={locked}
          onClick={() => setShowPairing(!showPairing)}
        >
          {showPairing ? "Hide" : "Show"} pairing code
        </button>
        <button
          className="button secondary"
          disabled={locked}
          onClick={() => {
            void run(async () => {
              const code = createSyncPairing();
              await saveSyncPairing(code);
              setPairing(code);
              setVersions([]);
              setShowPairing(true);
              setMessage(
                "New pairing code created on this device. Copy it securely to your other device. No health data has been uploaded.",
              );
            });
          }}
        >
          Create new pairing code
        </button>
        <button
          className="button secondary"
          disabled={locked || !validPairing(pairing)}
          onClick={() => {
            void run(async () => {
              await saveSyncPairing(pairing);
              assertOwner();
              setVersions(await listCloudVersions(pairing));
              setMessage(
                "Pairing code saved on this device. Encrypted versions listed below.",
              );
            });
          }}
        >
          Connect & list versions
        </button>
      </div>
      <label>
        Encryption passphrase (at least 12 characters)
        <input
          type="password"
          autoComplete="new-password"
          value={passphrase}
          disabled={locked}
          onChange={(e) => setPassphrase(e.target.value)}
        />
      </label>
      <button
        className="button primary"
        disabled={locked || !validPairing(pairing) || passphrase.length < 12}
        onClick={() => {
          void run(async () => {
            await saveSyncPairing(pairing);
            assertOwner();
            await uploadCloudVersion(pairing, state, passphrase);
            assertOwner();
            setPassphrase("");
            setVersions(await listCloudVersions(pairing));
            setMessage(
              "Encrypted snapshot uploaded. Open Your data on your other device to review and restore it.",
            );
          });
        }}
      >
        Upload encrypted snapshot
      </button>
      <p className="tiny">
        Each upload creates a separate version. Changes from different devices
        are not merged. Review a version before replacing your current data.
        Cloud transfer supports backups up to 3 MB; larger backups can use
        encrypted file export.
      </p>
      {!!versions.length && (
        <ul>
          {versions.map((v) => (
            <li key={v.id}>
              {new Date(v.uploadedAt).toLocaleString()} ·{" "}
              {Math.ceil(v.size / 1024)} KB{" "}
              <button
                className="text-button"
                disabled={locked || !passphrase}
                onClick={() => {
                  void run(async () => {
                    onReview(await readCloudVersion(pairing, v.id, passphrase));
                    setPassphrase("");
                    setMessage(
                      "Encrypted version unlocked. Review the replacement in Private backup & recovery before restoring.",
                    );
                  });
                }}
              >
                Unlock & review restore
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="button-row">
        <button
          className="button secondary"
          disabled={locked || !pairing}
          onClick={() => {
            void run(async () => {
              await clearSyncPairing();
              setPairing("");
              setVersions([]);
              setPassphrase("");
              setMessage(
                "Pairing code forgotten on this device. Remote encrypted versions still exist until you delete them.",
              );
            });
          }}
        >
          Forget pairing on this device
        </button>
        <button
          className="button secondary"
          disabled={locked || !validPairing(pairing)}
          onClick={() => setDeleting(true)}
        >
          Delete cloud versions
        </button>
      </div>
      {deleting && (
        <div role="region" aria-label="Confirm cloud deletion">
          <p>
            Delete every encrypted cloud version for this account and pairing
            code? Your other devices using it will lose access to those versions. Your local
            training data stays on this device.
          </p>
          <button
            className="button primary"
            disabled={locked}
            onClick={() => {
              void run(async () => {
                await deleteCloudVersions(pairing);
                setVersions([]);
                setDeleting(false);
                setMessage(
                  "All encrypted cloud versions for this code were deleted.",
                );
              });
            }}
          >
            Delete every cloud version
          </button>
          <button
            className="button secondary"
            disabled={locked}
            onClick={() => setDeleting(false)}
          >
            Cancel
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">Contacting encrypted storage…</p>}
    </section>
  );
}
