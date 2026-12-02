# Phase 3 — AWS proof environment administrator request

**Status:** awaiting organization management-account authorization  
**Prepared:** 2026-12-02  
**Purpose:** request a decision on a tightly scoped, disposable AWS environment for provider-edge upload byte-cap proof only.

## Read-only findings

- Connected AWS member account suffix: `0159`.
- AWS Organizations management account suffix: `0817`; the connected account is **not** the management account.
- Organization ID: `o-zhp3sy84cu`.
- Active role: `AccountFullAccessRole`, with AWS-managed `AdministratorAccess`, no inline role policies and no permissions boundary.
- IAM policy simulation reports `explicitDeny` for `cloudformation:CreateStack` and `s3:CreateBucket`.
- An AWS API denial explicitly identifies an Organizations service control policy as the blocker: `arn:aws:organizations::714437050817:policy/o-zhp3sy84cu/service_control_policy/p-emxegzdk`.
- The connected member-account role cannot inspect the SCP or its attachment path; `organizations:ListParents` and `organizations:ListPoliciesForTarget` are denied. The policy document and whether the denial is attached at the root, OU or account remain unverified.

## Decision requested from the management-account administrator

Please inspect SCP `p-emxegzdk` and confirm whether an authorized, isolated proof environment can be provided. Preferred outcome is a separate disposable account / approved OU with a narrowly defined resource allow-list. A policy exception should be considered only by the policy owner after reviewing the exact test scope.

Please reply with one of these decisions:

1. **Approved:** provide the isolated account/OU, permitted AWS region, allowed CloudFormation resource types and actions, S3 constraints, IAM role/PassRole boundaries, expiry/decommission window and any spend ceiling.
2. **Conditionally approved:** specify the precise limits and prerequisites that must be met before any deployment.
3. **Not approved:** no AWS deployment; continue with a non-AWS provider-edge proof or gateway-based approach.

## Safety boundary

This request does **not** ask to remove or weaken an organization-wide SCP, bypass policy enforcement, assume another principal to evade controls, or create resources immediately. No AWS resources, buckets, roles, secrets, uploads or paid services have been created or enabled by this investigation. Implementation begins only after explicit authorization and a separately scoped approval for the exact deployment.

## Suggested message

**Subject:** NexaFilm Phase 3 — request for isolated AWS proof environment approval

Hello,

We are preparing a narrowly scoped NexaFilm Phase 3 provider-edge byte-cap proof. Our connected AWS account (ending 0159) is a member account in Organization `o-zhp3sy84cu`; the management account ends 0817. The current role has AdministratorAccess, but AWS reports an explicit SCP denial for CloudFormation stack creation and S3 bucket creation. The denial response references SCP `p-emxegzdk`.

Could you please inspect that SCP and confirm whether an isolated disposable AWS account or approved OU can be authorized for this proof? We will provide the exact CloudFormation resource list, region, IAM boundaries, cost ceiling and teardown plan for approval before making any change.

We are not requesting an organization-wide policy change or permission to bypass current controls. If an isolated environment is not permitted, we will keep AWS provider proof blocked and pursue the non-AWS alternative.

Thank you.
