# Release stickybeak

A merge to `main` can release one version of stickybeak: the packages `@stickybeak/server` and
`@stickybeak/cli` on npm, the images `ghcr.io/zgeoff/stickybeak` and
`ghcr.io/zgeoff/stickybeak-machine`, and a `release.json` on the GitHub release. The release jobs in
`.github/workflows/main.yml` run only while the repo variable `RELEASE_ENABLED` is `true`. Use this
runbook to turn releases on, and when a release stops halfway. Both images are amd64 only.

## How a release happens

1. A push to `main` with a `feat`, a `fix` or a breaking change opens or updates the release pull
   request, which the release job merges once its checks pass. Below 1.0.0, a breaking change bumps
   the minor version.
2. The run of that merge tags `v<version>`.
3. The same run pushes both images under the version, and then attaches `release.json`. When you
   find `release.json`, both images are there.
4. The same run publishes both packages to npm, after the images.

## Turn releases on

Do these steps in order, as the repo's owner. You publish version `0.0.1` by hand, and CI makes each
release after it. npm drops a trusted publisher that publishes nothing for 2 days, so run step 4
only when CI can make its first release within 2 days. If a publisher expires, replace it, as
[When a release stops halfway](#when-a-release-stops-halfway) shows.

1. Install the release GitHub App on the repo.
2. Create the `release` environment, which admits `main` alone, and give the release job the App's
   client ID and private key:

   ```sh
   gh api -X PUT repos/zgeoff/stickybeak/environments/release --input - <<'JSON'
   { "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
   JSON
   gh api -X POST repos/zgeoff/stickybeak/environments/release/deployment-branch-policies \
     -f name=main -f type=branch
   gh variable set RELEASE_APP_ID -R zgeoff/stickybeak --body <client_id>
   gh secret set RELEASE_APP_PRIVATE_KEY -R zgeoff/stickybeak --env release < <private_key_file>
   ```

3. Publish `0.0.1` of both packages by hand, from a clean checkout of `main`:

   ```sh
   bun install
   TARBALLS=/tmp/stickybeak-tarballs bun run ci:release:pack
   npm login
   npm publish /tmp/stickybeak-tarballs/apps/cli/*.tgz --access public
   npm publish /tmp/stickybeak-tarballs/services/server/*.tgz --access public
   ```

   You need to belong to an npm org for the `@stickybeak` scope. Expect
   `npm view @stickybeak/server version` to print `0.0.1`.

4. Trust `main.yml` to publish each package, with npm 11.15.0 or later:

   ```sh
   npm trust github @stickybeak/cli --repo zgeoff/stickybeak --file main.yml --env release \
     --allow-publish
   npm trust github @stickybeak/server --repo zgeoff/stickybeak --file main.yml --env release \
     --allow-publish
   ```

5. Turn the release jobs on:

   ```sh
   gh variable set RELEASE_ENABLED -R zgeoff/stickybeak --body true
   ```

   The next push to `main` opens the release pull request, because `main` holds features that no
   release has.

6. After CI's first release, make the two packages `stickybeak` and `stickybeak-machine` public in
   each package's settings on GitHub. GitHub creates each one private. Expect
   `docker pull ghcr.io/zgeoff/stickybeak:<version>` to work after `docker logout ghcr.io`.

## When a release stops halfway

Rerun jobs rather than building or uploading anything by hand. A rerun keeps each image that the
registry already holds under the version and that was built from the release's commit, so no
published digest changes.

- **A job of the release run failed,** such as `publish`, or `release-images` because a base
  registry was down: fix the cause, and rerun the failed jobs of that run.
- **`release-images` says that a tag holds no `release.json`:** the run of the release merge was
  replaced in the queue, cancelled, or failed before it tagged, and a later run made the tag. Images
  and packages ship only from the run of the tagged commit, so rerun all jobs of that commit's run
  of `main.yml`:

  ```sh
  gh run list -R zgeoff/stickybeak --workflow main.yml --commit "$(git rev-parse 'v<version>^{commit}')"
  gh run rerun <run_id> -R zgeoff/stickybeak
  ```

  GitHub refuses a rerun of a run older than 30 days. When it refuses, or when the commit has no
  run, ship the next release.

- **`release-images` says that an image is published from another commit:** someone pushed that
  version by hand, or the tag moved. The job leaves the image alone and attaches no `release.json`.
  Delete that version of the package on GitHub, and rerun the failed job. A host that already pulled
  it keeps the other build until you move it to the released digest.
- **The release pull request stays open:** its checks failed, or ran longer than the release job
  waits. Fix a failed check. The next push run tries the merge again.
- **`publish` fails with `ENEEDAUTH`:** the trusted publisher expired or names another workflow or
  environment. npm can't change or recreate a publisher while the old one exists. For each of
  `@stickybeak/cli` and `@stickybeak/server`, find its publisher's ID and revoke it:

  ```sh
  npm trust list <package>
  npm trust revoke <package> --id=<trust_id>
  ```

  Then run step 4 of [Turn releases on](#turn-releases-on) again, and rerun the failed jobs.
