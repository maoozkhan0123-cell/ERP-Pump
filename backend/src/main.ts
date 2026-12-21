import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

process.env.TZ = process.env.TZ || 'Asia/Karachi';

/** Serialise Prisma Decimal as strings (never floats) in every JSON response. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Prisma } = require('@prisma/client');
Prisma.Decimal.prototype.toJSON = function () {
  return this.toString();
};

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  // Trust one reverse proxy only when deployment explicitly enables it.
  // Trusting every X-Forwarded-For header lets direct clients spoof audit IPs.
  app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
  app.enableCors({ origin: (process.env.FRONTEND_URL || 'http://localhost:3001').split(','), credentials: true });

  const cfg = new DocumentBuilder()
    .setTitle('Petrol Pump ERP API')
    .setDescription('Multi-station filling station management. Send X-Station-Id header for station-scoped endpoints.')
    .setVersion('1.0')
    .addBearerAuth()
    .addGlobalParameters({ name: 'X-Station-Id', in: 'header', required: false })
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, cfg));

  const port = Number(process.env.PORT || 4000);
  if (process.env.HOST) await app.listen(port, process.env.HOST);
  else await app.listen(port);
  console.log(`API running on http://localhost:${port}/api  (docs: /api/docs)`);
}
bootstrap();
