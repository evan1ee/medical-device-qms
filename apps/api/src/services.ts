import type pg from 'pg';
import { Accounts, Approvers } from '@qms/access';
import { AgentKeys, AgentTasks, AiHelp, Assignments, PersonalData } from '@qms/ai-work';
import { ChangeRequests } from '@qms/change';
import { Design, DesignReviews, designTables } from '@qms/design';
import { ControlledFiles, Documents, Procedures, type PdfPrinter } from '@qms/documents';
import { EvidenceFiles, EvidenceService, FileBlocks, FileIntake, Imports, ItemService, PackageService, RecordService, TraceService, UnitOfWork, type FileStore, type Scanning } from '@qms/kernel';
import { ProductDefinition, productTables } from '@qms/product';
import { RiskManagement, riskTables } from '@qms/risk';
import { Verification, verificationTables } from '@qms/verification';
import { AuditPackages } from './audit-package/audit-packages.ts';
import { typeName } from './audit-package/labels.ts';
import { ChangePdfs } from './change-pdfs.ts';
import { traceTables } from './document-tables.ts';
import { recordKinds } from './record-kinds.ts';
import { preparedKinds } from './ai/prepared-kinds.ts';
import { checkTraceability, draftDesignInputs, proposeChangeImpacts } from './ai/task-types.ts';

/** Connects the contexts to the kernel. REST and MCP use these same services. */
export class Services {
  readonly uow: UnitOfWork;
  readonly accounts: Accounts;
  readonly items = new ItemService();
  readonly trace = new TraceService(this.items);
  readonly approvers = new Approvers(this.items);
  readonly product = new ProductDefinition(this.items);
  readonly design = new Design(this.items, this.trace);
  readonly records: RecordService;
  readonly evidence: EvidenceService;
  /** Checks every uploaded file for malware before anything else happens to it. */
  /** False while this installation stores files without a malware check (ADR-026). */
  readonly malwareScanning: boolean;
  readonly intake: FileIntake;
  readonly files: EvidenceFiles;
  readonly fileBlocks: FileBlocks;
  readonly risk: RiskManagement;
  readonly verification: Verification;
  readonly reviews: DesignReviews;
  readonly documents: Documents;
  readonly controlledFiles: ControlledFiles;
  readonly procedures = new Procedures(this.items, () => recordKinds);
  readonly packages: PackageService;
  readonly changes: ChangeRequests;
  readonly auditPackages: AuditPackages;
  readonly changePdfs: ChangePdfs;
  readonly imports: Imports;
  readonly personalData = new PersonalData(this.items);
  readonly aiHelp = new AiHelp(this.items);
  readonly agentTasks: AgentTasks;
  readonly agentKeys: AgentKeys;
  readonly assignments: Assignments;
  /** Where agents connect directly. Without it only the file handoff works. */
  readonly agentAddress: URL | undefined;
  constructor(pool: pg.Pool, store?: FileStore, scanner?: Scanning, printer?: PdfPrinter, agentAddress?: string) {
    this.uow = new UnitOfWork(pool);
    this.accounts = new Accounts(this.uow);
    this.records = new RecordService(this.accounts);
    this.evidence = new EvidenceService(this.items, this.records, this.approvers, this.accounts);
    this.malwareScanning = scanner !== 'off';
    this.intake = new FileIntake(this.uow, scanner);
    this.files = new EvidenceFiles(this.uow, store, this.intake);
    this.fileBlocks = new FileBlocks(this.items, this.records, this.approvers);
    this.packages = new PackageService(this.items, this.trace, this.approvers, this.accounts, this.evidence);
    this.changes = new ChangeRequests(this.items, this.trace, this.packages, this.approvers, this.evidence, { rules: (db) => this.procedures.inForce(db), kindName: typeName });
    this.imports = new Imports(this.items, this.trace, this.packages, store);
    this.risk = new RiskManagement(this.items, this.trace, this.evidence);
    this.verification = new Verification({ items: this.items, trace: this.trace, records: this.records, evidence: this.evidence, policy: this.approvers, requirements: (db, type, id) => this.design.requirement(db, type, id), mayTest: (db, itemId, revisionId) => this.changes.testProblem(db, itemId, revisionId) });
    this.controlledFiles = new ControlledFiles(this.items);
    this.documents = new Documents({
      items: this.items, records: this.records, packages: this.packages, uow: this.uow, files: this.files, store, printer,
      // Risk tables stay first so existing template table ordering is preserved.
      tables: [
        ...riskTables({ items: this.items, trace: this.trace, evidence: this.evidence, risk: this.risk }),
        ...productTables({ items: this.items, product: this.product }),
        ...designTables({ items: this.items, trace: this.trace, design: this.design }),
        ...verificationTables({ items: this.items, trace: this.trace, verification: this.verification }),
        ...traceTables({ items: this.items, trace: this.trace, design: this.design, verification: this.verification }),
      ], productName: async (db, revisionId) => (await this.product.products.load(db, revisionId)).name,
    });
    this.agentTasks = new AgentTasks(this.items, this.personalData, [draftDesignInputs(this), proposeChangeImpacts(this), checkTraceability(this)]);
    this.agentKeys = new AgentKeys(this.agentTasks, (db, userId) => this.accounts.isActive(db, userId)); this.agentAddress = agentAddress ? new URL(agentAddress) : undefined;
    this.assignments = new Assignments(this.items, this.personalData, (db, userId) => this.accounts.isActive(db, userId), preparedKinds(this), async (db, id) => { const r = await this.changes.preparedFor(db, id); return r && { ...r, over: ['rejected', 'merged', 'withdrawn'].includes(r.status) || (await this.changes.view(db, r.id)).released }; });
    this.reviews = new DesignReviews(this.items, this.records, this.packages, this.approvers);
    this.auditPackages = new AuditPackages(this, store);
    this.changePdfs = new ChangePdfs(this, store, printer);
  }
}
