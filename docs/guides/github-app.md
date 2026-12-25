# Create the GitHub App

The server signs in to GitHub as an App that you own. Follow these steps once, then install the App
on each repo that gets previews.

You can create the App now, but the server refuses to start until it has an adapter for a machine
host. Find the rest of the config in the [service design](../design/previews/service.md#contracts).

## Create the App

1. On GitHub, open **Settings**, then **Developer settings**, then **GitHub Apps**. For an App that
   an organization owns, start from the organization's settings.
2. Select **New GitHub App**.
3. Enter a name and a homepage URL. The server reads neither.
4. To let GitHub tell the server about a change at once, select **Active** under **Webhook**. Enter
   the public URL that reaches the webhook's listener, ending in `/webhook`, and a random secret.
   Keep the secret for the last step of [Configure the server](#configure-the-server). Without a
   webhook, clear **Active**.
5. Under **Repository permissions**, set these and no others:

   | Permission    | Access         |
   | ------------- | -------------- |
   | Contents      | Read-only      |
   | Pull requests | Read and write |
   | Metadata      | Read-only      |

6. With a webhook, select **Pull request** under **Subscribe to events**.
7. Select **Create GitHub App**.

## Install it on a repo

1. On the App's page, note the **Client ID**.
2. Under **Private keys**, select **Generate a private key**. GitHub downloads a `.pem` file.
3. Move the file to the computer that runs the server, outside any repo, and let only the server's
   user read it.
4. Open **Install App**, and install the App on the account that owns the repos. Choose the repos,
   or all of them.

## Configure the server

1. In the server's config file, set the `github` section:

   ```yaml
   github:
     appClientID: <client_id>
     appKeyFile: <path_to_pem_file>
   ```

2. Allow each repo under `repos`, by name, or as `<owner>/*` for every repo of an owner that the App
   is installed on.
3. With a webhook, write its secret to a file that only the server's user can read, and add the
   listener under `github`:

   ```yaml
   github:
     webhook:
       listen: 127.0.0.1:8418
       secretFile: <path_to_secret_file>
   ```

The webhook's listener serves `POST /webhook` alone, so you can make it public while the API stays
private.

Once it runs, the server reads each repo's pull requests every minute, or every 5 minutes with a
webhook. To change the interval, set `github.pollEvery`, such as `2m`.
