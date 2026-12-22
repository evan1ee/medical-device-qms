import type pg from 'pg';
import { Accounts, Approvers } from '@qms/access';
import { Design, DesignReviews } from '@qms/design';
import { EvidenceFiles, EvidenceService, Imports, ItemService, PackageService, RecordService, TraceService, UnitOfWork, type FileStore } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { RiskManagement } from '@qms/risk';
import { Verification } from '@qms/verification';

/** Connects the contexts to the kernel. REST and, later, MCP use these same services. */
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
  readonly files: EvidenceFiles;
  readonly risk: RiskManagement;
  readonly verification: Verification;
  readonly reviews: DesignReviews;
  readonly packages: PackageService;
  readonly imports: Imports;
  constructor(pool: pg.Pool, store?: FileStore) {
    this.uow = new UnitOfWork(pool);
    this.accounts = new Accounts(this.uow);
    this.records = new RecordService(this.accounts);
    this.evidence = new EvidenceService(this.items, this.records, this.approvers, this.accounts);
    this.files = new EvidenceFiles(this.uow, store);
    this.packages = new PackageService(this.items, this.trace, this.approvers, this.accounts, this.evidence);
    this.imports = new Imports(this.items, this.trace, this.packages, store);
    this.risk = new RiskManagement(this.items, this.trace, this.evidence);
    this.verification = new Verification({ items: this.items, trace: this.trace, records: this.records, evidence: this.evidence, policy: this.approvers, requirements: (db, type, id) => this.design.requirement(db, type, id) });
    this.reviews = new DesignReviews(this.items, this.records, this.packages, this.approvers);
  }
}
