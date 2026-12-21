# Continuous deployment to EC2

GitHub Actions (`.github/workflows/ci-cd.yml`) runs on every push and pull request: typecheck, unit tests, smoke test and a Docker build. Each push to `main` that passes then deploys to instance `i-06eadc035379de276`:

1. GitHub assumes an IAM role through OIDC. No AWS keys or SSH keys are stored in GitHub.
2. The workflow uploads `git archive` of the commit to `s3://BUCKET/reyou-care/<sha>.tar.gz`.
3. SSM Run Command runs `deploy/fetch-and-upgrade.sh` on the host. It downloads and verifies the bundle, then runs `deploy/upgrade.sh`.
4. `upgrade.sh` builds `reyou-care:<sha>` (tests run inside the build), swaps it in as `reyou-care:pilot`, restarts the service and checks it:
   - `/health` returns 200.
   - While `MODE=dry` and `KILL_SWITCH=on`, `POST /webhook` returns 503 and `GET /review` returns 404.
5. If any check fails, the previous image and files are restored automatically and the job fails.

CD never edits `/etc/reyou-care/pilot.conf`, the data under `/srv/reyou-care`, or the secret. Mode and flag changes stay manual, as in README.md.

The deploy job is skipped until the `AWS_DEPLOY_ROLE_ARN` repository variable exists. If a deploy runs before bootstrap, it stops with "Not bootstrapped" and changes nothing.

## One-time AWS setup

Values for this pilot. The GitHub OIDC provider already exists in this account, so skip creating it.

```sh
REGION=us-east-1
ACCOUNT_ID=183631313965
BUCKET=reyou-care-deploy-183631313965
INSTANCE_ROLE=CodeDeployEC2_IAM   # shared with paca_software (i-091913e11d63bf004); see AWS.md
```

Read-only checks:

```sh
aws sts get-caller-identity --profile pacayang
aws ec2 describe-instances --instance-ids i-06eadc035379de276 --profile pacayang \
  --query 'Reservations[0].Instances[0].{AZ:Placement.AvailabilityZone,Profile:IamInstanceProfile.Arn,SGs:SecurityGroups,State:State.Name}'
aws ssm describe-instance-information --profile pacayang --region REGION \
  --filters Key=InstanceIds,Values=i-06eadc035379de276   # must show PingStatus Online
aws iam list-open-id-connect-providers --profile pacayang
```

Create the resources:

```sh
fill(){ sed -e "s/REGION/$REGION/g; s/ACCOUNT_ID/$ACCOUNT_ID/g; s/BUCKET/$BUCKET/g" "$1"; }

# GitHub OIDC provider (skip if it already exists)
aws iam create-open-id-connect-provider --profile pacayang \
  --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com

# Deploy role assumed by the workflow (main branch only)
aws iam create-role --profile pacayang --role-name reyou-care-github-deploy \
  --assume-role-policy-document "$(fill deploy/iam/github-oidc-trust.json)"
aws iam put-role-policy --profile pacayang --role-name reyou-care-github-deploy \
  --policy-name deploy --policy-document "$(fill deploy/iam/github-deploy-policy.json)"

# Private artifact bucket. Omit --create-bucket-configuration in us-east-1.
aws s3api create-bucket --profile pacayang --bucket "$BUCKET" --region "$REGION" \
  --create-bucket-configuration LocationConstraint="$REGION"
aws s3api put-public-access-block --profile pacayang --bucket "$BUCKET" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-lifecycle-configuration --profile pacayang --bucket "$BUCKET" --lifecycle-configuration \
  '{"Rules":[{"ID":"expire-releases","Status":"Enabled","Filter":{"Prefix":"reyou-care/"},"Expiration":{"Days":30}}]}'

# Instance role: SSM agent access and release download (in addition to the scoped secret read from AWS.md)
aws iam attach-role-policy --profile pacayang --role-name "$INSTANCE_ROLE" \
  --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
aws iam put-role-policy --profile pacayang --role-name "$INSTANCE_ROLE" \
  --policy-name reyou-care-release-read --policy-document "$(fill deploy/iam/instance-deploy-policy.json)"

# GitHub repository variables (none are secret)
gh variable set AWS_REGION --body "$REGION"
gh variable set AWS_DEPLOY_ROLE_ARN --body "arn:aws:iam::$ACCOUNT_ID:role/reyou-care-github-deploy"
gh variable set DEPLOY_BUCKET --body "$BUCKET"
gh variable set INSTANCE_ID --body i-06eadc035379de276
```

The host needs outbound HTTPS to SSM and S3, or VPC endpoints for both.

## One-time bootstrap (first install)

First complete the AWS.md prerequisites on the host: Docker, Python 3, AWS CLI v2, the encrypted EBS volume mounted at `/srv/reyou-care`, the secret and IMDS blocking.

On paca_meta_SEO, as of 2026-12-21:
- Docker CE is installed from Docker's official repository.
- The IMDS hop limit is 1, with IMDSv2 required.
- `deploy/reyou-care-imds-block.service` is installed and enabled. It adds a DOCKER-USER rule that drops container traffic to 169.254.169.254. Keep it enabled, and never run the pilot with `--network host`.
- The encrypted data volume `vol-0fd15764314b26c84` (label `reyou-care-data`) is mounted at `/srv/reyou-care`. It's in fstab by UUID with `nofail`, owned by 1000:1000 with mode 700.
- The pilot secret is `reyou-care-pilot`, a dedicated secret. Don't use the broader `REYOU-care` secret. It holds `OPENAI_API_KEY`, `COMMS_TOKEN` and a generated `REVIEW_KEY`. Add `WEBHOOK_SECRET` from the Commslayer webhook settings before installing. `CodeDeployEC2_IAM` can read only this secret, via the inline policy `reyou-care-secret-read` (`deploy/iam/instance-secret-policy.json`).

Then:

```sh
# On your Mac
git archive --format=tar.gz -o /tmp/reyou-care.tar.gz HEAD
aws s3 cp /tmp/reyou-care.tar.gz "s3://$BUCKET/reyou-care/bootstrap.tar.gz" --profile pacayang
aws ssm start-session --target i-06eadc035379de276 --profile pacayang --region "$REGION"
# Fallback if Session Manager is unavailable: ssh -i ~/Documents/Pacagen/AWS/<key>.pem <user>@<host>

# On the host
sudo install -d -m 0700 /root/reyou-care-bootstrap
cd /root/reyou-care-bootstrap
sudo aws s3 cp "s3://BUCKET/reyou-care/bootstrap.tar.gz" - --region REGION | sudo tar -xz
sudo bash pilot.sh check
sudo env AWS_REGION=REGION CARE_SECRET_ARN=ARN bash pilot.sh install
```

After that, every merge to `main` deploys automatically. `/opt/reyou-care/CURRENT` shows the deployed commit.

## Rollback

- **Preferred:** revert the commit on `main` and push. CD deploys the revert.
- **On the host:** `sudo docker tag reyou-care:previous reyou-care:pilot && sudo systemctl restart reyou-care`.
- **Emergency stop:** `sudo systemctl disable --now reyou-care`. Pause webhook delivery first if it was activated. Preserve the disk.
