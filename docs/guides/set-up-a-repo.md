# Set up a repo for previews

Commit one Compose file to a repo, and each branch or tag that has the file can run as a preview.
The server runs the file as it stands at the commit it deploys, so you preview a change to the stack
in the branch that makes it.

## Before you start

- A running stickybeak server, on [Docker](./run-with-docker.md) or on [impz](./run-with-impz.md).
- The repo's name, or `<owner>/*`, under `repos` in the
  [server's config](./configure-the-server.md#allow-repos).
- The server's [GitHub App](./github-app.md), installed on the repo.

## Commit the Compose file

1. Save this as `preview/compose.yaml`. It is for a repo with a Dockerfile at its root, whose app
   listens on port 3000 and answers `/health`. Change those to match your app:

   ```yaml
   x-preview:
     port: 8080 # the port that the preview's URL reaches. The default is 8080
     health: /health # the server asks this path whether the app works. The default is /

   services:
     web:
       build: { context: .. }
       ports: ['8080:3000']
       environment:
         PUBLIC_URL: ${PREVIEW_URL}
   ```

   - **Publish the app on `x-preview.port`.** Make it listen on `0.0.0.0` inside its container. An
     app that listens on `127.0.0.1` alone never passes its health check.
   - **Answer the health path with a 2xx or 3xx status** within 2 minutes of the build. The server
     sends a `GET` and follows no redirect.
   - **Use `PREVIEW_URL` wherever the app needs its own address,** such as in a sign-in redirect. It
     has no trailing slash, and it stays the same for the preview's life.
   - **Use `PREVIEW_COMMIT` for the full SHA of the commit,** because the files arrive with no
     `.git` folder.

2. Push the file, and make the first preview:

   ```sh
   stickybeak create <owner>/<repo> --ref <branch>
   ```

   Expect: a `previewID`.

3. Wait for its deploy:

   ```sh
   stickybeak wait <preview_id>
   ```

   Expect: `"status":"ready"`. If the status is `failed`, read `failure.message` and the build log
   from `stickybeak logs <preview_id>`.

An open pull request gets a comment with its preview's link when its branch is in the repo itself
and its newest commit has the file. The preview deploys when someone first opens the link. If you
end it, you get a new one when someone pushes a new commit that still has the file, or closes and
reopens the pull request. A preview you create stays on its commit when the branch moves: run
`stickybeak redeploy <preview_id> --ref <branch>` to move it.

## Know what the stack gets

- **The stack gets the commit's files,** without submodules or anything that `.gitattributes` marks
  `export-ignore`. A Git LFS file arrives as its pointer, unless the repo's settings include LFS
  objects in archives.
- **Each deploy starts with the stack's own volumes empty,** so seed the data when the stack starts.
  A sleep keeps the volumes. The server never empties a volume that you mark `external`.

## Use a secret

The operator gives a repo its secrets in the server's config and names each one's variable. Ask the
operator for the names: the Compose file can't request a secret.

On Docker the variable holds the value. On impz it holds a placeholder, and impz adds the value to
requests that go through its proxy to the hosts the operator named. For a file that works on both,
pass the proxy and its certificate to each service that uses the secret, and check that the app's
HTTP client reads these variables:

```yaml
services:
  web:
    environment:
      MAIL_API_KEY: ${MAIL_API_KEY:-}
      HTTPS_PROXY: ${HTTPS_PROXY:-}
      NO_PROXY: ${NO_PROXY:-}
      SSL_CERT_FILE: ${SSL_CERT_FILE:+/etc/preview/ca.pem}
      NODE_EXTRA_CA_CERTS: ${SSL_CERT_FILE:+/etc/preview/ca.pem} # these 2 are for Node
      NODE_USE_ENV_PROXY: ${NODE_USE_ENV_PROXY:-}
    volumes:
      - ${SSL_CERT_FILE:-/dev/null}:/etc/preview/ca.pem:ro
```
