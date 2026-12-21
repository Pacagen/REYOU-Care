# RE:YOU Care AI · AWS handoff

Extract this ZIP into a dedicated private folder and open that folder in your team's Codex. Use your team's existing AWS session. Lan does not need AWS access on her Mac.

## Paste into Codex

> Deploy the enclosed RE:YOU Care AI pilot in our approved AWS environment. Read START-HERE.md, AWS.md, Dockerfile, pilot.sh, aws-start.py, service.ts and README.md first. Run the local checks. Verify AWS identity, region and available infrastructure with read-only commands. Follow our deployment and change controls. Use existing infrastructure where possible. Confirm the target and any new spending with the operator before provisioning. Never display secret values. Prepare a dedicated single-instance deployment using the instructions below or our equivalent. Keep MODE=dry, KILL_SWITCH=on and NATIVE_AI_EXCLUDED=no. Do not enable the webhook, change Commslayer settings, enable review or process customer data. Confirm the three expected HTTP responses. Report the deployment location, planned webhook URL, tests, remaining prerequisites and rollback command. Stop before live activation.

## First installation

1. In the extracted folder run `bash pilot.sh test` on a development machine with Node 24.12+ and npm. This replaces node_modules in that folder. It uses simulated credentials. Docker runs the same checks during build.
2. Follow the infrastructure section in AWS.md. The installer assumes a dedicated EC2 Linux Docker host, systemd, a local HTTPS proxy, and a separate mounted encrypted EBS volume at /srv/reyou-care. Verify the mount is correct and empty before setting UID/GID 1000 and mode 0700. The script does not provision cloud resources, certificates, DNS or secrets.
3. Arrange a project secret with the fields in AWS.md. The host role reads it at startup. Use a disabled webhook configuration to obtain its signing secret if available. If provisioning is incomplete, stop at preflight. Do not use real customer traffic for tests.
4. On that host use the following **instead of the manual installation commands** in AWS.md. Replace REGION and ARN with nonsecret identifiers.

```sh
sudo bash pilot.sh check
sudo env AWS_REGION=REGION CARE_SECRET_ARN=ARN bash pilot.sh install
```

The first-install script refuses existing deployments. It builds the image, installs a systemd service, starts it with intake blocked and checks local GET /health (200), POST /webhook (503) and GET /review (404). These establish disabled startup only. If anything fails after installation, inspect the unit and resolve the failure before restarting. Do not delete existing data or rerun the installer over a deployment.

**Rollback** — Run `sudo systemctl disable --now reyou-care`. Preserve the disk. Remove any pilot-only routing. If the webhook was subsequently activated, pause it first.

**Continuous deployment** — After the first installation, pushes to main are tested and deployed automatically through GitHub Actions and SSM. See DEPLOY.md for the one-time AWS setup.

**Next gate** — Coordinate a controlled inbox excluded from native AI with support before live dry-run. Follow README.md. Review requires separate approval. The service never sends customer replies or modifies orders. The queue is external to protect human drafts.
