# Review read approval requests

Version **1.0.0** · Drafts for signature routing

Use the [v1.0.0 READ package](review-read-decision-package.md) for the exact proposed value linked beside each decision. Each link incorporates that complete record, including its compatibility and conditions. Use the [producer evidence and acceptance plan](review-producer-acceptance-plan.md) for evidence IDs. RI requests are separate decisions under the [existing RI request package](review-owner-approval-requests.md) and [RI closure matrix](review-ri-decision-closure-matrix.md). Return an individual accept, reject or request-revision disposition for each ID. Record exact selected terms, version and immutable reference, signer name and role, signature date, concurrence, evidence link, effective date and limitations in a durable approval record. Named signers and evidence links are currently outstanding.

## Review

**Required signer** — Review owner. **Version** — READ 1.0.0 and the pinned RI records for separate concurrence.

**Approve these exact terms**

- [READ-01 — Queue response contract](review-read-decision-package.md#read-01--queue-response-contract)
- [READ-02 — Canonical UUID and bookmark migration](review-read-decision-package.md#read-02--canonical-uuid-and-bookmark-migration)
- [READ-03 — History and audit disclosure](review-read-decision-package.md#read-03--history-and-audit-disclosure)
- [READ-04 — Supported queue filters](review-read-decision-package.md#read-04--supported-queue-filters)
- [READ-05 — Queue ordering](review-read-decision-package.md#read-05--queue-ordering)
- [READ-06 — Page limits](review-read-decision-package.md#read-06--page-limits)
- [READ-07 — Offset versus cursor pagination](review-read-decision-package.md#read-07--offset-versus-cursor-pagination)
- [READ-09 — Error envelope and precedence](review-read-decision-package.md#read-09--error-envelope-and-precedence)
- [READ-12 — API version compatibility](review-read-decision-package.md#read-12--api-version-compatibility)

**Concur these exact terms**

- [READ-08 — Empty responses](review-read-decision-package.md#read-08--empty-responses)
- [READ-10 — Authorization and scope](review-read-decision-package.md#read-10--authorization-and-scope)
- [READ-11 — Stale response behavior](review-read-decision-package.md#read-11--stale-response-behavior)

**Related RI scope** — RI-03/04/05/08/09/10/11/13.

**Required evidence** — Supply pinned wire tables, local compatibility evidence, and review of both audit projections. Confirm the deliberate omission of optional audit fields.

**If accepted** — Record this role’s contract acceptance for the listed version and exact terms. Implementation and release require separate authorization and applicable external gates.

**If rejected** — Hold the affected decision and dependent work. Record the disputed term and required revision, then recirculate the revised version.

## Web

**Required signer** — Web owner. **Version** — READ 1.0.0 and the pinned RI records for separate concurrence.

**Approve these exact terms**

- [READ-08 — Empty responses](review-read-decision-package.md#read-08--empty-responses)
- [READ-11 — Stale response behavior](review-read-decision-package.md#read-11--stale-response-behavior)

**Concur these exact terms**

- [READ-01 — Queue response contract](review-read-decision-package.md#read-01--queue-response-contract)
- [READ-02 — Canonical UUID and bookmark migration](review-read-decision-package.md#read-02--canonical-uuid-and-bookmark-migration)
- [READ-03 — History and audit disclosure](review-read-decision-package.md#read-03--history-and-audit-disclosure)
- [READ-04 — Supported queue filters](review-read-decision-package.md#read-04--supported-queue-filters)
- [READ-05 — Queue ordering](review-read-decision-package.md#read-05--queue-ordering)
- [READ-06 — Page limits](review-read-decision-package.md#read-06--page-limits)
- [READ-07 — Offset versus cursor pagination](review-read-decision-package.md#read-07--offset-versus-cursor-pagination)
- [READ-09 — Error envelope and precedence](review-read-decision-package.md#read-09--error-envelope-and-precedence)
- [READ-10 — Authorization and scope](review-read-decision-package.md#read-10--authorization-and-scope)
- [READ-12 — API version compatibility](review-read-decision-package.md#read-12--api-version-compatibility)

**Related RI scope** — RI-04/08/10/11.

**Required evidence** — Supply client fixture results for UUID bookmark retirement, exact order and bounds, empty/error forms, competing response generations, cache clearing and v1 compatibility.

**If accepted** — Record this role’s contract acceptance for the listed version and exact terms. Implementation and release require separate authorization and applicable external gates.

**If rejected** — Hold the affected decision and dependent work. Record the disputed term and required revision, then recirculate the revised version.

## Identity

**Required signer** — Identity owner. **Version** — READ 1.0.0 and the pinned RI records for separate concurrence.

**Approve these exact terms**

- [READ-10 — Authorization and scope](review-read-decision-package.md#read-10--authorization-and-scope)

**Concur these exact terms**

- [READ-03 — History and audit disclosure](review-read-decision-package.md#read-03--history-and-audit-disclosure)
- [READ-07 — Offset versus cursor pagination](review-read-decision-package.md#read-07--offset-versus-cursor-pagination)
- [READ-09 — Error envelope and precedence](review-read-decision-package.md#read-09--error-envelope-and-precedence)
- [READ-11 — Stale response behavior](review-read-decision-package.md#read-11--stale-response-behavior)

**Related RI scope** — RI-01/02 and concurrence on RI-03/04/05/07/09/13.

**Required evidence** — Supply ID-E01 through ID-E07. Return the exact grant keys and role matrix, the read consistency point, and invalidation semantics with the signature. For READ-07 confirm offset-only scope.

**If accepted** — Record this role’s contract acceptance for the listed version and exact terms. Implementation and release require separate authorization and applicable external gates.

**If rejected** — Hold the affected decision and dependent work. Record the disputed term and required revision, then recirculate the revised version.

## Capture

**Required signer** — Capture owner. **Version** — READ 1.0.0 and the pinned RI records for separate concurrence.

**Concur these exact terms**

- [READ-02 — Canonical UUID and bookmark migration](review-read-decision-package.md#read-02--canonical-uuid-and-bookmark-migration)
- [READ-03 — History and audit disclosure](review-read-decision-package.md#read-03--history-and-audit-disclosure)
- [READ-09 — Error envelope and precedence](review-read-decision-package.md#read-09--error-envelope-and-precedence)

**Related RI scope** — RI-06/07/12 and concurrence on RI-01/03/04/05/08/09/10/11/13.

**Required evidence** — Supply CAP-E01 through CAP-E07. Confirm namespace and reference audience, audit event omission and precedence. Approve producer contract terms separately under the assigned RI decisions.

**If accepted** — Record this role’s contract acceptance for the listed version and exact terms. Implementation and release require separate authorization and applicable external gates.

**If rejected** — Hold the affected decision and dependent work. Record the disputed term and required revision, then recirculate the revised version.

## Project lead

**Required signer** — Project lead release authority. **Version** — READ 1.0.0 and the pinned RI records for separate concurrence.

**Related RI scope** — RI-03/09.

**Required evidence** — Name each individual signer and delegate, confirm the approved scope and revision, and collect the signed READ terms, separate RI dispositions and actual integrated results. Concur on the exact producer ordering and downstream contract chosen under RI-03/09, with actual writer traces and consumer acceptance. Record a distinct implementation and deployment authorization if the gates are met.

**If accepted** — Record applicable concurrence and named signer assignments. Consider implementation and release only under a separate explicit authorization with evidence for the selected scope.

**If rejected** — Hold the affected integration or release scope and record which terms or evidence must change.

## Additional integration concurrence

- **Supervisor** signs READ-10 v1.0.0 concurrence on the linked exact-pair and scoped grant terms, with the Identity grant matrix and denial traces. Sign RI-02 and RI-10 separately with override and terminal protection evidence.
- **Supervisor/Assignment and Operations** concur on RI-09 with lineage-qualified decision consumption and delivery/recovery evidence. Operations also concurs on RI-12/13 with actual validation, acknowledgement and replay evidence.
- Use the immutable versions, role-specific terms and release consequences in the linked RI matrix and request package for each of those separate signatures. Acceptance records concurrence only. Rejection holds the dependent scope until a revised version is agreed.
