UI work should follow `.cursor/skills/unslop/` (Damir Sokolovsky, CC BY 4.0, https://github.com/heydamir/unslop).

Release APKs are signed in CI. The keystore, its alias and passwords, and `google-services.json` come from repository secrets and are written to `android/keystore/`, `android/keystore.properties` and `android/app/google-services.json` only during the build. Never commit them, and never regenerate or replace the release key. After every change round, rebuild the release APK and report its path, size, sha256, and the signer SHA-1 and SHA-256.
