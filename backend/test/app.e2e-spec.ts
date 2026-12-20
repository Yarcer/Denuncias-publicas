import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect(({ body }) => {
        const responseBody: unknown = body;
        if (
          typeof responseBody !== 'object' ||
          responseBody === null ||
          !('name' in responseBody) ||
          !('status' in responseBody)
        ) {
          throw new Error('Expected the health response to be an object');
        }

        expect(responseBody.name).toBe('Denuncias Públicas API');
        expect(responseBody.status).toBe('ok');
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
