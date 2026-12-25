// A config that the server takes, with the one token `test-token`.
export function buildConfigText(databasePath: string): string {
  const sha256 = new Bun.CryptoHasher('sha256').update('test-token').digest('hex');

  return `
apiListen: 127.0.0.1:0
publicURL: http://127.0.0.1:8417
databasePath: ${databasePath}
tokens:
  - name: test
    sha256: ${sha256}
repos:
  - name: acme/greenhouse
github:
  appClientID: Iv23example
  appKeyFile: /run/secrets/app-key
machines:
  kind: impz
  url: https://impz.test
  tokenFile: /run/secrets/impz-token
  project: previews
  image: preview
`;
}
