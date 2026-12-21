# AWS pilot handoff

Please confirm which AWS team and region can host one always-on container with persistent local storage. If you already have a private EC2 Docker host with an HTTPS reverse proxy, the included launcher can use it. Otherwise confirm the preferred platform before provisioning. This package creates no AWS resources.

## Infrastructure

Use a Linux EC2 instance with systemd, Python 3, AWS CLI v2, Docker at /usr/bin/docker and an encrypted EBS filesystem mounted persistently at /srv/reyou-care. Ensure the mount is available before launch. Use one replica. Do not place SQLite WAL on EFS or ephemeral storage. Limit administrators with host or Docker access because they can inspect container variables. Block container access to instance metadata. Use private management access and outbound HTTPS for Secrets Manager, Commslayer, OpenAI and any enabled commerce APIs.

The host may be shared with other workloads. The pilot runs on the shared instance paca_meta_SEO (i-06eadc035379de276, us-east-1, Ubuntu 24.04). On a shared host:

- Keep pilot data on its own encrypted EBS volume mounted at /srv/reyou-care, never on the shared root volume. Add it to /etc/fstab with nofail so the other workloads still boot if it is missing. The systemd unit will not start without the mount.
- The container publishes only on 127.0.0.1:8080. Confirm no other service on the host uses port 8080, and never open 8080 in the security group. Route POST /webhook through the host's existing HTTPS proxy.
- Everyone with root or Docker access to the host can read the pilot's secrets from the container environment. Treat the other workloads' administrators as pilot administrators.
- Block the pilot container from instance metadata. If no other container on the host needs IMDS, set the hop limit to 1. Otherwise add a DOCKER-USER firewall rule for the pilot container.
- Prefer Session Manager for management access and restrict SSH to administrator addresses.
- Name everything reyou-care (image, container, unit, /opt and /etc paths) so it never collides with other workloads. CD prunes only reyou-care images.

The instance role may be shared. The pilot uses CodeDeployEC2_IAM, which paca_software (i-091913e11d63bf004) also uses. Add AmazonSSMManagedInstanceCore, s3:GetObject on the release bundle prefix (see DEPLOY.md), secretsmanager:GetSecretValue on only the pilot secret, and kms:Decrypt on the applicable customer-managed key if required. Every instance with the shared role can then read the pilot secret. Review who can log in to those instances and rotate the secret if that set changes. Store a JSON object in AWS Secrets Manager containing OPENAI_API_KEY, COMMS_TOKEN, WEBHOOK_SECRET and an independent REVIEW_KEY of at least 32 random characters. Optional SHOPIFY_TOKEN and SEAL_TOKEN. Keep values out of shell history, files and chat. Restart after rotation.

Expose only POST /webhook via the company's HTTPS gateway and on-host proxy to 127.0.0.1:8080. Preserve signature headers and raw body. Staff paths /review, /review.js and /queue including its children require private SSO routing. Keep /health internal. No public instance port 8080.

## Installation for the AWS operator

From the extracted bundle on the host, after checking the data mount is dedicated and empty, run as administrator.

```sh
mountpoint -q /srv/reyou-care || exit 1
chown 1000:1000 /srv/reyou-care
chmod 700 /srv/reyou-care
docker build -t reyou-care:pilot .
install -d /opt/reyou-care /etc/reyou-care
install -m 0644 aws-start.py /opt/reyou-care/
install -m 0644 reyou-care.service /etc/systemd/system/
```

Create /etc/reyou-care/pilot.conf with nonsecret settings. Replace the two placeholders. Use an isolated inbox ID for the pilot.

```ini
AWS_REGION=REPLACE_REGION
CARE_SECRET_ARN=REPLACE_SECRET_ARN
INBOX_ID=22164
MODE=dry
NATIVE_AI_EXCLUDED=no
KILL_SWITCH=on
```

Run systemctl daemon-reload then systemctl enable --now reyou-care. Check curl -f http://127.0.0.1:8080/health. Intake intentionally returns 503 until enabled. Follow README.md for pilot and handoff. Change flags only after verifying native AI exclusion. Run systemctl restart reyou-care after edits. To inspect the dry queue use docker exec -u node reyou-care node service.ts list. Emergency stop with systemctl stop reyou-care and pause webhook delivery. No live deployment has been tested.

References include [AWS secret retrieval](https://docs.aws.amazon.com/secretsmanager/latest/userguide/retrieving-secrets_cli.html) and [EBS encryption](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-encryption.html).
