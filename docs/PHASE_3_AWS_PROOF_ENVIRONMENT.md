# NexaFilm Phase 3 — AWS byte-cap proof environment

**Status:** Template prepared; AWS stack is not deployed.  
**Target region:** Mumbai (`ap-south-1`).  
**Data allowed:** tiny synthetic boundary-test objects only.

## What the stack creates

- One private S3 bucket with Block Public Access, bucket-owner-enforced ownership, default SSE-S3 encryption, versioning and a TLS-only bucket policy.
- A temporary IAM role trusted by one exact same-account role/user ARN and a unique external ID.
- Permissions restricted to listing and managing objects below `proof/`; no IAM, bucket-policy, ACL, public-access or out-of-prefix permissions.
- Lifecycle rules to abort incomplete multipart uploads after 1 day and expire current proof objects/noncurrent versions after 3 days.

No presigned URLs, upload endpoints, app secrets, Vercel variables, databases, workers, Mux resources or production integration are created. The template does not upload bytes.

## Prerequisites

Use an AWS account where you are authorized to create CloudFormation, S3 and IAM resources. Supply the exact ARN of a dedicated test IAM role or user that will assume the proof role. Prefer a dedicated role, not the root user. Generate a unique external ID of 20–128 characters and keep it out of source control.

First validate the template:

```bash
aws cloudformation validate-template \
  --template-body file://infra/aws/phase3-bytecap-proof.yaml \
  --region ap-south-1
```

Deploy the stack (the external ID is hidden from terminal prompt input; the parameter is also marked NoEcho):

```bash
export NEXAFILM_TRUSTED_PRINCIPAL_ARN='arn:aws:iam::123456789012:role/your-dedicated-proof-deployer'
read -rsp 'External ID: ' NEXAFILM_PROOF_EXTERNAL_ID; echo

aws cloudformation deploy \
  --template-file infra/aws/phase3-bytecap-proof.yaml \
  --stack-name nexafilm-phase3-bytecap-proof \
  --region ap-south-1 \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    TrustedPrincipalArn="$NEXAFILM_TRUSTED_PRINCIPAL_ARN" \
    ProofExternalId="$NEXAFILM_PROOF_EXTERNAL_ID"
```

Read stack outputs:

```bash
aws cloudformation describe-stacks \
  --stack-name nexafilm-phase3-bytecap-proof \
  --region ap-south-1 \
  --query 'Stacks[0].Outputs'

export PROOF_BUCKET="$(aws cloudformation describe-stacks \
  --stack-name nexafilm-phase3-bytecap-proof \
  --region ap-south-1 \
  --query "Stacks[0].Outputs[?OutputKey=='ProofBucketName'].OutputValue" \
  --output text)"
```

Before testing, verify the bucket's Public Access Block, encryption, versioning and lifecycle, and inspect the effective role policy. Use only keys under `proof/`. Never place real creator media in this bucket.

## Proof tests

After the stack is independently checked, execute the test matrix in `docs/PHASE_3_HARD_BYTE_CAP_FEASIBILITY.md`:

- S3 multipart: 8 MiB exact-size, one byte under/over, missing/altered Content-Length, alternate framing, replay, expiry, unplanned part and abort.
- S3 POST policy: exact-size, one byte under/over, expiry and key/form tampering.
- Observe provider-side part/object state as well as HTTP responses. A completion-time rejection is not a hard-cap pass.

Do not connect this bucket to NexaFilm or issue application upload capabilities while this proof is pending.

## Cleanup

Lifecycle cleanup is asynchronous. Before deleting the CloudFormation stack, delete all versions and delete markers and abort remaining multipart uploads. For this small proof-only bucket, the following commands cover the first CLI page; if more than 1,000 entries exist, use CLI continuation markers or SDK paginators.

```bash
for collection in Versions DeleteMarkers; do
  aws s3api list-object-versions \
    --bucket "$PROOF_BUCKET" --prefix proof/ --region ap-south-1 \
    --query "$collection[].[Key,VersionId]" --output text |
  while IFS=$'\\t' read -r key version_id; do
    [ -n "$key" ] && [ -n "$version_id" ] || continue
    aws s3api delete-object --bucket "$PROOF_BUCKET" \
      --key "$key" --version-id "$version_id" --region ap-south-1
  done
done

aws s3api list-multipart-uploads \
  --bucket "$PROOF_BUCKET" --prefix proof/ --region ap-south-1 \
  --query 'Uploads[].[Key,UploadId]' --output text |
while IFS=$'\\t' read -r key upload_id; do
  [ -n "$key" ] && [ -n "$upload_id" ] || continue
  aws s3api abort-multipart-upload --bucket "$PROOF_BUCKET" \
    --key "$key" --upload-id "$upload_id" --region ap-south-1
done

aws cloudformation delete-stack \
  --stack-name nexafilm-phase3-bytecap-proof \
  --region ap-south-1
aws cloudformation wait stack-delete-complete \
  --stack-name nexafilm-phase3-bytecap-proof \
  --region ap-south-1
```

CloudFormation cannot delete a non-empty S3 bucket. Confirm the stack is gone before recording cleanup PASS.

## Important limitation

This template creates the isolated test boundary only. It does not prove provider-edge byte enforcement. The hard-byte-cap gate remains **NOT PASSED** until browser and hostile raw HTTP tests demonstrate that excess bytes are rejected before acceptance/persistence.
