import 'reflect-metadata';
import { Module, StandardSchemaValidationPipe, type DynamicModule, type INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { agentEndpoint } from './ai/mcp.ts';
import { AiWorkController } from './ai-work.controller.ts';
import { AssignmentsController } from './assignments.controller.ts';
import { AccessController } from './access.controller.ts';
import { ChangeController } from './change.controller.ts';
import { DesignController } from './design.controller.ts';
import { EvidenceController } from './evidence.controller.ts';
import { DocumentsController } from './documents.controller.ts';
import { ErrorFilter, SessionGuard } from './http.ts';
import { ImportController } from './import.controller.ts';
import { KernelController } from './kernel.controller.ts';
import { PartNumbersController } from './part-numbers.controller.ts';
import { BatchesController } from './batches.controller.ts';
import { RegulatoryController } from './regulatory.controller.ts';
import { RiskController } from './risk.controller.ts';
import { VerificationController } from './verification.controller.ts';
import { Services } from './services.ts';

@Module({})
class AppModule {
  static with(services: Services): DynamicModule {
    return {
      module: AppModule,
      controllers: [AccessController, KernelController, DesignController, PartNumbersController, BatchesController, RiskController, RegulatoryController, VerificationController, EvidenceController, ImportController, DocumentsController, ChangeController, AiWorkController, AssignmentsController],
      providers: [{ provide: Services, useValue: services }, { provide: APP_GUARD, useClass: SessionGuard }, { provide: APP_FILTER, useClass: ErrorFilter }],
    };
  }
}

export async function createApp(services: Services, logger: false | undefined = undefined): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(services), logger === false ? { logger } : {});
  if (services.agentAddress) app.use('/mcp', agentEndpoint(services, services.agentAddress)); // Before the body parser, because it reads the request itself.
  app.useBodyParser('json', { limit: '1mb' }); // The default of 100 KB is too small for a long document.
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  const config = new DocumentBuilder().setTitle('Medical Device QMS').setVersion('0').addBearerAuth().build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config), { jsonDocumentUrl: 'openapi.json' });
  return app;
}
