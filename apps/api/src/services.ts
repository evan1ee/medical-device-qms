import type pg from 'pg';
import { Accounts, Approvers } from '@qms/access';
import { Design } from '@qms/design';
import { ItemService, PackageService, TraceService, UnitOfWork } from '@qms/kernel';
import { ProductDefinition } from '@qms/product';
import { RiskManagement } from '@qms/risk';

/** Connects the contexts to the kernel. REST and, later, MCP use these same services. */
export class Services {
  readonly uow: UnitOfWork;
  readonly accounts: Accounts;
  readonly items = new ItemService();
  readonly trace = new TraceService(this.items);
  readonly approvers = new Approvers(this.items);
  readonly product = new ProductDefinition(this.items);
  readonly design = new Design(this.items, this.trace);
  readonly risk = new RiskManagement(this.items, this.trace);
  readonly packages: PackageService;
  constructor(pool: pg.Pool) {
    this.uow = new UnitOfWork(pool);
    this.accounts = new Accounts(this.uow);
    this.packages = new PackageService(this.items, this.trace, this.approvers, this.accounts);
  }
}
