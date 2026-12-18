#!/usr/bin/env bash
# One-time setup: create a self-signed code signing certificate in the login keychain, so that
# install-when-idle.sh can sign every local build with the same identity. macOS ties privacy
# permissions (App Management, Full Disk Access, Accessibility, ...) to the app's designated
# requirement. An ad hoc signed build's requirement is its own hash, so each build counts as a new
# app and loses every grant. With a fixed certificate the requirement stays the same across builds.
# Usage: scripts/local/setup-signing.sh
set -euo pipefail

identity="T3 Code Local Signing"
keychain="$HOME/Library/Keychains/login.keychain-db"

if security find-identity -v -p codesigning | grep -q "\"${identity}\""; then
  echo "'${identity}' is already set up."
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if ! security find-certificate -c "$identity" "$keychain" >/dev/null 2>&1; then
  cat >"$work/cert.cnf" <<EOF
[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=${identity}
[ext]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
EOF
  openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -config "$work/cert.cnf" \
    -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
  # OpenSSL 3 writes PKCS#12 files that `security import` cannot read unless -legacy is given;
  # LibreSSL has no -legacy flag but writes the old format anyway.
  openssl pkcs12 -export -legacy -inkey "$work/key.pem" -in "$work/cert.pem" \
    -out "$work/id.p12" -passout pass:t3 2>/dev/null ||
    openssl pkcs12 -export -inkey "$work/key.pem" -in "$work/cert.pem" \
      -out "$work/id.p12" -passout pass:t3
  security import "$work/id.p12" -k "$keychain" -P t3 -T /usr/bin/codesign
fi

security find-certificate -c "$identity" -p "$keychain" >"$work/cert.pem"
echo "macOS now asks for your login password to trust the certificate for code signing."
security add-trusted-cert -r trustRoot -p codeSign -k "$keychain" "$work/cert.pem"

# The first signature may ask whether codesign may use the key; answer "Always Allow" so that
# later installs, which run unattended, do not wait on that dialog.
cp /usr/bin/true "$work/probe"
codesign --force --sign "$identity" "$work/probe"
echo "Done. The next 't3-update --install' signs the app with '${identity}'."
echo "Grant App Management (and any other permission) once more after that install; later updates keep it."
