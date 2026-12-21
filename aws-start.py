"""Run on a dedicated EC2 Docker host using its instance role."""
import json
import os
import subprocess
import sys

def launch():
    raw = subprocess.check_output([
        "aws", "secretsmanager", "get-secret-value", "--secret-id",
        os.environ["CARE_SECRET_ARN"], "--region", os.environ["AWS_REGION"],
        "--query", "SecretString", "--output", "text", "--no-cli-pager"
    ])
    values = json.loads(raw)
    required = {"OPENAI_API_KEY", "COMMS_TOKEN", "WEBHOOK_SECRET"}
    optional = {"REVIEW_KEY", "SHOPIFY_TOKEN", "SEAL_TOKEN"}
    if not isinstance(values, dict) or set(values) - required - optional:
        sys.exit("Unexpected secret fields")
    if not required.issubset(values) or not all(isinstance(v,str) and v.strip() for v in values.values()):
        sys.exit("Missing or invalid credentials")
    config = {"MODE":"dry","KILL_SWITCH":"on","NATIVE_AI_EXCLUDED":"no",
              "OPENAI_MODEL":"gpt-5-mini","INBOX_ID":"22164"}
    for name in config:
        config[name] = os.getenv(name,config[name])
    if config["MODE"] == "review" and len(values.get("REVIEW_KEY","")) < 32:
        sys.exit("Missing review key")
    args = ["docker","run","--rm","--name","reyou-care","--init",
            "--cap-drop=ALL","--security-opt=no-new-privileges","--read-only",
            "--publish","127.0.0.1:8080:8080","--mount",
            "type=bind,source=/srv/reyou-care,target=/data"]
    if os.getenv("SHOPIFY_DOMAIN"):
        config["SHOPIFY_DOMAIN"] = os.environ["SHOPIFY_DOMAIN"]
        config["MATCH_FILE"] = "/matches.json"
        args.extend(["--mount","type=bind,source=/etc/reyou-care/matches.json,target=/matches.json,readonly"])
    for name in sorted(set(values)|set(config)):
        args.extend(["--env",name])
    os.execvpe("docker",args+["reyou-care:pilot"],dict(os.environ,**values,**config))

if __name__ == "__main__":
    launch()
