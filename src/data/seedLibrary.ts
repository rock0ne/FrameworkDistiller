import type { AppDatabaseSnapshot } from '../types';
import { SEED_BOOK_DIGESTS } from './seedDigests';

const BASE_TIME = Date.now() - 2 * 60 * 60 * 1000;

export function createSeedSnapshot(): AppDatabaseSnapshot {
  const now = Date.now();

  const snapshot: AppDatabaseSnapshot = {
    version: 1,
    exportedAt: now,
    documents: [
      {
        id: 'doc-nist-csf-2',
        title: 'NIST Cybersecurity Framework (CSF) 2.0',
        shortCode: 'NIST CSF 2.0',
        category: 'NIST Framework',
        format: 'oscal-json',
        version: '2.0 (Final Release)',
        publicationDate: '2024-02-26',
        sourceUrl: 'https://csrc.nist.gov/pubs/cswp/29/the-nist-cybersecurity-framework-csf-20/final',
        sha256: 'a94d8c3e7f1b520c4e91f6d0b82a137c9d4e8f21a5b6c7d8e9f0123456789abc',
        createdAt: BASE_TIME,
        updatedAt: BASE_TIME,
        lens: 'audit',
        distilledWith: 'curated',
        charCount: 14820,
        sampledCharCount: 14820,
        tldr: {
          oneLiner:
            'CSF 2.0 puts Govern (GV) at the center of Identify, Protect, Detect, Respond, and Recover to turn cybersecurity into an enterprise risk discipline.',
          keyBullets: [
            'Govern (GV) aligns risk appetite, executive oversight (GV.OV), and supply chain (GV.SC) across all other functions.',
            'Current vs. Target Organizational Profiles replace generic checklists with business-prioritized gap roadmaps.',
            'Tiers 1–4 measure governance rigor—not pass/fail audit compliance; map outcomes to SP 800-53 for implementation.',
          ],
          bottomLineAction:
            'Draft a 1-page Current-vs-Target Profile starting with GV.RM/GV.OV and map your top 5 risk gaps directly to SP 800-53 controls.',
        },
        hook:
          'Most security programs fail not because they lack tools, but because leadership treats cybersecurity as an IT checklist rather than an enterprise risk discipline. NIST CSF 2.0 rewrites that playbook by placing Govern (GV) at the center—giving CISOs, auditors, and engineers one shared outcome language from boardroom appetite down to SOC detection.',
        summary:
          'NIST CSF 2.0 elevates Governance (GV) into a foundational sixth core function that wraps around Identify, Protect, Detect, Respond, and Recover. Rather than prescribing rigid technical checklists, CSF 2.0 defines risk-based organizational outcomes that map cleanly into technical control catalogs like NIST SP 800-53 Rev. 5 and supply chain programs like SP 800-161.',
        visualTakeaways: [
          'GOVERN (GV) sits at the center of the wheel—driving risk appetite, roles, policy, and supply chain oversight across all other five functions.',
          'Broadened scope from critical infrastructure to every organization size via Organizational Profiles and Implementation Tiers (1–4).',
          'Explicit Cyber Supply Chain Risk Management (GV.SC) integrates third-party risk directly into enterprise governance.',
          'CSF 2.0 defines WHAT outcomes to achieve; SP 800-53 Rev. 5 defines HOW to implement and test the underlying controls.',
        ],
        chapters: [
          {
            id: 'ch-csf-1',
            index: 1,
            title: 'Chapter 1: Govern (GV) — Enterprise Risk & Supply Chain Anchor',
            refLabel: 'GV Core Function',
            coreIdea:
              'Establishes mission context, risk tolerance, accountability, oversight, and third-party supply chain expectations before buying or configuring a single technical tool.',
            keyTakeaways: [
              'GV.OC and GV.RM anchor security spend to explicit business mission & legal obligations.',
              'GV.OV requires ongoing executive oversight and course-correction—not shelfware policies.',
              'GV.SC embeds supply chain risk tiers directly into enterprise governance.',
            ],
          },
          {
            id: 'ch-csf-2',
            index: 2,
            title: 'Chapter 2: Identify (ID) & Protect (PR) — Asset Visibility & Safeguards',
            refLabel: 'ID & PR Functions',
            coreIdea:
              'Maps crown-jewel assets, identities, and threat exposure, then enforces preventive controls across IAM, data protection, platform hardening, and resilience.',
            keyTakeaways: [
              'ID.AM covers identities and data flows alongside hardware/software inventories.',
              'PR.AA unifies phishing-resistant authentication, least privilege, and identity lifecycle.',
              'PR.DS and PR.PS operationalize encryption and configuration baselines.',
            ],
          },
          {
            id: 'ch-csf-3',
            index: 3,
            title: 'Chapter 3: Detect (DE), Respond (RS) & Recover (RC) — Operational Resilience',
            refLabel: 'DE & RS Functions',
            coreIdea:
              'Links continuous monitoring and adverse-event triage directly into rapid containment, forensic preservation, and integrity-verified recovery.',
            keyTakeaways: [
              'DE.CM feeds raw telemetry; DE.AE correlates anomalies to declare verified incidents.',
              'RS.MI isolates threats while preserving legal and forensic integrity.',
              'RC.RP verifies backup cleanliness before restoring production services.',
            ],
          },
          {
            id: 'ch-csf-4',
            index: 4,
            title: 'Chapter 4: Organizational Profiles & Implementation Tiers',
            refLabel: 'Section 3.1-3.2',
            coreIdea:
              'Translates the universal CSF Core into a Current-vs-Target gap roadmap without misusing Tiers 1–4 as a pass/fail compliance certification.',
            keyTakeaways: [
              'Current vs. Target Profiles drive prioritized, budget-justified remediation roadmaps.',
              'Tier 4 (Adaptive) is only cost-effective when threat impact justifies the overhead.',
            ],
          },
        ],
        keyOutcomes: [
          {
            id: 'out-csf-1',
            statement: 'Articulate why NIST CSF 2.0 elevated Govern (GV) into a cross-cutting sixth function and how it steers ID, PR, DE, RS, and RC.',
            verificationPrompt: 'Explain to an executive in 90 seconds how GV.RM and GV.OV change security budget decisions compared to CSF 1.1.',
            sourceRef: 'GV Core Function',
            attained: true,
            attainedAt: BASE_TIME + 50000,
          },
          {
            id: 'out-csf-2',
            statement: 'Construct a Current-vs-Target Organizational Profile gap plan and map priority CSF subcategories directly to SP 800-53 Rev. 5 controls.',
            verificationPrompt: 'Pick PR.AA and DE.CM and trace which concrete SP 800-53 controls and evidence artifacts prove them.',
            sourceRef: 'Section 3.1 Profiles',
            attained: false,
          },
          {
            id: 'out-csf-3',
            statement: 'Refute the audit misconception that CSF Implementation Tier 4 is a mandatory compliance certification.',
            verificationPrompt: 'Describe a business unit where Tier 2 or Tier 3 is the optimal risk-informed target.',
            sourceRef: 'Section 3.2 Tiers',
            attained: true,
            attainedAt: BASE_TIME + 70000,
          },
          {
            id: 'out-csf-4',
            statement: 'Trace an active ransomware intrusion end-to-end across DE.CM → DE.AE → RS.MA → RS.MI → RC.RP.',
            verificationPrompt: 'Name the exact operational handoff between DE.AE and RS.MI and the backup trap in RC.RP.',
            sourceRef: 'DE & RS Functions',
            attained: false,
          },
        ],
        keyPoints: [
          {
            id: 'kp-csf-1',
            title: 'Govern (GV) as Cross-Cutting Anchor',
            detail:
              'GV.OC (Organizational Context), GV.RM (Risk Management Strategy), GV.RR (Roles & Responsibilities), GV.PO (Policy), GV.OV (Oversight), and GV.SC (Supply Chain) govern priorities before technical controls are chosen.',
            sourceRef: 'GV Core Function',
            importance: 'core',
          },
          {
            id: 'kp-csf-2',
            title: 'Current vs. Target Organizational Profiles',
            detail:
              'Profiles translate high-level CSF outcomes into a tailored gap analysis comparing current security posture against target business-aligned risk tolerance.',
            sourceRef: 'Section 3.1 Profiles',
            importance: 'core',
          },
          {
            id: 'kp-csf-3',
            title: 'Implementation Tiers Are Not Maturity Certifications',
            detail:
              'Tiers 1 (Partial) through 4 (Adaptive) describe rigor of risk governance processes—not a pass/fail audit score. Moving to Tier 4 is only justified when risk reduction outweighs cost.',
            sourceRef: 'Section 3.2 Tiers',
            importance: 'trap',
          },
          {
            id: 'kp-csf-4',
            title: 'Detect (DE) vs. Respond (RS) Handoff',
            detail:
              'DE.CM (Continuous Monitoring) and DE.AE (Adverse Event Analysis) declare an incident; RS.MA (Incident Management) and RS.MI (Mitigation) contain and eradicate it while preserving forensic evidence.',
            sourceRef: 'DE & RS Functions',
            importance: 'supporting',
          },
        ],
        deepProcessing: {
          bigPictureSchema:
            'Think of CSF 2.0 as the executive navigation map of the NIST ecosystem. It anchors enterprise risk appetite (GV), organizes defensive lifecycle outcomes (ID → PR → DE → RS → RC), and hands off technical implementation to SP 800-53 Rev. 5, supply chain depth to SP 800-161, AI-specific risk to AI RMF 1.0, and network architecture to SP 800-207 (Zero Trust).',
          verticalTranslation: {
            cisaAssurance: 'Audit GV.OV board minutes, risk-register exceptions, and Target Profile remediation evidence—never accept an unverified "Tier 4" self-claim.',
            cisspArchitecture: 'Use Current vs. Target Profiles to align enterprise risk appetite with architectural investments across IAM, segmentation, and recovery.',
            cysaDetection: 'Map SIEM correlation rules and threat-intel feeds directly to DE.CM and DE.AE to measure mean-time-to-declare incidents.',
            btl2Telemetry: 'Verify PR.AA and DE.CM using raw Windows Security/Sysmon, EDR process trees, and immutable backup verification logs during RC.RP.',
            teacherExtraction: 'Draw CSF 2.0 as a compass ring where GOVERN is the center needle—without it, teams buy Protect/Detect tools pointing in conflicting directions.',
          },
          comparisons: [
            {
              id: 'cmp-csf-1',
              conceptA: 'NIST CSF 2.0',
              conceptB: 'NIST SP 800-53 Rev. 5',
              similarity: 'Both are authored by NIST and align cybersecurity activities to organizational risk reduction.',
              criticalDifference:
                'CSF 2.0 is outcome-oriented (106 concise subcategories for executive alignment); SP 800-53 is control-oriented (1,000+ granular technical & operational controls with assessment procedures).',
              whenToApply:
                'Use CSF 2.0 to align board strategy, gap assessments, and cross-framework communication; drop into SP 800-53 when designing or auditing concrete control baselines.',
            },
            {
              id: 'cmp-csf-2',
              conceptA: 'CSF 2.0 Govern (GV)',
              conceptB: 'CSF 1.1 Identify (ID.GV)',
              similarity: 'Both address cybersecurity policy, legal requirements, and risk strategy.',
              criticalDifference:
                'CSF 1.1 buried governance as one category inside Identify. CSF 2.0 elevates Govern to a top-level function wrapping all other functions and adds dedicated Oversight (GV.OV) and Supply Chain (GV.SC).',
              whenToApply:
                'When auditing whether leadership actually funds, monitors, and adjusts controls—not just whether a policy PDF exists.',
            },
          ],
          analogies: [
            {
              id: 'an-csf-1',
              concept: 'CSF 2.0 Profiles + SP 800-53 Controls',
              analogy:
                'CSF 2.0 is the architectural blueprint specifying every room and safety exit a hospital needs; SP 800-53 is the building code specifying exact fire-door steel gauge, wiring insulation, and sprinkler pressure.',
              breakdownLimit:
                'Unlike static building codes, cybersecurity Target Profiles must continuously evolve as threat actors and cloud architectures shift.',
            },
          ],
          challenges: [
            {
              id: 'chal-csf-1',
              prompt:
                'A CISO claims their company is "Tier 4 compliant in NIST CSF 2.0" because they bought an EDR and wrote a policy. Using CSF 2.0 Governance (GV) and Tiers concepts, dismantle this misconception and explain how GV connects to SP 800-53 evidence.',
              targetSchemaLinks: ['GV.OV Oversight', 'Tiers vs Compliance', 'Target Profile', 'SP 800-53 Mapping'],
              sourceRef: 'GV Core & Section 3.2',
            },
            {
              id: 'chal-csf-2',
              prompt:
                'Trace how a single ransomware event moves across DE.CM, DE.AE, RS.MA, RS.MI, and RC.RP—and explain what governance decision in GV.RM should already exist before day zero.',
              targetSchemaLinks: ['DE.CM', 'DE.AE', 'RS.MI', 'RC.RP', 'GV.RM Risk Tolerance'],
              sourceRef: 'DE / RS / RC Lifecycle',
            },
          ],
        },
        sections: [
          {
            id: 'sec-csf-1',
            index: 1,
            title: 'GV — Govern Function (Organizational Context, Risk Strategy & Supply Chain)',
            refLabel: 'GV Core Function',
            content:
              'GOVERN (GV): The organization’s cybersecurity risk management strategy, expectations, and policy are established, communicated, and monitored. Categories include GV.OC (Organizational Context: mission, stakeholders, legal/regulatory obligations), GV.RM (Risk Management Strategy: risk appetite and tolerance statements), GV.RR (Roles, Responsibilities, and Authorities), GV.PO (Policy), GV.OV (Oversight: reviewing strategy outcomes and adjusting), and GV.SC (Cybersecurity Supply Chain Risk Management: supplier criticality tiers, contract security clauses, and lifecycle provenance).',
          },
          {
            id: 'sec-csf-2',
            index: 2,
            title: 'ID & PR — Identify Assets & Protect Critical Services',
            refLabel: 'ID & PR Functions',
            content:
              'IDENTIFY (ID) understands current cybersecurity risks via ID.AM (Asset Management: hardware, software, data, identities), ID.RA (Risk Assessment: vulnerabilities, threat intelligence, likelihood/impact), and ID.IM (Improvement). PROTECT (PR) uses safeguards to manage risks: PR.AA (Identity Management, Authentication, and Access Control—least privilege, MFA, phishing-resistant auth), PR.AT (Awareness and Training), PR.DS (Data Security at rest/in transit), PR.PS (Platform Security & configuration management), and PR.IR (Technology Infrastructure Resilience).',
          },
          {
            id: 'sec-csf-3',
            index: 3,
            title: 'DE, RS & RC — Detect, Respond, and Recover Lifecycle',
            refLabel: 'DE & RS Functions',
            content:
              'DETECT (DE) finds and analyzes possible attacks via DE.CM (Continuous Monitoring of networks, endpoints, identities, and external providers) and DE.AE (Adverse Event Analysis: correlating telemetry, estimating scope, declaring incidents). RESPOND (RS) takes action on detected incidents via RS.MA (Incident Management), RS.AN (Analysis), RS.CO (Reporting & Communication), and RS.MI (Containment & Eradication). RECOVER (RC) restores assets and operations via RC.RP (Recovery Plan Execution, backup integrity verification) and RC.CO (Recovery Communication).',
          },
          {
            id: 'sec-csf-4',
            index: 4,
            title: 'Section 3 — Organizational Profiles & Implementation Tiers',
            refLabel: 'Section 3.1-3.2',
            content:
              'A CSF Organizational Profile describes an organization’s Current Profile (outcomes currently achieved) and Target Profile (outcomes needed to meet risk goals). Gap analysis between Current and Target drives prioritized action plans. Implementation Tiers (Tier 1 Partial, Tier 2 Risk Informed, Tier 3 Repeatable, Tier 4 Adaptive) characterize the rigor of cybersecurity risk governance and external coordination. Tiers do not represent a maturity model requiring every organization to reach Tier 4.',
          },
        ],
        commands: [
          {
            id: 'cmd-csf-1',
            title: 'Inspect NIST CSF 2.0 OSCAL Catalog Functions & Subcategories',
            command:
              "jq -r '.catalog.groups[] | \"\\(.id | ascii_upcase) — \\(.title) (\\(.groups | length) categories)\"' NIST_CSF_v2.0_catalog.json",
            shell: 'jq',
            context:
              'When building a Current-vs-Target Organizational Profile from the official NIST OSCAL JSON release, enumerate all 6 Core Functions (GV, ID, PR, DE, RS, RC) programmatically rather than copying static spreadsheets.',
            expectedOutput:
              'Lists GV (6 categories), ID (3), PR (5), DE (2), RS (4), and RC (2) directly from the SHA-256 pinned OSCAL catalog.',
            sourceRef: 'GV Core Function',
            origin: 'lab-verification',
            practiced: true,
            practicedAt: BASE_TIME + 90000,
          },
          {
            id: 'cmd-csf-2',
            title: 'Extract All Supply Chain (GV.SC) Subcategories for Vendor Audit Scope',
            command:
              "jq -r '.catalog.groups[] | select(.id==\"gv\") | .groups[] | select(.id==\"gv.sc\") | .controls[] | \"\\(.id | ascii_upcase): \\(.parts[0].prose)\"' NIST_CSF_v2.0_catalog.json",
            shell: 'jq',
            context:
              'Pulls the exact normative wording of GV.SC-01 through GV.SC-10 when scoping a third-party risk audit or drafting supplier security contract addenda.',
            expectedOutput:
              'Prints all 10 GV.SC subcategories cleanly for mapping into vendor questionnaires or SP 800-161 controls.',
            sourceRef: 'GV Core Function',
            origin: 'lab-verification',
            practiced: false,
          },
        ],
        qaHistory: [],
      },
      {
        id: 'doc-nist-800-53',
        title: 'NIST SP 800-53 Rev. 5 — Security & Privacy Controls',
        shortCode: 'SP 800-53 r5',
        category: 'NIST Control Catalog',
        format: 'oscal-json',
        version: 'Rev. 5 (Update 1)',
        publicationDate: '2020-09-23',
        sourceUrl: 'https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final',
        sha256: 'c41f2e89a70b63d12e45f8901ab23cd45ef67890ab12cd34ef5678901234abcd',
        createdAt: BASE_TIME + 1000,
        updatedAt: BASE_TIME + 1000,
        lens: 'audit',
        distilledWith: 'curated',
        charCount: 18400,
        sampledCharCount: 18400,
        tldr: {
          oneLiner:
            'SP 800-53 Rev. 5 is NIST’s unified catalog of 20 security and privacy control families that turns high-level risk goals into testable technical and operational safeguards.',
          keyBullets: [
            'Outcome-based wording removes federal-only language so enterprises can apply controls across cloud, SaaS, and OT.',
            'Enhancements like AC-2(1) or AU-9(4) scale control rigor cleanly from Low to Moderate and High baselines.',
            'Pair every control with SP 800-53A assessment methods (Examine, Interview, Test) to prove operating effectiveness.',
          ],
          bottomLineAction:
            'Tailor a baseline using common/hybrid inheritance and validate AC-2, AU-2, and SC-7 with raw system telemetry instead of static policy docs.',
        },
        hook:
          'High-level policies never stopped a credential-stuffing attack or a silent log wipe. NIST SP 800-53 Rev. 5 is the engineering & audit blueprint of 20 testable control families that turns strategic governance into enforceable identity, logging, change, and network boundaries.',
        summary:
          'NIST SP 800-53 Rev. 5 is the definitive catalog of 20 security and privacy control families, decoupling control specification from baseline selection (moved to SP 800-53B). Rev. 5 integrates privacy controls directly alongside security controls and introduces dedicated Supply Chain Risk Management (SR) and Personally Identifiable Information Processing (PT) families.',
        visualTakeaways: [
          '20 Control Families with outcome-focused phrasing—removing the word "federal" so private enterprises can adopt directly.',
          'Control Enhancements (e.g., AC-2(1), SC-7(5)) add layered rigor for Moderate/High impact systems.',
          'Paired with SP 800-53A (Assessment Procedures) to define Examine, Interview, and Test evidence methods.',
          'SR (Supply Chain) and SC (System & Communications Protection) directly operationalize CSF 2.0 GV.SC and PR.DS.',
        ],
        chapters: [
          {
            id: 'ch-53-1',
            index: 1,
            title: 'Chapter 1: Access Control (AC) — Identity Lifecycle & Privilege Boundaries',
            refLabel: 'AC Family',
            coreIdea:
              'Governs every identity from provisioning to revocation while splitting conflicting duties (AC-5) and minimizing blast radius (AC-6).',
            keyTakeaways: [
              'AC-2 fails without complete population extracts (IPE) and verified IdP disablement.',
              'AC-6 shrinks blast radius per account; AC-5 requires collusion to abuse high-risk flows.',
            ],
          },
          {
            id: 'ch-53-2',
            index: 2,
            title: 'Chapter 2: Audit (AU) & Configuration Management (CM) — Non-Repudiation & Baselines',
            refLabel: 'AU & CM Families',
            coreIdea:
              'Ensures every security-relevant event is logged, correlated, and tamper-protected (AU-9) while preventing unauthorized configuration drift (CM-3/CM-8).',
            keyTakeaways: [
              'AU-2 + AU-6 + AU-9 form an indivisible triad—compromise AU-9 and attackers erase their tracks.',
              'CM-8 component inventory is the prerequisite for trustworthy CM-3 change control.',
            ],
          },
          {
            id: 'ch-53-3',
            index: 3,
            title: 'Chapter 3: Communications (SC) & Supply Chain (SR) — Transit & Provenance',
            refLabel: 'SC & SR Families',
            coreIdea:
              'Enforces deny-by-default network segmentation (SC-7(5)), cryptographic transit protection (SC-8), and supplier anti-tamper provenance (SR).',
            keyTakeaways: [
              'SC-7(5) flips firewall posture from allow-all to explicit allow-by-exception.',
              'SR controls bridge SP 800-53 straight into SP 800-161 C-SCRM.',
            ],
          },
        ],
        keyOutcomes: [
          {
            id: 'out-53-1',
            statement: 'Design an audit-proof AC-2 / AC-5 / AC-6 control test including IPE completeness checks and verified IdP revocation evidence.',
            verificationPrompt: 'Name the two evidence defects that invalidate a director-signed Excel user access review.',
            sourceRef: 'AC Family',
            attained: true,
            attainedAt: BASE_TIME + 90000,
          },
          {
            id: 'out-53-2',
            statement: 'Architect a tamper-evident AU-2 / AU-6 / AU-9 logging pipeline that survives Domain Admin or cloud root compromise.',
            verificationPrompt: 'Explain how identity isolation and WORM storage satisfy AU-9 against privileged insiders.',
            sourceRef: 'AU Family',
            attained: false,
          },
          {
            id: 'out-53-3',
            statement: 'Connect CM-8 asset inventory completeness directly to CM-3 change control and SC-7(5) boundary enforcement.',
            verificationPrompt: 'Explain why passing CM-3 on ticket samples still fails if CM-8 misses shadow cloud workloads.',
            sourceRef: 'AU & CM Families',
            attained: false,
          },
        ],
        keyPoints: [
          {
            id: 'kp-53-1',
            title: 'AC-2 & AC-6: Account Lifecycle & Least Privilege',
            detail:
              'AC-2 mandates automated provisioning, periodic recertification, and prompt revocation on termination. AC-6 enforces least privilege and privileged-function logging (AC-6(9)).',
            sourceRef: 'AC Family',
            importance: 'core',
          },
          {
            id: 'kp-53-2',
            title: 'AU-2, AU-6 & AU-9: Tamper-Evident Audit Pipeline',
            detail:
              'Logging alone fails audits. AU-2 defines auditable events, AU-6 mandates correlation & review, and AU-9 protects audit logs from unauthorized deletion/modification via separate privileged boundaries.',
            sourceRef: 'AU Family',
            importance: 'core',
          },
          {
            id: 'kp-53-3',
            title: 'SC-7 & SC-8: Boundary Protection & Transmission Confidentiality',
            detail:
              'SC-7 enforces deny-by-default egress/ingress filtering (SC-7(5)) and network segmentation. SC-8 requires cryptographic protection (e.g., TLS 1.3) for data in transit.',
            sourceRef: 'SC Family',
            importance: 'core',
          },
          {
            id: 'kp-53-4',
            title: 'Auditee Trap: Stale IPE on Access Reviews (AC-2)',
            detail:
              'Auditees often present a signed spreadsheet for AC-2 without proving completeness/accuracy of the user population extract (IPE) or showing evidence that revoked accounts were actually disabled in the IdP.',
            sourceRef: 'AC-2 Assessment',
            importance: 'trap',
          },
        ],
        deepProcessing: {
          bigPictureSchema:
            'SP 800-53 Rev. 5 is the engine room of NIST risk management. Where CSF 2.0 sets strategic targets, SP 800-53 supplies testable control specifications (AC, AU, CM, IA, IR, SC, SR), SP 800-53B selects Low/Moderate/High baselines, and SP 800-53A defines how auditors verify operating effectiveness.',
          verticalTranslation: {
            cisaAssurance: 'Re-perform IPE extraction queries for AC-2/CM-8 and sample privileged session logs under AC-6(9) and AU-9 immutability.',
            cisspArchitecture: 'Layer preventive controls (AC-6, SC-7) with detective controls (AU-6) so no single control failure creates a silent breach.',
            cysaDetection: 'Alert immediately on Event ID 1102 / CloudTrail StopLogging (AU-9 violations) and out-of-band IAM role creation (CM-3 bypass).',
            btl2Telemetry: 'Correlate IdP revocation timestamps, Kerberos TGT issuance, and WORM SIEM ingest hashes to prove logs were untouched.',
            teacherExtraction: 'Teach the AU-2 / AU-6 / AU-9 triad as Vault Cameras + Active Guards + Offsite Bunker—students remember all three control numbers effortlessly.',
          },
          comparisons: [
            {
              id: 'cmp-53-1',
              conceptA: 'AC-6 (Least Privilege)',
              conceptB: 'AC-5 (Separation of Duties)',
              similarity: 'Both constrain identity permissions to shrink insider threat and compromised-credential blast radius.',
              criticalDifference:
                'AC-6 limits a user to the minimum access needed for their role; AC-5 splits conflicting functions (e.g., code author vs. production deployer) across two distinct individuals so no single person can commit and conceal fraud.',
              whenToApply:
                'Enforce AC-6 everywhere via RBAC/ABAC and JIT elevation; enforce AC-5 on high-risk workflows like CI/CD deploys, wire transfers, and key ceremonies.',
            },
            {
              id: 'cmp-53-2',
              conceptA: 'CM-3 (Configuration Change Control)',
              conceptB: 'CM-8 (System Component Inventory)',
              similarity: 'Both preserve predictable, known-good system state.',
              criticalDifference:
                'CM-8 tells you WHAT exists right now; CM-3 governs HOW approved modifications transition systems from one authorized baseline to the next.',
              whenToApply:
                'You cannot audit CM-3 completeness without an accurate CM-8 inventory—otherwise shadow IT bypasses change control completely.',
            },
          ],
          analogies: [
            {
              id: 'an-53-1',
              concept: 'AU-2 + AU-6 + AU-9 Logging Triad',
              analogy:
                'AU-2 is installing security cameras on the vault doors; AU-6 is having guards actively review alerts; AU-9 is storing the recordings in a locked bunker the vault manager cannot erase.',
              breakdownLimit:
                'Digital attackers can also flood SIEM queues (alert fatigue), so AU-6 requires automated correlation rules, not just human log reading.',
            },
          ],
          challenges: [
            {
              id: 'chal-53-1',
              prompt:
                'Explain why passing AC-2 (Account Management) and CM-3 (Change Control) still leaves a critical blind spot if AU-9 (Protection of Audit Information) is misconfigured in a cloud production environment.',
              targetSchemaLinks: ['AC-2', 'CM-3', 'AU-9', 'Separation of Duties AC-5'],
              sourceRef: 'AC, CM & AU Families',
            },
          ],
        },
        sections: [
          {
            id: 'sec-53-1',
            index: 1,
            title: 'AC — Access Control (AC-2, AC-5, AC-6, AC-17)',
            refLabel: 'AC Family',
            content:
              'AC-2 (Account Management): Define account types, assign managers, enforce approvals, disable inactive/terminated accounts promptly, and review privileges periodically. AC-5 (Separation of Duties): Separate conflicting duties to prevent malevolent activity without collusion. AC-6 (Least Privilege): Authorize only accesses necessary to accomplish assigned tasks; log privileged execution (AC-6(9)). AC-17 (Remote Access): Authorize, encrypt, and route remote access through managed access control points.',
          },
          {
            id: 'sec-53-2',
            index: 2,
            title: 'AU & CM — Audit Integrity & Configuration Management',
            refLabel: 'AU & CM Families',
            content:
              'AU-2 (Event Logging): Identify security-relevant events across auth, privilege escalation, and policy changes. AU-6 (Audit Record Review, Analysis, and Reporting): Correlate records across repositories to detect anomalies. AU-9 (Protection of Audit Information): Protect audit tools and logs from unauthorized access, modification, and deletion using cryptographic protection or isolated write-once storage. CM-2/CM-3/CM-8: Maintain authoritative baseline configurations, enforce pre-change security impact analysis, and keep an automated component inventory.',
          },
          {
            id: 'sec-53-3',
            index: 3,
            title: 'SC & SR — Communications Protection & Supply Chain Controls',
            refLabel: 'SC & SR Families',
            content:
              'SC-7 (Boundary Protection): Monitor and control communications at external and key internal boundaries; deny network traffic by default and allow by exception (SC-7(5)). SC-8 (Transmission Confidentiality and Integrity): Implement cryptographic mechanisms (TLS 1.3, IPsec, mTLS) to prevent unauthorized disclosure and modification during transit. SR-3/SR-6/SR-11: Establish supply chain controls, conduct supplier risk assessments, and verify component authenticity/anti-tamper provenance.',
          },
        ],
        commands: [
          {
            id: 'cmd-80053-1',
            title: 'Verify Linux Auditd Immutable Rules & Privileged Execution Logging (AU-2 / AU-9)',
            command:
              'sudo auditctl -l && sudo auditctl -s',
            shell: 'bash',
            context:
              'During an SP 800-53 AU-2 / AU-9 technical walkthrough, verify that audit rules are actually loaded in the kernel (not just sitting in /etc/audit/rules.d) and check whether enabled=2 (immutable until reboot) is enforced.',
            expectedOutput:
              'Displays active syscall/file watch rules (e.g., /etc/sudoers, execve) and status showing enabled 2, backlog_limit, and zero lost events.',
            sourceRef: 'AU-2 / AU-9',
            origin: 'lab-verification',
            caution: 'Run only on systems you are authorized to audit; setting -e 2 requires a reboot to modify rules.',
            practiced: true,
            practicedAt: BASE_TIME + 120000,
          },
          {
            id: 'cmd-80053-2',
            title: 'Audit Privileged Local Administrators & Stale Accounts on Windows (AC-2 / AC-6)',
            command:
              "Get-LocalGroupMember -Group 'Administrators' | Select-Object Name, ObjectClass, PrincipalSource; Get-LocalUser | Where-Object { $_.Enabled -eq $true -and $_.LastLogon -lt (Get-Date).AddDays(-90) } | Select-Object Name, LastLogon",
            shell: 'powershell',
            context:
              'Directly produces raw Information Produced by the Entity (IPE) to test AC-2(3) (Disable Accounts) and AC-6 (Least Privilege) instead of trusting a manual spreadsheet exported by the auditee.',
            expectedOutput:
              'Returns current local administrator principals and flags any enabled account inactive for more than 90 days.',
            sourceRef: 'AC-2 / AC-6',
            origin: 'lab-verification',
            practiced: false,
          },
          {
            id: 'cmd-80053-3',
            title: 'Query Control Enhancements for a Specific Family in SP 800-53 OSCAL JSON',
            command:
              "jq -r '.catalog.groups[] | select(.id==\"ac\") | .controls[] | select(.id==\"ac-2\") | .controls[] | \"\\(.id | ascii_upcase) — \\(.title)\"' NIST_SP-800-53_rev5_catalog.json",
            shell: 'jq',
            context:
              'Quickly enumerates every enhancement under AC-2 (such as AC-2(1) Automated Account Management through AC-2(13)) when tailoring a High or Moderate baseline.',
            expectedOutput:
              'Lists AC-2(1) through AC-2(13) with exact titles directly from the authoritative OSCAL catalog.',
            sourceRef: 'Control Families',
            origin: 'lab-verification',
            practiced: false,
          },
        ],
        qaHistory: [],
      },
      {
        id: 'doc-nist-ai-rmf',
        title: 'NIST AI Risk Management Framework (AI RMF 1.0)',
        shortCode: 'AI RMF 1.0',
        category: 'NIST AI Governance',
        format: 'pdf',
        version: 'NIST AI 100-1',
        publicationDate: '2023-01-26',
        sourceUrl: 'https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf',
        sha256: '7e21b90f4c83a512d67e89f0a1b2c3d4e5f678901234567890abcdef12345678',
        createdAt: BASE_TIME + 2000,
        updatedAt: BASE_TIME + 2000,
        lens: 'general',
        distilledWith: 'curated',
        charCount: 11200,
        sampledCharCount: 11200,
        tldr: {
          oneLiner:
            'NIST AI RMF 1.0 manages sociotechnical AI risk across the full model lifecycle through four continuous functions: GOVERN, MAP, MEASURE, and MANAGE.',
          keyBullets: [
            'GOVERN sets cross-functional accountability and third-party model oversight before training or procurement begins.',
            'MAP captures context, intended use, and misuse vectors; MEASURE quantifies validity, bias, and adversarial robustness (TEVV).',
            'MANAGE enforces production drift monitoring, human-in-the-loop overrides, and rapid rollback circuit-breakers.',
          ],
          bottomLineAction:
            'Require every AI model entering production to ship with a SHA-256 artifact manifest, a MAP misuse register, and a tested MANAGE kill-switch.',
        },
        hook:
          'Traditional AppSec tests deterministic code—same input, same output. AI systems behave probabilistically, drift silently in production, and can be hijacked through natural language. NIST AI RMF 1.0 gives you the socio-technical blueprint to govern, test, and contain AI risk before deployment.',
        summary:
          'NIST AI RMF 1.0 structures trustworthy AI lifecycle management across four iterative functions—GOVERN, MAP, MEASURE, and MANAGE—addressing socio-technical risks that traditional deterministic software controls miss, including model drift, data poisoning, hallucination, and emergent bias.',
        visualTakeaways: [
          'Valid & Reliable is the foundation—all other 6 trustworthiness characteristics depend on it.',
          'MAP contextualizes intended use, misuse boundaries, and downstream impact BEFORE deployment.',
          'MEASURE combines quantitative benchmarks (red-teaming, TEVV) with qualitative socio-technical testing.',
          'GOVERN parallels CSF 2.0 GV so organizations can unify AI and cybersecurity risk oversight.',
        ],
        chapters: [
          {
            id: 'ch-ai-1',
            index: 1,
            title: 'Chapter 1: Seven Characteristics of Trustworthy AI',
            refLabel: 'Page 12 Section 3',
            coreIdea:
              'Defines the seven interlocking traits of trustworthy AI—anchored by Validity & Reliability—and forces explicit documentation of trade-offs.',
            keyTakeaways: [
              'Accuracy vs. explainability and privacy vs. utility require documented risk trade-offs.',
              'Security & Resilience explicitly encompasses adversarial ML and prompt-injection threats.',
            ],
          },
          {
            id: 'ch-ai-2',
            index: 2,
            title: 'Chapter 2: GOVERN, MAP, MEASURE & MANAGE Core Lifecycle',
            refLabel: 'Page 20 Core',
            coreIdea:
              'Operationalizes AI oversight continuously from use-case framing (MAP) and red-team TEVV (MEASURE) to production circuit-breakers (MANAGE).',
            keyTakeaways: [
              'GOVERN 6 retains deploying-organization accountability even for third-party LLM APIs.',
              'MANAGE requires human-in-the-loop overrides and fallback paths when drift spikes.',
            ],
          },
        ],
        keyOutcomes: [
          {
            id: 'out-ai-1',
            statement: 'Evaluate a proposed enterprise LLM feature across all four AI RMF functions (GOVERN, MAP, MEASURE, MANAGE).',
            verificationPrompt: 'Identify one specific MAP misuse boundary and one MANAGE rollback trigger for a SOC AI copilot.',
            sourceRef: 'Page 20 Core',
            attained: false,
          },
          {
            id: 'out-ai-2',
            statement: 'Defend why third-party AI API consumption still triggers internal accountability under GOVERN 6 and CSF GV.SC.',
            verificationPrompt: 'Explain what provenance and prompt-boundary evidence an auditor should demand from an external AI vendor.',
            sourceRef: 'GOVERN 6',
            attained: false,
          },
        ],
        keyPoints: [
          {
            id: 'kp-ai-1',
            title: 'Seven Trustworthy AI Characteristics',
            detail:
              'Valid & Reliable, Safe, Secure & Resilient, Accountable & Transparent, Explainable & Interpretable, Privacy-Enhanced, and Fair with Harmful Bias Managed. Trade-offs exist (e.g., higher explainability vs. accuracy).',
            sourceRef: 'Page 12 Section 3',
            importance: 'core',
          },
          {
            id: 'kp-ai-2',
            title: 'MAP → MEASURE → MANAGE Feedback Loop',
            detail:
              'MAP establishes system context and stakeholder impacts; MEASURE applies TEVV (Test, Evaluation, Verification, Validation) metrics; MANAGE prioritizes mitigations, rollback triggers, and post-deployment monitoring.',
            sourceRef: 'Page 20 Core',
            importance: 'core',
          },
          {
            id: 'kp-ai-3',
            title: 'Third-Party Foundation Model Blind Spot',
            detail:
              'Organizations consuming external LLM APIs retain accountability under GOVERN 6 (Third-Party Risks)—requiring documented provenance, prompt-injection boundaries, and fallback plans.',
            sourceRef: 'GOVERN 6',
            importance: 'trap',
          },
        ],
        deepProcessing: {
          bigPictureSchema:
            'AI RMF 1.0 extends the CSF 2.0 governance philosophy into probabilistic systems. Traditional security controls (SP 800-53) assume deterministic code paths; AI RMF bridges the gap where model weights, training corpora, and emergent outputs behave stochastically.',
          verticalTranslation: {
            cisaAssurance: 'Inspect model cards, TEVV red-team test records, and GOVERN 6 vendor contracts proving data-retention & fallback accountability.',
            cisspArchitecture: 'Treat LLM outputs as untrusted input—isolate tool permissions, enforce output validation, and design kill-switches in MANAGE.',
            cysaDetection: 'Monitor AI gateway telemetry for prompt-injection signatures, abnormal token spikes, and sensitive-data egress attempts.',
            btl2Telemetry: 'Capture full prompt/tool-call audit trails and sandboxed execution logs to reconstruct indirect prompt-injection chains.',
            teacherExtraction: 'Frame MAP → MEASURE → MANAGE as Airspace Limits → Wind-Tunnel Red-Teaming → In-Flight Autopilot Kill-Switch.',
          },
          comparisons: [
            {
              id: 'cmp-ai-1',
              conceptA: 'NIST AI RMF 1.0',
              conceptB: 'NIST CSF 2.0',
              similarity: 'Both place GOVERN at the center and organize voluntary risk outcomes rather than rigid prescriptive checklists.',
              criticalDifference:
                'CSF 2.0 focuses on confidentiality, integrity, and availability of information systems; AI RMF adds socio-technical dimensions like fairness, explainability, model drift, and human-AI teaming.',
              whenToApply:
                'Combine both when deploying LLM/ML platforms: CSF 2.0 + SP 800-53 secure the infrastructure and APIs; AI RMF governs data provenance, prompt-injection resilience, and output trustworthiness.',
            },
          ],
          analogies: [
            {
              id: 'an-ai-1',
              concept: 'MAP → MEASURE → MANAGE',
              analogy:
                'Before launching an autonomous aircraft, MAP defines the airspace and weather limits, MEASURE runs wind-tunnel and adversarial stress tests, and MANAGE enforces autopilot kill-switches and black-box telemetry in flight.',
              breakdownLimit:
                'Unlike physics in a wind tunnel, adversarial language prompts evolve dynamically after deployment, demanding continuous red-teaming.',
            },
          ],
          challenges: [
            {
              id: 'chal-ai-1',
              prompt:
                'Your team embeds an external LLM into a SOC triage workflow. Map one concrete risk each to GOVERN, MAP, MEASURE, and MANAGE—and connect the supply chain exposure back to NIST CSF 2.0 GV.SC.',
              targetSchemaLinks: ['GOVERN 6', 'MAP Context', 'MEASURE TEVV', 'MANAGE Fallback', 'CSF GV.SC'],
              sourceRef: 'Page 20-32 Core',
            },
          ],
        },
        sections: [
          {
            id: 'sec-ai-1',
            index: 1,
            title: 'Section 3 — Characteristics of Trustworthy AI',
            refLabel: 'Page 12 Section 3',
            content:
              'Trustworthy AI systems are valid and reliable, safe, secure and resilient, accountable and transparent, explainable and interpretable, privacy-enhanced, and fair with harmful bias managed. Validity and reliability form the necessary foundation; trade-offs among characteristics must be documented explicitly based on deployment context.',
          },
          {
            id: 'sec-ai-2',
            index: 2,
            title: 'Core Functions — GOVERN, MAP, MEASURE, MANAGE',
            refLabel: 'Page 20 Core',
            content:
              'GOVERN cultivates a culture of risk management, accountability structures, and third-party AI oversight (GOVERN 6). MAP frames context, intended purpose, negative impact scenarios, and data provenance. MEASURE employs quantitative and qualitative TEVV methods, adversarial red-teaming, and uncertainty tracking. MANAGE allocates resources to treat mapped risks, deploys circuit-breakers/human-in-the-loop overrides, and monitors production drift.',
          },
        ],
        commands: [
          {
            id: 'cmd-airmf-1',
            title: 'Pin Model Weights & Training Dataset Manifests via SHA-256 (MAP / MEASURE)',
            command:
              'find ./models ./datasets -type f \\( -name "*.safetensors" -o -name "*.gguf" -o -name "*.parquet" \\) -print0 | sort -z | xargs -0 sha256sum > ai-artifact-manifest.sha256',
            shell: 'bash',
            context:
              'Establishes cryptographic provenance for AI model artifacts before deployment so MEASURE evaluations and MANAGE rollback procedures always reference an immutable artifact hash.',
            expectedOutput:
              'Generates a deterministic SHA-256 manifest file; verify later with sha256sum -c ai-artifact-manifest.sha256 showing OK for every file.',
            sourceRef: 'MAP & MEASURE',
            origin: 'lab-verification',
            practiced: false,
          },
          {
            id: 'cmd-airmf-2',
            title: 'Inspect SafeTensors Header Metadata Without Executing Untrusted Pickle Code',
            command:
              "python3 -c \"import struct, json, sys; f=open(sys.argv[1],'rb'); n=struct.unpack('<Q', f.read(8))[0]; print(json.dumps(json.loads(f.read(n)).get('__metadata__', {}), indent=2))\" ./models/model.safetensors",
            shell: 'bash',
            context:
              'Audits model provenance metadata safely (avoiding arbitrary code execution risks of legacy PyTorch .pkl/.bin files) during AI supply-chain review.',
            expectedOutput:
              'Prints JSON provenance metadata (format, license, base model lineage) without loading or executing model weights.',
            sourceRef: 'Trustworthy Characteristics',
            origin: 'lab-verification',
            practiced: false,
          },
        ],
        qaHistory: [],
      },
      {
        id: 'doc-nist-800-161',
        title: 'NIST SP 800-161 Rev. 1 — Supply Chain Risk Management (C-SCRM)',
        shortCode: 'SP 800-161 r1',
        category: 'NIST Supply Chain',
        format: 'pdf',
        version: 'Rev. 1, Update 1',
        publicationDate: '2024-11-01',
        sourceUrl: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-161r1-upd1.pdf',
        sha256: '3f88d1e2b4a567c8901d2e3f4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d7',
        createdAt: BASE_TIME + 3000,
        updatedAt: BASE_TIME + 3000,
        lens: 'audit',
        distilledWith: 'curated',
        charCount: 9600,
        sampledCharCount: 9600,
        tldr: {
          oneLiner:
            'NIST SP 800-161 Rev. 1 embeds Cybersecurity Supply Chain Risk Management (C-SCRM) across enterprise, mission, and system tiers from procurement to disposal.',
          keyBullets: [
            'Expands SP 800-53 SR/SA controls with C-SCRM overlays to cover Nth-tier suppliers, open-source packages, and hardware.',
            'Criticality analysis prioritizes crown-jewel components so high-impact vendors face rigorous provenance verification.',
            'Appendix F operationalizes EO 14028 with machine-readable SBOMs (CycloneDX/SPDX) and cryptographic build attestations.',
          ],
          bottomLineAction:
            'Generate automated SBOMs in CI/CD, verify signed SLSA build provenance for critical dependencies, and tier vendors by blast radius.',
        },
        hook:
          'Your strongest internal firewall cannot stop a compromised update signed by a trusted vendor (SolarWinds, XZ Utils, Log4j). NIST SP 800-161 Rev. 1 moves third-party security past annual questionnaires into multi-tier criticality analysis, SBOM visibility, and cryptographic build provenance.',
        summary:
          'NIST SP 800-161 Rev. 1 (Update 1) provides operational guidance for managing Cybersecurity Supply Chain Risk (C-SCRM) across multi-tier suppliers, software dependencies (SBOM), acquisition contracts, and component provenance—directly overlaying SP 800-53 Rev. 5 controls with supply-chain-specific tailoring.',
        visualTakeaways: [
          'Operates across three levels: Enterprise (Tier 1), Mission/Business Process (Tier 2), and Operational System (Tier 3).',
          'Addresses Nth-party / transitive dependencies—not just direct Tier-1 vendors.',
          'Integrates Software Bill of Materials (SBOM), cryptographic code signing, and secure acquisition clauses.',
          'Directly operationalizes CSF 2.0 GV.SC and expands SP 800-53 SR family controls.',
        ],
        chapters: [
          {
            id: 'ch-161-1',
            index: 1,
            title: 'Chapter 1: Three-Tier C-SCRM Governance & Criticality Analysis',
            refLabel: 'Section 2.3 Tiering',
            coreIdea:
              'Aligns enterprise procurement, legal contracts, and security engineering around mission-criticality tiering so deep provenance scrutiny targets crown-jewel suppliers.',
            keyTakeaways: [
              'Tiering prevents audit fatigue by focusing deep checks on high-impact dependencies.',
              'Addresses Nth-party concentration risk hidden behind direct SaaS vendors.',
            ],
          },
          {
            id: 'ch-161-2',
            index: 2,
            title: 'Chapter 2: Software Supply Chain, SBOM & Cryptographic Provenance',
            refLabel: 'Appendix F SSDF/SBOM',
            coreIdea:
              'Combines machine-readable SBOM inventories (CycloneDX/SPDX) with build attestations and VEX reachability to collapse zero-day triage time.',
            keyTakeaways: [
              'SBOM answers presence; VEX/reachability answers exploitability.',
              'Signed build provenance (SLSA/SSDF) detects tampered CI/CD artifacts.',
            ],
          },
        ],
        keyOutcomes: [
          {
            id: 'out-161-1',
            statement: 'Design a criticality-tiered supplier assurance model that goes beyond point-in-time SOC 2 questionnaires.',
            verificationPrompt: 'Explain what two controls detect a compromised transitive library inside a SOC 2-certified SaaS vendor.',
            sourceRef: 'Section 2.3 Tiering',
            attained: false,
          },
          {
            id: 'out-161-2',
            statement: 'Distinguish what an SBOM proves during a zero-day crisis versus what requires VEX reachability analysis.',
            verificationPrompt: 'Walk through prioritizing 400 microservices after a critical transitive library CVE drops.',
            sourceRef: 'Appendix F SSDF/SBOM',
            attained: true,
            attainedAt: BASE_TIME + 120000,
          },
        ],
        keyPoints: [
          {
            id: 'kp-161-1',
            title: 'Criticality Analysis Drives Supplier Tiering',
            detail:
              'Not all vendors warrant equal scrutiny. C-SCRM starts by ranking components and suppliers by mission criticality so deep provenance checks focus on crown-jewel dependencies.',
            sourceRef: 'Section 2.3 Tiering',
            importance: 'core',
          },
          {
            id: 'kp-161-2',
            title: 'SBOM & Transitive Dependency Visibility',
            detail:
              'Machine-readable SBOMs (CycloneDX/SPDX) paired with cryptographic provenance attestations allow rapid blast-radius discovery during zero-day library compromises (e.g., Log4j / XZ Utils).',
            sourceRef: 'Appendix F SSDF/SBOM',
            importance: 'core',
          },
        ],
        deepProcessing: {
          bigPictureSchema:
            'SP 800-161 Rev. 1 bridges governance (CSF 2.0 GV.SC), acquisition legal teams, and technical controls (SP 800-53 SR family). It reframes vendor questionnaires from once-a-year checkbox exercises into continuous lifecycle provenance monitoring.',
          verticalTranslation: {
            cisaAssurance: 'Audit supplier criticality tiers, mandatory breach-notification contract clauses, and verified SBOM/attestation ingestion.',
            cisspArchitecture: 'Eliminate single-vendor concentration risk and isolate third-party integrations behind least-privilege API gateways.',
            cysaDetection: 'Correlate newly published CVEs against live SBOM inventories and monitor CI/CD runners for anomalous outbound calls.',
            btl2Telemetry: 'Verify binary code-signing chains, container image digest pins, and unexpected child processes spawned by vendor agents.',
            teacherExtraction: 'Use the Packaged Food Ingredient Label analogy for SBOM—then immediately add the punchline: knowing peanuts are in the box still requires checking if anyone ate it (VEX reachability).',
          },
          comparisons: [
            {
              id: 'cmp-161-1',
              conceptA: 'Traditional Vendor Questionnaire',
              conceptB: 'SP 800-161 C-SCRM Provenance',
              similarity: 'Both gather assurance information about third-party suppliers.',
              criticalDifference:
                'Point-in-time questionnaires rely on self-attestation from Tier-1 vendors; C-SCRM verifies cryptographic artifacts (SBOMs, signed builds), assesses Nth-party concentration risk, and enforces incident-notification SLAs.',
              whenToApply:
                'Use continuous C-SCRM telemetry for critical SaaS, identity providers, CI/CD tooling, and firmware/hardware suppliers.',
            },
          ],
          analogies: [
            {
              id: 'an-161-1',
              concept: 'Software Bill of Materials (SBOM)',
              analogy:
                'An SBOM is the nutrition & ingredient label on packaged food—when a single peanut supplier announces contamination, you instantly know which products on your shelves must be pulled.',
              breakdownLimit:
                'An SBOM tells you a vulnerable library is present, not whether the vulnerable code path is reachable at runtime (which requires VEX / reachability analysis).',
            },
          ],
          challenges: [
            {
              id: 'chal-161-1',
              prompt:
                'A critical SaaS vendor passes SOC 2 Type II, yet a compromised open-source package inside their build pipeline leaks your data. Explain using SP 800-161 why SOC 2 alone missed this and what two concrete controls close the gap.',
              targetSchemaLinks: ['Transitive Nth-Party Risk', 'SBOM + VEX', 'SR-3/SR-11', 'CSF GV.SC'],
              sourceRef: 'Section 2.3 & Appendix F',
            },
          ],
        },
        sections: [
          {
            id: 'sec-161-1',
            index: 1,
            title: 'Section 2 — Multi-Level C-SCRM & Criticality Analysis',
            refLabel: 'Section 2.3 Tiering',
            content:
              'C-SCRM aligns across Enterprise (strategy, PMO, risk tolerance), Mission/Business Process (acquisition lifecycle, supplier tiering), and Operational System levels (testing, deployment, disposal). Criticality analysis identifies high-impact components where tampering, counterfeiting, or supplier disruption would cause severe mission failure.',
          },
          {
            id: 'sec-161-2',
            index: 2,
            title: 'Appendix F — Software Supply Chain, SBOM & Provenance',
            refLabel: 'Appendix F SSDF/SBOM',
            content:
              'Integrating Executive Order 14028 and NIST SSDF (SP 800-218), Appendix F emphasizes machine-readable SBOMs, cryptographic build attestations, verified software repositories, vulnerability disclosure handling, and continuous monitoring of transitive open-source dependencies.',
          },
        ],
        commands: [
          {
            id: 'cmd-161-1',
            title: 'Generate CycloneDX & SPDX SBOM from a Container Image or Directory',
            command:
              'syft scan dir:. -o cyclonedx-json=sbom.cdx.json && grype sbom:./sbom.cdx.json --only-fixed',
            shell: 'bash',
            context:
              'Operationalizes SP 800-161 SR-4 / SA-12 provenance tracking by generating a machine-readable SBOM directly from build artifacts and immediately checking for exploitable, fixed CVEs.',
            expectedOutput:
              'Creates sbom.cdx.json listing exact package PURLs/versions and outputs a severity-sorted vulnerability table with fixed versions.',
            sourceRef: 'SBOM & Provenance',
            origin: 'lab-verification',
            practiced: false,
          },
          {
            id: 'cmd-161-2',
            title: 'Verify Signed Release Artifact & SLSA Provenance Attestation with Cosign',
            command:
              'cosign verify-attestation --type slsaprovenance --certificate-identity-regexp=".*" --certificate-oidc-issuer="https://token.actions.githubusercontent.com" ghcr.io/<org>/<image>:<tag> | jq -r .payload | base64 -d | jq .predicate.buildDefinition',
            shell: 'bash',
            context:
              'Proves build pipeline integrity (preventing SolarWinds-style tampered builds) by cryptographically validating that the artifact was produced by the expected CI/CD workflow.',
            expectedOutput:
              'Confirms valid Sigstore Rekor transparency log entry and prints the exact Git commit SHA and workflow definition that built the image.',
            sourceRef: 'SR-3 / SR-4',
            origin: 'lab-verification',
            caution: 'Replace --certificate-identity-regexp with your vendor’s exact repository/workflow identity in production verification.',
            practiced: false,
          },
        ],
        qaHistory: [],
      },
      {
        id: 'doc-zt-tls13',
        title: 'Zero Trust Architecture (SP 800-207) & TLS 1.3 Protocol Mechanics',
        shortCode: 'ZTA & TLS 1.3',
        category: 'Protocol & Architecture',
        format: 'md',
        version: 'SP 800-207 + RFC 8446',
        publicationDate: '2024-05-10',
        sourceUrl: 'https://csrc.nist.gov/pubs/sp/800/207/final',
        sha256: '9b44e5c1f2a3098d7654c3b2a109f8e7d6c5b4a39281706f5e4d3c2b1a098765',
        createdAt: BASE_TIME + 4000,
        updatedAt: BASE_TIME + 4000,
        lens: 'builder',
        distilledWith: 'curated',
        charCount: 10450,
        sampledCharCount: 10450,
        tldr: {
          oneLiner:
            'Zero Trust (SP 800-207) eliminates implicit network trust via per-session PDP/PEP authorization, while TLS 1.3 enforces 1-RTT AEAD encryption with mandatory forward secrecy.',
          keyBullets: [
            'Policy Engine (PE) and Policy Administrator (PA) dynamically authorize every request; PEP enforces micro-perimeters.',
            'TLS 1.3 strips legacy RSA key transport, CBC, and SHA-1—requiring ephemeral (EC)DHE so stolen keys cannot decrypt past traffic.',
            '0-RTT early data introduces replay risk; restrict it strictly to idempotent endpoints backed by anti-replay caches.',
          ],
          bottomLineAction:
            'Test ingress PEPs with openssl s_client and tshark to confirm TLS 1.3 X25519/AEAD enforcement and shift SOC inspection from passive tap decryption to endpoint/gateway telemetry.',
        },
        hook:
          'Once an attacker lands inside a flat corporate VPN, perimeter firewalls become irrelevant. Mastering NIST SP 800-207 (Zero Trust) alongside TLS 1.3 (RFC 8446) lets you connect executive micro-segmentation strategy directly down to the exact 1-RTT cryptographic handshake on the wire.',
        summary:
          'Zero Trust Architecture (NIST SP 800-207) eliminates implicit network-perimeter trust by enforcing per-session Policy Decision (PDP) and Policy Enforcement (PEP) verification. Under the hood, modern Zero Trust transport relies on TLS 1.3 (RFC 8446) for 1-RTT authenticated key exchange, mandatory Perfect Forward Secrecy (ECDHE), and mutual TLS (mTLS) workload identity.',
        visualTakeaways: [
          'Zero Trust Policy Engine (PE) + Policy Administrator (PA) = Control Plane; PEP = Data Plane gatekeeper.',
          'TLS 1.3 drops RSA static key exchange and weak ciphers (RC4, SHA-1, CBC), guaranteeing Forward Secrecy by default.',
          '1-RTT Handshake sends ClientHello + ephemeral KeyShare immediately, encrypting server certificates in flight.',
          '0-RTT Early Data boosts speed but sacrifices replay protection—never permit non-idempotent state changes on 0-RTT.',
        ],
        chapters: [
          {
            id: 'ch-zt-1',
            index: 1,
            title: 'Chapter 1: Zero Trust Control Plane (PE + PA) vs. Data Plane (PEP)',
            refLabel: 'SP 800-207 Sec 2.1',
            coreIdea:
              'Separates continuous dynamic trust computation (Policy Engine + Policy Administrator) from per-session encrypted enforcement (PEP).',
            keyTakeaways: [
              'Trust is evaluated per-session using identity, device posture, and live SIEM/EDR signals.',
              'An EDR alert can revoke an active session mid-flight instead of waiting for token expiry.',
            ],
          },
          {
            id: 'ch-zt-2',
            index: 2,
            title: 'Chapter 2: TLS 1.3 1-RTT Handshake, Forward Secrecy & 0-RTT Replay Boundary',
            refLabel: 'RFC 8446 Sec 2',
            coreIdea:
              'Eliminates legacy non-PFS ciphers and halves handshake latency via speculative ECDHE key shares, while introducing a sharp replay boundary on 0-RTT.',
            keyTakeaways: [
              'Authentication (CertificateVerify) is cleanly decoupled from key exchange (ephemeral ECDHE).',
              'Never enable 0-RTT on state-changing POST/payment/token endpoints without anti-replay controls.',
            ],
          },
        ],
        keyOutcomes: [
          {
            id: 'out-zt-1',
            statement: 'Diagram the Zero Trust PE → PA → PEP session-revocation sequence when an endpoint triggers a mid-session EDR alert.',
            verificationPrompt: 'Trace the exact roles of PE, PA, and PEP without conflating the control plane and data plane.',
            sourceRef: 'SP 800-207 Sec 2.1',
            attained: true,
            attainedAt: BASE_TIME + 140000,
          },
          {
            id: 'out-zt-2',
            statement: 'Explain how TLS 1.3 achieves both 1-RTT speed and mandatory Perfect Forward Secrecy compared to TLS 1.2.',
            verificationPrompt: 'Contrast static RSA key exchange vs. ephemeral ECDHE key_share inside ClientHello.',
            sourceRef: 'RFC 8446 Sec 2',
            attained: false,
          },
          {
            id: 'out-zt-3',
            statement: 'Diagnose and mitigate the TLS 1.3 0-RTT replay vulnerability on non-idempotent API endpoints.',
            verificationPrompt: 'Explain why a resumed PSK without a fresh server nonce permits duplicate request execution.',
            sourceRef: 'RFC 8446 Sec 2.3',
            attained: false,
          },
        ],
        keyPoints: [
          {
            id: 'kp-zt-1',
            title: 'Control Plane (PE + PA) vs. Data Plane (PEP)',
            detail:
              'The Policy Engine evaluates dynamic risk signals (identity, device posture, SIEM telemetry) and instructs the Policy Administrator to spin up or tear down the encrypted tunnel through the Policy Enforcement Point.',
            sourceRef: 'SP 800-207 Sec 2.1',
            importance: 'core',
          },
          {
            id: 'kp-zt-2',
            title: 'TLS 1.3 1-RTT Ephemeral Handshake & PFS',
            detail:
              'ClientHello includes supported groups and ECDHE key_share upfront. Server replies with ServerHello, key_share, EncryptedExtensions, Certificate, CertificateVerify, and Finished—encrypting handshake metadata and guaranteeing Perfect Forward Secrecy.',
            sourceRef: 'RFC 8446 Sec 2',
            importance: 'core',
          },
          {
            id: 'kp-zt-3',
            title: 'Builder Trap: TLS 1.3 0-RTT Replay Attack',
            detail:
              '0-RTT early data uses a pre-shared key (PSK) without a fresh server nonce, allowing a network attacker to capture and replay the packet (e.g., duplicating a payment or token grant).',
            sourceRef: 'RFC 8446 Sec 2.3',
            importance: 'trap',
          },
        ],
        deepProcessing: {
          bigPictureSchema:
            'Zero Trust (SP 800-207) is the architectural realization of SP 800-53 AC-6 (Least Privilege) and SC-7/SC-8 (Micro-segmentation & Encrypted Transit). TLS 1.3 and mTLS serve as the cryptographic bedrock ensuring that every PEP-to-workload hop is authenticated, forward-secret, and tamper-proof.',
          verticalTranslation: {
            cisaAssurance: 'Test that TLS 1.2 non-PFS suites are disabled on gateways, 0-RTT is restricted to idempotent routes, and PEP denies unauthenticated east-west traffic.',
            cisspArchitecture: 'Replace flat-subnet VPNs with identity-aware PEP proxies and mTLS service meshes to collapse lateral-movement blast radius.',
            cysaDetection: 'Monitor JA4/TLS fingerprints, mTLS client-cert anomalies, and sudden PEP policy-denial bursts indicating compromised credentials.',
            btl2Telemetry: 'Inspect PCAPs/Zeek ssl.log to verify TLS 1.3 negotiation, ephemeral key_share exchange, and absence of cleartext certificate leakage.',
            teacherExtraction: 'Teach PFS as Single-Use Padlocks Forged On The Spot—stealing the courier master badge years later cannot unlock yesterday’s sealed bags.',
          },
          comparisons: [
            {
              id: 'cmp-zt-1',
              conceptA: 'TLS 1.2 Handshake',
              conceptB: 'TLS 1.3 Handshake',
              similarity: 'Both establish an authenticated, encrypted transport channel using X.509 certificates and symmetric AEAD traffic keys.',
              criticalDifference:
                'TLS 1.2 takes 2-RTT, allows static RSA key exchange (no forward secrecy), and sends server certificates in cleartext. TLS 1.3 takes 1-RTT, mandates ephemeral Diffie-Hellman (PFS), encrypts certificates, and restricts ciphers strictly to AEAD (AES-GCM, ChaCha20-Poly1305).',
              whenToApply:
                'Mandate TLS 1.3 for all external APIs, Zero Trust PEP gateways, and service-mesh mTLS; disable TLS 1.0/1.1 and non-PFS TLS 1.2 suites.',
            },
            {
              id: 'cmp-zt-2',
              conceptA: 'Perimeter VPN',
              conceptB: 'Zero Trust PEP (SP 800-207)',
              similarity: 'Both encrypt remote user traffic into corporate environments.',
              criticalDifference:
                'A flat VPN places the user inside the trusted LAN subnet after a single login (enabling lateral movement). A Zero Trust PEP authorizes each individual application session continuously using device posture and threat signals.',
              whenToApply:
                'Replace broad-subnet VPNs with identity-aware PEP proxies and mTLS micro-segmentation.',
            },
          ],
          analogies: [
            {
              id: 'an-zt-1',
              concept: 'Perfect Forward Secrecy (ECDHE)',
              analogy:
                'Instead of locking every courier bag with the same master padlock key (static RSA), sender and receiver craft a fresh single-use lock on the spot and destroy the mold after delivery—so stealing the master ID badge years later cannot unlock recorded past deliveries.',
              breakdownLimit:
                'Forward secrecy protects past recorded traffic against future long-term key compromise, not against an active real-time MITM holding a stolen private key.',
            },
          ],
          challenges: [
            {
              id: 'chal-zt-1',
              prompt:
                'Walk through how a Zero Trust Policy Engine (SP 800-207), TLS 1.3 mTLS, and SP 800-53 SC-8 + AC-6 work together to stop lateral movement after a single developer laptop is phished.',
              targetSchemaLinks: ['PEP/PDP', 'mTLS Workload Identity', 'AC-6 Least Privilege', 'SC-8 Encrypted Transit'],
              sourceRef: 'SP 800-207 Sec 2.1 & RFC 8446',
            },
          ],
        },
        sections: [
          {
            id: 'sec-zt-1',
            index: 1,
            title: 'SP 800-207 — Logical Components of Zero Trust',
            refLabel: 'SP 800-207 Sec 2.1',
            content:
              'Zero Trust separates the Control Plane from the Data Plane. The Policy Decision Point (PDP) comprises the Policy Engine (PE)—which computes grant/deny/revoke decisions using trust algorithms and inputs like CDM, SIEM, threat intelligence, and PKI—and the Policy Administrator (PA), which generates session-specific credentials/tokens and instructs the Policy Enforcement Point (PEP) to allow or terminate the connection.',
          },
          {
            id: 'sec-zt-2',
            index: 2,
            title: 'RFC 8446 — TLS 1.3 1-RTT Handshake & 0-RTT Replay Boundary',
            refLabel: 'RFC 8446 Sec 2',
            content:
              'TLS 1.3 eliminates legacy ciphers (RC4, DES, 3DES, SHA-1, MD5, CBC mode, static RSA) and mandates AEAD ciphers with ephemeral (EC)DHE key exchange for Perfect Forward Secrecy. In 1-RTT mode, the client sends ClientHello + key_share; the server derives handshake keys immediately and encrypts Certificate and CertificateVerify. Optional 0-RTT early data uses a resumption PSK without server-freshness guarantees, exposing replay risk unless restricted to strictly idempotent endpoints with anti-replay caches.',
          },
        ],
        commands: [
          {
            id: 'cmd-zt-1',
            title: 'Inspect Live TLS 1.3 Handshake, Negotiated Cipher Suite, and Forward Secrecy Group',
            command:
              'openssl s_client -connect <target-host>:443 -tls1_3 -brief -servername <target-host> </dev/null',
            shell: 'openssl',
            context:
              'Verifies that a Zero Trust Policy Enforcement Point (PEP) or ingress gateway enforces TLS 1.3 with ephemeral ECDHE key exchange (X25519 / P-256) and valid certificate chain rather than falling back to legacy RSA key transport.',
            expectedOutput:
              'Shows Protocol version: TLSv1.3, Ciphersuite: TLS_AES_256_GCM_SHA384 (or TLS_CHACHA20_POLY1305_SHA256), Server Temp Key: X25519, and Verification: OK.',
            sourceRef: 'TLS 1.3 Handshake',
            origin: 'extracted',
            caution: 'Only probe hosts you own or have explicit authorization to test.',
            practiced: true,
            practicedAt: BASE_TIME + 150000,
          },
          {
            id: 'cmd-zt-2',
            title: 'Verify Strict Downgrade Resistance (Confirm TLS 1.1 / Weak Ciphers Are Rejected)',
            command:
              'openssl s_client -connect <target-host>:443 -tls1_1 -servername <target-host> </dev/null',
            shell: 'openssl',
            context:
              'Tests that the server rejects legacy TLS protocol versions cleanly so downgrade attacks cannot force weaker cipher suites.',
            expectedOutput:
              'Handshake fails immediately with alert protocol version / unsupported protocol rather than negotiating a legacy session.',
            sourceRef: 'TLS 1.3 Security Guarantees',
            origin: 'extracted',
            caution: 'Only run against authorized lab or enterprise endpoints.',
            practiced: false,
          },
          {
            id: 'cmd-zt-3',
            title: 'Capture & Inspect TLS 1.3 ClientHello SNI, Supported Versions, and Encrypted Certificate Boundary',
            command:
              'tshark -i any -f "tcp port 443" -Y "tls.handshake" -T fields -e ip.src -e ip.dst -e tls.handshake.extensions_server_name -e tls.handshake.extensions.supported_version -e tls.handshake.ciphersuite',
            shell: 'tshark',
            context:
              'Demonstrates the BTL2/CySA+ wire reality of TLS 1.3: ClientHello SNI and supported_versions (0x0304) remain visible in cleartext, while Server Certificate and subsequent handshake messages are encrypted—proving why passive RSA-key decryption fails.',
            expectedOutput:
              'Displays source/destination IPs, SNI hostname, and 0x0304 (TLS 1.3) in ClientHello while server certificates are no longer visible in plaintext.',
            sourceRef: 'TLS 1.3 Wire Visibility',
            origin: 'extracted',
            caution: 'Requires packet capture privileges (sudo / Npcap) on a local lab interface.',
            practiced: false,
          },
        ],
        qaHistory: [],
      },
    ],
    nodes: [
      // CSF 2.0 nodes
      {
        id: 'n-csf-root',
        label: 'NIST CSF 2.0',
        type: 'framework',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'CSF 2.0 Core',
        summary: 'Outcome-based cybersecurity risk governance framework with 6 core functions.',
      },
      {
        id: 'n-csf-gv',
        label: 'Govern (GV)',
        type: 'domain',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'GV Core Function',
        summary: 'Establishes enterprise risk appetite, roles, policy, oversight, and supply chain strategy.',
      },
      {
        id: 'n-csf-pr',
        label: 'Protect (PR)',
        type: 'domain',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'ID & PR Functions',
        summary: 'Safeguards covering IAM (PR.AA), Data Security (PR.DS), and Platform Security (PR.PS).',
      },
      {
        id: 'n-csf-de',
        label: 'Detect & Respond (DE/RS)',
        type: 'domain',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'DE & RS Functions',
        summary: 'Continuous monitoring (DE.CM), adverse event correlation (DE.AE), and incident mitigation (RS.MI).',
      },
      // SP 800-53 nodes
      {
        id: 'n-53-root',
        label: 'NIST SP 800-53 r5',
        type: 'framework',
        documentId: 'doc-nist-800-53',
        sourceRef: 'SP 800-53 Catalog',
        summary: '20 families of granular security and privacy controls operationalizing high-level frameworks.',
      },
      {
        id: 'n-53-ac',
        label: 'AC-2 & AC-6 Least Privilege',
        type: 'control',
        documentId: 'doc-nist-800-53',
        sourceRef: 'AC Family',
        summary: 'Account lifecycle governance, recertification, and minimal role authorization.',
      },
      {
        id: 'n-53-au',
        label: 'AU-2 / AU-6 / AU-9 Audit Triad',
        type: 'control',
        documentId: 'doc-nist-800-53',
        sourceRef: 'AU Family',
        summary: 'Event logging, SIEM correlation, and tamper-evident log protection.',
      },
      {
        id: 'n-53-sc',
        label: 'SC-7 & SC-8 Boundary & Transit',
        type: 'control',
        documentId: 'doc-nist-800-53',
        sourceRef: 'SC Family',
        summary: 'Deny-by-default boundary enforcement and cryptographic transmission protection.',
      },
      // AI RMF nodes
      {
        id: 'n-ai-root',
        label: 'NIST AI RMF 1.0',
        type: 'framework',
        documentId: 'doc-nist-ai-rmf',
        sourceRef: 'AI 100-1 Core',
        summary: 'Socio-technical risk framework across GOVERN, MAP, MEASURE, and MANAGE.',
      },
      {
        id: 'n-ai-tevv',
        label: 'AI TEVV & Red-Teaming',
        type: 'principle',
        documentId: 'doc-nist-ai-rmf',
        sourceRef: 'Page 20 Core',
        summary: 'Quantitative/qualitative testing for model reliability, bias, drift, and prompt injection.',
      },
      // SP 800-161 nodes
      {
        id: 'n-161-root',
        label: 'SP 800-161 C-SCRM',
        type: 'framework',
        documentId: 'doc-nist-800-161',
        sourceRef: 'Section 2.3 Tiering',
        summary: 'Multi-tier Cybersecurity Supply Chain Risk Management across acquisition and software.',
      },
      {
        id: 'n-161-sbom',
        label: 'SBOM & Provenance',
        type: 'control',
        documentId: 'doc-nist-800-161',
        sourceRef: 'Appendix F SSDF/SBOM',
        summary: 'Machine-readable dependency inventory (CycloneDX/SPDX) and signed build attestations.',
      },
      // ZTA & TLS 1.3 nodes
      {
        id: 'n-zt-pdp',
        label: 'Zero Trust PDP / PEP',
        type: 'protocol',
        documentId: 'doc-zt-tls13',
        sourceRef: 'SP 800-207 Sec 2.1',
        summary: 'Per-session Policy Engine + Policy Enforcement Point removing implicit LAN trust.',
      },
      {
        id: 'n-tls13',
        label: 'TLS 1.3 (1-RTT + PFS)',
        type: 'protocol',
        documentId: 'doc-zt-tls13',
        sourceRef: 'RFC 8446 Sec 2',
        summary: 'AEAD-only transport cryptography with mandatory ephemeral ECDHE forward secrecy.',
      },
      {
        id: 'n-threat-replay',
        label: '0-RTT Replay & Lateral Movement',
        type: 'threat',
        documentId: 'doc-zt-tls13',
        sourceRef: 'RFC 8446 Sec 2.3',
        summary: 'Adversary exploitation of flat perimeter VPNs or non-idempotent TLS 1.3 0-RTT packets.',
      },
    ],
    edges: [
      // Internal CSF 2.0
      { id: 'e-1', source: 'n-csf-gv', target: 'n-csf-root', relation: 'part_of' },
      { id: 'e-2', source: 'n-csf-pr', target: 'n-csf-root', relation: 'part_of' },
      { id: 'e-3', source: 'n-csf-de', target: 'n-csf-root', relation: 'part_of' },
      // Internal SP 800-53
      { id: 'e-4', source: 'n-53-ac', target: 'n-53-root', relation: 'part_of' },
      { id: 'e-5', source: 'n-53-au', target: 'n-53-root', relation: 'part_of' },
      { id: 'e-6', source: 'n-53-sc', target: 'n-53-root', relation: 'part_of' },
      // Cross-framework links (Deep Schema!)
      { id: 'e-7', source: 'n-53-ac', target: 'n-csf-pr', relation: 'implements', note: 'AC-2/AC-6 operationalize PR.AA' },
      { id: 'e-8', source: 'n-53-au', target: 'n-csf-de', relation: 'implements', note: 'AU-2/AU-6 feed DE.CM & DE.AE' },
      { id: 'e-9', source: 'n-53-sc', target: 'n-csf-pr', relation: 'implements', note: 'SC-7/SC-8 fulfill PR.DS & PR.IR' },
      { id: 'e-10', source: 'n-ai-root', target: 'n-csf-gv', relation: 'maps_to', note: 'Unified enterprise AI + cyber governance' },
      { id: 'e-11', source: 'n-ai-tevv', target: 'n-ai-root', relation: 'part_of' },
      { id: 'e-12', source: 'n-161-root', target: 'n-csf-gv', relation: 'implements', note: 'Operationalizes CSF GV.SC Supply Chain' },
      { id: 'e-13', source: 'n-161-sbom', target: 'n-161-root', relation: 'part_of' },
      { id: 'e-14', source: 'n-161-sbom', target: 'n-ai-root', relation: 'depends_on', note: 'Third-party AI model & dataset provenance (GOVERN 6)' },
      { id: 'e-15', source: 'n-zt-pdp', target: 'n-53-ac', relation: 'implements', note: 'Dynamic per-session least privilege' },
      { id: 'e-16', source: 'n-tls13', target: 'n-53-sc', relation: 'implements', note: 'Cryptographic transit integrity (SC-8)' },
      { id: 'e-17', source: 'n-zt-pdp', target: 'n-tls13', relation: 'depends_on', note: 'mTLS workload identity & encrypted PEP tunnels' },
      { id: 'e-18', source: 'n-zt-pdp', target: 'n-threat-replay', relation: 'mitigates', note: 'Eliminates implicit LAN lateral movement' },
    ],
    flashcards: [
      {
        id: 'fc-1',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'GV Core Function',
        lens: 'audit',
        level: 'integrated',
        front: 'Why did NIST CSF 2.0 elevate Govern (GV) out of Identify, and how does it reshape the other five functions?',
        back: 'Govern sets organizational context, risk appetite (GV.RM), roles, oversight (GV.OV), and supply chain rules (GV.SC) first—driving prioritization and budget across Identify, Protect, Detect, Respond, and Recover rather than treating governance as an isolated inventory task.',
        schemaLink: 'Connects directly to NIST AI RMF GOVERN and SP 800-161 Enterprise Tier 1.',
        sourceExcerpt: 'GOVERN (GV): The organization’s cybersecurity risk management strategy, expectations, and policy are established, communicated, and monitored.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 3600000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-2',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'Section 3.2 Tiers',
        lens: 'audit',
        level: 'scenario',
        front: 'Audit Scenario: An executive insists every business unit must achieve "CSF Implementation Tier 4" to pass audit. What is wrong with this directive?',
        back: 'CSF Implementation Tiers (1–4) measure risk governance rigor—not compliance or a mandatory maturity ladder. Tier 4 (Adaptive) is only warranted when threat exposure justifies the added cost; lower-risk units may intentionally target Tier 2 or 3.',
        schemaLink: 'Contrasts CSF risk-based Target Profiles against rigid compliance checklists.',
        sourceExcerpt: 'Tiers do not represent a maturity model requiring every organization to reach Tier 4.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 3000000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-3',
        documentId: 'doc-nist-800-53',
        sourceRef: 'AC Family',
        lens: 'audit',
        level: 'integrated',
        front: 'Contrast SP 800-53 AC-6 (Least Privilege) with AC-5 (Separation of Duties). Why do high-risk workflows require both?',
        back: 'AC-6 minimizes permissions per user to shrink compromise blast radius; AC-5 splits conflicting phases (e.g., code author vs. production deployer) across two individuals so no single privileged actor can commit and conceal unauthorized actions.',
        schemaLink: 'Pairs with AU-9 (protected logs) so privileged actions remain non-repudiable.',
        sourceExcerpt: 'AC-5 separates conflicting duties to prevent malevolent activity without collusion; AC-6 authorizes only accesses necessary to accomplish assigned tasks.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 2400000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-4',
        documentId: 'doc-nist-800-53',
        sourceRef: 'AU Family',
        lens: 'blue',
        level: 'scenario',
        front: 'Blue Team Scenario: An adversary obtains Domain Admin and wipes Windows Event Logs on the domain controller. Which specific SP 800-53 control failed, and how do you architect around it?',
        back: 'AU-9 (Protection of Audit Information) failed. Remediate by streaming logs in real time to an isolated, write-once SIEM/storage account governed by a separate identity boundary outside the domain admin plane.',
        schemaLink: 'AU-9 protects the integrity of AU-2 events that power CSF DE.CM and DE.AE.',
        sourceExcerpt: 'AU-9: Protect audit tools and logs from unauthorized access, modification, and deletion using cryptographic protection or isolated write-once storage.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 1800000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-5',
        documentId: 'doc-nist-ai-rmf',
        sourceRef: 'Page 12 Section 3',
        lens: 'general',
        level: 'isolated',
        front: 'Which trustworthiness characteristic in NIST AI RMF 1.0 serves as the prerequisite foundation for all other six characteristics?',
        back: 'Valid and Reliable—an AI system that is inaccurate or inconsistent under expected conditions cannot be meaningfully safe, fair, or trustworthy.',
        schemaLink: 'Measured during TEVV inside the MEASURE function.',
        sourceExcerpt: 'Validity and reliability form the necessary foundation; trade-offs among characteristics must be documented explicitly.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 1200000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-6',
        documentId: 'doc-nist-800-161',
        sourceRef: 'Appendix F SSDF/SBOM',
        lens: 'builder',
        level: 'integrated',
        front: 'What critical question does an SBOM answer instantly during a zero-day crisis, and what adjacent question does an SBOM alone FAIL to answer?',
        back: 'An SBOM instantly reveals whether a vulnerable transitive dependency is present across your software estate. It does NOT tell you whether the vulnerable function is actually reachable/exploitable at runtime (which requires VEX / reachability analysis).',
        schemaLink: 'Links SP 800-161 Appendix F to CSF 2.0 ID.AM / ID.RA vulnerability triage.',
        sourceExcerpt: 'Machine-readable SBOMs (CycloneDX/SPDX) paired with cryptographic provenance attestations allow rapid blast-radius discovery.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 900000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-7',
        documentId: 'doc-zt-tls13',
        sourceRef: 'RFC 8446 Sec 2',
        lens: 'builder',
        level: 'integrated',
        front: 'How does TLS 1.3 cut handshake latency from 2-RTT to 1-RTT while simultaneously strengthening privacy over TLS 1.2?',
        back: 'The client speculatively sends its ephemeral ECDHE key_share inside the very first ClientHello. The server computes handshake traffic keys immediately and sends its Certificate and CertificateVerify encrypted—cutting one full round trip and hiding certificate metadata from passive observers.',
        schemaLink: 'Directly fulfills SP 800-53 SC-8 and underpins Zero Trust PEP encrypted channels.',
        sourceExcerpt: 'In 1-RTT mode, the client sends ClientHello + key_share; the server derives handshake keys immediately and encrypts Certificate and CertificateVerify.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 600000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-8',
        documentId: 'doc-zt-tls13',
        sourceRef: 'RFC 8446 Sec 2.3',
        lens: 'builder',
        level: 'scenario',
        front: 'Engineering Scenario: Your team enables TLS 1.3 0-RTT Early Data on a payment POST endpoint to shave 40ms off mobile latency. What vulnerability did you just introduce?',
        back: 'A replay attack vulnerability. Because 0-RTT early data uses a resumption PSK without a fresh server nonce, an active network attacker can replay the captured TLS record and trigger duplicate non-idempotent charges.',
        schemaLink: 'Classic protocol security vs. latency trade-off in RFC 8446.',
        sourceExcerpt: 'Optional 0-RTT early data uses a resumption PSK without server-freshness guarantees, exposing replay risk unless restricted to strictly idempotent endpoints.',
        easeFactor: 2.5,
        intervalDays: 0,
        repetitions: 0,
        lapses: 0,
        dueAt: now - 300000,
        createdAt: BASE_TIME,
      },
      {
        id: 'fc-9',
        documentId: 'doc-zt-tls13',
        sourceRef: 'SP 800-207 Sec 2.1',
        lens: 'blue',
        level: 'isolated',
        front: 'In NIST SP 800-207 Zero Trust Architecture, what distinguishes the Policy Engine (PE), Policy Administrator (PA), and Policy Enforcement Point (PEP)?',
        back: 'PE decides whether to grant/deny/revoke access using trust signals; PA executes that decision by issuing session tokens/commands; PEP sits on the data plane enforcing the connection allow/terminate boundary.',
        schemaLink: 'Control plane (PE + PA) cleanly separated from Data plane (PEP).',
        sourceExcerpt: 'The Policy Decision Point comprises the Policy Engine and Policy Administrator, instructing the Policy Enforcement Point to allow or terminate connections.',
        easeFactor: 2.5,
        intervalDays: 2,
        repetitions: 2,
        lapses: 0,
        dueAt: now + 24 * 60 * 60 * 1000,
        lastReviewedAt: now - 12 * 60 * 60 * 1000,
        createdAt: BASE_TIME,
      },
    ],
    quizzes: [
      {
        id: 'qz-1',
        documentId: 'doc-nist-csf-2',
        sourceRef: 'GV Core Function',
        level: 'integrated',
        question:
          'How does NIST CSF 2.0 relate to NIST SP 800-53 Rev. 5 when designing an enterprise cybersecurity program?',
        options: [
          'CSF 2.0 replaces SP 800-53 Rev. 5 and deprecates all 20 control families.',
          'CSF 2.0 defines strategic risk-based outcomes across six functions, while SP 800-53 supplies granular testable controls to implement those outcomes.',
          'SP 800-53 is strictly for executive board communication, whereas CSF 2.0 defines packet-level firewall rules.',
          'CSF 2.0 Implementation Tiers automatically certify compliance with SP 800-53 High baselines.',
        ],
        correctIndex: 1,
        explanation:
          'CSF 2.0 organizes high-level organizational outcomes (GV, ID, PR, DE, RS, RC), and organizations map those outcomes to SP 800-53 Rev. 5 controls for concrete implementation and audit testing.',
        schemaTakeaway: 'Outcome layer (CSF 2.0) → Control catalog layer (SP 800-53) → Assessment layer (SP 800-53A).',
      },
      {
        id: 'qz-2',
        documentId: 'doc-nist-800-53',
        sourceRef: 'AC-2 Assessment',
        level: 'scenario',
        question:
          'During an AC-2 (Account Management) audit, management hands you a PDF screenshot of an Excel sheet signed off by a director showing user reviews. What is the biggest IPE (Information Produced by Entity) audit trap?',
        options: [
          'Excel cannot open CSV files from Identity Providers.',
          'You have no proof the underlying user extract was complete, accurate, and unmodified—nor evidence that flagged terminated accounts were actually revoked in the system.',
          'AC-2 only applies to physical badge access, not logical accounts.',
          'Director signatures invalidate separation of duties under AC-5.',
        ],
        correctIndex: 1,
        explanation:
          'Auditing AC-2 requires verifying completeness and accuracy of the population extract (IPE) and confirming remediation tickets actually disabled revoked accounts in the IdP.',
        schemaTakeaway: 'Control evidence = Population completeness (IPE) + Review execution + Verified system remediation.',
      },
      {
        id: 'qz-3',
        documentId: 'doc-nist-ai-rmf',
        sourceRef: 'GOVERN 6',
        level: 'integrated',
        question:
          'An enterprise deploys a third-party generative AI API into customer support without modifying the weights. Under NIST AI RMF 1.0, who owns accountability for downstream risk?',
        options: [
          'Solely the foundation model vendor, because the deploying company did not train the weights.',
          'The deploying organization retains accountability under GOVERN 6 (Third-Party Risks) and must still MAP context, MEASURE outputs, and MANAGE mitigations.',
          'No governance is needed if the API uses HTTPS.',
          'Only the end customer who types the prompt.',
        ],
        correctIndex: 1,
        explanation:
          'NIST AI RMF GOVERN 6 explicitly states that third-party AI components still require deploying-organization governance, provenance tracking, red-teaming, and fallback controls.',
        schemaTakeaway: 'You can outsource model hosting, never risk accountability—links AI RMF GOVERN 6 to CSF GV.SC.',
      },
      {
        id: 'qz-4',
        documentId: 'doc-nist-800-161',
        sourceRef: 'Appendix F SSDF/SBOM',
        level: 'scenario',
        question:
          'A critical CVE drops in a transitive open-source compression library. Your engineering team immediately queries their SBOM repository. What additional step is required before triggering emergency patching across 400 microservices?',
        options: [
          'Wait for next year’s SOC 2 report from the cloud provider.',
          'Combine SBOM presence data with criticality tiering and reachability/VEX analysis so teams patch exposed crown-jewel services first.',
          'Delete the SBOM so attackers cannot read the dependency list.',
          'Convert the SBOM from CycloneDX to PDF.',
        ],
        correctIndex: 1,
        explanation:
          'SP 800-161 pairs dependency visibility (SBOM) with criticality analysis and exploitability/reachability context (VEX) so response effort prioritizes genuinely exposed, mission-critical systems.',
        schemaTakeaway: 'SBOM (inventory) + Criticality Tiering + Reachability/VEX = fast, high-signal incident prioritization.',
      },
      {
        id: 'qz-5',
        documentId: 'doc-zt-tls13',
        sourceRef: 'RFC 8446 Sec 2',
        level: 'integrated',
        question:
          'Why does TLS 1.3 completely remove static RSA key exchange in favor of mandatory ephemeral (EC)DHE?',
        options: [
          'RSA certificates can no longer be used for digital signatures in TLS 1.3.',
          'Static RSA key exchange lacks Perfect Forward Secrecy: if the server’s long-term private key is ever stolen later, all previously recorded sessions can be decrypted.',
          'ECDHE removes the need for server authentication certificates.',
          'Static RSA requires 4 round trips to complete.',
        ],
        correctIndex: 1,
        explanation:
          'With ephemeral Diffie-Hellman (ECDHE), session keys are negotiated using disposable per-session keys that are discarded immediately, protecting recorded traffic even if the server’s long-term signing key is later compromised.',
        schemaTakeaway: 'TLS 1.3 separates Authentication (CertificateVerify signatures) from Key Exchange (ephemeral ECDHE for PFS).',
      },
      {
        id: 'qz-6',
        documentId: 'doc-zt-tls13',
        sourceRef: 'SP 800-207 Sec 2.1',
        level: 'scenario',
        question:
          'In a Zero Trust Architecture (SP 800-207), a previously authenticated laptop suddenly triggers a high-severity EDR malware alert mid-session. Which component sequence revokes access?',
        options: [
          'The Policy Enforcement Point waits until the 8-hour Kerberos ticket expires.',
          'EDR telemetry feeds the Policy Engine (PE), which recalculates trust and instructs the Policy Administrator (PA) to command the PEP to terminate the active session.',
          'The firewall blocks port 443 globally for the entire corporate subnet.',
          'The TLS 1.3 cipher suite automatically downgrades to TLS 1.2.',
        ],
        correctIndex: 1,
        explanation:
          'Continuous evaluation is core to Zero Trust: EDR/CDM signals feed the PE (decision), PA updates session credentials/rules, and PEP immediately terminates the data-plane path.',
        schemaTakeaway: 'Continuous Telemetry (DE.CM) → Policy Engine (PE) → Policy Admin (PA) → PEP termination.',
      },
    ],
    mistakes: [],
    selfRegLogs: [
      {
        id: 'sr-seed-1',
        cue: 'Caught myself re-reading SP 800-53 control paragraphs three times without comparing them to CSF 2.0.',
        monitoringNote: 'Recognized isolated/shallow processing—focusing on single-item memorization instead of schema links.',
        adjustment: 'Switched to drawing a 3-node link in Knowledge Map tying AC-2/AC-6 directly to CSF PR.AA and Zero Trust PEP before making flashcards.',
        createdAt: BASE_TIME,
      },
    ],
    distractionChains: [
      {
        id: 'dc-seed-1',
        triggerChain: 'Open a dense 200-page NIST PDF → hit an unfamiliar RFC/CVE → open 12 browser tabs ("rabbit-hole reflex") → lose 45 minutes.',
        intervention: 'Write the unfamiliar term into the Rabbit-Hole Parking Lot below and finish the current 25-minute Mission Sprint first.',
        commitment: 'Cap active deep-study to ONE technical document at a time and finish 1 closed-book schema dump before opening research tabs.',
        active: true,
        createdAt: BASE_TIME,
      },
    ],
    parkingLot: [
      {
        id: 'pl-seed-1',
        term: 'VEX (Vulnerability Exploitability eXchange) vs CycloneDX',
        note: 'Check after finishing SP 800-161 Appendix F sprint',
        resolved: false,
        createdAt: BASE_TIME,
      },
      {
        id: 'pl-seed-2',
        term: 'JA4+ TLS Client Fingerprinting fields',
        note: 'Connect to CySA+ detection layer for TLS 1.3',
        resolved: false,
        createdAt: BASE_TIME + 1000,
      },
    ],
    alertRules: [
      {
        id: 'rule-due-cards',
        name: 'Spaced Repetition Queue Alert',
        condition: 'due_cards_threshold',
        threshold: 5,
        channel: 'both',
        enabled: true,
        createdAt: BASE_TIME,
      },
      {
        id: 'rule-lapsed-decay',
        name: 'Memory Decay / Lapsed Cards Trigger',
        condition: 'lapsed_cards_threshold',
        threshold: 1,
        channel: 'both',
        enabled: true,
        createdAt: BASE_TIME,
      },
      {
        id: 'rule-unrepaired-mistakes',
        name: 'Unrepaired Quiz Mistake Trigger',
        condition: 'unrepaired_mistakes',
        threshold: 1,
        channel: 'in_app',
        enabled: true,
        createdAt: BASE_TIME,
      },
      {
        id: 'rule-retention-drop',
        name: 'Retention Stability Floor (< 75%)',
        condition: 'retention_below',
        threshold: 75,
        channel: 'in_app',
        enabled: true,
        createdAt: BASE_TIME,
      },
      {
        id: 'rule-daily-sprint',
        name: 'Daily Deep Retrieval Reminder',
        condition: 'daily_study_time',
        threshold: 1,
        timeOfDay: '09:00',
        channel: 'both',
        enabled: false,
        createdAt: BASE_TIME,
      },
    ],
    notifications: [
      {
        id: 'notif-seed-welcome',
        ruleId: 'rule-due-cards',
        severity: 'info',
        title: 'Spaced Repetition Queue Ready',
        message:
          'Your interleaved NIST & TLS 1.3 recall queue is ready. Clear due cards before ingesting new chapters to protect long-term retention.',
        actionLabel: 'Start Recall',
        actionView: 'recall',
        read: false,
        createdAt: BASE_TIME + 180000,
      },
    ],
    dailyGoal: {
      retrievalDrillsTarget: 10,
      activeSessionsTarget: 2,
      readingMinutesTarget: 30,
    },
    dailyStudyLogs: (() => {
      const formatDay = (daysAgo: number) => {
        const d = new Date();
        d.setDate(d.getDate() - daysAgo);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };
      const now = Date.now();
      return [
        {
          dateKey: formatDay(4),
          retrievalDrills: 8,
          activeSessions: 2,
          readingMinutes: 32,
          documentsTouched: ['doc-nist-csf-2'],
          updatedAt: now - 4 * 86400000,
        },
        {
          dateKey: formatDay(3),
          retrievalDrills: 11,
          activeSessions: 2,
          readingMinutes: 35,
          documentsTouched: ['doc-nist-csf-2', 'doc-nist-800-53'],
          updatedAt: now - 3 * 86400000,
        },
        {
          dateKey: formatDay(2),
          retrievalDrills: 10,
          activeSessions: 3,
          readingMinutes: 40,
          documentsTouched: ['doc-nist-800-53', 'doc-nist-ai-rmf'],
          updatedAt: now - 2 * 86400000,
        },
        {
          dateKey: formatDay(1),
          retrievalDrills: 12,
          activeSessions: 2,
          readingMinutes: 30,
          documentsTouched: ['doc-nist-800-161', 'doc-zt-tls13'],
          updatedAt: now - 86400000,
        },
        {
          dateKey: formatDay(0),
          retrievalDrills: 4,
          activeSessions: 1,
          readingMinutes: 15,
          documentsTouched: ['doc-nist-csf-2'],
          updatedAt: now,
        },
      ];
    })(),
    diagnostic: null,
  };

  snapshot.documents = snapshot.documents.map((doc) => ({
    ...doc,
    digest: doc.digest ?? SEED_BOOK_DIGESTS[doc.id],
  }));

  return snapshot;
}
