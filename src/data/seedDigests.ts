import type { BookDigest } from '../types';

const SEED_BUILT_AT = Date.now() - 2 * 60 * 60 * 1000;

/**
 * Curated Book Digest v2 + Addendum objects for the built-in reference library.
 * Matches the exact BookDigest TypeScript schema and cites each seed document's
 * true page/section numbers, complete with cross-book "Also in" links.
 */
export const SEED_BOOK_DIGESTS: Record<string, BookDigest> = {
  'doc-nist-csf-2': {
    version: 2,
    builtAt: SEED_BUILT_AT,
    modelUsed: 'curated-v2',
    statusLabel: 'fast_overview',
    book_type: 'standard',
    audience: 'CISOs, security architects, risk managers, and internal auditors',
    purpose: 'Establish an enterprise-wide cybersecurity outcome language anchored by Govern (GV).',
    totalPages: 4,
    totalBookWords: 2450,
    targetWords: 650,
    actualWords: 780,
    ocrPoorPages: [],
    chapters: [
      {
        title: 'GV — Govern Function (Organizational Context, Risk Strategy & Supply Chain)',
        start_page: 1,
        end_page: 1,
        type: 'standard',
      },
      {
        title: 'ID & PR — Identify Assets & Protect Critical Services',
        start_page: 2,
        end_page: 2,
        type: 'standard',
      },
      {
        title: 'DE, RS & RC — Detect, Respond, and Recover Lifecycle',
        start_page: 3,
        end_page: 3,
        type: 'standard',
      },
      {
        title: 'Section 3 — Organizational Profiles & Implementation Tiers',
        start_page: 4,
        end_page: 4,
        type: 'standard',
      },
    ],
    tldr: {
      lines: [
        {
          text: 'For security leaders, architects, and auditors, this standard gives you an enterprise-wide outcome language so you can align risk appetite, technical safeguards, and incident recovery without drowning in checklists.',
          pages: [1, 4],
        },
        {
          text: 'Govern (GV) wraps around all five operational functions—set risk tolerance (GV.RM), executive oversight (GV.OV), and supplier tiers (GV.SC) before buying tools.',
          pages: [1],
        },
        {
          text: 'Drive budgets with a Current-vs-Target Organizational Profile gap plan instead of chasing Implementation Tier 4 as a pass/fail certification.',
          pages: [4],
        },
        {
          text: 'Separate detection triage (DE.CM → DE.AE) from containment (RS.MI) and require backup integrity verification (RC.RP) before restoring production systems.',
          pages: [3],
        },
      ],
      start_with: {
        text: 'Map your current risk tolerance, executive oversight owners, and critical suppliers using the six Govern categories (GV.OC through GV.SC).',
        pages: [1],
      },
    },
    summary: {
      purpose: {
        text: 'NIST CSF 2.0 is written for CISOs, enterprise risk managers, security architects, and internal auditors who need a shared vocabulary connecting boardroom risk appetite to daily engineering and SOC operations. It turns cybersecurity from an IT compliance checklist into an ongoing enterprise risk discipline.',
        pages: [1],
      },
      approach: [
        {
          part: 'Govern (GV) — Center of the Lifecycle',
          text: 'The framework opens by placing Govern (GV) at the center: organizations must establish mission and legal context (GV.OC), define explicit risk appetite and tolerance (GV.RM), assign accountable authorities (GV.RR), codify policy (GV.PO), run continuous executive oversight (GV.OV), and tier third-party suppliers with security contract clauses (GV.SC).',
          pages: [1],
        },
        {
          part: 'Identify (ID) & Protect (PR) — Visibility and Safeguards',
          text: 'Identify builds visibility across hardware, software, data, and identities (ID.AM) while feeding vulnerability and threat intelligence into risk assessments (ID.RA). Protect translates those priorities into phishing-resistant authentication and least privilege (PR.AA), awareness training (PR.AT), data encryption at rest and in transit (PR.DS), configuration hardening (PR.PS), and infrastructure resilience (PR.IR).',
          pages: [2],
        },
        {
          part: 'Detect (DE), Respond (RS) & Recover (RC) — Operational Resilience',
          text: 'Detect combines continuous monitoring of networks, endpoints, identities, and providers (DE.CM) with adverse event correlation to declare incidents (DE.AE). Respond structures incident management, analysis, reporting, and containment/eradication (RS.MA, RS.AN, RS.CO, RS.MI), handing off to Recover for integrity-verified backup restoration and recovery communication (RC.RP, RC.CO).',
          pages: [3],
        },
        {
          part: 'Organizational Profiles & Implementation Tiers',
          text: 'Section 3 shows how to tailor the universal core: compare your Current Profile against a risk-informed Target Profile to rank remediation investments, and treat Implementation Tiers 1–4 purely as descriptors of risk-governance rigor rather than a mandatory certification ladder.',
          pages: [4],
        },
      ],
      after_reading:
        'You can run a Current-vs-Target Profile gap analysis, tie executive risk decisions directly to technical control baselines, and trace an intrusion end-to-end from telemetry correlation to clean backup restoration.',
      limits: [
        {
          text: 'CSF 2.0 specifies target outcomes ("what") rather than granular technical configurations or audit test procedures ("how"); pair it with NIST SP 800-53 Rev. 5 for implementation.',
          beyond_the_book: true,
        },
      ],
      wordCount: 342,
    },
    key_insights: [
      {
        id: 'ins-csf-1',
        rank: 1,
        insight: 'Governance is no longer a sub-bullet inside Identify—it actively steers every operational function.',
        why_it_matters:
          'When risk tolerance (GV.RM) and oversight (GV.OV) sit outside technical teams, security spend gets captured by vendor hype instead of mission impact.',
        apply_it:
          'Require every new security control purchase or exception request to cite a specific GV.RM tolerance threshold and named GV.RR owner.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-csf-2',
        rank: 2,
        insight: 'Implementation Tier 4 (Adaptive) is a cost-benefit choice, not an audit requirement.',
        why_it_matters:
          'Organizations waste budgets trying to make low-risk internal apps "Tier 4" when Tier 2 (Risk Informed) or Tier 3 (Repeatable) matches their actual threat exposure.',
        apply_it:
          'Assign Tiers per business line based on mission criticality and document why Tier 2 or 3 is sufficient for non-critical systems.',
        pages: [4],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-csf-3',
        rank: 3,
        insight: 'Asset management (ID.AM) explicitly covers identities and data flows alongside servers and laptops.',
        why_it_matters:
          'Attackers abuse stale service accounts, OAuth tokens, and unmanaged shadow data long before exploiting unpatched operating systems.',
        apply_it:
          'Audit non-human service accounts and privileged identities inside your primary asset inventory before tightening firewall rules.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-csf-4',
        rank: 4,
        insight: 'Continuous monitoring (DE.CM) only creates value when paired with adverse event correlation (DE.AE).',
        why_it_matters:
          'Collecting raw logs without structured scope estimation and incident declaration rules leaves teams blind during fast-moving intrusions.',
        apply_it:
          'Define explicit escalation thresholds that promote correlated DE.CM alerts into formal DE.AE incident declarations with assigned severity.',
        pages: [3],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-csf-5',
        rank: 5,
        insight: 'Third-party supply chain oversight (GV.SC) belongs in enterprise governance and procurement contracts.',
        why_it_matters:
          'Reviewing vendor questionnaires once a year after onboarding cannot stop compromise through critical software or managed service suppliers.',
        apply_it:
          'Classify vendors into criticality tiers before signing contracts and embed security clauses and lifecycle provenance checks into procurement.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-csf-6',
        rank: 6,
        insight: 'Recovery (RC.RP) must verify backup integrity before restoring production workloads.',
        why_it_matters:
          'Restoring unverified snapshots after ransomware frequently re-introduces persistence mechanisms or corrupted databases.',
        apply_it:
          'Add a mandatory clean-room integrity check gate between RS.MI eradication and RC.RP production restoration.',
        pages: [3],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-csf-7',
        rank: 7,
        insight: 'Current vs. Target Organizational Profiles replace generic compliance checklists with a sequenced roadmap.',
        why_it_matters:
          'Comparing achieved outcomes against business-aligned targets exposes high-impact gaps that justify funding immediately.',
        apply_it:
          'Build a one-page Current-vs-Target table covering your top 15 subcategories and rank remediation sprints by residual risk reduction.',
        pages: [4],
        verificationStatus: 'supported',
      },
    ],
    point: {
      text: 'NIST CSF 2.0 gives organizations of any size a risk-based outcome map centered on Govern (GV) so leadership, engineers, and auditors can prioritize Identify, Protect, Detect, Respond, and Recover investments through Current-vs-Target Profiles rather than compliance checklists.',
      pages: [1, 4],
    },
    core_ideas: [
      {
        id: 'ci-csf-1',
        claim: 'Govern (GV) is the central steering function that sets risk appetite, accountability, oversight, and supply chain rules across all five operational functions.',
        reasoning:
          'Without explicit GV.OC mission context, GV.RM risk tolerance, and GV.OV executive course-correction, Protect and Detect teams optimize local metrics instead of enterprise risk.',
        pages: [1],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-800-161',
            bookTitle: 'NIST SP 800-161 Rev. 1',
            page: 1,
            difference: 'SP 800-161 expands GV.SC into a three-tier C-SCRM governance and supplier criticality program.',
          },
        ],
      },
      {
        id: 'ci-csf-2',
        claim: 'Current vs. Target Organizational Profiles turn the framework into a prioritized remediation roadmap.',
        reasoning:
          'Mapping achieved outcomes (Current) against risk-justified goals (Target) lets teams allocate limited budget to the highest-impact gaps first.',
        pages: [4],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-csf-3',
        claim: 'Implementation Tiers 1–4 measure risk-governance rigor and external coordination—never pass/fail compliance.',
        reasoning:
          'Treating Tier 4 (Adaptive) as a mandatory certification wastes resources when Tier 2 or Tier 3 meets the organization’s threat profile.',
        pages: [4],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-csf-4',
        claim: 'Identify (ID) and Protect (PR) unify asset/identity visibility with phishing-resistant authentication, encryption, and hardened baselines.',
        reasoning:
          'You cannot enforce least privilege (PR.AA) or platform hardening (PR.PS) over hardware, data, or identities missing from ID.AM.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-800-53',
            bookTitle: 'NIST SP 800-53 Rev. 5',
            page: 1,
            difference: 'SP 800-53 implements PR.AA outcomes via concrete AC-2 account lifecycle and AC-6 least-privilege controls.',
          },
        ],
      },
      {
        id: 'ci-csf-5',
        claim: 'Operational resilience chains DE.CM monitoring → DE.AE incident declaration → RS.MI containment → RC.RP integrity-verified recovery.',
        reasoning:
          'Explicit handoffs prevent alert fatigue from stalling containment and prevent contaminated backups from undoing eradication.',
        pages: [3],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-800-53',
            bookTitle: 'NIST SP 800-53 Rev. 5',
            page: 2,
            difference: 'SP 800-53 backs DE.CM/DE.AE with tamper-evident AU-2/AU-6/AU-9 logging requirements.',
          },
        ],
      },
      {
        id: 'ci-csf-6',
        claim: 'Supply chain risk (GV.SC) spans supplier criticality tiering, contract security clauses, and lifecycle provenance.',
        reasoning:
          'Embedding security obligations into procurement and supplier lifecycle management closes third-party blind spots that perimeter controls miss.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    details: [
      {
        id: 'ed-csf-1',
        text: 'Six Govern (GV) categories cover Organizational Context, Risk Management Strategy, Roles & Responsibilities, Policy, Oversight, and Supply Chain Risk Management.',
        exact: 'GV.OC, GV.RM, GV.RR, GV.PO, GV.OV, GV.SC',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-csf-2',
        text: 'Four Implementation Tiers characterize rigor of cybersecurity risk governance and external coordination; not a mandatory maturity ladder.',
        exact: 'Tier 1 Partial · Tier 2 Risk Informed · Tier 3 Repeatable · Tier 4 Adaptive',
        pages: [4],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-csf-3',
        text: 'Five Protect (PR) categories cover Identity/Auth/Access Control, Awareness & Training, Data Security, Platform Security, and Infrastructure Resilience.',
        exact: 'PR.AA, PR.AT, PR.DS, PR.PS, PR.IR',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-csf-4',
        text: 'Operational progression from continuous monitoring and adverse-event analysis to incident containment and verified recovery.',
        exact: 'DE.CM → DE.AE → RS.MA / RS.AN / RS.CO / RS.MI → RC.RP / RC.CO',
        pages: [3],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    do: [
      {
        id: 'act-csf-1',
        action: 'Document mission priorities, regulatory obligations, and explicit risk tolerance statements (GV.OC, GV.RM) with named executive owners (GV.RR, GV.OV).',
        when: 'Before purchasing new security tools or drafting technical control baselines.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-csf-2',
        action: 'Build a Current Profile of achieved outcomes and compare it to a business-aligned Target Profile to rank remediation gaps.',
        when: 'During annual security planning, post-incident reviews, or executive budget cycles.',
        pages: [4],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-csf-3',
        action: 'Inventory hardware, software, data flows, and identities (ID.AM), then enforce phishing-resistant MFA and least privilege (PR.AA).',
        when: 'When onboarding cloud environments or reducing attack surface on high-value assets.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-csf-4',
        action: 'Wire continuous monitoring alerts (DE.CM) into formal incident declaration criteria (DE.AE), containment playbooks (RS.MI), and backup integrity verification (RC.RP).',
        when: 'When designing SOC triage workflows and ransomware recovery runbooks.',
        pages: [3],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    watch_out: [
      {
        id: 'wo-csf-1',
        text: 'Treating Implementation Tier 4 (Adaptive) as a pass/fail compliance certification wastes budget on low-risk systems while starving critical identity and recovery gaps.',
        pages: [4],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'wo-csf-2',
        text: 'Writing governance policies (GV.PO) without continuous executive oversight (GV.OV) or supplier contract clauses (GV.SC) leaves policies as shelfware.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'wo-csf-3',
        text: 'Restoring production systems from backups without verifying backup integrity (RC.RP) risks re-introducing attacker persistence immediately after containment.',
        pages: [3],
        depth: 'full',
        verificationStatus: 'supported',
      },
    ],
    chapter_map: [
      {
        chapter: 'GV — Govern Function (Organizational Context, Risk Strategy & Supply Chain)',
        pages: [1, 1],
        line: 'Establishes enterprise context, risk tolerance, accountability, executive oversight, and supplier governance across all other functions.',
        type: 'standard',
        chapter_summary:
          'The Govern (GV) function defines how an organization sets, communicates, and monitors its cybersecurity risk strategy before selecting technical tools. It spans six categories: mission and legal context (GV.OC), risk appetite and tolerance (GV.RM), roles and authorities (GV.RR), policy (GV.PO), continuous oversight and adjustment (GV.OV), and supply chain risk management (GV.SC). Together, these categories keep security decisions anchored to executive priorities and third-party vendor criticality.',
      },
      {
        chapter: 'ID & PR — Identify Assets & Protect Critical Services',
        pages: [2, 2],
        line: 'Catalogs assets, identities, and threat exposure (ID), then enforces IAM, data protection, platform hardening, and resilience (PR).',
        type: 'standard',
        chapter_summary:
          'Identify (ID) builds situational awareness across hardware, software, data, and identities (ID.AM) and feeds vulnerability and threat intelligence into structured risk assessments (ID.RA) and continuous improvement (ID.IM). Protect (PR) applies preventive safeguards—most notably least-privilege access and phishing-resistant authentication (PR.AA), awareness training (PR.AT), encryption in transit and at rest (PR.DS), configuration management (PR.PS), and infrastructure resilience (PR.IR).',
      },
      {
        chapter: 'DE, RS & RC — Detect, Respond, and Recover Lifecycle',
        pages: [3, 3],
        line: 'Connects continuous monitoring and adverse-event correlation into incident containment and integrity-verified recovery.',
        type: 'standard',
        chapter_summary:
          'Detect (DE) pairs continuous monitoring of networks, endpoints, identities, and providers (DE.CM) with adverse event analysis to correlate signals and declare incidents (DE.AE). Respond (RS) executes incident management, forensic analysis, stakeholder reporting, and containment/eradication (RS.MA, RS.AN, RS.CO, RS.MI). Recover (RC) restores trusted operations through verified recovery plan execution, backup integrity checks, and recovery communications (RC.RP, RC.CO).',
      },
      {
        chapter: 'Section 3 — Organizational Profiles & Implementation Tiers',
        pages: [4, 4],
        line: 'Explains how to tailor CSF outcomes via Current-vs-Target Profiles and correctly interpret Tiers 1–4.',
        type: 'standard',
        chapter_summary:
          'Section 3 operationalizes the CSF Core by comparing an organization’s Current Profile (outcomes currently met) against a Target Profile (outcomes required to meet risk goals) to drive a prioritized remediation roadmap. It defines Implementation Tiers 1 (Partial) through 4 (Adaptive) as descriptors of risk-governance rigor and external coordination—explicitly noting that Tiers are not a maturity model requiring every organization to pursue Tier 4.',
      },
    ],
    beyond_the_book: [
      {
        text: 'Pair CSF 2.0 subcategories with NIST SP 800-53 Rev. 5 for concrete technical controls and SP 800-53A for formal audit test procedures, as CSF 2.0 intentionally stays outcome-level.',
      },
      {
        text: 'NIST publishes the official CSF 2.0 catalog in machine-readable OSCAL JSON so teams can query categories programmatically instead of maintaining static spreadsheets.',
      },
    ],
    verification: {
      deterministicDropped: 0,
      modelChecked: 19,
      supportedCount: 19,
      fixedCount: 0,
      removedCount: 0,
    },
    coverage: {
      scorePct: 100,
      answered: 5,
      total: 5,
      refinedOnce: false,
      questions: [
        {
          question: 'Which six categories make up the Govern (GV) function?',
          answer_from_book: 'GV.OC, GV.RM, GV.RR, GV.PO, GV.OV, and GV.SC.',
          page: 1,
          digest_answers_it: true,
        },
        {
          question: 'What does PR.AA cover under the Protect function?',
          answer_from_book: 'Identity Management, Authentication, and Access Control—least privilege, MFA, phishing-resistant auth.',
          page: 2,
          digest_answers_it: true,
        },
        {
          question: 'How do DE.CM and DE.AE differ during detection?',
          answer_from_book: 'DE.CM continuously monitors networks, endpoints, identities, and providers; DE.AE correlates telemetry to estimate scope and declare incidents.',
          page: 3,
          digest_answers_it: true,
        },
        {
          question: 'What check is required during RC.RP recovery execution?',
          answer_from_book: 'Backup integrity verification before restoring assets and production operations.',
          page: 3,
          digest_answers_it: true,
        },
        {
          question: 'Does every organization need to reach Implementation Tier 4?',
          answer_from_book: 'No—Tiers describe governance rigor, not a maturity model requiring every organization to reach Tier 4.',
          page: 4,
          digest_answers_it: true,
        },
      ],
    },
  },

  'doc-nist-800-53': {
    version: 2,
    builtAt: SEED_BUILT_AT,
    modelUsed: 'curated-v2',
    statusLabel: 'fast_overview',
    book_type: 'reference',
    audience: 'Security engineers, control owners, system architects, and IT auditors',
    purpose: 'Provide enforceable technical and operational security and privacy controls across AC, AU, CM, SC, and SR families.',
    totalPages: 3,
    totalBookWords: 1900,
    targetWords: 580,
    actualWords: 690,
    ocrPoorPages: [],
    chapters: [
      {
        title: 'AC — Access Control (AC-2, AC-5, AC-6, AC-17)',
        start_page: 1,
        end_page: 1,
        type: 'reference',
      },
      {
        title: 'AU & CM — Audit Integrity & Configuration Management',
        start_page: 2,
        end_page: 2,
        type: 'reference',
      },
      {
        title: 'SC & SR — Communications Protection & Supply Chain Controls',
        start_page: 3,
        end_page: 3,
        type: 'reference',
      },
    ],
    tldr: {
      lines: [
        {
          text: 'For security engineers and auditors, this catalog gives you concrete technical and operational controls to lock down identities, prove tamper-evident logging, enforce baselines, and protect network transit and supply chains.',
          pages: [1, 2, 3],
        },
        {
          text: 'Enforce full account lifecycle governance (AC-2), separation of duties (AC-5), least privilege with privileged-execution logging (AC-6 / AC-6(9)), and managed encrypted remote access (AC-17).',
          pages: [1],
        },
        {
          text: 'Protect audit logs from tampering using cryptographic controls or write-once storage (AU-9) and correlate records across repositories (AU-6) alongside baseline/change impact checks (CM-2, CM-3, CM-8).',
          pages: [2],
        },
        {
          text: 'Enforce deny-by-default network boundaries (SC-7(5)), cryptographic transit protection like TLS 1.3/mTLS (SC-8), and component authenticity verification (SR-3, SR-6, SR-11).',
          pages: [3],
        },
      ],
      start_with: {
        text: 'Audit privileged account approvals, stale-account disablement, and AC-6(9) privileged command logging first.',
        pages: [1],
      },
    },
    summary: {
      purpose: {
        text: 'NIST SP 800-53 Rev. 5 serves engineers, control owners, and auditors who must implement and verify granular security and privacy controls rather than high-level objectives. Each control family prescribes concrete enforceable behaviors and enhancements.',
        pages: [1],
      },
      approach: [
        {
          part: 'Access Control (AC)',
          text: 'Governs identity boundaries from creation to revocation: AC-2 mandates defined account types, approvals, prompt disablement of inactive or terminated accounts, and periodic reviews; AC-5 separates conflicting duties to prevent unilateral abuse; AC-6 enforces least privilege and logs privileged command execution via AC-6(9); and AC-17 routes encrypted remote access strictly through managed entry points.',
          pages: [1],
        },
        {
          part: 'Audit & Configuration Management (AU & CM)',
          text: 'AU-2 defines security-relevant events across authentication, privilege escalation, and policy changes; AU-6 correlates audit records across repositories; AU-9 protects logs and audit tools from unauthorized modification via cryptographic or write-once storage; and CM-2, CM-3, and CM-8 maintain authoritative baselines, pre-change security impact analyses, and automated component inventories.',
          pages: [2],
        },
        {
          part: 'Communications & Supply Chain Protection (SC & SR)',
          text: 'SC-7 controls external and key internal boundaries with deny-by-default/allow-by-exception filtering (SC-7(5)), SC-8 mandates cryptographic confidentiality and integrity in transit (TLS 1.3, IPsec, mTLS), and SR-3, SR-6, and SR-11 enforce supply chain controls, supplier risk assessments, and anti-tamper authenticity verification.',
          pages: [3],
        },
      ],
      after_reading:
        'You can design verifiable IAM, immutable logging, configuration-change, and boundary-encryption controls and know exactly which technical evidence proves each control is operating.',
      limits: [
        {
          text: 'Control statements must be tailored to organizational risk baselines (Low/Moderate/High) and paired with assessment procedures to confirm operating effectiveness over time.',
          beyond_the_book: true,
        },
      ],
      wordCount: 312,
    },
    key_insights: [
      {
        id: 'ins-53-1',
        rank: 1,
        insight: 'Least privilege (AC-6) requires logging privileged execution (AC-6(9)), not just restricting group membership.',
        why_it_matters:
          'Even legitimately authorized admins can be phished or make destructive changes; without privileged execution logs, forensic reconstruction is impossible.',
        apply_it:
          'Enable kernel/OS command auditing for all sudo and privileged admin sessions and ship logs off-host immediately.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-53-2',
        rank: 2,
        insight: 'Audit logs that root or domain admins can edit locally fail AU-9 protection.',
        why_it_matters:
          'An attacker who escalates to local admin will wipe local logs first unless logs are cryptographically protected or shipped to write-once isolated storage.',
        apply_it:
          'Enforce immutable audit rules and forward logs in real time to an isolated write-once SIEM pipeline.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-53-3',
        rank: 3,
        insight: 'Boundary protection (SC-7(5)) explicitly requires deny-by-default, allow-by-exception network policy.',
        why_it_matters:
          'Permissive east-west internal networks let a single compromised endpoint move laterally across production tiers.',
        apply_it:
          'Default-deny egress and internal subnet traffic at key boundaries and require documented exception rules.',
        pages: [3],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-53-4',
        rank: 4,
        insight: 'Configuration management links baseline state (CM-2), pre-change security impact review (CM-3), and automated inventory (CM-8).',
        why_it_matters:
          'Manual spreadsheets drift within days, making unauthorized changes indistinguishable from approved maintenance.',
        apply_it:
          'Tie CI/CD change approvals (CM-3) to automated asset discovery (CM-8) and alert on drift from CM-2 baselines.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-53-5',
        rank: 5,
        insight: 'Account management (AC-2) is a full lifecycle control covering approval, prompt disablement, and periodic review.',
        why_it_matters:
          'Orphaned accounts from departed staff or stale contractors remain one of the easiest initial-access paths.',
        apply_it:
          'Automate HR-to-IdP deprovisioning and verify timestamps on every periodic access review.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-53-6',
        rank: 6,
        insight: 'Transmission protection (SC-8) protects both confidentiality AND integrity in transit.',
        why_it_matters:
          'Unauthenticated encryption or downgrade-prone protocols still allow active tampering on the wire.',
        apply_it:
          'Enforce TLS 1.3, IPsec, or mTLS across external and internal service links.',
        pages: [3],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-53-7',
        rank: 7,
        insight: 'Supply chain controls (SR-3, SR-6, SR-11) move security upstream into supplier assessments and anti-tamper checks.',
        why_it_matters:
          'Verifying component provenance catches tampered artifacts before they ever enter production baselines.',
        apply_it:
          'Require supplier risk assessments (SR-6) and cryptographic authenticity checks (SR-11) on third-party releases.',
        pages: [3],
        verificationStatus: 'supported',
      },
    ],
    point: {
      text: 'NIST SP 800-53 Rev. 5 translates high-level security outcomes into testable technical and operational controls spanning identity lifecycle (AC), tamper-evident auditing and baselines (AU/CM), deny-by-default encrypted boundaries (SC), and component provenance (SR).',
      pages: [1, 2, 3],
    },
    core_ideas: [
      {
        id: 'ci-53-1',
        claim: 'AC-2, AC-5, AC-6, and AC-17 enforce end-to-end access boundaries from account approval to privileged-command logging.',
        reasoning:
          'Combining lifecycle deprovisioning, separation of duties, least privilege, and managed remote access blocks both insider collusion and stolen-credential abuse.',
        pages: [1],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-csf-2',
            bookTitle: 'NIST CSF 2.0',
            page: 2,
            difference: 'CSF 2.0 sets the PR.AA outcome; SP 800-53 defines the specific AC-2/AC-6 control requirements.',
          },
        ],
      },
      {
        id: 'ci-53-2',
        claim: 'AU-2, AU-6, and AU-9 form a tamper-evident audit pipeline from event capture to cross-repository correlation and write-once storage.',
        reasoning:
          'Logging without correlation misses multi-stage attacks, and logging without AU-9 tamper protection lets attackers erase forensic evidence.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-csf-2',
            bookTitle: 'NIST CSF 2.0',
            page: 3,
            difference: 'CSF 2.0 covers detection outcomes (DE.CM/DE.AE); SP 800-53 mandates AU-9 cryptographic/write-once log protection.',
          },
        ],
      },
      {
        id: 'ci-53-3',
        claim: 'CM-2, CM-3, and CM-8 keep production systems aligned to authoritative baselines via pre-change impact review and automated inventory.',
        reasoning:
          'Preventing silent configuration drift ensures security controls stay active across deployments.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-53-4',
        claim: 'SC-7(5) and SC-8 combine deny-by-default boundary filtering with strong cryptographic transit protection (TLS 1.3, IPsec, mTLS).',
        reasoning:
          'Restricting traffic flows and authenticating/encrypting packets stop lateral movement and wire-level interception.',
        pages: [3],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-zt-tls13',
            bookTitle: 'Zero Trust (SP 800-207) & TLS 1.3',
            page: 2,
            difference: 'RFC 8446 specifies the exact TLS 1.3 1-RTT AEAD/ECDHE mechanics that satisfy SC-8.',
          },
        ],
      },
      {
        id: 'ci-53-5',
        claim: 'SR-3, SR-6, and SR-11 embed supplier risk assessments and anti-tamper authenticity verification into the control catalog.',
        reasoning:
          'Component integrity must be proven before deployment, not assumed from vendor reputation.',
        pages: [3],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-800-161',
            bookTitle: 'NIST SP 800-161 Rev. 1',
            page: 2,
            difference: 'SP 800-161 operationalizes SR controls with SBOMs and cryptographic build attestations.',
          },
        ],
      },
    ],
    details: [
      {
        id: 'ed-53-1',
        text: 'Access Control core identifiers covering Account Management, Separation of Duties, Least Privilege, Privileged Function Logging, and Remote Access.',
        exact: 'AC-2, AC-5, AC-6, AC-6(9), AC-17',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-53-2',
        text: 'Audit & Configuration identifiers covering Event Logging, Audit Correlation, Audit Protection, Baselines, Change Impact Analysis, and Automated Inventory.',
        exact: 'AU-2, AU-6, AU-9 · CM-2, CM-3, CM-8',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-53-3',
        text: 'Boundary, Transit & Supply Chain identifiers covering Deny-by-Default Filtering, Cryptographic Transit Protection (TLS 1.3/IPsec/mTLS), and Anti-Tamper Provenance.',
        exact: 'SC-7, SC-7(5), SC-8 · SR-3, SR-6, SR-11',
        pages: [3],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    do: [
      {
        id: 'act-53-1',
        action: 'Assign account managers, enforce approval workflows, disable terminated/inactive accounts promptly, and log all privileged executions (AC-2, AC-6(9)).',
        when: 'Across all identity directories, cloud IAM roles, and production Linux/Windows hosts.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-53-2',
        action: 'Ship authentication, privilege-escalation, and policy-change events (AU-2) to isolated write-once storage (AU-9) and correlate across repositories (AU-6).',
        when: 'When building or auditing production logging pipelines.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-53-3',
        action: 'Enforce deny-by-default boundary rules (SC-7(5)), mandate TLS 1.3/IPsec/mTLS for transit (SC-8), and verify component provenance (SR-11).',
        when: 'For external ingress, internal micro-segmentation, and third-party software releases.',
        pages: [3],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    watch_out: [
      {
        id: 'wo-53-1',
        text: 'Allowing one user to approve and deploy production changes or self-provision privileged roles violates AC-5 Separation of Duties.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'wo-53-2',
        text: 'Keeping audit logs only on the local host where privileged attackers can alter or purge them fails AU-9 Protection of Audit Information.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    chapter_map: [
      {
        chapter: 'AC — Access Control (AC-2, AC-5, AC-6, AC-17)',
        pages: [1, 1],
        line: 'Defines account lifecycle approvals/revocation, separation of duties, least privilege with execution logging, and encrypted remote access.',
        type: 'reference',
        chapter_summary:
          'The Access Control family governs who can enter systems and what they may execute. AC-2 covers account types, approvals, prompt disablement of inactive or terminated accounts, and periodic reviews. AC-5 separates conflicting duties, AC-6 restricts access to the minimum needed while logging privileged functions (AC-6(9)), and AC-17 mandates authorized, encrypted remote access through managed control points.',
      },
      {
        chapter: 'AU & CM — Audit Integrity & Configuration Management',
        pages: [2, 2],
        line: 'Specifies tamper-evident security event logging/correlation (AU) and authoritative baselines, change impact review, and inventory (CM).',
        type: 'reference',
        chapter_summary:
          'Audit controls pair security event selection (AU-2) and cross-repository anomaly correlation (AU-6) with cryptographic or write-once log protection (AU-9). Configuration Management maintains authoritative baselines (CM-2), requires pre-change security impact analysis (CM-3), and enforces automated component inventories (CM-8).',
      },
      {
        chapter: 'SC & SR — Communications Protection & Supply Chain Controls',
        pages: [3, 3],
        line: 'Mandates deny-by-default boundaries, encrypted transit (TLS 1.3/IPsec/mTLS), supplier assessments, and component authenticity.',
        type: 'reference',
        chapter_summary:
          'Communications Protection restricts external and key internal network traffic via deny-by-default/allow-by-exception boundaries (SC-7, SC-7(5)) and protects data in transit with cryptographic mechanisms such as TLS 1.3, IPsec, or mTLS (SC-8). Supply Chain controls (SR-3, SR-6, SR-11) establish supply chain governance, supplier risk assessments, and anti-tamper authenticity verification.',
      },
    ],
    beyond_the_book: [
      {
        text: 'To test whether AC-2 or AU-9 actually operates over an entire audit period, auditors apply SP 800-53A Examine/Interview/Test methods and verify Completeness & Accuracy (IPE) of system-generated exports.',
      },
    ],
    verification: {
      deterministicDropped: 0,
      modelChecked: 14,
      supportedCount: 14,
      fixedCount: 0,
      removedCount: 0,
    },
    coverage: {
      scorePct: 100,
      answered: 4,
      total: 4,
      refinedOnce: false,
      questions: [
        {
          question: 'Which control enhancement requires logging privileged function execution?',
          answer_from_book: 'AC-6(9) requires logging privileged execution.',
          page: 1,
          digest_answers_it: true,
        },
        {
          question: 'How does AU-9 protect audit logs from unauthorized modification?',
          answer_from_book: 'Cryptographic protection or isolated write-once storage.',
          page: 2,
          digest_answers_it: true,
        },
        {
          question: 'What is the difference between CM-2, CM-3, and CM-8?',
          answer_from_book: 'Authoritative baseline configurations (CM-2), pre-change security impact analysis (CM-3), and automated component inventory (CM-8).',
          page: 2,
          digest_answers_it: true,
        },
        {
          question: 'What network filtering rule does SC-7(5) require?',
          answer_from_book: 'Deny network traffic by default and allow by exception.',
          page: 3,
          digest_answers_it: true,
        },
      ],
    },
  },

  'doc-nist-ai-rmf': {
    version: 2,
    builtAt: SEED_BUILT_AT,
    modelUsed: 'curated-v2',
    statusLabel: 'fast_overview',
    book_type: 'standard',
    audience: 'AI engineers, ML governance leads, risk managers, and compliance auditors',
    purpose: 'Structure socio-technical AI risk management across trustworthiness traits and a continuous GOVERN/MAP/MEASURE/MANAGE loop.',
    totalPages: 2,
    totalBookWords: 1200,
    targetWords: 500,
    actualWords: 580,
    ocrPoorPages: [],
    chapters: [
      {
        title: 'Section 3 — Characteristics of Trustworthy AI',
        start_page: 12,
        end_page: 12,
        type: 'standard',
      },
      {
        title: 'Core Functions — GOVERN, MAP, MEASURE, MANAGE',
        start_page: 20,
        end_page: 20,
        type: 'standard',
      },
    ],
    tldr: {
      lines: [
        {
          text: 'For AI builders, risk leaders, and auditors, this framework gives you a structured lifecycle to evaluate trustworthy AI trade-offs, test models adversarially, and keep production drift and third-party AI risk under control.',
          pages: [12, 20],
        },
        {
          text: 'Validity and reliability form the non-negotiable foundation of trustworthy AI; explicitly document trade-offs across safety, security, privacy, explainability, and fairness for each deployment context.',
          pages: [12],
        },
        {
          text: 'Run GOVERN (including GOVERN 6 third-party oversight), MAP (context & data provenance), MEASURE (TEVV & adversarial red-teaming), and MANAGE (circuit-breakers & drift monitoring) as one continuous loop.',
          pages: [20],
        },
        {
          text: 'Never deploy an AI system without human-in-the-loop overrides, circuit-breakers, and tracked production uncertainty.',
          pages: [20],
        },
      ],
      start_with: {
        text: 'Document your deployment context, intended purpose, data provenance, and negative impact scenarios (MAP) alongside explicit trustworthiness trade-offs.',
        pages: [12, 20],
      },
    },
    summary: {
      purpose: {
        text: 'NIST AI RMF 1.0 guides AI engineers, governance teams, and risk assessors on managing socio-technical risks across the AI lifecycle—from design and dataset provenance through red-teaming and live deployment.',
        pages: [12],
      },
      approach: [
        {
          part: 'Seven Characteristics of Trustworthy AI',
          text: 'Section 3 establishes seven traits: valid and reliable, safe, secure and resilient, accountable and transparent, explainable and interpretable, privacy-enhanced, and fair with harmful bias managed. Validity and reliability sit at the base; because optimizing one trait can constrain another, teams must document trade-offs explicitly for their specific deployment context.',
          pages: [12],
        },
        {
          part: 'GOVERN, MAP, MEASURE & MANAGE Lifecycle',
          text: 'GOVERN builds risk culture, accountability, and third-party AI oversight (GOVERN 6); MAP defines intended purpose, deployment context, data provenance, and negative impact scenarios; MEASURE runs quantitative and qualitative TEVV, adversarial red-teaming, and uncertainty tracking; and MANAGE allocates resources, deploys human-in-the-loop overrides and circuit-breakers, and monitors production drift.',
          pages: [20],
        },
      ],
      after_reading:
        'You can build an AI risk register covering all seven trustworthiness traits, design a TEVV and red-teaming gate before release, and enforce third-party AI oversight and production kill-switches.',
      limits: [
        {
          text: 'The framework is voluntary and technology-neutral; teams still need concrete model-artifact integrity checks and domain-specific evaluation benchmarks.',
          beyond_the_book: true,
        },
      ],
      wordCount: 304,
    },
    key_insights: [
      {
        id: 'ins-ai-1',
        rank: 1,
        insight: 'Validity and reliability are the prerequisite foundation—a model that fails reliably cannot be made "fair" or "safe" by policy alone.',
        why_it_matters:
          'Teams often audit bias or explainability before proving baseline accuracy and stability under real-world inputs.',
        apply_it:
          'Gate every AI release on reproducible validity/reliability benchmarks before signing off on secondary trustworthiness traits.',
        pages: [12],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-ai-2',
        rank: 2,
        insight: 'Trustworthiness characteristics involve real engineering trade-offs that must be documented explicitly.',
        why_it_matters:
          'Unrecorded trade-offs (such as sacrificing explainability for accuracy or privacy for personalization) create hidden legal and operational liability.',
        apply_it:
          'Record a context-specific trade-off decision log during MAP review for every high-impact AI feature.',
        pages: [12],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-ai-3',
        rank: 3,
        insight: 'GOVERN 6 brings third-party foundation models and external AI vendors inside your accountability boundary.',
        why_it_matters:
          'Calling an external LLM API or downloading public weights does not transfer regulatory or safety responsibility to the vendor.',
        apply_it:
          'Apply GOVERN 6 due diligence, provenance tracking, and fallback controls to all external model APIs and third-party weights.',
        pages: [20],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-ai-4',
        rank: 4,
        insight: 'MEASURE requires both quantitative/qualitative TEVV and adversarial red-teaming plus uncertainty tracking.',
        why_it_matters:
          'Standard benchmark accuracy hides prompt injection, jailbreaks, and confident hallucinations under edge cases.',
        apply_it:
          'Include structured adversarial red-teaming and uncertainty calibration in pre-deployment MEASURE gates.',
        pages: [20],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-ai-5',
        rank: 5,
        insight: 'MANAGE operationalizes risk treatment via circuit-breakers, human-in-the-loop overrides, and production drift monitoring.',
        why_it_matters:
          'AI systems degrade silently as input distributions shift after launch.',
        apply_it:
          'Build an automated fallback circuit-breaker and continuous drift monitor before routing live user traffic.',
        pages: [20],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-ai-6',
        rank: 6,
        insight: 'MAP frames data provenance and negative impact scenarios before model measurement begins.',
        why_it_matters:
          'Without knowing who could be harmed and where training data originated, MEASURE metrics test the wrong failure modes.',
        apply_it:
          'Write explicit negative-impact scenarios and dataset provenance manifests at project kickoff.',
        pages: [20],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-ai-7',
        rank: 7,
        insight: 'Accountability and transparency span the full lifecycle rather than a one-time launch disclaimer.',
        why_it_matters:
          'Stakeholders and auditors need traceable ownership when deployed AI behavior changes over time.',
        apply_it:
          'Assign a named system owner under GOVERN responsible for ongoing MEASURE and MANAGE reviews.',
        pages: [12, 20],
        verificationStatus: 'supported',
      },
    ],
    point: {
      text: 'NIST AI RMF 1.0 operationalizes trustworthy AI by anchoring seven explicit trustworthiness characteristics (built on validity and reliability) to a continuous GOVERN, MAP, MEASURE, and MANAGE risk loop with third-party oversight, red-teaming, and live circuit-breakers.',
      pages: [12, 20],
    },
    core_ideas: [
      {
        id: 'ci-ai-1',
        claim: 'Seven characteristics define trustworthy AI, with validity and reliability as the foundation and documented context-based trade-offs.',
        reasoning:
          'Naming and documenting trade-offs prevents silent conflicts between privacy, explainability, fairness, and accuracy.',
        pages: [12],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-ai-2',
        claim: 'GOVERN establishes accountability structures and third-party AI oversight (GOVERN 6) across the organization.',
        reasoning:
          'Governance ensures third-party foundation models and internal teams obey consistent risk thresholds.',
        pages: [20],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-csf-2',
            bookTitle: 'NIST CSF 2.0',
            page: 1,
            difference: 'CSF 2.0 Govern (GV) covers enterprise cybersecurity broadly; AI RMF GOVERN 6 focuses specifically on third-party AI oversight.',
          },
        ],
      },
      {
        id: 'ci-ai-3',
        claim: 'MAP captures intended purpose, deployment context, data provenance, and negative impact scenarios before testing.',
        reasoning:
          'Risk evaluation is blind without clear context boundaries and known data origins.',
        pages: [20],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-ai-4',
        claim: 'MEASURE pairs quantitative/qualitative TEVV with adversarial red-teaming and uncertainty tracking.',
        reasoning:
          'Combined evaluation exposes both systematic bias and adversarial failure modes before release.',
        pages: [20],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-ai-5',
        claim: 'MANAGE treats mapped risks with circuit-breakers, human-in-the-loop overrides, and continuous production drift monitoring.',
        reasoning:
          'Live safeguards contain real-world model degradation and unanticipated edge-case harms.',
        pages: [20],
        depth: 'brief',
        verificationStatus: 'supported',
      },
    ],
    details: [
      {
        id: 'ed-ai-1',
        text: 'Seven characteristics of trustworthy AI; validity and reliability are foundational and trade-offs must be documented by context.',
        exact: 'Valid & reliable · Safe · Secure & resilient · Accountable & transparent · Explainable & interpretable · Privacy-enhanced · Fair (harmful bias managed)',
        pages: [12],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-ai-2',
        text: 'Four continuous lifecycle functions including third-party oversight, TEVV/red-teaming, and runtime kill-switches.',
        exact: 'GOVERN (GOVERN 6) · MAP · MEASURE (TEVV + red-teaming) · MANAGE (circuit-breakers + HITL + drift)',
        pages: [20],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    do: [
      {
        id: 'act-ai-1',
        action: 'Establish AI accountability owners and apply GOVERN 6 oversight to all external APIs and third-party model weights.',
        when: 'Before procuring or integrating any third-party foundation model.',
        pages: [20],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-ai-2',
        action: 'Document context, intended purpose, data provenance, negative impact scenarios, and trustworthiness trade-offs.',
        when: 'At design kickoff during MAP.',
        pages: [12, 20],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-ai-3',
        action: 'Execute TEVV, adversarial red-teaming, and uncertainty tracking (MEASURE), then deploy circuit-breakers, human overrides, and drift monitoring (MANAGE).',
        when: 'Before and after pushing any AI system to production.',
        pages: [20],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    watch_out: [
      {
        id: 'wo-ai-1',
        text: 'Treating third-party AI APIs or open-weight models as out of scope violates GOVERN 6 and leaves unmonitored safety and security failures in production.',
        pages: [20],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'wo-ai-2',
        text: 'Assuming all seven trustworthiness properties can be maximized simultaneously without explicit context-based trade-off documentation hides conflicts until an incident occurs.',
        pages: [12],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    chapter_map: [
      {
        chapter: 'Section 3 — Characteristics of Trustworthy AI',
        pages: [12, 12],
        line: 'Defines the seven trustworthiness traits, establishes validity/reliability as foundational, and requires documented trade-offs.',
        type: 'standard',
        chapter_summary:
          'Section 3 enumerates seven characteristics of trustworthy AI: valid and reliable, safe, secure and resilient, accountable and transparent, explainable and interpretable, privacy-enhanced, and fair with harmful bias managed. Validity and reliability serve as the necessary foundation, and organizations must explicitly document trade-offs among characteristics based on deployment context.',
      },
      {
        chapter: 'Core Functions — GOVERN, MAP, MEASURE, MANAGE',
        pages: [20, 20],
        line: 'Details the four continuous lifecycle functions including GOVERN 6 third-party oversight, TEVV/red-teaming, and live circuit-breakers.',
        type: 'standard',
        chapter_summary:
          'The AI RMF Core pairs cross-cutting GOVERN (risk culture, accountability, and GOVERN 6 third-party AI oversight) with three operational functions: MAP (context, purpose, negative impacts, data provenance), MEASURE (quantitative/qualitative TEVV, adversarial red-teaming, uncertainty tracking), and MANAGE (risk treatment allocation, human-in-the-loop overrides, circuit-breakers, and production drift monitoring).',
      },
    ],
    beyond_the_book: [
      {
        text: 'When loading open-source weights, prefer SafeTensors over Python Pickle formats and pin SHA-256 hashes of weights and datasets to prevent arbitrary code execution during model load.',
      },
    ],
    verification: {
      deterministicDropped: 0,
      modelChecked: 11,
      supportedCount: 11,
      fixedCount: 0,
      removedCount: 0,
    },
    coverage: {
      scorePct: 100,
      answered: 4,
      total: 4,
      refinedOnce: false,
      questions: [
        {
          question: 'Which characteristic forms the necessary foundation of trustworthy AI?',
          answer_from_book: 'Validity and reliability.',
          page: 12,
          digest_answers_it: true,
        },
        {
          question: 'What are all seven characteristics of trustworthy AI?',
          answer_from_book: 'Valid and reliable, safe, secure and resilient, accountable and transparent, explainable and interpretable, privacy-enhanced, and fair with harmful bias managed.',
          page: 12,
          digest_answers_it: true,
        },
        {
          question: 'What does GOVERN 6 address?',
          answer_from_book: 'Third-party AI oversight.',
          page: 20,
          digest_answers_it: true,
        },
        {
          question: 'Which runtime safeguards belong in MANAGE?',
          answer_from_book: 'Circuit-breakers, human-in-the-loop overrides, and production drift monitoring.',
          page: 20,
          digest_answers_it: true,
        },
      ],
    },
  },

  'doc-nist-800-161': {
    version: 2,
    builtAt: SEED_BUILT_AT,
    modelUsed: 'curated-v2',
    statusLabel: 'fast_overview',
    book_type: 'standard',
    audience: 'Risk managers, procurement leads, and DevSecOps platform engineers',
    purpose: 'Establish multi-level C-SCRM governance, criticality-based supplier tiering, and SBOM/provenance software assurance.',
    totalPages: 2,
    totalBookWords: 1150,
    targetWords: 480,
    actualWords: 540,
    ocrPoorPages: [],
    chapters: [
      {
        title: 'Section 2 — Multi-Level C-SCRM & Criticality Analysis',
        start_page: 1,
        end_page: 1,
        type: 'standard',
      },
      {
        title: 'Appendix F — Software Supply Chain, SBOM & Provenance',
        start_page: 2,
        end_page: 2,
        type: 'standard',
      },
    ],
    tldr: {
      lines: [
        {
          text: 'For procurement, security, and platform teams, this standard shows how to structure supply chain risk across enterprise, mission, and system levels and verify software provenance using SBOMs and signed build attestations.',
          pages: [1, 2],
        },
        {
          text: 'Align C-SCRM across three levels—Enterprise (strategy/PMO/tolerance), Mission/Business Process (acquisition & supplier tiering), and Operational System (testing, deployment, disposal).',
          pages: [1],
        },
        {
          text: 'Run criticality analysis first so deep supplier assurance focuses on components where tampering, counterfeiting, or disruption would cause severe mission failure.',
          pages: [1],
        },
        {
          text: 'Operationalize Appendix F (EO 14028 + NIST SSDF SP 800-218) with machine-readable SBOMs, cryptographic build attestations, verified repositories, and continuous monitoring of transitive open-source dependencies.',
          pages: [2],
        },
      ],
      start_with: {
        text: 'Perform a criticality analysis to tier suppliers before demanding deep audits across your entire vendor list.',
        pages: [1],
      },
    },
    summary: {
      purpose: {
        text: 'NIST SP 800-161 Rev. 1 is designed for risk managers, procurement leads, and DevSecOps engineers who need a repeatable Cybersecurity Supply Chain Risk Management (C-SCRM) program covering both vendor governance and software build integrity.',
        pages: [1],
      },
      approach: [
        {
          part: 'Multi-Level C-SCRM & Criticality Analysis',
          text: 'Section 2 aligns C-SCRM across three organizational levels: Enterprise (strategy, PMO, risk tolerance), Mission/Business Process (acquisition lifecycle and supplier tiering), and Operational System (testing, deployment, disposal). Criticality analysis pinpoints high-impact components where tampering, counterfeiting, or supplier disruption would cause severe mission failure.',
          pages: [1],
        },
        {
          part: 'Appendix F — Software Supply Chain, SBOM & Provenance',
          text: 'Integrating Executive Order 14028 and NIST SSDF (SP 800-218), Appendix F emphasizes machine-readable SBOMs, cryptographic build attestations, verified software repositories, structured vulnerability disclosure handling, and continuous monitoring of transitive open-source dependencies.',
          pages: [2],
        },
      ],
      after_reading:
        'You can tier suppliers by mission criticality, embed C-SCRM gates into acquisition and disposal, and enforce SBOM and cryptographic provenance checks in CI/CD pipelines.',
      limits: [
        {
          text: 'Generating an SBOM only creates visibility; teams must continuously correlate SBOM components against vulnerability advisories and block unverified builds.',
          beyond_the_book: true,
        },
      ],
      wordCount: 280,
    },
    key_insights: [
      {
        id: 'ins-161-1',
        rank: 1,
        insight: 'Criticality analysis prevents wasting deep supply chain audits on low-impact vendors.',
        why_it_matters:
          'Treating every supplier identically creates review backlogs while critical single-point-of-failure components go unverified.',
        apply_it:
          'Score components by mission-failure impact from tampering, counterfeiting, or disruption before assigning supplier assurance tiers.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-161-2',
        rank: 2,
        insight: 'C-SCRM fails if confined to IT—it must connect Enterprise PMO, Mission Acquisition, and System Operations.',
        why_it_matters:
          'Security teams cannot retroactively fix weak contract terms signed at acquisition or unmanaged hardware at disposal.',
        apply_it:
          'Place C-SCRM checkpoints across PMO policy, procurement contracts, and system deployment/disposal runbooks.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-161-3',
        rank: 3,
        insight: 'Transitive open-source dependencies carry hidden supply chain exposure that direct dependency lists miss.',
        why_it_matters:
          'Most modern software vulnerabilities and poisoned packages enter through third- or fourth-level transitive libraries.',
        apply_it:
          'Generate machine-readable SBOMs in CI and monitor transitive packages continuously against vulnerability feeds.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-161-4',
        rank: 4,
        insight: 'Cryptographic build attestations and verified repositories prove artifact provenance beyond simple checksums.',
        why_it_matters:
          'Attackers who compromise build servers can regenerate hashes for tampered binaries unless provenance is cryptographically attested.',
        apply_it:
          'Require signed build attestations and pull dependencies exclusively from verified repositories.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-161-5',
        rank: 5,
        insight: 'Appendix F bridges Executive Order 14028 mandates directly into NIST SSDF (SP 800-218) engineering practices.',
        why_it_matters:
          'Aligning acquisition requirements with SSDF gives software producers and buyers one verifiable standard.',
        apply_it:
          'Require SSDF-aligned vulnerability disclosure handling and SBOM delivery in software vendor contracts.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-161-6',
        rank: 6,
        insight: 'Supply chain risk continues through system disposal, not just acquisition and deployment.',
        why_it_matters:
          'Decommissioned hardware and retained credentials can leak sensitive data or re-enter grey markets.',
        apply_it:
          'Include verified media sanitization and supplier access revocation in operational disposal checklists.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-161-7',
        rank: 7,
        insight: 'Vulnerability disclosure handling is a first-class software supply chain control.',
        why_it_matters:
          'Vendors without clear disclosure channels leave downstream consumers exposed during active exploitation windows.',
        apply_it:
          'Verify that tier-1 software suppliers publish and honor structured vulnerability disclosure policies.',
        pages: [2],
        verificationStatus: 'supported',
      },
    ],
    point: {
      text: 'NIST SP 800-161 Rev. 1 builds defense-in-depth across supply chains by linking three-level C-SCRM governance and criticality-based supplier tiering with Appendix F software provenance controls (SBOMs, cryptographic attestations, and transitive dependency monitoring).',
      pages: [1, 2],
    },
    core_ideas: [
      {
        id: 'ci-161-1',
        claim: 'C-SCRM operates across three aligned tiers: Enterprise, Mission/Business Process, and Operational System.',
        reasoning:
          'Linking PMO risk tolerance to acquisition tiering and system lifecycle testing/disposal eliminates handoff gaps.',
        pages: [1],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-csf-2',
            bookTitle: 'NIST CSF 2.0',
            page: 1,
            difference: 'CSF 2.0 introduces GV.SC at the governance level; SP 800-161 defines the full three-level operating model.',
          },
        ],
      },
      {
        id: 'ci-161-2',
        claim: 'Criticality analysis identifies components where tampering, counterfeiting, or disruption causes severe mission failure.',
        reasoning:
          'Prioritizing by criticality directs deep assurance effort to the highest-consequence suppliers.',
        pages: [1],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-161-3',
        claim: 'Appendix F integrates EO 14028 and NIST SSDF (SP 800-218) around machine-readable SBOMs and cryptographic build attestations.',
        reasoning:
          'Machine-readable inventory plus signed build provenance enables rapid incident scoping and blocks tampered releases.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-800-53',
            bookTitle: 'NIST SP 800-53 Rev. 5',
            page: 3,
            difference: 'SP 800-53 defines SR-3/SR-6/SR-11 control requirements; Appendix F specifies SBOM and SSDF implementation.',
          },
        ],
      },
      {
        id: 'ci-161-4',
        claim: 'Verified software repositories and continuous transitive dependency monitoring close open-source supply chain blind spots.',
        reasoning:
          'Tracking nested dependencies catches upstream compromises immediately when disclosures drop.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-161-5',
        claim: 'Vulnerability disclosure handling must be verified across critical software suppliers.',
        reasoning:
          'Timely vendor notification reduces the exposure window between discovery and patching.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
      },
    ],
    details: [
      {
        id: 'ed-161-1',
        text: 'Three aligned organizational levels for end-to-end supply chain risk management.',
        exact: 'Enterprise (strategy/PMO/tolerance) · Mission/Business Process (acquisition/tiering) · Operational System (testing/deployment/disposal)',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-161-2',
        text: 'Appendix F technical pillars for securing software supply chains.',
        exact: 'EO 14028 + NIST SSDF (SP 800-218) · Machine-readable SBOMs · Cryptographic build attestations · Verified repositories · Transitive OSS monitoring',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    do: [
      {
        id: 'act-161-1',
        action: 'Run a criticality analysis to identify mission-critical components and assign supplier assurance tiers inside the acquisition lifecycle.',
        when: 'When standing up C-SCRM or onboarding new hardware/software vendors.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-161-2',
        action: 'Require machine-readable SBOMs, cryptographic build attestations, verified repositories, and continuous monitoring of transitive open-source dependencies.',
        when: 'For internal CI/CD builds and tier-1 third-party software deliveries.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    watch_out: [
      {
        id: 'wo-161-1',
        text: 'Tracking only direct dependencies while ignoring transitive open-source libraries leaves deep supply-chain compromises invisible during zero-day response.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'wo-161-2',
        text: 'Skipping criticality analysis and applying uniform paperwork to every vendor dilutes assurance effort and misses high-impact tampering vectors.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    chapter_map: [
      {
        chapter: 'Section 2 — Multi-Level C-SCRM & Criticality Analysis',
        pages: [1, 1],
        line: 'Aligns C-SCRM across Enterprise, Mission, and Operational levels and prioritizes high-impact components via criticality analysis.',
        type: 'standard',
        chapter_summary:
          'Section 2 integrates C-SCRM across Enterprise (strategy, PMO, risk tolerance), Mission/Business Process (acquisition lifecycle, supplier tiering), and Operational System levels (testing, deployment, disposal). It uses criticality analysis to pinpoint components where tampering, counterfeiting, or supplier disruption would cause severe mission failure.',
      },
      {
        chapter: 'Appendix F — Software Supply Chain, SBOM & Provenance',
        pages: [2, 2],
        line: 'Operationalizes EO 14028 and NIST SSDF (SP 800-218) with SBOMs, build attestations, verified repos, and transitive dependency monitoring.',
        type: 'standard',
        chapter_summary:
          'Appendix F combines Executive Order 14028 and NIST SSDF (SP 800-218) guidance for software supply chain security. It highlights machine-readable SBOMs, cryptographic build attestations, verified software repositories, structured vulnerability disclosure handling, and continuous monitoring of transitive open-source dependencies.',
      },
    ],
    beyond_the_book: [
      {
        text: 'Common open-source implementations include CycloneDX/SPDX SBOM generators (such as Syft) paired with Sigstore Cosign to verify SLSA provenance attestations.',
      },
    ],
    verification: {
      deterministicDropped: 0,
      modelChecked: 10,
      supportedCount: 10,
      fixedCount: 0,
      removedCount: 0,
    },
    coverage: {
      scorePct: 100,
      answered: 4,
      total: 4,
      refinedOnce: false,
      questions: [
        {
          question: 'What are the three organizational levels of C-SCRM?',
          answer_from_book: 'Enterprise, Mission/Business Process, and Operational System levels.',
          page: 1,
          digest_answers_it: true,
        },
        {
          question: 'What is the goal of criticality analysis?',
          answer_from_book: 'Identify high-impact components where tampering, counterfeiting, or supplier disruption would cause severe mission failure.',
          page: 1,
          digest_answers_it: true,
        },
        {
          question: 'Which Executive Order and NIST standard does Appendix F integrate?',
          answer_from_book: 'Executive Order 14028 and NIST SSDF (SP 800-218).',
          page: 2,
          digest_answers_it: true,
        },
        {
          question: 'Which dependency class must be continuously monitored alongside SBOMs?',
          answer_from_book: 'Transitive open-source dependencies.',
          page: 2,
          digest_answers_it: true,
        },
      ],
    },
  },

  'doc-zt-tls13': {
    version: 2,
    builtAt: SEED_BUILT_AT,
    modelUsed: 'curated-v2',
    statusLabel: 'fast_overview',
    book_type: 'practitioner',
    audience: 'Network architects, blue-team defenders, and platform security engineers',
    purpose: 'Combine SP 800-207 Zero Trust Control/Data Plane separation with RFC 8446 TLS 1.3 forward secrecy and 0-RTT safety.',
    totalPages: 2,
    totalBookWords: 1250,
    targetWords: 510,
    actualWords: 590,
    ocrPoorPages: [],
    chapters: [
      {
        title: 'SP 800-207 — Logical Components of Zero Trust',
        start_page: 1,
        end_page: 1,
        type: 'practitioner',
      },
      {
        title: 'RFC 8446 — TLS 1.3 1-RTT Handshake & 0-RTT Replay Boundary',
        start_page: 2,
        end_page: 2,
        type: 'practitioner',
      },
    ],
    tldr: {
      lines: [
        {
          text: 'For network and security architects, this guide shows how to split Zero Trust policy decisions from data-plane enforcement and lock down transport security with TLS 1.3 forward secrecy while avoiding 0-RTT replay traps.',
          pages: [1, 2],
        },
        {
          text: 'Separate the Control Plane—Policy Engine (PE) + Policy Administrator (PA)—from the Data Plane Policy Enforcement Point (PEP) so every session is continuously evaluated.',
          pages: [1],
        },
        {
          text: 'TLS 1.3 strips legacy ciphers (RC4, 3DES, CBC, static RSA, SHA-1/MD5), mandates AEAD + ephemeral (EC)DHE for Perfect Forward Secrecy, and encrypts server certificates in 1-RTT.',
          pages: [2],
        },
        {
          text: 'Never enable TLS 1.3 0-RTT early data on non-idempotent endpoints because resumption PSKs lack server-freshness guarantees and are replayable.',
          pages: [2],
        },
      ],
      start_with: {
        text: 'Audit your ingress gateways and service-mesh links to verify TLS 1.3 AEAD + ECDHE enforcement and confirm 0-RTT is disabled on state-changing routes.',
        pages: [2],
      },
    },
    summary: {
      purpose: {
        text: 'This technical brief pairs NIST SP 800-207 (Zero Trust Architecture) with RFC 8446 (TLS 1.3) for network architects, blue-team defenders, and platform engineers building identity-aware, cryptographically protected application access.',
        pages: [1],
      },
      approach: [
        {
          part: 'SP 800-207 — Control Plane vs. Data Plane',
          text: 'Zero Trust separates the Control Plane from the Data Plane. Inside the Policy Decision Point (PDP), the Policy Engine (PE) computes dynamic grant, deny, or revoke decisions using trust algorithms fed by CDM, SIEM, threat intelligence, and PKI; the Policy Administrator (PA) mints session-specific tokens or credentials and commands the Data Plane Policy Enforcement Point (PEP) to allow or terminate the connection.',
          pages: [1],
        },
        {
          part: 'RFC 8446 — TLS 1.3 1-RTT Handshake & 0-RTT Replay Boundary',
          text: 'TLS 1.3 removes weak legacy primitives (RC4, DES, 3DES, SHA-1, MD5, CBC mode, static RSA) and mandates AEAD ciphers paired with ephemeral (EC)DHE key exchange for Perfect Forward Secrecy. In 1-RTT mode, the client sends ClientHello plus key_share so the server derives handshake keys immediately and encrypts Certificate and CertificateVerify. Optional 0-RTT early data uses a resumption PSK without server-freshness guarantees, introducing replay risk unless strictly limited to idempotent endpoints with anti-replay caches.',
          pages: [2],
        },
      ],
      after_reading:
        'You can architect a clean PE/PA/PEP Zero Trust control-and-data-plane split, enforce TLS 1.3 1-RTT with forward secrecy, and safely bound or disable 0-RTT early data.',
      limits: [
        {
          text: 'Perfect Forward Secrecy protects past recorded ciphertext against future long-term private-key theft, but does not stop an active real-time attacker who already holds a stolen private key.',
          beyond_the_book: true,
        },
      ],
      wordCount: 318,
    },
    key_insights: [
      {
        id: 'ins-zt-1',
        rank: 1,
        insight: 'The Policy Engine (PE) decides trust; the Policy Administrator (PA) issues session credentials; the PEP only enforces.',
        why_it_matters:
          'Separating decision logic from data-plane enforcement allows instant session revocation when SIEM or CDM signals shift.',
        apply_it:
          'Feed real-time EDR/CDM device posture and SIEM alerts into your PE so the PA can revoke active PEP sessions automatically.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-zt-2',
        rank: 2,
        insight: 'TLS 1.3 makes Perfect Forward Secrecy mandatory by eliminating static RSA key exchange.',
        why_it_matters:
          'Passive adversaries harvesting encrypted traffic today cannot decrypt it years later even if they compromise the server’s long-term private key.',
        apply_it:
          'Disable legacy TLS 1.0/1.1 and non-PFS TLS 1.2 RSA suites across all PEPs and API gateways.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-zt-3',
        rank: 3,
        insight: 'Sending key_share inside ClientHello cuts the TLS 1.3 handshake to 1-RTT and encrypts server certificates.',
        why_it_matters:
          'Faster handshakes remove latency excuses for skipping encryption, while encrypted Certificate messages shield metadata from passive observers.',
        apply_it:
          'Verify ingress proxies negotiate TLS 1.3 1-RTT with X25519 or P-256 ephemeral key shares.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-zt-4',
        rank: 4,
        insight: 'TLS 1.3 0-RTT early data is replayable because it lacks server-freshness guarantees.',
        why_it_matters:
          'An attacker on the network can replay a 0-RTT POST request to duplicate financial transfers, password resets, or admin mutations.',
        apply_it:
          'Disable 0-RTT globally or restrict it exclusively to strictly idempotent GET endpoints backed by anti-replay caches.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-zt-5',
        rank: 5,
        insight: 'Restricting TLS 1.3 strictly to AEAD ciphers eliminates entire classes of CBC padding-oracle attacks.',
        why_it_matters:
          'Authenticated encryption binds confidentiality and integrity together in a single primitive.',
        apply_it:
          'Standardize on AEAD suites (AES-GCM or ChaCha20-Poly1305) across service-mesh and gateway TLS policies.',
        pages: [2],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-zt-6',
        rank: 6,
        insight: 'Zero Trust trust algorithms combine multiple telemetry feeds—CDM, SIEM, threat intel, and PKI—rather than relying on a single password login.',
        why_it_matters:
          'Per-session multi-signal scoring catches compromised laptops even when the user’s primary credential is valid.',
        apply_it:
          'Integrate PKI workload/device certificates alongside SIEM risk scores in your Policy Engine evaluation rules.',
        pages: [1],
        verificationStatus: 'supported',
      },
      {
        id: 'ins-zt-7',
        rank: 7,
        insight: 'The Policy Administrator generates session-specific credentials rather than granting broad static subnet access.',
        why_it_matters:
          'Short-lived, per-session tokens eliminate the lateral-movement blast radius of flat perimeter VPNs.',
        apply_it:
          'Replace broad-subnet VPN tunnels with per-application PEP proxies issuing ephemeral session credentials.',
        pages: [1],
        verificationStatus: 'supported',
      },
    ],
    point: {
      text: 'Zero Trust (SP 800-207) eliminates implicit network trust by splitting dynamic Control Plane decisions (PE + PA) from per-session Data Plane enforcement (PEP), secured on the wire by TLS 1.3’s mandatory 1-RTT AEAD + ephemeral (EC)DHE forward secrecy.',
      pages: [1, 2],
    },
    core_ideas: [
      {
        id: 'ci-zt-1',
        claim: 'Zero Trust splits the Control Plane (PDP = Policy Engine + Policy Administrator) from the Data Plane (Policy Enforcement Point).',
        reasoning:
          'Centralizing trust scoring in the PE while keeping session minting/teardown in the PA lets the PEP grant or revoke per-session access dynamically.',
        pages: [1],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-zt-2',
        claim: 'Policy Engine trust algorithms continuously ingest CDM, SIEM, threat intelligence, and PKI signals.',
        reasoning:
          'Static perimeter location is replaced by real-time device, identity, and threat posture.',
        pages: [1],
        depth: 'brief',
        verificationStatus: 'supported',
        alsoIn: [
          {
            bookId: 'doc-nist-800-53',
            bookTitle: 'NIST SP 800-53 Rev. 5',
            page: 3,
            difference: 'SP 800-53 SC-7/SC-8 sets the boundary and transit control requirements that Zero Trust PEPs and TLS 1.3 implement.',
          },
        ],
      },
      {
        id: 'ci-zt-3',
        claim: 'TLS 1.3 removes legacy ciphers (RC4, DES, 3DES, SHA-1, MD5, CBC, static RSA) and mandates AEAD + ephemeral (EC)DHE.',
        reasoning:
          'Eliminating legacy fallbacks guarantees Perfect Forward Secrecy and authenticated encryption on every session.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-zt-4',
        claim: 'TLS 1.3 achieves a 1-RTT handshake by sending ClientHello + key_share together and encrypts Certificate and CertificateVerify.',
        reasoning:
          'Server handshake keys are derived immediately, reducing latency while shielding certificate metadata from passive inspection.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
      },
      {
        id: 'ci-zt-5',
        claim: 'Optional TLS 1.3 0-RTT early data carries replay risk and must be restricted to idempotent endpoints with anti-replay caches.',
        reasoning:
          'Resumption PSK early data arrives before a fresh server challenge, enabling network replay attacks on state-changing operations.',
        pages: [2],
        depth: 'brief',
        verificationStatus: 'supported',
      },
    ],
    details: [
      {
        id: 'ed-zt-1',
        text: 'Zero Trust plane separation: PE computes grant/deny/revoke via CDM, SIEM, threat intel, and PKI; PA issues session credentials and instructs PEP.',
        exact: 'Control Plane: PDP = Policy Engine (PE) + Policy Administrator (PA) · Data Plane: Policy Enforcement Point (PEP)',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-zt-2',
        text: 'TLS 1.3 (RFC 8446) strictly eliminates weak legacy primitives and requires authenticated encryption + forward secrecy.',
        exact: 'Removed: RC4, DES, 3DES, SHA-1, MD5, CBC mode, static RSA · Mandated: AEAD + ephemeral (EC)DHE',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'ed-zt-3',
        text: '1-RTT encrypted handshake flow completes setup in one round trip while encrypting server certificates.',
        exact: 'ClientHello + key_share → immediate handshake keys → encrypted Certificate & CertificateVerify',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    do: [
      {
        id: 'act-zt-1',
        action: 'Connect CDM, SIEM, threat intelligence, and PKI feeds into your Policy Engine and issue per-session credentials via the Policy Administrator to your PEP.',
        when: 'When migrating from flat perimeter VPNs to Zero Trust application access.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'act-zt-2',
        action: 'Enforce TLS 1.3 (AEAD + ephemeral ECDHE) on all PEPs and APIs, and restrict 0-RTT early data strictly to idempotent endpoints with anti-replay caches (or disable 0-RTT).',
        when: 'During gateway hardening, service-mesh rollouts, and TLS audits.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    watch_out: [
      {
        id: 'wo-zt-1',
        text: 'Enabling TLS 1.3 0-RTT early data on POST/PUT or state-changing API endpoints allows network attackers to replay packets and duplicate sensitive actions.',
        pages: [2],
        depth: 'core',
        verificationStatus: 'supported',
      },
      {
        id: 'wo-zt-2',
        text: 'Treating a single perimeter VPN login as trusted for the entire LAN exposes internal subnets to lateral movement after one phished laptop.',
        pages: [1],
        depth: 'core',
        verificationStatus: 'supported',
      },
    ],
    chapter_map: [
      {
        chapter: 'SP 800-207 — Logical Components of Zero Trust',
        pages: [1, 1],
        line: 'Separates Control Plane decisions (Policy Engine + Policy Administrator) from Data Plane enforcement (PEP) driven by live trust signals.',
        type: 'practitioner',
        chapter_summary:
          'SP 800-207 splits Zero Trust into a Control Plane and a Data Plane. The Policy Decision Point (PDP) combines the Policy Engine (PE)—which computes grant, deny, or revoke decisions using trust algorithms and inputs from CDM, SIEM, threat intelligence, and PKI—with the Policy Administrator (PA), which generates session-specific credentials and commands the Policy Enforcement Point (PEP) to allow or terminate traffic.',
      },
      {
        chapter: 'RFC 8446 — TLS 1.3 1-RTT Handshake & 0-RTT Replay Boundary',
        pages: [2, 2],
        line: 'Mandates AEAD ciphers and ephemeral (EC)DHE in 1-RTT with encrypted certificates, and warns of 0-RTT early-data replay risk.',
        type: 'practitioner',
        chapter_summary:
          'RFC 8446 strips legacy ciphers (RC4, DES, 3DES, SHA-1, MD5, CBC, static RSA) and requires AEAD ciphers with ephemeral (EC)DHE for Perfect Forward Secrecy. In 1-RTT mode, ClientHello includes key_share so handshake keys are derived immediately and Certificate plus CertificateVerify travel encrypted. Optional 0-RTT early data uses a resumption PSK without server-freshness guarantees, exposing replay risk unless constrained to strictly idempotent endpoints with anti-replay caches.',
      },
    ],
    beyond_the_book: [
      {
        text: 'Use `openssl s_client -connect <host>:443 -tls1_3 -brief -servername <host> </dev/null` to verify TLSv1.3, AEAD cipher suite, and X25519/P-256 ephemeral key share on a live gateway.',
      },
    ],
    verification: {
      deterministicDropped: 0,
      modelChecked: 11,
      supportedCount: 11,
      fixedCount: 0,
      removedCount: 0,
    },
    coverage: {
      scorePct: 100,
      answered: 4,
      total: 4,
      refinedOnce: false,
      questions: [
        {
          question: 'Which two components make up the Zero Trust Policy Decision Point (PDP)?',
          answer_from_book: 'Policy Engine (PE) and Policy Administrator (PA).',
          page: 1,
          digest_answers_it: true,
        },
        {
          question: 'What input feeds inform the Policy Engine trust algorithm?',
          answer_from_book: 'CDM, SIEM, threat intelligence, and PKI.',
          page: 1,
          digest_answers_it: true,
        },
        {
          question: 'Why does TLS 1.3 complete in 1-RTT with encrypted certificates?',
          answer_from_book: 'The client sends ClientHello + key_share so the server derives handshake keys immediately and encrypts Certificate and CertificateVerify.',
          page: 2,
          digest_answers_it: true,
        },
        {
          question: 'When is TLS 1.3 0-RTT early data safe to allow?',
          answer_from_book: 'Only on strictly idempotent endpoints with anti-replay caches, due to replay risk.',
          page: 2,
          digest_answers_it: true,
        },
      ],
    },
  },
};
