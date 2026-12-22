import type pg from 'pg';
import { Accounts, Approvers } from '@qms/access';
import { ItemService, PackageService, TraceService, UnitOfWork } from '@qms/kernel';

/** Connects the contexts to the kernel. REST and, later, MCP use these same services. */
export class Services {
  readonly uow: UnitOfWork;
  readonly accounts: Accounts;
  readonly items = new ItemService();
  readonly trace = new TraceService(this.items);
  readonly approvers = new Approvers(this.items);
  readonly packages: PackageService;
  constructor(pool: pg.Pool) {
    this.uow = new UnitOfWork(pool);
    this.accounts = new Accounts(this.uow);
    this.packages = new PackageService(this.items, this.trace, this.approvers, this.accounts);
  }
}
