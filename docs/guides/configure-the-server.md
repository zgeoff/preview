# Configure the server

The server reads one YAML file when it starts, so restart it after each change. Copy a whole config
from [Run stickybeak with Docker](./run-with-docker.md#write-the-config) or
[Run stickybeak with impz](./run-with-impz.md#write-the-config), and change it with the sections
below. A server that refuses its config names each key to fix. Find every key and its default in
[the config schema](../../services/server/src/config/parse-server-config.ts).

## Allow repos

Name each repo under `repos`, or use `<owner>/*` for every repo of an owner that the GitHub App is
installed on:

```yaml
repos:
  - name: acme/*
  - name: acme/greenhouse
    secrets: [mail]
```

- For a repo that both entries match, the server uses the exact name alone. Here only
  `acme/greenhouse` gets the secret.
- **Removing a repo ends its previews and loses their data.** The server ends them when it next
  starts, and then deletes their machines. When a deletion fails, the server tries again every few
  minutes. A repo that `<owner>/*` still matches keeps its previews.
- When you rename a repo on GitHub, change its name here too. Another repo that takes the old name,
  and that the App can reach, gets the secrets that you still list under that name.

## Change how long previews last

```yaml
# a preview of a branch or a tag ends after this time. A caller can ask for another, up to the cap
expiry:
  default: 24h
  cap: 7d

# a preview that nobody uses for this long goes to sleep
idleAfter: 30m
```

These are the defaults. A pull request's preview has no expiry, and ends when the pull request
closes.

## Give someone access

Give each person or agent a token of their own, so you can take one away. Generate each token as
below, because someone who reads the config could guess a short one from its hash. The last line
prints the SHA-256:

```sh
TOKEN="$(openssl rand -hex 32)"
printf '%s\n' "$TOKEN"
printf %s "$TOKEN" | sha256sum
```

Add the hash to the config, and give the token to its owner:

```yaml
tokens:
  - name: me
    sha256: <token_sha256>
  - name: review-agent
    sha256: <agent_token_sha256>
```

Each token can do everything on every preview, commands included. A preview's link needs no token:
whoever can reach the server and has the link can open the preview and read its build log. Keep the
server on a private network.
